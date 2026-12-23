---
title: "Stability and Versioning"
description: "How to upgrade WeaveFFI, what changed in 0.26, what the crate, IDL schema, and C ABI versions mean, and what 1.0 will promise."
---

WeaveFFI will follow [Semantic Versioning](https://semver.org/) (SemVer) from
1.0.0. Until then it's in active pre-1.0 development and any surface may change
between minor releases. Every release from 0.23 to 0.26 changed both the IDL schema and
the C ABI. This page says what the version numbers mean, what
1.0 will promise, and how to keep a downstream project steady today.

## Three version numbers

- **The crate version** is shared by every published crate (`weaveffi`,
  `weaveffi-macros`, `weaveffi-model`, `weaveffi-cli`) and by the CLI. Releases
  are cut from Conventional Commits by release-plz, which bumps it and tags
  `v{version}`.
- **The IDL schema version** (`0.13.0`) is the `version:` an IDL document
  declares, and every file it imports declares the same one. Pre-1.0, only the
  current version is accepted. A document declaring any other is rejected with
  `UnsupportedSchemaVersion`, or with a parse error if it uses keys the current
  schema doesn't have. A Rust producer's library records its schema version and
  ABI revision, and the CLI refuses to read it if either differs from the CLI's own.
- **The C ABI revision** (`6`) is what a library's `{p}_abi_version()` function
  returns (`{p}` is the library's [prefix](/reference/naming/#identity)). It
  changes only when the runtime surface, the value-buffer encoding, or a
  calling convention changes incompatibly, independently of the other two.
  Revision 6 is designed to grow additively: adding a declaration or an error
  code, or appending a method to a callback interface, never needs a new
  revision and never breaks a deployed binding. For the changes you make to your
  own library's API, see [Change a published
  API](/guides/packaging/#change-a-published-api).

## Upgrade WeaveFFI

Keep the CLI and the `weaveffi` crate on the same version, and change them together:

1. Read what changed. Before 1.0, any minor release may break your build. For 0.26, see
   [the list below](#what-changed-in-026). For later releases, start with the
   [changelog](https://github.com/weavefoundry/weaveffi/blob/main/CHANGELOG.md), which
   links to the pull request for each change.
2. Install the new CLI, set the same version of `weaveffi` in `Cargo.toml`, and
   update the version anywhere CI pins it. WeaveFFI 0.26 needs Rust 1.89 or newer (0.25
   needed 1.85).
3. If you have an IDL, set `version:` to the new schema version in every file.
4. Run `weaveffi validate`, and fix what it reports until it passes. It reads
   [`weaveffi.toml`](/guides/config/) first, and then your [IDL](/reference/idl/) or your
   crate's [attributes](/guides/producer-macro/). It doesn't report an old
   `requires_python` or `min_sdk`, so check those against the list below. For a Rust
   crate, then run `cargo test`, because `validate` doesn't compile your tests.
5. If the output directory contains `.weaveffi-cache/`, which 0.25 and earlier wrote,
   move any files of your own out, and then delete the whole output directory. Otherwise,
   old files stay behind and break the Node.js and Kotlin packages ([issue
   181](https://github.com/weavefoundry/weaveffi/issues/181)).
6. Run `weaveffi generate`, and review the diff. Every file changes, because each one
   names the WeaveFFI version.
7. If you wrote the producer by hand and the ABI revision changed, update it to match the
   new header: the [runtime functions](/reference/abi/#runtime-surface), the contract, and
   the names and signatures of your own functions. [Writing a Producer in C or
   C++](/guides/c-producer/) shows each part. For 0.26, the compiler won't catch three
   changes:
   - Functions have new names, such as `kvstore_open_store` and `kvstore_run_free`. One
     that you didn't rename still compiles, so [import the Python
     bindings](/guides/c-producer/#change-the-api) to find it.
   - A function must zero `*out_err` before anything else, because the caller may not
     have.
   - A list of numbers that's a parameter or a return no longer starts with a count. One
     inside a record still does.
8. Rebuild and publish every package together. When the ABI revision changes, new
   bindings refuse an old library, and old bindings refuse a new one. Names in the
   bindings may change too, so tell your users what to edit.

Packages you've already published keep working if they contain their library, as
most do.

### What changed in 0.26

| In 0.25 | In 0.26 |
|---|---|
| **IDL** | |
| `modules:` | Removed: put every declaration at the top level |
| `structs:`, `callback_interfaces:` | `records:`, `callbacks:` |
| `errors:` with one domain | A list of domains |
| `throws: true` | `throws:` with the domain's name, or `any` |
| An IDL in TOML | YAML or JSON |
| **Rust** | |
| `#[weaveffi::module]` | Removed: delete it |
| Methods in any `impl` of an interface | Add `#[weaveffi::export]` to every such `impl` |
| `#[weaveffi::cancellable]` | Removed: the `CancelToken` parameter is enough |
| `#[weaveffi::throws]` on a callback method | [Return the domain as the error](/guides/producer-macro/#callback-errors), and implement `From<ForeignError>` for it |
| `e.domain::<KvError>()` on a `ForeignError` | Removed: the method returns `KvError` itself, so match that |
| Your own `Display` or `Error` for an error enum, or thiserror's | Keep it with `#[weaveffi::error(no_display)]`, or delete it and [set each message](/guides/producer-macro/#error-domains) |
| An error type that implements `ErrorReport` | Removed: return an [error domain](/guides/producer-macro/#error-domains) (to pass on callback failures, implement `From<ForeignError>` for it) |
| `Project::generate()` in a `build.rs` | [`Orchestrator::run`](/guides/extract/#generating-from-a-build-script) |
| **`weaveffi.toml`** | |
| `[build] release` | `[build] profile`, which is `"release"` or `"dev"` |
| `[generators.wasm] emscripten` | Removed: delete it |
| `[generators.python] requires_python = ">=3.9"` | `">=3.10"`, or delete it |
| `[generators.kotlin] min_sdk` below 24, or not set | `24`, for Android ([issue 179](https://github.com/weavefoundry/weaveffi/issues/179)) |
| **CLI** | |
| `weaveffi dev` | `weaveffi generate --dev` |
| `weaveffi diff`, `weaveffi diff --check` | `weaveffi generate --diff`, `weaveffi generate --check` (if files differ, it exits `1`, not `2` or `3`) |
| `weaveffi extract --output` | `weaveffi extract --out`, or `-o` as before |
| `weaveffi build --target` | Removed: delete it |
| `weaveffi schema-version` | `weaveffi schema --version` |
| `--release`, `--debug` | `--profile release`, `--profile dev` |
| `build` and `package` fail if they can't build a platform | They skip it and exit `0`, so [add `--strict` in CI](/guides/packaging/#skipped-platforms-and-tools) |

**Tag every `impl` block.** If one block of an interface has the attribute and another
doesn't, the second one's methods disappear from the bindings, and nothing warns you
([issue 183](https://github.com/weavefoundry/weaveffi/issues/183)). To check, run
`weaveffi extract`, and look for every method in the output.

**Your users have to edit their code too**, mostly because the bindings no longer have
modules. They also need at least Python 3.10, Ruby 3.2, or Go 1.24. These are the usual
edits for a library `kvstore` whose module was `kv`:

| Language | In 0.25 | In 0.26 |
|---|---|---|
| C | `kvstore_kv_open_store` | `kvstore_open_store` |
| C strings, bytes, and lists | `const uint8_t* key_ptr, size_t key_len` | `kvstore_run key` |
| C, to free one of those | `kvstore_free_bytes(ptr, len)` | `kvstore_run_free(run)` |
| C lists of numbers, as parameters or returns | A count, and then the numbers | Only the numbers (the compiler won't catch this) |
| C error messages | `err.message` | `err.message_ptr` and `err.message_len`, without a NUL at the end |
| C++ | `kvstore::kv::open_store` | `kvstore::open_store` |
| Node.js, WebAssembly | `kv.openStore` | `openStore` |
| Swift | `Kv.openStore` | `openStore` |
| Kotlin | `Kv.openStore` | `Kvstore.openStore` |
| Kotlin fields | `entry.expires_at` | `entry.expiresAt` |
| .NET | `Kv.OpenStore` | `KvstoreLibrary.OpenStore` |
| .NET list fields | `entry.Tags.Length` | `entry.Tags.Count` |
| Go callback methods | `Accepts(key string) bool` | `Accepts(key string) (bool, error)`, unless an IDL declares the method without `throws` |
| Python error codes | `KeyNotFound` | `KeyNotFoundError` |
| Python record fields | `entry.tags = tags` | `entry = dataclasses.replace(entry, tags=tags)` |
| Swift `switch` on an error | A case for each code | Also `case .unknown` or `default` |

To upgrade from 0.24 or earlier, first apply the notes in [0.25's copy of this
page](https://github.com/weavefoundry/weaveffi/blob/v0.25.0/docs/src/stability.md).

## What 1.0 will cover

After 1.0.0, these surfaces change incompatibly only in a major release:

- **The CLI**: subcommands, flags, exit codes, and documented output
  formats (`validate --format json` in particular).
- **The IDL schema**: accepted keys, type syntax, and the exported JSON
  Schema.
- **Generated code**: exported symbols, signatures, type names, and package
  layouts. A patch release changes only comments and the WeaveFFI version that each file
  names; a minor release may add symbols but won't remove or rename any.
- **The C ABI revision** and the [contract](/reference/abi/) it names.
- **The public Rust API** of the published crates (the `weaveffi` crate's
  hidden runtime module, which only macro expansions name, isn't part of
  it).

## Target tiers

Every target passes the same conformance gate (real consumers against every
sample, with every leak counter at zero) before a release ships, but they
come in two tiers:

- **Tier 1**: C, C++, Swift, Kotlin, Python, Node.js, and .NET. A change to
  the ABI or the IDL lands in every Tier 1 target at once, and their
  generated APIs are what 1.0 will freeze first.
- **Tier 2**: Go, Ruby, Dart, and WebAssembly. These are fully supported and
  conformance-tested, but may lag Tier 1 on new ABI work and may change
  shape more freely before 1.0. One gap is open today: Dart's callback interfaces
  need Dart 3.13 or earlier, and [can crash the
  process](/generators/dart/#callback-crashes) even there.

## Deprecation

After 1.0, deprecation will precede removal: a deprecated feature warns for
at least one minor release (the CLI prints a diagnostic, and generators emit
each language's deprecation marker from the IDL's `deprecated:` field) and
is removed in the next major release. Post-1.0 schema bumps will ship with a
migration tool and accept more than one version.

## Determinism

Regenerating with the same WeaveFFI version from the same definition and
`weaveffi.toml` produces byte-identical output on every platform. Generators
never iterate hash maps into output, and a test regenerates the fixtures
twice and compares. Non-determinism is a bug; please report it with the
definition that triggers it.

## CI workflow

Pin the CLI version and commit the generated output, generation records
(`{out}/.weaveffi/`) included, so an upgrade is an explicit, reviewable
change. Then gate CI on `weaveffi generate --check`, which renders in memory
and compares with the committed directory without writing anything:

```yaml
- name: Bindings are up to date
  env:
    WEAVEFFI_VERSION: "{{version}}"   # the version of `weaveffi` in Cargo.toml
  run: |
    cargo install weaveffi-cli --locked --version "=${WEAVEFFI_VERSION}"
    weaveffi validate --warn
    weaveffi generate --check
```

For a Rust producer, both commands build the crate first (see
[Library Mode](/guides/extract/)), with the features in `[build]`, so the
job needs the Rust toolchain; pass `--library <path>` to reuse a library an
earlier step built. [Project Configuration](/guides/config/#ci) explains what
`--check` prints and its exit codes.

## Documentation versions

The docs site at <https://weaveffi.com/> documents the latest release. The
documentation of each release since 0.26 also stays published under
`/v{major}.{minor}/` (for example `/v0.26/`), and the docs for the development head of `main` are under
`/dev/`. Use the version switcher in the top navigation bar to move between
releases and `dev`. A banner on every other version links back to the latest release.
(The 0.26 docs have neither.)

For an older release, read `docs/src` at its tag on GitHub, such as
[0.25.0](https://github.com/weavefoundry/weaveffi/tree/v0.25.0/docs/src).
