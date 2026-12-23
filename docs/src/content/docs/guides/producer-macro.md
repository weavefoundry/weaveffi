---
title: "The Rust Producer Macros"
description: "Reference for WeaveFFI's Rust producer attributes, supported types, interfaces, callbacks, iterators, async functions, and leak checks."
---

A Rust producer is an ordinary library crate. You tag the items you want to
export with WeaveFFI's attributes, wherever they are in the crate, and call
`weaveffi::export_runtime!()` once at the crate root. The attributes write the
`extern "C"` functions, so your crate contains no `unsafe` glue. They also embed a
description of the API in the compiled library. `weaveffi generate` builds the crate
and reads it, so the bindings describe exactly what the library was compiled with.

Every example on this page is a region of
[`examples/macro-tour`](https://github.com/weavefoundry/weaveffi/tree/main/examples/macro-tour),
a small address book whose tests call the generated C functions the way a
consumer does. The examples share these imports and this helper, so start your
`src/lib.rs` with them if you want to try the examples in order:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:prelude}}
```

## Setup

```toml
[dependencies]
weaveffi = "{{version}}"
```

The crate needs no `crate-type`: the CLI builds the C dynamic library itself
with `cargo rustc --lib --crate-type cdylib`, and `weaveffi build` adds the
`staticlib` an Apple build needs. Add `crate-type = ["cdylib", "rlib"]` only
if you also want a plain `cargo build` to produce the dynamic library.

Run `weaveffi init` once in the crate to write its `weaveffi.toml`, and `weaveffi
generate` after each change to build the library and update the bindings.

To use WeaveFFI with a crate you already have, see [Export an existing
crate](#export-an-existing-crate).

### The prefix

Every C symbol starts with the crate's library name (`[lib] name`, else the
package name with `-` mapped to `_`), which the attributes read from
`CARGO_CRATE_NAME` as they expand. The rest of this page writes that prefix as
`{p}`. The `macro-tour` crate exports
`macro_tour_add`, `macro_tour_Book_new`, `macro_tour_error_clear`, and so on,
and builds `libmacro_tour.so`.

The CLI derives the same prefix from `cargo metadata`, and it isn't
configurable: setting `[package] c_prefix` or `library` in `weaveffi.toml` for
a Rust producer is an error.

Use only lowercase letters, digits, and single underscores between them in the
library name. The CLI changes any other name, such as `MyLib` to `mylib` or
`_core` to `core`, so the bindings look for symbols that the library doesn't have
([issue 192](https://github.com/weavefoundry/weaveffi/issues/192)).

### The runtime macro

Call `export_runtime!()` exactly once, at the crate root:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:runtime}}
```

