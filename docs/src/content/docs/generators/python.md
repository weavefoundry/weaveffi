---
title: "Python"
description: "Use the pure-Python ctypes package WeaveFFI generates: install, loading, type mapping, exceptions, asyncio, callbacks, iterators, and platform wheels."
---

The Python target produces a pip-installable package of pure-Python `ctypes`
bindings over the [C ABI](/reference/abi/) (revision 6). There's no compilation
step, no native extension, and no third-party runtime dependency. The package
works on any Python 3.10 or later interpreter that can load the producer's
library. It's fully annotated and ships `py.typed`, so type checkers read the
bindings themselves, and the generated code is written to pass `mypy --strict`.

Records and rich enums become frozen dataclasses, interfaces become reference-counted
wrapper classes with a context manager, error domains become exception classes, and
callback interfaces become abstract base classes you subclass. Async functions are
coroutines whose cancellation cancels the native call, and `iter<T>` returns are lazy
`NativeIterator[T]` objects.

Python is a [Tier 1](/stability/#target-tiers) target: it tracks every
ABI revision as it lands and runs the full conformance suite in CI.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```python
import calculator

print(calculator.add(2, 3))
print(calculator.greet("Python"))

try:
    calculator.divide(1, 0)
except calculator.CalcError.DivisionByZero as e:
    print(f"({e.code}) {e.message}")
```

## What gets generated

For the `kvstore` sample (package name `kvstore`, C prefix `kvstore`):

```text
python/
├── pyproject.toml   # PEP 621 metadata, built with setuptools
├── README.md
└── kvstore/         # the import package, named after the C prefix
    ├── __init__.py  # re-exports the module's public names
    ├── kvstore.py   # runtime, prototypes, and wrappers
    └── py.typed     # PEP 561 marker
```

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.python]` key | Default | Meaning |
|---|---|---|
| `name` | the package name | Distribution name, the one `pip` installs |
| `import_name` | the C prefix | Import package |
| `requires_python` | `">=3.10"` | The `requires-python` specifier |

By default, a crate named `key-store` installs as `key-store` and imports as
`key_store`.

## Install and load

Install the wheel you were given, which contains the library (see [Using a
Package](/guides/using-a-package/#install-it)):

```bash
pip install kvstore-1.0.0-py3-none-macosx_11_0_arm64.whl
```

Or generate the package in the producer's crate and install the directory. It
has no library inside unless you generate it with `--dev`:

```bash
weaveffi generate -o bindings --target python
pip install bindings/python
```

At import, the module loads the producer library. If `{P}_LIBRARY` (for example
`KVSTORE_LIBRARY`) is set, it tries only that path. Otherwise, it loads the first
of:

1. a library bundled inside the package directory (what `weaveffi package`
   produces, and where `weaveffi generate --dev` copies the debug build), and
2. the system loader's search path, by platform file name
   (`libkvstore.dylib`, `libkvstore.so`, or `kvstore.dll`).

On macOS, the system `python3` strips `DYLD_LIBRARY_PATH`, so prefer
`{P}_LIBRARY` there. On Windows, Python doesn't search `PATH` for libraries, so use
`{P}_LIBRARY` there too.

On a Python older than 3.10, such as the 3.9 that comes with Apple's Command Line Tools,
`pip install` says that the package `requires a different Python`. If you import the
generated files without installing them, you may instead see
`dataclass() got an unexpected keyword argument 'slots'`.

## Load-time checks

Before any other call, the import checks that the library implements C ABI
revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration the bindings were generated with is unchanged. When a check fails, or
the library can't be loaded, the import raises `LibraryLoadError`, an
`ImportError` subclass whose message says what went wrong and whose `path` names
the library:

```text
kvstore.kvstore.LibraryLoadError: Store.put changed since these bindings were generated (/opt/lib/libkvstore.dylib)
```

When the import fails, you can't import `LibraryLoadError` to name it, so catch
the failure as `ImportError` around the `import` statement:

```python
try:
    import kvstore
