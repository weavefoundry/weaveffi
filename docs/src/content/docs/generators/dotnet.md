---
title: ".NET"
description: "Use the C# class library WeaveFFI generates for .NET 8 and later: loading, type mapping, disposal, typed exceptions, Tasks, callbacks, and NuGet packages."
---

The .NET target emits a standalone C# class library over the [C
ABI](/reference/abi/) (revision 6). Records become C# records, interfaces
`IDisposable` classes, error domains exception classes, async functions
`Task`s, and `iter<T>` returns `IEnumerable<T>`s.

The bindings are trim- and AOT-friendly. Native calls go through
source-generated
[`[LibraryImport]`](https://learn.microsoft.com/en-us/dotnet/standard/native-interop/pinvoke-source-generation)
declarations that use only blittable types, with runtime marshalling disabled
for the assembly, and callbacks go through `[UnmanagedCallersOnly]` function
pointers. The project targets `net8.0` and builds with any later SDK.

.NET is a [Tier 1](/stability/#target-tiers) target: it tracks every ABI
revision as it lands and runs the full conformance suite in CI.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```csharp
using System;
using Calculator;
using static Calculator.CalculatorLibrary;

Console.WriteLine(Add(2, 3));
Console.WriteLine(Greet(".NET"));

try
{
    Divide(1, 0);
}
catch (CalcException.DivisionByZero e)
{
    Console.Error.WriteLine($"({e.Code}) {e.Message}");
}
```

## What gets generated

For a package named `kvstore`:

```text
dotnet/
├── Kvstore.cs      # generated API: types, wrappers, native imports, contract
├── Runtime.cs      # fixed runtime: exceptions, loader, codec, helpers
├── Kvstore.csproj  # SDK-style project with the NuGet metadata
└── README.md
```

The project generates an XML documentation file, so the IDL's docs show up in
IntelliSense.

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.dotnet]` key | Default | Meaning |
|---|---|---|
| `name` | the package name in PascalCase (`my-kv` becomes `MyKv`) | Namespace, assembly name, and NuGet ID (may be dotted, as in `Acme.Storage`) |

## Install and load

Add the `.nupkg` you were given, which contains the library, from the folder that
holds it (see [Using a Package](/guides/using-a-package/#install-it)):

```bash
dotnet add package Kvstore --source /path/to/folder
```

NuGet caches packages by version, so a package rebuilt with the same version
installs the old copy. Change the version, or first delete the cached one
(`~/.nuget/packages/kvstore/1.0.0`).

Or reference the generated project from yours:

```bash
dotnet add reference bindings/dotnet/Kvstore.csproj
```

A project reference doesn't bring the library with it, so copy the library next
to your app or set `{P}_LIBRARY`. That's also true of the project `weaveffi
package` writes, although it contains the library ([issue
98](https://github.com/weavefoundry/weaveffi/issues/98)).

The bindings load the native library by its base name (`kvstore`), so .NET
probes `libkvstore.dylib`, `libkvstore.so`, or `kvstore.dll` next to the app
and on the platform's library path. Set `{P}_LIBRARY` (`KVSTORE_LIBRARY`) to a
full path to load that file and no other. The loader is a `DllImportResolver`
on the generated assembly.

## Load-time checks

Before the first native call, the bindings check that the library implements C
ABI revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration they were generated with is unchanged. They embed one row per
function, interface, interface member, record, enum, callback interface,
callback method, error domain, and error code. For each row, they look up the
declaration's contract function by name, call it, and compare the hash it
returns with the embedded one:

```csharp
static partial void VerifyContracts(IntPtr library)
{
    VerifyContract(library, new (string, ulong, string)[]
    {
        // method put(string, bytes, EntryKind, i64?) -> Entry throws KvError
        ("kvstore_contract_2bef5883c0f5eed1", 0xe3faf8ccf74791cfUL, "Store.put"),
        // ... one row per declaration
    });
}
```

A library that can't be loaded, or that doesn't match, throws
`NativeLoadException`, a catchable exception whose message names the problem,
such as `Store.put is missing from the library kvstore` or
`Store.put changed since these bindings were generated`. The failure is
remembered: every later call throws the same exception, before any call can
misread memory. It doesn't derive from `NativeException`, so catch it separately.

Declarations the library has and the bindings don't are fine, so a library that
adds functions, error codes, or callback methods keeps working with older
bindings.

To check at startup instead of on the first call, use the library class:

```csharp
try
{
    KvstoreLibrary.Check();
}
catch (NativeLoadException e)
{
    Console.Error.WriteLine($"can't use kvstore: {e.Message}");
}
```

## Naming

A library is one namespace, and so is its C# package. Records, enums,
interfaces, callback interfaces, and exceptions sit directly in the namespace.
The free functions are static methods of the *library class*, which is named
`{Namespace}Library` after the namespace's last segment and also holds
`Check()` and `AbiVersion`:

```csharp
using Kvstore;

using var store = await KvstoreLibrary.OpenStore("/data");
var stats = KvstoreLibrary.Summarize(store, null);
```

`using static Kvstore.KvstoreLibrary;` brings the functions into scope
unqualified.

These names gain a trailing `_` ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- a function spelled like a member the library class already has (`Check`,
  `AbiVersion`, `Equals`, `ReferenceEquals`) or like the class itself;
- an interface member spelled like one the wrapper declares or inherits
  (`Dispose`, `Handle`, `Equals`, `ToString`, ...) or like the interface
  itself, so an IDL method `dispose` is `Dispose_()`;
- a record field spelled like the record itself or like a member every record
  has (`ToString`, `Equals`);
- an error-code field named `message` or `code` (`Message_`, `Code_`), since
  the exception already has that property.

If the API declares a type named like a runtime class (`NativeException`,
`NativeBugException`, `NativeLoadException`), the runtime class takes the
namespace's last segment as a prefix (`KvstoreNativeException`). A type named
like the library class renames that class to `{Namespace}NativeLibrary`.
Backticked identifiers in the IDL's docs (`` `new_op` ``) are rewritten to
their C# spelling (`NewOp`).

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | C# type | Crosses the ABI as |
|---|---|---|
| `i8` ... `u64`, `f32`, `f64` | `sbyte` ... `ulong`, `float`, `double` | by value |
| `bool` | `bool` | one `byte`, `0` or `1` (never the four-byte Win32 `BOOL`) |
| `string` | `string` | an `FfiRun` (`{p}_run`) of UTF-8, encoded into a pooled buffer; interior NULs survive, and an unpaired surrogate becomes U+FFFD |
| `bytes` | `ReadOnlySpan<byte>` as a parameter, `byte[]` otherwise | an `FfiRun`, a parameter pinned in place |
| C-style enum | `enum` with the IDL discriminants | `int32_t` |
| record | positional `sealed record` | an `FfiRun` holding a value buffer |
| rich enum | `abstract record` with one nested `sealed record` per variant | an `FfiRun` holding a value buffer |
| `T?` of a scalar, `bool`, or C-style enum | `T?` (`int?`, `Color?`) | an `FfiOpt*` struct (`{p}_opt_{prim}`): a presence byte and the value |
| other `T?` | `T?` | a value buffer (`Iface?` is a nullable pointer, `Cb?` a null vtable) |
| `[P]` of `i8` ... `u64` (not `u8`), `f32`, `f64` | `ReadOnlySpan<P>` as a parameter, `P[]` otherwise | an `FfiRun` of packed elements, its length in bytes; a parameter is pinned in place, a result is copied once |
| other `[T]` | `IReadOnlyList<T>` | a value buffer |
| `{K: V}` | `IReadOnlyDictionary<K, V>` | a value buffer |
| interface | `sealed class : IDisposable` | object pointer |
| callback interface | `interface I{Name}` | an `FfiCallback` (`{p}_{Cb}`): the `ctx` and a static vtable, by value |
| `iter<T>` | `IEnumerable<T>` | iterator handle |

The runtime declares these structs once, all blittable and passed by value:
`FfiRun` (`byte* Ptr; nuint Len`), one `FfiOpt*` per scalar (`byte Has`, then
the value), and `FfiCallback` (`IntPtr Ctx; IntPtr Vtable`).

A typed-array or bytes parameter is a span, so an array, a slice of one
(`values.AsSpan(1, 3)`), or stack memory passes without a copy. It must be
aligned for its element type (managed arrays always are), or the producer
rejects it as a marshalling failure (-3). Inside a value buffer (a record
field, a list element), a typed array is an ordinary list, such as
`IReadOnlyList<double>`.

Returned strings, bytes, typed arrays, and buffers are copied and released with
`{p}_run_free`. Records and rich enums encode themselves (`WriteTo` and
`ReadFrom`); optionals, lists, and maps go through the runtime's generic codec
(`WriteList`, `ReadMap`, ...), so no code is generated per collection shape.

### Records and rich enums

A record is a positional record, so it has value equality, `with`
expressions, deconstruction, and a `ToString` that lists its fields (bytes and
collections print only their type names):

```csharp
public sealed record Entry(string Key, byte[] Value, EntryKind Kind, uint Version,
    long? ExpiresAt, IReadOnlyList<string> Tags,
    IReadOnlyDictionary<string, string> Metadata)
```

A record with a byte array, list, or map field overrides `Equals` and
`GetHashCode` to compare those fields by content, so two decodes of the same
entry are equal, and `entry with { Tags = new[] { "x" } }` isn't. Any
`IReadOnlyList<T>` or `IReadOnlyDictionary<K, V>` works as a field value (an
array, a `List<T>`, an immutable collection).

A rich enum is a closed hierarchy you can `switch` on:

```csharp
switch (change)
{
    case Change.Put put:
        Console.WriteLine(put.Entry.Key);
        break;
    case Change.Removed { Expired: true } removed:
        Console.WriteLine($"{removed.Key} expired");
        break;
}
```

## Objects and lifetime

```csharp
using (var store = Store.Open("/tmp/data"))
{
    store.Put("greeting", "hi"u8.ToArray(), EntryKind.Volatile, null);
    Console.WriteLine(store.Get("greeting").Version);  // 1
}
```

An interface wrapper holds one strong reference in a nested `SafeHandle`
subclass whose `ReleaseHandle` calls `_destroy`. Every import takes that handle,
not a raw pointer, so the interop stub adds a reference for the duration of the
call: a wrapper that's disposed on another thread or collected mid-call can't
free the object under it.

`Dispose` releases the reference (an in-flight call finishes first); the
`SafeHandle`'s finalizer covers wrappers that are never disposed. But if an
object keeps a callback that holds the object's own wrapper, the two keep each
other alive, so dispose that wrapper yourself. Calling a disposed wrapper, or
passing one as an argument, throws `ObjectDisposedException`.

Returned objects, object fields of decoded records, and objects handed to a
callback each arrive as a new wrapper that owns its reference. Two wrappers are
equal (`Equals`, `GetHashCode`) when they reference the same native object. `==`
isn't overloaded, so it compares the wrappers themselves. Writing an object into
a value buffer clones its reference first, so the producer can keep it.

## Errors

What a failed call throws follows its `throws` clause
([the trap policy](/guides/errors-and-memory/#the-trap-policy)):

- **`throws: SomeDomain`** throws the domain's exception. Each error domain
  becomes a class deriving from `NativeException`, named by the [shared
  rule](/reference/naming/#errors) (`KvError` is `KvException`, `KitchenErrors`
  is `KitchenException`). Each code is a nested sealed class whose fields are
  typed properties. Catch the nested class for one code or the domain class for
  any of them. Domains are open: a positive code the bindings don't know (one
  the library added later) throws the domain class itself, with that `Code` and
  the producer's message. Codes are only unique within a domain, so a call's
  own domain decides the type.
- **`throws: any`** throws `NativeException` itself with `Code` -1
  (`GenericErrorCode`) and the producer's message.
- **A runtime code** of a throwing call (-2 panic, -3 marshalling failure,
  -4 a failed callback) throws `NativeException` with that `Code`; its
  constants name them (`PanicErrorCode`, `MarshalErrorCode`,
  `ForeignErrorCode`). A Rust producer reports a failed callback as -1 or one of
  its own codes instead.
- **A call that can't fail** (no `throws`) failing anyway is a producer
  bug: it throws `NativeBugException`, an `InvalidOperationException` whose
  `Code` is the runtime code and whose message names the code and the
  producer's message.
- **Cancellation** (-5) always throws `OperationCanceledException`.

For the `kvstore` sample's `KvError` domain:

```csharp
public class KvException : NativeException
{
    /// <summary>key not found</summary>
    public sealed class KeyNotFound : KvException
    {
        /// <summary>The domain code, <c>1001</c>.</summary>
        public const int ErrorCode = 1001;

        public string Key { get; }

        public KeyNotFound(string key, string? message = null)
            : base(ErrorCode, message ?? $"key not found: {key}")
        {
            Key = key;
        }
    }

    // ... Expired, StoreFull, InvalidPath, Rejected, CallbackFailed
}
```

```csharp
try
{
    store.Get("nope");
}
catch (KvException.KeyNotFound e)
{
    // 1001 nope: key not found: nope
    Console.WriteLine($"{e.Code} {e.Key}: {e.Message}");
}
```

The message is the producer's, or the IDL default when the producer sends an
empty one. A code class you construct in C# also defaults to the IDL message,
with the code's fields filled in where the message names them
(`key not found: {key}`).

## Async and cancellation

An async function returns `Task` or `Task<T>`, and every one takes an optional
`CancellationToken`. The completion arrives on a producer thread, which decodes
the result, releases everything the call owned, and completes the task.
Continuations run asynchronously, not on the producer's thread.

```csharp
using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(1));
try
{
    uint removed = await store.Compact(60_000, cts.Token);
}
catch (OperationCanceledException)
{
    Console.WriteLine("cancelled");
}
```

- For a `cancellable` function the token cancels the native call through
  the native cancel token; when the producer completes with -5 the task
  becomes canceled, so `await` throws `TaskCanceledException` (an
  `OperationCanceledException`).
- For any other function, cancelling stops waiting: the task becomes
  canceled at once, and the native call, which can't be stopped, finishes
  in the background. Its result is released then (a returned object
  wrapper is disposed right away).
- An already-cancelled token returns a canceled task without launching.

A call that can't start, because an object is disposed or the library won't load,
throws immediately instead of returning a failed task.

## Callback interfaces

A callback interface becomes a C# interface you implement, with the same types
as the rest of the API:

```csharp
public interface IPolicy
{
    /// <exception cref="KvException">Reported to the library with its code and fields.</exception>
    long? TtlFor(string key, long? requested);

