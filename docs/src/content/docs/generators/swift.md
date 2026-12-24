---
title: "Swift"
description: "Use the SwiftPM package WeaveFFI generates: linking, load-time checks, type mapping, ARC-managed objects, errors, async, callbacks, and XCFrameworks."
---

The Swift target emits a standalone SwiftPM package that wraps the [C
ABI](/reference/abi/) (revision 6) in idiomatic Swift. Records and rich enums
become `Hashable` structs and enums, interfaces become ARC-managed `final class`
wrappers, error domains become `Error` enums, and callback interfaces become
class-bound protocols. Async functions are `async` with task cancellation, and `iter<T>`
returns are lazy `Sequence`s.

Swift is a [Tier 1](/stability/#target-tiers) target: it tracks every
ABI revision as it lands and runs the full conformance suite in CI, on macOS and
Linux.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```swift
import Calculator

try CalculatorLibrary.check()
print(Calculator.add(a: 2, b: 3))
print(Calculator.greet(name: "Swift"))

do {
    _ = try Calculator.divide(a: 1, b: 0)
} catch CalcError.divisionByZero(let message) {
    print(message)
}
```

## What gets generated

For a package named `kvstore`:

```text
swift/
├── Package.swift
└── Sources/
    ├── CKvstore/
    │   ├── kvstore.h              # copy of the C header
    │   └── module.modulemap       # system library: links `kvstore`
    └── Kvstore/
        ├── Kvstore.swift          # the wrapper API
        └── WeaveFFIRuntime.swift  # runtime support: load check, codec, errors
```

`WeaveFFIRuntime.swift` depends only on the module and library names, so it
changes only when they do.

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.swift]` key | Default | Meaning |
|---|---|---|
| `name` | the package name in PascalCase (`key-store` becomes `KeyStore`) | Package, product, and Swift module; the C module adds a `C` prefix |
| `min_macos`, `min_ios` | `"11.0"`, `"13.0"` | The minimum versions in the manifest's `platforms:` |
| `xcframework_url` | a placeholder | Where the packaged binary target downloads `C{Module}.xcframework.zip`; `{version}` and `{file}` are substituted |

## Build and link

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

Depend on the package by path or from a repository, and tell the linker where
`libkvstore` lives:

```swift
dependencies: [.package(path: "bindings/swift")],
targets: [
    .executableTarget(
        name: "App",
        dependencies: [.product(name: "Kvstore", package: "swift")]
    ),
]
```

```bash
swift build -Xlinker -L/path/to/lib -Xlinker -rpath -Xlinker /path/to/lib
```

Pass the same flags to `swift run` and `swift test`.

SwiftPM identifies a path dependency by its directory's name, which is why the
example says `package: "swift"`. Two generated packages in one app need
different names, so copy or link each `swift/` directory under a name of its
own, such as `kvstore-swift`, and use that name for `path:` and `package:`.

The package needs SwiftPM 5.9 or later. An app in the Swift 6 language mode can use it,
but don't compile the package's own sources in that mode: if the API has callback
interfaces, the process crashes when the library calls one (see [Known
limitations](#known-limitations)).

The program links the library when it's built, and the platform's dynamic loader finds it
when the program starts (through its install name, an rpath, `DYLD_LIBRARY_PATH`, or
`LD_LIBRARY_PATH`). The program ignores the `{P}_LIBRARY` variable that other targets
read.

When a `CKvstore.xcframework` sits next to `Package.swift`, the manifest uses
it as a binary target instead of the system library, so apps link without
flags.

## Load-time checks

Before the first call, the bindings check that the library implements C ABI
revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration they were generated with is unchanged. The check runs once per process.

If the library lacks a declaration, the program doesn't link. A library with
extra declarations passes the check, so a library that adds functions, error codes, or
callback methods keeps working with older bindings.

To handle a mismatch, call `{Module}Library.check()` at startup. It throws a
`LoadError` naming the first mismatch:

```swift
do {
    try KvstoreLibrary.check()
} catch let error as KvstoreLibrary.LoadError {
    // .abiMismatch(found:expected:) or .changed(declaration:)
    print(error.localizedDescription)
}
```

```text
Kvstore: the native library 'kvstore' implements C ABI revision 5, but these bindings need revision 6
Kvstore: Store.put changed since these bindings were generated; regenerate the bindings or rebuild the library 'kvstore'
```

Any other call into a library that doesn't match stops the process with the same
message, whether or not `check()` ran, since a stale binding would otherwise
corrupt memory. `KvstoreLibrary.abiVersion` is the revision the bindings need.

`check()` can't report two problems. If the dynamic loader can't find the library, the
process stops before `main` runs. If you later replace the library with an incomplete one,
the program stops when it starts or, on some systems, the first time it needs a missing
function.

## Naming

A library is one namespace, and so is its Swift module. Records, enums, error
domains, interfaces, and callback protocols sit at file scope, and each free
function is a top-level `public func`. Call one unqualified, or qualify it with
the module name when another module declares the same name:

```swift
import Kvstore