It takes no arguments and exports the [runtime
surface](/reference/abi/#runtime-surface) under the crate's prefix
(`abi_version`, the error helpers, `alloc`, `run_free`, the cancel token
functions, and `debug_live`). A crate that forgets the call fails to compile at its
first exported item with "could not find `__weaveffi` in the crate root".

### One namespace

Rust modules organize the source; they don't scope exported names. A
declaration in any module or file joins the library's one namespace, so every
exported record, enum, error domain, interface, callback interface, and free
function needs a name unique across the crate.

If two items have the same name, the build fails with a `symbol ... is already
defined` error on the second one.
(`cargo check` doesn't generate symbols, so it doesn't catch this.)

## The attributes

| Attribute | On | Effect |
|-----------|----|--------|
| `#[weaveffi::export]` | a `fn` or `async fn`; an inherent `impl` block of an interface | Exports a free function, or every `pub fn` of the block as a constructor, method, or static. |
| `#[weaveffi::record]` | a struct with named fields | A record, crossing by value in a [value buffer](/reference/value-buffers/). |
| `#[weaveffi::enumeration]` | an enum | A C-style enum (unit variants, crossing as an `int32_t`) or a rich enum (variants with named fields, crossing in a value buffer). |
| `#[weaveffi::error]` | an enum with explicit positive discriminants | An error domain. Generates `Display` and `std::error::Error` unless written `#[weaveffi::error(no_display)]`. |
| `#[weaveffi::interface]` | a struct | A reference-counted object type, which must be `Send + Sync`. Export its methods with `#[weaveffi::export]` on its `impl` blocks. |
| `#[weaveffi::callback_interface]` | a `Send + Sync` trait | A method set the consumer implements, accepted as `Arc<dyn Trait>` or `Option<Arc<dyn Trait>>`. |
| `#[weaveffi::custom(repr = R, lift = f, lower = g)]` | a type alias or a struct | A type that crosses the ABI as `R`. |
| `weaveffi::export_runtime!()` | the crate root, once | The runtime symbols and the crate's tag type. |

Two helper attributes refine an item: `#[weaveffi(skip)]` leaves a `pub fn`
of an exported `impl` block out of the bindings, and
`#[weaveffi(message = "...")]` sets an error code's message template. Doc
comments flow into the IDL and every binding, and
`#[deprecated(note = "...")]` becomes the IDL's `deprecated:` text and each
language's deprecation marker.

Only tagged items are exported; private helpers, `use` items, and state are
left alone. A type that they use can be declared in another module, behind a type alias,
or (for a custom type) in another crate.

Some types the macros recognize only as written, so don't hide them behind an alias:

- `weaveffi::Iter<T>`, `CancelToken`, and `Arc<dyn Trait>`;
- a borrowed parameter (`&T` or `Option<&T>`);
- what a constructor returns (`Self`, `Arc<Self>`, the type's name, or a `Result` of
  one). With an alias such as `BookResult<Self>`, it's exported as a static, without a
  warning ([issue 137](https://github.com/weavefoundry/weaveffi/issues/137)).

## Types

In the table below, a **run** is a pointer and a byte length passed by value, a
[value buffer](/reference/value-buffers/) is a serialized value inside one, and
`-3` is the runtime's code for a value it couldn't accept. [Errors and
Memory](/guides/errors-and-memory/) explains all three.

| Rust | IDL | Crosses the ABI as |
|------|-----|--------------------|
| `i8`..`i64`, `u8`..`u64`, `f32`, `f64`, `bool` | same | the scalar; a `bool` is a C `bool`, checked to be `0` or `1` |
| `usize`, `isize` | `u64`, `i64` | the scalar, range-checked on the way in (out of range is `-3`) |
| `#[weaveffi::enumeration]` C-style enum | the enum | `int32_t`, checked to be a declared value |
| `Option<T>` of any of those | `T?` | a `{p}_opt_{prim}` struct (an optional enum is a `{p}_opt_i32`) |
| `String`, `&str` | `string` | a `{p}_run` of UTF-8 |
| `char` | `string` | a run holding exactly one Unicode scalar value (anything else is `-3`) |
| `Vec<u8>`, `&[u8]` | `bytes` | a run of raw bytes |
| `Vec<T>` or `&[T]` of `i8`, `i16`, `i32`, `i64`, `u16`, `u32`, `u64`, `f32`, `f64`, `usize`, `isize` | `[T]` (`[u64]` for `usize`, `[i64]` for `isize`) | a typed array: a run of packed elements |
| `#[weaveffi::record]` struct, rich enum | the type | a run holding a value buffer |
| every other `Option<T>`, `Vec<T>`, `&[T]`, and `HashMap<K, V>` or `BTreeMap<K, V>` | `T?`, `[T]`, `{K:V}` | a run holding a value buffer |
| `&T`, `Arc<T>`, `Option<&T>`, `Option<Arc<T>>` of an interface `T`; `Self` or `T` as a return | `T`, `T?` | an object pointer |
| `Arc<dyn Trait>`, `Option<Arc<dyn Trait>>` of a callback interface | `Trait`, `Trait?` | a `{p}_{Trait}` `{ctx, vtable}` struct (parameters only) |
| `weaveffi::Iter<T>` | `iter<T>` | an iterator pointer (returns only) |
| a `#[weaveffi::custom]` type | its repr | as its repr |
| `weaveffi::CancelToken` | none: it makes the function `cancellable` | the launcher's cancel-token slot |

How a type crosses never changes its IDL spelling or its surface type in a
binding: `i64?` is an optional integer and `[f64]` a list of doubles in every
language. Only the transport differs, and inside a value buffer every type
uses the buffer encoding.

Objects compose with every buffered shape, so `Vec<Arc<T>>`, `Option<Arc<T>>`,
an `Arc<T>` record field, and `weaveffi::Iter<Arc<T>>` all work.

### References

A reference (`&str`, `&[u8]`, `&[f64]`, `&Contact`, `&Book`) is a calling
convention, not an IDL distinction: the generated function lends the converted
argument for the call. A `&[T]` of a typed-array element reads the caller's
array in place, except `&[usize]` and `&[isize]`, which are converted into a
copy.

:::caution[Don't keep a borrowed argument]
`&'static str` and `&'static self` compile, but the reference is valid only for the
call or, for `self`, while the object is alive. Code that keeps one reads freed memory
([issue 146](https://github.com/weavefoundry/weaveffi/issues/146)). To keep a value, take a
`String`, or `self: Arc<Self>`.
:::

### Rejected arguments

An argument that fails a check in the table fails the call with `-3` and a
message of the form `{param}: {message}`. For an enum or a `char` passed
directly, the message quotes the rejected value:

- `value: "ab" is not a valid char`
- `mode: 7 is not a valid Mode`

### Types that don't cross

A type without a WeaveFFI crossing (`u128`, a raw pointer, a `Box<T>`, a
struct without an attribute) fails to compile, with a trait error naming the
type or, for the shapes the attributes recognize, a message saying what to
use instead. This is what to use for common ones:

| You have | Use |
|---|---|
| a returned `&str`, `Cow<str>`, or `Arc<str>` | `String` |
| a returned `&T` of an interface | `Arc<T>`, with the object stored as an `Arc` |
| a returned `Option<T>` or `Vec<T>` of an interface | `Option<Arc<T>>` or `Vec<Arc<T>>` |
| `&[&str]` | `&[String]` |
| an explicit lifetime (`fn f<'a>`) | an elided one (`&str`) |
| a record that borrows | a record that owns its fields |
| a generic parameter or `impl Trait` | one concrete type |
| a closure | a [callback interface](#callback-interfaces) with one method |
| a returned `impl Iterator` | [`weaveffi::Iter<T>`](#iterators); if the iterator borrows, collect its items into a `Vec` first |
| a builder, whose methods take `self` | a constructor that takes a record of options |
| a returned `impl Stream` | an object with an [async `next` method](/guides/async/#declaring-async-functions) |
| a returned `Arc<dyn Trait>` that Rust implements | an [interface](#interfaces) that holds it, such as `struct Backend(Box<dyn Storage + Send + Sync>)` |
| a tuple | a record |
| `HashSet<T>` | `Vec<T>`, or a custom type with that repr |
| `PathBuf` | `String`, or a custom type with that repr |
| `Duration` | a custom type with a `u64` repr, such as milliseconds |
| `SystemTime`, or a date from another crate, such as `chrono::DateTime<Utc>` | a custom type with an `i64` repr, such as milliseconds since 1970 |
| `[u8; 32]` | a newtype struct declared as a custom type with a `Vec::<u8>` repr |
| `u128` | a custom type with a `String` repr |

[Custom types](#custom-types) explains the repr, and has a caution about lists
and optionals of a type whose repr is a number.

## Functions

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:functions}}
```

A function's parameters are plain names whose types are values (`T`),
borrows (`&str`, `&[f64]`, `&Contact`, `&Book`, `Option<&T>`), or callback
interfaces. It returns nothing, a value, a `weaveffi::Iter<T>`, or a
`Result` of one. These export `macro_tour_add`, `macro_tour_word_count`, and
`macro_tour_mean`:

```c
int32_t macro_tour_add(int32_t a, int32_t b, macro_tour_error* out_err);
uint64_t macro_tour_word_count(macro_tour_run text, macro_tour_error* out_err);
macro_tour_opt_f64 macro_tour_mean(macro_tour_run values, macro_tour_error* out_err);
```

An exported function can't be generic, and a parameter named `self`, `ctx`,
`out_err`, `callback`, `context`, or `cancel_token` collides with a slot the C
ABI adds. [Troubleshooting](/guides/troubleshooting/#validation-errors) shows the
errors this gives.

## Errors

A `Result<T, E>` return makes the callable fallible with return type `T`
(`Result<(), E>` returns nothing), and `E` decides what it throws.

### Error domains

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:errors}}
```

When `E` is a `#[weaveffi::error]` enum, the callable is `throws: E` in the
IDL, and every binding raises a typed error for each code, with the code's
fields as properties. `Book::add` below returns
`Result<Contact, BookError>`.

- **Codes.** Each variant's discriminant is its stable code: explicit,
  positive, and unique within the domain. A variant may carry named fields,
  which travel as the error's payload (a [value
  buffer](/reference/value-buffers/) of the fields); Rust then requires the
  enum to be `#[repr(i32)]`. A field can't reach an interface, directly or
  through a record or rich enum; the CLI's validator reports it as
  `ObjectInErrorPayload`.
- **Messages.** The macro generates `Display` and `std::error::Error`, so the
  enum must implement `Debug`. A variant's message is its
  `#[weaveffi(message = "...")]` template, which may interpolate the variant's
  fields by name (`{id}`, or `{id:?}` for `Debug`), else the first line of its
  doc comment, else the variant name.
  `BookError::NotFound { id: 99 }.to_string()` is `no contact with id 99`, the
  message every binding's error carries.
- **Your own `Display`.** To write `Display` yourself (with thiserror, say),
  write `#[weaveffi::error(no_display)]`. The macro then generates neither
  `Display` nor `std::error::Error`, and the enum must implement `Display`.
- **Names.** Code values only need to be unique within their domain (two
  domains may both use `1`), but code names must be unique across the whole
  library (`DuplicateErrorCodeName`), because several targets flatten them into
  one namespace.
- **Open domains.** Adding a code later never breaks a deployed binding, which
  reports an unknown code as the domain's base error with its code and message.

### Untyped errors

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:untyped}}
```

When `E` is an untyped error, the callable is `throws: any`: a failure
reports the runtime code `-1` with `E`'s `Display` text as the message, and
bindings raise the package's root error. The untyped errors are
`weaveffi::Error`, `String`, `&'static str`, `std::io::Error`,
`Box<dyn std::error::Error>` (with or without `+ Send + Sync`),
`weaveffi::ForeignError`, and, with the `weaveffi` crate's `anyhow` feature,
`anyhow::Error`. Every `std::error::Error` converts into `weaveffi::Error`
with `?`, which is the easy way to return any other error type. To make one from a
message, write `weaveffi::Error::msg("...")`.

A function that returns a plain `T` can't fail. A panic in producer code is
caught at the boundary and reported as code `-2`, which bindings treat as a
bug (see [Errors and Memory](/guides/errors-and-memory/#the-trap-policy)).

## Records and enums

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:types}}
```

A record or rich enum crosses as a value buffer. A C-style enum crosses as its
`int32_t` discriminant, which the producer checks against the declared values
(any other is a marshalling failure, `-3`). None of them exports a C function.

- **Discriminants.** A variant's discriminant is its `= value`, an integer
  literal that fits in an `i32`, or one more than the previous variant's
  (`Kind::Other` is `11`). A rich enum's discriminants are the tags in its
  buffer encoding. Rust requires `#[repr(i32)]` on a rich enum that sets any of
  them.
- **Fields.** A field may be any value type, including `usize`, `char`, a
  custom type, and an object. Private fields cross too. A rich enum's variants use named fields or none
  (tuple variants are rejected).
- **Recursion.** A record or rich enum may contain itself, or a type that
  contains it, through a `Vec` or map, as in `children: Vec<Node>`.
- **Closed types.** Adding a field or a variant later breaks deployed bindings,
  although adding an error code doesn't (see [Change a published
  API](/guides/packaging/#change-a-published-api)).
- **Generics.** Records, enums, error domains, interfaces, and callback
  interfaces can't be generic.

## Custom types

A custom type crosses the ABI as another type, its *repr*, and converts at
the boundary with two functions you name. Declare it on a type alias (which
may name a foreign type, such as `std::time::Duration` or `uuid::Uuid`) or
on a struct:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:custom}}
```

- `repr` is a type that crosses on its own (`String`, an integer, a record,
  `Vec::<u8>`, ...). It's parsed as an expression, so write a generic repr with
  a turbofish or through a type alias. The IDL, the contract, and every binding
  see the repr, so `email_domain` takes and returns a `string` in the IDL, and
  a `Timeout` parameter is a `u64`.
- `lift: fn(R) -> Result<T, E>` with `E: Display` runs on the way in. A failure
  fails the call with the marshalling code `-3` and `E`'s message, prefixed
  with the parameter's name (`email: "ada" is not an email address`). Inside a
  value buffer (an optional, a list, a map, or a record field), `E`'s message is
  lost, and the error says only that a custom type rejected its value.
- `lower: fn(&T) -> R` runs on the way out.

A custom type works as a parameter, return, async result, iterator item,
callback parameter or return, map value, map key (if its repr [can be
one](/reference/idl/#map-keys)), and record, rich-enum, or error-payload field.
Bindings expose the repr; mapping it to a language's own
type is up to the consumer.

:::caution
Don't use `Option<T>` or `Vec<T>` of a custom type directly as a parameter or
return when its repr is a number, a `bool`, or a C-style enum. The generated
bindings and the runtime disagree on how those cross, which can corrupt values
or crash the process
([issue 66](https://github.com/weavefoundry/weaveffi/issues/66)). They're fine
inside a record or a map, or when the repr is a `String`.
:::

## Interfaces

An interface is shared across the boundary (by consumer wrappers, records,
collections, and in-flight async calls), so the type must be `Send + Sync`
and keeps mutable state behind interior mutability. Export its members with
`#[weaveffi::export]` on an inherent `impl` block (not a trait `impl`, and
not a generic one).

`Book` uses the `Listener` trait and two private helpers from [Callback
interfaces](#callback-interfaces), so if you're following along, the crate won't
compile again until you add that section's code:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:interface}}
```

### Members

Each `pub fn` of an exported block is classified by its signature:

- a **constructor** has no receiver, isn't `async`, and returns the
  interface: `Self`, `Arc<Self>`, or the type by name, optionally in a
  `Result`;
- a **static** has no receiver and returns anything else, or is an
  `async fn`;
- a **method** takes `&self` or `self: Arc<Self>` (`&mut self` and `self` by
  value are rejected: objects are shared).

An interface may have several exported `impl` blocks. This one adds `Book`'s
methods, and later sections add its iterator, callback, and async members:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:methods}}
```

Constructors are synchronous, so an `async fn` without a receiver that
returns the interface (`Self`, `Arc<Self>`, or the type by name, optionally
in a `Result`) is an async static factory. A free `async fn` returning the
object works too (the `kvstore` sample's `open_store`).

### Members that aren't exported

Methods in an `impl` block without `#[weaveffi::export]` aren't exported. If another block
of the interface has the attribute, nothing warns you ([issue
183](https://github.com/weavefoundry/weaveffi/issues/183)).

A private `fn`, or a `pub fn` marked `#[weaveffi(skip)]`, isn't exported, so a
public helper whose signature can't cross the ABI (a guard, a closure, a
borrowed iterator) stays usable from Rust:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:skip}}
```

Check the spelling: the macro ignores a word it doesn't know, so a typo such as
`#[weaveffi(skp)]` exports the method without a warning ([issue
134](https://github.com/weavefoundry/weaveffi/issues/134)).

### Passing objects

- An `&T` parameter is borrowed for the call.
- An `Arc<T>` parameter (or `Option<Arc<T>>`) is a new strong reference taken
  for you, so you may store it.
- A by-value `T` parameter doesn't compile.
- An object you return transfers one strong reference to the consumer.

`#[weaveffi::interface]` also exports `{p}_{Type}_clone` and `_destroy`, which add
and release a reference. Every binding wraps the reference in a class that
releases it exactly once:

```c
typedef struct macro_tour_Book macro_tour_Book;
macro_tour_Book* macro_tour_Book_new(uint32_t capacity, macro_tour_error* out_err);
macro_tour_run macro_tour_Book_add(const macro_tour_Book* self, macro_tour_run name,
                                   macro_tour_run email, macro_tour_Kind kind,
                                   macro_tour_error* out_err);
macro_tour_Book* macro_tour_Book_clone(const macro_tour_Book* self);
void macro_tour_Book_destroy(macro_tour_Book* self);
```

## Iterators

Return `weaveffi::Iter<T>` (built with `Iter::new` from anything
`IntoIterator` whose iterator is `Send + 'static`) when the consumer should
pull elements lazily instead of receiving a materialized list:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:iterator}}
```

It may be wrapped in a `Result`, and `T` may be any value type, including an
object, an optional scalar, or a typed array (`weaveffi::Iter<Option<i64>>`,
`weaveffi::Iter<Vec<i32>>`). Iterators are returns of synchronous callables
only: an `Iter` parameter, a nested `Iter`, and an async function returning
one are rejected. Each binding pulls one element per step of its own
iteration idiom and releases the iterator exactly once.

## Callback interfaces

A callback interface is the inverse of an interface: the consumer implements
it and the producer calls it, from any thread, for as long as it holds the
`Arc`. When the last clone drops, the consumer's release hook runs exactly
once (on whichever thread drops it).

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:callback}}
```

Accept one as `Arc<dyn Trait>`, or `Option<Arc<dyn Trait>>` when the
consumer may pass none:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:subscribe}}
```

`Book`'s methods reach its listeners through two private helpers, which aren't
exported because their `impl` block has no attribute:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:helpers}}
```

