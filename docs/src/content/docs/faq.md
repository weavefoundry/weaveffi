---
title: "FAQ"
description: "Answers to common questions about WeaveFFI's design, performance, error handling, async executors, and licensing."
---

## Why not UniFFI?

[UniFFI](https://mozilla.github.io/uniffi-rs/) is excellent and ships in
production at Mozilla. If you need only Swift, Kotlin, and Python and want
maximum maturity, it's the safer pick. WeaveFFI exists for a different set of
needs:

- eleven first-party targets from one definition;
- a producer written in any language with a C ABI (the generated header is a
  public contract, not private scaffolding);
- a standalone CLI built for CI;
- a schema-checked YAML or JSON IDL.

UniFFI is still ahead on async callback methods, consumer-side custom types,
and cross-crate type imports. See the [comparison](/comparison/) for the full
table.

## Can I use it with a C or C++ codebase?

To *consume* a library from C++, `--target cpp` emits a header-only RAII API
with `std::optional`, `std::vector`, `std::future`, exceptions, and a
`CMakeLists.txt`; see [C++](/generators/cpp/).

To *expose* an existing C or C++ library, describe the surface in an IDL and
implement the generated C header with wrappers that call your library.
[Writing a Producer in C or C++](/guides/c-producer/) shows how. You don't need Rust for
this if you install the CLI from a [GitHub
release](https://github.com/weavefoundry/weaveffi/releases).

WeaveFFI doesn't parse C or C++ headers. To generate wrappers from C++ headers, look at
[SWIG](https://www.swig.org/), or at
[autocxx](https://github.com/Choochmeque/autocxx) if the caller is Rust.

## Does it support generics?

Through built-in shapes rather than user-defined generics. `T?`, `[T]`, and
`{K:V}` nest in each other and hold records, enums, and objects (`[Store]`,
`{string:Store}`), and a function can return `iter<T>`, a lazy sequence
(`iter<Store>`). Map keys are integers, bools, strings, or C-style enums.
Arbitrary generics would push type erasure into every generator; trait-object
interfaces are on the [roadmap](/roadmap/).

## What's the runtime overhead?

A call costs the marshalling of its arguments, one `extern "C"` call, and the
marshalling of its result. Every value crosses as one C value, so performance
depends mostly on what you pass:

- **Scalars** pass by value, and optional scalars as a small `{has, value}`
  struct.
- **Strings and bytes** pass as a borrowed pointer and length, so the producer
  copies only what it keeps. Kotlin, Ruby, Dart, and WebAssembly first copy them
  into memory the library can read. Python, .NET, and Node.js convert each string to
  a new UTF-8 buffer, but don't copy bytes.
- **Numeric lists** pass the same way, as typed arrays the producer reads in
  place: a `&[f64]` parameter borrows memory the binding passes without copying it.
  Kotlin, Ruby, Dart, and WebAssembly first copy their own array into that memory,
  and so do Python and Node.js unless you pass the matching typed array.
- **Objects** pass as one pointer.
- **Records and other collections** are encoded into one [value
  buffer](/reference/value-buffers/) per value.
- **Returned strings, bytes, and numeric lists** are copied twice: into memory the runtime
  allocates, and from there into the caller's own type. (C reads the first copy in place.)
  To send a lot of data in pieces, return an
  [iterator](/guides/producer-macro/#iterators) of chunks.
- **Async calls** add a completion callback and whatever executor drives the
  future.
- **Python and Kotlin calls** go through `ctypes` and JNA, which cost more per call than a
  compiled extension or a JNI binding. Instead of calling in a tight loop, pass a list.
- **Callbacks** cost a call in the other direction, with the same marshalling.
- **Loading** calls one tiny function per declaration, once, to check that the library
  matches.

In Rust, take large arguments as `&[u8]`, `&str`, or `&[f64]`. A `Vec<u8>`, `String`, or
`Vec<f64>` parameter is copied before your function runs.

The runtime itself is a small module inside the `weaveffi` crate. The
`leak-check` counters cost an atomic update per counted operation and are off
by default.

WeaveFFI has no benchmarks of calls yet, only of the generator, so time your own. As a
rough guide, on an Apple M3, a call that adds two integers takes about 0.1 µs or less in
Swift and Go, and 0.7 µs in Python. One that takes and returns a short string takes a few
times as long.

## Can I pass untrusted data through the bindings?

Yes, as ordinary values. Your program hands over a string, a number, or a record, and the
bindings encode it. A Rust library checks what it receives: invalid UTF-8, an undeclared
enum value, or a malformed [value buffer](/reference/value-buffers/#decoding) fails the
call with [code `-3`](/guides/errors-and-memory/#marshalling-failures). A library in
another language must [make most of these checks
itself](/guides/c-producer/#what-to-check-yourself). (In C, you pass each pointer and
length yourself, and the library trusts them.)

Check these first:

- **Size.** Nothing limits a string or a list, and a Rust library that [runs out of
  memory](/guides/errors-and-memory/#panics) ends the process.
- **Depth.** A deeply nested value [can overflow the
  stack](/reference/idl/#type-positions).
- **Numbers in Dart.** One that doesn't fit its type [wraps
  around](/generators/dart/#type-mapping).

In Swift and Go, a failure [stops the
program](/guides/errors-and-memory/#the-trap-policy) if the function declares no errors,
so a library should declare them on each function that takes outside data. What a value
means, such as whether a path is allowed, is also for the library to check.

## How are errors propagated?

In the C ABI, a synchronous call takes an error out-parameter, and an async
call receives its error in its completion callback. Positive codes belong to
the error domain the function throws; negative codes are the runtime's
(untyped, panic, marshalling, callback failure, cancelled). What the caller
sees depends on the declaration:

- A function declared `throws: KvError` (a `Result<T, KvError>` in Rust)
  surfaces the domain's codes as typed errors in every language, and a code
  added after the bindings were generated as the domain's base error.
- A function declared `throws: any` (a `Result` with an untyped error such as
  `String`, `weaveffi::Error`, or `anyhow::Error`) surfaces its failure as the
  package's root error with a message.
- A function without `throws` traps on failure, since a failure there is a bug. (An
  async Go function returns the error instead.)

See [Errors and
Memory](/guides/errors-and-memory/#domain-errors-and-the-trap-channel).

## Can I split an API across files or modules?

Yes. An IDL can list other files under a top-level `imports:` (see
[Multi-file IDLs](/reference/idl/#multi-file-idls)), and a Rust producer's
exported items can live in any module or file of the crate. Either way the
library is one namespace: names are unique across it, and no file or module
appears in a C symbol or a binding's API.

## Can two WeaveFFI libraries live in one process?

Yes. Every symbol, type, macro, package, and environment variable is named
after the library's own prefix and name (`kvstore_error`,
`KVSTORE_LIBRARY`), and none after WeaveFFI, so their names never collide. Each
carries its own copy of the small runtime.

If you link both statically, as packaged Swift libraries are, build them with the same
Rust version and without `lto = true` (`lto = "thin"` works). Otherwise, the app can fail
to link with `duplicate symbol '_rust_eh_personality'` ([issue
184](https://github.com/weavefoundry/weaveffi/issues/184)).

## What happens if the bindings and the library drift apart?

They refuse to work together. The bindings check two things before the first
call: that the library has the ABI revision they were generated against, and that
every declaration they were generated with still exists and has the same signature
hash. Most targets then raise a catchable load error naming the declaration that's
missing or changed. In Swift, Go, and C, call a check function at startup. Without
it, the first call stops a Swift process or panics in Go, and in C nothing is
checked. [Errors and Memory](/guides/errors-and-memory/#load-time-checks) has the
details.

Adding a function, an interface member, a type, or an error code never breaks a deployed
binding, and neither does editing doc comments. [Change a published
API](/guides/packaging/#change-a-published-api) lists which changes are safe. In CI,
`weaveffi generate --check` catches stale committed bindings before they ship.

## Does the CLI parse my Rust source?

No. WeaveFFI's attributes embed a description of each declaration in the
library they're compiled into, and `weaveffi generate` builds the crate and
reads that description back out. Macros, type aliases, `#[cfg]`, and Cargo
features are already resolved by then, so the bindings match the build exactly.
`weaveffi extract` prints the description as an IDL. See [Library
Mode](/guides/extract/).

## Can I customize the generated code?

Through `weaveffi.toml`: package metadata, per-target names (the Swift
module, the Kotlin package, the Go module path, each set with `name`), and
target-specific options (see [Project Configuration](/guides/config/)). Don't run a
formatter on the output directory: `weaveffi generate --check` reports every file it
changes, and the next `weaveffi generate` undoes its work. Changing the C ABI itself is a generator contribution; see the
[architecture guide](/architecture/).

## Does it work with Flutter?

Yes, through the [Dart target](/generators/dart/). Android and iOS need an extra step, and
for the web, use the WebAssembly target. If your library uses callback interfaces, read
the [warning about callbacks](/generators/dart/#callback-crashes) first.

- **Desktop.** `weaveffi package --target dart` bundles the libraries under
  `native/<platform>/`. A compiled app needs that folder [shipped with
  it](/generators/dart/#packaging).
- **iOS and Android.** Add the library to the Flutter app's native build yourself, because
  Flutter's native-assets build isn't generated yet.

The same package works in plain Dart.

## Is it Windows-friendly?

The CLI is plain Rust and runs on Windows, and the workspace's tests run on
Windows in CI. Generated headers carry an export macro (`KVSTORE_API` for a
library named `kvstore`) that resolves to `__declspec(dllimport)` for consumers
and `dllexport` when a C or C++ producer defines `KVSTORE_BUILD`. Every loader
looks for the Windows file name, `kvstore.dll`. [Getting
Started](/getting-started/#on-windows) says how its commands differ on Windows.

The conformance harness runs every language on Linux and macOS, and the
Python, .NET, and Node.js lanes on Windows too. Windows lanes for the other
languages are on the [roadmap](/roadmap/#windows-lanes-for-every-language-planned).

## How do I distribute the native library?

Build it per platform and let `weaveffi package` bundle it into each
ecosystem's package layout (npm platform packages, platform wheels, NuGet
`runtimes/`, an XCFramework, and so on), then publish with each ecosystem's own
tools. Generated manifests take their name and version from `[package]`, or from a
Rust crate's `Cargo.toml` where `[package]` doesn't set them. A target's `name` option
overrides the name, and Go and SwiftPM take the version from the git tag. See [Packaging](/guides/packaging/).

## Who owns an object, and when is it freed?

The producer reference-counts it. Each wrapper holds one strong reference and
releases it through the language's disposal idiom (`close()`, `Dispose()`,
`deinit`, a destructor), with a backstop in languages that have a garbage
collector. The object is freed when the last reference anywhere goes.

Whoever receives an object from the producer (as a return, an async result, an
iterator element, or a callback argument) owns one reference to it. An object you
pass as an argument is only borrowed for the call. One that a callback returns, or
that's inside a record or collection, gives the producer a reference of its own. See [Errors and
Memory](/guides/errors-and-memory/#objects).

## Which executor runs my async functions, and how does cancellation work?

By default, Tokio (the `weaveffi` crate's default `tokio` feature): the current
runtime when the call is made from inside one, otherwise one the library
creates. With `default-features = false`, each call runs on a thread of its
own. `weaveffi::set_spawner` installs any other executor and overrides both.

Consumers see their native async idiom. A function is cancellable when it takes
a `weaveffi::CancelToken` parameter in Rust or sets `cancellable: true` in an
IDL. Cancelling it through the consumer's own idiom (a Swift `Task`, a Kotlin
coroutine, an `AbortSignal`, a `CancellationToken`, a Go `context`) cancels the
native call: the runtime drops the future, and the call fails with a
cancellation error. See [Async and Cancellation](/guides/async/).

## What's the license?

MIT OR Apache-2.0, at your option. Generated code carries no license header
of its own and is yours to license as you like.

A Rust library also contains the `weaveffi` crate and, by default, Tokio (MIT), which
keep their own licenses. Some packages also have a dependency:

- **Node.js:** koffi (MIT).
- **Kotlin:** JNA (Apache-2.0 or LGPL-2.1-or-later) and, for async functions,
  kotlinx.coroutines (Apache-2.0).
- **Ruby and Dart:** each language's own package named `ffi` (BSD-3-Clause).
