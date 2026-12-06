---
title: "CLI Reference"
description: "Complete reference for every weaveffi subcommand, flag, default value, and exit code."
---

Every WeaveFFI workflow runs through the `weaveffi` binary (`weaveffi-cli`).
With a `[project]` table in [`weaveffi.toml`](/guides/config/), commands
need no arguments and can run from any directory inside the project.

## Global flags

| Flag | Meaning |
|------|---------|
| `-q`, `--quiet` | Print only errors and warnings |
| `-h`, `--help` | Print help for the CLI or a subcommand |
| `-V`, `--version` | Print the `weaveffi` version |

## Shared arguments

Most subcommands share three groups of flags:

- **Input & config**: an optional positional `[INPUT]` (a Rust producer crate
  directory, its `Cargo.toml`, or a `.yml`/`.yaml`/`.json` IDL; defaults to
  `[project] input`) and `--config <PATH>` (defaults to the nearest
  `weaveffi.toml` at or above the input).
- **Cargo features**: `-F, --features <LIST>` (comma-separated),
  `--all-features`, and `--no-default-features`. Passing any of these
  replaces `[build] features`, `all_features`, and `no_default_features` for
  every build the command runs.
- **Targets**: `-t, --target <TARGETS>` (comma-separated list of target
  names: `c`, `cpp`, `swift`, `kotlin`, `node`, `wasm`, `python`, `dotnet`,
  `dart`, `go`, `ruby`; defaults to `[project] targets`, else all targets).

## Commands

### `weaveffi init`

Create a starter `weaveffi.toml` (and a starter IDL file outside a Rust
crate). Inside a Cargo crate, it points `[project] input` at `"."` and checks
whether the crate still needs the `weaveffi` dependency, an exported item, or
`weaveffi::export_runtime!()`.

```bash
weaveffi init [DIR] [OPTIONS]
```

| Argument / Flag | Default | Meaning |
|-----------------|---------|---------|
| `[DIR]` | `.` | Project directory |
| `--name <NAME>` | directory name | Package name for a new IDL project |
| `--force` | `false` | Overwrite an existing `weaveffi.toml` |

### `weaveffi generate`

Build a Rust producer (unless `--library` is given) or load an IDL, validate
the API, and render bindings for every selected target. Only files whose
contents changed are rewritten, and stale files from previous runs are
removed using `{out}/.weaveffi/{target}.json`.

