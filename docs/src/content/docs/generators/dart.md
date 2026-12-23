---
title: "Dart"
description: "Use the Dart package WeaveFFI generates in command-line and Flutter apps: loading, types, disposal, exceptions, Futures, callbacks, and threading rules."
---

The Dart target generates a standalone Dart package that calls the
producer's [C ABI](/reference/abi/) (revision 6) through `dart:ffi`. It
works in Dart command-line apps and in Flutter apps on the desktop, Android,
and iOS. Records become value classes, rich enums sealed class hierarchies,
interfaces disposable wrapper classes, async functions `Future`s, iterators
lazy `Iterable`s, and callback interfaces abstract classes you implement.

Dart is a [Tier 2](/stability/#target-tiers) target: it may lag Tier 1 on
new ABI work, but it passes the same conformance suite as every other target
before a release.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```dart
import 'package:calculator/calculator.dart' as calc;

void main() {
  print(calc.add(2, 3));
  print(calc.greet('Dart'));
  try {
    calc.divide(1, 0);
  } on calc.DivisionByZeroException catch (e) {
    print('(${e.code}) ${e.message}');
  }
}
```

## What gets generated

For the `kvstore` sample:

```text
dart/
├── pubspec.yaml            # package `kvstore`, depends on `ffi`
├── README.md
├── lib/kvstore.dart        # the library: its imports and parts
├── lib/src/runtime/*.dart  # the runtime (loader, errors, codecs, ...) and contract rows
└── lib/src/api.dart        # every declaration of the library
```

The whole binding is one Dart library split into parts, so you import a single
file: `import 'package:kvstore/kvstore.dart';`. Runtime parts the API doesn't
use (async, callbacks, typed arrays, optional scalars, ...) aren't emitted.

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.dart]` key | Default | Meaning |
|---|---|---|
| `name` | the C prefix | Package name, and the file name of the library to import |
| `sdk` | `">=3.10.0 <4.0.0"` | The pubspec's Dart SDK constraint |

The package needs Dart 3.10 or later, the first release with
`NativeCallable.isolateGroupBound`, which delivers void callback methods from
any thread (see [Threading](#threading)). It also needs the `ffi` package, 2.1
or later, which supplies `Arena` and `calloc`.

:::caution[Callback interfaces on Dart 3.14 and later]
Dart 3.14 put `NativeCallable.isolateGroupBound` behind the
`--experimental-shared-data` VM flag. Without the flag, the process aborts the
first time you pass an implementation of a callback interface. If your library
declares one, stay on Dart 3.10 through 3.13, for example with `sdk = ">=3.10.0
<3.14.0"`. Libraries without callback interfaces aren't affected. See
[issue 67](https://github.com/weavefoundry/weaveffi/issues/67).

Callbacks can also crash earlier versions. Read [Callback
crashes](#callback-crashes) before you use them.
:::

## Install and load

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

Add the generated package as a dependency, for example by path, and run
`dart pub get`:

```yaml
dependencies:
  kvstore:
    path: bindings/dart
```

The bindings open the native library on first use: `libkvstore.dylib` on macOS,
`libkvstore.so` on Linux and Android, and `kvstore.dll` on Windows, found
through the platform's normal search. Set `{P}_LIBRARY` (`KVSTORE_LIBRARY`) to
a full path to load a specific build. On iOS, and on macOS when the file isn't
found, the bindings look the symbols up in the running executable, which is how
a statically linked or embedded library is found.

## Load-time checks

Before any other call, the bindings check the library and throw a
`NativeLibraryException` if it can't be opened or doesn't match:

- **The ABI revision.** `{p}_abi_version()` must return 6.
- **[The contract](/reference/abi/#the-contract).** The bindings embed one row
  per function, interface, interface member, record, enum, callback interface,
  callback method, error domain, and error code. A row holds the declaration's
  contract function, the hash of its canonical signature, and its path. The
  library must export each function, and it must return the row's hash.

If the library can't be found, the message is `can't open 'libkvstore.so'` on
Linux, and `the native library 'kvstore' isn't loaded` on macOS, where the
bindings also look in the program itself.

For a mismatch, the message names the first declaration that differs:
`kvstore: Store.put is missing from the library` or
`kvstore: Store.put changed since these bindings were generated`. Declarations
the library has and the bindings don't are fine, so a library that adds
functions, error codes, or callback methods keeps working with older bindings.

`NativeLibraryException` is an `Exception`, thrown from whichever call into
the library comes first, so an app can catch it and report a broken install.
The load isn't cached when it fails: the next call tries again.

## Naming

A library is one namespace, and so is its Dart package: every type and function
is a top-level name. Functions and members use lowerCamelCase, and types use
UpperCamelCase. These names gain a trailing `_` ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- a name that collides with a Dart keyword or a type the bindings use
  (`class_`, `String_`, `Int32List_`);
- an interface member named like one that every wrapper declares or inherits
  (`dispose`, `hashCode`, `toString`, `runtimeType`, `noSuchMethod`), so a
  method `dispose` is `dispose_()`;
- a record field named like one of those `Object` members;
- an error-code field named `code` or `message` (kvstore's
  `CallbackFailed { message }` has a `message_` field).

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | Dart type | Crosses the ABI as |
|---|---|---|
| `i8` to `i64`, `u8` to `u64` | `int` | by value (`u64` as its two's-complement bit pattern) |
| `f32`, `f64` | `double` | by value |
| `bool` | `bool` | C `bool` |
| C-style enum | an enhanced `enum` with `value` and `fromValue` | `int32_t` |
| `T?` of a scalar or C-style enum | `T?` | a `{p}_opt_{prim}` struct (`{has, value}`) by value |
| `string` | `String` | a `{p}_run` of UTF-8, so interior NULs survive; an unpaired surrogate becomes U+FFFD |
| `bytes` | `Uint8List`; a parameter takes any `List<int>` | a `{p}_run` of the bytes |
| `[T]` of a number (`i8` to `i64`, `u16` to `u64`, `f32`, `f64`) | `List<int>` or `List<double>` | a `{p}_run` of the packed elements |
| Record | a `final class` with final fields, named constructor arguments, and value equality | a `{p}_run` holding a value buffer |
| Rich enum | a `sealed` class with one `final` subclass per variant | a `{p}_run` holding a value buffer |
| Any other `T?`, `[T]`, `{K:V}` | `T?`, `List<T>`, `Map<K, V>` | a `{p}_run` holding a value buffer |
| Interface | a `final class` wrapper | object pointer (`Interface?` is a nullable pointer) |
| `iter<T>` | `Iterable<T>` | native iterator |
| Callback interface | an `abstract class` you implement | a `{p}_{Cb}` struct (`{ctx, vtable}`) by value; `Cb?` passes a null vtable for none |

The runtime mirrors each C struct with a private `dart:ffi` `Struct`
(`_Run`, `_OptI32`, `_CallbackArg`), passed and returned by value, so the
generated `lookupFunction` signatures match the header slot for slot.

An argument that crosses as a run (a string, bytes, a numeric list, or a value
buffer) is copied into native memory for the call. A typed list such as
`Int32List` is copied as is; any other list is converted first. A returned run
is copied into Dart memory and released with `{p}_run_free`.

A returned numeric list is a fixed-length typed list (`Int32List`,
`Float64List`, and so on) behind the `List<int>` or `List<double>` type. A
`bytes` value from the bindings is always a `Uint8List`, while a `bytes`
parameter (or a callback's `bytes` return) takes any `List<int>`, so a list
literal works too. Inside records and other value buffers, optionals and lists
keep the value-buffer encoding.

The bindings don't check that an `int` fits the IDL type. A value out of range
wraps silently: `-1` passed as a `u32` arrives as 4294967295 ([issue
96](https://github.com/weavefoundry/weaveffi/issues/96)). Check
untrusted numbers before you pass them.

Records and rich-enum variants implement `==`, `hashCode`, and `toString`:
lists, maps, and byte arrays compare element by element. Interface wrappers
compare by Dart identity, so two wrappers of the same native object aren't
equal.

Each distinct optional, list, or map type that crosses inside a value buffer
gets one private encoder and decoder, named after the type's shape
(`_pack_list_Entry`, `_unpack_map_string_string`).

## Objects and lifetime

Each wrapper holds one strong reference. Call `dispose()` when you're done;
an undisposed wrapper is released by a `NativeFinalizer` when it's
collected. (Don't rely on that for an object that holds a callback: [it can crash
the process](#callback-crashes).) Disposing twice is harmless, and using a
disposed wrapper throws a `StateError`.

```dart
final store = Store.open('/tmp/data');      // factory constructor
store.put('key', [1, 2, 3], EntryKind.persistent, null);
final copy = store.share();                 // a second reference
store.dispose();
copy.count();                               // still valid
copy.dispose();
```

Every call borrows the wrapper's pointer for its duration. If a callback
disposes a wrapper that a call in progress is using, the release waits until
that call returns, so the native object never disappears mid-call. Wrappers
are `Finalizable`, so Dart keeps them alive until the end of any call that
uses them. An object written into a value buffer (a record field, a list
element) is encoded as a fresh reference, so the wrapper stays usable.

## Errors

Each error domain becomes an exception class extending `NativeException`, named
by the [shared rule](/reference/naming/#errors) (`KvError` is `KvException`,
`KitchenErrors` is `KitchenException`), with one final subclass per code
(`KeyNotFound` is `KeyNotFoundException`). Payload fields are typed properties,
and the code's documented message is the default for the optional trailing
`message` argument:

```dart
try {
  store.get('missing');
} on KeyNotFoundException catch (e) {
  // 1001: key not found: missing (missing)
  print('${e.code}: ${e.message} (${e.key})');
} on KvException {
  // any other KvError code, including ones these bindings don't know
}
```

In an exception you construct yourself, placeholders in the default message
(`{key}`) aren't filled in; only the producer does that.

What a failed call throws follows its `throws`:

- `throws: KvError`: that domain's exceptions. Codes are only unique within a
  domain, so the bindings decode a failure by the function's own domain
  (calculator's `CalcError.DivisionByZero` and `ParseError.NotANumber` are both
  code 1). Domains are open: a positive code the bindings don't declare (from a
  newer library that added a code) arrives as the domain class itself
  (`KvException`) with its code and message, never as a crash, so catch the
  domain class to stay forward compatible.
- `throws: any`: a plain `NativeException` with `genericCode` and the producer's
  message (kvstore's `importLines` fails with "line 2: expected key=value").
- A runtime failure of a throwing call: a plain `NativeException` with the
  negative code.
- Nothing declared: a failure is a bug in the producer, so it follows the [trap
  policy](/guides/errors-and-memory/#the-trap-policy). The binding throws a
  `NativeError`, an `Error` (not an `Exception`) carrying the runtime `code` and
  the producer's `message`. For example, the codec sample's `echoChar('ab')`
  passes a string that isn't one character, so it throws a `NativeError` with
  `marshalCode`.

The runtime codes are constants on `NativeException`: `genericCode` (-1),
`panicCode` (-2), `marshalCode` (-3), `foreignCode` (-4, a callback
implementation failed), and `cancelledCode` (-5). A Rust producer reports a failed
callback as -1 or one of its own codes instead of -4. Cancellation always surfaces
as `CancelledException`.

## Async and cancellation

An async function returns a `Future`. The producer completes it exactly
once, from any thread, through a `NativeCallable.listener` that stays open
until then; the result (which the bindings own) is decoded on the event
loop.

A cancellable function takes an optional named `CancelToken`:

```dart
final token = CancelToken();
final pending = store.compact(60000, cancelToken: token);
token.cancel();
try {
  await pending;
} on CancelledException {
  // completed with code -5 without waiting for the work
}
```

One token can serve any number of calls, a token that's already cancelled
cancels a call at launch, and cancelling after completion does nothing. The
bindings create a native token for each call, cancel it when the
`CancelToken` is cancelled, and destroy their reference when the call
completes.

A call that can't start, because an object is disposed or the library won't load,
throws immediately instead of returning a failed `Future`.

## Callback interfaces

Implement the generated abstract class and pass an instance. The bindings keep
it in a table until the producer releases it, so you don't need to hold another
reference. An optional callback parameter (`Policy?`) takes `null` for none.

```dart
class NoSecrets implements Policy {
  @override
  int? ttlFor(String key, int? requested) => requested;

  @override
  Entry admit(Entry entry) {
    if (entry.key.startsWith('secret')) {
      throw RejectedException(entry.key, 'no secrets');
    }
    return entry;
  }

  @override
  Store route(String key, Store home) => home;
}

store.setPolicy(NoSecrets());
// ...
store.setPolicy(null);  // before dispose(): see "Callback crashes"
store.dispose();
```

- **Arguments.** Arguments are copied before the method runs (a numeric list
  into a typed list). The implementation owns the objects it receives, so call
  `dispose()` on them when you're done. One that you return, such as `home` above,
  is copied after the method ends, so you can't dispose it there.
- **Returns.** A method may return any type but an iterator or a callback
  interface. A scalar is returned by value, an optional scalar as its
  `{p}_opt_{prim}` struct, and an object as a fresh strong reference the
  producer adopts. A string, bytes, a numeric list, or a buffered value is
  copied into a run allocated with `{p}_alloc`, which the producer adopts.
- **Errors.** Exceptions never unwind into the producer. A method declared
  `throws: KvError` may throw that domain's exceptions, which reach the
  producer with their code and fields. So a `store.put` that `admit` above
  rejects fails with the same `RejectedException`, with the message the
  producer renders from its fields. Any other exception, and any exception from
  a `throws: any` method, reports `genericCode` (-1) with the exception's text
  (a `NativeException`'s `message`). A method that declares no errors reports
  `foreignCode` (-4).
- **Reentrancy.** A method may call back into the library: every call has its
  own error and out slots, so a call made from inside a callback never disturbs
  the call that's waiting on it.

### Callback crashes

Two bugs can crash a program that uses callbacks, on Dart 3.11 at least. Dart
code can't catch either one:

- **A void method, then one that returns a value, in the same call.** The
  process aborts with `Cannot invoke native callback from a leaf call` ([issue
  108](https://github.com/weavefoundry/weaveffi/issues/108)). In the kvstore
  sample, each listener gets `accepts` (which returns a value) and then
  `onChange` (which doesn't). With two listeners on one store, the second's
  `accepts` follows the first's `onChange`, so the first `put` aborts. One
  listener is enough to abort the process when `importLines` imports two lines.
  Use one listener, and make one change per call.
- **An object that holds a callback, left to the garbage collector.** The process
  crashes with a segmentation fault ([issue
  109](https://github.com/weavefoundry/weaveffi/issues/109)). Remove the callback
  yourself (`store.setPolicy(null)`, `store.unsubscribe(id)`), and then call
  `dispose()`. Calling `dispose()` alone isn't always enough, because an object
  passed to a callback, such as `home`, keeps the store alive too.

If you're designing a library for Dart, an interface whose methods all return
values avoids most cases of the first bug. Releasing a callback counts as a void
method, though, so don't release one and then call another in the same call.

### Threading

How a method runs depends on its return type:

- **A method that returns a value** is a `NativeCallable.isolateLocal`
  trampoline. It runs synchronously, so it can only run on the isolate's thread
  while a call from Dart is in progress. A policy or a filter that the library
  consults during a call works this way.
- **A void method** is a `NativeCallable.isolateGroupBound` forwarder. The
  producer may call it from any thread; the forwarder copies its arguments and
  returns at once, and the method runs later on the event loop (even when the
  call came from the isolate's own thread), in the zone that passed the
  instance. An exception there is an uncaught error of that zone, and a void
  method can't fail the producer's call even when it's declared to throw. The
  producer's release of an implementation is forwarded the same way, after every
  call made before it.

The bindings pass each implementation with a vtable, a static table of the
functions the producer calls, and flag it as
[thread-affine](/guides/errors-and-memory/#thread-affine-callbacks)
(`{P}_VTABLE_THREAD_AFFINE`). The producer records the thread that passed it
and refuses to call a value-returning method from any other thread: the method
doesn't run, and the producer sees it fail with `foreignCode` (-4) and the
message "callback called off its thread". Without the flag, such a call would
make the Dart VM abort the process.

For example, the kvstore sample's `compact` notifies listeners from a worker
thread. A Dart `Listener`'s `accepts` returns a value, so it's refused there;
the listener is detached, and compaction carries on.

A library that later appends a callback method keeps working with these
bindings: calling the method they lack fails in the producer with -4.

## Iterators

An `iter<T>` return is a lazy `Iterable<T>`: each step pulls one element from
the native iterator, and iterating again starts a new one. The native
iterator is destroyed when iteration finishes or fails, or by a finalizer
when an iteration is abandoned (`first`, `take`, a `break`) and collected.
Because the `Iterable` is lazy, a failure throws from the first step, not from
the call that returned it.

```dart
for (final key in store.keys('user.')) {
  print(key);
}
```

## Packaging

`weaveffi package` writes the pub package `dart/{package}/` with each desktop
platform's library under `native/<platform>/`. The packaged loader picks the
running platform's library (by `Abi.current()`). If `{P}_LIBRARY` is set, it tries
only that path. Otherwise, it looks in this order:

1. inside the package itself, resolved with `Isolate.resolvePackageUriSync`;
2. under the current working directory;
3. on the system search path.

A compiled app (`dart compile exe`) has no package to look inside. Ship
`native/` with it and start it from the directory that holds `native/`, or set
`{P}_LIBRARY`. Test it from a copy outside your project, because inside it the
app may still find the package.

For iOS and Android, add the library to the Flutter app's native build yourself
(see [the FAQ](/faq/#does-it-work-with-flutter)). See
[Packaging](/guides/packaging/).

## Performance notes

- **Pooled slots.** Every call takes a frame from a per-isolate pool: the
  native error slot, an out slot for an iterator's element, and an `Arena` for
  staged arguments. The frame goes back to the pool when the call returns, so
  steady-state calls allocate no native memory for their slots.
- **Direct values.** Optional scalars cross as small structs and numeric lists
  as packed runs, skipping the value buffer entirely.
- **Leaf calls.** When the API declares no callback interfaces, synchronous
  calls are bound as leaf calls (`isLeaf: true`), which skips the VM's
  safepoint transition. A leaf call blocks its isolate group's garbage
  collector until it returns, so keep such functions fast.

## Known limitations

- A value-returning callback method can only run on the isolate's thread,
  during a call from Dart. A producer that calls one from its own threads
  (a worker thread, an async executor) gets a -4 failure instead of a
  result (see [Threading](#threading)).
- A wrapper can't be sent to another isolate. Create the object in the isolate
  that uses it.
- The producer pins a vtable to the OS thread that passed it. The main
  isolate of a Dart program, and Flutter's root isolate, stay on one
  thread, but the VM may move another isolate (one started with
  `Isolate.spawn` or `Isolate.run`) to a different thread between event-loop
  turns. In such an isolate, pass an implementation and use it within one
  synchronous stretch of code, or expect its value-returning methods to fail
  with -4 after an `await`.
- Callback interfaces rely on `NativeCallable.isolateGroupBound`, which is
  experimental in the Dart SDK and needs a VM flag from Dart 3.14 (see
  [Configuration](#configuration)). Two bugs can also crash a program that uses
  callbacks (see [Callback crashes](#callback-crashes)).
- A call that throws while it encodes its arguments leaks the object references it
  had already encoded. An example is a list with a live object and then a disposed one
  ([issue 139](https://github.com/weavefoundry/weaveffi/issues/139)).
- An integer that's out of range wraps around instead of throwing ([issue
  96](https://github.com/weavefoundry/weaveffi/issues/96)).
- Some names don't compile: a type that matches an enum's variant class, such as
  `ShapeCircle` beside an enum `Shape` with a variant `Circle` ([issue
  69](https://github.com/weavefoundry/weaveffi/issues/69)), and an error code that matches
  its domain, such as `Io` in `IoError` ([issue
  143](https://github.com/weavefoundry/weaveffi/issues/143)).
- Library loading uses `DynamicLibrary`; Flutter's native-assets build hooks
  aren't generated.
