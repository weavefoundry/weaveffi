---
title: "CLI Reference"
description: "Every weaveffi subcommand, flag, default value, and exit code, from init and generate to build, package, and extract."
---

Every WeaveFFI workflow runs through the `weaveffi` binary, which the
`weaveffi-cli` crate installs. With a `[project] input` in
[`weaveffi.toml`](/guides/config/), commands need no arguments and can run
from any directory inside the project: they find the nearest `weaveffi.toml`
at or above the current directory.

## Global flags

| Flag | Meaning |
|------|---------|
| `-q`, `--quiet` | Print only errors and warnings (but `validate --warn` prints no warnings with it; see [issue 72](https://github.com/weavefoundry/weaveffi/issues/72)); accepted before or after any subcommand |
| `-h`, `--help` | Print help for the CLI or a subcommand (`weaveffi help <command>` works too) |
| `-V`, `--version` | Print the `weaveffi` version |

## Shared arguments

Three groups of arguments appear on several subcommands:

- **Input and config** (every command that reads a project): an optional
  positional `[INPUT]`, either a Rust producer crate (its directory or
  `Cargo.toml`), whose API is read from its built library, or an IDL document
  (`.yml`, `.yaml`, or `.json`). It defaults to `[project] input`.
  `--config <PATH>` names the `weaveffi.toml` to use; by default it's the
  nearest one at or above the input (or the current directory when there's no
  input). Start a relative input with `./`, because [a
  bug](/guides/config/#discovery) can otherwise keep the CLI from finding
  `weaveffi.toml`. **Use only a crate or an IDL that you trust.** Reading a crate compiles
  it, even for `validate`, and that runs its build scripts and procedural macros. An IDL's
  `imports` can read files outside its folder. To read the API of a library without
  running its code, use `weaveffi extract --library <PATH>` outside any project.
- **Cargo features** (the same commands): `-F, --features <LIST>`
  (comma-separated), `--all-features`, and `--no-default-features`. Passing any
  of these replaces `[build] features`, `all_features`, and
  `no_default_features` for every build the command runs.
- **Targets** (`generate` and `package`): `-t, --target <TARGETS>`, a
  comma-separated list of target names: `c`, `cpp`, `swift`, `kotlin`, `node`,
  `wasm`, `python`, `dotnet`, `dart`, `go`, and `ruby` (see
  [Generators](/generators/)). It defaults to `[project] targets`, else every
  target. An unknown name is a usage error.

## Commands

### `weaveffi init`

Create a starter `weaveffi.toml` and, outside a Rust crate, a starter IDL file.

```text
weaveffi init [DIR] [OPTIONS]
```

| Argument or flag | Default | Meaning |
|------------------|---------|---------|
| `[DIR]` | `.` | Project directory, created if it doesn't exist |
| `--name <NAME>` | the directory name | Package name for a new IDL project; also names the IDL file. Ignored inside a crate |
| `--force` | off | Overwrite an existing `weaveffi.toml` |

For a Rust crate, run it in the directory that holds the crate's own `Cargo.toml`. In a
subdirectory such as `src/`, or a workspace root that isn't a crate itself, it starts an
IDL project instead.

Inside a crate, `init` sets `[project] input` to `"."` and lists what the crate
still needs: the `weaveffi` dependency, an exported item, or a
`weaveffi::export_runtime!()` call. It never edits `Cargo.toml` or source files. If a
crate has the call but exports nothing, `init` wrongly says it's ready ([issue
150](https://github.com/weavefoundry/weaveffi/issues/150)).

### `weaveffi generate`

Build a Rust producer (unless `--library` is given) or load an IDL, validate
the API, and render bindings for every selected target. Only files whose
contents changed are rewritten. If a previous run wrote a file that a selected
target no longer produces, the file is removed, using the generation records in
`{out}/.weaveffi/{target}.json`.

```text
weaveffi generate [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `-t, --target <TARGETS>` | `[project] targets`, else every target | Comma-separated targets to generate |
| `-o, --out <DIR>` | `[project] out`, else `bindings` next to `weaveffi.toml` (or in the current directory without one) | Output directory |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `--library <PATH>` | build the crate | Read a Rust producer's API from an existing `cdylib`, `staticlib`, or `.wasm` |
| `--profile <NAME>` | `dev` | Cargo profile for building a Rust producer |
| `-F, --features <FEATURES>` | `[build] features` | Comma-separated Cargo features to build with |
| `--all-features` | `[build] all_features` | Build with every Cargo feature |
| `--no-default-features` | `[build] no_default_features` | Build without the default Cargo features |
| `--warn` | off | Also report advisory lints |
| `--dry-run` | off | List every file the targets render, without writing (conflicts with `--check`, `--diff`, and `--dev`) |
| `--check` | off | Write nothing; list the files that would change and exit `1` if any would (conflicts with `--dev`) |
| `--diff` | off | Write nothing; print a unified diff of what would change (with `--check`, also exit `1` on drift; conflicts with `--dev`) |
| `--dev` | off | After writing, copy the Rust producer's shared library into the packages that bundle one and print how the others find it (Rust producers only) |

### `weaveffi validate`

Validate a Rust producer's embedded API or an IDL document without generating
files.

```text
weaveffi validate [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `--library <PATH>` | build the crate | Read a Rust producer's API from an existing `cdylib`, `staticlib`, or `.wasm` |
| `--profile <NAME>` | `dev` | Cargo profile for building a Rust producer |
| `-F, --features <FEATURES>` | `[build] features` | Comma-separated Cargo features to build with |
| `--all-features` | `[build] all_features` | Build with every Cargo feature |
| `--no-default-features` | `[build] no_default_features` | Build without the default Cargo features |
| `--warn` | off | Also report advisory lints (`Undocumented`, `DeepNesting`, `LargeEnumVariantCount`; see [Warnings](/reference/idl/#warnings)) |
| `-f, --format <FORMAT>` | `human` | `human` or `json`: one JSON object on standard output with `ok` and either the declaration counts and warnings or the errors, even when the project can't be loaded |

### `weaveffi build`

Cross-compile a Rust producer for each requested platform into
`weaveffi/<platform>/` in the crate's Cargo target directory (usually
`target/weaveffi/<platform>/`). See
[Packaging](/guides/packaging/#build) for the platform table and the
artifacts produced per OS.

```text
weaveffi build [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `--platforms <LIST>` | `[build] platforms`, else the host | Comma-separated platform IDs (`darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`, `windows-x64`, `ios-arm64`, `ios-sim-arm64`, `ios-sim-x64`, `android-arm64`, `android-x64`, `wasm32`) |
| `--profile <NAME>` | `[build] profile`, else `release` | Cargo profile |
| `--manifest-path <PATH>` | `[build] manifest`, else the input's crate (for an IDL, the `Cargo.toml` next to `weaveffi.toml`, or next to the IDL without one) | Producer crate's `Cargo.toml` |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `-F, --features <FEATURES>` | `[build] features` | Comma-separated Cargo features to build with |
| `--all-features` | `[build] all_features` | Build with every Cargo feature |
| `--no-default-features` | `[build] no_default_features` | Build without the default Cargo features |
| `--warn` | off | Also report advisory lints |
| `--strict` | off | Exit `1` if a platform is skipped because this machine can't build it (the wrong operating system, or a missing toolchain) |

### `weaveffi package`

Build native libraries (unless `--binaries` points to prebuilt ones) and
write installable artifacts for each target: wheels, npm tarballs, gems, a
SwiftPM package with its `XCFramework`, a NuGet package, and Gradle, pub,
Go, and C/C++ distributions. See [Packaging](/guides/packaging/#package).

```text
weaveffi package [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `-t, --target <TARGETS>` | `[project] targets`, else every target | Comma-separated targets to package |
| `-o, --out <DIR>` | `[package] dist`, else `dist` next to `weaveffi.toml` (or in the current directory without one) | Dist directory for the artifacts |
| `--binaries <DIR>` | run `build` | Package existing builds laid out as `<dir>/<platform>/` instead of compiling |
| `--platforms <LIST>` | `[build] platforms`, else the host; with `--binaries`, every platform directory that holds the library | Comma-separated platform IDs, as for `build` |
| `--profile <NAME>` | `[build] profile`, else `release` | Cargo profile |
| `--manifest-path <PATH>` | `[build] manifest`, else the input's crate (for an IDL, the `Cargo.toml` next to `weaveffi.toml`, or next to the IDL without one) | Producer crate's `Cargo.toml` |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `-F, --features <FEATURES>` | `[build] features` | Comma-separated Cargo features to build with |
| `--all-features` | `[build] all_features` | Build with every Cargo feature |
| `--no-default-features` | `[build] no_default_features` | Build without the default Cargo features |
| `--warn` | off | Also report advisory lints |
| `--strict` | off | Exit `1` if a platform or artifact is skipped because this machine can't build it (the wrong operating system, or a missing toolchain, Xcode, or .NET SDK) |

### `weaveffi extract`

Print the IDL embedded in a Rust producer's built library. See
[Library Mode](/guides/extract/).

```text
weaveffi extract [INPUT] [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `-o, --out <FILE>` | standard output | Write the extracted IDL to a file |
| `-f, --format <FORMAT>` | `yaml` | `yaml` or `json` |
| `--library <PATH>` | build the crate | Read an existing built library instead of compiling |
| `--profile <NAME>` | `dev` | Cargo profile |
| `--config <PATH>` | discovered | Path to `weaveffi.toml` |
| `-F, --features <FEATURES>` | `[build] features` | Comma-separated Cargo features to build with |
| `--all-features` | `[build] all_features` | Build with every Cargo feature |
| `--no-default-features` | `[build] no_default_features` | Build without the default Cargo features |

### `weaveffi schema`

Print the JSON Schema (draft 7) for the IDL document, or its schema version.

```text
weaveffi schema [OPTIONS]
```

| Flag | Default | Meaning |
|------|---------|---------|
| `--version` | off | Print the IDL schema version this build reads and writes (`0.13.0`) instead |
| `--format <FORMAT>` | `json-schema` | Export format; `json-schema` is the only one |

### `weaveffi completions`

Print a shell completion script to standard output. See
[Shell Completions](/reference/completions/) for installation instructions.

```text
weaveffi completions <SHELL>
```

`<SHELL>` is one of `bash`, `zsh`, `fish`, `powershell`, or `elvish`.

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Success, including advisory `--warn` diagnostics and skipped platforms or artifacts without `--strict`, as long as something was built |
| `1` | A validation error, generation drift under `--check`, a skipped platform or artifact under `--strict`, nothing left to build after skipping, an unknown platform ID, or any other failure (a build, I/O, or configuration error) |
| `2` | Invalid usage, reported by the argument parser: an unknown flag or target, a missing or invalid value, or conflicting flags |
