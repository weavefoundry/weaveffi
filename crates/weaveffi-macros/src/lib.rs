//! Procedural macros that turn safe, annotated Rust into the WeaveFFI C ABI.
//!
//! Depend on the `weaveffi` crate rather than this one: it re-exports every macro
//! here.
//!
//! A producer tags the items it exports, anywhere in the crate, and calls
//! `weaveffi::export_runtime!()` once at the crate root:
//!
//! ```
//! /// Add two integers, wrapping on overflow.
//! #[weaveffi::export]
//! pub fn add(a: i32, b: i32) -> i32 {
//!     a.wrapping_add(b)
//! }
//!
//! weaveffi::export_runtime!();
//! # fn main() {}
//! ```
//!
//! Each attribute expands on its own. It emits the item's `extern "C"`
//! functions, typed through the runtime's value traits (so rustc resolves
//! every type wherever it's declared), and embeds the item's metadata frame
//! and contract function in the library. `weaveffi generate` reads the
//! frames back out of the built library, so the generated bindings describe
//! exactly what the library was compiled with. Every C symbol starts with
//! the crate's name (`CARGO_CRATE_NAME`), and a library is one namespace.
//!
//! # Attributes
//!
//! * [`macro@export`] on a function, or on an interface's `impl` block
//!   (whose `pub fn`s become constructors, methods, and statics; a
//!   `#[weaveffi(skip)]` member is left out).
//! * [`macro@record`] on a struct with named fields.
//! * [`macro@enumeration`] on a C-style enum or one with named-field
//!   variants.
//! * [`macro@error`] on an error-domain enum with explicit positive codes.
//! * [`macro@interface`] on a reference-counted object type.
//! * [`macro@callback_interface`] on a trait the consumer implements.
//! * [`macro@custom`] on a type alias or struct that crosses as another type.
//! * [`export_runtime!`] for the runtime symbols and the crate's tag.

#![deny(missing_docs)]

use proc_macro::TokenStream;

mod callback;
mod common;
mod function;
mod runtime;
mod shape;
mod types;

fn emit(
    result: syn::Result<proc_macro2::TokenStream>,
    item: proc_macro2::TokenStream,
) -> TokenStream {
    match result {
        Ok(tokens) => tokens.into(),
        // Keep the item, so its own errors and its uses still type-check
        // (and an IDE still sees it), next to the macro's error.
        Err(e) => {
            let error = e.into_compile_error();
            quote::quote!(#error #item).into()
        }
    }
}

/// Export a function, or every `pub fn` of an interface's `impl` block.
///
/// A function's parameters may be values (`T`), borrows (`&str`, `&[u8]`,
/// `&Store`, `&Entry`, `Option<&T>`), or callback interfaces
/// (`Arc<dyn Trait>`, `Option<Arc<dyn Trait>>`). It returns nothing, a
/// value, a `weaveffi::Iter<T>` (lazily pulled), or a `Result` of one,
/// whose error is a `#[weaveffi::error]` domain or an untyped error
/// (`weaveffi::Error`, `String`, `std::io::Error`, ...). An `async fn` is
/// asynchronous, and cancellable when its last parameter is a
/// `weaveffi::CancelToken`. Its future must be `Send`.
///
/// In an `impl` block, a member with `&self` (or `self: Arc<Self>`) is a
/// method, a synchronous one returning the type (`Self`, `Arc<Self>`, the
/// type by name, or a `Result` of one) a constructor, and any other a static
/// (so an async factory is a static that returns the interface). A `pub fn`
/// marked `#[weaveffi(skip)]` isn't exported.
///
/// # Examples
///
/// ```
/// use std::sync::atomic::{AtomicI64, Ordering};
///
/// #[weaveffi::interface]
/// pub struct Counter {
///     value: AtomicI64,
/// }
///
/// #[weaveffi::export]
/// impl Counter {
///     /// A constructor, because it returns the type.
///     pub fn new(start: i64) -> Self {
///         Self { value: AtomicI64::new(start) }
///     }
///
///     /// A method.
///     pub fn increment(&self) -> i64 {
///         self.value.fetch_add(1, Ordering::SeqCst) + 1
///     }
///
///     /// Not exported, so its types don't have to cross the ABI.
///     #[weaveffi(skip)]
///     pub fn raw(&self) -> &AtomicI64 {
///         &self.value
///     }
/// }
///
/// /// A free function.
/// #[weaveffi::export]
/// pub fn add(a: i32, b: i32) -> i32 {
///     a.wrapping_add(b)
/// }
/// # weaveffi::export_runtime!();
/// # fn main() {}
/// ```
#[proc_macro_attribute]
pub fn export(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::Item);
    emit(function::expand(attr.into(), parsed), copy)
}

/// Declare a record: a struct with named fields that crosses by value.
///
/// Every field crosses, private ones included, serialized in a value buffer.
#[proc_macro_attribute]
pub fn record(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::ItemStruct);
    emit(types::record(attr.into(), parsed), copy)
}

/// Declare an enum, C-style or with data-carrying variants.
///
/// A C-style enum (every variant a unit) crosses as an `int32_t`, and a rich
/// one (variants with named fields) as a value buffer. A variant's
/// discriminant is its `= value`, or one more than the previous variant's.
#[proc_macro_attribute]
pub fn enumeration(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::ItemEnum);
    emit(types::enumeration(attr.into(), parsed), copy)
}

