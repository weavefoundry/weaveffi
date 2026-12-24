---
title: "Writing a Producer in C or C++"
description: "Implement a WeaveFFI API in C or C++: records, typed errors, objects, callbacks, iterators, async functions, and what a producer owes its consumers."
---

A producer can be written in any language that exports C symbols. In Rust, the
[attributes](/guides/producer-macro/) write the C ABI for you. In C, C++, Zig,
or anything else, you write an [IDL](/reference/idl/), generate a header from
it, and implement what the header declares. This guide covers the parts that
take care: who owns each value, and what the consumer is promised. If you don't
write C or C++, also read [Other languages](#other-languages).

If you haven't built a producer yet, start with [Getting
Started](/getting-started/#implementing-an-idl-in-c), which walks through the smallest
one in C, from the IDL to a call from Python.

If you already have a library, WeaveFFI doesn't read its headers or bind its
functions as they are. Describe the API you want in an IDL, implement each
function in the generated header as a short wrapper that calls your library, and
compile the wrappers and the library into one shared library. For C++, read
about the rules here, then see
[Wrapping a C++ library](#wrapping-a-c-library).

The C examples on this page are regions of
[`examples/idl/notebook`](https://github.com/weavefoundry/weaveffi/tree/main/examples/idl/notebook),
a small notebook written in C with POSIX threads. The conformance harness
builds it with the address and undefined-behavior sanitizers and calls every
function. The examples follow the topics rather than the order of the file, so to
build the notebook, copy
[`notebook.c`](https://github.com/weavefoundry/weaveffi/blob/main/examples/idl/notebook/notebook.c)
instead of joining them.

Each library also needs about 80 lines of runtime functions, which [you can
copy](#the-runtime-surface).

## The API

The notebook uses one of each feature: a record, an error domain, a callback
interface, an iterator, and a cancellable async function.

```yaml
{{#include ../../../examples/idl/notebook/notebook.yml}}
```

Save it as `notebook.yml`, and generate the headers into `bindings/c`:

```bash
weaveffi generate notebook.yml --target c
```

`notebook.h` declares the functions to implement, and `notebook_buffer.h`
declares a C struct for each record and the functions that encode and decode it.
The source file starts by including them:

```c
{{#include ../../../examples/idl/notebook/notebook.c:setup}}
```

In C names on this page, `{p}` stands for the library's prefix, here `notebook`, and
`{P}` for the prefix uppercased. `{I}` stands for an interface's name, and `T` for a
type's C name, such as `notebook_Note`.

Define `{P}_BUILD` before the first include, and expand `{P}_DEFINE_CONTRACT` in exactly
one source file.

## Reporting success and failure

A synchronous function writes `out_err` on every call. The consumer may pass
uninitialized memory, so never read it first. In the example, `succeed` and
`fail` cover the two cases, with `notebook_error_set` from [the runtime
surface](#the-runtime-surface):

```c
{{#include ../../../examples/idl/notebook/notebook.c:helpers}}
```

After a failure, return the zero value: `0`, `false`, `NULL`, the empty run, or
an absent optional. Use a positive code only when the function declares that
error domain. A function with `throws: any` fails with `-1`. Report a value you
can't accept as `-3`, a failed callback as `-4`, and an unexpected failure, such as
running out of memory, as `-2` (see [Error codes](/reference/abi/#error-codes)).

A code with fields carries them as an encoded payload. `get` fails this way:

```c
{{#include ../../../examples/idl/notebook/notebook.c:get}}
```

## Records and other buffered values

A record, rich enum, list, or map arrives as a run that the caller still owns,
and leaves as a run that the consumer frees:

```c
{{#include ../../../examples/idl/notebook/notebook.c:records}}
```

- **Decode a parameter with `T_decode`.** `T_take` also frees the run, which is
  right for a consumer reading a return and wrong for a producer reading an
  argument.
- **Copy a result into a run from `{p}_alloc`.** The writer's memory belongs to
  the writer, so don't return `{p}_writer_run(&w)` itself.
- **Free what you decoded** with `T_free`, even when the call fails later.

### What to check yourself

The generated decoder rejects truncated and malformed buffers, and strings that
aren't UTF-8. A producer must also reject the following with `-3`:

- an enum value the IDL doesn't declare, whether it's a parameter or inside a
  buffer;
- a map with a repeated key;
- a `string` parameter that isn't UTF-8 (check it with `{p}_reader_utf8`);
- an optional's `has`, or the `value` of a `bool?`, whose byte isn't `0` or `1` (copy the
  byte out with `memcpy`, because reading it as a C `bool` is undefined behavior);
- a run with a null pointer and a non-zero length;
- a typed array whose length isn't a multiple of the element size, or whose
  pointer isn't aligned for the element.

You can't check a plain `bool` parameter, or a `bool` that a callback returns, because an
optimizing compiler removes the check.

When one of these checks fails after a successful decode, free the decoded value
before you return.

## Objects

An interface is an opaque struct with a reference count. `_clone` adds a
reference and returns the same pointer, and `_destroy` frees the object with the
last one:

```c
{{#include ../../../examples/idl/notebook/notebook.c:object}}
```

Consumers may call an object's methods from any thread, so guard its state.
Methods take `const {p}_{I}*`, which means "borrowed," not "immutable." To keep
an object you were passed, take your own reference with `_clone`.

### Objects inside records

A record can hold an object, and so can a list, a map, or a rich enum. Its
encoded run then carries a reference to the object, which goes to whoever
decodes the run. The generated helpers do the counting: `T_write` takes a new
reference for each object it writes, `T_decode` adopts those references, and
`T_free` releases them. That works only if every run is decoded exactly once:

- **Decode and free every argument,** even when the call fails for another
  reason, such as a null `self`.
- **Encode a new run for each reader.** If you pass an argument's run on to a
  callback, the callback adopts references you've already adopted, and the
  object is freed too early.
- **Don't discard an encoded run.** Check that somebody wants a result before
  you encode it.
- **Decode a run that a callback returns** with `T_take`, and release the value
  with `T_free`. `{p}_run_free` alone leaks the objects.

The notebook's records hold no objects, but its code follows these rules, so you
can copy it for records that do.

## Callback interfaces

A callback argument is a context pointer and a vtable. It belongs to you from
the moment you accept it, and you call its `free` exactly once, when you're done
with it:

```c
{{#include ../../../examples/idl/notebook/notebook.c:review_with}}
```

If the vtable is shorter than its header, reject it with `-3` and don't call
`free`. In every other failure, such as a null `self`, release the callback
before you return.

Before each call, check that the consumer's vtable has the method and that
you're on a thread it allows:

```c
{{#include ../../../examples/idl/notebook/notebook.c:callback}}
```

- **Pass a cleared error,** and clear it again after a failure.
- **If you append a method later, don't fail when it's missing.** Skip it or use a
  default. Otherwise your function fails for everyone with [an older
  package](/guides/packaging/#change-a-published-api).
- **Pass an object with `_clone`.** An object argument moves one reference to the
  consumer.
- **Adopt what the method returns,** even when it failed. Release a returned object
  with `_destroy`, and a returned run with `{p}_run_free`, or with `T_take` and `T_free`
  if it can hold objects.
- **Check what the method returns** the way you check a parameter. A value you
  can't accept, such as an undeclared enum value, is a failure with code `-3`.
- **Recognize typed errors.** When the method declares an error domain, compare
  `err.code` with the codes you know, and decode the payload with
  `{p}_{Domain}_{Code}_payload_decode` before you clear the error. Treat an
  unknown code, or a payload that doesn't decode, as `-4`. If you report the error to
  your own caller, write its message from the decoded fields, because the one you
  received may [still have its placeholders](/reference/abi/#callback-errors).
- **Honor the thread-affine flag** for methods that return a value. Methods that
  return nothing, and `free`, may run on any thread (see [Thread-affine
  callbacks](/guides/errors-and-memory/#thread-affine-callbacks)).

Don't hold a lock while you call out, because the consumer may call back into
your library. `add` takes its own reference to the reviewer and drops the lock
first:

```c
{{#include ../../../examples/idl/notebook/notebook.c:add}}
```

## Iterators

An iterator is another opaque struct. It holds a reference to whatever it reads,
so the consumer can release the notebook while a loop is still running:

```c
{{#include ../../../examples/idl/notebook/notebook.c:iterator}}
```

`_next` returns `1` with an item, or `0` at the end and on failure. Check
`out_item` before you advance, so that a bad call doesn't lose an item. Fail with
`-3`, rather than wait, if another call is already advancing the iterator.

## Async functions

An async function returns at once and reports its result through a callback. The
consumer may release its arguments as soon as the function returns, so copy the
runs and take references to the objects and the token first:

```c
{{#include ../../../examples/idl/notebook/notebook.c:async}}
```

- **Complete exactly once,** from any thread, whatever happens. A null
  `callback` means that the consumer doesn't want the result.
- **Report every failure through the completion.** There's no `out_err`, so even
  a null `self` arrives there.
- **Allocate the error.** The consumer releases it with `{p}_error_free`, which
  frees the struct along with its message and payload.
- **Report a cancelled call as `-5`,** with the message `cancelled`.
- **Adopt a callback argument before you return,** and record the thread you were
  called on. If the callback is thread-affine, as Dart's are, its methods that
  return a value can't be called from your worker thread.

A token is reference counted too, because the consumer may destroy its reference
while the call is still running:

```c
{{#include ../../../examples/idl/notebook/notebook.c:token}}
```

This example polls the token once a millisecond. A producer with an event loop
or a condition variable can wake up as soon as the token is cancelled instead.

## The runtime surface

Every producer also exports the same few functions, whatever its API: the ABI
revision, an allocator, the error helpers, the cancel tokens shown above, and a
leak counter. You can copy these from one project to the next:

```c
{{#include ../../../examples/idl/notebook/notebook.c:runtime}}
```

Use one allocator, with an alignment of 8, for every run that changes hands. A
consumer frees your runs with `{p}_run_free`. A run that a callback returns comes
from your own `{p}_alloc`, so you free it the same way.

## Build it

Name the library after your IDL file in snake_case, so `notebook.yml` gives
`libnotebook`, and `word-list.yml` would give `libword_list`. If your `weaveffi.toml`
sets `library` under [`[package]`](/guides/config/#package), use that instead. If it sets
only `name`, use it in snake_case.

### On Linux and macOS

On Linux:

```bash
cc -shared -fPIC -I bindings/c notebook.c -lpthread \
    -Wl,-soname,libnotebook.so -o libnotebook.so
```

Without the `-soname` option, a program built with the packaged CMake project looks for
the library at its full path, and fails on another computer ([issue
166](https://github.com/weavefoundry/weaveffi/issues/166)).

On macOS, also give the library a relocatable install name. Without one, a
program that links the library finds it only when it runs from the library's own
directory:

```bash
cc -shared -fPIC -I bindings/c notebook.c \
    -install_name @rpath/libnotebook.dylib -o libnotebook.dylib
```

### On Windows

With MinGW, `-static` keeps the DLL from needing MinGW's own runtime DLLs, and
`--out-implib` writes the import library that C and C++ programs link:

```bash
gcc -shared -static -I bindings/c notebook.c "-Wl,--out-implib,notebook.dll.lib" -o notebook.dll
```

Visual Studio 2022 17.5 or later can build a producer too, but not this notebook, which
uses POSIX threads. The runtime functions use C11 atomics, so compile them with
`/std:c11 /experimental:c11atomics`.

### With CMake

CMake sets the soname and the install name for you:

```cmake
add_library(notebook SHARED notebook.c)
target_include_directories(notebook PRIVATE bindings/c)
find_package(Threads REQUIRED) # the notebook uses POSIX threads
target_link_libraries(notebook PRIVATE Threads::Threads)
if(WIN32) # write notebook.dll and notebook.dll.lib
  set_target_properties(notebook PROPERTIES
    PREFIX "" IMPORT_PREFIX "" IMPORT_SUFFIX ".dll.lib")
endif()
if(MINGW) # don't depend on MinGW's own DLLs
  target_link_options(notebook PRIVATE -static)
endif()
```

- **Don't set `VERSION` or `SOVERSION`** on the library you package. They put a version in
  the name that programs look for, such as `libnotebook.1.dylib`, but the C, C++, and Go
  packages contain only `libnotebook.dylib` ([issue
  187](https://github.com/weavefoundry/weaveffi/issues/187)).
- **On macOS, configure with `-DCMAKE_OSX_DEPLOYMENT_TARGET=11.0`,** or with your `[build]
  macos_deployment_target`. The Python wheel's name promises that version, and `package`
  doesn't check the library. (A plain `set` in `CMakeLists.txt` can have no effect.)

## Test it

Test the library from a C program first, without any bindings, so that a sanitizer
watches both sides.
[`check.c`](https://github.com/weavefoundry/weaveffi/blob/main/examples/idl/notebook/check.c)
does that for the notebook. Compile the test and the library together:

```bash
cc -g -fsanitize=address,undefined -I bindings/c notebook.c check.c -lpthread -o check
./check
```

On Linux, this also reports leaks when the program exits. On macOS, build without the
sanitizers and run `leaks --atExit -- ./check`. The runtime functions above don't count
objects, so `notebook_debug_live` returns `0` even if something leaks.

## Ship it

Put each platform's build in a directory named after the platform, such as
`prebuilt/linux-x64/`, and pass their parent to `weaveffi package --binaries` (see
[Packaging](/guides/packaging/#package)). Two targets need another file beside
the shared library:

- Swift needs a static library, `libnotebook.a`, for each Apple platform.
- C and C++ consumers on Windows need the import library, which must be named
  `notebook.dll.lib`. If it's missing or has another name, `package` leaves it out without
  a warning ([issue 102](https://github.com/weavefoundry/weaveffi/issues/102)).

## Change the API

Edit the IDL, generate the headers again, and read `git diff bindings/c`. The header has a
comment for each declaration, such as `Notebook.get: method get(u64) -> Note`, so the diff
shows which C functions to edit, even where the prototype stays the same. [Change a
published API](/guides/packaging/#change-a-published-api) says which changes break
packages you've already released.

The load-time check compares the bindings with your header, not with your code. The
compiler reports most of what you forget, but it and the check can both miss these
mistakes:

- **A type that looks the same in C.** A string, bytes, a list, a map, and a record all
  cross as a `notebook_run`. If you change one to another, or make one optional, your old
  code still compiles, but consumers get an error or garbage.
- **A function you didn't write or rename.** The library still links. To find it, generate
  the Python bindings too, and import them. They look up every function in your API as they
  load, and the error names the missing one. (On macOS, use `libnotebook.dylib`.)

  ```bash
  NOTEBOOK_LIBRARY=$PWD/libnotebook.so PYTHONPATH=bindings/python \
      python3 -c "import notebook"
  ```

  They skip runtime functions that they don't use, such as the cancel tokens when nothing
  is async. Other languages need those, so copy the whole [runtime
  surface](#the-runtime-surface).

- **A new field you didn't set.** In C, a struct filled with `{.id = id}` leaves the
  others zero or empty without a warning. Search for each place that fills the struct.
- **Values you write one by one** with `notebook_writer_put_*`, in the wrong order or with
  one missing. Consumers get an error or garbage. Use the struct's `_write` function where
  there is one, because it knows the order.

## Wrapping a C++ library

To expose an existing C++ library, implement the header with the classes you
already have; it compiles as C++ too. This section uses a second example,
[`examples/idl/wordlist`](https://github.com/weavefoundry/weaveffi/tree/main/examples/idl/wordlist),
which exposes this class:

```cpp
{{#include ../../../examples/idl/wordlist/wordlist.cpp:class}}
```

The IDL describes only what consumers should see. It turns the class's exception
into an error domain:

```yaml
{{#include ../../../examples/idl/wordlist/wordlist.yml}}
```

Save it as `wordlist.yml`, and generate the headers into `bindings/c`:

```bash
weaveffi generate wordlist.yml --target c
```

The code that follows, up to the runtime functions, is one file, `wordlist.cpp`, which
starts with the class above.

### Turn exceptions into errors

**Never let an exception leave an exported function.** The caller is C code, or
another language, so an uncaught exception ends the process or does worse. Run the
body of every function that can throw through one wrapper that turns exceptions
into errors:

```cpp
{{#include ../../../examples/idl/wordlist/wordlist.cpp:guarded}}
```

A `Failure` carries the code to report, and any other exception is `-2`, as a
Rust panic is. `noexcept` stops the process if one still escapes. For a code with fields,
add the encoded payload to `Failure`, and pass it to `{p}_error_set_payload` after `fail`.

### Hold the class in an object

Define the opaque struct to hold the class, its reference count, and a lock if
the class isn't safe to use from several threads:

```cpp
{{#include ../../../examples/idl/wordlist/wordlist.cpp:object}}
```

### Write the methods

Two helpers convert strings. Each throws on failure, which the wrapper reports.
(`wordlist_reader_utf8` comes from `wordlist_buffer.h`, which is generated only
for an API that passes value buffers, as `words` does.)

```cpp
{{#include ../../../examples/idl/wordlist/wordlist.cpp:values}}
```

Each method is then a few lines. `add` is the only one that declares `WordError`,
so it translates the class's exception itself. If the wrapper did that for every
function, an unrelated `std::invalid_argument` could report a domain code from a
function that has no `throws`, which [the ABI
forbids](/reference/abi/#errors-by-throws).

```cpp
{{#include ../../../examples/idl/wordlist/wordlist.cpp:methods}}
```

### Rules for C++ methods

When you write your own, also follow these rules:

- **Copy in and out.** Don't keep a pointer into an argument, or return one into a
  `std::string` or `std::vector`.
- **Match the header's signatures exactly.** C++ treats a function whose
  parameters differ as an overload with a mangled name. The library still links,
  but without the symbol the bindings need. To get a warning, compile with
  `-Wmissing-prototypes` (Clang) or `-Wmissing-declarations` (GCC).
- **Free what the generated helpers allocate** with a destructor, as `Writer`
  does, so an exception can't leak it. For a decoded record, derive a struct from the
  generated one, and call its `_free` function in the destructor.
- **Take ownership before anything can throw.** If a function takes a callback, or
  a buffer that holds objects, put it in an object with a destructor before you
  call `borrow` or check another argument. Otherwise a null `self` or a malformed
  argument leaks it. If there are two, own both before you throw.
- **Return the same struct for the same object.** Two structs that share one
  `std::shared_ptr` compare as different objects in the bindings. If your users will
  compare them, keep the first struct, return its `_clone` each time, and `_destroy` it
  when the object that keeps it goes away.
- **Keep a cancel token through a function in `runtime.c`,** the file in the next
  section. Only that file defines the token's struct, so add a function to it that
  increments `refs` if the token isn't null. Declare the function `extern "C"` in your C++
  file, and call it there.

### Add the runtime functions

[The runtime surface](#the-runtime-surface) relies on C's implicit `void*`
conversions and atomics, so keep it in a C file of its own. This is the whole
file for the word list. In your project, replace the prefix:

<details>
<summary><code>runtime.c</code></summary>

```c
{{#include ../../../examples/idl/wordlist/runtime.c}}
```

</details>

### Build the C++ library

Compile `runtime.c` with the C compiler, and link everything with the C++ one. On Linux:

```bash
cc -c -fPIC -fvisibility=hidden -I bindings/c runtime.c
c++ -std=c++17 -shared -fPIC -fvisibility=hidden -I bindings/c \
    wordlist.cpp runtime.o -Wl,-soname,libwordlist.so -o libwordlist.so
```

On macOS, change the output and add an install name:

```bash
cc -c -fPIC -fvisibility=hidden -I bindings/c runtime.c
c++ -std=c++17 -shared -fPIC -fvisibility=hidden -I bindings/c \
    wordlist.cpp runtime.o \
    -install_name @rpath/libwordlist.dylib -o libwordlist.dylib
```

On Windows with MinGW, build `wordlist.dll` the same way without `-fPIC` and the soname,
and add `-static` and `"-Wl,--out-implib,wordlist.dll.lib"` as [above](#on-windows).
(PowerShell needs the quotes.)

`-fvisibility=hidden` keeps your class out of the library's exported symbols. The
header marks its own functions as exported.

With CMake, use the [recipe above](#with-cmake) with both source files, and set the
target's `C_VISIBILITY_PRESET` and `CXX_VISIBILITY_PRESET` properties to `hidden`.

## Other languages

You can use any language that exports functions with exact C names and links with C code.
WeaveFFI's own tests cover only Rust, C, and C++. Besides the rules above:

- **Keep the runtime functions in C.** Copy
  [`runtime.c`](https://github.com/weavefoundry/weaveffi/blob/main/examples/idl/wordlist/runtime.c),
  replace `wordlist` and `WORDLIST` with your prefix, and add a last line with
  `{P}_DEFINE_CONTRACT`, which only a C compiler can expand.
- **Add small C functions for what your language can't do,** such as passing a struct by
  value or calling a callback's function pointer.
- **Return only memory that C allocated.** If your language moves or collects its objects,
  return a C struct that holds a reference count and a handle to the object.
- **Catch every panic or exception** in the exported function, and report it as `-2`.

### Go

This is the `greeter` library from [Getting
Started](/getting-started/#implementing-an-idl-in-c) in Go. Save it as `greeter.go` beside
`runtime.c`. To stay short, it doesn't recover from panics, or check that `name` is UTF-8:

```go
package main

/*
#cgo CFLAGS: -I${SRCDIR}/bindings/c
#include <string.h>
#include "greeter.h"

static inline void succeed(greeter_error* e) { memset(e, 0, sizeof *e); }
*/
import "C"

import "unsafe"

func main() {} // required, but never called

//export greeter_add
func greeter_add(a, b C.int32_t, outErr *C.greeter_error) C.int32_t {
	C.succeed(outErr)
	return a + b
}

//export greeter_greet
func greeter_greet(name C.greeter_run, outErr *C.greeter_error) C.greeter_run {
	C.succeed(outErr)
	text := "Hello, " + unsafe.String((*byte)(name.ptr), int(name.len)) + "!"
	out := C.greeter_alloc(C.size_t(len(text)))
	copy(unsafe.Slice((*byte)(out), len(text)), text)
	return C.greeter_run{ptr: (*C.uint8_t)(out), len: C.size_t(len(text))}
}
```

Build it like this on macOS. On Linux, change the flag to `-Wl,-soname,libgreeter.so`
and the output to `libgreeter.so`:

```bash
go mod init greeter
go build -buildmode=c-shared \
    -ldflags '-extldflags=-Wl,-install_name,@rpath/libgreeter.dylib' -o libgreeter.dylib
```

For a larger API in Go:

- **Clear `out_err` in C,** as `succeed` does, and write an iterator's `out_item` there
  too. If Go stores a pointer over uninitialized memory, the process can stop with "found
  bad pointer in Go heap".
- **Give a `const` type a name in C,** as in
  `typedef const notebook_Notebook const_Notebook;`, and declare `self *C.const_Notebook`.
  Otherwise, cgo reports "conflicting types".
- **Hold each object with a `cgo.Handle`** in the C struct, and delete it with the last
  reference.
- **Don't call the library in a forked process,** because the call can hang. In Python,
  use the `spawn` start method of `multiprocessing`.
- **Set `[build] macos_deployment_target` to a version that your Go supports,** such as
  `13.0` for Go 1.27, and set `MACOSX_DEPLOYMENT_TARGET` to the same when you build.

### Swift

In Swift (tested with 6.4), compile with `-import-objc-header bindings/c/greeter.h`, link
`runtime.o`, and mark each function `@c @implementation public`. The compiler then checks
it against the header. An object can be an `Unmanaged` reference, without a C struct. Set
the macOS version with `-target`, because `swiftc` ignores `MACOSX_DEPLOYMENT_TARGET`.

## Checklist

What a consumer relies on, whichever language the producer is written in:

- Every function, contract function, and runtime function in the header is
  exported. A shared library links even if you forgot one, so [check for
  it](#change-the-api).
- `out_err` is written on every call and never read.
- Parameters are borrowed: never freed, and copied if they're kept.
- Everything returned comes from one 8-aligned allocator.
- Each run that holds objects is decoded exactly once.
- Invalid input fails with `-3` instead of crashing.
- Objects are reference counted and safe to call from any thread.
- Each accepted callback's `free` runs exactly once, even when the call that
  passed it fails.
- Vtables are checked for size, a null entry, and thread affinity before
  each method call.
- No lock is held while calling a callback or a completion.
- No C++ exception leaves an exported function.
- Each async call completes exactly once, and takes what it needs before it
  returns.

The [C ABI Contract](/reference/abi/) is the normative version of these rules.

## See also

- [Errors and Memory](/guides/errors-and-memory/): ownership of every value, in
  every position.
- [C](/generators/c/): the generated headers from the consumer's side.
- [Value Buffers](/reference/value-buffers/): the encoding, for producers in
  languages that can't use the C header's helpers.
