---
title: "Project Configuration"
description: "Configure project discovery, package identity, Cargo features, per-target options, generation records, and CI drift checks in weaveffi.toml."
---

A project's settings live in one `weaveffi.toml` at its root. The API
definition (a Rust producer crate or an IDL) describes only the API; this
file says where it is, what the library is called, how it's built and
packaged, and how each target is generated. Every table is optional, and
every unknown table or key is an error, so a typo fails the run instead of
being ignored.

```toml
[project]
input = "."                 # this crate, or an IDL such as "kvstore.yml"
out = "bindings"
targets = ["c", "swift", "kotlin", "python"]

[package]
version = "1.2.0"
description = "An embedded key-value store"
license = "MIT"
authors = ["Example <hello@example.dev>"]
repository = "https://github.com/example/kvstore"

[build]
platforms = ["darwin-arm64", "ios-arm64", "ios-sim-arm64", "android-arm64"]
features = ["sync"]         # features your Cargo.toml declares

[generators.swift]
name = "KVStore"
```

`weaveffi init` writes a starter file: in a Rust crate it points `input` at
the crate (`"."`); elsewhere it also writes a starter IDL.

## Discovery

With no input, the CLI looks for `weaveffi.toml` in the current directory and its
parents and reads `[project] input`, so `weaveffi generate` works from anywhere
inside the project, like `cargo build`. With an explicit input
(`weaveffi generate ./api.yml` or `weaveffi generate ./path/to/crate`), it uses
the nearest `weaveffi.toml` at or above the input. `--config <path>` names a file
explicitly. Without any file, every setting takes its default.

Commit the file next to the definition. Two checkouts with different `weaveffi.toml` files
generate different packages from the same source.

