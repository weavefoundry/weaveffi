---
title: "Writing a Producer in C"
description: "Implement a WeaveFFI API in C: records, typed errors, objects, callbacks, iterators, async functions, and a checklist of what a producer owes its consumers."
---

A producer can be written in any language that exports C symbols. In Rust, the
[attributes](/guides/producer-macro/) write the C ABI for you. In C, C++, Zig,
or anything else, you write an [IDL](/reference/idl/), generate a header from
it, and implement what the header declares. This guide covers the parts that
take care: who owns each value, and what the consumer is promised.

[Getting Started](/getting-started/#implementing-an-idl-in-c) walks through the
smallest C producer, from the IDL to a call from Python. Start there if you
haven't built one.

Every example on this page is a region of
[`examples/idl/notebook`](https://github.com/weavefoundry/weaveffi/tree/main/examples/idl/notebook),
a small notebook written in C with POSIX threads. The conformance harness
builds it with the address and undefined-behavior sanitizers and calls every
function.

## The API

The notebook uses one of each feature: a record, an error domain, a callback
interface, an iterator, and a cancellable async function.

```yaml
{{#include ../../../examples/idl/notebook/notebook.yml}}
```

`weaveffi generate --target c` writes two headers. `notebook.h` declares the
functions to implement, and `notebook_buffer.h` declares a C struct for each
record and the functions that encode and decode it.

```c
{{#include ../../../examples/idl/notebook/notebook.c:setup}}
```

Define `{P}_BUILD` before the first include, and expand
`{P}_DEFINE_CONTRACT` in exactly one source file.

## Reporting success and failure

A synchronous function writes `out_err` on every call. The consumer may pass
uninitialized memory, so never read it first. Two helpers cover both cases, with
`notebook_error_set` from [the runtime surface](#the-runtime-surface):

```c
{{#include ../../../examples/idl/notebook/notebook.c:helpers}}
```

After a failure, return the zero value: `0`, `false`, `NULL`, the empty run, or
an absent optional. Use a positive code only when the function declares that
error domain. Report a value you can't accept as `-3`, and a failed callback as
`-4` (see [Error codes](/reference/abi/#error-codes)).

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

### What the decoder misses

The generated decoder rejects truncated and malformed buffers, and strings that
aren't UTF-8. A producer must also reject the following with `-3`:

- an enum value the IDL doesn't declare, whether it's a parameter or inside a
  buffer;
- a map with a repeated key;
- a `string` parameter that isn't UTF-8 (check it with `{p}_reader_utf8`);
- a run with a null pointer and a non-zero length;
- a typed array whose length isn't a multiple of the element size, or whose
  pointer isn't aligned for the element.

The first two are gaps in the C decoder that
[issue 71](https://github.com/weavefoundry/weaveffi/issues/71) tracks. The Rust
runtime makes all of these checks itself.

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
- **Adopt what the method returns,** even when it failed. Release a returned run
  with `{p}_run_free` and a returned object with `_destroy`.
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

Name the library after the `library` field of the identity (`[package] name`,
unless you set it):

```bash
cc -shared -fPIC -I bindings/c notebook.c -lpthread -o libnotebook.so
```

On macOS, also give the library a relocatable install name. Without one, a
program that links the library finds it only when it runs from the library's own
directory:

```bash
cc -shared -fPIC -I bindings/c notebook.c \
    -install_name @rpath/libnotebook.dylib -o libnotebook.dylib
```

To ship it, put each platform's build in a directory named after the platform
and pass their parent to `weaveffi package --binaries` (see
[Packaging](/guides/packaging/#package)).

## Checklist

What a consumer relies on, whichever language the producer is written in:

- Every function, contract function, and runtime function in the header is
  exported.
- `out_err` is written on every call and never read.
- Parameters are borrowed: never freed, and copied if they're kept.
- Everything returned comes from one 8-aligned allocator.
- Invalid input fails with `-3` instead of crashing.
- Objects are reference counted and safe to call from any thread.
- Each accepted callback's `free` runs exactly once, even when the call that
  passed it fails.
- Vtables are checked for size, a null entry, and thread affinity before
  each method call.
- No lock is held while calling a callback or a completion.
- Each async call completes exactly once, and takes what it needs before it
  returns.

The [C ABI Contract](/reference/abi/) is the normative version of these rules.

## See also

- [Errors and Memory](/guides/errors-and-memory/): ownership of every value, in
  every position.
- [C](/generators/c/): the generated headers from the consumer's side.
- [Value Buffers](/reference/value-buffers/): the encoding, for producers in
  languages that can't use the C header's helpers.
