---
title: "Go"
description: "Use the cgo module WeaveFFI generates for Go 1.24 and later: linking, load-time checks, type mapping, errors, contexts, callbacks, and iter.Seq iterators."
---

The Go target emits a self-contained cgo module that binds the library's [C
ABI](/reference/abi/) (revision 6). Records and rich enums are plain Go values,
interfaces are reference-counted wrappers with `Close`, calls that declare
errors return `error` values you match with `errors.As`, async functions block
on a `context.Context`, and `iter<T>` returns standard-library `iter.Seq`
sequences. The module requires Go 1.24 or later.

Go is a [Tier 2](/stability/#target-tiers) target: it may lag Tier 1 on
new ABI work, but it passes the same conformance suite as every other target
before a release.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```go
package main

import (
	"errors"
	"fmt"
	"log"

	calc "calculator" // the generated module's path
)

func main() {
	if err := calc.Check(); err != nil {
		log.Fatal(err)
	}
	fmt.Println(calc.Add(2, 3))
	fmt.Println(calc.Greet("Go"))

	if _, err := calc.Divide(1, 0); err != nil {
		var divErr *calc.DivisionByZeroError
		if errors.As(err, &divErr) {
			fmt.Printf("(%d) %s\n", divErr.Code(), divErr.Error())
		}
	}
}
```

## What gets generated

For a package named `kvstore`:

```text
go/
├── go.mod       # module path (the package name, or `name`), go 1.24
├── README.md
├── kvstore.h    # a copy of the C header
├── bindings.go  # the API: types, wrappers, trampolines, load-time checks
├── runtime.go   # Check, errors, runs, objects, callbacks, iterators, async
└── codec.go     # the value-buffer writer and reader
```

Every Go file carries the standard `// Code generated ... DO NOT EDIT.`
line before its package clause, so linters skip it and editors warn before
you change it.

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.go]` key | Default | Meaning |
|---|---|---|
| `name` | the package name | Module path, such as `github.com/example/kvstore` |
| `package` | the C prefix without underscores (`kitchen_sink` becomes `kitchensink`) | Go package name |

A package name that's a Go keyword gains a trailing underscore.

## Build and link

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

The package uses cgo, so you need a C compiler. Go turns cgo off when you
cross-compile or have no C compiler, and the build then fails with `build
constraints exclude all Go files`; install a compiler and set `CGO_ENABLED=1`.

Until the module is published, point your own module at the generated
directory:

```bash
go mod edit -replace kvstore=../bindings/go
go get kvstore
```

The bindings include the bundled header and link with `-l{library}`, so you
supply only the library's directory (on macOS, the second variable is
`DYLD_LIBRARY_PATH`):

```bash
export CGO_LDFLAGS="-L/path/to/lib"
export LD_LIBRARY_PATH="/path/to/lib"
go build ./...
```

The program links the library when it's built, and the platform's dynamic
loader finds it when the program starts. The `{P}_LIBRARY` variable that other
targets honor doesn't apply; to choose the library at run time, set the
loader's search path (`LD_LIBRARY_PATH`, `DYLD_LIBRARY_PATH`, or `PATH` on
Windows). To record the directory in the binary instead, add an rpath when
building:

```bash
export CGO_LDFLAGS="-L/path/to/lib -Wl,-rpath,/path/to/lib"
```

On macOS, the rpath applies only to a library whose install name starts with
`@rpath`, as `weaveffi build` and `weaveffi package` make it. A library from a
plain `cargo build` records its own build path, and the program looks for it
there.

## Load-time checks

`Check() error` checks that the library implements C ABI revision 6, and that
the [contract](/reference/abi/#the-contract) of every declaration the bindings
were generated with is unchanged. For each function, interface, interface
member, record, enum, callback interface, callback method, error domain, and
error code, it calls the declaration's contract function and compares the hash
with the one embedded in `bindings.go`:

```go
if err := kvstore.Check(); err != nil {
	log.Fatal(err) // kvstore: Store.put changed since these bindings were generated
}
```

The checks run once, on the first call to `Check` or to any function of the
package, and `Check` returns the same result from then on. Importing the
package never panics, but a function called after a failed check panics with
the error `Check` returns. Call `Check` at startup to handle a mismatched
library as an error instead.

The error names the first declaration whose hash differs. If the library has
another ABI revision, the error gives both numbers: `kvstore: the linked library
implements C ABI revision 5, but these bindings were generated for revision 6`.

A library that lacks a declaration never reaches the check: it fails to link,
or, for a shared library swapped in later, stops the program from starting.
Declarations the library has and the bindings don't are fine, so a library that
adds functions, error codes, or callback methods keeps working with older
bindings.

## Naming

A library is one namespace, and so is its Go package. Exported names are in
PascalCase with Go's initialisms (`user_id` is `UserID`, `ttl_seconds` is
`TTLSeconds`):

| Declaration | Go name |
|-------------|---------|
| function `summarize` | `Summarize` |
| interface `Store` | `*Store` |
| constructor `Store.open` | `OpenStore` (and `new` is `NewStore`) |
| method `Store.get_or_load` | `(*Store).GetOrLoad` |
| static `Store.default_capacity` | `StoreDefaultCapacity` |
| C-style enum `EntryKind`, variant `Volatile` | `EntryKind`, `EntryKindVolatile` |
| rich enum `Change`, variant `Put` | `Change`, `ChangePut` |
| error domain `KvError`, code `KeyNotFound` | `KvError`, `*KeyNotFoundError` |
| error domain `KitchenErrors` | `KitchenError` (one `Error` suffix, never doubled) |

A free function gains a trailing underscore when its name would clash with a
type, an enum constant, a constructor, a static, an error type, or the
runtime's `Check`, `Error`, or `DebugLive`. For example, the kvstore sample's
async function `open_store` is `OpenStore_`, because the constructor
`Store.open` is already `OpenStore`. Methods never clash this way, since each
lives on its own type. But every wrapper has a `Close`, so an IDL method named
`close` is `Close_` ([reserved member
names](/reference/naming/#identifiers-in-generated-code)).

Doc comments are the IDL's docs. A package-level comment that doesn't start
with the declaration's name, as Go convention asks, is prefixed with `Name: `.
Backticked API names become Go doc links (`` `new_op` `` is `[NewOp]`) or their
Go spelling (a field `ExpiresAt`), and a deprecation becomes the final
`Deprecated:` paragraph that Go tools recognize.

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | Go type | Crosses the ABI as |
|----------|---------|--------------------|
| `i8` to `i64`, `u8` to `u64` | `int8` to `int64`, `uint8` to `uint64` | the C integer |
| `f32`, `f64` | `float32`, `float64` | `float`, `double` |
| `bool` | `bool` | C `bool` |
| `string` | `string` | a `{p}_run` of UTF-8 |
| `bytes` | `[]byte` | a `{p}_run` of the bytes |
| C-style enum | `type E int32` plus `E{Variant}` constants | `int32_t` |
| rich enum | sealed `interface` plus one struct per variant | a value buffer in a `{p}_run` |
| record | plain struct with exported fields | a value buffer in a `{p}_run` |
| scalar `T?` (integer, float, `bool`, C-style enum) | `*T` | a `{p}_opt_{prim}` struct (`{p}_opt_i32` for an enum) |
| other `T?` | `*T`; a slice, map, rich enum, `[]byte`, or wrapper stays as it is and nil is none | a value buffer in a `{p}_run` |
| numeric `[T]` (`i8` to `i64`, `u16` to `u64`, `f32`, `f64`) | `[]T` | a `{p}_run` of the packed elements |
| other `[T]`, `{K: V}` | `[]T`, `map[K]V` | a value buffer in a `{p}_run` |
| interface | `*Iface` | object pointer |
| `Iface?` | `*Iface` (nil is none) | object pointer or null |
| callback interface | a Go `interface` you implement | a `{p}_{Cb}` struct of a handle and a static vtable |
| `Cb?` | the same interface (nil is none) | the same struct with a null vtable for none |
| `iter<T>` | `iter.Seq[T]` or `iter.Seq2[T, error]` | iterator handle |

A string, byte slice, or numeric slice parameter lends its own memory for the
call, with no copy and no encoding. The run points into the Go string or the
slice's backing array, and cgo keeps that memory in place until the call
returns. Strings carry no NUL terminator, so they may contain `\x00`. A Go
string can hold bytes that aren't UTF-8; the library rejects them as a
marshalling failure (`-3`).

A returned run is copied into Go memory and released with `{p}_run_free`.
An empty string, byte slice, or numeric slice result is empty and non-nil.
Inside a record, list, or map, numeric lists and optional scalars use the
value-buffer encoding like everything else; the Go types are the same
either way.

Each type that crosses inside a value buffer has one encoder and one decoder,
shared by every use of that type. A composite's are named after the type's
shape, in [the spelling most targets
share](/reference/value-buffers/#what-generators-emit):

```go
func wvWrite_map_string_Store(w *wvWriter, v map[string]*Store) {
	wvWriteMap(w, v, (*wvWriter).writeString, wvWriteStore)
}
```

## Objects and lifetime

```go
store, err := kvstore.OpenStore("/tmp/data")
if err != nil {
	log.Fatal(err)
}
defer store.Close()