The rules:

- The trait isn't generic, has at least one method, and has no associated types or
  constants. The receiver is `&self`, and methods are synchronous. Declare it
  `Send + Sync`, so your crate can keep an implementation and call it from any thread; the
  macro doesn't check. It can't require any other trait that the generated implementation
  lacks, such as `Debug`.
- Parameters may be any value type, borrowed (`&str`, `&Contact`) or owned.
  Strings, bytes, typed arrays, and buffered values are lent to the consumer
  for the call; an object parameter moves one strong reference to the
  consumer, so it's spelled `Arc<T>` (or `Option<Arc<T>>`). `&mut`
  parameters are rejected.
- Every method returns `Result<T, E>`, because the consumer's implementation
  can fail. A plain `T` is a compile error, and so is an alias such as
  `std::io::Result<T>` (which an exported function may return).
- `T` is `()` or any value type, including an object (`Arc<T>`, or
  `Option<Arc<T>>` when the consumer may return none). The consumer allocates a
  returned run with `{p}_alloc`, and the runtime adopts it for you.
- `E` is a `#[weaveffi::error]` domain that implements
  `From<weaveffi::ForeignError>`, or an untyped error: `weaveffi::ForeignError`,
  `weaveffi::Error`, `Box<dyn std::error::Error>` (with or without `Send + Sync`), or
  `anyhow::Error`.
