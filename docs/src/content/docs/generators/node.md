---
title: "Node.js"
description: "Use the npm package WeaveFFI generates for Node.js 18 and later: install, TypeScript types, errors, promises, callbacks, threading, and leak counters."
---

The Node.js target generates an npm package: an ES module with TypeScript
declarations that loads the producer's shared library with
[koffi](https://koffi.dev), a foreign-function library for Node.js, and calls
its [C ABI](/reference/abi/) (revision 6) directly. There's no generated C, no
addon, and nothing to compile at install time.

The JavaScript API is shared with the [WebAssembly target](/generators/wasm/).
Only the transport underneath differs, so code written against one runs against
the other, except that WebAssembly needs a call to `init()` first.

Node.js is a [Tier 1](/stability/#target-tiers) target: it tracks every
ABI revision as it lands and runs the full conformance suite in CI.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```ts
import { add, divide, greet, DivisionByZeroError } from 'calculator';

console.log(add(2, 3));
console.log(greet('Node.js'));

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
node/
├── package.json  # ES module manifest, depending on a pinned koffi release
├── index.js      # the C signatures, the load-time checks, and the API
├── index.d.ts    # TypeScript declarations
├── runtime.js    # the shared runtime (codec, argument checks, errors, wrappers)
├── native.js     # the transport: loading the library with koffi and binding its symbols
├── debug.js      # the `./debug` export: leak counters for tests
├── debug.d.ts
└── README.md
```

The package's one dependency is koffi, pinned to an exact release (3.3.2).

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.node]` key | Default | Meaning |
|---|---|---|
| `name` | the package name | npm package name, such as `@acme/kvstore` |
| `node_engine` | `">=18"` | The `engines.node` range in `package.json` |

## Install and load

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

The generated directory is a complete package. Install it like any other,
and npm fetches koffi (which ships prebuilt binaries for every platform it
supports):

```bash
npm install ./node
```

Importing the package loads the library. If the `{P}_LIBRARY` environment
variable (`KVSTORE_LIBRARY`) names the library file, or the directory holding
it, only that path is tried. Otherwise, the first of these that loads wins:

1. the copy in the `{package}-{os}-{cpu}` package npm installed for this
   platform (see [Packaging](#packaging));
2. a copy next to `index.js`, where `weaveffi generate --dev` puts it;
3. the bare file name (`libkvstore.so`, `libkvstore.dylib`, `kvstore.dll`),
   which the system's library search resolves (`LD_LIBRARY_PATH`,
   `DYLD_LIBRARY_PATH`, `PATH`).

If no candidate loads, the import throws an `Error` that lists the paths it
tried and names the environment variable.

```js
import { Store, EntryKind } from 'kvstore';

const store = Store.open('/tmp/data');
store.put('greeting', new TextEncoder().encode('hi'), EntryKind.Volatile, null);
store.close();
```

**Bundlers.** The package looks for its native library on disk, so mark the package
and koffi as external, and ship `node_modules` with your program.

**Docker and serverless.** npm installs the library only for the platform it runs
on. Run `npm ci` in the image, or on the system and processor you deploy to, instead
of copying `node_modules` from your computer.

## Load-time checks

Before any other call, the import checks that the library implements C ABI
revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration the bindings were generated with is unchanged.

If a check fails, the import throws an `Error` naming the declaration:
`kvstore: Store.put is missing from the library` or
`kvstore: Store.put changed since these bindings were generated`. Declarations
the library has and the bindings don't are fine, so a library that adds
functions, error codes, or callback methods keeps working with older bindings.

An app that can run without the library should use `await import(...)` in a `try`,
which catches a missing library and a failed check alike.

## Naming

A library is one namespace, and so is its npm package. Every declaration is a
named export: classes for interfaces and errors, frozen objects for C-style
enums, functions, and types for records, rich enums, and callback interfaces.

```js
import * as kvstore from 'kvstore';

const store = new kvstore.Store();
const stats = kvstore.summarize(store, null);
```

Functions, methods, and parameters are camelCase, while record fields keep
their IDL spelling. These names gain a trailing underscore ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- a free function or parameter named like a JavaScript reserved word (a
  function `delete` becomes `delete_`);
- a free function named `init`, which the WebAssembly target exports, so the
  two APIs stay the same;
- an instance method named `close` or `constructor`;
- a static named `name`, `length`, `prototype`, or `caller`.

Methods keep other reserved words, which are legal property names
(`store.delete(key)`). Doc comments in `index.d.ts` use these spellings too: an
IDL doc that says `` `new_op` `` reads `` `newOp` `` there.

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | TypeScript type | Notes |
|----------|-----------------|-------|
| `i8`, `i16`, `i32`, `u8`, `u16`, `u32` | `number` | A fractional, non-finite, or out-of-range argument throws a `RangeError`; nothing wraps |
| `i64`, `u64` | `bigint` | Integral numbers in range are accepted as arguments; a fractional or out-of-range number throws a `RangeError` |
| `f32`, `f64` | `number` | NaN, the infinities, and `-0` round-trip; an `f32` argument rounds as `Float32Array` does |
| `bool` | `boolean` | |
| `string` | `string` | UTF-8 in a run, so interior NULs survive; an unpaired surrogate becomes U+FFFD |
| `bytes` | `Uint8Array` | |
| record | `interface` | A plain object; fields keep their IDL names |
| C-style enum | `enum` | A frozen object with forward and reverse mappings (negative values too) |
| rich enum | tagged union | `{ tag: 'Circle', radius: 2.5 }` |
| interface | `class` | See [Objects and lifetime](#objects-and-lifetime) |
| callback interface | `interface` | Any object with the methods; see [Callback interfaces](#callback-interfaces) |
| `T?` | `T \| null` | `undefined` is accepted as `null`. An optional scalar or C-style enum crosses directly as a `{p}_opt_*` struct, with no buffer |
| `[T]` | `T[]` | A list of `i8`, `i16`, `i32`, `i64`, `u16`, `u32`, `u64`, `f32`, or `f64` crosses as a typed array: an argument may be an array (checked element by element) or the matching typed array (`Float64Array` for `[f64]`, passed as is), and a result is a plain array |
| `{K: V}` | `Record<string, V>` | `Record<number, V>` for integer keys of 32 bits or fewer, `Partial<Record<E, V>>` for C-style enum keys; keys are property names (strings) at run time, and a `Map` is accepted as an argument |
| `iter<T>` | `NativeIterator<T>` | Lazy; an `IterableIterator<T>` with `close()` and `[Symbol.dispose]()` |

Arguments are checked before the native call: a value of the wrong type throws
a `TypeError`, and an integer that's fractional or out of its type's range
throws a `RangeError`. That holds for an argument, an element of a list, a
field of a record, and a callback's return value. An async function reports a bad
argument by rejecting. The library itself checks that an enum value is declared,
and fails the call with code -3 if it isn't.

A map's keys are converted from property names before they're checked. For a `bool`
key, any name but `true` becomes `false`, and for an integer key, an empty name becomes
`0`.

The TypeScript declarations are stricter than these checks: they take only the
type shown, so they reject a `Map` or a number for a `bigint`.

A typed array works only as an argument or a callback's return value, in both
JavaScript and TypeScript. Inside a record, a map, or another list, pass a plain
array.

## Objects and lifetime

An interface is a class whose instances each own one strong reference to the
native object. `close()` releases it, and so does `[Symbol.dispose]()`, which a
`using` declaration calls; both are idempotent. (`using` needs TypeScript 5.2 or
a JavaScript engine that supports it; Node.js 22 doesn't.) Using a closed
wrapper throws the package's root error with code -3.

A `FinalizationRegistry` releases a wrapper that's garbage collected without
being closed. But if an object keeps a callback that holds the object's own
wrapper, the two keep each other alive, so close that wrapper or release the
callback yourself.

Every call lends the wrapper to the native side for its duration. When
`close()` runs during a call (from a callback, or while an async method is
pending), the release waits until that call completes.

The synchronous constructor named `new` is the class constructor; other
constructors are static factories, and a class without one can't be
constructed directly. Objects returned, awaited, iterated, decoded from a
record, or passed to a callback method are new wrappers the receiver owns.
Two wrappers may share one native object.

## Errors

Every error extends the package's root class, which is named after the package
(`KvstoreError`) and carries the ABI `code`. When a declaration already has
that name (the `codec` sample's error domain is `CodecError`), the root class
adds `Library` (`CodecLibraryError`).

Each error domain is a class, named by the [shared
rule](/reference/naming/#errors) (`KvError` stays `KvError`, `KitchenErrors`
becomes `KitchenError`, `Failure` becomes `FailureError`). Each of its codes is
a subclass (`KeyNotFoundError`) with a static `CODE` and its payload fields as
properties:

```js
try {
  store.get('missing');
} catch (err) {
  if (!(err instanceof KeyNotFoundError)) throw err;
  console.error(err.code, err.key, err.message); // 1001 missing key not found: missing
}
```

What a failed call throws follows its `throws`:

- `throws: SomeDomain`: that domain's classes. Domains are open: a positive
  code the bindings don't know (the library added it later) is an instance of
  the domain class itself, with its `code` and message. Codes of different
  domains may share a value.
- `throws: any`: the root class, with code -1 and the library's message.
- A runtime failure of a throwing call: the root class, with code -2 for a
  producer panic, -3 for a marshalling failure, or -4 for a callback
  implementation that failed (which a Rust producer reports as -1 or one of its
  own codes).
- Nothing declared: a failure is a producer bug, and the binding throws the root
  class with the code and the producer's message (see [the trap
  policy](/guides/errors-and-memory/#the-trap-policy)).
- A cancelled call: a rejection with `CancelledError` (code -5).

To construct an error yourself, for example to throw it from a callback, pass
its fields first when it has any: `new RejectedError({ key, reason },
message?)`, or `new InvalidPathError(message?)` for a code without fields. The
message defaults to the IDL's, but placeholders in it (`{key}`) aren't filled
in; only the producer does that ([issue
77](https://github.com/weavefoundry/weaveffi/issues/77)). A field named
`message`, `code`, `name`, or `stack` replaces the error's own property of that name ([issue
70](https://github.com/weavefoundry/weaveffi/issues/70)). If a code's class
would have the same name as another export, the domain's name goes in front
(`KvKvError` for a code `Kv` of `KvError`).

## Async and cancellation

An async function returns a `Promise`. Its completion may arrive on any
producer thread; koffi runs it on the JavaScript thread, where it settles the
promise. A pending call keeps the event loop alive, so a script that awaits
nothing else still waits for it.

A cancellable function takes an optional last argument with an `AbortSignal`:

```js
import { CancelledError } from 'kvstore';

const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 1000);
try {
  const removed = await store.compact(60_000, { signal: controller.signal });
} catch (e) {
  if (!(e instanceof CancelledError)) throw e;
  console.log('cancelled');
} finally {
  clearTimeout(timer);
}
```

Aborting the signal cancels the native token, and the call rejects with
`CancelledError`. An already-aborted signal cancels the call before it
starts.

## Callback interfaces

Any object with the interface's methods implements it; the methods are
camelCase. Arguments arrive converted: strings and bytes as `string` and
`Uint8Array`, records decoded, and objects as new wrappers the
implementation owns (close them, or let the garbage collector release
them). A parameter of an optional callback interface (`Cb?`) takes `null`
for none.

Methods must be synchronous. An `async` method that should return a value always
fails. TypeScript accepts an `async` method where the interface's returns nothing,
but the library doesn't wait for its promise, so an error in it is an unhandled
rejection, which ends a Node.js program.

A method may return any type but an iterator or a callback interface. Its
return value is checked and handed to the library in this form:

| IDL return | Return from JavaScript | What the library receives |
|------------|------------------------|---------------------------|
| direct (numbers, `bool`, C-style enums) | the value | the value (integers range-checked) |
| optional scalar (`i32?`, `Mode?`, ...) | the value, or `null` | a `{p}_opt_*` struct |
| numeric list (`[f64]`, ...) | an array or the matching typed array | a copy in a run from `{p}_alloc`, which the library adopts |
| `string`, `bytes` | a `string`, a `Uint8Array` | a copy in a run the library adopts |
| record, rich enum, other `T?`, `[T]`, `{K:V}` | the value | its encoding, in a run the library adopts |
| `I` | a wrapper (never `null`) | a new strong reference to its object |
| `I?` | a wrapper or `null` | a new strong reference, or null |

Nothing unwinds through native code; how a failure reaches the library
follows the method's `throws`:

- A method declared `throws: SomeDomain` may throw one of that domain's errors,
  and the library receives its code and fields. A Rust producer re-renders the
  message from the fields. Any other exception is reported as code -1 with its
  message.
- A method declared `throws: any` reports any exception as code -1 with its
  message.
- A method that doesn't declare `throws` reports an exception, or a return
  value of the wrong type, as code -4 with its message.

```js
const policy = {
  ttlFor(key, requested) {
    return key.startsWith('tmp/') ? 60n : requested;
  },
  admit(entry) {
    if (entry.key.startsWith('secret')) {
      throw new RejectedError({ key: entry.key, reason: 'no secrets' });
    }
    return { ...entry, tags: ['admitted'] };
  },
  route(key, home) {
    return home;
  },
};
store.setPolicy(policy);
```

Under the hood, an implementation crosses as the `{p}_{Cb}` struct: a context
(an integer the package maps back to the implementation) and the interface's
vtable, the table of functions the library calls. The vtable is built once per
interface and lives as long as the process, so the number of functions
registered with koffi stays small however many implementations are live. The
library calls the vtable's `free` to release an implementation.

### Threading

The producer may call back from any thread, and every JavaScript call runs
on the JavaScript thread:

- A call made on the JavaScript thread, which is then inside a call into the
  library, runs directly, nested inside that call.
- A call made on any other thread is queued by koffi for the JavaScript
  thread and runs from its event loop, while the producer thread waits for
  it to return. Nothing runs while the JavaScript thread is busy, so such
  calls are delivered only once the current JavaScript task returns to the
  event loop.
- The library's release of an implementation (its vtable's `free`) may come
  from any thread and follows the same rules.

The waiting in the second rule can deadlock. If the JavaScript thread is inside
a synchronous call that itself waits for the thread making the callback (joins
it, or waits on a lock it holds), neither thread can proceed. So:

- Make calls that wait for callbacks from other threads `async`, or have
  the producer call back on the calling thread.
- Return to the event loop regularly while callbacks from other threads are
  expected: a long-running JavaScript task delays them.

## Iterators

An `iter<T>` result is a lazy `NativeIterator<T>`: each `next()` makes one
native call.

```ts
for (const key of store.keys('user.')) {
  console.log(key);
}