```bash
weaveffi generate [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `-t, --target <TARGETS>` | `[project] targets` or all | Comma-separated targets to generate |
| `-o, --out <DIR>` | `[project] out` or `./bindings` | Output directory |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `--library <PATH>` | build the crate | Read a Rust producer's API from an existing `cdylib`, `staticlib`, or `.wasm` |
| `--profile <NAME>` | `dev` | Cargo profile for building a Rust producer |
| `-F, --features`, `--all-features`, `--no-default-features` | `[build]` keys | Cargo features for building a Rust producer |
| `--warn` | `false` | Also report advisory lints |
| `--dry-run` | `false` | Validate and list files that would be rendered, without writing (conflicts with `--check`, `--diff`, `--dev`) |
| `--check` | `false` | Write nothing; list files that would change and exit `1` if any would (conflicts with `--dev`) |
| `--diff` | `false` | Write nothing; print a unified diff of changes (combine with `--check` to exit `1` on drift; conflicts with `--dev`) |
| `--dev` | `false` | Copy the built shared library into packages that bundle one and print how the rest locate it |

### `weaveffi validate`

Validate a Rust producer's embedded API or an IDL document without generating
files.

```bash
weaveffi validate [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `--library <PATH>` | build the crate | Read a Rust producer's API from an existing library |
| `--profile <NAME>` | `dev` | Cargo profile for building a Rust producer |
| `-F, --features`, `--all-features`, `--no-default-features` | `[build]` keys | Cargo features for building a Rust producer |
| `--warn` | `false` | Also report advisory lints (`Undocumented`, `DeepNesting`, `LargeEnumVariantCount`) |
| `-f, --format <FORMAT>` | `human` | `human` or `json` (one JSON object with errors, warnings, and counts) |

### `weaveffi build`

Cross-compile a Rust producer for each requested platform into
`target/weaveffi/<platform>/`. See [Packaging](/guides/packaging/#build)
for the platform table and artifacts produced per OS.

```bash
weaveffi build [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `--platforms <LIST>` | `[build] platforms` or host | Comma-separated platform IDs (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `windows-x64`, `ios-arm64`, `ios-sim-arm64`, `ios-sim-x64`, `android-arm64`, `android-x64`, `wasm32`) |
| `--profile <NAME>` | `[build] profile` or `release` | Cargo profile |
| `--manifest-path <PATH>` | `[build] manifest` or input crate | Producer crate's `Cargo.toml` |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `-F, --features`, `--all-features`, `--no-default-features` | `[build]` keys | Cargo features |
| `--warn` | `false` | Also report advisory lints |
| `--strict` | `false` | Exit `1` if any platform or artifact is skipped due to a missing toolchain |

### `weaveffi package`

Build native libraries (unless `--binaries` points to prebuilt outputs) and
emit installable per-ecosystem artifacts (wheels, npm tarballs, gems, an
`XCFramework` SwiftPM package, a `.nupkg`, and Gradle, pub, Go, and C/C++
distributions). See [Packaging](/guides/packaging/#package).

```bash
weaveffi package [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `-t, --target <TARGETS>` | `[project] targets` or all | Comma-separated targets to package |
| `-o, --out <DIR>` | `[package] dist` or `./dist` | Dist directory for artifacts |
| `--binaries <DIR>` | run `build` | Package existing builds laid out as `<dir>/<platform>/` instead of compiling |
| `--platforms <LIST>` | `[build] platforms`, host, or all in `--binaries` | Comma-separated platform IDs |
| `--profile <NAME>` | `[build] profile` or `release` | Cargo profile |
| `--manifest-path <PATH>` | `[build] manifest` or input crate | Producer crate's `Cargo.toml` |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `-F, --features`, `--all-features`, `--no-default-features` | `[build]` keys | Cargo features |
| `--warn` | `false` | Also report advisory lints |
| `--strict` | `false` | Exit `1` if any artifact is skipped because an external tool (Xcode, `.NET` SDK, NDK, etc.) is missing |

### `weaveffi extract`

Print the IDL embedded in a Rust producer's built library. See
[Library Mode](/guides/extract/).

```bash
weaveffi extract [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `-o, --out <FILE>` | stdout | Write the extracted IDL to a file |
| `-f, --format <FORMAT>` | `yaml` | `yaml` or `json` |
| `--library <PATH>` | build the crate | Read an existing built library instead of compiling |
| `--profile <NAME>` | `dev` | Cargo profile |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `-F, --features`, `--all-features`, `--no-default-features` | `[build]` keys | Cargo features |

### `weaveffi schema`

Print the JSON Schema (draft 7) for the IDL document, or its schema version.

```bash
weaveffi schema [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `--version` | `false` | Print the supported IDL schema version (`0.13.0`) and exit |
| `--format <FORMAT>` | `json-schema` | Export format (`json-schema`) |

### `weaveffi completions`

Print a shell completion script to standard output. See
[Shell Completions](/reference/completions/) for installation instructions.

```bash
weaveffi completions <SHELL>
```

`<SHELL>` is one of `bash`, `zsh`, `fish`, `powershell`, or `elvish`.

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Success (including advisory `--warn` diagnostics and skipped platforms without `--strict`) |
| `1` | Validation error, generation drift under `--check`, skipped artifact under `--strict`, or runtime/build failure |
| `2` | Invalid CLI arguments (reported by `clap`) |
