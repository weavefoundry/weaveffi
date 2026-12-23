---
title: "C"
description: "Call a WeaveFFI library from C: the generated header and value-buffer helpers, linking, load-time checks, ownership, errors, async calls, and callbacks."
---

The C target emits the canonical header for a library's [C
ABI](/reference/abi/) (revision 6). Every other target binds to the symbols it
declares: C++, Swift, and Go include the header itself, and the targets that
load the library at run time bind the same signatures through their own FFI. A
producer written by hand in C, C++, or Zig implements those symbols.

Alongside the ABI header, the target emits a helper header with C structs and
codecs for the API's [value buffers](/reference/value-buffers/), the serialized
form in which records and most collections cross. A C consumer never encodes
that format by hand.

C is a [Tier 1](/stability/#target-tiers) target: it tracks every ABI
revision as it lands and runs the full conformance suite in CI.

On this page, `{p}` is the library's C symbol prefix (`kvstore`) and `{P}` is
the same prefix uppercased (`KVSTORE`). The [generator
overview](/generators/#terms) defines the other terms. The examples come from
the `calculator` and `kvstore` [samples](/samples/), and from `kitchen_sink`, a
test fixture that uses every IDL feature.

## Quick example

```c
#include <stdio.h>
#include "calculator.h"

int main(void) {
    if (calculator_abi_version() != CALCULATOR_ABI_VERSION) {
        fprintf(stderr, "calculator: ABI revision mismatch\n");
        return 1;
    }
    const char* bad = calculator_contract_check();
    if (bad != NULL) {
        fprintf(stderr, "calculator: %s changed since bindings were generated\n", bad);
        return 1;
    }

    calculator_error err;
    int32_t sum = calculator_add(2, 3, &err);
    printf("2 + 3 = %d\n", sum);

    calculator_run name = {(const uint8_t*)"C", 1};
    calculator_run greeting = calculator_greet(name, &err);
    if (err.code == 0) {
        printf("%.*s\n", (int)greeting.len, (const char*)greeting.ptr);
        calculator_run_free(greeting);
    }

    (void)calculator_divide(1, 0, &err);
    if (err.code != 0) {
        if (err.code == calculator_CalcError_DivisionByZero) {
            fprintf(stderr, "division by zero: ");
        }
        fprintf(stderr, "%.*s (code %d)\n",
                (int)err.message_len, (const char*)err.message_ptr, err.code);
        calculator_error_clear(&err);
    }
    return 0;
}
```

## What gets generated

For the `kvstore` sample (library `kvstore`, prefix `kvstore`):

```text
c/
├── kvstore.h         # the ABI: runtime, contract, types, and function prototypes
└── kvstore_buffer.h  # C structs and static inline codecs for value buffers
```

The ABI header is `{library}.h`, with include guard `{P}_H`, export macro
`{P}_API`, and deprecation macro `{P}_DEPRECATED`. The helper header is
`{library}_buffer.h`. It's emitted only when some type crosses the ABI as a
value buffer (an error payload counts).

## Configuration

The library's author sets these options in `weaveffi.toml` (see [Project
Configuration](/guides/config/#generatorstarget)):

| `[generators.c]` key | Default | Meaning |
|---|---|---|
| `buffer_helpers` | `true` | Whether to emit `{library}_buffer.h` |

## Build and link

If someone gave you a package, see [Using a
Package](/guides/using-a-package/#install-it) for how to install it.

Both headers are plain C11 that also compiles as C++. Point the compiler at
the `c/` directory and link the producer's library:

```bash
cc -std=c11 -I bindings/c app.c -L target/release -lkvstore -o app
```

The program links the library when it's built, and the platform's dynamic loader
finds it when the program starts (through an rpath, `LD_LIBRARY_PATH`,
`DYLD_LIBRARY_PATH`, or `PATH`). On macOS the program records the library's own
install name, so build a hand-written producer with `-install_name
@rpath/lib{library}.dylib` if you want an rpath to find it. The `{P}_LIBRARY`
variable that other targets honor doesn't apply; a C program that wants it calls
`dlopen` itself. To ship the library with your program, see
[C++](/generators/cpp/#ship-the-library-with-your-program): the steps are the
same.

Every C identifier starts with the prefix (`kvstore_`, or `KVSTORE_` for
macros), so any number of WeaveFFI libraries link into one program without
symbol collisions.

## Load-time checks

Before its first call, a consumer checks the ABI revision and the
[contract](/reference/abi/#the-contract) of every declaration the header
was generated with:

```c
if (kvstore_abi_version() != KVSTORE_ABI_VERSION) {
    fprintf(stderr, "kvstore: library does not match kvstore.h's ABI revision\n");
    exit(1);
}
const char* mismatch = kvstore_contract_check();
if (mismatch != NULL) {
    fprintf(stderr, "kvstore: %s changed since kvstore.h was generated\n", mismatch);
    exit(1);
}
```

Every function, interface, interface member, record, enum, callback interface,
callback method, error domain, and error code has a contract function,
`{p}_contract_{id}(void)`, where `{id}` is 16 hexadecimal digits derived from
the declaration's path. It returns the FNV-1a 64 hash of the declaration's
canonical signature. The header declares every contract function, with its path
and signature in a comment:

```c
KVSTORE_API uint64_t kvstore_contract_dc5ad183936cb6fc(void); /* Store.get: method get(string) -> Entry throws KvError */
```

It also defines `static inline const char* {p}_contract_check(void)`, which
calls each one and returns the path of the first declaration whose hash
differs from the one the header was generated with, or `NULL` when they all
match. Because the functions are linked directly, a library missing a
declaration fails to link. A library with extra declarations passes, so
adding a function, error code, or appended callback method never breaks
existing consumers. See [load-time checks](/reference/abi/#load-time-checks).

## Type mapping

Every value crosses the C ABI as one C value, in every position: a parameter, a
return, an async result, an iterator item, and a callback method's argument and
return. A *run* (`{p}_run`) is a pointer and a length in bytes, and a [*value
buffer*](/reference/value-buffers/) is a run holding a serialized value.
Because a library is one namespace, every symbol is `{p}_{Name}`, or
`{p}_{Owner}_{member}` for an interface member.

| IDL type | C ABI type | In `{library}_buffer.h` |
|---|---|---|
| `i8` to `u64`, `f32`, `f64` | `int8_t` to `uint64_t`, `float`, `double` | same |
| `bool` | `bool` | `bool` |
| C-style enum `E` | `{p}_{E}` (`typedef int32_t`) | same |
| `T?` of a scalar or C-style enum | `{p}_opt_{prim}` (`{ bool has; T value; }`; enums use `{p}_opt_i32`) | `T*` (`NULL` is absent) |
| `string` | `{p}_run` (`{ const uint8_t* ptr; size_t len; }`, UTF-8, no NUL) | `{p}_str` |
| `bytes` | `{p}_run` (raw bytes) | `{p}_bytes` |
| `[i8]` to `[f64]` (typed array) | `{p}_run` (`len` in bytes, `ptr` aligned for the element) | `{p}_buf_list_{T}` |
| record `S`, rich enum `E` | `{p}_run` (value buffer) | struct `{p}_{S}`, struct `{p}_{E}` |
| any other `[T]`, `{K:V}` | `{p}_run` (value buffer) | `{p}_buf_list_*`, `{p}_buf_map_*` |
| any other `T?` | `{p}_run` (value buffer) | `T*` (`NULL` is absent) |
| interface `I`, `I?` | `const {p}_{I}*` as a parameter, `{p}_{I}*` elsewhere | `{p}_{I}*` |
| callback interface `Cb`, `Cb?` | `{p}_{Cb}` (`{ void* ctx; const {p}_{Cb}_vtable* vtable; }`; a `NULL` vtable is absent) | not allowed |
| `iter<T>` | `{p}_{Owner_}{PascalF}Iterator*` (returns only; see [Iterators](#iterators)) | not applicable |

Enums, rich-enum tags, and error-code types are `typedef int32_t` with their
constants in an anonymous `enum`, never `typedef enum`, so they're always 32
bits wide, whatever the compiler:

```c
/** Task priority levels */
typedef int32_t kitchen_sink_Priority;
enum {
    /** Low priority */
    kitchen_sink_Priority_Low = 0,
    /** Normal priority */
    kitchen_sink_Priority_Normal = 1,
    /** High priority */
    kitchen_sink_Priority_High = 2
};
```

An optional scalar or C-style enum crosses by value as a `{p}_opt_{prim}`
struct, with no allocation and nothing to free:

```c
KITCHEN_SINK_API kitchen_sink_opt_i32 kitchen_sink_opt_i32_id(kitchen_sink_opt_i32 x, kitchen_sink_error* out_err);

kitchen_sink_error err;
kitchen_sink_opt_i32 arg = {true, 42};
kitchen_sink_opt_i32 res = kitchen_sink_opt_i32_id(arg, &err);
if (err.code == 0 && res.has) {
    printf("got %d\n", res.value);
}
```

A *typed array* is a list of any numeric type but `u8` (`[u8]` is `bytes`, and
`[bool]` is a value buffer). It crosses as a `{p}_run` whose `len` is the
**byte length** (a multiple of `sizeof(T)`) and whose `ptr` is aligned for `T`.
Every run the producer returns is 8-aligned, so you can read it in place
without copying and release it with `{p}_run_free`:

```c
KITCHEN_SINK_API kitchen_sink_run kitchen_sink_scale_i32(kitchen_sink_run xs, int32_t factor, kitchen_sink_error* out_err);

kitchen_sink_error err;
const int32_t xs[] = {1, 2, 3};
kitchen_sink_run in = {(const uint8_t*)xs, sizeof xs};
kitchen_sink_run out = kitchen_sink_scale_i32(in, 10, &err);
if (err.code == 0) {
    const int32_t* scaled = (const int32_t*)out.ptr;
    size_t count = out.len / sizeof(int32_t);   /* 3 elements: {10, 20, 30} */
    (void)scaled;
    (void)count;
    kitchen_sink_run_free(out);
}
```

Strings cross as UTF-8 runs without a NUL terminator, so interior NUL bytes
survive; print with `%.*s` or copy into a NUL-terminated buffer. `NULL` with
length `0` is the empty run everywhere. A `NULL` pointer with a non-zero
length, invalid UTF-8, or a misaligned typed array fails the call with code
`-3`.

## Value buffers and `{library}_buffer.h`

Records, rich enums, and most optionals, lists, and maps cross as a serialized
[value buffer](/reference/value-buffers/) inside a `{p}_run`; the exceptions
are optional scalars, optional objects, and typed arrays, as the [type
mapping](#type-mapping) shows. An error code's fields use the same encoding in
`payload_ptr` and `payload_len`. When `buffer_helpers` is on (the default),
`{library}_buffer.h` declares a C struct and `static inline` codecs for every
buffered type in the API. Each record is a struct of its fields:

```c
/** Kitchen sink struct exercising every field feature */
struct kitchen_sink_Item {
    /** Stable identifier */
    int64_t id;
    /** Display name */
    kitchen_sink_str name;
    /** Initial count */
    int32_t count;
    /** Whether the item is enabled */
    bool enabled;
    /** Scaling ratio */
    double ratio;
    uint32_t nick;
    kitchen_sink_bytes payload;
    kitchen_sink_buf_list_string tags;
    kitchen_sink_buf_map_string_string attrs;
    int64_t* parent;
    /** A record inside a record */
    kitchen_sink_Token token;
    kitchen_sink_Priority priority;
    /** An optional object inside a record */
    kitchen_sink_Gadget* gadget;
};
```

A rich enum is a `tag` (one of its `{p}_{E}_{Variant}` constants, of type
`{p}_{E}_Tag`) plus a union `as` with one struct per variant that has fields. A
list is `items` plus `len` (an element count), and a map is parallel `keys` and
`values` arrays plus `len`. Inside a buffer, an optional scalar is a pointer
(`int64_t* parent`) and a typed array is a `{p}_buf_list_{T}` struct. The
`{p}_opt_{prim}` structs and typed-array runs appear only at a call boundary.

Each buffered type `T` (every record, rich enum, error payload struct, and
`{p}_buf_*` composite codec) gets five `static inline` functions:

```c
static inline void kitchen_sink_Item_write(kitchen_sink_writer* w, const kitchen_sink_Item* v);
static inline void kitchen_sink_Item_read(kitchen_sink_reader* r, kitchen_sink_Item* out);
static inline bool kitchen_sink_Item_decode(const uint8_t* ptr, size_t len, kitchen_sink_Item* out);
static inline bool kitchen_sink_Item_take(kitchen_sink_run run, kitchen_sink_Item* out);
static inline void kitchen_sink_Item_free(kitchen_sink_Item* v);
```

- `T_take(run, &out)` decodes a run the producer returned and then calls
  `{p}_run_free(run)` for you, whether or not decoding succeeded.
- `T_decode(ptr, len, &out)` decodes a buffer without freeing the input (use
  this for error payloads in `err.payload_ptr`/`err.payload_len` or borrowed
  callback arguments).
- Both reject malformed or trailing bytes and strings that aren't
  well-formed UTF-8: they release everything they already built (including
  adopted object references) and return `false`.
- `T_write(&w, &val)` appends `val` to a zero-initialized `{p}_writer`; pass
  `{p}_writer_run(&w)` to the call and release the writer with
  `{p}_writer_free(&w)` afterward. An allocation failure, or a string, list, or
  map too long for a 32-bit length, sets `w.failed`, so check it before the
  call.
- `T_free(&val)` releases a decoded value (including nested strings, lists,
  maps, and object references). Only values produced by `T_read`,
  `T_decode`, or `T_take` go to `T_free`; never call it on a value that
  borrows your own memory.

A list, map, or optional codec is named `{p}_buf_{stem}`, where the stem spells
out the type's shape the same way in every target that names its codecs: `{p}_buf_list_string`,
`{p}_buf_opt_Item`, `{p}_buf_map_string_list_i64`. An optional's `_write` takes
the nullable pointer itself.

```c
kitchen_sink_error err;
kitchen_sink_run raw = kitchen_sink_maybe_item(7, &err);
if (err.code == 0) {
    kitchen_sink_Item* item = NULL;
    if (kitchen_sink_buf_opt_Item_take(raw, &item) && item != NULL) {
        printf("item: %.*s\n", (int)item->name.len, item->name.ptr);
        kitchen_sink_buf_opt_Item_free(&item);
    }
}
```

String views decoded by `{library}_buffer.h` are NUL-terminated in addition
to storing `len`, so `item->name.ptr` works with C string functions whenever
the string contains no interior NUL. Borrow a C string into a view with
`{p}_str_of("hello")` (or bytes with `{p}_bytes_of(ptr, len)`), and turn a
view into a run to pass to a call with `{p}_str_run(s)` (or
`{p}_bytes_run(b)`).

## Objects and lifetime

An interface lowers to an opaque struct pointer (`{p}_{I}*`) with reference
counting owned by the producer:

```c
KITCHEN_SINK_API kitchen_sink_Gadget* kitchen_sink_Gadget_new(int64_t id, kitchen_sink_error* out_err);
KITCHEN_SINK_API kitchen_sink_run kitchen_sink_Gadget_describe(const kitchen_sink_Gadget* self, kitchen_sink_error* out_err);
KITCHEN_SINK_API kitchen_sink_Gadget* kitchen_sink_Gadget_clone(const kitchen_sink_Gadget* self);
KITCHEN_SINK_API void kitchen_sink_Gadget_destroy(kitchen_sink_Gadget* self);
```

- Parameters (`const {p}_{I}*`) are borrowed for the call.
- Returns, async results, iterator items, and callback arguments move one
  strong reference to the consumer; release it once with `_destroy`.
- Callback returns and object tokens encoded into a value buffer move one
  strong reference to the receiver; call `_clone` first if you still keep
  your own handle (the generated `T_write` helpers call `_clone` for you).
- `_clone` returns a new reference to the same object (the pointer value is
  unchanged). `_clone` and `_destroy` treat `NULL` as a no-op.

## Errors

Every synchronous callable, iterator launcher, and iterator `_next` takes a
trailing `{p}_error* out_err`:

```c
typedef struct kitchen_sink_error {
    int32_t code;
    const uint8_t* message_ptr;
    size_t message_len;
    const uint8_t* payload_ptr;
    size_t payload_len;
} kitchen_sink_error;
```

The callee overwrites `out_err` without reading it, so you can pass an
uninitialized struct. On failure, the call returns a zero value (`0`,
`false`, `NULL`, the empty run, or an absent optional) that you must not
use. Check `err.code != 0`, read `message_ptr` with `message_len` (it's
UTF-8 and not NUL-terminated), decode any payload with
`{p}_{Domain}_{Code}_payload_decode(err.payload_ptr, err.payload_len, &p)`
from `{library}_buffer.h`, and release the error with
`{p}_error_clear(&err)`. A struct reused across calls must be cleared after
each failure, or its message leaks.

Error codes are `0` on success, positive for the callable's declared error
domain (`kitchen_sink_PantryError_OutOfStock = 1`), and negative for runtime
failures (`-1` untyped, `-2` panic, `-3` marshalling, `-4` callback failure,
`-5` cancelled). A prototype's doc comment names the domain it fails with.
Domains are open: a newer library may return a positive code not listed in
the header, with its message intact.

```c
#include "calculator_buffer.h"  /* includes calculator.h */

calculator_error err;
(void)calculator_parse(calculator_str_run(calculator_str_of("4x")), &err);
if (err.code == calculator_ParseError_NotANumber) {
    calculator_ParseError_NotANumber_payload payload;
    if (calculator_ParseError_NotANumber_payload_decode(
            err.payload_ptr, err.payload_len, &payload)) {
        fprintf(stderr, "bad input: %.*s\n", (int)payload.text.len, payload.text.ptr);
        calculator_ParseError_NotANumber_payload_free(&payload);
    }
}
if (err.code != 0) {
    calculator_error_clear(&err);
}
```

## Async and cancellation

An async function lowers to a launcher with no `out_err` and a completion
callback type `{symbol}_callback`:

```c
typedef void (*kitchen_sink_do_cancellable_callback)(void* context, kitchen_sink_error* err, kitchen_sink_run result);
KITCHEN_SINK_API void kitchen_sink_do_cancellable(kitchen_sink_run input, kitchen_sink_cancel_token* cancel_token, kitchen_sink_do_cancellable_callback callback, void* context);
```

- `result` is the return's one C value (omitted for `void` functions). On
  failure, `result` is zero and must not be freed.
- `err` is `NULL` on success, or a heap-allocated `{p}_error*` on failure. Free
  it with `{p}_error_free(err)`, not `{p}_error_clear`.
- The completion fires exactly once, from any thread, possibly before the
  launcher returns. Returned runs belong to the consumer (`{p}_run_free`),
  and returned objects move one strong reference (`_destroy`).
- The launcher copies its inputs before it returns, so you can release your
  arguments right away. Every failure arrives through the completion, even a
  marshalling failure or an executor that couldn't start the call (`-1`).
- For cancellable calls, create a token with `{p}_cancel_token_create()`,
  cancel it from any thread with `{p}_cancel_token_cancel(token)`, and drop
  your reference with `{p}_cancel_token_destroy(token)` whenever you like:
  each call holds its own reference. A cancelled call completes with `-5`.
  Pass `NULL` for no cancellation.

The completion owns `err` and `result`, whichever it gets:

```c
/* kvstore's `Store.compact(pause_ms: u32) -> u32`, async and cancellable. */
static void on_compacted(void* context, kvstore_error* err, uint32_t removed) {
    (void)context;                       /* the pointer the caller passed */
    if (err == NULL) {
        printf("removed %u\n", removed);
    } else {
        printf("failed (%d): %.*s\n", err->code, (int)err->message_len,
               (const char*)err->message_ptr);   /* failed (-5): cancelled */
        kvstore_error_free(err);
    }
}

kvstore_cancel_token* token = kvstore_cancel_token_create();
kvstore_Store_compact(store, 60000, token, on_compacted, NULL);
kvstore_cancel_token_cancel(token);      /* from any thread */
kvstore_cancel_token_destroy(token);     /* the call holds its own reference */
```

## Callback interfaces

A callback interface lowers to a `{ctx, vtable}` argument struct passed by
value and a vtable struct that starts with `size`, `flags`, and `free`,
followed by one entry per method in declaration order:

```c
typedef struct kitchen_sink_ReadyListener_vtable kitchen_sink_ReadyListener_vtable;
typedef struct kitchen_sink_ReadyListener { void* ctx; const kitchen_sink_ReadyListener_vtable* vtable; } kitchen_sink_ReadyListener;

struct kitchen_sink_ReadyListener_vtable {
    uint32_t size;
    uint32_t flags;
    void (*free)(void* ctx);
    /** Fires when an item is ready */
    void (*on_ready)(void* ctx, int32_t code, kitchen_sink_run msg, kitchen_sink_error* out_err);
    /** Receives the item itself and says whether to keep listening */
    bool (*on_item)(void* ctx, kitchen_sink_run item, kitchen_sink_Gadget* gadget, kitchen_sink_error* out_err);
    /**
     * A display label, failing with a kitchen error
     *
     * May fail with a `kitchen_sink_KitchenErrors` code (attaching its fields with
     * `kitchen_sink_error_set_payload` when it declares any).
     */
    kitchen_sink_run (*label)(void* ctx, kitchen_sink_error* out_err);
    /** The most recent item the listener kept, if any */
    kitchen_sink_run (*latest)(void* ctx, kitchen_sink_error* out_err);
    /** The listener's favorite gadget */
    kitchen_sink_Gadget* (*favorite)(void* ctx, kitchen_sink_error* out_err);
};
```

Define one static vtable per interface, with `size` set to `sizeof` the
vtable and `flags` to `0`, and pass it with your context:

```c
static const kitchen_sink_ReadyListener_vtable LISTENER = {
    sizeof(kitchen_sink_ReadyListener_vtable),
    0,
    listener_free,
    listener_on_ready,
    listener_on_item,
    listener_label,
    listener_latest,
    listener_favorite,
};

kitchen_sink_ReadyListener listener = {my_ctx, &LISTENER};
int32_t attached = kitchen_sink_subscribe(listener, &err);
```

For an optional callback (`Cb?`), a `NULL` vtable (`{NULL, NULL}`) means none.

The producer may call any entry, any number of times, from any thread, so the
context must be thread-safe. It calls `free(ctx)` exactly once, also from any
thread, when it drops its last reference.

A consumer whose methods can only run on one thread sets `flags` to
`{P}_VTABLE_THREAD_AFFINE`. The producer then calls the methods that return a
value only on the thread that passed the vtable, and fails a call from any
other thread with `-4`.

Vtables are open: the producer accepts a vtable shorter than its own, such as
one compiled before a method was appended. Calling a method past its `size`, or
a `NULL` entry, fails with `-4` without calling anything.

- **Arguments**: runs are borrowed for the call; objects move one strong
  reference to the callback, which must release them with `_destroy`.
- **Returns**: a scalar or `{p}_opt_{prim}` is returned by value. Return a
  run allocated with `{p}_alloc(len)` (the producer adopts and frees it even
  if the method fails), or `{NULL, 0}` for an empty one. Return an object as
  a fresh `_clone` reference, never `NULL` for a non-optional type.
- **Errors**: report failure with `{p}_error_set(out_err, code, msg_ptr,
  msg_len)`, which copies the message. A method declared `throws: Domain`
  may use a code of that domain and, for a code with fields, attach the
  encoded payload with `{p}_error_set_payload(out_err, ptr, len)`. Any other
  failure, and every failure of a `throws: any` method, is `-1`; a method
  that declares no errors fails with `-4`.

```c
static kitchen_sink_run listener_label(void* ctx, kitchen_sink_error* out_err) {
    const char* name = (const char*)ctx;
    if (name == NULL) {
        const char* msg = "missing label";
        kitchen_sink_error_set(out_err, kitchen_sink_KitchenErrors_NotFound,
                               (const uint8_t*)msg, strlen(msg));
        return (kitchen_sink_run){NULL, 0};
    }
    size_t n = strlen(name);
    uint8_t* buf = kitchen_sink_alloc(n);
    if (buf != NULL) memcpy(buf, name, n);
    return (kitchen_sink_run){buf, n};
}
```

## Iterators

An `iter<T>` return lowers to an opaque iterator pointer with `_next` and
`_destroy`. Its type is `{p}_{Owner_}{PascalF}Iterator`:

- `{Owner_}` is the interface name plus `_` for a member, and empty for a free
  function.
- `{PascalF}` is the function name in PascalCase.

So `Store.keys` returns a `kvstore_Store_KeysIterator`, and the free function
`stream_items` a `kitchen_sink_StreamItemsIterator`:

```c
KITCHEN_SINK_API kitchen_sink_StreamItemsIterator* kitchen_sink_stream_items(kitchen_sink_error* out_err);
KITCHEN_SINK_API int32_t kitchen_sink_StreamItemsIterator_next(kitchen_sink_StreamItemsIterator* iter, kitchen_sink_run* out_item, kitchen_sink_error* out_err);
KITCHEN_SINK_API void kitchen_sink_StreamItemsIterator_destroy(kitchen_sink_StreamItemsIterator* iter);
```

`_next` writes one C value (`T`, `{p}_opt_{prim}`, `{p}_run`, or `{p}_{I}*`)
to `*out_item` and returns `1`, or returns `0` when exhausted or on failure
(check `err.code`). Release each item under its return ownership rule, and
call `_destroy` exactly once, on exhaustion or early exit. Check `err.code` before
the first `_next` too: if the launch failed, the iterator is `NULL`, and `_next`
would overwrite the error.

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

## Packaging

`weaveffi package` writes `c/{library}-{version}-c.tar.gz`, which holds:

- the headers under `include/`;
- the library of every platform built, under `lib/<platform>/` (with the import
  library on Windows);
- a README and a `CMakeLists.txt` (CMake 3.15 or later) that exposes the host's
  library as the imported target `{library}::{library}`.

See [Packaging](/guides/packaging/).

## Leak counters

`{p}_debug_live(kind)` reads the library's live-resource counters, for tests
that check a consumer releases everything: object references (0), callbacks
(1), iterators (2), cancel-token references (3), and runs (4). Kind -1 returns 1
when the library counts at all (a Rust producer needs the `weaveffi` crate's
`leak-check` feature); otherwise every kind returns 0. See [Leak
checks](/guides/errors-and-memory/#leak-checks).

## Implementing an IDL in C

A hand-written C producer defines `{P}_BUILD` before including the header and
expands `{P}_DEFINE_CONTRACT` in one source file, which defines every contract
function. It then implements the API functions and the runtime surface:

```c
#define CALCULATOR_BUILD
#include "calculator.h"

CALCULATOR_DEFINE_CONTRACT

uint32_t calculator_abi_version(void) { return CALCULATOR_ABI_VERSION; }
void calculator_error_set(calculator_error* err, int32_t code, const uint8_t* message_ptr, size_t message_len);
void calculator_error_set_payload(calculator_error* err, const uint8_t* ptr, size_t len);
void calculator_error_clear(calculator_error* err);
void calculator_error_free(calculator_error* err);
uint8_t* calculator_alloc(size_t len);
void calculator_run_free(calculator_run run);
calculator_cancel_token* calculator_cancel_token_create(void);
void calculator_cancel_token_cancel(calculator_cancel_token* token);
bool calculator_cancel_token_is_cancelled(const calculator_cancel_token* token);
void calculator_cancel_token_destroy(calculator_cancel_token* token);
uint64_t calculator_debug_live(int32_t kind);  /* may return 0 for every kind */
```

Every prototype carries `{P}_API`, so the definitions stay exported under
`-fvisibility=hidden`; on Windows, defining `{P}_BUILD` makes it
`__declspec(dllexport)`.

`{p}_alloc(len)` returns zero-filled, 8-aligned memory (`NULL` for `0`). The
producer owns every run it hands out and adopts every run a consumer allocates,
so `{p}_run_free`, `{p}_error_clear`, `{p}_error_free`, and the adoption of a
callback's returned run must all use the allocator `{p}_alloc` uses.

[Getting Started](/getting-started/#implementing-an-idl-in-c) builds a small
producer from start to finish. [Writing a Producer in C or C++](/guides/c-producer/)
covers the rest: decoding and returning records, reference-counted objects,
callbacks, iterators, and async functions, with a tested example of each.

## Known limitations

- There's no runtime loader, so `{P}_LIBRARY` isn't consulted, and the consumer
  makes the load-time checks itself.
- Nothing maps an error code to a language type: a C consumer switches on
  `err.code` itself, including unknown positive codes from newer libraries.
- The buffer header's writers don't validate UTF-8 while encoding; the
  producer rejects invalid UTF-8 with `-3`.