except ImportError as e:
    print(f"can't use kvstore: {e}")
```

A library with extra declarations passes the check, so a library that adds functions,
error codes, or callback methods keeps working with older bindings.

## Naming

A library is one namespace, and so is its Python package: every type, error
class, and free function is exported from the package itself. Types keep their
IDL names, and functions are in snake case. The package re-exports only the
public names, none of the runtime's helpers.

These names change to avoid a clash ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- An interface member named `close` is `close_`, so it never replaces the
  wrapper's own `close()`.
- An error field named like an exception attribute (`message`, `code`, `args`)
  gains a trailing `_`.
- An error code whose class would shadow a Python builtin (`TimeoutError`) or
  another declaration starts with the domain's name (`KvTimeoutError`).

Backticked identifiers in IDL docs and deprecation messages are rewritten to
their Python spellings in docstrings and `DeprecationWarning`s.

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

Parameters accept abstract containers (any `Sequence` or `Mapping`), and
returns hand out concrete ones (`list`, `dict`). The runtime mirrors the C
structs as `ctypes.Structure` subclasses, passed and returned by value: `_Run`
for `{p}_run`, and `_OptI32`, `_OptF64`, and so on for each `{p}_opt_{prim}` (a
presence flag and a value).

| IDL type | Python type | Crosses the ABI as |
|---|---|---|
| `i8` to `u64` | `int` | `c_int8` to `c_uint64`, range-checked |
| `f32`, `f64` | `float` | `c_float`, `c_double` |
| `bool` | `bool` | `c_bool` |
| C-style enum | `IntEnum` subclass, with members spelled as in the IDL (`EntryKind.Volatile`) | `c_int32` |
| `T?` of a scalar or C-style enum | `T \| None` | `_Opt{Prim}` (an enum's is `_OptI32`) |
| `string` | `str` | `_Run` of UTF-8 |
| `bytes` | `bytes` | `_Run` of the bytes |
| `[i8]` to `[u64]`, `[f32]`, `[f64]` | `Sequence[int]` or `Sequence[float]` in, `list` out | `_Run` of the packed elements (a typed array) |
| record | frozen `@dataclass` | `_Run` holding a value buffer |
| rich enum | base class plus one frozen `@dataclass` per variant | `_Run` holding a value buffer |
| other `T?`, `[T]`, `{K:V}` | `T \| None`, `Sequence[T]`, `Mapping[K, V]` in; `T \| None`, `list[T]`, `dict[K, V]` out | `_Run` holding a value buffer |
| interface | wrapper class | `c_void_p` |
| `Interface?` | `... \| None` | `c_void_p`, null for `None` |
| callback interface | subclass of the generated ABC | `_{Name}Arg` (a context and a vtable) |
| `Cb?` | `... \| None` | `_{Name}Arg` with a null vtable for `None` |
| `iter<T>` | `NativeIterator[T]` | iterator handle |

`ctypes` silently truncates an out-of-range integer, so the bindings check
every integer argument first: a value out of range raises `OverflowError`
naming the parameter (`a: 2147483648 is out of range for i32`), and a
non-integer raises `TypeError`. A float too large for an `f32` becomes `inf`, except in a
value buffer, where it raises `OverflowError`.

An optional scalar (`i64?`, `bool?`, `Priority?`) never touches a value buffer:
`None` passes an absent `_Opt{Prim}`, and a returned one becomes the value or
`None`.

A numeric list parameter accepts any sequence or iterable of numbers (a `list`,
a `tuple`, a `range`, a generator). It's range-checked, packed into an
`array.array`, and lent to the call. An `array.array` of the matching type code
is lent as is, without a copy. A `str` or `bytes` argument is refused rather
than reinterpreted.

A `str` is encoded once and its bytes are lent to the call with their length,
so interior NUL characters survive. Every returned run is copied into a Python
value and then released with `{p}_run_free`.

A value out of range for its field raises `OverflowError` while encoding. A decoded
value buffer that's truncated, has trailing bytes, an invalid flag, invalid UTF-8,
an undeclared enum value, or a repeated map key raises `InternalError` with code
`-3`.

Records are `@dataclass(frozen=True, slots=True)`. Pass every field, with `None` for an
absent optional. Records compare and hash by value (a record holding a `list` or `dict`
field compares by value but can't be hashed), and a changed copy comes from
`dataclasses.replace`:

```python
entry = store.get("alpha")
renamed = dataclasses.replace(entry, tags=["archived"])
```

Rich-enum variants work with `isinstance` and with `match`:

```python
match change:
    case kvstore.ChangePut(entry=entry, replaced=True):
        print("replaced", entry.key)
    case kvstore.ChangeRemoved(key=key):
        print("removed", key)
