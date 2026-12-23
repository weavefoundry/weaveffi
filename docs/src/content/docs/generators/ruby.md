---
title: "Ruby"
description: "Use the pure-Ruby gem WeaveFFI generates: install, loading, type mapping, Data records, typed errors, blocking async calls, callbacks, and enumerators."
---

The Ruby target generates a pure-Ruby gem that binds the [C
ABI](/reference/abi/) (revision 6) through the
[ffi](https://github.com/ffi/ffi) gem. There's no native extension to compile:
the gem depends on `ffi ~> 1.16` and loads the producer's shared library at
`require` time. It needs Ruby 3.2 or later.

Records become `Data` classes, interfaces wrapper classes with `close`, error
domains exception classes, and callback interfaces modules you include. Async
functions block the calling thread, and `iter<T>` returns are lazy
`Enumerator`s.

Ruby is a [Tier 2](/stability/#target-tiers) target: it may lag Tier 1 on
new ABI work, but it passes the same conformance suite as every other target
before a release.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```ruby
require 'calculator'

puts Calculator.add(2, 3)
puts Calculator.greet('Ruby')

begin
  Calculator.divide(1, 0)
rescue Calculator::CalcError::DivisionByZero => e
  warn "(#{e.code}) #{e.message}"
end
```

## What gets generated

For a package named `kvstore` (prefix `kvstore`, library `kvstore`):

```text
ruby/
├── kvstore.gemspec     # gem `kvstore`, Ruby >= 3.2, depends on ffi ~> 1.16
├── README.md
└── lib/
    ├── kvstore.rb      # require 'kvstore': module Kvstore, the bindings
    └── kvstore/
        └── runtime.rb  # loader, load-time checks, errors, marshalling
```

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.ruby]` key | Default | Meaning |
|---|---|---|
| `name` | the package name (`key-store`) | Gem name |
| `module_name` | the package name in PascalCase (`KeyStore`) | Ruby module |

The `require` path is always the C prefix (`key_store`).

## Install and load

Install the gem you were given, which contains the library (see [Using a
Package](/guides/using-a-package/#install-it)):

```bash
gem install ./kvstore-1.0.0-arm64-darwin.gem
```

Or build a gem from the generated directory. It has no library inside, even after
`weaveffi generate --dev`, so the loader has to find one another way:

```bash
cd bindings/ruby
gem build kvstore.gemspec
gem install kvstore-1.0.0.gem
```

On a Ruby older than 3.2, such as the 2.6 that comes with macOS, `gem install`
says `requires Ruby version >= 3.2`. If you load the generated files without
installing the gem, you may instead see ``undefined method `define' for
Data:Class``.

If `{P}_LIBRARY` (`KVSTORE_LIBRARY`) is set, the loader tries only that path.
Otherwise, it opens the first of:

1. a copy bundled at `lib/native/`, where the gems `weaveffi package` writes have
   one, and where `weaveffi generate --dev` copies the debug build for programs
   that load the generated files directly (`ruby -I bindings/ruby/lib app.rb`);
2. `libkvstore.dylib`, `libkvstore.so`, or `kvstore.dll` on the system search
   path.

```ruby
require 'kvstore'

store = Kvstore::Store.open('/tmp/data')
store.put('greeting', 'hi'.b, Kvstore::EntryKind::VOLATILE)
store.close
```

## Load-time checks

Before any other call, `require` checks that the library implements C ABI
revision 6, and that the [contract](/reference/abi/#the-contract) of every
declaration the bindings were generated with is unchanged: its contract
function must exist and return the hash the bindings embed. The bindings hold
one row per function, interface, interface member, record, enum, callback
interface, callback method, error domain, and error code, each with its
canonical signature as a comment:

```ruby
module Kvstore
  Bridge.check_contract!(
    [
      # method get(string) -> Entry throws KvError
      [:kvstore_contract_dc5ad183936cb6fc, 0x1898683461a88009, 'Store.get'],
      # ...one row per declaration, error code, and callback method
    ],
  )
```

If the library can't be opened or a check fails, `require` raises
`Kvstore::LoadError`, whose message names the problem, such as
`kvstore: Store.put is missing from the library` or
`kvstore: Store.put changed since these bindings were generated`. It's a
subclass of Ruby's `LoadError`, so a plain `rescue LoadError` around the
`require` catches it. A failed `require` isn't recorded as loaded, so you can
retry it, for example after setting `{P}_LIBRARY`.

Declarations the library has and the bindings don't are fine, so a library that
adds functions, error codes, or callback methods keeps working with older
bindings.

## Naming

A library is one namespace, and so is its Ruby module: every declaration lives
directly in it (`Kvstore::Store`, `Kvstore::Entry`, `Kvstore.render_report`).
The module exposes only the API. The C functions are attached in a private
`Native` module, and the code the wrappers share lives in a private `Bridge`
module, so `Kvstore::Native` raises `NameError`.

These names gain a trailing `_` ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- an interface method spelled like one the wrapper relies on (`close`,
  `initialize`, `class`, `dup`, `hash`, `inspect`, ...), so an IDL method
  `close` is `close_`;
- a static or factory named `allocate`, `new`, or `name`;
- a field named like a method a record or error relies on (`hash_`, `to_h_`; an
  error field `message` is `message_`);
- a type named like a constant the bindings use (`Error_`, `Data_`, `FFI_`).

Keywords are fine as member names (`entry.end`).

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | Ruby type | Crosses the ABI as |
|----------|-----------|---------|
| `i8` to `i64`, `u8` to `u64` | `Integer` | `:int8` to `:uint64` |
| `f32`, `f64` | `Float` | `:float`, `:double` |
| `bool` | `true` or `false` | `:bool` |
| C-style enum | `Integer` constants in a module | `:int32` |
| `T?` of a scalar, `bool`, or C-style enum | `T` or `nil` | `Native::OptI32` and so on: `{has, value}` |
| `string` | `String` (UTF-8) | `Native::Run`: `{ptr, len}` |
| `bytes` | `String` (binary) | `Native::Run` |
| `[T]` of a numeric scalar (not `u8`, not `bool`) | `Array` of `Integer` or `Float` | `Native::Run` (a typed array) |
| record | `Data` class | `Native::Run` (a value buffer) |
| rich enum | module of `Data` variant classes | `Native::Run` (a value buffer) |
| any other `T?`, `[T]`, `{K: V}` | `T` or `nil`, `Array`, `Hash` | `Native::Run` (a value buffer) |
| interface | wrapper class | `:pointer` |
| `Interface?` | wrapper or `nil` | `:pointer` (NULL for `nil`) |
| callback interface | any object with the methods | `Native::Callback`: `{ctx, vtable}` |
| `Cb?` | such an object or `nil` | `Native::Callback` (a NULL vtable for `nil`) |
| `iter<T>` | lazy `Enumerator` | iterator handle |

The `Native` structs are `FFI::Struct` classes, passed by value.

Trailing optional parameters (`T?`, `Interface?`, `Cb?`) default to `nil`,
so `store.keys` is `store.keys(nil)`.

Arguments are checked before the call:

- An integer (or a C-style enum value) must be an `Integer` in its type's
  range: `RangeError` rather than silent wrapping, `TypeError` for a
  `Float`. That holds for scalars, optional scalars, typed-array elements,
  and integers inside value buffers.
- A string must be a `String` (or convert with `to_str`) holding valid UTF-8; a
  string in another encoding is converted. Anything else raises `TypeError` or
  `ArgumentError`. Strings cross with their length, so interior NUL characters
  survive.
- A typed-array argument must be an `Array` (or convert with `to_ary`), whose
  range-checked elements are packed into native memory.
- An object argument must be a wrapper of the declared interface, and a
  record argument an instance of the record's class (`TypeError`
  otherwise).

Arguments are copied into native memory that lives for the call. Every run the
library returns is copied into Ruby and released with `{p}_run_free` before the
wrapper returns; strings come back tagged as UTF-8.

Records are `Data` classes: immutable, constructed with keywords or
positionally, with value equality and hashing, `with`, `to_h`, and pattern
matching:

```ruby
entry = Kvstore::Entry.new(key: 'k', value: 'v'.b, kind: Kvstore::EntryKind::VOLATILE,
                           version: 1, expires_at: nil, tags: [], metadata: {})
entry.with(version: 2)
```

A rich enum is a module whose variants are `Data` classes that include it,
so `change.is_a?(Kvstore::Change)` holds and `case change in
Kvstore::Change::Put(entry:)` works; `change.tag` (and each variant's `TAG`)
is the wire tag.

### How a wrapper calls the library

A wrapper converts each argument into its one C value and hands the C call to
one runtime helper as a block, so the generated code stays short:

```ruby
def get(key)
  key = Bridge.string_arg(key)
  Bridge.pin(self) do |self_|
    Bridge.call(KvError, [:buffer, Entry]) do |out_err|
      Native.kvstore_Store_get(self_, key, out_err)
    end
  end
end
```

- `Bridge.string_arg` copies the key's UTF-8 into native memory the library
  borrows.
- `Bridge.pin` keeps the receiver alive for the call.
- `Bridge.call` allocates the error slot, raises per the function's error
  domain, and converts the result. Here, it decodes an `Entry` from the
  returned run and releases it.

Nothing is generated per composite type. The runtime encodes and decodes value
buffers from a literal type description (`[:list, [:opt, Entry]]`,
`[:map, :string, :i64]`), and each record, variant, and error payload registers
its fields once, at the end of the bindings.

## Objects and lifetime

Each interface becomes a wrapper class that holds one strong reference in an
`FFI::AutoPointer`.

- `close` releases the reference now and is idempotent; otherwise the GC
  finalizer releases it. The object itself lives until its last reference goes,
  whether that's another wrapper, a record field, or the library.
- Always close an object that you gave a callback to. If it's garbage collected
  instead, the callback leaks, and Ruby can print `Exception in finalizer` ([issue
  113](https://github.com/weavefoundry/weaveffi/issues/113)).
- `closed?` says whether the wrapper was closed. Using a closed wrapper raises
  `Error` ("Kvstore::Store used after close").
- Two open wrappers of the same native object are `==` (and `eql?`, with
  equal `hash`), so a record holding objects compares as expected.
- `dup` and `clone` make an independent wrapper with its own reference.
- A constructor named `new` becomes `initialize`; other constructors are class
  methods (`Store.open`). An interface without a `new` constructor hides the
  class method `new`.
- Every call pins its receiver and object arguments, so a `close` from
  another thread or from a callback during the call takes effect only when
  the call returns.
- An object inside a value buffer carries its own reference, minted just
  before the call; an object decoded from one is adopted into a new
  wrapper.

## Errors

Every error a call reports derives from `{Module}::Error` (a `StandardError`),
which carries `code`. Each error domain becomes a class under it, named by the
[shared rule](/reference/naming/#errors) (`KvError` stays `KvError`,
`KitchenErrors` becomes `KitchenError`, `Failure` becomes `FailureError`), with
one nested class per code. A code's class carries `CODE`, its documented
`MESSAGE`, and a reader per payload field:

```ruby
begin
  store.get('missing')
rescue Kvstore::KvError::KeyNotFound => e
  e.code    # => 1001
  e.key     # => "missing"
  e.message # => "key not found: missing"
end
```

A library may declare several domains, and a function names the one it
throws, so codes are only unique per domain: `Calculator.divide` raises
`CalcError::DivisionByZero` for code 1 and `Calculator.parse` raises
`ParseError::NotANumber` for its code 1. Domains are open: a positive code
these bindings don't know (a newer library added it) raises the domain
class itself, with the code and the library's message.

What a failure raises follows the
[trap policy](/guides/errors-and-memory/#the-trap-policy):

| Call | Domain code | Runtime code (`-1` to `-4`) | `-5` |
|------|-------------|-----------------------------|------|
| `throws: Domain` | the code's class (`KvError::Expired`), or the domain class for an unknown code | `Error` with that code and the library's message | `Cancelled` |
| `throws: any` | not possible | `Error` (a failure is code `-1` and its message) | `Cancelled` |
| no `throws` | not possible | `NativeBugError` | `Cancelled` |

The runtime codes are constants on `Error`:

| Code | Constant | Meaning |
|------|----------|---------|
| `-1` | `Error::GENERIC` | a generic error, with a message |
| `-2` | `Error::PANIC` | a panic in the library |
| `-3` | `Error::MARSHAL` | a marshalling failure |
| `-4` | `Error::CALLBACK` | a callback implementation that failed (which a Rust producer reports as `-1` or one of its own codes) |
| `-5` | `Error::CANCELLED` | a cancelled call |

`Cancelled` and `NativeBugError` are subclasses of `Error`, so
`rescue Kvstore::Error` catches them too. `NativeBugError` marks a bug in the
library rather than an outcome to handle: a panic, an argument it couldn't
accept, or a callback failure that a call with no `throws` let through. Its
message names the code and the library's message, as in `native call failed with
code -2: producer panicked: {the panic message}`. A malformed value from the
library raises it with code `-3`.

An error code's class can be raised from a callback implementation; its
payload fields are required keywords:

```ruby
raise Kvstore::KvError::Rejected.new('read-only', key: entry.key, reason: 'read-only')
```

Without a message, the error uses `MESSAGE`, whose placeholders (`{key}`) aren't
filled in; only the library does that.

## Async and cancellation

An async function blocks its caller until the library's completion fires,
then returns the result or raises. The wait is a `Thread::Queue#pop`, so:

- It releases the GVL (Ruby's global VM lock), so other threads keep running.
  Run calls in threads for concurrency.
- Under a Fiber scheduler (`Fiber.set_scheduler`, such as the `async` gem's),
  `Queue#pop` in a non-blocking Fiber yields to the scheduler, so only the
  calling Fiber waits and the thread's other Fibers keep running.

A cancellable function takes a `cancel:` keyword:

```ruby
token = Kvstore::CancelToken.new
Thread.new { sleep 0.5; token.cancel }
begin
  store.compact(60_000, cancel: token)
rescue Kvstore::Cancelled
  # cancelled while the pause was running
ensure
  token.close
end
```

`CancelToken#cancel` may be called from any thread; the call then raises
`Cancelled` (code `-5`) unless it already completed. A token stays
cancelled, can be shared by several calls, and is released by `close` or
the GC. Without a token, an exception raised in the waiting thread
(`Thread#raise`) still cancels the library's work through a private token.
`Thread#kill` doesn't, and the work runs to completion ([issue
99](https://github.com/weavefoundry/weaveffi/issues/99)).

## Callback interfaces

A callback interface becomes a Ruby module whose methods raise
`NotImplementedError`. Any object that responds to the methods works;
including the module documents intent and supplies the defaults.

```ruby
class FileLoader
  include Kvstore::Loader

  def name
    'files'
  end

  def fallback(_key)
    nil
  end

  def load(key)
    path = File.join('/data', key)
    unless File.exist?(path)
      raise Kvstore::KvError::KeyNotFound.new("no file for #{key}", key: key)
    end

    File.binread(path)
  end
end

entry = store.get_or_load('settings', FileLoader.new)
```

A required callback parameter rejects `nil` with `TypeError`; for an optional
one, `nil` means none. The library may call methods from any thread (see
[Threads and the GVL](#threads-and-the-gvl)).

- **Arguments.** Strings, bytes, typed arrays, and buffered values arrive as
  copies, and an optional scalar as the value or `nil`. An object argument is a
  new wrapper that owns its own reference, so the implementation may keep it.
- **Returns.** A method may return any type but an iterator or a callback
  interface. A number, boolean, C-style enum, or optional scalar crosses by
  value, checked against its type's range. An object (`Store` or `Store?`)
  crosses as a fresh reference the library adopts; the library rejects `nil`
  where the return isn't optional. A string, bytes, typed array, or buffered
  value is copied into a run allocated with `{p}_alloc`, which the library
  adopts.
- **Errors.** No exception unwinds through C. A method declared `throws: KvError`
  may raise that domain's code classes, which reach the library with their
  fields; the original caller then sees the domain's own message for those
  fields. Any other exception, including `NotImplementedError`, is reported as
  code `-1` with its message, or as `-4` from a method that declares no errors.
  The same goes for `exit`, `Timeout`, and Ctrl-C when they arrive while a callback
  runs, so they may not stop the program or the call.
- **Leaving early.** Don't leave a callback with `throw`, and don't kill its
  thread. Both skip the library's cleanup and leak ([issue
  114](https://github.com/weavefoundry/weaveffi/issues/114)).

Under the hood, passing an implementation stores it in a handle table, and the
library gets its key as the context, so Ruby object addresses never cross the
boundary. Each interface has one vtable for the life of the process, the table
of functions the library calls. The library calls the vtable's `free`, possibly
on another thread, to remove the table entry.

### Threads and the GVL

Every API call releases the GVL, so a long call doesn't stall other Ruby
threads. (The trivial runtime helpers, such as `_clone` and `{p}_run_free`,
don't.) That's also what lets a callback run while the call
that triggered it is in flight:

- A callback on the calling thread reacquires the GVL there.
- A callback from a library thread, such as the notifications `compact` sends
  from its worker, runs on the ffi gem's callback thread, which needs the GVL
  too.

## Iterators

An `iter<T>` return is a lazy `Enumerator`, with every `Enumerable` method:

```ruby
store.keys('user.').each { |key| puts key }
```

Each enumeration launches its own native iterator on its first pull and makes
one native call per element, so the same `Enumerator` can be enumerated again.
Because nothing runs until that pull, an error from starting the iterator is
raised then, not when you call `keys`. The native iterator is destroyed when
iteration finishes, raises, or stops early (`first(2)`, `break`). When you pull
elements with `next` and abandon the enumeration midway, the native iterator is
destroyed once the `Enumerator` is garbage collected.

## Packaging

`weaveffi package` writes one precompiled gem per desktop platform built,
`ruby/{gem}-{version}-{platform}.gem`, with the library at `lib/native/`. The
platforms are `arm64-darwin`, `x86_64-darwin`, `x86_64-linux`, `aarch64-linux`,
and `x64-mingw-ucrt`. The gems install with `gem install` and publish with
`gem push`. Android, iOS, and `wasm32` builds are skipped. See
[Packaging](/guides/packaging/).

## Known limitations

- Async calls block the calling thread (or, under a Fiber scheduler, the
  calling Fiber); there's no promise-based surface.
- Callback interfaces are duck-typed: a missing method is detected only
  when the library calls it (and reported to it as a failure).
- A callback that blocks waiting for the thread that made the triggering
  call deadlocks.
- A deprecated callable warns on every call in the `:deprecated` warning
  category, which Ruby hides by default; enable it with
  `Warning[:deprecated] = true` (or `ruby -W:deprecated`).
- A callback leaks if the object you gave it to is garbage collected instead of
  closed ([issue 113](https://github.com/weavefoundry/weaveffi/issues/113)), or if you
  leave it with `throw` or kill its thread ([issue
  114](https://github.com/weavefoundry/weaveffi/issues/114)).
