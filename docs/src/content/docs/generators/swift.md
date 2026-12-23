---
title: "Swift"
description: "Use the SwiftPM package WeaveFFI generates: linking, load-time checks, type mapping, ARC-managed objects, errors, async, callbacks, and XCFrameworks."
---

The Swift target emits a standalone SwiftPM package that wraps the [C
ABI](/reference/abi/) (revision 6) in idiomatic Swift. Records and rich enums
become `Hashable` structs and enums, interfaces ARC-managed `final class`
wrappers, error domains `Error` enums, and callback interfaces class-bound
protocols. Async functions are `async` with task cancellation, and `iter<T>`
returns are lazy `Sequence`s.

Swift is a [Tier 1](/stability/#target-tiers) target: it tracks every
ABI revision as it lands and runs the full conformance suite in CI.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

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

The package builds as is with SwiftPM 5.9 or later, in the Swift 5 language
mode. The sources also compile without warnings in the Swift 6 language mode,
with complete concurrency checking. Depend on the package by path or from a
repository, and tell the linker where `libkvstore` lives:

```swift
dependencies: [.package(path: "bindings/swift")],
targets: [
    .executableTarget(name: "App", dependencies: [.product(name: "Kvstore", package: "swift")]),
]
```

```bash
swift build -Xlinker -L/path/to/lib
```

SwiftPM identifies a path dependency by its directory's name, which is why the
example says `package: "swift"`. Two generated packages in one app need
different names, so copy or link each `swift/` directory under a name of its
own, such as `kvstore-swift`, and use that name for `path:` and `package:`.

The program links the library when it's built, and the platform's dynamic
loader finds it when the program starts (through its install name, an rpath,
`DYLD_LIBRARY_PATH`, or `LD_LIBRARY_PATH`). The `{P}_LIBRARY` variable that
other targets honor doesn't apply.

When a `CKvstore.xcframework` sits next to `Package.swift`, the manifest uses
it as a binary target instead of the system library, so apps link without
flags.

## Load-time checks

Before the first call, the bindings check that the library implements C ABI
revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration they were generated with is unchanged: its contract function must
return the hash the bindings embed. The check runs once per process. The
wrapper holds one row per function, interface, interface member, record, enum,
callback interface, callback method, error domain, and error code:

```swift
func wvCheckContracts() -> KvstoreLibrary.LoadError? {
    wvCheckContract([
        (kvstore_contract_7b4181d5fd2958e8, 0x8d469dd20baca093, "Store.open"),
        // ...one row per declaration
    ])
}
```

The contract functions are linked like every other symbol, so a library that
lacks a declaration fails to link. Declarations the library has and the
bindings don't are fine, so a library that adds functions, error codes, or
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

Any other call into a library that doesn't match stops the process with the
same message, whether or not `check()` ran, since a stale binding would
otherwise corrupt memory. `KvstoreLibrary.abiVersion` is the revision the
bindings need.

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

A string, `Data`, or typed-array argument lends its own storage for the call,
with no copy. A returned run (`WvRun` in the generated code) is copied once, or
decoded in place, and then released with `{p}_run_free`. Strings cross as their
UTF-8 bytes with a length, so interior NULs survive. Floats round-trip bit for
bit, including NaN and `-0.0`.

A `usize` or `isize` in a Rust producer is a `UInt64` or `Int64`, and a `char`
or a custom type arrives as its IDL type, usually `String`.

```swift
public func get(key: String) throws -> Entry {
    var err = WvError()
    let rv: WvRun = wvWithUTF8(key) { key_run in
        kvstore_Store_get(self.ptr, key_run, &err)
    }
    try wvCheck(&err, KvError.self)
    return wvTakeBuffer(rv, as: Entry.self)
}
```

Every type that crosses inside a value buffer conforms to the internal
`WvCodable` protocol: the primitives in the runtime, `Optional`, `Array`, and
`Dictionary` generically, and each record, enum, and interface where it's
declared:

```swift
extension Entry: WvCodable {
    static func wvRead(_ r: inout WvReader) -> Entry {
        Entry(key: r.read(), value: r.read(), kind: r.read(), version: r.read(), expiresAt: r.read(), tags: r.read(), metadata: r.read())
    }

    func wvWrite(_ w: inout WvWriter) {
        w.write(self.key)
        w.write(self.value)
        // ...
    }
}
```

## Objects and lifetime

```swift
do {
    let store = try Store.open(path: "/tmp/data")
    let entry = try store.put(
        key: "greeting", value: Data("hi".utf8), kind: .volatile, ttlSeconds: nil)
    print(entry.version)  // 1
}  // the last reference is gone, so `deinit` releases the store
```

An interface becomes a `final class` holding one strong reference. `deinit`
releases it, a constructor named `new` becomes `init`, and other constructors
and statics become `static func`s:

```swift
public final class Gadget: WvObject, Hashable, @unchecked Sendable {
    let ptr: OpaquePointer

    init(ptr: OpaquePointer) {
        self.ptr = ptr
    }

    deinit {
        kitchen_sink_Gadget_destroy(ptr)
    }

    func clonePtr() -> OpaquePointer {
        wvNonNull(kitchen_sink_Gadget_clone(ptr))
    }

    /// Whether two wrappers hold the same native object.
    public static func == (lhs: Gadget, rhs: Gadget) -> Bool {
        lhs.ptr == rhs.ptr
    }

    public func hash(into hasher: inout Hasher) {
        hasher.combine(ptr)
    }

    /// Create a gadget with the given id
    public init(id: Int64) {
        wvLoad()
        var err = WvError()
        let rv = kitchen_sink_Gadget_new(id, &err)
        wvTrap(&err)
        self.ptr = wvNonNull(rv)
    }

    /// Render the gadget as a human-readable string
    public func describe() -> String {
        var err = WvError()
        let rv = kitchen_sink_Gadget_describe(self.ptr, &err)
        wvTrap(&err)
        return wvTakeString(rv)
    }
}
```

There's no `close()`: release happens when the last Swift reference goes away.
Swift keeps every argument and the receiver alive for the whole call, so a
wrapper can't be freed mid-call.

Writing an object into a value buffer, or returning it from a callback method,
clones its reference, and reading one adopts the reference into a new wrapper.
Two wrappers can therefore share one native object. They're `==` exactly when
they do, so `store.share() == store`, and a record or enum carrying objects is
`Hashable` too.

## Errors

Each error domain becomes an `enum` conforming to `Error`, `LocalizedError`,
`Hashable`, and `Sendable`, named by the [shared
rule](/reference/naming/#errors) (`KvError` stays `KvError`, `KitchenErrors`
becomes `KitchenError`, `Failure` becomes `FailureError`). Each code is a case
carrying the message (the code's documented message when the library sends
none) and the code's fields; `errorCode` and `message` read them back:

```swift
public enum KvError: Error, LocalizedError, Hashable, Sendable {
    /// key not found
    case keyNotFound(message: String, key: String)
    /// entry expired
    case expired(message: String, key: String, expiredAt: Int64)
    // ...
    /// A code these bindings don't declare, from a newer library.
    case unknown(code: Int32, message: String)
}
```

Domains are open: a code the producer added after the bindings were generated
arrives as `.unknown` with its code and message, never as a crash, so a
`switch` over a domain needs that case or a `default`.

What a failed call throws follows its `throws`:

- `throws: KvError`: that enum, for the domain's codes.
- `throws: any`: the *runtime error*, `{Module}RuntimeError`
  (`KvstoreRuntimeError`), with the producer's `message` and an `errorCode` of
  `-1`, which is `KvstoreRuntimeError.untypedCode`.
- A runtime failure of a throwing call: the runtime error, with code `-2` for a
  producer panic, `-3` for a marshalling failure, or `-4` for a callback
  implementation that failed (which a Rust producer reports as `-1` or one of
  its own codes).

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
Kvstore.count() failed with code -2: <the producer's panic message>
```

## Async and cancellation

An async function becomes an `async` function, which resumes when the library
completes the call, from any thread. It's marked `throws` only when the IDL
function declares errors or is cancellable; otherwise a failure follows the
trap policy (`versionOf(key:) async -> UInt32?`).

Cancelling the calling task cancels a cancellable function's native call. The
call then throws `CancellationError`, even when the task was cancelled before
the call started:

```swift
let task = Task { try await store.compact(pauseMs: 60_000) }
task.cancel()
do {
    _ = try await task.value
} catch is CancellationError {
    // The native call was cancelled.
}
```

Under the hood, the wrapper creates a native cancel token, passes it to the
native call, and cancels it from `withTaskCancellationHandler`:

```swift
public func doCancellable(input: String) async throws -> String {
    wvLoad()
    let token = WvCancelToken()
    return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<String, Error>) in
            let context = Unmanaged.passRetained(WvContinuation(continuation)).toOpaque()
            wvWithUTF8(input) { input_run in
                kitchen_sink_do_cancellable(input_run, token.raw, { context, err, result in
                    let cont = Unmanaged<WvContinuation<String, Error>>.fromOpaque(context!).takeRetainedValue().value
                    if let err = err {
                        cont.resume(throwing: wvTakeCancellation(err))
                        return
                    }
                    cont.resume(returning: wvTakeString(result))
                }, context)
            }
        }
    } onCancel: {
        token.cancel()
    }
}
```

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
- **Returns.** A method may return any type but an iterator or a callback
  interface. A number, `Bool`, or C-style enum crosses by value, and an
  optional one as its `{p}_opt_{prim}` struct. An object (`Store` or `Store?`)
  crosses as a fresh reference the library adopts. A string, `Data`, typed
  array, or buffered value is copied into a run allocated with `{p}_alloc`,
  which the library adopts.
- **Errors.** Nothing unwinds through C. A requirement declared
  `throws: KvError` may throw that enum, and the library receives its code,
  message, and fields; a Rust producer then renders the message from the
  fields. A thrown `.unknown` sends its own code, which the producer treats as
  any other failure. Any other error, from any throwing requirement, reaches
  the library as an untyped failure (`-1`) with the error's `errorDescription`
  (or its `String(describing:)`).

Under the hood, the argument crosses as the `{p}_{Cb}` struct: a context that
retains the implementation until the library calls the vtable's `free`
(possibly on another thread), and a pointer to the protocol's one vtable, the
table of functions the library calls. A library that later appends a method
still accepts your implementation, and calling the method it lacks fails with
`-4`. Each entry is a `@convention(c)` trampoline:

```swift
enum WvLoaderVtable {
    static let shared = WvVtable(kvstore_Loader_vtable(
        size: UInt32(MemoryLayout<kvstore_Loader_vtable>.size),
        flags: 0,
        free: { ctx in wvRelease(ctx, as: (any Loader).self) },
        // ...
        load: { ctx, a0, outErr in
            wvInvoke(ctx, outErr, as: (any Loader).self, throwing: KvError.self, fallback: WvRun()) { wvImpl in
                try wvHandOverBytes(wvImpl.load(key: wvBorrowString(a0)))
            }
        }
    ))
}
```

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
`xcframework_url`. Upload the archive there and publish the package; apps on
any Apple platform then link with no flags. This step needs macOS with Xcode.
See [Packaging](/guides/packaging/#swift-and-the-xcframework).

## Known limitations

- The library is linked at build time, so `{P}_LIBRARY` isn't honored and
  library paths come from the linker and loader. A library the dynamic loader
  can't find, or one that lacks a declaration, stops the process before `main`
  runs, so `check()` can't report it.
- Calls made while the library doesn't match (whether or not `check()` ran),
  malformed value buffers, and failures of non-throwing calls stop the
  process instead of throwing.
- The runtime declares the public types `{Module}Library`,
  `{Module}RuntimeError`, and `NativeSequence`; an IDL type with one of those
  names doesn't compile. Neither does one named like a standard type the
  generated code uses: `Error`, `Data`, `String`, `Optional`, `Hashable`,
  `Sequence`, or `OpaquePointer` ([issue 69](https://github.com/weavefoundry/weaveffi/issues/69)).
- Qualifying a free function with the module name (`Kvstore.openStore`) works
  only while no type in scope shares the module's name.
- The manifest stays at `swift-tools-version:5.9` for Xcode 15 users, so
  SwiftPM compiles the package in the Swift 5 language mode even under a
  Swift 6 toolchain.