```

## Objects and lifetime

```python
from kvstore import EntryKind, Store

with Store.open("/tmp/data") as store:
    store.put("alpha", b"1", EntryKind.Volatile, None)
    print(store.get("alpha").version)  # 1
```

An interface wrapper holds one strong reference and releases it exactly once:
from `close()`, at the end of a `with` block, or in `__del__` when it's garbage
collected. `close()` is idempotent, and using a closed wrapper raises
`ValueError`. When another thread calls `close()` during a call, the release
waits until the call returns. If the object keeps one of your callbacks, and that
callback refers to the wrapper, neither is released automatically. Close the wrapper
yourself.

Every call releases the GIL (Python's global interpreter lock) while the library runs, so
your other threads keep going.

Don't use `copy.copy` on a wrapper. Both copies own the same single reference, so when one
is released, the other reads freed memory ([issue
159](https://github.com/weavefoundry/weaveffi/issues/159)).

Two wrappers compare equal, and hash alike, when they hold the same native
object, so `store.share() == store`, and records that hold objects compare them
by identity.

A constructor named `new` becomes `__init__`. Other constructors are `@classmethod`
factories, such as `Store.open(path)`.

Objects returned by the producer, decoded from a buffer, or passed to a callback are
adopted into new wrappers. Writing an object into a value buffer (a record field or a list
element) creates a new reference only after the whole argument list has encoded, so a
failed encoding leaks nothing.

## Errors

Catch one code's class, its domain's class, or the package's root `Error`. Each carries
`code` and `message`, and a code's payload fields are attributes too:

```python
try:
    store.get("nope")
except kvstore.KvError.KeyNotFound as e:
    print(e.code, e.key, e.message)  # 1001 nope key not found: nope
```

- **The root** is `Error`, or `{PascalName}Error` if the API declares its own `Error`
  type.
- **Each domain** is a subclass of the root, named by the [shared
  rule](/reference/naming/#errors) (`KvError` stays `KvError`, `KitchenErrors` becomes
  `KitchenError`, `Failure` becomes `FailureError`).
- **Each code** is a subclass of its domain named `{Code}Error` (`KeyNotFoundError`), also
  reachable as `KvError.KeyNotFound`, with a static `CODE`. Its constructor takes the
  payload fields.

`str(e)` puts the code first, as in `(1001) key not found: nope`. Placeholders in a
default message (`{key}`) are filled in by the producer, not when you construct the
error yourself.

What a failed call raises follows its `throws`:

- `throws: SomeDomain`: the code's class. Codes are matched within the
  callable's domain, so two domains may reuse a value. Domains are open: a
  positive code these bindings don't know (from a newer library) raises the
  domain's base class with its code and message.
- `throws: any`: the root `Error` with code -1 and the producer's message.
- A negative code on a throwing call (a panic, a marshalling failure, or a
  failed callback): the root `Error` with that code. Its class constants
  are `Error.GENERIC_ERROR_CODE` (-1), `PANIC_ERROR_CODE` (-2),
  `MARSHAL_ERROR_CODE` (-3), and `FOREIGN_ERROR_CODE` (-4). A Rust producer
  reports a failed callback as `-1` or one of its own codes instead.

A call that declares no errors can only fail through a bug, in the library or in an
argument that the library rejected, so it follows the [trap
policy](/guides/errors-and-memory/#the-trap-policy): it raises `InternalError`, a
`RuntimeError` subclass outside the `Error` hierarchy whose message names the code and the
producer's message (`InternalError: (-3) ...`). A cancelled async call (-5) raises
`asyncio.CancelledError` instead.

## Async and cancellation

An async function is an `async def` that must run on an `asyncio` event loop:

```python
async def main() -> None:
    store = await kvstore.open_store("/tmp/data")
    try:
        await asyncio.wait_for(store.compact(60_000), timeout=0.5)
    except asyncio.TimeoutError:
        pass  # the native call was cancelled