let store = try await Kvstore.openStore(path: "/data")
let stats = try summarize(store: store, prefix: nil)
```

Functions, methods, parameters, record fields, and enum cases are
lowerCamelCase (`expiresAt`, `.keyNotFound`), and every argument is labeled.
These names gain a trailing `_` ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- a Swift keyword (`class_`);
- an interface member spelled like one the class declares (`ptr`, `clonePtr`,
  `wvRead`, `wvWrite`);
- an error field named `message`, as in
  `case callbackFailed(message: String, message_: String)`;
- an error code spelled like a member of its enum (`errorCode`, `message`,
  `errorDescription`). A code spelled `unknown` instead renames the [catch-all
  case](#errors) to `unknown_`.

Doc comments carry over, with backticked API names in their Swift spelling
(`` `new_op` `` becomes `` `newOp` ``), and deprecated declarations get
`@available(*, deprecated, message:)`.

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | Swift type | Crosses the ABI as |
|---|---|---|
| `i8` to `i64`, `u8` to `u64` | `Int8` to `Int64`, `UInt8` to `UInt64` | The scalar |
| `f32`, `f64` | `Float`, `Double` | The scalar |
| `bool` | `Bool` | C `bool` |
| `string` | `String` | A run of UTF-8 |
| `bytes` | `Data` | A run of bytes |
| C-style enum | `enum E: Int32, CaseIterable, Sendable` | `int32_t` |
| Record | `struct`, `Hashable` and `Sendable` | A run holding a value buffer |
| Rich enum | `enum` with associated values, `Hashable` and `Sendable` | A run holding a value buffer |
| `T?` of a number, `bool`, or C-style enum | `T?` | A `{p}_opt_{prim}` struct |
| `[T]` of a number other than `u8` | `[T]` | A run holding the packed elements (a typed array) |
| Any other `T?`, `[T]`, `{K: V}` | `T?`, `[T]`, `[K: V]` | A run holding a value buffer |
| Interface | `final class`, `Hashable` by identity, `@unchecked Sendable` | Object pointer |
| `Interface?` | optional wrapper | Nullable pointer |
| Callback interface | `any P`, where `protocol P: AnyObject, Sendable` | A `{p}_{Cb}` struct of a context and a vtable |
| `Cb?` | `(any P)?` | The same struct, with a null vtable for `nil` |
| `iter<T>` | `NativeSequence<T>` | Iterator handle |

A `usize` or `isize` in a Rust producer is a `UInt64` or `Int64`, and a `char`
or a custom type arrives as its IDL type, usually `String`.

A string, `Data`, or typed-array argument lends its own storage for the call,
with no copy. A returned run (`WvRun` in the generated code) is copied once, or
decoded in place, and then released with `{p}_run_free`. Strings cross as their
UTF-8 bytes with a length, so interior NULs survive. Floats round-trip bit for
bit, including NaN and `-0.0`.

## Objects and lifetime

```swift
do {
    let store = try Store.open(path: "/tmp/data")
    let entry = try store.put(
        key: "greeting", value: Data("hi".utf8), kind: .volatile, ttlSeconds: nil)
    print(entry.version)  // 1
}  // the last reference is gone, so `deinit` releases the store
```

An interface becomes a `final class` that holds one strong reference. There's no
`close()`: `deinit` releases the reference when the last Swift reference to the wrapper
goes away. Swift keeps every argument and the receiver alive for the whole call, so a
wrapper can't be freed mid-call.

A constructor named `new` becomes `init`. Other constructors and statics become
`static func`s, such as `Store.open(path:)`.

If an object keeps a callback that refers to the same object, neither is ever released: a
store and a listener that holds it, for example. Make the callback's reference `weak`, or
unsubscribe the callback when you're done.

Writing an object into a value buffer, or returning it from a callback method,
clones its reference, and reading one adopts the reference into a new wrapper.
Two wrappers can therefore share one native object. Wrappers that share an object are
`==`, and others aren't, so `store.share() == store`. A record or enum carrying objects is
`Hashable` too.

## Errors

Catch one case of an error domain's enum, or the enum itself for any of its codes. Each
case carries the library's message and the code's fields:

```swift
do {
    _ = try store.get(key: "missing")
} catch let KvError.keyNotFound(message, key) {
    print(key, message)  // missing key not found: missing
} catch let error as KvError {
    print(error.errorCode, error.message)  // any other code of the domain
}
```

- **Each domain** is an `enum` named by the [shared rule](/reference/naming/#errors)
  (`KvError` stays `KvError`, `KitchenErrors` becomes `KitchenError`, `Failure` becomes
  `FailureError`). It conforms to `Error`, `LocalizedError`, `Hashable`, and `Sendable`.
- **Each code** is a case. If the library sends no message, the case holds the code's
  documented one.
- **A code added later**, after the bindings were generated, arrives as
  `.unknown(code:message:)`, never as a crash. So a `switch` over a domain needs that case
  or a `default`.

What a failed call throws follows its `throws`:

- `throws: KvError`: that enum, for the domain's codes.
- `throws: any`: the *runtime error*, `{Module}RuntimeError`
  (`KvstoreRuntimeError`), with the producer's `message` and an `errorCode` of
  `-1`, which is `KvstoreRuntimeError.untypedCode`.
- A runtime failure of a throwing call: the runtime error, with code `-2` for a
  producer panic, `-3` for a marshalling failure, or `-4` for a callback
  implementation that failed. A Rust producer reports a failed callback as `-1` or
  one of its own codes instead.

For example, `Store.import_lines` is declared `throws: any`:

```swift
do {
    _ = try store.importLines(text: "c=3\nbroken")
} catch let error as KvstoreRuntimeError {
    print(error.errorCode, error.message)  // -1 line 2: expected key=value
}
```

Swift has no unchecked errors, so a function that doesn't declare `throws`
follows the [trap policy](/guides/errors-and-memory/#the-trap-policy):
it stops the process with `fatalError` when the library reports a failure,
naming the function, the code, and the message:

```text
Kvstore.count() failed with code -2: producer panicked: <the panic message>
```

## Async and cancellation

An async function becomes an `async` function, which resumes when the library
completes the call, from any thread. It's marked `throws` when the IDL function
declares errors or is cancellable.

Cancelling the calling task cancels a cancellable function's native call. If the call
had already finished, cancelling has no effect. Otherwise, the call throws
`CancellationError`, even when the task was cancelled before the call started:

```swift
let task = Task { try await store.compact(pauseMs: 60_000) }
task.cancel()
do {
    _ = try await task.value
} catch is CancellationError {
    // The native call was cancelled.
}
```

Cancelling a task that awaits any other function has no effect on the call: the
`await` lasts until the native call finishes, and returns its result.

The library itself can drop a call, for example because its async runtime shut
down. A function marked `throws` then throws `CancellationError`. Any other
function can't report it, so the process stops.

A cancellable function that declares no errors, such as `compact`, throws only
`CancellationError`. Any other failure stops the process, as it does for every
function that declares no errors, so a `catch` around the call doesn't see it.

Under the hood, the wrapper creates a native cancel token, passes it to the
native call, and cancels it from the `onCancel` handler of
`withTaskCancellationHandler`. A checked continuation resumes the task from the
completion.

## Callback interfaces

A callback interface becomes a class-bound protocol. A requirement is
`throws` when the IDL method declares errors (`throws: Domain` or
`throws: any`), and plain otherwise:

```swift
public protocol Loader: AnyObject, Sendable {
    /// The loader's name, recorded in a loaded entry's metadata under
    /// `source`.
    ///
    /// - Throws: Any error, which fails the library's call with the error's
    ///   description.
    func name() throws -> String

