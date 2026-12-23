---
title: "Generators"
description: "Compare WeaveFFI's eleven language targets: how each reaches the C ABI, finds the library, reports a mismatch, and is tested."
---

WeaveFFI ships eleven generators, one per target. Every one implements the
whole IDL (schema 0.13.0) on C ABI revision 6: records, C-style and rich enums,
reference-counted objects in every position, callback interfaces, optionals,
lists, maps, open error domains and `throws: any`, async functions with
cancellation, and lazy iterators.

Each generator:

- names its output from the library's [identity](/reference/naming/#identity);
- binds to the native library `{library}`;
- checks the library against the bindings: the ABI revision, and the
  [contract](/reference/abi/#the-contract) of every declaration (the
  [matrix](#capability-matrix) says how each target reports a mismatch);
- writes a tree under `{out}/{target}/` that builds with the language's normal
  tooling.

No target needs a compiled glue library of its own: each binds the C ABI through
its language's own foreign-function interface, so `weaveffi build` compiles only
the producer's library. (Go's bindings include a short cgo preamble, which
`go build` compiles.) A target reaches that library in one of two ways:

- C, C++, Swift, and Go **link** the library when the consumer builds. They
  call its functions directly, so a missing declaration fails to link.
- The other targets **load** it at run time and resolve each function by name.
  They accept a full path to it in the `{P}_LIBRARY` environment variable
  (`KVSTORE_LIBRARY`; for WebAssembly, only in Node.js).

## Tiers

Every target passes the same conformance lanes. **Tier 1** targets (C, C++,
Swift, Kotlin, Python, Node.js, and .NET) get ABI work first, and 1.0 will freeze
their APIs first. **Tier 2** targets (Go, Ruby, Dart, and WebAssembly) may
lag Tier 1 on new ABI work. See
[Stability](/stability/#target-tiers).

## Capability matrix

[Terms](#terms) explains the names in braces.

| Target | Tier | Reaches the C ABI through | Finds the library | A failed load-time check |
|--------|------|---------------------------|-------------------|--------------------------|
| [C](/generators/c/) | 1 | the header `{library}.h` (and `{library}_buffer.h`) | linked when built | `{p}_contract_check()` returns the first mismatch |
| [C++](/generators/cpp/) | 1 | a C++ API over the C header | linked when built | a catchable error |
| [Swift](/generators/swift/) | 1 | a SwiftPM package over the C header | linked when built | a check function that throws |
| [Kotlin](/generators/kotlin/) | 1 | JNA | loaded at run time | the load error |
| [Node.js](/generators/node/) | 1 | koffi | loaded at run time | the load error |
| [Python](/generators/python/) | 1 | `ctypes`, plus libffi closures for callback methods that return a structure | loaded at run time | the import error |
| [.NET](/generators/dotnet/) | 1 | P/Invoke (`[LibraryImport]`) | loaded at run time | the load error |
| [Go](/generators/go/) | 2 | cgo | linked when built | a check function that returns an `error` |
| [Ruby](/generators/ruby/) | 2 | the `ffi` gem | loaded at run time | the load error |
| [Dart](/generators/dart/) | 2 | `dart:ffi`, with [thread-affine](/guides/errors-and-memory/#thread-affine-callbacks) callback vtables | loaded at run time | the load error |
| [WebAssembly](/generators/wasm/) | 2 | the `wasm32` module's exports | the `.wasm` module, loaded at run time | the load error |

The language pages are authoritative for each target's package layout, type
mapping, names, async and cancellation surface, and toolchain versions.
Notes that apply across targets:

- **Objects.** Every wrapper owns one strong reference and keeps itself alive
  for the duration of each native call, so it can't be released mid-call. (C++
  is the exception: the caller keeps the wrapper alive.) Where a target has
  explicit disposal, disposing twice is a no-op, and using a disposed wrapper
  raises the target's usage error.
- **Typed errors.** A callable that throws a domain raises that domain's typed
  error. A code the bindings don't know (one a newer library added) raises the
  domain's base error with its code and message.
- **Untyped errors.** A `throws: any` callable raises the target's root error
  type (in Swift, `{Module}RuntimeError`) with code `-1`.
- **Traps.** A non-zero code from a callable that declares no errors is a
  [trap](/guides/errors-and-memory/#the-trap-policy).
- **Callbacks.** The producer may call a callback method from any thread, except
  Dart's value-returning methods. In Node.js, a call from another thread [waits for
  the event loop](/generators/node/#threading) and can deadlock. Dart callbacks
  [need Dart 3.10 through 3.13](/generators/dart/#configuration) and [can crash the
  process](/generators/dart/#callback-crashes). The implementation owns any object
  passed to it. Each binding sets its vtable's `size`, so a library that gained
  callback methods still accepts it.
- **Failed callbacks.** An implementation that raises a code of the method's own
  domain reports it with its fields. Any other failure is untyped: `-1` with its
  message, or `-4` from a method that declares no errors. (In Go, a panic is
  always `-4`; in Dart, a void method's exception never reaches the library.)
  Whichever code the binding set, a Rust producer receives an untyped failure as
  a `ForeignError` with code `-4` (`-3` for a returned value it can't accept).
  It reports the failure to its own caller as one of its domain's codes, or as
  `-1` from a `throws: any` function.
- **Async.** A cancelled call raises the language's cancellation error. Go
  and Ruby block the calling goroutine or thread while the native work runs
  elsewhere. See [Async and Cancellation](/guides/async/).

## Terms

The generator pages share these terms:

- **Producer** and **consumer**: the producer is the native library, usually a
  Rust crate. The consumer is the code that calls it, through generated
  bindings or the C header.
- **`{p}`**, **`{P}`**, and **`{library}`**: the library's C symbol prefix
  (`kvstore`), the same prefix uppercased (`KVSTORE`), and the native library's
  base name (`kvstore` for `libkvstore.so`). See
  [Naming](/reference/naming/#identity). `{I}` and `{Cb}` stand for the names
  of an interface and a callback interface, and `{prim}` for a scalar type
  (`{p}_opt_i64`).
- **Run**: a pointer and a length in bytes, `{p}_run` in C. Strings, bytes,
  typed arrays, and value buffers all cross the ABI as runs.
- **Typed array**: a list of `i8`, `i16`, `i32`, `i64`, `u16`, `u32`, `u64`,
  `f32`, or `f64`, which crosses as a run of its packed elements.
- **Value buffer**: the [serialized form](/reference/value-buffers/) of a
  record, a rich enum, or any other list, map, or optional that has no direct C
  value.
- **Stem**: the name most targets derive from a composite type's shape for its
  encoder and decoder, such as `list_Entry` for `[Entry]` and `map_string_i64`
  for `{string: i64}`.
- **Vtable**: the table of function pointers through which the library calls an
  implementation of a [callback
  interface](/reference/abi/#callback-interfaces). It travels with a context
  pointer that identifies the implementation.
- **`kitchen_sink`**: a [test fixture](#fixture-compile-checks) that uses every
  IDL feature. Code on these pages comes from it or from the `calculator`,
  `codec`, and `kvstore` [samples](/samples/). Generated code is wrapped to fit,
  so the line breaks in your files differ.

## Fixture compile checks

Snapshot tests pin the generated text; the fixture check proves it's valid
code. `scripts/check-fixtures.sh <target>` generates every fixture in
`crates/weaveffi-cli/tests/fixtures/` (`kitchen_sink`, `edge_cases`,
`imports`, `docs_everywhere`, `shapes`, `recursive`) together with the C
header, then runs `scripts/fixtures/<target>.sh`, which compiles or
type-checks the output with the target's own toolchain. CI runs one job per
target. A missing tool is a printed skip locally and a failure when
`CI=true`.

## Conformance lanes

`conformance/run.sh` is the behavioral gate. It builds the three
[sample](/samples/) producers with leak counting enabled, runs
`weaveffi generate` on each sample crate, reading the API from that same build
with `--library`, and then runs `conformance/<lang>/run.sh` for every language.

Each language declares one lane per sample (`python-calculator`,
`python-codec`, `python-kvstore`, and so on); a lane compiles and runs that
sample's consumer under a timeout. The consumer binds only through the
generated package, asserts concrete results, and checks that every
`{p}_debug_live` counter is zero at exit after forcing its garbage collector:

- **calculator**: the getting-started surface (a call, typed and untyped
  errors, a string in and out, an optional scalar, and typed arrays).
- **codec**: the wire format. The consumer fetches each of the producer's test
  vectors, decodes it, passes it back to `check_vector`, and echoes each
  primitive through a matching `echo_*` function, which passes it without a
  value buffer. It then checks a few vectors built from literals.
- **kvstore**: every feature, including callbacks implemented in the
  consumer's language, cancellation, and iterators.

The C lanes also implement a producer by hand (`c-producer-exports`) and check
that it exports every symbol the header requires. The `c-examples` lane builds
and calls the three [C and C++ producers these docs show](/samples/#examples),
and runs Getting Started's C consumer, `main.c`.

Run every lane, one language, or a language and a single lane:

```bash
bash conformance/run.sh
ONLY=python bash conformance/run.sh
ONLY=c,go-kvstore SKIP_GEN=1 bash conformance/run.sh
```

`SKIP` excludes lanes, `SKIP_GEN=1` reuses previously generated bindings,
and `LANE_TIMEOUT` sets the per-lane limit in seconds (default 300). A
missing toolchain skips its language with a note locally and fails it when
`CI=true`. The WebAssembly lanes fail without the `wasm32-unknown-unknown` Rust
target. CI runs every language on Linux and macOS, and the Python, .NET,
and Node.js lanes on Windows too.