    /// <exception cref="KvException">Reported to the library with its code and fields.</exception>
    Entry Admit(Entry entry);

    Store Route(string key, Store home);
}

public interface IScorer
{
    double[] Scores(ReadOnlySpan<ulong> sizes);
}
```

Pass an instance where the API expects one. An optional callback parameter
(`ILoader? loader`) takes `null` for none. The producer may call methods from
any thread, so an implementation must be thread-safe, and must post to your
`SynchronizationContext` or dispatcher before it touches a UI.

String and buffer arguments are decoded before the method runs. Typed-array and
bytes arguments are `ReadOnlySpan<T>`s over the producer's memory, valid only
during the call (copy them with `ToArray()` to keep them). Each object argument
is a new wrapper that the implementation owns.

A method may return any type but an iterator or a callback interface:

- A scalar, `bool`, or C-style enum is returned as is, and an optional one as
  its `FfiOpt*` struct.
- An object is a fresh reference the producer adopts. The producer rejects a
  `null` for a required object as a marshalling failure (-3).
- A string, bytes, typed array, or buffered value is written into a run
  allocated with `{p}_alloc`, which the producer adopts.

An exception thrown by an implementation never unwinds into native code. When a
method declared `throws: SomeDomain` throws that domain's exception, the
producer receives the code, the message, and the code's fields, so it sees
exactly that domain error:

```csharp
class NoSecrets : IPolicy
{
    public long? TtlFor(string key, long? requested) => requested;