using entries = store.entries(null);
const first = entries.next(); // the rest is released when the block exits
```

The native iterator is destroyed when it's exhausted, when it fails, when a
`for...of` loop breaks, on `close()` or at the end of a `using` declaration's
block, or when the iterator is garbage collected.

## Packaging

`weaveffi package` writes one npm tarball per desktop platform and one for the
main package. A `{package}-{os}-{cpu}` package carries only that platform's
library, and its `os` and `cpu` fields keep npm from installing it elsewhere.
The main package lists them all in `optionalDependencies`, so `npm install`
fetches the main package, koffi, and the one platform package that matches. See
[Packaging](/guides/packaging/).

## Leak counters

The package's `./debug` export reads the library's live-resource counters, for
tests of code that uses the bindings: live objects (0), callbacks (1),
iterators (2), cancel tokens (3), and runs (4). It isn't part of the API:

```js
import { debugLive } from 'kvstore/debug';

debugLive(0); // live objects, as a bigint
```

`debugLive(-1)` is `1n` when the library counts at all (a Rust producer needs
the `weaveffi` crate's `leak-check` feature); otherwise every count is `0n`.

## How values cross

You don't need this section to use the bindings; it explains the generated
code.

`index.js` lists the C signature of every function it calls (`$sigs`), one slot
per C value:

- a scalar (`i32`, `bool`, ...), an optional scalar (`opt_i64`), a run (`run`),
  a pointer (`ptr`), or a callback interface (`cb`);
- the slots the transport fills in itself: the error slot (`err`), an
  iterator's item slot (`out:<kind>`), and an async call's completion
  (`done:<kind>`) and context (`ctx`).

```js
const $sigs = {
  kvstore_Store_put: ['run', ['ptr', 'run', 'run', 'i32', 'opt_i64', 'err']],
  kvstore_Store_KeysIterator_next: ['i32', ['ptr', 'out:run', 'err']],
  kvstore_Store_compact: ['void', ['ptr', 'u32', 'ptr', 'done:u32', 'ctx']],
  // ...
};
```

`native.js`, the transport, declares the C structs with koffi and binds each
function exactly as the header declares it. A bound function takes and returns
one JavaScript value per C value:

- A run is a `Uint8Array`, lent for a parameter and copied for a return, whose
  run the transport then releases with `{p}_run_free`.
- An optional scalar is the value or `null`.
- An object is a `bigint` handle or `null`.

After a synchronous call, the transport reads the error slot. On a failure, it
clears the slot and throws. The generated API above it checks arguments,
encodes and decodes strings and buffers, and lends, adopts, and clones objects:

```js
  setCapacity(capacity) {
    const $self = $lend(this, Store$);
    try {
      const $a0 = $check.U32(capacity, 'capacity');
      $f.kvstore_Store_set_capacity($self, $a0);
    } catch ($e) {
      throw $fault($e);
    } finally {
      $unlend(this);
    }
  }
