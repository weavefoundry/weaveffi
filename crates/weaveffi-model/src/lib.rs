//! The WeaveFFI API model: everything between an API definition and code
//! generation.
//!
//! Use this crate to build a tool that reads or checks WeaveFFI APIs. To write a
//! library, depend on [`weaveffi`](https://docs.rs/weaveffi) instead; to generate
//! bindings, use [`weaveffi-cli`](https://docs.rs/weaveffi-cli). The site
//! describes the [IDL](https://weaveffi.com/reference/idl/) that this crate
//! parses and the [C ABI](https://weaveffi.com/reference/abi/) that it computes.
//!
//! ```
//! # #[cfg(feature = "idl")] {
//! use weaveffi_model::ir::CURRENT_SCHEMA_VERSION;
//! use weaveffi_model::parse::parse_api_str;
//! use weaveffi_model::pkg::Identity;
//! use weaveffi_model::validate::validate;
//!
//! let idl = format!(
//!     r#"
//! version: "{CURRENT_SCHEMA_VERSION}"
//! functions:
//!   - name: add
//!     params:
//!       - name: a
//!         type: i32
//!       - name: b
//!         type: i32
//!     return: i32
//! "#
//! );
//! let api = parse_api_str(&idl, "yaml").expect("the IDL doesn't parse");
//! let model = validate(&api, &Identity::named("calculator"), None).expect("the API isn't valid");
//! assert_eq!(model.functions[0].abi.symbol, "calculator_add");
//! # }
//! ```
//!
//! * [`ir`] holds the in-memory IR types that an IDL document or a Rust
//!   producer's metadata becomes, and [`parse`] reads the IDL text formats
//!   (YAML and JSON), resolving imports.
//! * [`validate`] checks a document against the library's
//!   [`Identity`](pkg::Identity) and builds the one [`Model`](model::Model)
//!   every generator consumes.
//! * [`ty`], [`model`], [`abi`], [`errors`], and [`pkg`] hold the resolved
//!   types and type index, the model with every C symbol and ABI signature,
//!   the C type algebra, the error naming policy, and the package identity.
//! * [`contract`] computes the contract, one fingerprint per declaration, so
//!   a stale binding refuses to load and names what changed.
//! * [`meta`] is the library metadata: the frames the producer macros embed
//!   in a library and the CLI reads back into an [`Api`](ir::Api).
//!
//! # Features
//!
//! * `idl` (default): the IDL text formats, JSON Schema derivation for the IR
//!   types, and fancy miette diagnostics. Without it the crate still provides
//!   the IR, validation, the model, the contract signature builder, and the
//!   metadata frames, which is all the producer macros need.
#![deny(missing_docs)]
#![warn(clippy::missing_errors_doc)]
#![warn(clippy::missing_panics_doc)]
#![warn(clippy::doc_markdown)]
// A few docs link to IDL-only items (the `parse` module, miette's
// `Diagnostic`); those links only resolve with the `idl` feature.
#![cfg_attr(not(feature = "idl"), allow(rustdoc::broken_intra_doc_links))]

pub mod abi;
pub mod contract;
pub mod errors;
pub mod ir;
pub mod meta;
pub mod model;
#[cfg(feature = "idl")]
pub mod parse;
pub mod pkg;
pub mod ty;
pub mod validate;