entry, err := store.Put("greeting", []byte("hi"), kvstore.EntryKindVolatile, nil)
if err != nil {
	log.Fatal(err)
}
fmt.Println(entry.Version) // 1
```

Each wrapper embeds the runtime's object core, which owns one strong reference.
`Close() error` releases it (so a wrapper satisfies `io.Closer`), and a
`runtime.AddCleanup` cleanup releases it some time after an unclosed wrapper
becomes unreachable. But if an object keeps a callback that holds the object's
own wrapper, the two keep each other alive, so close that wrapper yourself.

Every call borrows the native pointer for its duration:

```go
func (s *Store) Get(key string) (Entry, error) {
	cSelf := s.native()
	defer s.release()
	var cErr C.kvstore_error
	cRet := C.kvstore_Store_get(cSelf, wvStrRun(key), &cErr)
	if cErr.code != 0 {
		return Entry{}, wvKvError(wvTakeError(&cErr))
	}
	return wvDecode(cRet, wvReadEntry), nil
}
```

- **Closing.** `Close` is idempotent and goroutine-safe. When it races a call
  in flight, or a callback closes the wrapper that's being called, the
  reference is released as soon as that call returns, never mid-call.
- **Using a closed or nil wrapper.** Calling a wrapper after `Close`, or
  passing a nil `*Iface` where an object is required, panics.
- **Nested objects.** An object inside a record, list, or map crosses as a
  token that carries a fresh reference, so the wrapper you passed stays valid.
- **Shared objects.** Two wrappers may refer to the same object (a method that
  returns its receiver hands back a new wrapper); each is closed on its own.

## Errors

A function's `throws` decides its Go signature:

| IDL | Go signature | A failure is |
|-----|--------------|--------------|
| `throws: KvError` | `(T, error)` | a code of the domain, or an `*Error` for a runtime code |
| `throws: any` | `(T, error)` | an `*Error` with code `-1` and the library's message |
| no `throws` | `T` | a bug: the wrapper panics with an `*Error` |

A domain code comes back as its code's type, a pointer to a struct holding the
code's payload fields and a `Message`. Every code type of a domain implements
the domain's interface, so you can match one code or any of them:

```go
_, err := store.Get("missing")
var missing *kvstore.KeyNotFoundError
if errors.As(err, &missing) {
	fmt.Println(missing.Key, missing.Code()) // missing 1001
}
var kvErr kvstore.KvError
if errors.As(err, &kvErr) {
	// any code of the domain
}
```

Domains are open: a positive code the bindings don't declare (from a newer
library) comes back as the domain's `*Unknown{Domain}` type
(`*UnknownKvError`), which keeps the code and message and still matches the
domain's interface. Codes are unique only within a domain, so each function
maps codes through its own.

`Error()` returns the library's message, or the code's default message when
`Message` is empty. In an error you construct yourself, placeholders in the default
message (`{key}`) aren't filled in ([issue
77](https://github.com/weavefoundry/weaveffi/issues/77)).

A runtime code comes back as the package's `*Error`, which never matches a
domain interface. The codes are `-1` for a generic error, `-2` for a panic in
the library, `-3` for a marshalling failure, and `-4` for a callback
implementation that failed (which a Rust producer reports as `-1` or one of its
own codes).

`Code` and `Message` are fields of `*Error`, although `Code()` is a method on a
domain's types. Its `Error()` text adds the package and the code
(`kvstore: line 2: expected key=value (code -1)`), so read `Message` for the
library's text alone.

A function that declares no errors panics with that `*Error` instead, following
the [trap policy](/guides/errors-and-memory/#the-trap-policy). You can recover
the panic, and its text names the code and the library's message, as in
`kvstore: <message> (code -3)`.

## Async and cancellation

Async functions take a `context.Context` first and block the calling goroutine
until the library completes the call. For concurrency, call them from
goroutines of your own.

They always return an error. A function with no `throws` reports a failure as
an `*Error`, like a `throws: any` one, rather than panicking. Only using a
closed object, or calling after a failed `Check`, still panics.

A `cancellable` function cancels the native call when the context is done, and
returns `ctx.Err()` (`context.Canceled` or `context.DeadlineExceeded`), unless the
call finished first. If the library cancelled the call on its own, it returns
`context.Canceled`:

```go
ctx, cancel := context.WithTimeout(context.Background(), time.Second)
defer cancel()
removed, err := store.Compact(ctx, 60000)
if errors.Is(err, context.DeadlineExceeded) {
	fmt.Println("the native call was cancelled")
} else if err == nil {
	fmt.Println("removed", removed)
}
```

Any other async function returns `ctx.Err()` as soon as the context is done, but
the native call keeps running in the library until it finishes, and its result
is discarded. A context that's already done never launches the call.

## Callback interfaces

A callback interface is a Go interface you implement:

```go
type Policy interface {
	// The TTL a write of `key` gets, given the TTL the caller
	// requested (absent for none): ...
	//
	// Return a KvError to report one of its codes, with its fields, to the native
	// caller; any other error reports code -1 with its text.
	TTLFor(key string, requested *int64) (*int64, error)
	Admit(entry Entry) (Entry, error)
	Route(key string, home *Store) (*Store, error)
}
```

Any type with those methods will do:

```go
type noSecrets struct{}

