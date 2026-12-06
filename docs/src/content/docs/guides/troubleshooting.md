---
title: "Troubleshooting"
description: "Diagnose and resolve common library loading, contract check, validation, marshalling, callback, async, and memory leak issues."
---

Common issues when building producers, loading generated packages, or
debugging FFI boundary errors, and how to resolve them.

## Library loading and contract checks

### `DYLD_LIBRARY_PATH` is ignored on macOS

macOS System Integrity Protection (SIP) strips `DYLD_LIBRARY_PATH` when
invoking system binaries such as `/usr/bin/python3` or `/usr/bin/ruby`.

- For runtime-loaded targets (Python, Node.js, Kotlin, .NET, Dart, Ruby),
  set the library's own `{PREFIX}_LIBRARY` environment variable to the full
  path of the `.dylib` (for example `MATHLIB_LIBRARY=$PWD/target/debug/libmathlib.dylib`),
  or run `weaveffi generate --dev` to copy the library into the package.
- For linked targets (C, C++, Swift, Go), embed an rpath at link time
  (`-Wl,-rpath,/path/to/lib` or `@executable_path`).

### `LibraryLoadError`: "... changed since these bindings were generated" or "... is missing from the library"

Every binding verifies both `{p}_abi_version()` and every declaration's
contract hash before the first call. This error means the native library on
disk was built from a different API or Cargo feature set than the bindings:

1. Rebuild the producer and regenerate bindings with the same features
   (`weaveffi generate`, or put shipped features in `[build] features` in
   `weaveffi.toml` so `generate`, `build`, and `package` always agree).
2. If you pass `--library <path>` or set `{PREFIX}_LIBRARY`, verify it isn't
   pointing at a stale `target/debug` or `target/release` copy.
3. Gate CI on `weaveffi generate --check` so committed bindings can't drift.

### "C ABI revision mismatch" on load

The producer was built with a different `weaveffi` crate version than the
`weaveffi-cli` binary that generated the bindings. Align the `weaveffi` crate
version in `Cargo.toml` with `weaveffi --version`, rebuild the producer, and
regenerate.

## Producer macro and validation errors

### Unresolved `crate::__weaveffi`

Every Rust producer crate must invoke `weaveffi::export_runtime!()` exactly
once at the crate root (`src/lib.rs`). Missing it causes every
`#[weaveffi::*]` attribute to fail with an unresolved `crate::__weaveffi`.

### `symbol ... is already defined` or `DuplicateName`

A WeaveFFI library is one flat namespace across all Rust modules and imported
IDL files. Two exported records, enums, error domains, interfaces, callback
interfaces, or free functions can't share a name even in different modules.
Rename one of the items.

### `SlotCollision`

A function or method parameter is named `self`, `ctx`, `out_err`, `callback`,
`context`, or `cancel_token`. Those names are reserved for slots the C ABI
inserts; rename the parameter in your Rust signature or IDL.

### `ObjectInErrorPayload`

An error code's fields can't reach an interface type (directly or through a
record or rich enum). Error domains are open, so older consumers discard
unknown error payloads without decoding them, which would leak any object
reference inside. Pass an ID or plain data record instead.

### `Setting c_prefix or library for a Rust producer is an error`

For a Rust crate, the proc macros read `CARGO_CRATE_NAME` at compile time, so
the C prefix and native library name are fixed by `[lib] name` (or the Cargo
package name with `-` replaced by `_`). Remove `c_prefix` and `library` from
`[package]` in `weaveffi.toml`. You can still set `[package] name` or
`[generators.<target>] name` to customize published package names.

## Runtime errors and traps

### Marshalling failure (code `-3`)

Code `-3` means a value crossing the boundary violated the ABI contract:

- **Invalid UTF-8 or single-char check**: a `string` parameter contained
  non-UTF-8 bytes, or a Rust `char` parameter received zero or multiple
  Unicode scalar values.
- **Misaligned or ragged typed array**: a typed-array run (`[i32]`, `[f64]`,
  and so on) had a `len` not divisible by the element size or a pointer not
  aligned for the element. Remember `len` is always **bytes**, not elements.
- **Out-of-range `usize`, `isize`, or enum value**: a `u64` exceeded
  `usize::MAX` on a 32-bit target (such as `wasm32`), or a C consumer passed
  an undeclared enum discriminant or a `bool` byte other than `0` or `1`.
- **Custom type `lift` rejected the input**: check the error message; it's
  prefixed with `{param}: {error}`.
- **Concurrent iterator access**: calling `_next` on an iterator while
  another `_next` is in flight on the same iterator (from another thread or
  re-entrantly from a callback) fails with `-3` rather than blocking.

### Callback failures (code `-4`) and deadlocks

- **`callback called off its thread` (Dart)**: Dart can't synchronously run a
  value-returning callback on a foreign thread, so its vtable sets
  `VTABLE_THREAD_AFFINE`. Value-returning callbacks from Dart must be invoked
  on the thread that registered them (`void` methods can still run from any
  thread).
- **Deadlock inside a callback**: never hold a `Mutex` or `RwLock` across a
  callback call. The consumer's callback may call back into your library and
  block on the same lock. Snapshot what you need, drop the guard, then invoke
  the callback.

### Async hangs or `async function suspended with no executor on wasm32`

- **Hung future on native targets**: if you disabled the default `tokio`
  feature (`default-features = false`), WeaveFFI uses a minimal
  thread-per-call executor with no I/O or timer reactor. A future awaiting
  `tokio::time::sleep` or Tokio networking will never wake unless `tokio` is
  enabled or installed with `weaveffi::set_spawner`.
- **Failure `-1` on `wasm32`**: `wasm32-unknown-unknown` has no threads, so
  WeaveFFI polls futures inline before the launcher returns. A future that
  stays `Pending` with nothing to wake it fails with `-1` rather than hanging
  the tab.
- **CPU-bound futures ignore cancellation**: cancellation drops the future at
  its next `.await`. Yield periodically or poll `cancel.is_cancelled()` in
  long loops.

## Finding leaks

Enable the `leak-check` feature on `weaveffi` during tests and query
`{prefix}_debug_live(kind)` after forcing garbage collection in the consumer:

| `kind` | Resource counted | Common cause when non-zero |
|--------|------------------|----------------------------|
| `0` | Objects | Missing `close()` / `Dispose()` / `_destroy`, or missing `_clone` / double-decode on a value buffer |
| `1` | Callbacks | Producer still retains an `Arc<dyn Trait>` (for example an active subscription) |
| `2` | Iterators | Consumer broke out of iteration early without closing or destroying the iterator |
| `3` | Cancel tokens | C consumer didn't call `{p}_cancel_token_destroy` |
| `4` | Runs | Missing `{p}_run_free`, an uncleared `{p}_error` after a failure, or `{p}_error_clear` used instead of `{p}_error_free` on an async error |

Kind `-1` returns `1` when `leak-check` is active and `0` when it's disabled.
