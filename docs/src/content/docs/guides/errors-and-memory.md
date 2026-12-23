---
title: "Errors and Memory"
description: "Ownership rules, runs, objects, callback vtables, open error domains, the trap policy, and leak checking across the C ABI."
---

This guide states who owns every value that crosses the C ABI and how failures
travel back to the caller. The generated bindings follow these rules for you;
they matter when you consume the C header directly, implement it by hand, or
audit a binding. The [C ABI contract](/reference/abi/) is the normative text.

In C names, `{p}` stands for the library's
[prefix](/reference/naming/#identity) and `{P}` for the prefix uppercased,
`{I}` for an interface's name, and `{Cb}` for a callback interface's. Most
examples use the [samples](/samples/) `kvstore` and `calculator`, whose
prefixes are their names.

## How values cross

Every value crosses as exactly one C value, chosen by its family, in every
position: a parameter, a return, an async result, an iterator item, and a
callback method's argument and return.

| Family | IDL types | C value |
|--------|-----------|---------|
| Direct | integers, `f32`, `f64`, `bool`, C-style enums | the scalar (an enum is an `int32_t`) |
| OptDirect | `T?` of a Direct type | `{p}_opt_{prim}` (`{bool has; T value;}`) |
| Run | `string`, `bytes`, typed arrays (`[i8]` ... `[f64]`), and every record, rich enum, other optional, list, and map | `{p}_run` (`{const uint8_t* ptr; size_t len;}`) |
| Object | interfaces, `I?` | `const {p}_{I}*` as a parameter, `{p}_{I}*` elsewhere |
| Callback | callback interfaces (parameters only) | `{p}_{Cb}` (`{void* ctx; const vtable*}`) |

### Ownership by position

Who owns a value depends on its family and its position. Direct and OptDirect
values are always copied; for the rest:

| Position | Run | Object | Callback |
|----------|-----|--------|----------|
| Parameter | borrowed for the call | borrowed for the call | moves to the producer, which calls `free(ctx)` once |
| Return, async result, or iterator item | moves to the consumer: release with `{p}_run_free` | one strong reference moves to the consumer: release with `{p}_{I}_destroy` | never |
| Callback method's argument | borrowed for the call | one strong reference moves to the consumer | never |
| Callback method's return | allocated by the consumer with `{p}_alloc`; moves to the producer | one strong reference (a fresh `_clone`) moves to the producer | never |

*Borrowed* means the callee may read the value only until the call returns
and copies anything it keeps. Everything a producer hands back belongs to the
receiver, who releases it exactly once.

## Runs

Every string, bytes, typed array, and value buffer is a **run**: a pointer
and a length in **bytes**, passed by value. The producer owns the allocator
for every run it hands out (a return, an async result, an iterator item, an
error's message and payload), and two runtime functions manage runs:

```c
uint8_t* kvstore_alloc(size_t len);       /* a zero-filled, 8-aligned run; NULL for 0 */
void kvstore_run_free(kvstore_run run);   /* returned runs and alloc runs */
```

Every run the producer allocates has alignment 8, so a consumer can read a
returned run in place as any element type (a typed array of `double`, say)
without copying it first.

### Freeing and allocating runs

- **Freeing.** A consumer releases a returned run with `{p}_run_free`, passing
  it back exactly as it got it. Never free one with the language's own
  allocator.
- **Allocating.** A consumer calls `{p}_alloc(len)` only when it hands bytes
  *to* the producer: a callback method's string, bytes, typed array, or buffer
  return, or (on `wasm32`) an argument staged in the module's linear memory.
  The producer adopts and frees a callback's return, so that memory must come
  from `{p}_alloc`.
- **Errors.** An error's message and payload are released with the error
  (`{p}_error_clear` or `{p}_error_free`), never with `{p}_run_free`.

### The empty run

Null with length `0` is the empty run everywhere: `{p}_alloc(0)` returns null,
and freeing the empty run is a no-op. A null pointer with a non-zero length is
malformed.

## Strings, bytes, and typed arrays

A `string` is UTF-8 and never NUL-terminated, so an interior NUL survives the
trip. A string that isn't valid UTF-8, or a run with a null pointer and a
non-zero length, fails the call with the marshalling code `-3`.

```c
/* The calculator sample's `greet(name: string) -> string`. */
calculator_error err;
calculator_run name = {(const uint8_t*)"Ada", 3};
calculator_run text = calculator_greet(name, &err);
if (err.code == 0) {
    printf("%.*s\n", (int)text.len, (const char*)text.ptr);
    calculator_run_free(text);
}
```

### Typed arrays

A list of `i8`, `i16`, `i32`, `i64`, `u16`, `u32`, `u64`, `f32`, or `f64` is
a **typed array**: a run of the packed native elements. Its `len` still
counts bytes (a multiple of the element size), and its pointer must be
aligned for the element; a ragged or misaligned array fails with `-3`.
`[u8]` is `bytes`, and `[bool]` is a value buffer, because its bytes must
be checked.

```c
/* calculator's `running_total(values: [i32]) -> [i32]`. */
const int32_t xs[] = {1, 2, 3};
calculator_run in = {(const uint8_t*)xs, sizeof xs};
calculator_run out = calculator_running_total(in, &err);
const int32_t* totals = (const int32_t*)out.ptr;   /* {1, 3, 6}: out.len / 4 elements */
calculator_run_free(out);
```

## Optional scalars

An optional integer, float, `bool`, or C-style enum (`i64?`, `Kind?`) is a
`{p}_opt_{prim}` struct, `{bool has; T value;}`, passed and returned by
value; an optional enum is a `{p}_opt_i32`. `value` is `0` when `has` is
false, and a present value is still range-checked, so an undeclared enum
value fails with `-3`. Nothing is allocated, so nothing is freed.

```c
/* kvstore's `Store.expires_at(key: string) -> i64?`. */
kvstore_opt_i64 at = kvstore_Store_expires_at(store, key, &err);
if (err.code != 0) {
    kvstore_error_clear(&err);                          /* failed */
} else if (at.has) {
    printf("expires at %lld\n", (long long)at.value);
}                                                       /* else: no expiry */
```

## Value buffers

Records, rich enums, the remaining optionals (all but `Interface?`), lists, and
maps cross as one serialized [value buffer](/reference/value-buffers/) in a
run, however deep the nesting:

- A **parameter** is a run the caller encodes and frees itself.
- A **return** is one producer allocation, which the consumer decodes and then
  releases once with `{p}_run_free`. The strings and records it decodes are
  copies, so nothing inside is freed separately.
- An **object** inside a buffer is the exception. The buffer holds it as a
  **token**: its pointer, carrying one strong reference that the reader adopts.

Inside a buffer, optional scalars and numeric lists use the buffer encoding
like every other type. In C, you don't write this encoding yourself: the generated
[`{library}_buffer.h`](/generators/c/#value-buffers-and-library_bufferh) has a
struct and conversion functions for each type.

## Objects

Interface objects are reference counted by the producer (an `Arc<T>` in a
Rust producer). Each interface has two lifecycle functions:

```c
kvstore_Store* kvstore_Store_clone(const kvstore_Store* self);  /* +1 */
void kvstore_Store_destroy(kvstore_Store* self);                /* -1 */
```

A pointer is a strong reference. `_clone` returns another reference to the
same object (the pointer value is unchanged), `_destroy` releases one, and
the object is dropped when the last reference goes. Both accept null as a
no-op.

[Ownership by position](#ownership-by-position) says when a reference moves. A
parameter is only borrowed, so the producer takes its own reference if it keeps
the object. A token inside a value buffer carries one strong reference, in either
direction, and the reader adopts it. Two consequences follow:

- A consumer that encodes an object into a buffer must call `_clone` and write
  the new pointer, never the one its wrapper holds.
- A buffer that contains objects is decoded exactly once, because each token is
  one reference.

Every generated wrapper owns exactly one reference and releases it through
the language's disposal idiom (`close()`, `Dispose()`, `deinit`, a C++
destructor, `Close()`), with a finalizer or cleaner backstop where the
runtime has one. Each binding except C++'s also keeps the wrapper alive for the
duration of every native call, so a wrapper that becomes unreachable mid-call can't
free the object under it. An in-flight async call holds its own reference.

## Callback interfaces

A callback-interface parameter is one `{p}_{Cb}` struct passed by value:
`{void* ctx; const {p}_{Cb}_vtable* vtable;}`. The consumer owns `ctx` (a
generated binding uses a key into a table that keeps the implementation alive)
and one static **vtable** per interface: a struct of function pointers whose
header records its `size`, its `flags`, and its `free` hook, followed by one
entry per method in declaration order. A null `vtable` is none (`Cb?`). From
the [macro tour](/guides/producer-macro/#callback-interfaces):

```c
typedef struct macro_tour_Listener {
    void* ctx;
    const macro_tour_Listener_vtable* vtable;
} macro_tour_Listener;
struct macro_tour_Listener_vtable {
    uint32_t size;            /* sizeof the vtable, as the consumer compiled it */
    uint32_t flags;           /* 0, or MACRO_TOUR_VTABLE_THREAD_AFFINE */
    void (*free)(void* ctx);
    bool (*approve)(void* ctx, macro_tour_run contact, macro_tour_error* out_err);
    void (*on_change)(void* ctx, macro_tour_run change, macro_tour_error* out_err);
};
```

The producer may call any entry, any number of times, from any thread
(subject to [thread affinity](#thread-affine-callbacks)), until it calls
`free(ctx)` exactly once; `free` may also run on any producer thread.

### Open vtables

A consumer generated before a method was appended passes a shorter vtable, and
the producer accepts it. Calling a method past the consumer's `size`, or one
whose entry is null, fails with `-4` and a message naming the method, without
calling anything. A vtable shorter than its header fails the call that passed
it with `-3`.

### Callback arguments and returns

- **Arguments** are lent for the call: runs must be copied or decoded before
  returning, and objects move one reference to the consumer.
- **Returns** move to the producer. A run the consumer returns is one it
  allocated with `{p}_alloc(len)`, which the producer adopts and frees, and an
  object is a fresh `_clone`.

The producer adopts whatever the method returned even when it failed, so a
consumer that fails after allocating doesn't leak. A return the producer can't
accept (text that isn't UTF-8, a null `I`, an out-of-range enum value, a
malformed buffer, a misaligned array) fails the method with `-3`.

### Thread-affine callbacks

Some runtimes can only run a value-returning callback on one thread: a Dart
callback that returns a value must run on its isolate's thread. Such a
binding sets bit 0 of the vtable's `flags`, `{P}_VTABLE_THREAD_AFFINE`. Only
the Dart target sets the flag; every other target passes `0`.

The producer records the thread that passed it such a vtable:

- A method that returns a value, called from any other thread, fails with `-4`
  and the message `callback called off its thread` without reaching the
  consumer.
- `void` methods and `free` may still run on any thread, and the binding
  forwards them to its own thread.

In a Rust producer the failure arrives as a `ForeignError` converted into the
method's error type, like any other callback failure.

## Iterators

An `iter<T>` return is an opaque pointer, such as
`kvstore_Store_KeysIterator*`, with two functions, which the generated wrappers call
for you:

- `_next(iter, &item, &err)` writes one element, which the consumer owns under
  the return rules above, and returns `1`. It returns `0` both at the end and on
  failure.
- `_destroy(iter)` is called exactly once, on exhaustion or when the consumer
  abandons the iteration early.

Check `err` after the loop, because `0` can mean either. Check it before the loop
too: if the launch failed, `iter` is `NULL`, and `_next` would overwrite the
error. `_next` checks that the item pointer is non-null before it pulls an
element, so a bad call never loses one.

One caller at a time advances an iterator. A `_next` that arrives while another
is in progress on the same iterator (from another thread, or re-entrantly from
a callback the producer's `next` calls) fails with `-3` rather than blocking.

```c
/* kvstore's `Store.keys(prefix: string?) -> iter<string>`. */
const uint8_t absent = 0;                /* a value buffer holding no value */
kvstore_run no_prefix = {&absent, 1};
kvstore_Store_KeysIterator* keys = kvstore_Store_keys(store, no_prefix, &err);
kvstore_run key;
while (err.code == 0 && kvstore_Store_KeysIterator_next(keys, &key, &err) == 1) {
    printf("%.*s\n", (int)key.len, (const char*)key.ptr);
    kvstore_run_free(key);
}
if (err.code != 0) kvstore_error_clear(&err); /* it failed, or never started */
kvstore_Store_KeysIterator_destroy(keys);
```

## Errors

### The error struct

Every synchronous function, interface member, iterator launcher, and
iterator `_next` takes a trailing `{p}_error* out_err`:

```c
typedef struct kvstore_error {
    int32_t code;                /* 0 success, >0 domain code, <0 runtime code */
    const uint8_t* message_ptr;  /* UTF-8, NOT NUL-terminated, producer-owned */
    size_t message_len;
    const uint8_t* payload_ptr;  /* the code's fields as a value buffer, or NULL */
    size_t payload_len;
} kvstore_error;
```

The call **overwrites** the slot without reading it. On success it stores a
cleared error. On failure it stores the code, message, and payload, and returns
a zero value (`0`, `false`, `NULL`, the empty run, an absent optional) that must
not be used or freed. So the caller may pass uninitialized memory, and after
reading a failure it releases the message and payload with
`{p}_error_clear(&err)`. A struct reused for many calls must be cleared after
each failure, or the message leaks.

The message is `message_len` bytes of UTF-8 at `message_ptr`, with no NUL
terminator, so print it with a length (`%.*s`) or copy it. An empty message
is a null `message_ptr` with length `0`, even when `code` is non-zero.

```c
kvstore_error err;
uint64_t n = kvstore_Store_count(store, &err);
if (err.code != 0) {
    fprintf(stderr, "count failed (%d): %.*s\n",
            err.code, (int)err.message_len, (const char*)err.message_ptr);
    kvstore_error_clear(&err);
}
```

An async completion receives a heap-boxed error instead (or `NULL` on
success), released with `{p}_error_free`, which also frees the box.
`_clone`, `_destroy`, an iterator's `_destroy`, and async launchers take no
`out_err`.

### Payloads

An error code may declare fields. When the producer raises it, the fields are
serialized into `payload_ptr`/`payload_len` in the value-buffer format, and
each binding exposes them as properties of the error it raises. A code with
no fields leaves the payload null. `{p}_error_clear` and `{p}_error_free`
release the payload with the message. A payload never carries an object (a
binding that doesn't know a code discards its payload undecoded).

### Error codes

| Code | Meaning |
|------|---------|
| `0` | success |
| `> 0` | a code of the [error domain](/reference/idl/#error-domains) the callable throws |
| `-1` | untyped: the failure of a `throws: any` callable, an async call the executor couldn't start, or, on `wasm32`, an async function that suspended with no executor |
| `-2` | the producer panicked; the message carries the panic text (except on `wasm32`) |
| `-3` | marshalling failure: the runtime couldn't accept a value (see [the list below](#marshalling-failures)) |
| `-4` | a consumer's callback-interface implementation failed, doesn't implement the method called, or was called off its thread; the message says which, and it's the consumer's own when the implementation failed |
| `-5` | cancelled: an async call's cancel token fired, or its executor dropped it (async completions only) |

Domain codes are positive, so the two ranges never collide. Code values are
unique only within a domain (the calculator sample's
`CalcError.DivisionByZero` and `ParseError.NotANumber` are both `1`), so a
binding interprets a positive code by the domain of the callable that
reported it. The C header declares each domain as a `typedef int32_t` with
its codes as constants (`kvstore_KvError_KeyNotFound = 1001`).

### Marshalling failures

Code `-3` reports a value the runtime couldn't accept:

- a null run with a non-zero length, or a null `self`, object, vtable, iterator, or
  `out_item` where one is required;
- invalid UTF-8, or a `bool` byte other than `0` or `1`;
- an out-of-range enum value or integer conversion, such as a `usize` that
  doesn't fit or a `char` that isn't one scalar;
- a ragged or misaligned typed array;
- a malformed value buffer, including a map with a repeated key;
- an input that a custom type's `lift` rejects;
- an incomplete vtable header;
- an iterator advanced concurrently.

### Domain errors and the trap channel

Every callable has one error strategy, and every target applies it the same
way:

- **Domain** (`throws: KvError`). A positive code is a typed domain error:
  an exception subclass, a Swift `Error` case, a Go `error` value, carrying
  the code, the producer's message, and the payload fields as properties.
  Domains are open: a positive code the binding wasn't generated with
  (the producer gained a code since) surfaces as the domain's base error
  type with the code and message preserved, and its payload is discarded
  undecoded. A negative code surfaces as the package's root error type with
  that code.
- **Untyped** (`throws: any`). Failure is `-1` with a message, and surfaces
  as the package's root error type carrying the message. There's no code to
  match on. Negative runtime codes surface the same way.
- **Trap** (no `throws`). The function can't report an error, so any
  non-zero code is a bug, and the binding traps on it (see
  [the trap policy](#the-trap-policy)). It never dresses the code up as a
  domain error.

Under every strategy, `-5` on an async call surfaces as a cancellation error, the
language's own or the package's (see [Async and
Cancellation](/guides/async/#per-target-surface)). The exception
is a Swift function that isn't marked `throws`: if the library drops its call, [the
process stops](/generators/swift/#async-and-cancellation).

[Naming](/reference/naming/#errors) says what each target calls its error types.

The message a consumer sees at run time is the producer's own. In a Rust
producer that's the error's `Display` output, generated from the variant's
`#[weaveffi(message = "...")]` template or doc comment. The code's `message:`
in the IDL is only the documented default, which generated docs and
consumer-side constructors use.

### The trap policy

When a function that declares no errors fails anyway, that's a producer bug: it
panicked, it couldn't convert an argument, or it let a callback's failure
through. Every binding traps, which means it reports the failure as a bug, with
the runtime code and the producer's message to help you diagnose it:

- In **C**, the caller reads `err.code` itself.
- **Swift**, which has no unchecked errors, stops with `fatalError`.
- **Go** panics, except in an async function, which returns the error.
- **Python, Kotlin, .NET, and Dart** throw a type that catching the library's root
  error doesn't catch.
- **C++ and Ruby** throw a subclass of the root error, so catching the root error
  catches it too.
- **Node.js and WebAssembly** throw the root error itself, as they do for a
  `throws: any` function.

### Load-time checks

Before the first call, every binding except C's checks the library's ABI revision
and the [contract](/reference/abi/#load-time-checks) of every declaration it was
generated with. A failed check is a **catchable** error, so an application can
report a stale or mismatched library and carry on:

- **Where loading can fail**, it's the language's load or import error.
- **In Swift and Go**, where it can't, it's a check function. Call it at
  startup: without it, the first call into a mismatched library stops a Swift
  process and panics in Go.
- **In C++**, the first call throws `LoadError`. To check at startup, call
  `check_library()`.
- **In C**, the consumer compares `{p}_abi_version()` with `{P}_ABI_VERSION`
  and calls `{p}_contract_check()` itself, as [Getting
  Started](/getting-started/#call-it-from-c) shows.

The message names the declaration that's missing or changed ("`Store.get`
changed since these bindings were generated"). Declarations the library has
and the bindings don't are fine.

C, C++, Swift, and Go link the library, so a *missing* declaration never reaches
the check. The linker or the system's loader reports an undefined symbol instead.
A program that's already built stops at startup or, on some Linux systems, the first
time it needs a missing function.

### When a callback fails

A consumer's callback implementation can fail in the consumer's language. The
binding catches the failure in the function it put in the vtable and reports it
through that function's `out_err`, using two runtime functions:

```c
void kvstore_error_set(kvstore_error* err, int32_t code,
                       const uint8_t* message_ptr, size_t message_len);
void kvstore_error_set_payload(kvstore_error* err, const uint8_t* ptr, size_t len);
```

Both copy their arguments with the producer's allocator; a consumer never
stores its own allocation in the struct. What the consumer reports follows
the method's strategy:

- A method that throws a domain (`throws: KvError`) may report a positive
  code of that domain, attaching the code's fields encoded as a value buffer
  with `{p}_error_set_payload`. Any other failure it reports as `-1` with a
  message.
- A method that throws `any` reports `-1` with a message.
- A method that declares no errors reports `-4` with a message (any non-zero
  code is accepted).

Two languages differ. In Go, a panic is always `-4`. In Dart, a method that returns
nothing runs after the producer's call has returned, so its exception never reaches
the producer.

On the producer's side, a declared code whose payload decodes arrives as
that typed error. Everything else (`-1`, a code the domain doesn't declare,
any failure of a method without a domain) reaches the producer as a callback
failure, `-4` with the consumer's message, so a consumer bug can't
impersonate a domain error.

### How the producer sees it

The producer decides what the failure means for the call in progress. Nothing
unwinds and nothing is deferred. In a Rust producer every callback trait method
returns `Result<T, E>`, where `E` is [an error domain or an untyped
error](/guides/producer-macro/#callback-interfaces) that converts from
`weaveffi::ForeignError`, and the failure arrives as an `Err`:

- When `E` is the method's domain, a typed code arrives as its variant, with
  the message re-rendered from its fields by the domain's `Display`.
- Any other failure is converted from a `ForeignError`.

A producer function propagates the failure with `?` into its own error type,
and that type decides what the original caller sees:

- Mapping `ForeignError` into a variant of the function's domain (the [macro
  tour](/guides/producer-macro/#callback-interfaces)'s
  `BookError::ListenerFailed`) keeps the call typed.
- Returning `ForeignError` itself makes the function `throws: any`, so the
  caller sees `-1` with the consumer's message.

### Panics

A Rust producer's generated functions catch panics and report them as `-2`.
Destructors (`_destroy`) have no error slot, so a panic in a `Drop`
implementation is swallowed rather than unwinding into C. Async functions
report panics through the completion callback. On `wasm32` a panic aborts
instead: the call fails with `-2`, and the instance can't be used again (see
[Traps](/generators/wasm/#traps)).

Catching a panic needs the default `panic = "unwind"`. With `panic = "abort"` in
the Cargo profile, a panic ends the consumer's process.

## Leak checks

`{p}_debug_live(kind)` reports how many resources are live, so a test
harness can assert that a consumer released everything:

| `kind` | Counts |
|--------|--------|
| `0` | object references: one per pointer the consumer holds, so a `_clone` counts too |
| `1` | foreign callbacks |
| `2` | iterators |
| `3` | cancel-token references, the consumer's and those of calls in flight |
| `4` | runs: returned runs, error messages and payloads not yet cleared, and `{p}_alloc` runs not yet freed or adopted |
| `-1` | nothing; returns `1` when the producer counts at all and `0` when it doesn't |

Kind `-1` lets a harness tell "nothing is live" from "nothing is counted." A
Rust producer counts only with the `weaveffi` crate's `leak-check` feature;
without it every kind returns `0`. A consumer that keeps a failed error around
without clearing it shows up as a live run.

## Thread safety

Every `#[weaveffi::interface]` type is `Send + Sync` (the macro asserts it), so
a macro-built producer may be called from any thread. The bindings add [a few limits
of their own](/guides/using-a-package/#use-it-from-several-threads): in Dart, Node.js,
and WebAssembly, for example, an object stays in the isolate or worker that created
it. An async completion may arrive on any producer
thread, and each binding [passes the result to its
caller](/guides/async/#the-completion-contract) in the language's usual way.

A callback method runs on whichever thread the producer calls it from, with these
exceptions:

- In Node.js, a call from another thread waits for the event loop, so it [can
  deadlock](/generators/node/#threading) if a synchronous call is waiting for that
  thread.
- WebAssembly has only one thread.
- In Ruby, a call from a library thread runs on the ffi gem's own thread.
- Dart's binding marks its vtables [thread-affine](#thread-affine-callbacks).

A hand-written producer with thread-affine state should document it, and must
honor the vtable flag.

## Pitfalls

- **Letting a callback hold its own object.** If an object keeps a callback that
  holds a reference to the same object, neither is ever released. Release the
  callback's reference, or remove the callback.
- **Freeing borrowed inputs.** Parameters are the caller's; never pass them to
  `{p}_run_free` or `_destroy`.
- **Encoding an object without `_clone`.** The token hands away a reference
  your wrapper still needs; the later `_destroy` over-releases.
- **Decoding an object-carrying buffer twice.** The second decode adopts
  references that no longer exist.
- **Calling `{p}_error_clear` on an async error.** It leaks the box; use
  `{p}_error_free`.
- **Freeing a callback's returned run.** A run a callback method returns
  belongs to the producer once returned; allocate it with `{p}_alloc` and don't
  free it.
- **Holding a lock across a callback call.** The consumer's implementation may
  call back into the producer, which then waits on the lock you hold; snapshot
  state, release the lock, then call.
