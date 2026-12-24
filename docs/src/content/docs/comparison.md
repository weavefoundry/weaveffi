---
title: "Comparison"
description: "Side-by-side comparison of WeaveFFI against UniFFI, Diplomat, cbindgen, swift-bridge, napi-rs, wasm-bindgen, SWIG, and autocxx."
---

WeaveFFI sits in a crowded ecosystem of FFI tooling. This page is an honest,
side-by-side look at how it compares to the projects you're most likely to
evaluate against it:

- [**UniFFI**](https://github.com/mozilla/uniffi-rs), Mozilla's multi-language generator;
- [**Diplomat**](https://github.com/rust-diplomat/diplomat), the Rust-to-many-languages tool
  behind ICU4X;
- [**cbindgen**](https://github.com/mozilla/cbindgen) plus hand-written glue;
- the single-language bridges
  [**swift-bridge**](https://github.com/chinedufn/swift-bridge),
  [**napi-rs**](https://github.com/napi-rs/napi-rs), and
  [**wasm-bindgen**](https://github.com/wasm-bindgen/wasm-bindgen);
- the C- and C++-first generators [**SWIG**](https://www.swig.org/) and
  [**autocxx**](https://github.com/Choochmeque/autocxx).

[Other tools](#other-tools) covers interoptopus, flapigen, flutter_rust_bridge, PyO3 with
maturin, cxx, and Crubit.

> All comparisons reflect the public state of each project in December 2026
> (WeaveFFI C ABI revision 6, schema `0.13.0`). If something here is out of
> date or unfair to a project, please open a PR.

## When to choose something else

- **You only need Kotlin, Swift, and Python and want maximum maturity, or
  you need async callbacks**: use UniFFI.
- **You only need a C header for a Rust crate**: use cbindgen.
- **You ship to exactly one of Swift, Node.js, Python, the browser, or Dart**: use
  swift-bridge, napi-rs, PyO3 with maturin, wasm-bindgen, or flutter_rust_bridge
  respectively.
- **You need Rust and C++ calling each other in one codebase**: use cxx.
- **You need only C#, or only Java and C++**: interoptopus or flapigen may
  be enough.
- **You're wrapping a large existing C++ codebase from Rust**: use autocxx (or
  cxx plus bindgen directly).
- **You want bindings generated from C or C++ headers, or your target is Lua, Tcl,
  R, Octave, Perl, or PHP**: use SWIG.
- **You have a C++ library and ship only to Python**: use
  [pybind11](https://github.com/pybind/pybind11) or
  [nanobind](https://github.com/wjakob/nanobind).
- **You want a Rust-only bridge crate with borrowed-reference semantics and a
  polished C++ backend**: use Diplomat (`#[diplomat::bridge]`, from the
  `rust-diplomat/diplomat` repository).

## WeaveFFI vs. UniFFI and other tools

WeaveFFI's distinguishing bet is *one language-neutral IDL, one C ABI, eleven
generators*:

- **Any producer.** It can be Rust, with WeaveFFI's attributes writing the ABI
  for you, or anything else that can export C symbols. A Rust producer's API is
  read from the library it compiled (library mode, as in UniFFI).
- **Shared objects.** Interface objects are reference counted (`Arc<T>`), as in
  the Rust-first tools. They can be shared between wrappers and nested inside
  records, lists, maps, optionals, iterators, and async results.
- **Callbacks.** Callback interfaces let the producer call consumer code
  through a vtable whose methods can return any value and raise typed errors.
- **Standalone packages.** Consumers never install WeaveFFI, and
  `weaveffi package` turns the builds into installable artifacts for every
  ecosystem.
- **Your names.** Every symbol and package is named after the library, never
  after WeaveFFI, so several WeaveFFI-built libraries can share a process.
  ([Static ones need care](/faq/#can-two-weaveffi-libraries-live-in-one-process).)

The honest flip side is that WeaveFFI is pre-1.0 and its type system is
deliberately smaller than UniFFI's: no user-defined generics or trait
objects, custom types only on the producer side (bindings see the type's
builtin representation), and no async callback methods. The
[roadmap](/roadmap/) lists what's planned.

## At a glance

Legend: ✓ = first-class support; *partial* = supported with caveats, on a
subset of backends, or via extensions; ✗ = not supported; *manual* = you write
it by hand; *n/a* = not applicable to that tool's scope.

| Feature                            | **WeaveFFI** | **UniFFI** | **Diplomat** | **cbindgen + glue** | **swift-bridge** | **napi-rs** | **wasm-bindgen** | **SWIG** | **autocxx** |
|------------------------------------|--------------|------------|--------------|---------------------|------------------|-------------|------------------|----------|-------------|
| Producer language                  | Rust, C, C++, Zig (anything with a C ABI) | Rust | Rust | Rust | Rust | Rust | Rust | C / C++ | C++ (consumed from Rust) |
| Input                              | YAML / JSON IDL (one or several files) or annotated Rust (read from the built library) | UDL or proc-macros (read from the built library or, since 0.33, from Rust source) | annotated Rust bridge crate | Rust source | annotated Rust bridge module | annotated Rust | annotated Rust | C/C++ headers + `.i` file | C++ headers |
| Consumer languages                 | C, C++, Swift, Kotlin, Node.js, Wasm/JS, Python, .NET, Dart, Go, Ruby | Kotlin, Swift, Python, Ruby first-party; C, C++, C#, Go, Dart, Java, Kotlin Multiplatform, Node.js, and React Native and web (`uniffi-bindgen-react-native`), among others, as external bindgens | C, C++, JS/TS (Wasm), Dart, Kotlin (JNA), Python (nanobind), .NET (C#), and an experimental Rust backend | C, C++, and Cython declarations (you write the rest) | Swift | Node.js (plus a Wasm fallback for browsers) | JS/TS (Wasm) | many (Python, Java, C#, Ruby, Lua, Perl, PHP, R, ...) | Rust |
| Standalone C header                | ✓ (the contract every target shares) | partial (external `uniffi-bindgen-c`; UniFFI's own ABI is private) | ✓ (C backend) | ✓ (its purpose) | ✗ (private bridge header) | ✗ | ✗ | partial (experimental C target) | n/a |
| **Type system**                    |              |            |              |                     |                  |             |                  |          |             |
| Records / enums / optionals / lists / maps | ✓ (value buffers) | ✓ | partial (structs, C-like enums, `Option`, slices; no maps, no enums with data) | partial (structs and tagged enums; the rest is manual) | partial (transparent structs and enums, `Option`, `Vec`; no maps) | ✓ (`#[napi(object)]` structs, tagged unions, plain-object maps) | ✓ (`serde-wasm-bindgen` or classes) | ✓ | partial (POD structs by value; containers as opaque types) |
| Objects with methods               | ✓ reference counted, shareable, nestable | ✓ (`Arc<T>`) | ✓ (opaques, borrowed or owned) | manual | ✓ (opaque types) | ✓ (`#[napi]` classes) | ✓ (classes) | ✓ (classes) | ✓ (C++ classes) |
| Callback interfaces                | partial (vtable; synchronous, any return, `throws`, optional, failures as `Result`; limits in Node.js and Wasm; in Dart, only with SDK 3.10 through 3.13, where some uses crash) | ✓ (foreign traits; any return, `throws`, async) | partial (experimental; not Dart or JS; input-only) | manual fn pointers | partial (Rust can call methods on Swift classes, sync or async; `FnOnce` closures from Rust to Swift) | ✓ (`ThreadsafeFunction`) | ✓ (closures) | partial (directors, on most targets) | partial (closures as `std::function`, experimental subclassing) |
| Typed error domains                | ✓ (any number per library, open to new codes, payload fields; `throws` a domain or an untyped `any`) | ✓ (error enums) | ✓ (`Result`) | manual | ✓ (`Result`) | partial (JS `Error` with custom codes) | ✓ (`Result<T, E>`, any `E` that converts to `JsValue`) | partial (C++ exceptions via specifications or `%catches`) | ✓ (`throws!` returns `Result`) |
| Async functions                    | partial (callback ABI, pluggable spawner, native cancellation on every target but Wasm; calls block in Go and Ruby, and a Wasm future can't wait for anything outside the call) | ✓ (poll-based, foreign executors; no built-in cancellation) | ✗ | manual | ✓ (both directions) | ✓ (Tokio or a custom runtime) | ✓ (`Promise`) | ✗ | ✗ |
| Iterators                          | ✓ (`iter<T>`, lazy on every target) | ✗ (materialize or use a trait) | partial (native iterators on most backends) | manual | ✗ | partial (sync and async, experimental) | partial (Rust consumes JS iterators; exporting one is by hand) | partial | ✓ (C++ ranges via `iterable!`) |
| Generics / trait objects           | ✗ (fixed set of built-in shapes) | partial (traits, no generics) | partial (traits on some backends) | partial (generic types; no generic functions or trait objects) | partial | ✗ | partial (imported JS types only) | ✓ (templates via `%template`) | partial (template instantiations via `concrete!`) |
| Multi-file / multi-crate definitions | partial (an IDL split across files with `imports:`, or one crate's modules; no types shared between libraries) | ✓ (external types across crates) | partial (one bridge crate, many modules) | n/a | partial (many bridge modules, types shared with `already_declared`) | n/a | n/a | ✓ (`%include`) | ✓ |
| **Workflow**                       |              |            |              |                     |                  |             |                  |          |             |
| Standalone CLI                     | ✓ (`cargo install weaveffi-cli`) | `uniffi-bindgen` (usually a small binary in your own project) | `diplomat-tool` | ✓ | `swift-bridge-cli` | `napi` CLI (npm) | `wasm-bindgen-cli` | system package | cargo build |
| Publishable per-ecosystem packages | ✓ (`weaveffi package`: wheels, npm tarballs, gems, an XCFramework SwiftPM package, a `.nupkg`; Gradle, pub, and Go as ready-to-publish directories) | partial (via companion tools: `cargo-swift`, `maturin`, `uniffi-bindgen-react-native`) | partial (can write project files for Kotlin and .NET) | n/a | ✓ (SwiftPM) | ✓ (npm) | ✓ (npm via wasm-pack) | ✗ | n/a |
| Schema-checked IDL with JSON Schema | ✓ | ✗ | n/a | n/a | n/a | n/a | n/a | ✗ | n/a |
| Load-time ABI check                | ✓ (ABI revision plus a contract function per declaration; in C, only if you call the check) | ✓ (checksums) | ✗ | ✗ | ✗ | partial (Node-API level; opt-in package version check) | ✗ | ✗ | n/a |
| Generated-output drift check in CI | ✓ (`weaveffi generate --check`) | regenerate and diff | regenerate and diff | ✓ (`cbindgen --verify`) | build-time | build-time | build-time | regenerate and diff | build-time |
| Maturity                           | pre-1.0      | pre-1.0; shipping in Firefox and other Mozilla products for years | pre-1.0; shipping in ICU4X and V8 | pre-1.0, widely deployed | 0.1.x | 3.x, widely deployed | 0.2.x, ubiquitous | 30+ years | pre-1.0, community-maintained since 2026 |
| License                            | MIT OR Apache-2.0 | MPL-2.0 | MIT OR Apache-2.0 | MPL-2.0 | MIT OR Apache-2.0 | MIT | MIT OR Apache-2.0 | GPL-3.0 (generated code exempt) | MIT OR Apache-2.0 |

## Where competitors are stronger

Pick the right tool for the job. These are the places where another project
is ahead of WeaveFFI today.

- **UniFFI has the richer type system and more production mileage.** It
  ships in Firefox, Firefox Sync, Glean, and Nimbus and has years of
  battle-testing across iOS, Android, and desktop. If your matrix is Kotlin,
  Swift, and Python and you want maximum maturity, UniFFI is the safer pick. It
  also has:
  - **Async callbacks.** Its foreign traits can be `async`; WeaveFFI's
    callback-interface methods can return any type and `throw`, but are
    synchronous.
  - **Consumer-side custom types.** They can map to a type in each language;
    WeaveFFI's are converted only on the producer side.
  - **Zero-copy bytes.** In Kotlin, a synchronous function's `&[u8]` argument borrows a
    direct `ByteBuffer`, which WeaveFFI copies. In Kotlin, Swift, and Python, such a
    function can also write to the caller's buffer through `&mut [u8]`, which WeaveFFI
    doesn't accept.
  - **JNI for Kotlin.** An experimental generator calls Rust through JNI; WeaveFFI's
    Kotlin target always uses JNA.
  - **External types across crates.** A WeaveFFI library is one namespace: one
    IDL, possibly split across files, or one Rust producer crate.
  - **More companion tools.** `cargo-swift` builds the XCFramework and SwiftPM
    package, `maturin` builds Python wheels, and `uniffi-bindgen-react-native`
    targets React Native, the web, and Node.js. `weaveffi package` does the
    first two jobs itself, but WeaveFFI has no React Native target.
- **Diplomat has the more proven C++ and JS story for a Rust library.**
  It powers ICU4X and the C++ API of the `temporal` crate, which V8 uses. Its
  bridge-crate model keeps everything in Rust, and its
  C++ backend is polished for slotting into existing C++ builds. Its opaques
  support borrowed as well as owned references, which WeaveFFI doesn't
  model (every WeaveFFI object crossing is a strong reference). Diplomat has
  no async support and no maps, its enums can't carry data, and callbacks
  exist only on some backends.
- **cbindgen is simpler if all you want is a C or C++ header.** WeaveFFI generates
  a C header *and* ten other targets. If you only consume the C surface from
  C or C++ code, cbindgen has less ceremony, no IDL, and a smaller footprint.
  You write the object lifecycle, error channel, and any callback plumbing
  yourself.
- **swift-bridge, napi-rs, and wasm-bindgen are deeper in their one
  language.** Each exposes idioms WeaveFFI's common denominator can't.
  swift-bridge bridges transparent Swift structs, and async functions in *both*
  directions. napi-rs gives you the full N-API surface (`ThreadsafeFunction`,
  typed arrays, `AsyncTask`, sync and async iterators) and Tokio integration.
  wasm-bindgen talks to the whole Web platform through `web-sys` and `js-sys`,
  and runs futures on the JS event loop. If you ship to exactly one
  of those ecosystems, the dedicated bridge is the better fit.
- **The single-language tools package better for their one ecosystem.**
  `maturin` (with PyO3) and napi-rs's CLI build wheels and npm packages for
  every platform from one CI matrix with years of edge cases handled;
  `weaveffi package` is newer.
- **SWIG covers languages WeaveFFI doesn't.** Lua, Tcl, R, Octave, Perl, PHP,
  Java: if your target is exotic, SWIG probably has a generator, and it reads
  C and C++ headers directly so you author no IDL. It also handles C++
  templates.
- **autocxx is built for wrapping an existing C++ library.** It reads your
  C++ headers and uses bindgen plus cxx under the hood. Google no longer
  maintains the original repository, and development continues in a
  [community fork](https://github.com/Choochmeque/autocxx). WeaveFFI doesn't
  parse C++; you describe the surface you want to expose and implement the
  generated header.

### WeaveFFI's own limits

- **The Wasm target is single-threaded.** The default
  `wasm32-unknown-unknown` build has no threads, so async functions are
  polled inline until they finish. A future that waits on something outside the
  call fails with `-1`, there's little for an `AbortSignal` to cancel, and
  callback-interface methods fire only while a call into the module is on the
  stack. wasm-bindgen's `wasm-bindgen-futures` integrates
  with the JS event loop natively.
- **Dart callbacks don't work on current Dart.** Since Dart 3.14, a
  library that declares a callback interface needs an experimental VM flag, so
  its Dart consumers have to stay on 3.13 or earlier. Even there, some ordinary
  uses [crash the process](/generators/dart/#callback-crashes), and a callback that
  returns a value fails if the producer calls it from another thread.
- **Node.js, Go, and Ruby have limits too.** In Node.js, a callback from another thread
  [waits for the event loop](/generators/node/#threading) and can deadlock. In Go and
  Ruby, an async call blocks the goroutine or thread that makes it.
- **No formal stability guarantee yet.** WeaveFFI is pre-1.0, and its
  schema and C ABI may change between minor releases (see
  [Stability](/stability/)). Revision 6 is designed to grow additively. napi-rs
  and cxx are past 1.0, and SWIG promises strong backward compatibility for
  its supported languages. UniFFI, cbindgen, and wasm-bindgen are pre-1.0
  too, but have far longer production track records.
- **Not every target is equally mature.** C, C++, Swift, Kotlin, Python,
  Node.js, and .NET are Tier 1; Go, Ruby, Dart, and WebAssembly are Tier 2
  and may lag Tier 1 on new ABI work (see
  [Target tiers](/stability/#target-tiers)). CI runs the Swift and Kotlin tests on
  desktop systems, not on iOS or Android.

## When to choose WeaveFFI

WeaveFFI is the right pick when you want:

1. **One source of truth for many languages.** If your library has to land in
   npm *and* SwiftPM *and* PyPI *and* NuGet *and* pub.dev *and* RubyGems
   *and* a Go module *and* a Gradle artifact, that's the WeaveFFI sweet spot.
   UniFFI and Diplomat cover a smaller set out of the box, though third-party generators
   add the rest for UniFFI. The single-language bridges don't try.
2. **A native library that isn't (only) Rust.** You can write the producer in Rust
   (with WeaveFFI's attributes generating the ABI for you), C, C++, Zig, or any other
   language that exports C symbols. A library you already have [needs
   wrappers](/guides/c-producer/). UniFFI, Diplomat,
   swift-bridge, napi-rs, and wasm-bindgen assume Rust; autocxx assumes C++.
3. **Objects that behave the same everywhere.** Interfaces are reference
   counted, with deterministic release (`close()`, `Dispose()`, `deinit`, RAII)
   and a garbage-collector backstop on every managed target. On all eleven
   targets, an object can go inside a record, a list, a map, an optional, an
   iterator, or an async result.
4. **Callback interfaces without hand-written trampolines.** Declare the
   methods once and each target gets a protocol, interface, or abstract class
   to implement; the producer receives an `Arc<dyn Trait>` it can retain and
   call from any thread. Methods can return strings, records, and objects. A
   consumer-side exception reaches the producer as a typed domain error (when
   the method throws one) or through `From<ForeignError>`, which it can
   propagate to the original caller with `?`. Node.js, Dart, and WebAssembly
   [have limits](/generators/#capability-matrix).
5. **Standalone, publishable consumer packages.** Generated packages are
   self-contained; `weaveffi build` cross-compiles a Rust producer per platform
   and `weaveffi package` bundles it into wheels, npm tarballs, gems, an
   XCFramework SwiftPM package, a NuGet package, and Gradle, pub, Go, and
   C/C++ distributions. There's no "install WeaveFFI" step on the consumer
   side.
6. **Idiomatic per-target output, not a lowest-common-denominator API.** Async
   functions become `async/await` in Swift, `Promise`s in Node and Wasm,
   `suspend fun` in Kotlin, `async def` in Python, `Task<T>` in C#, and
   `Future<T>` in Dart, all from the same `async: true` flag. (In Go and Ruby, the call
   blocks instead.) Rust producers can plug their own executor with
   `weaveffi::set_spawner`. When the function is
   declared cancellable, cancelling the awaiting task or coroutine, or aborting
   its `AbortSignal`, cancels the native call.
7. **A CI-first CLI.** `validate`, `generate --check`, `extract`, `schema`,
   `build`, and `package` are designed to drop into pipelines, and every
   generator's output is byte-for-byte deterministic. Generated consumers refuse a
   library with a different ABI revision or a changed declaration (in C, only if you
   call the check function). The check is per declaration, so adding one never breaks a
   deployed binding.

## Other tools

- [**interoptopus**](https://github.com/ralfbiedert/interoptopus) generates C# bindings from annotated Rust (`#[ffi]`), with
  patterns for services, async, data enums, and callbacks. Its C and Python
  backends are currently suspended, and a separate crate covers Delphi. Libraries
  are written in Rust, though experimental plugins can load .NET code into a Rust
  app. It covers fewer languages than WeaveFFI, and C# is its focus.
- [**flapigen**](https://github.com/Dushistov/flapigen-rs) (formerly rust_swig) generates Java (JNI) and C++ bindings
  from a declarative `foreign_class!` description that the producer's build
  script processes. It's a good fit when exactly those two consumers matter.
- [**PyO3**](https://github.com/PyO3/pyo3) with [**maturin**](https://github.com/PyO3/maturin) builds a native
  CPython extension module from Rust: Python classes, exceptions, iterators,
  and async integration (through `pyo3-async-runtimes`), with direct access to
  the Python object model and wheels for every platform. For a Python-only
  library it's deeper and better integrated than any
  multi-language tool, WeaveFFI's Python target included.
- [**flutter_rust_bridge**](https://github.com/fzyzcjy/flutter_rust_bridge) generates
  Dart bindings from ordinary Rust code, for Flutter apps on mobile, desktop, and the web,
  and for Dart alone. It supports async functions, streams, trait objects, and Dart
  closures that Rust can call. For a Rust library that ships only to Dart, it's more
  complete than WeaveFFI's Dart target.
- [**Crubit**](https://github.com/google/crubit) generates bindings between Rust and C++
  in both directions from the crates and headers themselves, with no bridge module. It has
  no binary releases yet, and it needs a recent Rust toolchain with the `rustc-dev`
  component.
- [**cxx**](https://github.com/dtolnay/cxx) is a safe, statically checked bridge between Rust and C++ in both
  directions (`#[cxx::bridge]`), sharing types like `String`, `Vec`, and
  `unique_ptr` without a hand-written C layer in between. If both sides are
  your own Rust and C++, it gives stronger guarantees than WeaveFFI's C++
  target, which wraps a C ABI.

## Migrating to or from WeaveFFI

WeaveFFI's IDL is intentionally close to UniFFI's UDL surface area (records,
enums, interfaces, callback interfaces, error enums, `async`), which makes
hand-porting straightforward in either direction. There's no automatic UDL to
WeaveFFI converter today. A Rust crate that uses UniFFI's macros maps like this:

| UniFFI | WeaveFFI |
|---|---|
| `uniffi::setup_scaffolding!()` | `weaveffi::export_runtime!()` |
| `#[uniffi::export]` | `#[weaveffi::export]` |
| `#[derive(uniffi::Record)]` | `#[weaveffi::record]` |
| `#[derive(uniffi::Enum)]` | `#[weaveffi::enumeration]`, with named fields only |
| `#[derive(uniffi::Error)]` | `#[weaveffi::error]`, with a positive number for every variant |
| `#[derive(uniffi::Object)]` | `#[weaveffi::interface]` |
| `#[uniffi::constructor]` | nothing: a function that returns `Self` is a constructor |
| a callback interface or foreign trait | `#[weaveffi::callback_interface]`, whose methods all return a `Result` |
| `uniffi::custom_type!` | `#[weaveffi::custom]` |
| a trait that Rust implements | an [interface](/guides/producer-macro/#interfaces) that holds it |
| types from another UniFFI crate | none: a library is one crate |
| default arguments | none |
| `Duration` and `SystemTime` | a [custom type](/guides/producer-macro/#types-that-dont-cross) |

The generated names and package layouts differ, so the app code that calls the
library changes too.

To reimplement a Rust producer in another language, start from the IDL that
`weaveffi extract` prints from its built library (see [Library
Mode](/guides/extract/)). [Writing a Producer in C or
C++](/guides/c-producer/) shows how to implement the generated header.