- Don't name a method `free`, `size`, or `flags`, which the vtable uses itself ([issue
  85](https://github.com/weavefoundry/weaveffi/issues/85)).
- A callback interface is valid only as a parameter of a function or an
  interface member, never in a return, a record, a collection, or another
  callback.

### Callback errors

The error type decides what the method throws:

- When `E` is a `#[weaveffi::error]` domain, the method is `throws: E`
  (`approve` above). The consumer may fail with one of `E`'s codes, fields
  included, and it arrives as that typed variant, its message rendered by your
  `Display` from the fields. Any other consumer failure (an untyped exception,
  a code `E` doesn't declare) reaches `E` through `From<ForeignError>`.
- When `E` is an untyped error (`ForeignError` itself, as in `on_change`), the
  method is `throws: any`, and every consumer failure goes through
  `From<ForeignError>`.

`BookError` maps foreign failures into its own `ListenerFailed` code, so
`Book::add` uses `?` on a listener's typed `Rejected` and on any other
listener failure alike, and the original caller sees a typed `BookError`
either way.

`ForeignError` is what the runtime hands to `From`: the consumer's `message`
and a `code`, which is one of:

- `-4` when the consumer's implementation failed, when its bindings are too old to
  have the method, or when a
  [thread-affine](/guides/errors-and-memory/#thread-affine-callbacks) vtable was
  called off its thread;
- `-3` when it returned a value the runtime couldn't accept.

### Locks and callbacks

Don't hold a lock across a callback call: the consumer's implementation may
call back into your library and wait on the same lock. Snapshot the state
you need, release the lock, then call out, as `Book::add` does.

## Async functions and cancellation

An `async fn` (a free function, method, or static) becomes a C function that
returns immediately and a completion callback that fires exactly once. A
trailing `weaveffi::CancelToken` parameter makes it cancellable:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:async}}
```

The runtime polls the future on Tokio by default, but your crate needs its own
dependency to call `tokio::time::sleep`:

```bash
cargo add tokio --features time
```

When the consumer cancels, the runtime drops your future at its next
suspension point and completes the call with code `-5`; you don't need to
poll the token. Call `cancel.is_cancelled()` only in work that dropping the future
doesn't stop, such as a long loop without an `.await` or a thread that you started.

Only an `async fn` takes a `CancelToken`, as its last parameter. An async function
can't be a constructor, return an iterator, or borrow an optional parameter (take
`Option<T>` by value), and its future must be `Send`, so don't hold a
`std::sync::MutexGuard` or an `Rc` across an `.await`. [Async and
Cancellation](/guides/async/#declaring-async-functions) says what to do instead, and
covers the executors and the C shape.

## Export an existing crate

If Rust programs already depend on the crate, leave it alone, and write a small
*binding crate* that depends on it and wraps what you want to export. That's also the
only choice when the crate isn't yours. Tagging the crate itself affects its Rust users:

- **Dependencies.** They compile `weaveffi` and its macros, about 20 crates altogether,
  and need Rust 1.89 or newer.
- **API.** Some of it has to change before it can cross. For example, an exported method
  can't take `&mut self`, and an error code can't hold a `std::io::Error`.
- **Linking.** If a program ends up with two versions of the crate, both define the same
  C symbols, and the program may not link ([issue
  196](https://github.com/weavefoundry/weaveffi/issues/196)).

If you tag it anyway, you can make `weaveffi` an optional dependency and write each
attribute as `#[cfg_attr(feature = "ffi", weaveffi::export)]`. Put `#[cfg(feature =
"ffi")]` on `weaveffi::export_runtime!()`, and `ffi` in [`[build]
features`](#conditional-compilation-and-features). `cfg_attr` doesn't work around
`#[weaveffi(skip)]` or `#[weaveffi(message = "...")]` ([issue
194](https://github.com/weavefoundry/weaveffi/issues/194)), so move a method that you'd skip to
an `impl` block without the attribute.

### Write a binding crate

Everything you export has to be tagged in the binding crate itself. A `pub use` of
another crate's item exports nothing, even if that crate tags it. Wrap each kind of item
like this:

- **Functions.** Write a short exported function that calls the original.
- **Structs that hold data.** Declare a record with the same fields, and make the
  original a [custom type](#custom-types) that crosses as that record. Your
  exported functions can then take and return the original, and consumers see
  the record:

  ```rust
  #[weaveffi::record]
  pub struct PointRecord {
      pub x: f64,
      pub y: f64,
  }

  #[weaveffi::custom(
      repr = PointRecord,
      lift = |p: PointRecord| Ok::<_, String>(geometry::Point { x: p.x, y: p.y }),
      lower = |p: &geometry::Point| PointRecord { x: p.x, y: p.y }
  )]
  pub type Point = geometry::Point;

  /// The point halfway between two others.
  #[weaveffi::export]
  pub fn midpoint(a: Point, b: Point) -> Point {
      geometry::midpoint(&a, &b)
  }
  ```

  An enum works the same way, but see the [caution](#custom-types) about lists and
  optionals of one.
- **Errors.** Declare an [error domain](#error-domains) and convert the original to it.
  An exported function can then return `Result<T, GeometryError>` and use `?`:

  ```rust
  #[weaveffi::error]
  #[derive(Debug)]
  #[repr(i32)]
  pub enum GeometryError {
      /// the file has no points
      Empty = 1,
      #[weaveffi(message = "can't read the file: {reason}")]
      Io { reason: String } = 2,
  }

  impl From<geometry::Error> for GeometryError {
      fn from(e: geometry::Error) -> Self {
          match e {
              geometry::Error::Empty => Self::Empty,
              geometry::Error::Io(e) => Self::Io {
                  reason: e.to_string(),
              },
          }
      }
  }
  ```

- **Structs with methods.** Wrap the original in an [interface](#interfaces), such
  as `pub struct Canvas(Mutex<geometry::Canvas>)`, and export the methods you
  want. The `Mutex` lets an exported `&self` method call one that takes
  `&mut self`. For a builder, export a constructor that takes a record of options.
- **Traits that the app implements.** Declare a [callback
  interface](#callback-interfaces) with the same methods, each returning a `Result`, and
  implement the original trait for a struct that holds one, such as
  `struct AppSnap(Arc<dyn SnapCallback>)`. Decide there what happens if the callback
  fails. If the original calls it while your `Mutex` is locked, a callback that uses the
  same object [deadlocks](#locks-and-callbacks), so say so in its documentation.

In the conversions, name every field and variant instead of writing `..` or `_`, so that
the compiler tells you when the original changes. (An enum marked `#[non_exhaustive]`
needs a `_` arm anyway.) The exported functions are still ordinary Rust functions, so
`cargo test` can call them.

The bindings take their names and version from the binding crate. To ship `geometry-ffi`
as `geometry`, set [`[package] name`](/guides/config/#package) to `geometry` in its
`weaveffi.toml` before the first release. That alone changes what users install, but
Python users, for example, still write `import geometry_ffi`. So also change the crate's
library name, and rename the dependency, in `Cargo.toml`:

```toml
[lib]
name = "geometry"

[dependencies]
geometry-core = { package = "geometry", version = "1" }
```

Your Rust code then calls `geometry_core::midpoint`. Without the renamed dependency,
doctests don't compile. If both crates are in one workspace, run `cargo doc` with `-p`,
because `cargo doc --workspace` fails when two libraries have the same name.

Any `#[no_mangle] extern "C"` functions you wrote by hand keep working beside the
exports, but they aren't in the generated header or bindings.

## Conditional compilation and features

You can put `#[cfg]` on an exported item, or on a member of an exported `impl` block, and
the bindings follow it. If a build compiles an item out, its C functions, its [contract
functions](/reference/abi/#the-contract), and its
[metadata](/guides/extract/#how-the-api-is-embedded) go too. This method exists only in a
build with the crate's `admin` feature, which `Cargo.toml` declares with `admin = []`
under `[features]`:

```rust
{{#include ../../../examples/macro-tour/src/lib.rs:conditional}}
```

Put the features you ship in `[build] features` in `weaveffi.toml`, so that `generate`,
`build`, and `package` all use them. (The other keys are `all_features` and
`no_default_features`.) For one run, pass `-F`/`--features`, `--all-features`, or
`--no-default-features` instead.

If the features differ, the bindings may not load the library. After
`weaveffi generate -F admin`, the bindings have `purge`, and a library built without
`admin` fails their contract check with "`Book.purge` is missing from the library". The
reverse is fine: a library may have declarations that the bindings don't.

## Logs and crash reports

WeaveFFI prints nothing itself. Output from the `log` and `tracing` crates goes
nowhere until something installs a logger, so export a function that does. To
hand messages to the app, take a callback interface. This example sends panics,
and your own `log::Log` implementation can use the same sink:

```rust
/// Where the library sends its messages.
#[weaveffi::callback_interface]
pub trait LogSink: Send + Sync {
    fn log(&self, message: String) -> Result<(), weaveffi::Error>;
}

/// Send panics to `sink`, with the file and line where they happened.
#[weaveffi::export]
pub fn set_log_sink(sink: Arc<dyn LogSink>) {
    std::panic::set_hook(Box::new(move |info| {
        let _ = sink.log(info.to_string());
    }));
}
```

The panic hook matters because the error a consumer catches has the panic's
message but not its location. Rust prints the location to standard error, which
Android discards. The hook runs on the thread that panicked. If that isn't the
JavaScript thread, a sink written in Node.js [waits for the event
loop](/generators/node/#threading), and can deadlock.

The hook replaces Rust's own, so `RUST_BACKTRACE=1` no longer prints a stack trace. To
keep one, add `std::backtrace::Backtrace::force_capture()` to the message.

To read crash reports from native code, set `debug = "line-tables-only"` and
`split-debuginfo = "packed"` in the profile you ship. On macOS, keep
`lib{library}.dylib.dSYM` from `target/<triple>/release/deps/` for each release,
because `weaveffi build` doesn't copy it. On Windows, keep `{library}.pdb` from
`target/<triple>/release/`. On Linux and Android, the line tables stay
in the library itself, so leave out `strip = true` or keep an unstripped copy.

## Leak checks

The `weaveffi` crate's `leak-check` feature counts object references, foreign
callbacks, iterators, cancel-token references, and runs (including error
messages):

```toml
[dependencies]
weaveffi = { version = "{{version}}", features = ["leak-check"] }
```

`{p}_debug_live(kind)` then reports each count, which should be zero when the consumer is
done. [Finding leaks](/guides/troubleshooting/#finding-leaks) lists the kinds and what
usually causes a count that isn't. Without the feature, the symbol still exists and
returns `0` for every kind.

## What the macros reject

Each rejection is a compile error on the offending item.

### Items and the crate

| Source | Why |
|--------|-----|
| `#![forbid(unsafe_code)]` in the crate (`allow(unsafe_code) incompatible with previous forbid`) | the generated functions need unsafe code; `#![deny(unsafe_code)]` works, and still covers your own |
| a crate without `weaveffi::export_runtime!()` | every expansion names the crate's tag type, which the call defines |
| a generic function, `impl` block, or type | each exported item has one C shape |
| `#[weaveffi::export]` on a trait `impl`, or on anything but a `fn` or an `impl` | export an interface's inherent `impl` block |
| two exported items with the same name, in any modules | a library is one namespace (the second fails with `symbol ... is already defined`, in a build rather than `cargo check`) |
| `#[cfg]` on a record field, enum variant, error code, or callback method | the generated bindings can't follow it; put it on the whole item |
| arguments to any other attribute | only `error` and `custom` take arguments |

### Functions and parameters

| Source | Why |
|--------|-----|
| a returned `&str` or other reference (`missing lifetime specifier`) | the consumer keeps the value, so return an owned one, such as a `String` |
| `impl Trait` as a parameter or return (`` `impl Trait` is not allowed in paths ``) | each exported item has one C shape; [name a type](#types-that-dont-cross) |
| a parameter that isn't a plain name (a pattern) | each parameter becomes one named C slot |
| a method parameter named `this`, or some parameters named `a0`, `a1`, and so on | the names clash with the macro's own ([issue 135](https://github.com/weavefoundry/weaveffi/issues/135)); rename the parameter |
| a function, method, type, variant, callback method, or error field with a raw name (`r#match`) | it fails to link or to validate, or the bindings don't compile ([issue 136](https://github.com/weavefoundry/weaveffi/issues/136)); use another name |
| `&mut T`, `*const T`, `*mut T` parameters | take `&T` or a value and return the result; declare a pointee as an interface |
| `Box<dyn Trait>` | callbacks are shared: take `Arc<dyn Trait>` |
| a `CancelToken` that isn't the last parameter of an `async fn` | cancellation belongs to async calls |
| an `Iter` parameter, an async function returning an `Iter` | iterators are returns of synchronous callables |

### Interfaces and callback interfaces

| Source | Why |
|--------|-----|
| an interface method on `self` or `&mut self` | use `&self` or `self: Arc<Self>` with interior mutability |
| an interface that isn't `Send + Sync` (a field "cannot be shared between threads safely" or "cannot be sent between threads safely") | objects are shared across threads; use a `Mutex`, an `RwLock`, or an atomic instead of `Cell` or `RefCell`, and `Arc` instead of `Rc` |
| a callback method that's `async`, takes `&mut` parameters, or returns a plain `T` | return `Result<T, E>`, where `E` is one of the [errors a callback may use](#callback-interfaces) |
| a callback method whose error domain lacks `From<weaveffi::ForeignError>` ("the trait bound `LookupError: From<ForeignError>` is not satisfied") | [implement it](#callback-interfaces), so that a failed callback has an error to return |
| a callback trait without methods | its vtable needs at least one entry |

### Records, enums, errors, and custom types

| Source | Why |
|--------|-----|
| an empty record, or an enum without variants | each needs at least one member |
| tuple fields in a record, variant, or error code | fields need names to appear in the IDL |
| an error variant without an explicit positive discriminant | codes are stable values; `0` and negatives belong to the runtime |
| a discriminant that isn't an integer literal fitting an `i32` | it crosses as an `int32_t` |
| `#[weaveffi::error(no_display)]` on an enum without `Display` ("the trait bound `LookupError: ToString` is not satisfied") | you opted out of the generated impl, so write your own |
| `#[weaveffi::custom]` without `repr`, `lift`, or `lower` | all three are required |
| `#[weaveffi::custom]` on an alias of a type that already crosses (`type UserId = u64`) | wrap the type in a newtype instead |

The rest of the [IDL's rules](/reference/idl/#validation) (error code names
unique across domains, map key types, objects in error payloads, reserved names,
and so on) are checked by the CLI's validator whenever a command reads the API.
Run `weaveffi validate` or `weaveffi generate --check` in CI.

## See also

- [Generators](/generators/): how each language calls what you exported.
- [Packaging](/guides/packaging/): build the library for every platform and ship it.
- [Samples and Examples](/samples/): `kvstore` uses nearly every feature.
- [C ABI Contract](/reference/abi/): what the generated functions implement.
- [Rust API Map](/api/rust-map/): the items the `weaveffi` crate exports.
