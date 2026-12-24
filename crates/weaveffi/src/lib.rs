//! WeaveFFI: write safe Rust, get a stable C ABI and bindings for
//! 11 languages.
//!
//! This is the one crate a Rust producer depends on. Tag the items you want
//! to export, anywhere in the crate, and call [`export_runtime!`] once at
//! the crate root. Every expansion emits the `extern "C"` functions the
//! generated bindings call, marshalling each value through this crate's
//! runtime, so you never write `unsafe` glue. Every C symbol starts with the
//! crate's name: in a crate named `calculator`, `add` below is
//! `calculator_add`.
//!
//! Start with [Getting Started](https://weaveffi.com/getting-started/), which
//! builds a library and calls it from C and Python. The [producer macro
//! guide](https://weaveffi.com/guides/producer-macro/) covers every attribute.
//!
//! To generate the bindings, install the `weaveffi` command with `cargo install
//! weaveffi-cli`. Run `weaveffi init` once in the crate, and `weaveffi generate`
//! after each change. Keep the command and this crate on the same version. The
//! crate needs no `crate-type`, because the command builds the dynamic library
//! itself.
//!
//! ```
//! /// The library's error domain. Its `Display` comes from the docs.
//! #[weaveffi::error]
//! #[derive(Debug)]
//! pub enum MathError {
//!     /// division by zero
//!     DivisionByZero = 1,
//! }
//!
//! /// Add two integers, wrapping on overflow.
//! #[weaveffi::export]
//! pub fn add(a: i32, b: i32) -> i32 {
//!     a.wrapping_add(b)
//! }
//!
//! /// Divide, reporting division by zero through the ABI's error channel.
//! #[weaveffi::export]
//! pub fn div(a: i32, b: i32) -> Result<i32, MathError> {
//!     a.checked_div(b).ok_or(MathError::DivisionByZero)
//! }
//!
//! /// Parse an integer; every `std::error::Error` converts into
//! /// `weaveffi::Error` (`throws any`).
//! #[weaveffi::export]
//! pub fn parse(text: &str) -> Result<i64, weaveffi::Error> {
//!     Ok(text.parse()?)
//! }
//!
//! // The runtime symbols (memory, errors, cancel tokens), once per crate.
//! weaveffi::export_runtime!();
//! # fn main() {}
//! ```
//!
//! The attributes also embed the API in the built library, which is what
//! `weaveffi generate` reads to emit the header and bindings, so the
//! producer and the bindings can't drift: the bindings describe exactly what
//! the library was compiled with. A library is one namespace: every
//! exported name is unique across the crate.
//!
//! # What you get
//!
//! * [`macro@export`]: export a free function, or every `pub fn` of an
//!   `impl` block of an interface (constructors return `Self`; methods take
//!   `&self`; `#[weaveffi(skip)]` leaves one out). An `async fn` is
//!   asynchronous; a `Result`-returning function throws its error type, a
//!   [`macro@error`] domain or an untyped error ([`Error`], `String`,
//!   `std::io::Error`, ...). An `async fn` whose last parameter is a
//!   [`CancelToken`] is cancellable.
//! * [`macro@record`]: a struct crossing by value.
//! * [`macro@enumeration`]: a C-style enum, or one with data-carrying
//!   variants.
//! * [`macro@interface`]: a reference-counted object type, passed as `&T`
//!   or `Arc<T>` and returned as `Self`, `T`, or `Arc<T>`.
//! * [`macro@error`]: an error domain, with a generated `Display` (from
//!   `#[weaveffi(message = "...")]` templates or the variants' docs) and
//!   `std::error::Error`.
//! * [`macro@callback_interface`]: a trait the consumer implements, accepted
//!   as `Arc<dyn Trait>` (or `Option<Arc<dyn Trait>>`).
//! * [`macro@custom`]: a type that crosses as another (its repr), converted
//!   with your functions; it may be a foreign type such as `uuid::Uuid`.
//! * [`set_spawner`]: install the executor async exports run on.
//! * [`export_runtime!`]: the runtime symbols and the crate's tag type,
//!   once, at the crate root.
//!
//! # Features
//!
//! * `tokio` (default) runs exported `async fn`s on Tokio: the current
//!   runtime when a launcher is called from inside one, otherwise a
//!   multi-thread runtime created on first use. Turn on the Tokio features
//!   that your futures need, such as `time` or `net`, in your own dependency on
//!   `tokio`. Without this feature, each async call runs on a thread of its
//!   own, and a future that awaits Tokio's I/O or timers panics, which fails
//!   the call with code `-2`. [`set_spawner`] overrides either. On `wasm32`,
//!   calls are polled inline, and one that has to wait fails. The [async
//!   guide](https://weaveffi.com/guides/async/) compares the choices.
//! * `leak-check` counts live objects, callbacks, iterators, cancel tokens,
//!   and runs, reported by `{prefix}_debug_live` so a test harness can
//!   assert a consumer released everything.
//! * `anyhow` lets a function return `Result<T, anyhow::Error>`.

#![deny(missing_docs)]
#![warn(clippy::missing_errors_doc)]
#![warn(clippy::missing_panics_doc)]
#![warn(clippy::missing_safety_doc)]
#![warn(clippy::doc_markdown)]

#[doc(hidden)]
pub mod rt;

#[doc(hidden)]
pub use rt as __rt;

// These carry their own docs, which rustdoc would join to any written here.
pub use __rt::error::Error;
pub use __rt::{set_spawner, BoxFuture, CancelToken, ForeignError, Iter, Spawner};

pub use weaveffi_macros::{
    callback_interface, custom, enumeration, error, export, export_runtime, interface, record,
};
