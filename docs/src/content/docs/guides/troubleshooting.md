---
title: "Troubleshooting"
description: "Diagnose common WeaveFFI problems: libraries that won't load or fail their contract check, build and validation errors, error codes, async hangs, and leaks."
---

In names such as `{P}_LIBRARY` and `{p}_run_free`, `{p}` stands for the library's prefix
and `{P}` for the prefix uppercased. The [error
codes](/guides/errors-and-memory/#error-codes) and the [C ABI contract](/reference/abi/)
explain the rules behind these messages.

## Running the CLI

### "command not found: weaveffi"

Cargo installs programs in `~/.cargo/bin`, which isn't on your `PATH`. Add it, and
open a new terminal. In PowerShell, the message is "The term 'weaveffi' is not
recognized", and the directory is `$HOME\.cargo\bin`.

If you haven't installed the CLI yet, see [Getting
Started](/getting-started/).

### "unknown field" or "unrecognized subcommand" after an upgrade

A key, attribute, or command from an older WeaveFFI was renamed or removed. For an option
such as `--release`, the message is "unexpected argument '--release' found". In Rust, the
message is like "cannot find `module` in `weaveffi`" or "conflicting implementations of
trait `std::fmt::Display`". [What changed in 0.26](/stability/#what-changed-in-026) lists
the replacements.

If the message is "interface 'Store' has no constructors, methods, or statics", add
`#[weaveffi::export]` to each `impl Store` block.

## Loading the library

:::tip[Did someone else build the library?]
[Using a Package](/guides/using-a-package/#when-the-library-wont-load) lists the
messages each language prints, and what to do without the library's source.
:::

### "No module named ..." or "no such module"

The language can't find the generated package, so it hasn't looked for the library
yet. Python raises `ModuleNotFoundError: No module named 'kvstore'`, and Swift
reports `no such module 'Kvstore'` or, in recent versions, `unable to resolve module
dependency: 'Kvstore'`. Install the package in the environment that
runs your program, or add it to the project's dependencies, as your [language's
page](/generators/) shows. The name you import can differ from the package's name:
a crate named `key-store` installs as `key-store` in Python, but imports as
`key_store`.

### The bindings can't find the native library

On macOS and Linux, the message often mentions `dlopen`, the function that loads a
library.

During development, either:

- run `weaveffi generate --dev`, which copies the library it just built into
  each package that looks for a bundled copy and prints the variable to set for
  the others (see [Library Mode](/guides/extract/#iterating-generate---dev));
  or
- set the `{P}_LIBRARY` environment variable to the library's full path, such as
  `KVSTORE_LIBRARY=$PWD/target/debug/libkvstore.dylib`. In PowerShell, write
  `$Env:KVSTORE_LIBRARY = "$PWD\target\debug\kvstore.dll"`. Programs in C, C++, Swift, and
  Go don't read it; see [the next section](#c-c-swift-and-go-cant-find-the-library).

The packages `weaveffi package` writes bundle the library, so an installed package
usually needs neither. Dart is the exception: a compiled program or a mobile Flutter
app needs the library [shipped with it](/generators/dart/#packaging).

**Where a package looks.** When `{P}_LIBRARY` is set, a package that loads the
library at run time tries only that path, so a wrong path fails even if there's a
good copy elsewhere. If the variable isn't set, the package looks in these places, in
order:

- **Python, Node.js, and Ruby:** inside the package, then the system loader's search
  path. On Windows, Python leaves `PATH` out of that search.
- **.NET:** next to your app, then the search path.
- **Dart:** if `weaveffi package` wrote the package, inside it and then in
  `native/<platform>/` under the current directory. After that, the search path.
- **Kotlin on a desktop JVM:** `jna.library.path`, the search path, then the copy in
  the JAR. A stale library in either of the first two wins.

Whoever controls these places chooses the code that your program runs. Start the program
in a directory that only trusted users can write to, because Dart, for example, looks in
the current directory. If the program has more privileges than the person who starts it,
as a setuid one does, that person controls the variable too. So have the program set
`{P}_LIBRARY` to the library's full path itself, before it loads the package.

### C, C++, Swift, and Go can't find the library

These languages link the library when they're built, and load it when the program starts.

**When you build,** a linker that can't find the library says
`library 'kvstore' not found` (macOS), `cannot find -lkvstore` (Linux), or
`cannot open input file 'kvstore.lib'` (Windows). In Swift on macOS, that's only a
warning, `Could not find or use auto-linked library 'kvstore'`, and the error after it is
`Undefined symbols`.
Pass the library's directory as `-L/path/to/lib`. In Go, put that in `CGO_LDFLAGS`; in
Swift, run `swift build -Xlinker -L/path/to/lib`. With MSVC, link the import library,
`kvstore.dll.lib`.

**When the program starts,** the system's loader needs to find the library too. If it
can't, it says `Library not loaded` (macOS), `error while loading shared libraries`
(Linux), or that `kvstore.dll` was not found (Windows). On Windows, it looks beside the
program and on `PATH`. On macOS and Linux, set an rpath at
link time (`-Wl,-rpath,/path/to/lib`, or in Swift,
`-Xlinker -rpath -Xlinker /path/to/lib`). On macOS, `DYLD_LIBRARY_PATH` is less reliable,
because System Integrity Protection strips it from any process started through a protected
binary (`/bin/sh`, `/usr/bin/env`, the system `python3`).

On macOS, an rpath applies only to a library whose install name starts with
`@rpath`, as the output of `weaveffi build` does. The library in `target/debug`
records Cargo's own absolute path. A program linked against it, or against a copy of it,
loads the original file, unless `DYLD_LIBRARY_PATH` names a directory with another
copy. Link against the output of `weaveffi build` instead. `otool -D` prints a library's
install name.

If macOS kills the program with no message (`Killed: 9`, exit code 137) after you replace
its library, the new file was probably copied over the old one. Delete the old file first,
and then copy the new one.

### "the library doesn't export ..._abi_version"

The message names the function in full, such as `kvstore_abi_version`, and may say
"does not export". The file that the bindings loaded isn't this API's library. Check that
`{P}_LIBRARY` names the right file. If you generated from an IDL, also check that
`[package] c_prefix` matches the prefix of the library's symbols.

In Dart, the message is "the native library ... isn't loaded", even if the variable is set
and names the wrong library ([issue
165](https://github.com/weavefoundry/weaveffi/issues/165)).
In Node.js, it's "was not found", even if the file is there and couldn't be loaded. The
real reason is in the parentheses after "tried" ([issue
200](https://github.com/weavefoundry/weaveffi/issues/200)).

### "version `GLIBC_2.x' not found"

The library was linked on a newer Linux distribution than this one. Build it on
the oldest distribution you support, or run it on a newer distribution (see
[Linux and glibc](/guides/packaging/#linux-and-glibc)). For a library that contains C++, the
name may be `GLIBCXX_3.4.x` instead. A library built for glibc usually doesn't
load on Alpine either, because Alpine uses musl.

### "... changed since these bindings were generated" or "... is missing from the library"

The library was built from a different API, or with different Cargo features,
than the one the bindings were generated from. The message names the declaration
that differs. To fix it:

1. Regenerate the bindings and rebuild the library with the same features.
   Put the features you ship in `[build] features` so `generate`, `build`,
   and `package` all use the same set (see
   [Project Configuration](/guides/config/#build)).
2. Check that no stale copy of the library is in use:
   - `{P}_LIBRARY` or `--library` may name an old build, such as one in
     `target/release`.
   - An earlier `weaveffi generate --dev` may have copied one into the package. Plain
     `generate` doesn't refresh that copy, so run it with `--dev` again.
   - `target/debug/lib{name}` may be old. If the crate sets no `crate-type`,
     `cargo build` doesn't rebuild it; only `weaveffi` commands do.
3. Run `weaveffi generate --check` in CI so committed bindings can't drift
   from the producer.

A library with declarations the bindings don't know about loads fine. [Load-time
checks](/guides/errors-and-memory/#load-time-checks) says how to catch this error in each
language. In Swift and Go, it ends the program unless you call the check function first.

In C, C++, Swift, and Go, which link the library, a missing declaration is an error from
the linker (`Undefined symbols for architecture arm64`, `undefined reference`, or
`unresolved external symbol`) or from the system's loader (`Symbol not found` or
`undefined symbol`) instead. The symbol may end in a hash, such as
`kvstore_contract_dc5ad183936cb6fc`. The comment beside it in the bindings' `kvstore.h`
names the declaration, here `Store.get`. If the symbol is `kvstore_run_free` or
`kvstore_free_bytes`, the library probably [implements a different C ABI
revision](#the-library-implements-a-different-c-abi-revision). If the linker reports every
symbol, the link command probably doesn't name the library, or names it before your source
files, or the library is for another processor.

### The library implements a different C ABI revision

The bindings came from one WeaveFFI version's CLI and the library from another
version's `weaveffi` crate, often because a stale copy of the library was found
first. Use the same WeaveFFI version for both (compare the `weaveffi`
dependency in `Cargo.toml` with `weaveffi --version`), rebuild the library,
regenerate the bindings, and check which copy of the library they load.

The error gives both revision numbers, the bindings' and the library's:

- **Python, Ruby, and .NET:** `ABI mismatch: these bindings expect revision 6`, and then
  the revision that the library reports.
- **Node.js and WebAssembly:** `the native library implements ABI revision 5, but these
  bindings require revision 6`.
- **Kotlin and Swift:** `implements C ABI revision 5, but these bindings need revision 6`.
- **Go:** `the linked library implements C ABI revision 5, but these bindings were
  generated for revision 6`.
- **Dart:** `these bindings expect C ABI revision 6, but the loaded library implements
  revision 5`.
- **C++:** `C ABI revision mismatch (header 6, library 5)`.

## Building a Rust producer

### "could not find `__weaveffi` in the crate root"

The crate doesn't call `weaveffi::export_runtime!()`, so add it once at the crate root
(see [The runtime macro](/guides/producer-macro/#the-runtime-macro)). Some versions of
Rust begin the message with "cannot find `__weaveffi`".

### "... can't cross the WeaveFFI C ABI"

A parameter, return, or field has a type that WeaveFFI can't convert. [Types that don't
cross](/guides/producer-macro/#types-that-dont-cross) says what to use instead. For a type
from another crate, that's usually a [custom
type](/guides/producer-macro/#custom-types). (The message can also say "can't be returned
across" for a return, or "can't be borrowed across" for a `&T` parameter.)

### "... has no WeaveFFI metadata"

The library describes no declaration of the crate, usually because no item is
tagged with a WeaveFFI attribute. When the message adds "it has metadata for
...", the library holds only another WeaveFFI crate's API, such as a
dependency's.

Tag the items to export with `#[weaveffi::export]` and the other attributes,
call `weaveffi::export_runtime!()` once at the crate root, and build again.

### `symbol ... is already defined` or "duplicate name ..."

A library is one namespace: neither Rust modules nor [imported IDL
files](/reference/idl/#multi-file-idls) scope exported names. Two exported types or free
functions with the same name fail the build of a Rust producer with `symbol ... is already
defined`. (`cargo check` doesn't generate symbols, so only a full build reports the
clash.) In an IDL, the validator reports the same clash as `DuplicateName`. Rename one of
them.

### "`[package] c_prefix` and `[package] library` apply only to IDL inputs"

A Rust producer's C prefix and library name are its [crate's library
name](/guides/config/#package). Remove `c_prefix` and `library` from `[package]` in
`weaveffi.toml`. To publish under another name, set `[package] name` or a target's
`[generators.<target>] name`.

### "none of the requested platforms can be built on this machine"

`weaveffi build` skipped every platform you asked for.
[Packaging](/guides/packaging/#skipped-platforms-and-tools) says which computer
and tools each one needs.

### The CLI can't find the project

- **"no input given and no weaveffi.toml found in this directory or any
  parent".** Pass the crate or IDL, or run `weaveffi init` to create the file.
- **"... is a directory without a Cargo.toml"** and **"... is a virtual workspace
  manifest".** Pass the directory of the crate that defines the API, not one above
  it.
- **"unsupported input ...".** Check the path first, because the message is the same if
  the directory doesn't exist ([issue
  201](https://github.com/weavefoundry/weaveffi/issues/201)).
- **The output has the wrong name or targets.** The CLI may not have found your
  `weaveffi.toml`. Start a relative input with `./` (see
  [Discovery](/guides/config/#discovery)).

### "... was built with WeaveFFI schema ..." or "... has malformed WeaveFFI metadata"

The CLI found metadata written by another WeaveFFI version. Build the
producer with the same version of the `weaveffi` crate as the CLI. (The second message
should name the versions too; see [issue
172](https://github.com/weavefoundry/weaveffi/issues/172).)

## Validation errors

Every command validates the API and explains each error it finds;
`weaveffi validate --format json` also reports each error's code from the
[error catalog](/reference/idl/#error-catalog). Two that surprise Rust
authors:

### "... has the name of a slot the C ABI adds" (`SlotCollision`)

A parameter is named `self`, `ctx`, `out_err`, `callback`, `context`, or
`cancel_token`, the name of a slot the C ABI adds to the signature. Rename the
parameter. In a Rust producer, some of these fail in rustc first, which reports
that an identifier such as `__wv_out_err` "is bound more than once in this
parameter list."

### "error payloads can't carry objects, ..." (`ObjectInErrorPayload`)

An error code's fields reach an interface, directly or through a record or
rich enum. Error domains are open, so a binding that doesn't know a code
discards its payload without decoding it, which would leak any object
inside. Carry an ID or plain data instead.

## Errors at run time

### Marshalling failures (code `-3`)

A value crossing the boundary broke the ABI's rules. When a parameter is at
fault, the message names it (`{param}: {message}`). The usual causes are:

- **Text.** A `string` isn't valid UTF-8, or a Rust `char` parameter
  received anything but exactly one Unicode scalar value.
- **Typed arrays.** A typed array's `len` isn't a multiple of its element
  size, or its pointer isn't aligned for the element. A run's `len` always
  counts bytes, not elements.
- **Out-of-range values.** An integer doesn't fit the Rust type (a `u64`
  passed for a `usize` on a 32-bit target such as `wasm32`), an enum value
  isn't declared, or a `bool` byte is neither `0` nor `1`.
- **Null pointers and malformed buffers.** A run has a null pointer and a
  non-zero length, a required object or `self` is null, or a value buffer
  doesn't decode.
- **Custom types.** A custom type's `lift` rejected the input. The message is the
  error it returned, unless the value was inside an optional, a list, a map, a
  record, or a rich enum. Then it says only
  `malformed WeaveFFI value buffer: a custom type rejected its value` ([issue
  104](https://github.com/weavefoundry/weaveffi/issues/104)). To keep your message there,
  take the plain type, such as `Option<String>`, and convert it in the function.
- **Iterators.** An iterator's `_next` was called while another `_next` on
  the same iterator was in progress.

### Callback failures (code `-4`)

This is the code of the `ForeignError` a producer gets when a callback fails. A
Rust function that returns that error to its own caller reports it as `-1`,
with the same message. Usually the consumer's implementation failed, and the
message is the consumer's. Two messages mean something else:

- **`callback called off its thread`.** Dart can run a callback that returns a
  value only on its isolate's thread, so the Dart binding marks its vtables
  [thread-affine](/guides/errors-and-memory/#thread-affine-callbacks). The
  runtime then refuses such a call from any thread but the one that passed the
  callback in. Call value-returning methods of a Dart callback on that thread. If
  you make a method return nothing instead, it may run on any thread, but an
  interface that mixes both kinds can [crash the
  process](/generators/dart/#callback-crashes).
- **"the binding doesn't implement callback method ..."** The consumer's
  bindings were generated before the method was added to the callback
  interface. Regenerate them.

### "Cannot invoke native callback from a leaf call"

A bug in the Dart binding ended the process. [Callback
crashes](/generators/dart/#callback-crashes) says what causes it and how to avoid
it.

### A deadlock in a callback

The producer held a lock while it called the consumer, and the consumer's
implementation called back into the library and waited on the same lock.
Never hold a lock across a callback call: snapshot what you need, release
the lock, then call out.

### "producer panicked", or a trap on a call that declares no errors

A call without `throws` that fails anyway (a panic is `-2`, an argument the
producer couldn't convert is `-3`) is a bug in the producer, or in the code that
passed the argument. The binding raises an error that names the code and the producer's
message; Swift stops with `fatalError`, and Go panics, or returns the error from an async
function. [The trap policy](/guides/errors-and-memory/#the-trap-policy) says what each
language raises. Fix the bug the message describes. A function that can legitimately fail should return a `Result`
so its failures are catchable.

## Async calls

### "there is no reactor running"

The whole message is "there is no reactor running, must be called from the context of a
Tokio 1.x runtime". An async call fails with `-2` and this message when its future
awaits Tokio's timers or I/O outside a Tokio runtime. That happens with the `weaveffi`
crate's default features off (`default-features = false`), because each async call then
runs on a plain thread of its own. Keep the default `tokio` feature, or install
a Tokio spawner with `weaveffi::set_spawner` (see [Async and
Cancellation](/guides/async/#choosing-an-executor)).

With any features, a function that isn't `async` fails this way if it calls
`tokio::spawn`, because it runs on the consumer's thread. Make it `async`.

### "async function suspended with no executor on wasm32"

On `wasm32` there are no threads, so the runtime polls the future inline
before the launcher returns. If nothing can wake a pending future, the runtime
drops the future, and the call fails with `-1` and this message instead of
hanging the module. On `wasm32`, async exports must finish after bounded work.

Awaiting a Tokio timer or socket there is worse: it panics, which
[traps](/generators/wasm/#traps), and every later call into the module fails.

### Cancelling doesn't stop the work

Cancelling drops the future at its next suspension point, so a future that
never suspends runs to completion. Most bindings then return its result, but
Python and Kotlin still raise their cancellation error. Split long synchronous
work with suspension points, or poll `cancel.is_cancelled()` in the loop.

## Finding leaks

Enable the `weaveffi` crate's `leak-check` feature in test builds, force the
consumer's garbage collector or finalizers to run, and read
`{p}_debug_live(kind)`; every count should be zero:

| `kind` | Counts | Common cause when non-zero |
|--------|--------|----------------------------|
| `0` | object references, one per pointer the consumer holds | a wrapper never closed or disposed, an object a C consumer never passed to `_destroy`, or an object-carrying value buffer freed without being decoded |
| `1` | callbacks | the producer still holds a callback (for example, a listener subscribed to an object that's still alive) |
| `2` | iterators | an iteration abandoned early without destroying the iterator |
| `3` | cancel tokens | a C consumer that never called `{p}_cancel_token_destroy`, or a cancellable call still in flight |
| `4` | runs | a returned run never passed to `{p}_run_free`, an error not cleared after a failure, or a `{p}_alloc` run never adopted |

Kind `-1` returns `1` when the producer counts and `0` when it doesn't, so a
harness can tell "nothing is live" from "nothing is counted". The counts
don't cover the box of an async error: releasing one with
`{p}_error_clear` instead of `{p}_error_free` leaks the box without showing
up here.