```

For a `cancellable` function, each call owns a native cancel token. Cancelling the
awaiting task (directly, through `asyncio.wait_for`, or by cancelling a `gather`) cancels
the token, waits for the producer's cancelled completion, and raises
`asyncio.CancelledError`. If the function isn't `cancellable`, cancelling the task ends
only the wait. The native call runs to completion, and its result is dropped.

## Callback interfaces

A callback interface is an `abc.ABC` with one abstract method per IDL method.
Subclass it and pass an instance. An optional callback parameter takes `None`
for none:

```python
class EmptyLoader(kvstore.Loader):
    def name(self) -> str:
        return "empty"

    def fallback(self, key: str) -> kvstore.Store | None:
        return None

    def load(self, key: str) -> bytes:
        raise kvstore.KeyNotFoundError(key=key)


entry = store.get_or_load("settings", EmptyLoader())  # None: no loader has it
```

The producer may call any method from any thread, so an implementation must be
thread-safe; `ctypes` acquires the GIL first. To reach an `asyncio` event loop
from a callback, use `loop.call_soon_threadsafe`.

- **Arguments.** Every argument arrives as an ordinary Python value: an
  optional scalar as `T | None`, a typed array as a `list`, and bytes, strings,
  and buffered values as copies. An object argument is a new wrapper that owns
  its own reference.
- **Returns.** A method may return any type but an iterator or a callback
  interface. A number is checked for its type, and an integer for its range,
  so a wrong return is reported as a failure rather than truncated. An enum is
  checked only as an `i32`; the producer rejects a value the enum doesn't declare. A
  `bool` accepts any value and converts it by its truthiness, so a method that forgets to
  return reports `False`. A returned object passes on a new reference, so your wrapper
  keeps its own.
  For an object, `None` is allowed only when the return is optional.
- **Errors.** Nothing unwinds through C. A method declared `throws: KvError`
  may raise that domain's codes, which reach the producer with their fields; a
  Rust producer decodes them into its typed error, so the original caller sees
  the domain's own message, rendered from the fields. Any other exception, or a
  return of the wrong type, reaches the producer as code -1 with the
  exception's message, or as -4 from a method that declares no errors. The kvstore
  sample turns a failed `Policy`, `Loader`, or `Scorer` into
  `KvError.CallbackFailed`, and unsubscribes a failed `Listener` without a message.
- **Error fields.** Give each field of an error a value of its declared type. A
  wrong one, such as `reason=err` instead of `reason=str(err)`, can end the process
  or make the call look successful ([issue
  157](https://github.com/weavefoundry/weaveffi/issues/157)).
- **Exiting.** `sys.exit()` and Ctrl-C are reported the same way when they arrive
  while a callback runs, so they might not stop the program.

Under the hood, passing an instance registers it in a table, and the producer calls
it through a *vtable*, a table of functions. When the producer releases the instance,
the table entry goes, so an implementation lives exactly as long as the producer
holds it. A `ctypes` callback can't return a struct, so a method that returns a
`_Run` or an `_Opt{Prim}` uses a libffi closure that the runtime builds directly,
through the libffi `ctypes` itself runs on.

## Iterators

An `iter<T>` return is a `NativeIterator[T]`, a lazy iterator: each `next()`
makes one native call. The native iterator is released on exhaustion,
`close()`, the end of a `with` block, or garbage collection. A closed iterator
is exhausted. Use an iterator from one thread at a time.

```python
for key in store.keys(None):
    print(key)