    public Entry Admit(Entry entry)
    {
        if (entry.Key == "secret")
        {
            throw new KvException.Rejected(entry.Key, "no secrets");
        }
        return entry;
    }

    public Store Route(string key, Store home) => home;
}
```

The `kvstore` sample passes that error on, so the write that triggered the
callback throws it:

```csharp
store.SetPolicy(new NoSecrets());
try
{
    store.Put("secret", "x"u8, EntryKind.Volatile, null);
}
catch (KvException.Rejected e)
{
    Console.WriteLine($"{e.Key}: {e.Reason}");  // secret: no secrets
}
```

Any other exception is reported with code -1 and its message (-4 from a method
that declares no errors). What the failure means for the call in progress is
the producer's decision. The `kvstore` sample turns a failed `IPolicy`,
`ILoader`, or `IScorer` into `KvException.CallbackFailed` carrying the message,
and unsubscribes a failed `IListener` without a message.

Under the hood, the implementation is held by a `GCHandle` (the `ctx`), and the
producer gets an `FfiCallback` of that `ctx` and a vtable, the table of
functions it calls. There's one vtable per interface for the life of the
process, holding a `{size, flags, free}` header and one
`[UnmanagedCallersOnly]` trampoline per method. The `free` entry releases the
handle when the producer drops its last reference, possibly on another thread.
The producer takes over the handle as soon as the call reaches it, even when
the call then fails.

## Iterators

An `iter<T>` function returns an `IEnumerable<T>` that streams lazily, making
one native call per item:

```csharp
foreach (string key in store.Keys("user."))
{
    Console.WriteLine(key);
}
```

You can enumerate it more than once. Each enumeration (each `foreach` or LINQ
pass) launches a new native iterator, so a failure to start throws at the start
of the loop rather than from the call. The native iterator is destroyed when
enumeration ends, when the enumerator is disposed (`foreach` does this on early
exit), or by a finalizer. Span parameters of an iterator function are copied
once, since the sequence outlives the call.

## Packaging

`weaveffi package` writes the project to `dotnet/{Namespace}/` with each
desktop platform's library under `runtimes/<rid>/native/`, where NuGet resolves
it at restore time. It then runs `dotnet pack` to produce
`dotnet/{Namespace}.{version}.nupkg`. That step needs the .NET SDK; without it,
the package is skipped with a warning. See [Packaging](/guides/packaging/).

## Known limitations

- Only one `DllImportResolver` can exist per assembly. If you compile the
  generated sources into an assembly that already has one, yours chooses the
  library, and the `{P}_LIBRARY` override and the load-time check are skipped.
  `{Namespace}Library.Check()` doesn't help, because it finds and checks a library
  of its own ([issue
  142](https://github.com/weavefoundry/weaveffi/issues/142)). Keep the generated
  sources in a separate assembly.
- Object references cloned into a value buffer leak if encoding a later
  field throws before the call, as with a disposed wrapper in the same
  list ([issue 139](https://github.com/weavefoundry/weaveffi/issues/139)).
- C# can name an undeclared enum value (`(Color)3`); the producer rejects
  it as a marshalling failure (-3), also inside an optional (`Color?`).
- A type named like a .NET type the bindings use doesn't compile. The likeliest names
  are `Task`, `Exception`, `Environment`, `Encoding`, `Math`, and `Array`; [issue
  69](https://github.com/weavefoundry/weaveffi/issues/69) lists more.
- An error code named `ErrorCode` or `Exception` doesn't compile, and one named `Message` or
  `Code` hides that property of the domain's exception ([issue
  95](https://github.com/weavefoundry/weaveffi/issues/95)).
- A record's hash code of a list or map field uses its count, so records
  that differ only in collection contents share a hash (equality still
  tells them apart).
