---
title: "FAQ"
description: "Answers to common questions about WeaveFFI's design, performance, error handling, async executors, and licensing."
---

## Why not UniFFI?

[UniFFI](https://mozilla.github.io/uniffi-rs/) is excellent and ships in
production at Mozilla; if you need only Swift, Kotlin, and Python and want
maximum maturity, it's the safer pick. WeaveFFI exists for a different set of
needs: eleven first-party targets from one definition, a producer that can be
written in any language with a C ABI (the generated header is a public
contract, not private scaffolding), a standalone CLI built for CI, and a
schema-checked YAML or JSON IDL. UniFFI is still ahead on async callback
methods, consumer-side custom types, and cross-crate type imports. See the
[comparison](/comparison/) for the full table.

## Can I use it with a C++ codebase?

To *consume* a library from C++, `--target cpp` emits a header-only RAII API
with `std::optional`, `std::vector`, `std::future`, exceptions, and a
`CMakeLists.txt`; see [C++](/generators/cpp/). To *expose* an existing C++
library, describe the surface in an IDL and implement the generated C header
in C++; WeaveFFI doesn't parse C++ headers. For automatic wrapping of C++
headers, look at [autocxx](https://github.com/google/autocxx) or
[SWIG](https://www.swig.org/).

## Does it support generics?

Through built-in shapes rather than user-defined generics. `T?`, `[T]`, and
`{K:V}` nest in each other and hold records, enums, and objects (`[Store]`,
`{string:Store}`), and a function can return `iter<T>`, a lazy sequence
(`iter<Store>`). Map keys are integers, bools, strings, or C-style enums.
Arbitrary generics would push type erasure into every generator; trait-object
interfaces are on the [roadmap](/roadmap/).

## What's the runtime overhead?

A call costs the marshalling of its arguments, one `extern "C"` call, and the
marshalling of its result, and every value is one C value. Scalars pass by
value, and optional scalars as a small `{has, value}` struct. Strings and
bytes pass as borrowed runs (a pointer and a length), so the producer copies
only what it keeps, and numeric lists as typed arrays the producer reads in
place (a `&[f64]` parameter borrows the caller's array without copying).
Objects pass as one pointer. Records and other collections are encoded into
one value buffer per value. Async calls add a completion callback and
whatever executor drives the future. The runtime itself is a small module
inside the `weaveffi` crate; the `leak-check` counters cost an atomic update
per counted operation and are off by default.

## How are errors propagated?

Every fallible C call takes a `{p}_error*` out-parameter; async calls receive
one in their completion. Positive codes belong to the error domain the callable
throws, negative codes are the runtime's (untyped, panic, marshalling, callback
failure, cancelled). A function declared `throws: KvError` (a
`Result<T, KvError>` in Rust) surfaces the domain's codes as typed errors in
every language, and an unknown code added later as the domain's base error. A
function declared `throws: any` (a `Result` with an untyped error such as
`String`, `weaveffi::Error`, or `anyhow::Error`) surfaces its failure as the
library's base error with a message. A function without `throws` traps on
failure, since a failure there is a bug. See
[Errors and Memory](/guides/errors-and-memory/#domain-errors-and-the-trap-channel).

## Can I split an API across files or modules?

Yes. An IDL can list other files under a top-level `imports:` (see
[Multi-file IDLs](/reference/idl/#multi-file-idls)), and a Rust producer's
exported items can live in any module or file of the crate. Either way the
library is one namespace: names are unique across it, and no file or module
appears in a C symbol or a binding's API.

## Can two WeaveFFI libraries live in one process?

Yes. Every symbol, type, macro, package, and environment variable is named
after the library's own prefix and name (`kvstore_error`,
`KVSTORE_LIBRARY`), and none after WeaveFFI, so two libraries never
collide, whether linked statically or loaded dynamically. Each carries its
own copy of the small runtime.

## What happens if the bindings and the library drift apart?

They refuse to work together. Every generated consumer compares the library's
ABI revision with the one it was generated against, and calls the contract
function of every declaration it was generated with, checking that it exists
and returns the same signature hash. Bindings that load the library at run
time, and C++, raise a catchable load error naming the declaration that's
missing or changed. Swift and Go have a check function to call at startup
(otherwise the first call stops the process or panics), and in C you call
`{p}_contract_check()` yourself. A declaration that's missing altogether fails
to link in C, C++, Swift, and Go. The hashes cover declaration names, types,
and flags, but not parameter or field names, documentation, or declaration
order, so editing doc comments or renaming a parameter never breaks a deployed
binding, and neither does adding a function, method, type, or error code, or
appending a callback method to its interface. In CI, `weaveffi generate
--check` catches stale committed bindings before they ship.

## Does the CLI parse my Rust source?

No. WeaveFFI's attributes embed a description of each declaration in the
library they're compiled into, and `weaveffi generate` builds the crate and
reads that description back out of the library, so macros, type aliases,
`#[cfg]`, and Cargo features are already resolved and the bindings match the
build exactly. `weaveffi
extract` prints it as an IDL. See [Library Mode](/guides/extract/).

## Can I customize the generated code?

Through `weaveffi.toml`: package metadata, per-target names (the Swift
module, the Kotlin package, the Go module path, each set with `name`), and
target-specific options. Run formatters as a separate step after
`weaveffi generate`. See
[Project Configuration](/guides/config/). Changing the C ABI itself is a
generator contribution; see the [architecture guide](/architecture/).

## Does it work with Flutter?

The Dart target emits `dart:ffi` bindings with a `pubspec.yaml` usable from
Flutter and plain Dart on every platform that supports `dart:ffi`. `weaveffi
package --target dart` bundles the desktop libraries under
`native/<platform>/`; for iOS and Android you add the library to the Flutter
app's native build yourself, since Flutter's native-assets build isn't
generated yet. For the web, use the WebAssembly target. See
[Dart](/generators/dart/), including a caution about callback interfaces on
Dart 3.14 and newer.

## Is it Windows-friendly?

The CLI is plain Rust and runs on Windows, and the workspace's tests run on
Windows in CI. Headers carry a `{P}_API` macro that resolves to
`__declspec(dllimport)` for consumers and `dllexport` when a C or C++
producer defines `{P}_BUILD`, and every loader knows the `{library}.dll`
naming. The conformance harness runs every language on Linux and macOS, and
the Python, .NET, and Node.js lanes on Windows too; Windows lanes for the
other languages are on the
[roadmap](/roadmap/#windows-lanes-for-every-language-planned).

## How do I distribute the native library?

Build it per platform and let `weaveffi package` bundle it into each
ecosystem's package layout (npm platform packages, platform wheels, NuGet
`runtimes/`, an XCFramework, and so on), then publish with each ecosystem's own
tools. Generated manifests take their name and version from `[package]`, and a
target's `name` option overrides the name (Go and SwiftPM take the version from
the git tag). See [Packaging](/guides/packaging/).

## Who owns an object, and when is it freed?

The producer reference-counts it. Each wrapper holds one strong reference and
releases it through the language's disposal idiom (`close()`, `Dispose()`,
`deinit`, a destructor), with a garbage-collector backstop; the object is
freed when the last reference anywhere goes. Objects returned, yielded,
delivered, or passed to a callback are references the receiver adopts;
objects passed to the producer are borrowed. See
[Errors and Memory](/guides/errors-and-memory/#objects).

## Which executor runs my async functions, and how does cancellation work?

By default, Tokio (the `weaveffi` crate's default `tokio` feature): the current
runtime when the call is made from inside one, otherwise one the library
creates. With `default-features = false`, each call runs on a thread of its
own. `weaveffi::set_spawner` installs any other executor and overrides both.
Consumers see their native async idiom. For a function declared cancellable (a
`weaveffi::CancelToken` parameter, or `cancellable: true` in an IDL),
cancelling it (a Swift `Task`, a Kotlin coroutine, an `AbortSignal`, a
`CancellationToken`, a Go `context`) cancels the native call: the runtime drops
the future and completes with the cancelled code, which surfaces as the
language's cancellation error. See [Async and Cancellation](/guides/async/).

## What's the license?

MIT OR Apache-2.0, at your option. Generated code carries no license header
of its own and is yours to license as you like.