func (noSecrets) TTLFor(key string, requested *int64) (*int64, error) {
	return requested, nil
}

func (noSecrets) Admit(entry kvstore.Entry) (kvstore.Entry, error) {
	if entry.Key == "secret" {
		return kvstore.Entry{}, &kvstore.RejectedError{Key: entry.Key, Reason: "no secrets"}
	}
	return entry, nil
}

func (noSecrets) Route(key string, home *kvstore.Store) (*kvstore.Store, error) {
	return home, nil
}
```

Pass a value of it to the library, which calls it during later writes:

```go
store.SetPolicy(noSecrets{})
_, err := store.Put("secret", []byte("x"), kvstore.EntryKindVolatile, nil)
var rejected *kvstore.RejectedError
if errors.As(err, &rejected) {
	fmt.Println(rejected.Key, rejected.Reason) // secret no secrets
}
```

The library may call methods from any thread, so an implementation must be safe
for concurrent use.

- **Arguments.** Strings, bytes, typed arrays, and buffered values are lent
  for the call, so they're copied or decoded into Go values, and an
  optional scalar is a `*T`. An object argument (`home` above) is a new
  wrapper that owns its own reference: keep it, return it, or `Close` it.
- **Returns.** A method may return any type but an iterator or a callback
  interface. A scalar returns by value and an optional scalar as its C struct. A
  string, `[]byte`, typed array, or buffered value is copied into a run
  allocated with the library's allocator, which the library adopts. An object
  returns a fresh reference to the wrapper's object, and the wrapper stays
  yours. Returning nil for a required object, or a value the library can't read
  (text that isn't UTF-8, an undeclared enum value), fails the call in progress.
- **Errors.** A method that declares `throws` returns `(T, error)` or `error`.
  Returning one of its domain's code types (for example
  `&kvstore.RejectedError{Key: k, Reason: "no secrets"}`), or an error that
  wraps one, reports that code and its payload fields, so the original caller
  can receive exactly that error. Any other error reports code `-1` with its
  text. A panic in any method is recovered and reported as `-4` with the panic's
  text; nothing unwinds into the library. What the caller finally sees is the
  producer's choice: a Rust producer renders a typed error's message from its
  fields, and the kvstore sample turns any other failure of a `Policy`,
  `Loader`, or `Scorer` into `KvError.CallbackFailed`, and unsubscribes a failed
  `Listener` without a message.
- **Nil implementations.** A `Cb?` parameter accepts nil, which means no
  callback. A typed nil (an interface holding a nil pointer, map, slice, func,
  or channel) means the same. A required parameter panics on either.

Under the hood, passing an implementation stores it in a handle table. The
library gets the handle as its context, along with the interface's one static
vtable, the table of functions it calls: one `//export` trampoline per method,
plus a `free` entry that deletes the handle once the library is done with it.