with store.keys("user.") as keys:
    first = next(keys)  # the rest is released when the block ends
```

## Packaging

`weaveffi package` writes one wheel per desktop platform built,
`python/{name}-{version}-py3-none-{platform}.whl`, with the native library
inside the import package. The distribution name is escaped for the file name,
so `Key-Store` becomes `key_store`. The platform tag matches the build:

- on macOS, the `[build]` deployment target (`macosx_11_0_arm64`);
- on Linux, the newest glibc the library links against (`manylinux_2_17_x86_64`
  or later);
- on Windows, `win_amd64`.

The wheels install with `pip` and upload with `twine`. WeaveFFI doesn't write wheels
for Android, iOS, or `wasm32`, so it skips those builds. See
[Packaging](/guides/packaging/).

## Known limitations

- Closing an object hangs if its callback holds the last reference to another object that
  has a callback. Close that other object first ([issue
  158](https://github.com/weavefoundry/weaveffi/issues/158)).
- If a process makes an async call and then forks, async calls in the child can wait
  forever. That happens in Gunicorn when you pass `--preload` and the app makes an
  async call as it loads, so make the app's first async call in the worker process. With
  `multiprocessing`, use the `spawn` start method. (See [Tokio](/guides/async/#tokio).)
- Some errors break a process pool. If a worker raises `Error`, `InternalError`, or an
  error with two or more fields, `ProcessPoolExecutor` reports `BrokenProcessPool`, and
  `multiprocessing.Pool` can wait forever ([issue
  186](https://github.com/weavefoundry/weaveffi/issues/186)). Catch both `Error` and
  `InternalError` in the worker, and raise an exception of your own.
- An object can't be sent to another process, so create it in the worker. Records can be
  sent, unless they hold an object.
- A callback deadlocks if it waits for a thread that's blocked in the call that triggered
  it. A long-running callback stalls the producer thread that called it.
- `bytes` and `bool` values aren't type-checked. An integer passed as `bytes` becomes that
  many zero bytes, and a `bool` is converted by its truthiness, so `"no"` is `True`.
  Mixing up `str` and `bytes` raises `string argument without an encoding` or
  `object has no attribute 'encode'`. A `str` passed as a list of strings becomes a list
  of its characters ([issue 93](https://github.com/weavefoundry/weaveffi/issues/93)). A
  type checker such as mypy reports the first two mistakes, but not the last.
- A function named after a builtin or module that the bindings use, such as `len` or
  `platform`, replaces it and breaks other calls ([issue
  160](https://github.com/weavefoundry/weaveffi/issues/160)).
- The implementation module imports some typing names (`Any`, `Callable`,
  `ClassVar`, `Generic`, `Iterable`, `Iterator`, `Mapping`, `Sequence`, and
  `TypeVar`), so type checkers reject a declared type with one of those names.
  Don't name an enum `IntEnum`, either: the next C-style enum would extend it,
  and the import fails ([issue
  69](https://github.com/weavefoundry/weaveffi/issues/69)).
- Passing a callback raises `OSError` ("cannot find libffi...") if one of its methods
  returns a string, bytes, a list, a map, a record, a rich enum, or an optional (other
  than an optional object), and the runtime can't find libffi. That happens when Python
  links libffi statically and hides its symbols, and no other libffi is installed. These
  methods also need a 64-bit platform.
- A library that exports a function's contract but not the function, which only a
  hand-written producer can do, fails the import with `AttributeError` instead
  of `LibraryLoadError` ([issue
  97](https://github.com/weavefoundry/weaveffi/issues/97)).
- `ctypes` dispatch costs more per call than a compiled extension, so a loop that makes
  one call per element is slower. The bindings keep the per-call work small (prototypes
  and vtable addresses are resolved once, and the error check is inline), but each call
  still allocates its error slot, and each integer argument costs a range check.
- A NumPy array passed as a numeric list is copied element by element.
