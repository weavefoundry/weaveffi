---
title: "C++"
description: "Use the header-only C++17 wrapper WeaveFFI generates: CMake setup, RAII objects, exceptions, std::future async calls, callback classes, and ranges."
---

The C++ target emits a header-only C++17 library over the
[C ABI](/reference/abi/). Records become aggregates with memberwise
equality, rich enums become `std::variant`-backed sum types, interfaces
become copyable RAII classes, callback interfaces become abstract classes you
subclass, error domains become exception hierarchies rooted in one `Error`
class, async functions return `std::future`, and `iter<T>` returns a lazy
`Range<T>`.

C++ is a [Tier 1](/stability/#target-tiers) target: it tracks every ABI
revision as it lands and runs the full conformance suite in CI. CI compiles
the wrapper with warnings as errors, as C++17 under
`-Wall -Wextra -Wpedantic` and as C++20 under `-Wall -Wextra`.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms.

## Quick example

This calls the [`calculator` sample](/samples/):

```cpp
#include <iostream>
#include "calculator.hpp"

int main() {
    std::cout << calculator::add(2, 3) << "\n";
    std::cout << calculator::greet("C++") << "\n";
    try {
        (void)calculator::divide(1, 0);
    } catch (const calculator::DivisionByZeroError& e) {
        std::cerr << "(" << e.code() << ") " << e.what() << "\n";
    }
}
```

## What gets generated

For the `kvstore` sample (library `kvstore`):

```text
cpp/
├── kvstore.h       # the C header (identical to the C target's)
├── kvstore.hpp     # the wrapper; includes kvstore.h
├── CMakeLists.txt  # INTERFACE target kvstore::cpp
└── README.md
```

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.cpp]` key | Default | Meaning |
|---|---|---|
| `name` | the library name | Namespace holding every declaration (may be nested, as in `acme::kv`) |
| `header_name` | `{library}.hpp` | Wrapper header file name |
| `standard` | `"17"` | C++ standard the CMake target requires, as a string |

## Build and link

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

Add the generated directory to a CMake build (3.14 or later) and link its
`INTERFACE` target:

```cmake
add_subdirectory(path/to/cpp)
target_link_libraries(app PRIVATE kvstore::cpp)
```

CMake needs a build directory too when the path is outside your project, as in
`add_subdirectory(../bindings/cpp kvstore)`.

The target adds the directory to the include path, requires the configured C++ standard
(C++17 by default), and links the producer library. To link a specific file, set the CMake
cache variable or environment variable `{P}_LIBRARY` (`KVSTORE_LIBRARY`) to its full path.
CMake reads the environment variable only the first time it configures a build directory,
so pass `-DKVSTORE_LIBRARY=...` after that ([issue
208](https://github.com/weavefoundry/weaveffi/issues/208)). Otherwise, the target links
`kvstore` by name, which resolves to a CMake target of that name or to `libkvstore` on the
linker search path.

With MSVC, set the CMake variable to the import library, `kvstore.dll.lib`. MSVC can't
link the DLL itself. Without the variable, it looks for `kvstore.lib`, which
`weaveffi build` doesn't write ([issue
168](https://github.com/weavefoundry/weaveffi/issues/168)).

Without CMake, compile with `-std=c++17`, add `cpp/` to the include path, and link with
`-L/path/to/lib -lkvstore -Wl,-rpath,/path/to/lib`. Both
headers can be included in one translation unit, in either order.

### Ship the library with your program

A program doesn't contain the library. On macOS and Linux, a program that CMake built runs
on your own computer, because CMake records the library's full path, but the program fails
on another computer. To ship the program, put the library next to it and tell the loader
to look there:

```cmake
if(APPLE)
  set_target_properties(app PROPERTIES INSTALL_RPATH "@executable_path")
elseif(UNIX)
  set_target_properties(app PROPERTIES INSTALL_RPATH "$ORIGIN")