## Iterators

An `iter<T>` return becomes a lazy sequence: each `range` launches the
native iterator, pulls one element per step, and destroys the iterator when
the loop ends, including on an early `break`. A function that declares
errors returns an `iter.Seq2[T, error]` that yields its error as a final
`(zero, err)` pair:

```go
for key, err := range store.Keys(nil) {
	if err != nil {
		return err
	}
	fmt.Println(key)
}
```

Elements may be of any type, including optional scalars (`iter.Seq[*int64]`),
numeric lists (`iter.Seq[[]int32]`), records, and objects.

## Packaging

`weaveffi package` writes the module to `go/{package}/` with each desktop
platform's library under `lib/<platform>/`. Its cgo directives pick the right
library for each `GOOS` and `GOARCH`, so consumers don't need `CGO_LDFLAGS`:

```go
/*
#cgo darwin,arm64 LDFLAGS: -L${SRCDIR}/lib/darwin-arm64 -Wl,-rpath,${SRCDIR}/lib/darwin-arm64
#cgo linux,amd64 LDFLAGS: -L${SRCDIR}/lib/linux-x64 -Wl,-rpath,${SRCDIR}/lib/linux-x64
#cgo windows,amd64 LDFLAGS: -L${SRCDIR}/lib/windows-x64
#cgo LDFLAGS: -lkvstore
*/
```