    /// A store that may already hold `key`, consulted first, if any.
    ///
    /// - Throws: Any error, which fails the library's call with the error's
    ///   description.
    func fallback(key: String) throws -> Store?

    /// The value for `key`. Fail with `keyNotFound` naming
    /// `key` when there's none.
    ///
    /// - Throws: ``KvError`` to fail the library's call with that error and
    ///   its fields; any other error fails it with the error's description.
    func load(key: String) throws -> Data
}
```

Implement it with a class and pass an instance where the API expects one. An
optional parameter (`loader: (any Loader)?`) takes `nil` for none. The library
may call it from any thread, which is why the protocol requires `Sendable`; a
class guarding its own state can declare `@unchecked Sendable`.

```swift
final class FileLoader: Loader, @unchecked Sendable {
    func name() throws -> String { "files" }

    func fallback(key: String) throws -> Store? { nil }

    func load(key: String) throws -> Data {
        guard let data = FileManager.default.contents(atPath: "/data/\(key)") else {
            throw KvError.keyNotFound(message: "no file for \(key)", key: key)
        }
        return data
    }
}

let entry = try store.getOrLoad(key: "settings", loader: FileLoader())
```

- **Arguments.** Strings, bytes, typed arrays, and buffered values arrive as
  copies, and an optional scalar as `T?`. An object argument is a new wrapper
  that owns its own reference, so the implementation may keep it.
- **Returns.** A method may return any type but an iterator or a callback interface. An
  object you return passes on a new reference, so your wrapper keeps its own.
- **Errors.** Nothing unwinds through C. A requirement declared `throws: KvError` may
  throw that enum, and the library receives its code, message, and fields; a Rust producer
  then renders the message from the fields. Any other error, from any throwing
  requirement, reaches the library as an untyped failure (`-1`) with the error's
  `errorDescription` (or its `String(describing:)`).
- **Throwing `.unknown`** sends its own code, which the producer treats as any other
  failure. Don't give it code 0, which reports a success ([issue
  155](https://github.com/weavefoundry/weaveffi/issues/155)).

Your implementation stays alive until the library releases it, which can happen on
another thread. A library that later appends a method still accepts your implementation,
and the library's calls to that method fail with `-4`.

## Iterators

An `iter<T>` return is a `NativeSequence<T>`, a lazy, single-pass `Sequence`.
Each `next()` pulls exactly one element from the library. The native iterator
is released as soon as the stream ends, or from `deinit` when iteration stops
early.

`next()` can't throw, so when a throwing function reports an error mid-stream,
iteration ends and the sequence's `error` property holds the error. `collect()`
pulls the remaining elements into an array and throws the error instead:

```swift
for key in try store.keys(prefix: "user.") { print(key) }

