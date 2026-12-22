---
title: "Roadmap"
description: "What's planned or being explored for WeaveFFI: async callbacks, shared types, Kotlin Multiplatform, more Windows testing, and the criteria for 1.0."
---

WeaveFFI is in active `0.x` development. This page lists what comes next.
Items are **planned** (the design is settled) or **exploring** (wanted, with
open design questions). Nothing carries a date; the
[changelog](https://github.com/weavefoundry/weaveffi/blob/main/CHANGELOG.md)
records what shipped.

## Callback interfaces

### Async callback methods (planned)

A callback method that returns a future on the consumer side needs a completion
that flows from consumer to producer, and a way to cancel the consumer's work
when the producer drops the future. The change to the vtable (the table of
functions the consumer passes) is simple: each async method takes a completion
function and its context, which open vtables can add without a new ABI
revision. The hard part is one producer working the same way whether the
consumer runtime is an event loop, a thread pool, or the single-threaded Wasm
host.

### Off-thread value callbacks in Dart (exploring)

Dart can't run a value-returning callback method synchronously on a thread that
isn't its isolate's, so the Dart binding marks its vtables thread-affine, and a
producer that calls such a method from one of its own threads gets the error
`-4` (`callback called off its thread`) instead of a result. That's safe, but
it means a Dart callback that returns a value only works when the producer
calls it on the thread that passed it in. Lifting the restriction needs a way
to hop to the isolate and wait for the result.

### Callbacks on Dart 3.14 and newer (exploring)

Dart 3.14 put `NativeCallable.isolateGroupBound`, which delivers void callback
methods from any thread, behind an experimental VM flag, so callback interfaces
need Dart 3.10 through 3.13 for now (see
[Dart](/generators/dart/#configuration)). The bindings need another way to
reach the isolate from a producer thread.

## Definitions

### Types shared between libraries (exploring)

A library is one namespace, and an IDL can be split across files with
`imports:`, but two libraries can't share a type: each declares its own. A
monorepo wants one library's bindings to reference another's records and
objects. The open questions are how the bindings find each other's types
and how each library's contract covers the shared ones.

### Duration and timestamp primitives (exploring)

Producers pass time as an integer with a documented unit (a Rust producer
can declare a custom type, as the macro tour's `Timeout` does). `duration`
and `timestamp` primitives mapped to each language's types would remove the
ambiguity; the open question is the representation.

### Consumer-side custom types (exploring)

A Rust producer can declare a custom type (`#[weaveffi::custom]`) that
crosses as a builtin, such as a `Uuid` as a `string`, but every binding
still exposes the builtin. Per-language conversion hooks in `weaveffi.toml`
would let a binding expose the language's own type (`java.util.UUID`,
`Foundation.UUID`, `uuid.UUID`) instead; the open questions are how a hook
is declared and how a conversion failure on the consumer side is reported.

### Generic and trait-object interfaces (exploring)

WeaveFFI has a fixed set of generic shapes (`T?`, `[T]`, `{K:V}`, `iter<T>`).
Under discussion are trait-object interfaces (one declared method set with
several producer implementations behind `Arc<dyn Trait>`) and, less likely,
parameterized interfaces monomorphized per instantiation.

## Targets and runtime

### Kotlin Multiplatform (exploring)

The Kotlin target reaches Android and the JVM. A Multiplatform flavor using
Kotlin/Native `cinterop` for iOS and desktop is the natural next step.

### Wasm threads and JSPI (exploring)

On `wasm32-unknown-unknown` futures are polled inline and callbacks fire only
while a call is on the stack. Three things could lift those limits: an executor
that schedules on the JavaScript event loop, JavaScript Promise Integration
(JSPI, which lets a pending future suspend the module until a promise settles),
or shared-memory builds with Web Workers.

### Zero-copy blittable records (exploring)

Every record crosses as a serialized [value buffer](/reference/value-buffers/).
A record of fixed-size scalars could instead cross as a `#[repr(C)]` struct,
which matters for hot paths that move many small records. (Numeric lists
already cross as typed arrays.) The open questions are how a record opts in,
and how the contract and every target's layout checks keep the two sides
agreeing on the layout.

### Poll-based async (exploring)

Async functions complete through a callback the producer fires on its own
thread, and each binding hops back to its scheduler. A poll-based protocol,
where the consumer's runtime drives the future and the producer only wakes
it, would fit event-loop runtimes better and avoid that hop. It would be an
option next to the completion-callback ABI, not a replacement.

### Per-language support packages (exploring)

Every package inlines its helpers (the value-buffer codec, error types, and
object base), which keeps consumers free of dependencies but means a codec fix
ships as a regeneration. Opt-in shared support packages per ecosystem are under
consideration; inlining would stay the default.

## Testing

### Windows lanes for every language (planned)

The workspace's tests run on Windows, Linux, and macOS, but on Windows the
conformance harness runs only the Python, .NET, and Node.js lanes (under Git
Bash). The `cargo xtask` driver behind `conformance/run.sh` is portable
already; the remaining lanes need their per-language scripts to run on
Windows and their toolchains installed on Windows runners.

## Toward 1.0

1.0 means the surfaces in [What 1.0 will cover](/stability/#what-10-will-cover)
stop changing without a major release. ABI revision 6 was designed so that
the ABI can keep growing after 1.0 without a new revision: new declarations,
callback methods, and error codes are additive, error domains are open, and
vtables accept a consumer generated before a method was appended. 1.0
needs:

- every Tier 1 target (C, C++, Swift, Kotlin, Python, Node.js, and .NET)
  passing the full conformance matrix on Linux, macOS, and Windows, and the
  Tier 2 targets (Go, Ruby, Dart, and WebAssembly) on at least Linux and macOS
  (see [Target tiers](/stability/#target-tiers));
- the [deprecation policy](/stability/#deprecation) in place;
- a schema migration tool and more than one accepted schema version;
- the known limitations on each generator page resolved or documented as
  permanent;
- a review of every published crate's public API.

## Contributing

Open an issue or discussion on
[GitHub](https://github.com/weavefoundry/weaveffi/issues) if an item here
matters to you or something you need is missing. To work on one, start with the
[architecture guide](/architecture/).
