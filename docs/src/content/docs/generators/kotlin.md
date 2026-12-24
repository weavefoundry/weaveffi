---
title: "Kotlin"
description: "Use the Kotlin bindings WeaveFFI generates on Android and the JVM: Gradle setup, loading, type mapping, AutoCloseable objects, exceptions, and coroutines."
---

The Kotlin target emits a Gradle library module: Kotlin sources that call the
library's [C ABI](/reference/abi/) (revision 6) directly through
[JNA](https://github.com/java-native-access/jna). There's no generated C, no
JNI shim, and no CMake build; the only native code you ship is the library
itself. The default flavor is an Android library. The `jvm` flavor is a plain
Kotlin/JVM library for desktop and server JVMs.

Records become data classes, interfaces become `AutoCloseable` wrappers, async
functions become `suspend` functions, and callback interfaces become Kotlin
`interface`s. The free functions are members of one `object` named after the library.
They're `@JvmStatic`, so Java calls most of them as static methods (see [Known
limitations](#known-limitations) for the exceptions).

Kotlin is a [Tier 1](/stability/#target-tiers) target: it tracks every
ABI revision as it lands and runs the full conformance suite in CI, on a desktop
JVM.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```kotlin
import calculator.CalcException
import calculator.Calculator

fun main() {
    println(Calculator.add(2, 3))
    println(Calculator.greet("Kotlin"))
    try {
        Calculator.divide(1, 0)
    } catch (e: CalcException.DivisionByZero) {
        println("(${e.code}) ${e.message}")
    }
}
```

## What gets generated

For the `kvstore` sample (package name, C prefix, and library `kvstore`):

```text
kotlin/
├── settings.gradle.kts  # repositories and the root project name
├── build.gradle.kts     # Android library (or Kotlin/JVM), JNA, maven-publish
├── consumer-rules.pro   # R8 keep rules (Android flavor only)
└── src/main/kotlin/kvstore/
    ├── Kvstore.kt       # every public declaration and the Kvstore object
    ├── CLibrary.kt      # internal: the JNA binding, contract rows, vtables
    ├── Runtime.kt       # exceptions, NativeSequence, NativeLibrary, lifetime
    ├── Abi.kt           # internal: the C structs JNA maps and the runtime surface
    ├── Buffers.kt       # value-buffer reader and writer (when the API needs them)
    ├── Codecs.kt        # one codec per composite type (when the API has any)
    └── Async.kt         # coroutine bridge (when the API has async)
```

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.kotlin]` key | Default | Meaning |
|---|---|---|
| `name` | the C prefix | Kotlin package, such as `com.example.kvstore`; also the Gradle group |
| `flavor` | `"android"` | `"android"` or `"jvm"` |
| `min_sdk` | `21` | The Android flavor's `minSdk` |
| `compile_sdk` | `35` | The Android flavor's `compileSdk` |

**For Android, set `min_sdk = 24`.** The default is too low: JNA 5.18.1 uses Java methods
that Android added in API level 24, so on Android 5 and 6 the app crashes at nearly any
call ([issue 179](https://github.com/weavefoundry/weaveffi/issues/179)).

The Gradle root project and the artifact ID take the package name.

## Install and load

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

The tree builds with Gradle as is (it has no Gradle wrapper), and
`gradle publishToMavenLocal` publishes the module. The build uses:

- JDK 17 or 21;
- Kotlin 2.0.21;
- for the Android flavor, the Android Gradle plugin 8.7.3, compiling to Java 8 bytecode.
  It needs Gradle 8.9 through 9.5 ([issue
  180](https://github.com/weavefoundry/weaveffi/issues/180));
- JNA 5.18.1 (`net.java.dev.jna:jna`), as an `@aar` on Android, which carries
  JNA's own native library for every ABI;
- `kotlinx-coroutines-core` 1.9.0, only when the API has async functions.

Put the native library where the flavor looks for it:

- **Android.** For each ABI, add `src/main/jniLibs/<abi>/libkvstore.so`, and
  the AAR packages it. `weaveffi package` fills in `arm64-v8a` and `x86_64`
  only (see [Platforms](/guides/packaging/#platforms)).
- **JVM.** Put the library for each desktop platform under
  `src/main/resources/<os>-<arch>/`, the classpath prefix JNA looks in
  (`darwin-aarch64`, `darwin-x86-64`, `linux-x86-64`, `linux-aarch64`,
  `win32-x86-64`), or anywhere on the system's library search path or JNA's
  `jna.library.path`.

On first use, the bindings load the library with JNA's `Native.load`: from the
full path in `{P}_LIBRARY` (`KVSTORE_LIBRARY`) when it's set, or else from
wherever JNA finds `kvstore`.

## Load-time checks

As soon as the library loads, the bindings check that it implements C ABI
revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration they were generated with is unchanged: its contract function must
exist and return the hash the bindings embed. If a check fails, loading fails
with an `UnsatisfiedLinkError` that names the problem:

```text
`Store.put` is missing from the kvstore library (/path/to/libkvstore.dylib)
`Store.put` changed since these bindings were generated (/path/to/libkvstore.dylib)
/path/to/libkvstore.dylib implements C ABI revision 5, but these bindings need revision 6
/path/to/other.dylib isn't a kvstore library: it doesn't export kvstore_abi_version
```

If the library can't be found or opened at all, the message starts with `can't
load the kvstore library`.

A library with extra declarations passes the check, so a library that adds functions,
error codes, or callback methods keeps working with older bindings.

A failed load is catchable. `NativeLibrary.load()` loads and checks the library
eagerly, and throws the same `UnsatisfiedLinkError` on every call, so an app
can probe for the library at startup and fall back gracefully:

```kotlin
try {
    NativeLibrary.load()
} catch (e: UnsatisfiedLinkError) {
    // The library is missing, or it doesn't match these bindings.
}
```

Without that call, the first use of the bindings throws the same
`UnsatisfiedLinkError`; every later use throws `NoClassDefFoundError`. Both
are `LinkageError`s, so `catch (e: LinkageError)` covers either.

## Naming

A library is one namespace, and so is its Kotlin package. Types live at its top
level, beside the object that holds the free functions. The object takes the
library's package name in PascalCase (`kitchen_sink` is `KitchenSink`). Two
rules keep the generated names valid:

- A user type named like a Kotlin keyword, a type Kotlin or Java imports by
  default (`Unit`, `String`, `UInt`, `Result`, ...), a JNA type the
  generated sources import (`Pointer`, `Structure`, `Callback`, ...), or a
  runtime declaration (`FfiException`, `NativeSequence`, `Run`, ...) gains
  a trailing underscore: `Unit` becomes `Unit_`.
- The object, when its name equals a type's or a generated file's
  (`Runtime`, `Abi`, `Buffers`, `Codecs`, `Async`, `CLibrary`), gains a
  `Library` suffix: a `store` library with a `Store` interface puts its
  functions on `StoreLibrary`.

Functions, methods, parameters, and fields are lowerCamelCase (`expires_at` is
`expiresAt`). These also gain a trailing underscore ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- a Kotlin keyword (`class_`);
- a method named like a member every wrapper already declares or inherits
  (`close`, `handle`, `toString`, `wait`, ...);
- an error payload field named like a property every exception has (`message`,
  `code`, `cause`, ...), such as `CallbackFailed.message_`.

Backticked identifiers in IDL docs and deprecation messages are rewritten to
these spellings (`` `new_op` `` becomes `` `newOp` ``).

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | Kotlin type | Crosses JNA as |
|---|---|---|
| `i8`, `i16`, `i32`, `i64` | `Byte`, `Short`, `Int`, `Long` | the same |
| `u8`, `u16`, `u32`, `u64` | `UByte`, `UShort`, `UInt`, `ULong` | the signed type of the same width |
| `f32`, `f64` | `Float`, `Double` | the same |
| `bool` | `Boolean` | `Byte` (a C `bool` is one byte; JNA's `boolean` is four) |
| `string` | `String` | `Run.ByValue` of UTF-8 |
| `bytes` | `ByteArray` | `Run.ByValue` |
| C-style enum | `enum class` with `value` | `Int` |
| record | `data class` | `Run.ByValue` holding a value buffer |
| rich enum | `sealed class` | `Run.ByValue` holding a value buffer |
| `T?` of a scalar or C-style enum | `Int?`, `Priority?`, ... | `OptI32.ByValue` and the like, `{has, value}` |
| `[T]` of `i8`...`f64` (not `bool`, `u8`) | `List<Int>`, `List<ULong>`, ... | `Run.ByValue` of the packed elements |
| other `T?`, `[T]`, `{K:V}` | `T?`, `List<T>`, `Map<K, V>` | `Run.ByValue` holding a value buffer |
| interface, `Iface?` | wrapper class, nullable wrapper | `Pointer?` (`null` is none) |
| callback interface, `Cb?` | Kotlin `interface`, nullable | `CallbackArg` by value (a null vtable is none) |
| `iter<T>` | `NativeSequence<T>` | `Pointer?` |

`Run`, `NativeError`, `CallbackArg`, and the eleven `Opt*` classes are JNA
`Structure`s whose `ByValue` forms cross by value, as the header's structs do.
An argument is copied into JNA `Memory` that the call borrows. A run the
library returns is copied out and released with `{p}_run_free`. Strings cross
as UTF-8 with an explicit length, so interior NULs and supplementary characters
round-trip exactly. An unpaired surrogate becomes `?`.

Unsigned integers are Kotlin's unsigned types everywhere, including fields and
collection elements. Each crosses in the signed type of the same width,
converted bit for bit (`toUInt()`, `toInt()`), so `u64` max is
`ULong.MAX_VALUE`.

An optional scalar or C-style enum (`i64?`, `Priority?`) and a list of fixed-width numbers
(`[f64]`, `[u64]`) never go through a value buffer at a call boundary. Inside a record or
a collection, they're part of its value buffer.

Value buffers are encoded and decoded by generated functions: one `pack_` and
`unpack_` pair per record and rich enum, next to its declaration, and one per
distinct composite type in `Codecs.kt`, named after the type's shape
(`pack_list_Entry`, `unpack_map_string_Store`).

Records compare by content, even with bytes in them. Because a `ByteArray`'s
own `equals` is identity, a `data class` with a `ByteArray` field (or one
inside a list, map, or optional) overrides `equals`, `hashCode`, and `toString`
to use the array's content. Object fields are an exception: they compare by
wrapper, so two records that hold the same `Store` through different wrappers
aren't equal. In a record that also has bytes, `NaN` and `0.0` are another (see
[Known limitations](#known-limitations)).

## Objects and lifetime

```kotlin
Store.open("/tmp/data").use { store ->
    store.put("greeting", "hi".toByteArray(), EntryKind.Volatile, null)
    println(store.get("greeting").version)  // 1
}
```

A constructor named `new` is called like a Kotlin constructor, `Store()`. (Java
calls `Store.invoke()`.) Other constructors and statics are functions on the
companion object: `Store.open(path)`, `Store.defaultCapacity()`.

A wrapper owns one strong reference to its object, which `close()` (or `use { }`)
releases. Closing twice is safe, and using a closed wrapper throws
`IllegalStateException`. A wrapper you never close is released by a daemon thread after
it's garbage collected. But if the object keeps one of your callbacks, and that callback
refers to the wrapper, neither is released automatically. Close the wrapper yourself.

Every call borrows the receiver and every object argument for its whole
duration, so the object is never freed while native code uses it: a `close()` during
a call takes effect when the call returns.

Objects inside records and collections cross as new strong references: the
encoder clones each one (and releases that argument's clones again if encoding fails),
and the decoder adopts each one into a new wrapper.

## Errors

Every declared error is an `FfiException` with a `code` and the producer's
message. Each error domain becomes a subclass named by the [shared
rule](/reference/naming/#errors) (`KvError` becomes `KvException`,
`KitchenErrors` becomes `KitchenException`), with one nested class per code
whose payload fields are properties:

```kotlin
try {
    store.get("missing")
} catch (e: KvException.KeyNotFound) {
    println("${e.code} ${e.key}: ${e.message}")  // 1001 missing: key not found: missing
} catch (e: KvException) {
    // Any other KvError code, including ones these bindings don't know.
}
```

What a failed call throws follows its `throws`:

- `throws: KvError`: that domain's exceptions. Domains are open: a code the
  bindings don't declare (one a newer library added) raises a plain
  `KvException` with that `code` and the library's message. Codes are unique
  only within a domain, so each call uses only its own domain's codes.
- `throws: any`: the root `FfiException`, with code `-1` and the producer's
  message.
- A runtime failure of a throwing call: the root `FfiException` with a negative `code`,
  `-2` for a producer panic, `-3` for a marshalling failure, or `-4` for a callback
  implementation that failed. A Rust producer reports a failed callback as `-1` or one of
  its own codes instead.

A callable that isn't `throws` can't report an error, so any failure is a bug, in the
library or in an argument that the library rejected. The binding raises the unchecked
`NativeBugException` (an `IllegalStateException`) instead, following the [trap
policy](/guides/errors-and-memory/#the-trap-policy). Its `code` and message name the
runtime code and the producer's message, as in
`native call failed with code -2: producer panicked: {the panic message}`.

A malformed value buffer or an undeclared enum value read from the producer
raises `NativeBugException` with code `-3` as well.

Every throwing function carries `@Throws` for its exception class, so Java
callers can catch it as the checked exception it is. An exception you construct
yourself takes its message from the IDL by default, but placeholders in it
(`{key}`) aren't filled in; only the producer does that ([issue
77](https://github.com/weavefoundry/weaveffi/issues/77)).

## Async and cancellation

Async functions are `suspend` functions. A cancellable one creates a native cancel token
for the call, and cancelling the awaiting coroutine (directly, by its scope, or through
`withTimeout`) cancels the token, so the producer drops the pending work. To use
`launch` or `withTimeout`, your app needs its own dependency on `kotlinx-coroutines-core`:

```kotlin
try {
    withTimeout(500) { store.compact(60_000u) }
} catch (e: TimeoutCancellationException) {
    // The native call was cancelled.
}
```

The coroutine resumes with `CancellationException` when it's cancelled or when
the producer completes the call with code `-5`. Completions arrive on producer
threads, which JNA attaches to the JVM for the call. The token is destroyed
once the call completes.

If the function isn't cancellable, cancelling the coroutine ends only the wait.
The coroutine resumes at once. The native call runs to completion in the
background, and its result is dropped.

## Callback interfaces

A callback interface is a plain Kotlin `interface`, or a `fun interface` when
it has one method, so a lambda implements it. An optional callback parameter
(`Cb?`) takes `null` for none. The library may call methods from any thread, so
an implementation must be thread-safe, and must switch to the main thread before
it touches a UI.

```kotlin
interface Policy {
    /**
     * Admit an entry about to be stored, returning it as it should be
     * stored. ...
     *
     * Throw a [KvException] to report a typed error to the library; anything else
     * thrown reaches it as an untyped failure with its message.
     */
    @Throws(KvException::class)
    fun admit(entry: Entry): Entry
    ...
}

fun interface Scorer {
    @Throws(Exception::class)
    fun scores(sizes: List<ULong>): List<Double>
}

val ranked = store.rank { sizes -> sizes.map { it.toDouble() } }
```

- **Arguments.** Strings, bytes, typed arrays, and value buffers are decoded
  before the method runs. An object argument is a new wrapper that owns its own
  reference; close it, or let the garbage collector release it.
- **Returns.** A method may return any type but an iterator or a callback interface. A
  scalar or enum is returned by value, and an optional one as its `Opt*` struct. An object
  is returned as a new strong reference (the wrapper keeps its own, but don't close it in
  the method, or the return fails). A string, bytes, value buffer, or typed array is
  copied into a run allocated with `{p}_alloc`, which the producer adopts.
- **Errors.** Nothing a method throws unwinds through native frames. A method
  declared `throws: KvError` may throw that domain's exceptions
  (`KvException.Rejected`, say), which reach the producer with their code and
  payload fields, so a producer that propagates one hands the original caller
  the same typed error (with the message the producer renders from the fields).
  Anything else it throws, and anything a `throws: any` method throws, reaches
  the producer as code `-1` with the exception's message. A method that
  declares no errors reports any failure as code `-4`.

Under the hood, each callback interface has one static vtable, the table of JNA
callbacks the library calls. Passing an implementation registers it under a
context pointer until the library calls the vtable's `free`, so it stays
reachable exactly as long as the library holds it.

## Iterators

An `iter<T>` return is a `NativeSequence<T>`, a `Sequence` that's also
`AutoCloseable`, so `toList()`, `for`, and the rest of the sequence operations
work on it:

```kotlin
for (key in store.keys("user.")) {
    println(key)
}

store.keys("user.").use { keys -> println(keys.first()) }  // stops early
```

It can be iterated once (a second time throws `IllegalStateException`), and each
`hasNext()` pulls at most one element. If the library fails partway through,
`hasNext()` throws the error. The native iterator is released when the sequence
is exhausted, on `close()`, or after garbage collection. A closed sequence
yields nothing more, without an error. A `NativeSequence` isn't thread-safe:
iterate it from one thread at a time.

## Packaging

`weaveffi package` writes the Gradle project, plus a README, to `kotlin/{name}/` (the
library's package name, not the Kotlin package), with the Android libraries under
`src/main/jniLibs/` and the desktop ones under `src/main/resources/`. Building the AAR or
JAR then needs only Gradle (`gradle assembleRelease` or `gradle jar`). The AAR includes
the R8 (ProGuard) rules it needs, so the app doesn't have to add any. See
[Packaging](/guides/packaging/).

## Known limitations

- Java can't call everything. Kotlin mangles the name of any function that takes
  or returns an unsigned integer (`count` compiles to `count-s-VKNKU`), and of
  the getter of an unsigned field. It also hides the constructor of a record that has an
  unsigned field. `suspend` functions are awkward from Java too. Wrap any of these in a
  Kotlin function of your own.
- A record with both bytes and a float compares the float with `==`, so `NaN` isn't equal to
  itself, and `0.0` equals `-0.0` although their hash codes differ ([issue
  161](https://github.com/weavefoundry/weaveffi/issues/161)).
- If one argument holds objects and a later argument can't be encoded, as with a closed
  object, the first argument's references leak ([issue
  139](https://github.com/weavefoundry/weaveffi/issues/139)).
- A doc comment that contains `/*`, as in the path `logs/*.txt`, keeps the bindings
  from compiling, because Kotlin's comments nest ([issue
  141](https://github.com/weavefoundry/weaveffi/issues/141)). Reword the comment.
- Gradle builds aren't exercised by the conformance suite, which compiles
  the same sources with `kotlinc` against the JNA jar.
- Every call goes through JNA's reflective dispatch, which costs more per
  call than a hand-written JNI binding. A typed-array argument is copied
  twice (the `List` into a primitive array, then into native memory).