endif()
install(TARGETS app DESTINATION .)
install(FILES $<TARGET_FILE:kvstore> DESTINATION .)
```

`cmake --install build --prefix out` (CMake 3.15 or later) then writes both files to
`out/`. This works as is with the archives `weaveffi package` writes, for C and C++ alike.
Three cases differ:

- **Visual Studio or Xcode.** Pass `--config Release` when you build and when you install.
- **The generated directory.** It has no `kvstore` target, so install the file itself:
  `install(FILES ${KVSTORE_LIBRARY} DESTINATION .)`. With MSVC, that variable names the
  import library, so give the path of `kvstore.dll` instead.
- **Windows.** CMake can't record a path there, so the program needs the DLL beside it
  even on your own machine. To run it from the build directory, copy the DLL after each
  build. (With the generated directory, write the DLL's path instead of
  `$<TARGET_FILE:kvstore>`.)

  ```cmake
  if(WIN32)
    add_custom_command(TARGET app POST_BUILD
      COMMAND ${CMAKE_COMMAND} -E copy_if_different
              $<TARGET_FILE:kvstore> $<TARGET_FILE_DIR:app>)
  endif()
  ```

Without CMake, link with `-Wl,-rpath,@executable_path` on macOS or
`-Wl,-rpath,'$ORIGIN'` on Linux. Windows has no rpath, but it looks for the DLL
next to the program.

On macOS, the library's install name must start with `@rpath`, as it does in the
output of `weaveffi build`. A plain `cargo build` records its own build path, and
the program looks for the library there. `otool -L app` shows which path it uses.

## Load-time checks

`check_library()` verifies that the linked library matches the header: it must
implement C ABI revision 6, and the [contract](/reference/abi/#the-contract) of
every declaration the header was generated with must be unchanged. If not, it
throws `LoadError` naming the first mismatch, as in
`kvstore: Store.get changed since these bindings were generated`.

Every free function, constructor, and static member calls `check_library()` before
its first native call, and the result is cached. Call it yourself at startup to
fail early. `LoadError` derives from `Error` (with code 0), so one `catch` handles
it with everything else.

If the library lacks a declaration, the program doesn't link. If you later replace the
library with an incomplete one, the program stops when it starts or, on some systems, the
first time it needs a missing function.

A library with extra declarations passes the check, so a library that adds
functions, error codes, or callback methods keeps working with older bindings.

## Naming

A library is one namespace, so the wrapper is one C++ namespace, named after
the library (`kvstore`) unless `name` overrides it. It holds free functions
(`kvstore::open_store`), types, and exceptions alike. Machinery the wrapper
uses internally lives in `{namespace}::detail`.

These names gain a trailing `_` ([reserved member
names](/reference/naming/#identifiers-in-generated-code)):

- a C++ keyword (`delete` becomes `delete_`);
- an interface member named `handle`, `clone_handle`, `raw_type`, or `traits`;
- a free function or parameter named `adopt`, `adopt_t`, `check_library`,
  `detail`, or `std`;
- an error field named `code` or `what`, so it doesn't hide `code()` or
  `what()`.

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.

| IDL type | C++ type | Parameter |
|---|---|---|
| `i8` to `u64`, `f32`, `f64`, `bool` | `int8_t` to `uint64_t`, `float`, `double`, `bool` | by value |
| `string` | `std::string` | `std::string_view` |
| `bytes` | `std::vector<uint8_t>` | `const std::vector<uint8_t>&` |
| C-style enum | `enum class E : int32_t` | by value |
| record | `struct R` (aggregate) | `const R&` |
| rich enum | `struct E` with `std::variant<...> value` | `const E&` |
| interface | RAII class | `const I&` (borrowed) |
| `I?` | `std::optional<I>` | `const std::optional<I>&` |
| callback interface, `Cb?` | abstract class | `std::shared_ptr<Cb>` (empty for none when optional) |
| `T?` of a scalar, `bool`, or C-style enum | `std::optional<T>` | by value |
| `[P]` of a numeric primitive | `std::vector<P>` | `const std::vector<P>&` |
| other `T?`, `[T]`, `{K: V}` | `std::optional<T>`, `std::vector<T>`, `std::unordered_map<K, V>` | by const reference |
| `iter<T>` | `Range<T>` (returns only) | not applicable |

- A string, bytes, a typed array (a list of a numeric primitive other than
  `u8`, such as `[i32]` or `[f64]`), and a value buffer cross as a run. A
  string, bytes, or typed-array argument lends its own storage, so nothing is
  copied. A string crosses as UTF-8 without a terminator, so interior NULs
  survive. The bindings don't check the encoding; the producer rejects a string that
  isn't valid UTF-8 with code -3. A returned run is copied into a `std::string` or `std::vector` and
  released with `{p}_run_free`.
- An optional scalar, `bool`, or C-style enum (`i64?`, `Mode?`) crosses as
  its `{p}_opt_*` struct of a presence flag and a value, never through
  a buffer.
- Records, rich enums, and every other optional, list, and map cross as one
  value buffer. The header has one `detail::write` and one `detail::read`
  overload per record and rich enum; optionals, vectors, and maps are encoded
  by generic templates in the runtime, so a new composite shape never adds
  code.
- An object crosses as a pointer, and a callback interface as its
  `{p}_{Cb}` struct of a context and a vtable (see
  [Callback interfaces](#callback-interfaces)).

Records are aggregates: build one with braces (`Entry{"key", value}`). Every
member you leave out takes its default member initializer (zero for scalars and
enums, empty otherwise), so a partial initializer compiles without
`-Wmissing-field-initializers` warnings. Two kinds of member have no default
initializer:

- An interface wrapper has no empty state. If its interface has a `new`
  constructor with no parameters, leaving the member out creates a new object:
  `StoreInfo{}` opens a store. Without such a constructor, a record that holds the
  wrapper by value, directly or inside another record, has no default constructor.
- C++20 needs a complete type for an initializer, so an optional of a type
  defined later (two types can hold each other) has no default initializer. The
  optional still starts empty, but a partial initializer that skips it can cause a
  warning.

Records and rich enums compare memberwise with `==` and `!=`. Floating-point
members compare as IEEE values (a NaN member is unequal to itself), and
interface members by identity.

### Rich enums

A rich enum is a struct with one nested type per variant and a `value` member, a
`std::variant` of them. Test for one variant with `std::get_if`, or switch on
`tag()`:

```cpp
kvstore::Change change{kvstore::Change::Removed{"user:1", true}};