/// Declare an error domain: an enum of stable error codes.
///
/// Every variant has an explicit positive value (its code) and may have named
/// fields (the code's payload). The macro generates `std::error::Error`, so
/// derive `Debug`, and `Display`: each variant's
/// `#[weaveffi(message = "...")]` template, which may name its fields in
/// braces, else the first line of its docs, else its name. To write both
/// yourself, use `#[weaveffi::error(no_display)]`.
///
/// # Examples
///
/// ```
/// #[weaveffi::error]
/// #[derive(Debug)]
/// #[repr(i32)] // Rust requires it when a variant has fields.
/// pub enum StoreError {
///     /// the store is closed
///     Closed = 1,
///     #[weaveffi(message = "no key named {key}")]
///     KeyNotFound { key: String } = 2,
/// }
///
/// # weaveffi::export_runtime!();
/// # fn main() {
/// assert_eq!(StoreError::Closed.to_string(), "the store is closed");
/// let missing = StoreError::KeyNotFound { key: "a".into() };
/// assert_eq!(missing.to_string(), "no key named a");
/// # }
/// ```
#[proc_macro_attribute]
pub fn error(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::ItemEnum);
    emit(types::error(attr.into(), parsed), copy)
}

/// Declare an interface: a reference-counted object type, which must be
/// `Send + Sync`. Export its `impl` block with `#[weaveffi::export]`.
#[proc_macro_attribute]
pub fn interface(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::ItemStruct);
    emit(types::interface(attr.into(), parsed), copy)
}

/// Declare a callback interface: a trait the consumer implements.
///
/// Declare the trait `Send + Sync`, with `&self` methods, and accept it as
/// `Arc<dyn Trait>` (or `Option<Arc<dyn Trait>>`). Every method returns
/// `Result<T, E>`, where `E` is a `#[weaveffi::error]` domain that implements
/// `From<weaveffi::ForeignError>`, or an untyped error such as
/// `weaveffi::ForeignError` or `weaveffi::Error`. A domain receives the
/// consumer's typed errors as its variants, and any other failure through
/// `From`.
///
/// # Examples
///
/// ```
/// use std::sync::Arc;
///
/// #[weaveffi::callback_interface]
/// pub trait Progress: Send + Sync {
///     /// Report how much is done.
///     fn on_progress(&self, percent: u32) -> Result<(), weaveffi::ForeignError>;
/// }
///
/// /// Do the work, stopping if a report fails.
/// #[weaveffi::export]
/// pub fn work(progress: Arc<dyn Progress>) -> Result<(), weaveffi::Error> {
///     for percent in [50, 100] {
///         progress.on_progress(percent)?;
///     }
///     Ok(())
/// }
/// # weaveffi::export_runtime!();
/// # fn main() {}
/// ```
#[proc_macro_attribute]
pub fn callback_interface(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::ItemTrait);
    emit(callback::expand(attr.into(), parsed), copy)
}

/// Declare a type that crosses the ABI as another type.
///
/// Write `#[weaveffi::custom(repr = R, lift = f, lower = g)]` on a struct, or
/// on an alias (`pub type Name = T;`), which may name a foreign type, such as
/// `uuid::Uuid`. Bindings see `R`. `f: fn(R) -> Result<T, E>`, with
/// `E: Display`, converts on the way in, and `g: fn(&T) -> R` on the way out.
///
/// A failed `f` fails the call with a marshalling error (`-3`). It carries
/// `E`'s message, except inside an optional, a list, a map, or a record or
/// rich-enum field.
///
/// Don't use `Option<T>` or `Vec<T>` directly as a parameter or return when
/// `R` is a number, a `bool`, or a C-style enum: that can corrupt values or
/// crash the process ([issue
/// 66](https://github.com/weavefoundry/weaveffi/issues/66)). See [custom
/// types](https://weaveffi.com/guides/producer-macro/#custom-types).
///
/// # Examples
///
/// ```
/// #[weaveffi::custom(repr = String, lift = parse_email, lower = email_text)]
/// pub struct Email(String);
///
/// fn parse_email(text: String) -> Result<Email, String> {
///     if text.contains('@') {
///         Ok(Email(text))
///     } else {
///         Err(format!("{text:?} is not an email address"))
///     }
/// }
///
/// fn email_text(email: &Email) -> String {
///     email.0.clone()
/// }
///
/// /// The part after the `@`. Bindings pass a string.
/// #[weaveffi::export]
/// pub fn domain(email: Email) -> String {
///     email.0.rsplit('@').next().unwrap_or_default().to_string()
/// }
/// # weaveffi::export_runtime!();
/// # fn main() {}
/// ```
#[proc_macro_attribute]
pub fn custom(attr: TokenStream, item: TokenStream) -> TokenStream {
    let copy = proc_macro2::TokenStream::from(item.clone());
    let parsed = syn::parse_macro_input!(item as syn::Item);
    emit(types::custom(attr.into(), parsed), copy)
}

/// Emit the runtime symbols and the tag type every WeaveFFI library needs.
///
/// Invoke it exactly once, at the crate root. The symbols are prefixed with
/// the crate's name: `{prefix}_abi_version`, `{prefix}_error_set`,
/// `{prefix}_error_set_payload`, `{prefix}_error_clear`,
/// `{prefix}_error_free`, `{prefix}_alloc`, `{prefix}_run_free`, the four
/// `{prefix}_cancel_token_*` functions, and `{prefix}_debug_live`.
#[proc_macro]
pub fn export_runtime(input: TokenStream) -> TokenStream {
    runtime::expand(input.into())
        .unwrap_or_else(syn::Error::into_compile_error)
        .into()
}