:::caution[Start a relative input with `./`]
From the project root, write `weaveffi generate ./idl/api.yml`, or give an absolute path.
If the path starts with a directory's name instead, the CLI looks for `weaveffi.toml` only
in the directories that the path names. It ignores the one in the current directory,
without a warning, and uses the defaults if it finds no other ([issue
110](https://github.com/weavefoundry/weaveffi/issues/110)). The same goes for a crate's
directory: write `./mycrate`, not `mycrate`.

From a directory below the root, leave the input out or pass `--config`, because the CLI
searches a `./` path no higher than the current directory.
:::

## `[project]`

| Key | Default | Meaning |
|-----|---------|---------|
| `input` | none | The API definition: a Rust producer crate (its directory, usually `"."`, or its `Cargo.toml`), or a `.yml`, `.yaml`, or `.json` IDL (never TOML). A crate's API is read from its built library (see [Library Mode](/guides/extract/)) |
| `out` | `bindings` | Output directory for `generate` |
| `targets` | every target | Targets to generate when `--target` isn't given (`weaveffi init` writes `["c", "python"]`) |

Paths are relative to the directory holding `weaveffi.toml`. Command-line
arguments (the input, `-o`/`--out`, `-t`/`--target`) override the table, and their
paths are relative to the current directory. The
[CLI Reference](/reference/cli/) lists every flag and the setting it overrides.

**Several libraries in one workspace.** Give each crate its own `weaveffi.toml`, next to
its `Cargo.toml`, and run the commands from there. If you set `out`, don't use one
directory for two libraries, because generating one deletes the other's bindings ([issue
185](https://github.com/weavefoundry/weaveffi/issues/185)).

A `targets` entry that isn't a target fails `generate` and `package`, so a typo
can't silently generate nothing.

## `[package]`

`[package]` resolves into the library's [identity](/reference/naming/):
the package `name` every ecosystem publishes under, the C symbol `prefix`,
and the native `library` base name. Generators derive every other name from
these three.

| Key | Meaning |
|-----|---------|
| `name` | Distribution name. Use only lowercase letters, digits, `-`, `_`, and `.`: WeaveFFI doesn't check it, and some package managers reject others ([issue 89](https://github.com/weavefoundry/weaveffi/issues/89)) |
| `version` | Version stamped into every manifest that has one (default `0.1.0`); Swift and Go manifests don't |
| `description`, `license`, `authors`, `homepage`, `repository` | Manifest metadata, written where the target's manifest supports it |
| `c_prefix` | C symbol prefix; IDL inputs only |
| `library` | Native library base name (`lib{library}.so`); IDL inputs only |
| `dist` | Where `weaveffi package` writes its artifacts (default `dist`); not part of the identity |

The rules depend on the input:

| Setting | Rust producer (a crate) | IDL |
|---------|-----------------------|-----|
| `name` | `[package] name`, else the crate's Cargo package name | `[package] name`, else the input file's name up to its first `.` |
| `prefix` | the crate's library name (`[lib] name`, else the package name with `-` mapped to `_`) | `c_prefix`, else snake-case `name` |
| `library` | same as `prefix` (the `cdylib` WeaveFFI builds) | `library`, else snake-case `name` |
| metadata | `[package]`, falling back to `cargo metadata` (workspace-inherited `version.workspace = true` included) | `[package]` |

A Rust producer's prefix is what the attributes compiled into its symbols,
so it can't be configured: setting `c_prefix` or `library` for a Rust
producer is an error. You can set the package's `name`, but choose it before your first
release: it also sets names that apps use in their code, such as the Swift module and the
.NET namespace.

## `[build]`

How a Rust producer is compiled. `profile`, the deployment targets, and
`platforms` apply to `weaveffi build` and `weaveffi package` (see
[Packaging](/guides/packaging/)); the commands that build a producer's host
library to read its API (`generate`, `validate`, and `extract`) use the
`dev` profile unless `--profile` names another.

| Key | Default | Meaning |
|-----|---------|---------|
| `features` | none | Cargo features every build of the producer enables |
| `all_features` | `false` | Build the producer with `--all-features` |
| `no_default_features` | `false` | Build the producer with `--no-default-features` |
| `platforms` | the host | Platform IDs to build when `--platforms` isn't given |
| `profile` | `"release"` | The Cargo profile `build` and `package` use (`--profile` overrides it) |
| `macos_deployment_target` | `"11.0"` | `MACOSX_DEPLOYMENT_TARGET`, and the macOS version wheel tags carry |
| `ios_deployment_target` | `"13.0"` | `IPHONEOS_DEPLOYMENT_TARGET` |
| `android_api` | `21` | The minimum Android API level, which picks the NDK compiler |
| `manifest` | the project's crate; for an IDL, the `Cargo.toml` next to `weaveffi.toml` | The producer's `Cargo.toml`, for an IDL project built from a Rust crate |

**Deployment targets don't reach the manifests.** They set what the library is
compiled for. To make the packages declare the same versions, also set
`min_macos` and `min_ios` in `[generators.swift]`.

**For Android, set `android_api = 24`,** and `min_sdk = 24` in `[generators.kotlin]`. The
[Kotlin bindings need 24](/generators/kotlin/#configuration), and NDK r31 drops the
default, 21 ([issue 171](https://github.com/weavefoundry/weaveffi/issues/171)). If you need a higher level, use it for both.

After you change a deployment target, run `cargo clean` before you build. Otherwise, Cargo
reuses the old library, and a wheel can claim to support a macOS version that its library
doesn't ([issue 88](https://github.com/weavefoundry/weaveffi/issues/88)).

**Features reach every build.** `-F`/`--features`, `--all-features`, and
`--no-default-features` on `generate`, `validate`, `extract`, `build`, or
`package` replace the three feature keys, and whichever set applies is passed
to every build of the producer: both the host build that the API is read from
and each platform's build. So a declaration behind `#[cfg(feature = "...")]` is
in the bindings exactly when it's in the libraries they load. Put the features you ship in
`[build] features`. If only `generate` has a feature, the bindings may not load the
library. If only the library has it, they load, but they lack what the feature adds.

## `[generators.<target>]`

One table per target (`c`, `cpp`, `swift`, `kotlin`, `node`, `wasm`, `python`,
`dotnet`, `dart`, `go`, `ruby`) holds that generator's options, and each
target's page under [Generators](/generators/) lists its keys.

Every target that names its package after the library spells the override
`name` (the Swift package and module, the npm package, the .NET namespace, the
Go module path, and so on). Name overrides never change which native library a
package loads (that's always the identity's `library`) or the C prefix, which
belongs to the library rather than to a target. To load a file from somewhere else, see
[Library loading](/reference/naming/#package-names).

An unknown key or a value of the wrong type is an error, but the CLI doesn't check that a
name or version is valid in its language. For example, `package = "my-kv"` under
`[generators.go]` generates code that doesn't compile ([issue
112](https://github.com/weavefoundry/weaveffi/issues/112)).

The C target, for example, has one key:

| Key | Default | Meaning |
|-----|---------|---------|
| `buffer_helpers` | `true` | Also emit `{library}_buffer.h`, with a C struct and codec for every value-buffer type, when the API passes any value buffers |

## Generated files

**Don't edit a generated file, its README included.** The next run that rewrites or
deletes the file loses your changes without a warning. It does the same to a file of your
own if a target generates one at the same path. Other files you add under the output
directory (a `node_modules/`, a build directory) are never touched.

Every run renders the selected targets in memory, then updates the output directory:

- **Files whose contents changed** are rewritten. The others keep their timestamps, so
  incremental builds stay fast.
- **Files a target no longer produces** (after you rename a type or remove a function) are
  deleted. To find them, the CLI records what each target produced in
  `{out}/.weaveffi/{target}.json`.
- **A target you drop from `targets`** isn't cleaned up, so delete its directory and its
  record yourself ([issue 91](https://github.com/weavefoundry/weaveffi/issues/91)).

Commit the records with the generated bindings, so `generate --check` on a
fresh checkout sees stale files too. `--dry-run` validates and lists every
file the targets render, without writing.

## CI

`weaveffi generate --check` renders in memory and compares with the output
directory without writing anything. Without an input, it uses `[project]`:

```bash
weaveffi generate --check
weaveffi generate ./path/to/crate -o bindings --target c,swift --check
```

It lists every file that would change (`+` added, `~` modified, `-` removed,
where a stale file from the previous run counts as removed) and exits `0` when
the directory is up to date and `1` otherwise. `weaveffi generate --diff`
prints the same changes as a unified diff, also without writing (it exits `0`;
add `--check` to exit `1` on changes). `--dry-run` and `--dev` can't be
combined with either.

If Git converts line endings when it checks files out (`core.autocrlf`, common on
Windows), `--check` reports the converted files as modified. To turn that off for the
bindings, add `bindings/** -text` to `.gitattributes`.

`weaveffi validate --format json` prints one JSON object with the result,
counts, and any errors. Each error has a `code` from the [error
catalog](/reference/idl/#error-catalog), or `LoadError` when the project can't
be loaded. `--warn` adds advisory warnings, which never change the exit status.