if (const auto* removed = std::get_if<kvstore::Change::Removed>(&change.value)) {
    std::cout << removed->key << '\n';
}

switch (change.tag()) {
    case kvstore::Change::Tag::Put:
        std::cout << std::get<kvstore::Change::Put>(change.value).entry.key << '\n';
        break;
    case kvstore::Change::Tag::Removed:
        std::cout << std::get<kvstore::Change::Removed>(change.value).key << '\n';
        break;
    case kvstore::Change::Tag::Cleared:
        std::cout << std::get<kvstore::Change::Cleared>(change.value).count << '\n';
        break;
}
```

## Objects and lifetime

```cpp
{
    kvstore::Store store = kvstore::Store::open("/tmp/data");
    store.put("greeting", {'h', 'i'}, kvstore::EntryKind::Volatile, std::nullopt);
    std::cout << store.get("greeting").version << '\n';  // 1
}   // the destructor releases the store
```

An interface class holds one strong reference to a reference-counted producer
object:

- The destructor releases the reference with `_destroy`; copying takes a new
  one with `_clone`, so copies share the object; moving transfers it.
- The constructor named `new` becomes a C++ constructor (`explicit` when it
  takes arguments); any other constructor becomes a static factory
  (`Store::open(path)`). Nothing converts implicitly into an object, and
  adopting a raw pointer requires the `adopt` tag.
- A parameter borrows the caller's reference for the call. A returned
  object, an async result, an iterator element, and an object argument
  handed to a callback are adopted.
- An object inside a record, list, map, or optional crosses as a token created with
  `_clone`, so a record can be copied and destroyed freely.
- `==` and `!=` compare identity: two wrappers are equal when they share one
  producer object. `handle()` borrows the C pointer; `clone_handle()` returns a
  new reference the caller owns.

The C++ object model makes lifetimes the caller's responsibility: a wrapper
must outlive the calls made through it, and destroying a wrapper on one
thread while another thread calls through it is a data race, as for any C++
object. A moved-from wrapper holds null, and calling a method on it throws an
`Error` with code -3. Passed as an optional argument, it counts as none.

If an object keeps a callback that holds a copy of the same object, neither is
ever released. Remove the callback when you're done with it, as in
`store.set_policy(nullptr)`.

## Errors

Every exception the library throws derives from `{namespace}::Error`, which
derives from `std::runtime_error` and carries `code()`:

```cpp
try {
    store.get("missing");
} catch (const kvstore::KeyNotFoundError& e) {
    std::cerr << e.what() << " (" << e.key << ")\n";
} catch (const kvstore::KvError& e) {
    // Any other KvError code, known or not.
} catch (const kvstore::Error& e) {
    // A runtime failure (e.code() < 0).
}
```

Which class a failed call throws depends on what it declares:

- `throws: SomeDomain`: the code's class. Each error domain is a class
  (`KvError : Error`) with one subclass per code
  (`KeyNotFoundError : KvError`), whose payload fields are public members
  (`e.key`). The names come from the [shared naming
  rule](/reference/naming/#errors), which leaves exactly one `Error` suffix
  (the `KitchenErrors` domain is `KitchenError`). Domains are open: a positive
  code these bindings don't know (a newer library added it) throws the domain
  class itself, with its code and message. Each call throws only its own
  domain's classes, so two domains can reuse a code value.
- `throws: any`: a failure throws `Error` itself, with code -1 and the
  producer's message.
- Nothing declared: the call can still fail, but only through a bug, in the library or in
  an argument that the library rejected (such as text that isn't valid UTF-8). So it
  follows the [trap policy](/guides/errors-and-memory/#the-trap-policy) and throws
  `InternalError` (an `Error`) with the runtime code and message.

Runtime codes and the wrapper's own checks follow these rules:

- On a call that declares errors, a runtime code throws the root `Error` with that code:
  -2 for a producer panic, -3 for a marshalling failure, and -4 for a callback
  implementation that failed. A Rust producer reports a failed callback as -1 or one of
  its own codes instead.
- Whatever the call declares, -5 throws `Cancelled`.
- A value buffer the wrapper can't decode throws `InternalError` with code -3.
- An empty `std::shared_ptr` passed for a required callback interface throws
  `Error` with code -3, before the call.
- A library that doesn't match the headers throws `LoadError`.

Wrappers are never `noexcept`.

Error messages cross the ABI as a pointer and a length, but `what()` returns a C
string, so a message that contains a NUL looks cut off there. An empty message is
`""`. The wrapper releases a failed
call's message and payload once it has built the exception.

## Async and cancellation

An async function returns `std::future<T>`, settled from a producer thread.
A `cancellable` function also takes a trailing `const CancelToken&`:

```cpp
std::future<uint32_t> compact(
    uint32_t pause_ms, const CancelToken& cancel_token = CancelToken::none()) const;