let expirations: [Int64?] = try store.expirations().collect()
```

## Packaging

`weaveffi package` fuses the static libraries of every Apple platform built
(macOS, iOS, and the iOS simulator) into `C{Module}.xcframework.zip` and writes
its SHA-256 checksum. It also writes the package `swift/{Module}/`, whose
manifest declares `C{Module}` as `.binaryTarget(url:checksum:)` at
`xcframework_url`. Upload the archive there and publish the package; macOS
and iOS apps then link with no flags. This step needs macOS with Xcode.
See [Packaging](/guides/packaging/#swift-and-the-xcframework).

## Known limitations

- Calls made while the library doesn't match (whether or not `check()` ran),
  malformed value buffers, and failures of non-throwing calls stop the
  process instead of throwing.
- If the API has callback interfaces, don't compile the sources in the Swift 6 language
  mode, for example by raising the manifest's `swift-tools-version` to 6.0 or later. The
  process would crash when the library calls a callback ([issue
  132](https://github.com/weavefoundry/weaveffi/issues/132)). The manifest stays at
  5.9 for Xcode 15 users, so SwiftPM uses the Swift 5 mode even under a Swift 6
  toolchain.
- The runtime declares the public types `{Module}Library`, `{Module}RuntimeError`, and
  `NativeSequence`; an IDL type with one of those names doesn't compile. A type named like
  a standard type that the generated code uses (such as `Error`, `Data`, `String`,
  `Array`, `Dictionary`, `Optional`, `Bool`, `Int`, `Double`, `Hashable`, `Sendable`, or
  `Sequence`) doesn't compile either ([issue
  69](https://github.com/weavefoundry/weaveffi/issues/69)).
- Qualifying a free function with the module name (`Kvstore.openStore`) doesn't
  work if a type in scope has the module's name.
