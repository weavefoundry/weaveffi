---
title: "Export an Existing Crate"
description: "Bind a Rust crate that's already in use: write a small binding crate that wraps its functions, types, errors, and traits, or tag the crate itself."
---

If Rust programs already depend on the crate, leave it alone, because [tagging
it](#tag-the-crate-itself) affects them. Instead, write a small *binding crate* that
depends on it and wraps what you want to export. That's also the only choice when the
crate isn't yours. If the crate has no Rust users, tag it directly, as [The Rust Producer
Macros](/guides/producer-macro/) shows.

## Write a binding crate

The examples on this page export a crate named `geometry`. In the directory that contains
it, create the binding crate:

```bash
cargo new --lib geometry-ffi && cd geometry-ffi
cargo add weaveffi
cargo add --path ../geometry
weaveffi init
```

For a crate from crates.io, use `cargo add geometry` instead. Then replace the contents of
`src/lib.rs` with `weaveffi::export_runtime!();` and the items that you want to export. Run
`weaveffi generate` to build the crate and write the bindings, as for any [Rust
producer](/guides/producer-macro/#setup).

Everything you export has to be tagged in the binding crate itself. A `pub use` of
another crate's item exports nothing, even if that crate tags it. Wrap each kind of item
like this:

- **Functions.** Write a short exported function that calls the original.
- **Structs that hold data.** Declare a record with the same fields, and make the original
  a [custom type](/guides/producer-macro/#custom-types) that crosses as that record. Your
  exported functions can then take and return the original, and consumers see the record:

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

  An enum works the same way, but see the
  [caution](/guides/producer-macro/#custom-types) about lists and optionals of one.
- **Errors.** Declare an [error domain](/guides/producer-macro/#error-domains) and
  convert the original to it. An exported function can then return
  `Result<T, GeometryError>` and use `?`:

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

- **Structs with methods.** Wrap the original in an
  [interface](/guides/producer-macro/#interfaces), such as
  `pub struct Canvas(Mutex<geometry::Canvas>)`, and export the methods you want. The
  `Mutex` lets an exported `&self` method call one that takes `&mut self`. For a builder,
  export a constructor that takes a record of options.
- **Traits that the app implements.** Declare a [callback
  interface](/guides/producer-macro/#callback-interfaces) with the same methods, each
  returning a `Result`, and implement the original trait for a struct that holds one, such
  as `struct AppSnap(Arc<dyn SnapCallback>)`. Decide there what happens if the callback
  fails. If the original calls the callback while your `Mutex` is locked, a callback that
  uses the same object [deadlocks](/guides/producer-macro/#locks-and-callbacks). Say so
  in the callback interface's documentation.

In the conversions, name every field and variant instead of writing `..` or `_`, so that
the compiler tells you when the original changes. (An enum marked `#[non_exhaustive]`
needs a `_` arm anyway.) The exported functions are still ordinary Rust functions, so
`cargo test` can call them. Test an async one with `#[tokio::test]`, and pass
`CancelToken::default()` for its token.

## Name the packages

The bindings take their names and version from the binding crate. To ship `geometry-ffi`
as `geometry`, set [`[package] name`](/guides/config/#package) to `geometry` in its
`weaveffi.toml` before the first release. That alone changes what users install, but
Python users, for example, still write `import geometry_ffi`. So also change the crate's
library name, and rename the `geometry` dependency, in `Cargo.toml` (for a crate from
crates.io, keep its `version` instead of the `path`):

```toml
[lib]
name = "geometry"

[dependencies]
geometry-core = { package = "geometry", path = "../geometry" }
```

Your Rust code then calls `geometry_core::midpoint`. Without the renamed dependency,
doctests don't compile. If both crates are in one workspace, run `cargo doc` with `-p`,
because `cargo doc --workspace` fails when two libraries have the same name.

## Tag the crate itself

Tagging a crate affects the Rust programs that depend on it:

- **Dependencies.** They compile `weaveffi` and its macros, about 20 crates altogether,
  and need Rust 1.89 or newer.
- **API.** Some of it has to change before it can cross. For example, an exported method
  can't take `&mut self`, and an error code can't hold a `std::io::Error`.
- **Linking.** If a program ends up with two versions of the crate, both define the same
  C symbols, and the program might not link ([issue
  196](https://github.com/weavefoundry/weaveffi/issues/196)).

To avoid the extra dependencies, make `weaveffi` an optional one that a feature turns on:

```toml
[dependencies]
weaveffi = { version = "{{version}}", optional = true }

[features]
ffi = ["dep:weaveffi"]
```

Write each attribute as `#[cfg_attr(feature = "ffi", weaveffi::export)]`, and put
`#[cfg(feature = "ffi")]` on `weaveffi::export_runtime!()`. Then add `ffi` to [`[build]
features`](/guides/producer-macro/#conditional-compilation-and-features) in
`weaveffi.toml`. If an error enum already has its own `Display`, write
`weaveffi::error(no_display)`.

`#[weaveffi(skip)]` and `#[weaveffi(message = "...")]` don't work inside `cfg_attr`
([issue 194](https://github.com/weavefoundry/weaveffi/issues/194)). Move a method that
you'd skip to an `impl` block without the attribute, and write an error's message as its
doc comment. If the message needs a field's value, write your own `Display` instead.

Any `#[no_mangle] extern "C"` functions you wrote by hand keep working beside the
exports, but they aren't in the generated header or bindings.
