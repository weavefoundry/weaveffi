---
title: "WebAssembly"
description: "Use the npm package WeaveFFI generates for WebAssembly: build the wasm32 module, load it with init(), and see how it differs from the Node.js target."
---

The WebAssembly target generates an npm package for a `wasm32-unknown-unknown`
build of the library, for browsers and Node.js. It's an ES module with
TypeScript declarations that copies values into the module's linear memory and
calls its [C ABI](/reference/abi/) (revision 6).

The JavaScript API is the same as the [Node.js target](/generators/node/)'s, so
these sections there apply here too: [names](/generators/node/#naming),
[types](/generators/node/#type-mapping),
[objects](/generators/node/#objects-and-lifetime),
[errors](/generators/node/#errors),
[callbacks](/generators/node/#callback-interfaces),
[iterators](/generators/node/#iterators), and [leak
counters](/generators/node/#leak-counters). This page covers only what differs.

WebAssembly is a [Tier 2](/stability/#target-tiers) target: it may lag Tier
1 on new ABI work, but it passes the same conformance suite as every other
target before a release.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```ts
import { init, add, divide, greet, DivisionByZeroError } from 'calculator';

await init();
console.log(add(2, 3));
console.log(greet('WebAssembly'));

try {
  divide(1, 0);
} catch (err) {
  if (!(err instanceof DivisionByZeroError)) throw err;
  console.error(`(${err.code}) ${err.message}`);
}
```

## What gets generated

For a package named `kvstore`:

```text
wasm/
├── package.json  # ES module manifest
├── index.js      # the C signatures, init(), and the API
├── index.d.ts    # TypeScript declarations
├── runtime.js    # the shared runtime (codec, checks, errors, wrappers)
├── linear.js     # the transport: loading, linear memory, table functions
├── debug.js      # the `./debug` export: leak counters for tests
├── debug.d.ts
└── README.md
```

The package has no dependencies.

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.wasm]` key | Default | Meaning |
|---|---|---|
| `name` | the package name | npm package name, such as `@acme/kvstore-wasm` |

## Build the module

`weaveffi build --platforms wasm32` builds the module and writes it to
`target/weaveffi/wasm32/{library}.wasm`.

The package adds JavaScript functions to the module's function table (for async
completions and callback methods), so the module needs an exported, growable
table. `weaveffi build` passes the linker flags for that itself. If you run Cargo
yourself, pass them too:

```bash
RUSTFLAGS="-C link-arg=--export-table -C link-arg=--growable-table" \
  cargo build --release --target wasm32-unknown-unknown
```

Without those flags, `init()` and simple calls work, but the first callback or
async call fails with `failed to grow table` or a message that the module doesn't
export `__indirect_function_table`.

## Install and load

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

Install the generated directory like any other package (`npm install ./wasm`)
and put the module next to its `index.js`. Then await `init()`, which loads the
module. Until its promise resolves, every other call throws `kvstore: call init()
before using the bindings`:

```js
import { init, Store } from 'kvstore';

await init();
const store = Store.open('/tmp/data');
```

Without an argument, `init()` reads the file named by the `{P}_LIBRARY`
environment variable (`KVSTORE_LIBRARY`) when it's set on Node.js, and
otherwise loads `{library}.wasm` from next to `index.js` (by `fetch` in a
browser, from disk on Node.js). It also takes a URL, a path (resolved
against `index.js`), bytes, a `Response`, or a compiled
`WebAssembly.Module`:

```ts
export declare function init(
  source?: string | URL | BufferSource | WebAssembly.Module | Response,
): Promise<void>;
```

Vite includes the `.wasm` file without any configuration. If you bundle a Node.js
program into one file, copy the `.wasm` next to it, or pass its bytes to `init()`.

You can call `init()` more than once: later calls return the same promise, and
a failed load can be retried.

## Load-time checks

`init()` makes the same [load-time checks](/generators/node/#load-time-checks)
as the Node.js target. A failed check rejects the promise with an `Error`
naming the declaration, such as
`kvstore: Store.put changed since these bindings were generated`.

## Type mapping

The mapping is the [Node.js target's](/generators/node/#type-mapping), with one
difference: a Rust producer's `usize` is 32 bits on `wasm32`. It's still a
`bigint` in JavaScript, but a value that needs more than 32 bits fails with
code -3.

## Async and cancellation

Async functions return a `Promise`, and cancellable ones take an optional
`{ signal }` last argument, exactly as on
[Node.js](/generators/node/#async-and-cancellation). But the module is
single-threaded, so by default an async call runs to completion before its
`Promise` is returned:

- Only a signal aborted before the call can cancel it. The call then rejects
  with `CancelledError` (code -5).
- A call that waits for something only another thread or an event source could
  complete can never finish. It rejects with code -1
  (`async function suspended with no executor on wasm32`). One that awaits a Tokio
  timer or socket panics instead, which [traps](#traps).

## Callback interfaces

Callback interfaces work as on
[Node.js](/generators/node/#callback-interfaces), except for threading. There
are no threads, so a callback runs only during a call into the module, and the
Node.js target's threading rules don't arise.

## Traps

A Rust panic aborts on `wasm32-unknown-unknown`, which *traps* the module: it
stops where it is. The call that trapped fails with the package's root error,
code -2 (`the native library trapped: unreachable`).

A trap can leave the module's memory inconsistent, so the instance can't be
used again. Every later call fails with code -2 without running (`kvstore: the
WebAssembly instance trapped earlier (...) and can't be used anymore`). Closing
a wrapper or an iterator does nothing. To recover, load the module again in a
new process or page.

## How values cross

You don't need this section to use the bindings; it explains the generated
code.

`linear.js`, the transport, binds the same C signatures (`$sigs`) as the
[Node.js transport](/generators/node/#how-values-cross), so the API above it is
identical. Each bound function lowers its arguments to the module's C calling
convention for `wasm32`:

- Integers of 32 bits or fewer, `bool`, `size_t`, and pointers are `i32`;
  `int64_t` and `uint64_t` are `i64`; `float` and `double` are `f32` and `f64`.
- A struct argument (a `{p}_run`, a `{p}_opt_*`, or a callback interface) is
  the `i32` address of a copy the caller owns.
- A struct return comes back through a hidden first `i32` parameter, the
  address the callee writes it to.

The exports of the samples have these types, where `*` marks a struct's
address:

```text
kvstore_Store_tick         (i32 self, i64 seconds, i32 out_err) -> i64
kvstore_Store_open         (i32 path*, i32 out_err) -> i32
kvstore_Store_put          (i32 ret*, i32 self, i32 key*, i32 value*, i32 kind, i32 ttl_seconds*, i32 out_err) -> ()
kvstore_Store_expires_at   (i32 ret*, i32 self, i32 key*, i32 out_err) -> ()
kvstore_Store_subscribe    (i32 self, i32 listener*, i32 out_err) -> i32
kvstore_run_free           (i32 run*) -> ()
codec_echo_opt_bool        (i32 ret*, i32 value*, i32 out_err) -> ()
```

The struct copies live on a small stack the transport allocates in linear
memory, popped as each call returns. A string, bytes, typed-array, or buffered
argument is copied into a run from `{p}_alloc` and released with `{p}_run_free`
once the call returns; a returned run is copied out and released the same way.
Object handles are linear-memory addresses.

The transport also reuses a few blocks of linear memory (that stack, the error
slot, an iterator's item slot, and the callback vtables) for the life of the
instance. `debugLive(4)` leaves them out of its count of runs.

Async completions and callback methods are JavaScript functions installed in
the module's function table, with the same lowering in reverse. The transport
uses `WebAssembly.Function` where the engine provides it. Elsewhere, it
compiles a tiny module that re-exports the function with the needed signature,
so no experimental flag is needed.

## Packaging

`weaveffi package` writes the npm tarball `wasm/{package}-{version}.tgz`, with
the `wasm32` module from `weaveffi build` inside it as `{library}.wasm`. See
[Packaging](/guides/packaging/).

## Known limitations

- An async call can't be cancelled once it starts, and one that waits on
  another thread or an external event fails with code -1 (see [Async and
  cancellation](#async-and-cancellation)).
- A producer panic traps rather than unwinding, and the instance is
  unusable afterward (see [Traps](#traps)).
- Calls nested more than a few hundred deep (callbacks that call back into the
  module) overflow the JavaScript stack or the transport's own 16 KiB stack of
  struct copies (see [How values cross](#how-values-cross)), and throw a
  `RangeError`. Load the module again afterward, because later calls may fail or
  trap ([issue 115](https://github.com/weavefoundry/weaveffi/issues/115)).
- A string from the library loses a leading U+FEFF (a byte order mark), with no error. In a
  map, a key that starts with one can replace another entry ([issue
  153](https://github.com/weavefoundry/weaveffi/issues/153)).
- A call that throws while it encodes its arguments leaks the object references it
  had already encoded. Examples are a list with an open object and then a closed one,
  and an out-of-range number after an object ([issue
  139](https://github.com/weavefoundry/weaveffi/issues/139)). The library leaks them too when it
  rejects an undeclared enum value that comes before an object in the same argument
  ([issue
  154](https://github.com/weavefoundry/weaveffi/issues/154)).
- Some names give `index.d.ts` errors, though the JavaScript still runs:
  - a type named `Record`, `Promise`, `Symbol`, `NativeIterator`, or
    `IterableIterator`, or an error domain named `Error` ([issue
    69](https://github.com/weavefoundry/weaveffi/issues/69));
  - an error code named `Error` or `Exception`, or a parameter named `options` in a
    cancellable function ([issue
    143](https://github.com/weavefoundry/weaveffi/issues/143)).
- An interface or error domain named `CancelledError`, or a domain named `Cancelled`,
  keeps the package from loading, because the package already exports `CancelledError`
  ([issue 69](https://github.com/weavefoundry/weaveffi/issues/69)).
- A doc comment that contains `*/`, as in the path `**/*.log`, ends the comment early,
  so `index.d.ts` doesn't parse ([issue
  141](https://github.com/weavefoundry/weaveffi/issues/141)). Reword the comment.
- A map from the library loses its entry for the key `__proto__` ([issue
  117](https://github.com/weavefoundry/weaveffi/issues/117)).
- Only `wasm32-unknown-unknown` builds are supported.
