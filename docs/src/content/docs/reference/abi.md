---
title: "C ABI Contract"
description: "Normative specification for WeaveFFI C ABI revision 6: C types, signatures, contract hashes, runtime symbols, ownership, callbacks, and async."
---

This page is the normative description of the WeaveFFI C ABI, **revision 6**. The producer
macros implement it, the C generator renders it as a header, and every other generator
consumes it. If another page disagrees, follow this one. A statement about the producer,
the consumer, or the runtime, such as "the producer borrows it," is a requirement. A
statement that names a Rust producer, the Rust runtime, or one language's bindings
describes only that implementation.

## Vocabulary

- **Producer**: the native library implementing the symbols (a Rust cdylib
  built with the producer macros, or a C, C++, or Zig library implementing
  the header).
- **Consumer**: generated bindings, or C code calling the header directly.
- **Runtime**: the part of the producer that's the same for every API, namely the [runtime
  symbols](#runtime-surface) and the guarantees on this page. A Rust producer gets it from
  the `weaveffi` crate, and a producer in another language [implements it
  itself](#producers-in-other-languages).
- **`{p}`**: the library's C symbol prefix from its
  [identity](/reference/naming/#identity), a lower-snake identifier
  (`kvstore`). **`{P}`** is the same prefix uppercased, used for macros
  (`KVSTORE`).
- **`{I}`**, **`{E}`**, **`{D}`**, **`{Cb}`**, **`{f}`**: the name of an
  interface, enum, error domain, callback interface, or function (`Store_get`
  for an interface member). **`{Iter}`** is an iterator's whole C type name,
  and **`{prim}`** a scalar's IDL name.
- **Run**: a pointer and a length in bytes, which is how a string, bytes, a
  typed array, a value buffer, or an error's message or payload crosses the
  boundary.
- **Borrow**: use a value during the call only, without freeing it.
- **Adopt**: take ownership of a value, and with it the duty to release it.
- **Lift**: convert an incoming C value to the producer's own type, checking
  it on the way.

A library is **one namespace**: every record, enum, error domain, interface,
callback interface, and free function has a name unique across the library,
and every identifier the ABI defines starts with `{p}_` (functions, types,
constants) or `{P}_` (macros). There are no fixed `weaveffi_*` symbols, so
any number of WeaveFFI libraries can load into one process. (Linking them statically [has
limits](/faq/#can-two-weaveffi-libraries-live-in-one-process).)

## One value, one C value

Every value crosses as exactly **one C value**, in every position: a
parameter, a return, an async result, an iterator item, and a callback
method's parameter and return. Which C value is decided by the value's
**family**:

| Family | IDL types | C type |
|---|---|---|
| Direct | integers, `f32`, `f64`, `bool`, C-style enums | the scalar (`int32_t`, `double`, `bool`, ...); an enum's `{p}_{E}` is `typedef int32_t` |
| OptDirect | `T?` where `T` is Direct | `{p}_opt_{prim}`: `struct { bool has; T value; }`; an optional enum is a `{p}_opt_i32` |
| Run | `string`, `bytes`, `[i8]` ... `[f64]` (typed arrays), records, rich enums, and every other optional, list, and map | `{p}_run`: `struct { const uint8_t* ptr; size_t len; }` |
| Object | interfaces and `Interface?` | `const {p}_{I}*` as a parameter of a function or interface member, `{p}_{I}*` elsewhere, including as a callback method's parameter |

A run holds, by type:

- `string`: UTF-8, never NUL-terminated;
- `bytes`: raw bytes;
- `[i8]`, `[i16]`, `[i32]`, `[i64]`, `[u16]`, `[u32]`, `[u64]`, `[f32]`,
  `[f64]` (a **typed array**): the packed native elements, `len` a multiple
  of the element size and `ptr` aligned for the element (`[bool]` and
  `[u8]` aren't typed arrays: `[u8]` is `bytes`, and `[bool]` is a value
  buffer);
- anything else: a [value buffer](/reference/value-buffers/).

`len` always counts **bytes**. Null with length `0` is the empty run, and a
null pointer with a non-zero length is malformed. A non-null pointer with length
`0` is empty too, though a typed array's pointer must still be aligned.

A `bool` (and an OptDirect's `has`) is a C `bool`, one byte; the producer
rejects any byte but `0` and `1` as a marshalling failure (`-3`). (A producer in C or C++
can't check a plain `bool` parameter, or a `bool` that a callback returns, because the
compiler may assume that it's valid.) When `has` is false, `value` must be `0` and is
ignored.

Two more kinds aren't value types:

- A **callback-interface parameter** (`Cb` or `Cb?`, legal only as a
  parameter of a function or interface member) is a `{p}_{Cb}` struct,
  `struct { void* ctx; const {p}_{Cb}_vtable* vtable; }`, passed by value.
  For `Cb?`, a null `vtable` means none; for `Cb`, it's a marshalling failure
  (`-3`).
- An **iterator return** (`iter<T>`, legal only as a return) is an opaque
  `{p}_{Iter}*` (see [Iterators](#iterators)).

### Signatures

A synchronous callable is

```c
R {symbol}([const {p}_{I}* self,] <one slot per parameter>, {p}_error* out_err);
```

where `R` is the return's C type (`void` for none), only an instance method has the
receiver `self`, and each parameter's slot is named after the parameter. A parameter must
not be named `self`, `ctx`, `out_err`, `callback`, `context`, or `cancel_token`
(validation reports `SlotCollision`).

| Declaration | C identifier |
|---|---|
| function `f` | `{p}_f` |
| interface `I` | type `{p}_I`; members `{p}_I_{member}`; `{p}_I_clone`, `{p}_I_destroy` |
| async function `f` | launcher `{p}_f` (no suffix); completion type `{p}_f_callback` |
| iterator returned by `f` | type `{p}_{Owner_}{PascalF}Iterator`, plus `{Iter}_next` and `{Iter}_destroy` |
| C-style enum `E`, variant `V` | type `{p}_E` (`typedef int32_t`), constant `{p}_E_V` |
| rich enum `E`, variant `V` | tag type `{p}_E_Tag` (`typedef int32_t`), constant `{p}_E_V`; struct `{p}_E` and its codecs in the buffer header |
| record `S` | struct `{p}_S` and its codecs in the buffer header |
| error domain `D`, code `C` | type `{p}_D` (`typedef int32_t`), constant `{p}_D_C`; for a code with fields, struct `{p}_D_C_payload` and its codecs in the buffer header |
| callback interface `Cb` | argument struct `{p}_Cb`, vtable type `{p}_Cb_vtable` |
| a declaration's contract | `{p}_contract_{id:016x}` (see [The contract](#the-contract)) |

In an iterator's type, `{Owner_}` is empty for a free function and the
interface name plus `_` for a member, and `{PascalF}` is the function name in
[PascalCase](/reference/naming/#c-identifiers): `stream_items` returns a
`kitchen_sink_StreamItemsIterator`, and `Store.keys` a `kvstore_Store_KeysIterator`.

Enum, tag, and error-code types are `typedef int32_t` with their constants
in an anonymous `enum`, never `typedef enum`: a C enum's size is the
compiler's choice, and these values always cross as `int32_t`.

```c
typedef int32_t kvstore_EntryKind;
enum {
    kvstore_EntryKind_Volatile = 0,
    kvstore_EntryKind_Persistent = 1,
    kvstore_EntryKind_Encrypted = 2
};
```

Apart from an iterator's `{PascalF}`, C identifiers keep the IDL's spelling and
case. Validation fails with `SymbolCollision` if two declarations would produce
the same identifier, or one falls in a reserved family: `{p}_contract_*`, and
the buffer header's `{p}_reader_*`, `{p}_writer_*`, `{p}_str_*`, and
`{p}_bytes_*`. The buffer header names its optional, list, and map codecs
`{p}_buf_{stem}` (`{p}_buf_list_i32`), and those exact names are reserved too.
[Validation](/reference/idl/#validation) lists every reserved name, and a few more to
avoid that it doesn't catch yet.

## Load-time checks

A consumer must make two checks, once, when it loads the library and before any other
call. If either check fails, the consumer must refuse to load, and the failure is the
language's load or import error. In C++, Swift, and Go, the bindings can't stop the
library from loading, so they check on the first call, or in a check function that your
program can call earlier. After a failed check, they must refuse every call. In C, nothing
is checked unless your program [makes both checks
itself](/guides/errors-and-memory/#load-time-checks).

**The revision.** `{P}_ABI_VERSION` in the header and `{p}_abi_version()` in
the library must be equal. The revision changes only when the runtime
surface, the value-buffer encoding, or a calling convention changes
incompatibly; it's independent of the crate version and the IDL schema
version.

Revision 6 is designed to grow without a revision 7: new declarations, new
callback methods (appended), and new error codes are additive.

**The contract.** Every declaration the consumer was generated with must
exist in the library with the same canonical signature; see
[The contract](#the-contract).

## The contract

Every declaration has a **contract function**:

```text
uint64_t {p}_contract_{id:016x}(void);  /* returns the declaration's hash */
```

A declaration is a function, an interface, each interface member
(constructor, method, or static), a record, an enum, a callback interface,
each callback method, an error domain, or each error code. It has two values:

- the **id**, the 64-bit FNV-1a hash of its dotted path, the name then a
  member, method, or code (`open_store`, `Store`, `Store.get`, `Listener`,
  `Listener.on_change`, `KvError`, `KvError.KeyNotFound`), written as 16
  lowercase hex digits in the symbol;
- the **hash**, the 64-bit FNV-1a hash of its canonical signature string.

FNV-1a 64 starts from `0xcbf29ce484222325` and, for each byte, XORs the byte
in and multiplies by `0x100000001b3`, wrapping. To check an implementation:
`Store.get` has the id `dc5ad183936cb6fc`, and its signature, `method get(string)
-> Entry throws KvError`, hashes to `1898683461a88009`.

### Canonical signatures

The canonical signature is computed from resolved types, never from source
spelling. Each type is written in its IDL spelling (`i32`, `string`,
`[Contact]`, `{string:i64}`, `Store?`, `Listener?`, `iter<Item>`), with `[u8]`
as `bytes`; for a Rust producer, a type alias is written as its target and a
[custom type](/guides/producer-macro/#custom-types) as its `repr`. Parameter
names, field names, documentation, deprecation text, and error messages are
excluded.

| Declaration | Canonical signature |
|---|---|
| function or interface member | `{kind} {name}({type}, ...) -> {type}`, then its suffixes; `kind` is `function`, `constructor`, `method`, or `static` |
| interface | `interface {name}` (each member has its own entry) |
| record | `record {name} {{type}, ...}`: field types only, in order |
| enum | `enum {name} {{Variant} = {value}, ...}`, a variant with fields followed by ` {{type}, ...}` |
| callback interface | `callback {name}` (each method has its own entry) |
| callback method | `callback_method #{slot} {name}({type}, ...) -> {type}`, then its suffixes; `slot` is the method's zero-based position in the vtable |
| error domain | `errors {name}` (each code has its own entry) |
| error code | `code {Code} = {value}`, a code with fields followed by ` {{type}, ...}` |

A missing return is written `void`, and a constructor's return is its interface. The
suffixes come in this order, each only when it's set, and each after one space:

1. `throws {Domain}` or `throws any`;
2. `async`;
3. `cancellable`.

The outer braces of a record's or enum's signature, and the braces around
fields, are literal. The method
`fn get(&self, key: String) -> Result<Entry, KvError>` on interface `Store` has
the path `Store.get` and the first signature below; the others are declarations
of the [IDL reference](/reference/idl/#records):

```text
method get(string) -> Entry throws KvError
record Contact {u64, string, string?, Kind, [string], {string:string}}
enum Change {Added = 0 {Contact}, Removed = 1 {u64}, Cleared = 2}
callback_method #1 on_change(Change) -> void throws any
code NotFound = 1 {u64}
```

### Checking the contract

A consumer checks every declaration it was generated with: it calls the
declaration's contract function and compares the result with the hash it
was generated with.

- A missing function fails with "`Store.get` is missing from the library."
- A different hash fails with "`Store.get` changed since these bindings were
  generated."
- The library may have declarations that the consumer doesn't know, so adding one
  (a function, a method, a record, an error code, or a callback method at the
  end of its interface) never breaks a deployed binding.

A consumer that links the library (C, C++, Swift, Go) calls the functions
directly, so a missing declaration fails to link or, if the library is replaced
later, stops the program. A consumer that loads the library at run time resolves each
function by name.

**The check can't see a swap.** Swapping two parameters or two fields of the same type
leaves the signature as it was, so treat a swap as a breaking change yourself.

Renaming a parameter or a field is ABI-neutral, because neither name is in the signature
or affects the encoding. Variant and code names are in the signature, because they're
values a consumer sees. [Change a published
API](/guides/packaging/#change-a-published-api) lists which changes break existing
bindings.

### Contract functions in the header

The header declares every contract function, with its path and canonical
signature in a comment. It also has a checker for consumers and a macro that
defines all of the functions for a hand-written producer:

```c
/* Store.get: method get(string) -> Entry throws KvError */
KVSTORE_API uint64_t kvstore_contract_dc5ad183936cb6fc(void);

/* The path of the first mismatch, or NULL. */
static inline const char* kvstore_contract_check(void);

/* Defines every contract function. */
#define KVSTORE_DEFINE_CONTRACT ...
```

## Runtime surface

Every producer exports these symbols (`weaveffi::export_runtime!()` emits
them for a Rust producer):

```c
#define {P}_ABI_VERSION 6u
uint32_t {p}_abi_version(void);

typedef struct {p}_run { const uint8_t* ptr; size_t len; } {p}_run;
/* One of these per scalar. */
typedef struct {p}_opt_i32 { bool has; int32_t value; } {p}_opt_i32;

typedef struct {p}_error {
    int32_t code;                /* 0 ok; >0 domain code; <0 runtime code */
    const uint8_t* message_ptr;  /* UTF-8, NOT NUL-terminated, producer-owned */
    size_t message_len;
    const uint8_t* payload_ptr;  /* the code's fields as a value buffer, or NULL */
    size_t payload_len;
} {p}_error;
void {p}_error_set({p}_error* err, int32_t code,
                   const uint8_t* message_ptr, size_t message_len);          /* copies */
void {p}_error_set_payload({p}_error* err, const uint8_t* ptr, size_t len);  /* copies */
void {p}_error_clear({p}_error* err);  /* frees message and payload; code = 0 */
void {p}_error_free({p}_error* err);   /* clear, then free a heap-boxed error */

uint8_t* {p}_alloc(size_t len);      /* a zero-filled 8-aligned run, NULL for 0 */
void {p}_run_free({p}_run run);      /* returned runs and {p}_alloc runs */

typedef struct {p}_cancel_token {p}_cancel_token;
{p}_cancel_token* {p}_cancel_token_create(void);           /* refcount 1 */
void {p}_cancel_token_cancel({p}_cancel_token* token);      /* idempotent */
bool {p}_cancel_token_is_cancelled(const {p}_cancel_token* token);
void {p}_cancel_token_destroy({p}_cancel_token* token);     /* drops one reference */

#define {P}_VTABLE_THREAD_AFFINE 1u  /* a callback vtable flag */

uint64_t {p}_debug_live(int32_t kind);  /* leak counters */
```

There's one `{p}_opt_{prim}` per scalar: `bool`, `i8`, `i16`, `i32`, `i64`,
`u8`, `u16`, `u32`, `u64`, `f32`, and `f64`.

### Null arguments

The error functions, the token functions, `_clone`, and `_destroy` treat a null
error, token, or object as a no-op: a null token reads as never cancelled, and
`_clone` of null returns null. `{p}_run_free` of the empty run is a no-op too.
An iterator's `_destroy` ignores null, and its `_next` fails with `-3` on a null
iterator.

A caller must not pass a null `out_err`, because a producer may write to it
without checking.

### Setting an error

`{p}_error_set` and `{p}_error_set_payload` first release what they replace, so
the struct must already be initialized. A producer that uses them on an API
call's `out_err` must zero the struct first, because the caller may have passed
uninitialized memory. `{p}_error_set` with a null `message_ptr` (whatever the
length) sets an empty message. A producer must also accept message bytes that
aren't UTF-8 (the Rust runtime replaces them with U+FFFD), so reporting a
failure never fails.

### Run ownership

Who owns a run depends on its position:

- **An argument** is the consumer's. The producer borrows it for the call and
  copies whatever it keeps. On `wasm32`, the consumer allocates it with
  `{p}_alloc(len)`, because it has to be in the module's linear memory, and
  still frees it after the call.
- **A return, async result, or iterator item** is the consumer's. The consumer
  must release it by passing the same pointer and length to `{p}_run_free`, never
  with its own allocator.
- **A callback method's argument** is the producer's. The consumer borrows it
  for the call.
- **A callback method's return** is a run the consumer allocates with
  `{p}_alloc(len)` and the producer adopts.
- **An error's message and payload** belong to the error struct. They're
  released by `{p}_error_clear` or `{p}_error_free`, never by `{p}_run_free`.

Every run that the producer hands over (a return, an async result, an iterator item, or
an error's message or payload) or allocates with `{p}_alloc` has alignment 8, so it can
be read in place as any element type. A run that it lends to a callback method may have a
smaller alignment, but a typed array is always aligned for its element.

### Leak counters

`{p}_debug_live(kind)` reports live resources for leak checks: `0` object references, `1`
foreign callbacks, `2` iterators, `3` cancel-token references, `4` runs (returned and
allocated ones not yet freed or adopted, and each error's message and payload). Kind `-1`
returns `1` when the producer counts at all and `0` when it doesn't, so a harness can tell
"nothing is live" from "nothing is counted"; an unknown kind returns `0`. A Rust producer
counts only with the `leak-check` feature; without it every kind, `-1` included, returns
`0`.

## Errors

Every synchronous API symbol (a function or interface member, including one
that returns an iterator, and an iterator's `_next`) takes a trailing
`{p}_error* out_err` after all inputs. `_clone`, `_destroy`, an iterator's
`_destroy`, async launchers, and the runtime surface have no `out_err`.

The call **overwrites** `*out_err` without reading it. On success it stores a
cleared error. On failure it stores the code, message, and payload, and returns
a zero value (`0`, `false`, `NULL`, the empty run, or an absent optional) that
the caller must not use. So the caller may pass uninitialized memory, but it
must release each failure with `{p}_error_clear` after reading it: the next
call that reuses the struct overwrites the message and payload without freeing
them.

The message is `message_len` bytes of UTF-8 at `message_ptr`, without a NUL
terminator (a consumer that needs a C string copies it). An empty message is
a null `message_ptr` with length `0`, even on failure.

### Error codes

Positive codes belong to an error domain, and negative ones to the runtime:

| Code | Meaning |
|------|---------|
| `0` | success; every pointer is null and every length `0` |
| `> 0` | a code of the error domain the callable throws; `payload_ptr`/`payload_len` hold the code's fields, if any |
| `-1` | untyped: the failure of a `throws: any` callable, an async call the executor couldn't start, or, on `wasm32`, an async function that suspended with no executor |
| `-2` | the producer panicked |
| `-3` | marshalling failure: the runtime couldn't accept a value, such as invalid UTF-8 (see [Marshalling failures](/guides/errors-and-memory/#marshalling-failures) for each case) |
| `-4` | a consumer's callback-interface implementation failed, doesn't implement the method called, or was called off its thread (see [Callback interfaces](#callback-interfaces)) |
| `-5` | cancelled (async completions only) |

### Errors by `throws`

What a callable may report depends on its `throws`:

- **No `throws`.** Only runtime codes. A non-zero code means a producer bug, an
  argument that the producer couldn't accept, or a failed callback; consumers trap
  on it rather than report a typed error (see
  [Errors and
  Memory](/guides/errors-and-memory/#domain-errors-and-the-trap-channel)).
- **`throws: {Domain}`.** The domain's positive codes plus runtime codes. **Domains are
  open**: a producer may add codes later. A consumer maps a positive code that it doesn't
  know to the domain's base error type and keeps the code and message. It must not crash
  or report a generic failure. It discards that code's payload without decoding it, which
  is why an error code's fields never carry an object (validation reports
  `ObjectInErrorPayload`).
- **`throws: any`.** Code `-1` with a message, plus runtime codes; never a
  positive code.

### Arguments of a failed call

Some inputs pass to the producer: a callback argument, and the [object
tokens](/reference/value-buffers/#objects) in a value buffer. The producer must adopt
them, and release them when it's done, even when the call fails because of another
argument or a null `self`. The Rust runtime does this by lifting **every** argument
before it reports the first one that failed.

## Objects

Objects are **reference counted by the producer**. A `{p}_{I}*` is one
strong reference. `_clone` returns another strong reference to the same
object (the pointer value is unchanged); `_destroy` releases one, and the
object is dropped with the last reference. A consumer may hold any number of
references and use them from any thread.

| Position | Rule |
|----------|------|
| parameter (`const {p}_{I}*`) | borrowed for the call; the producer takes its own reference if it retains the object |
| return, async result, iterator element | one strong reference moves to the consumer |
| callback method argument | one strong reference moves to the consumer |
| callback method return | one strong reference moves to the producer |
| object token inside a value buffer | carries one strong reference; the reader adopts it |

A consumer encoding an object into a buffer writes a fresh reference from
`_clone`. An in-flight async call holds its own reference, so releasing a
wrapper while a call is pending is safe.

## Callback interfaces

```c
typedef struct {p}_{Cb}_vtable {p}_{Cb}_vtable;
typedef struct {p}_{Cb} { void* ctx; const {p}_{Cb}_vtable* vtable; } {p}_{Cb};

struct {p}_{Cb}_vtable {
    uint32_t size;            /* sizeof the vtable, as the consumer compiled it */
    uint32_t flags;           /* 0, or {P}_VTABLE_THREAD_AFFINE */
    void (*free)(void* ctx);  /* always first, at a fixed offset */
    /* one entry per method, in declaration order: */
    R (*{method})(void* ctx, <one slot per parameter>, {p}_error* out_err);
};
```

A callback interface exports only its contract functions; it lowers to an
argument struct and a vtable type. The consumer passes a `ctx` that stays valid
until the producer calls `free`, and a pointer to a vtable with `size` set to `sizeof`
the vtable. The vtable must outlive the producer's use of it (in practice, one static
vtable per interface).

### Open vtables

Vtables are open: the producer accepts any vtable whose header is complete (`size` at
least the header's), so a consumer generated before a method was appended keeps working.
When the producer calls a method that lies past the consumer's `size`, or whose entry is
null, the call fails with `-4` and a message naming the method, without calling anything.
If a vtable is shorter than its header, the call that passed it fails with `-3`. The
producer doesn't adopt the callback and must not call `free`. Methods are only ever
appended; reordering or inserting one moves slots and fails the contract check.

### Calls and release

The producer may call any method, any number of times, from any thread, and from several
threads at once. The only limit is [thread affinity](#thread-affinity). When the producer
is done with the callback, it calls `free(ctx)` exactly once, also from any thread, and
never touches `ctx` again. A null `free` is skipped.

### Thread affinity

Bit 0 of `flags` is `{P}_VTABLE_THREAD_AFFINE` (`1u`); every other bit is
reserved and `0`. The Dart target sets the flag; every other target passes `0`.

With the flag set, a method that returns a value must be called only on the
thread that passed the vtable to the producer. The producer records that thread
when it adopts the vtable and fails such a call from any other thread with `-4`
and the message `callback called off its thread`, without calling the method.
`void` methods and `free` may still be called from any thread.

### Callback arguments and returns

Arguments are lent for the duration of the call (runs are borrowed), except
objects, which move one strong reference to the consumer.

A return is the C return value of the method. The consumer must allocate a returned run
with `{p}_alloc(len)`, and a returned object must be a new strong reference (`_clone`).
The producer adopts the returned value even when the method fails, so a consumer that
fails after allocating doesn't leak. A return that the producer can't accept (a string
that isn't UTF-8, a null object where one is required, an out-of-range enum value, a
malformed buffer) fails the method with `-3`.

### Callback errors

The producer passes a cleared error in `out_err` and releases whatever the
method leaves there. A consumer implementation that succeeds doesn't touch it.
One that fails calls `{p}_error_set(out_err, code, message_ptr, message_len)`,
which copies the message with the producer's allocator; the consumer never
writes the struct's pointers itself. What it reports follows the method's
`throws`:

- `throws: {Domain}`: a positive code of that domain, which reaches the
  producer as that typed error, or `-1` with a message for any other failure.
  If the code has fields, the consumer encodes them as a value buffer and
  attaches it with `{p}_error_set_payload` after `{p}_error_set`.
- `throws: any`: `-1` with a message.
- No `throws`: `-4` with a message (any non-zero code is accepted).

Only a declared code with a payload that decodes arrives as a typed error. Any
other reported failure is a callback failure, `-4` with the consumer's message, so
a consumer bug can't look like a domain error. A Rust producer's method
returns `Result<T, E>`, its `E` built from a typed code or, for a callback
failure, with `From<weaveffi::ForeignError>`.

A typed error's message may still have its placeholders (`more than {limit} words`),
because most bindings send the code's default `message` as written ([issue
77](https://github.com/weavefoundry/weaveffi/issues/77)). A producer that reports
the error to its own caller should write the message again from the decoded fields, as
the Rust runtime does.

## Async functions

```c
typedef void (*{p}_{f}_callback)(void* context, {p}_error* err, R result);
void {p}_{f}([self,] <one slot per parameter>, [{p}_cancel_token* cancel_token,]
             {p}_{f}_callback callback, void* context);
```

- `context` is the consumer's own pointer, handed back unchanged.
- `result` is the return's one C value, owned as a synchronous return is. A
  function that returns nothing has no `result`, so its completion is
  `void (*)(void* context, {p}_error* err)`.
- `err` is `NULL` on success. On failure it's a heap-allocated error the
  consumer owns and releases with `{p}_error_free`, and `result` is the zero
  value.

The launcher has no `out_err`; every failure, including an input marshalling
failure, is delivered through the completion.

The runtime guarantees:

- The completion fires **exactly once**, from any thread, possibly before
  the launcher returns. A null `callback` discards the result.
- The launcher takes everything it needs before returning (it copies runs and retains
  objects and `self`), so the consumer may release its arguments as soon as the launcher
  returns.
- If the executor can't take the call (a custom executor panicked, or a thread for
  the call couldn't start), the completion fires with `-1` and a message. The
  exception is the default Tokio runtime: if the system can't start its threads, the
  process aborts ([issue 164](https://github.com/weavefoundry/weaveffi/issues/164)).
- If the executor drops the future before it completes, the completion
  fires with `-5`.
- For a `cancellable` function, the producer takes its own reference on the token at
  launch; the consumer may cancel the token or destroy its own reference at any time
  afterward. Cancelling wakes the future; the runtime then drops it and completes with
  `-5` and the message `cancelled`, unless the call had already completed. Producer code
  may still poll the token for cooperative cleanup. A null `cancel_token` means that the
  call can't be cancelled.

Which threads drive the futures is the producer's business; see
[Async and Cancellation](/guides/async/#choosing-an-executor) for the Rust
runtime's executors.

## Iterators

```c
{Iter}* launcher([self,] <one slot per parameter>, {p}_error* out_err);
/* Returns 1 with an item, or 0 when done or failed. */
int32_t {Iter}_next({Iter}* iter, T* out_item, {p}_error* out_err);
void {Iter}_destroy({Iter}* iter);
```

`T` is the element's one C value, and each element follows the return rules of
its family.

- `_next` returns `1` after writing an element to `out_item`. It returns `0`
  both when the iterator is exhausted and when the call failed, so the consumer
  checks `out_err` to tell them apart.
- If `out_item` is null, `_next` fails with `-3` before it pulls an element, so
  a bad call never loses an element.
- `_next` never blocks on another `_next`. A call that arrives while the same
  iterator is being advanced (from another thread, or re-entrantly from inside
  the producer's own `next`) fails with `-3`.
- A failure of `_next` follows the `throws` of the function that returned the
  iterator. A Rust producer reports domain errors only from that function, so
  its `_next` fails only with runtime codes.
- The iterator holds references to whatever it reads, so the consumer may release
  `self` and the arguments as soon as the launcher returns.
- The consumer calls `_destroy` exactly once, after exhaustion or to abandon
  the iteration.

## Value buffers

Buffers have one encoding, specified in
[Value Buffers](/reference/value-buffers/): little-endian, packed, `u32`
lengths and counts, and object tokens as `u64`. Error payloads use the same
encoding, and so do optional scalars and numeric lists nested inside a buffer
(a record's `i64?` field is a flag byte and a value; its `[f64]` field is a
count and packed elements).

## Producers in other languages

A producer in C, C++, Zig, or any language that can export C symbols
implements the header that `weaveffi generate --target c` writes from its
[IDL](/reference/idl/). It exports:

1. every function the header declares for the API;
2. every contract function, which the header's `{P}_DEFINE_CONTRACT`
   defines;
3. the runtime surface above, with `{p}_abi_version` returning
   `{P}_ABI_VERSION`.

```c
#define CALCULATOR_BUILD
#include "calculator.h"

CALCULATOR_DEFINE_CONTRACT
```

The producer allocates and frees every run that changes hands, so all of these
must use one allocator, with alignment 8: the runs the producer returns, the
messages and payloads of its errors, `{p}_alloc`, `{p}_run_free`,
`{p}_error_clear`, `{p}_error_free`, and the release of a run a callback method
returned. The producer also honors `{P}_VTABLE_THREAD_AFFINE` and accepts
[short vtables](#open-vtables). When building the library, define
`{P}_BUILD` so the header's `{P}_API` macro exports symbols on Windows.

Where this page says that the runtime guarantees something, such as an async
call that completes exactly once, a hand-written producer makes that guarantee
itself. [Writing a Producer in C or C++](/guides/c-producer/) shows how, with a
tested example of every feature, and says [what other languages
need](/guides/c-producer/#other-languages).