`${SRCDIR}` expands to the module's directory (in the module cache, for a
dependency), so a program runs without a loader path on the machine that built
it. A binary you ship elsewhere still needs the library beside it or on the
loader's path:

- On Linux and macOS, copy the library and link with an rpath such as
  `-Wl,-rpath,$ORIGIN` (`@executable_path` on macOS).
- Windows has no rpath, so put the DLL next to the executable or on `PATH`.

Android, iOS, and `wasm32` libraries aren't bundled. Publish the module by
pushing the directory to the module path's repository; see
[Packaging](/guides/packaging/).

## Leak counters

`DebugLive(kind)` reads the library's live-resource counters, for tests of code
that uses the bindings: live objects (0), callbacks (1), iterators (2), cancel
tokens (3), and runs (4). `DebugLive(-1)` is 1 when the library counts at all
(a Rust producer needs the `weaveffi` crate's `leak-check` feature); otherwise
every count is 0. Wrappers you don't close are released by cleanups, so run
`runtime.GC()` and give the cleanups a moment before reading the counts.

## Known limitations

- The library is bound at link time, so there's no run-time override of
  which library file loads beyond the platform loader's search path, and
  `Check` reports a mismatched library only after the program has linked
  and started.
- A call that panics while it encodes its arguments leaks the object references it
  had already encoded. An example is a list with an open object and then a closed one
  ([issue 139](https://github.com/weavefoundry/weaveffi/issues/139)).
- Some names don't compile:
  - a type named `Error`, `Check`, `DebugLive`, `List`, `Map`, or `Optional`, or one
    that matches another generated name, such as `NewStore` beside an interface
    `Store` ([issue 69](https://github.com/weavefoundry/weaveffi/issues/69));
  - an error code named `Error` or `Exception`, and, in some functions, a parameter
    named after something built into Go, such as `string`, `byte`, or `nil` ([issue
    143](https://github.com/weavefoundry/weaveffi/issues/143)).