```

`CancelToken` is a move-only RAII wrapper over the native token. Pass one
token to any number of calls and call `cancel()` from any thread; every call
still in flight completes with `Cancelled`. Each call takes its own native
reference, so the token can be destroyed at any time without affecting the
calls. Omitting the argument passes `CancelToken::none()`, which never
cancels.

```cpp
kvstore::CancelToken token;
std::future<uint32_t> pending = store.compact(60000, token);
token.cancel();
try {
    (void)pending.get();
} catch (const kvstore::Cancelled&) {
    // The runtime dropped the work.
}
```

An async result crosses like a return of its type: an optional scalar as its
`{p}_opt_*` struct, a typed array as a run. `std::future` has no
cancellation of its own, so destroying a future doesn't cancel the call;
cancel its token instead.

## Callback interfaces

A callback interface is an abstract class with one pure virtual method per
IDL method:

```cpp
class Policy {
public:
    virtual ~Policy() = default;

    virtual std::optional<int64_t> ttl_for(
        std::string_view key, std::optional<int64_t> requested) = 0;
    virtual Entry admit(const Entry& entry) = 0;
    virtual Store route(std::string_view key, Store home) = 0;
};
```

Pass an implementation as a `std::shared_ptr`. For an optional callback
parameter (`Loader?`), an empty `std::shared_ptr` or `nullptr` means none. The
producer may call methods, and release the implementation, from any thread, so
implementations must be thread-safe.

Arguments follow the parameter rules seen from your side:

- A string is a `std::string_view`, valid only for the call.
- Bytes, a typed array, or a buffered value arrives by const reference to a
  copy.
- An optional scalar arrives as `std::optional<T>`.
- An object arrives by value, as a wrapper you own.

A method may return any type but an iterator or a callback interface. A scalar
is returned as is, and an optional scalar as its `{p}_opt_*` struct. An object
(`Store`, `std::optional<Store>`) hands the producer a fresh reference. A
string, bytes, typed array, or buffered value is copied into a run allocated
with `{p}_alloc`, which the producer adopts. The producer refuses a null
reference for a required object (from a moved-from wrapper), or a value it
can't decode, with -3.

Each method reports an exception according to what it declares, and nothing
unwinds through the C frame:

- `throws: SomeDomain`: throw the domain's class or one of its codes'
  classes. The code, the message (`what()`), and the code's fields reach the
  producer, which decodes them into its own error type. (For a code with
  fields, throw the code's class, because the domain's can't carry them.) Any other
  exception is a plain failure (code -1 with its `what()`).
- `throws: any`: any exception is a failure, code -1 with its `what()`.
- Nothing declared: any exception is a callback failure, -4.

```cpp
using namespace kvstore;