```

A typed-array argument is lent to the library in place: its elements are
aligned for their type, since a typed array's offset is always a multiple of
its element size.

Value buffers are encoded and decoded by one pair of functions per type. A
record's or rich enum's are named after it (`$w$Entry`, `$r$Entry`), and a
composite's after its shape (`$w_list_opt_Entry` writes `[Entry?]`). Each
declaration is bound under its public name plus `$` (`Store$`) and exported
under the public name, so no declaration can shadow a global the generated code
uses, such as `Map` or `TypeError`.

## Known limitations

- A synchronous call can deadlock with a callback from another thread (see
  [Threading](#threading)).
- The package runs only on platforms koffi supports.
- The package doesn't support Electron yet. It reads strings, bytes, records,
  lists, and errors through external buffers, which Electron forbids, so calls
  that return them throw ([issue
  130](https://github.com/weavefoundry/weaveffi/issues/130)).
- A string from the library loses a leading U+FEFF (a byte order mark), with no error. In a
  map, a key that starts with one can replace another entry ([issue
  153](https://github.com/weavefoundry/weaveffi/issues/153)).
- A map from the library loses its entry for the key `__proto__` ([issue
  117](https://github.com/weavefoundry/weaveffi/issues/117)).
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
- A numeric list result is copied into a plain array. As an argument, the
  matching typed array is lent to the library without a copy, while a plain
  array is checked and copied first.
- The package is ESM only, and its declarations need TypeScript 5.2 or
  later (for `Symbol.dispose`).