class NoSecrets : public Policy {
public:
    std::optional<int64_t> ttl_for(
        std::string_view, std::optional<int64_t> requested) override {
        return requested;
    }
    Entry admit(const Entry& entry) override {
        if (entry.key == "secret") {
            throw RejectedError("not stored", entry.key, "no secrets");
        }
        return entry;
    }
    Store route(std::string_view, Store home) override { return home; }
};

store.set_policy(std::make_shared<NoSecrets>());
try {
    store.put("secret", {'x'}, EntryKind::Volatile, std::nullopt);
} catch (const RejectedError& e) {
    std::cerr << e.key << ": " << e.reason << '\n';  // secret: no secrets
}
```

Whether the original call then fails is the producer's decision. A Rust
producer that propagates a typed failure with `?` makes the call throw the
same `RejectedError`, with the message the producer renders for it; the
kvstore sample turns any other failure of a `Policy`, `Loader`, or `Scorer` into
`CallbackFailedError` carrying your exception's message, and unsubscribes a
failed `Listener` without a message.

Under the hood, the wrapper passes a `{p}_{Cb}` struct: a boxed copy of your pointer as
the context, and a static vtable, the table of functions the producer calls (from
`detail::Callbacks<Policy>`). When the producer releases the implementation, the vtable's
`free` deletes the box, which runs your destructor if nothing else holds the
implementation. Vtables are open: a library that later appends a method still accepts your
implementation, and the library's calls to that method fail with -4.

## Iterators

An `iter<T>` function returns `Range<T>`, a lazy, single-pass, move-only
range:

```cpp
for (const std::string& key : store.keys(std::nullopt)) {
    // One producer call per step.
}
```

Each step pulls one element; an element crosses like a return of its type,
so `iter<i64?>` yields `std::optional<int64_t>` (an absent element isn't the
end) and `iter<[i32]>` yields `std::vector<int32_t>`. The range releases the
producer iterator exactly once: when it's exhausted, when a step throws, on
`close()`, or from the destructor, so abandoning a loop early leaks nothing.
`next()` returns `std::optional<T>` for manual iteration. The iterator type
models an input iterator with a sentinel end, so under C++20 a `Range<T>` is
a `std::ranges::input_range`.

## Packaging

`weaveffi package` writes `cpp/{library}-{version}-cpp.tar.gz`, with both
headers under `include/`, each desktop platform's library under
`lib/<platform>/`, a README, and a `CMakeLists.txt` that links the host's
library into `{library}::cpp`. The packaged build ignores `{P}_LIBRARY`. See
[Packaging](/guides/packaging/).

## Known limitations

- A callback that throws its domain's class with code 0 is reported as a success ([issue
  155](https://github.com/weavefoundry/weaveffi/issues/155)).
- Exceptions not derived from `std::exception` are reported to the
  producer with a generic message.
- A callback interface must be a `std::shared_ptr` to a subclass; there's
  no lambda overload.
- Ranges are single-pass input ranges; copy them into a `std::vector` for
  random access.
- A typed array argument is a `const std::vector<T>&`; C++17 has no
  `std::span`, so other contiguous storage must be copied into a vector first.
- Some names don't compile:
  - a type named like one the header declares or uses: `Error`, `LoadError`,
    `InternalError`, `Cancelled`, `Range`, `CancelToken`, `Handle`, `Callbacks`,
    `Errors`, `std`, and a few less likely ones ([issue
    69](https://github.com/weavefoundry/weaveffi/issues/69));
  - an error code named `Internal`, `Load`, `Error`, or `Exception`, one that
    matches its domain (`Io` in `IoError`) or another type (`Parse` beside a record
    `ParseError`), and a field or method named `errno` ([issue
    143](https://github.com/weavefoundry/weaveffi/issues/143));
  - a rich enum's variant named `value` or `tag` ([issue
    86](https://github.com/weavefoundry/weaveffi/issues/86)).
