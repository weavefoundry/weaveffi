---
title: "Packaging"
description: "Cross-compile a Rust producer per platform with weaveffi build and create publishable per-ecosystem artifacts with weaveffi package."
---

`weaveffi generate` emits binding source for development. To ship it, run
`weaveffi package`, which builds the Rust producer for each platform and writes
the artifacts each ecosystem installs: wheels, npm tarballs, gems, a SwiftPM
package with its `XCFramework`, a NuGet package, and so on:

```bash
weaveffi package --target python,node
```

That builds the library for the `[build] platforms` in `weaveffi.toml`, or for this
machine if you haven't set any. You can also cross-compile first with `weaveffi build` and
package the results, which lets different machines build different platforms:

```bash
weaveffi build --platforms darwin-arm64,ios-arm64,ios-sim-arm64
weaveffi package --binaries target/weaveffi --target python,node,swift
```

Consumers install the artifacts with `pip`, `npm`, `gem`, SwiftPM, or `dotnet`
and need no compiler (Go is the exception, because cgo needs one). Send them to
[Using a Package](/guides/using-a-package/).

:::note[Is your library in C, C++, or another language?]
`weaveffi build`, and `package` without `--binaries`, compile only Rust crates. Build each
platform with your own tools and [the options in the C
guide](/guides/c-producer/#build-it). Put each library where [`build` puts it](#build),
such as `prebuilt/linux-x64/libkvstore.so`, and run
`weaveffi package --binaries prebuilt`. Check that each library is for the right
processor, because `package` doesn't ([issue
212](https://github.com/weavefoundry/weaveffi/issues/212)). If you have no
`weaveffi.toml`, name the IDL too, as in
`weaveffi package kvstore.yml --binaries prebuilt`. Most of this page, starting at
[Package](#package), applies to you too.
:::

:::caution[Start a release from empty directories]
Delete `target/weaveffi/` and `dist/` first. `package --binaries` ships every
platform it finds, including one left over from an earlier build that no longer
matches the bindings ([issue
87](https://github.com/weavefoundry/weaveffi/issues/87)), and it doesn't
remove old versions from `dist/`.
:::

## Build

`weaveffi build` finds the producer crate with `cargo metadata` (the project's
crate, `[build] manifest`, or `--manifest-path`) and runs `cargo rustc --lib`
once per platform with the artifact kinds that platform needs, so the crate's
own `crate-type` doesn't matter.

- **Profile.** `release`, unless `--profile` (or `[build] profile`) names
  another. Don't set `panic = "abort"` in the profile you ship: it makes a panic
  end the consumer's process instead of [failing the
  call](/guides/errors-and-memory/#panics).
- **Size.** For a smaller library, set `opt-level = "z"`, `lto = true`,
  `codegen-units = 1`, and `strip = true` in that profile, with two exceptions:
  - For a Swift package, use `lto = "thin"`. Otherwise, an app with two such packages
    [might not link](/faq/#can-two-weaveffi-libraries-live-in-one-process).
  - On Linux and Android, leave out `strip` if you want to [read crash
    reports](/guides/producer-macro/#logs-and-crash-reports).
- **Cargo features.** The project's: `-F`/`--features`, `--all-features`,
  `--no-default-features`, or the `[build]` keys.

| Platform | What `build` produces |
|----------|------------------------|
| macOS | the `cdylib`, with install name `@rpath/lib{library}.dylib`, plus the `staticlib` an `XCFramework` slice is made from |
| iOS | the `staticlib` |
| Linux, Android | the `cdylib`, with soname `lib{library}.so` (Android also 16 KB page-aligned) |
| Windows | the DLL and its import library |
| `wasm32` | the `.wasm` module, linked with `--export-table --growable-table` |

Everything lands in the Cargo target directory:

```text
target/weaveffi/
  darwin-arm64/  libkvstore.dylib  libkvstore.a
  ios-arm64/     libkvstore.a
  android-arm64/ libkvstore.so
  wasm32/        kvstore.wasm
```

Building a platform replaces its directory. Crates in one workspace share the target
directory, so package one producer before you build the next, or give each its own
`CARGO_TARGET_DIR` ([issue 149](https://github.com/weavefoundry/weaveffi/issues/149)).

### Apple and Android settings

For Apple platforms, `build` sets `MACOSX_DEPLOYMENT_TARGET` and
`IPHONEOS_DEPLOYMENT_TARGET` from `[build]`. `package` puts that macOS version in the
wheel's name without checking the library. So run `cargo clean` after you change the
setting, because Cargo otherwise reuses the old library ([issue
88](https://github.com/weavefoundry/weaveffi/issues/88)). If you build the library another
way, compile it with the same `MACOSX_DEPLOYMENT_TARGET`. Otherwise, a wheel's name can
promise an older macOS than the library supports, and nothing warns you ([issue 197](https://github.com/weavefoundry/weaveffi/issues/197)).

For Android, `build` finds the NDK (`ANDROID_NDK_HOME`, `ANDROID_NDK_ROOT`, or the newest
`ndk/<version>` of the Android SDK) and points Cargo's linker and the `cc` crate's C
compiler at the NDK's clang for the configured API level. That level and `min_sdk`
[default to 24](/guides/config/#build); set a higher level in both if you need one.

If your crate compiles C++ for Android, do two more things:

- Before you build, set `CXX_aarch64_linux_android` and `CXX_x86_64_linux_android` to the
  full paths of the NDK's compilers for that API level, whose names look like
  `aarch64-linux-android24-clang++` ([issue
  167](https://github.com/weavefoundry/weaveffi/issues/167)).
- After you package, copy the NDK's `libc++_shared.so`, which the library needs at run
  time, into each `src/main/jniLibs/<abi>/` of the packaged Kotlin project. Use NDK r27 or
  later, because some older copies don't support the 16 KB pages that Google Play
  requires.

### Skipped platforms and tools

`build` and `package` skip what this machine can't make, with a warning that says why.
They finish everything else, and list every skipped artifact at the end. A platform is
skipped if its rustup target or the NDK is missing, or if the host is the wrong one (Apple
platforms need macOS, Windows needs Windows, and Linux needs Linux). An artifact is
skipped if the tool that makes it, Xcode or the .NET SDK, is missing. The run still exits
`0` if it produced anything; pass `--strict` to exit `1` when anything was skipped (as CI
should).

They don't check for a C compiler or linker first. Without one, the build fails,
and the run stops there with exit code `1`. Building `linux-arm64` on an x64 host
needs a cross linker (`CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER`); an arm64
runner is simpler.

## Package

`weaveffi package` runs `build` for the requested platforms, then writes each target's
artifacts to the dist directory (`-o`, else `[package] dist`, else `dist`). With
`--binaries <dir>`, it skips the build and reads a directory laid out like
`target/weaveffi/` instead. A Rust producer's API is read from the first library in the
directory.

| Target | Artifacts | Publish with |
|--------|-----------|--------------|
| `python` | one platform wheel per desktop platform, the library inside the import package | `twine upload` |
| `node` | one npm tarball per desktop platform (`{package}-{os}-{cpu}`) carrying only the library, plus the main package, which lists them as optional dependencies and depends on koffi | `npm publish` for each, platform packages first |
| `wasm` | an npm tarball with the `.wasm` module | `npm publish` |
| `ruby` | one platform gem per desktop platform | `gem push` |
| `swift` | `C{Module}.xcframework.zip` (static libraries for every Apple platform built), its `.sha256`, and the SwiftPM package whose binary target points at the archive's URL and checksum | upload the archive, then commit and tag the package |
| `dotnet` | a project with `runtimes/<rid>/native/` libraries, and the `.nupkg` that `dotnet pack` builds from it | `dotnet nuget push` |
| `kotlin` | a Gradle project with the Android libraries under `src/main/jniLibs/<abi>/` and the desktop ones under JNA's `src/main/resources/<os>-<arch>/` | Gradle |
| `dart` | a pub package with the desktop libraries under `native/<platform>/` | `dart pub publish` |
| `go` | a module with the libraries and cgo flags that link the right one | push the module to its repository |
| `c`, `cpp` | archives of the headers, the libraries per platform, and a `CMakeLists.txt` | attach to a release |

Each target's page under [Generators](/generators/) documents its artifacts'
names and layout. Each archive WeaveFFI writes is deterministic (fixed
timestamps and order), so the same builds always produce the same bytes and
checksums. The exception is the `.nupkg`, because `dotnet pack` stamps the
time.

A target skips platforms it has no package format for (`python` writes no Android or
iOS wheels, and NuGet has no `wasm32` runtime), and a target with nothing to ship is
named in a note. `--strict` ignores both cases.

## Platforms

`--platforms` takes a comma-separated list of platform IDs; without it,
`build` and `package` use `[build] platforms`, else the host.

When you package a release with `--binaries`, pass `--platforms` with every platform you
ship, which makes a missing one an error. Without it, `package` takes every platform
directory that holds the library, and leaves out the rest without a warning, even with
`--strict` ([issue 148](https://github.com/weavefoundry/weaveffi/issues/148)).

| Platform ID | Rust target | Shipped by |
|-------------|-------------|------------|
| `darwin-arm64` | `aarch64-apple-darwin` | every desktop target, and `swift` |
| `darwin-x64` | `x86_64-apple-darwin` | every desktop target, and `swift` |
| `linux-x64` | `x86_64-unknown-linux-gnu` | every desktop target |
| `linux-arm64` | `aarch64-unknown-linux-gnu` | every desktop target |
| `windows-x64` | `x86_64-pc-windows-msvc` | every desktop target |
| `ios-arm64` | `aarch64-apple-ios` | `swift` (and `c`) |
| `ios-sim-arm64` | `aarch64-apple-ios-sim` | `swift` (and `c`) |
| `ios-sim-x64` | `x86_64-apple-ios` | `swift` (and `c`) |
| `android-arm64` | `aarch64-linux-android` | `kotlin` (and `c`) |
| `android-x64` | `x86_64-linux-android` | `kotlin` (and `c`) |
| `wasm32` | `wasm32-unknown-unknown` | `wasm` (and `c`) |

### Platforms without an ID

There's no ID for 32-bit Android, Windows on ARM64, Mac Catalyst, watchOS, tvOS, visionOS,
or a Linux distribution that uses musl, such as Alpine. For one of those, build the
library yourself and put it where the target's bindings look for it, which its page under
[Generators](/generators/) describes. WeaveFFI doesn't test these platforms, and it runs
no tests on iOS or Android either.

`--platforms` rejects a name that isn't in the table above, and `--binaries` ignores a
directory with such a name, without a warning ([issue
101](https://github.com/weavefoundry/weaveffi/issues/101)).

### 32-bit Android phones

To keep your app off 32-bit phones, set the ABIs you ship in the app's `build.gradle.kts`.
Otherwise, a 32-bit phone can install the app, because JNA includes its own library for
every ABI. The first call then fails, because your library isn't there:

```kotlin
android {
    defaultConfig {
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }
}
```

### Linux and glibc

To support older distributions, build on an old one. A Linux library needs a glibc at
least as new as the newest version its symbols ask for, which depends on the machine that
links it. `package` reads that version from the library and puts it in the wheel's tag
(`manylinux_2_17` at the oldest), so `pip` on an older system refuses the wheel. The
other targets find out only when the library fails to load.

A library that contains C++ also needs a new enough libstdc++, which the wheel's
tag doesn't cover. Build it on an old distribution too, or link it with
`-static-libstdc++ -static-libgcc`.

### Windows and the Visual C++ runtime

By default, a Rust library built for Windows needs Microsoft's
[Visual C++
Redistributable](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist)
on the computer that loads it. To link the runtime into the library instead, add this to
`.cargo/config.toml` in the directory where you run `weaveffi build`, or in one above it:

```toml
[target.x86_64-pc-windows-msvc]
rustflags = ["-C", "target-feature=+crt-static"]
```

Cargo ignores this setting when `RUSTFLAGS` is set.

### Other libraries that yours needs

`package` bundles only your own library. If yours links another shared library, such as
Homebrew's OpenSSL, the package works on your computer but fails to load on one without
it, and `package` doesn't warn you. Link that library statically instead. Many crates have
a Cargo feature for it, such as `bundled` or `vendored`.

To see what your library needs, run `otool -L` (macOS), `ldd` (Linux), or
`dumpbin /dependents` (Windows) on the file in `target/weaveffi/<platform>/`.

## Swift and the XCFramework

The XCFramework has one slice each for iOS devices, the iOS simulator, and macOS, with
`lipo` combining the architectures within a slice. Creating it runs `xcodebuild`, so it
needs macOS with Xcode; elsewhere the Swift package is skipped.

The packaged `Package.swift` declares the C module as a `.binaryTarget(url:checksum:)`,
so apps link the library with no flags. (If yours uses a system library such as SQLite or
zlib, tell your users to link that one.) The URL comes from the Swift target's
configuration (see [Swift](/generators/swift/)). To publish, upload the archive to that
URL and commit the package to the repository consumers depend on.

## Code signing

`weaveffi package` doesn't sign anything.

- **iOS and Swift.** The XCFramework holds static libraries, which become part of
  the app, so there's no framework to embed or sign.
- **macOS apps in other languages.** The packaged `.dylib` is unsigned for Intel, and
  has only the linker's ad hoc signature for Apple silicon. An app with the hardened
  runtime refuses to load it in both cases. Whoever ships the app must sign the
  library with the app's own Developer ID before notarization.
- **Windows.** The DLL is unsigned. To sign it, run `weaveffi build`, sign the file
  in `target/weaveffi/windows-x64/`, and then run `weaveffi package --binaries
  target/weaveffi`.

## Change a published API

A new version of your library can break two things: a package that's already installed,
if it meets the new library, and the code of an app that updates to the new package.

### Installed packages

Most packages contain their library, so the two always match. They can differ when the
library is installed or updated on its own: a shared system library, a library beside a C
or C++ program, or a path in `{P}_LIBRARY`. The bindings [check the
contract](/reference/abi/#checking-the-contract) of every declaration they know,
so one incompatible change stops the whole package from loading. This table says
whether existing bindings still load after each change:

| Change | Still loads? |
|--------|--------------|
| Add a function, interface member, type, or error code | yes |
| Add a method at the end of a callback interface | yes |
| Rename a parameter or a field | yes |
| Edit documentation, a deprecation note, or an error message | yes |
| Reorder functions, types, or modules | yes |
| Add, remove, or reorder the fields of a record or an enum variant, or change a field's type | no |
| Add, remove, rename, renumber, or reorder enum variants | no |
| Change an error code's number or fields | no |
| Add a callback method anywhere but the end, or reorder them | no |
| Change a function's parameters, return type, or `throws` | no |
| Make a function async or cancellable | no |
| Rename the crate, if its library name changes too | no |
| Rename or remove anything else | no |

When the library calls an appended callback method on an object from an older
package, the call fails with [code
`-4`](/guides/troubleshooting/#callback-failures-code--4). Ignore that failure or use a
default. If you return it with `?`, your function fails for everyone who still has the
older package. (An exception in the app's own method has the same code.)

A new package usually won't load with an older library, even if you only added
something. If you ship them separately, update the library first.

The check can't catch one mistake: swapping two parameters or fields of the same
type. The signature stays the same, so the bindings load, but they pass the values
in the wrong order.

To extend a record or an enum without breaking existing bindings, add a new type and a
new function that uses it. If you expect a record of options to grow, make it an
[interface](/guides/producer-macro/#interfaces) with a setter for each option instead,
because you can add a setter later without breaking anything. To rename the crate, keep
the old library name in `[lib] name` in `Cargo.toml`, and the old package name in
`[package] name` in `weaveffi.toml`.

### Apps that update

An app's code must still compile and run against the regenerated bindings, so ordinary
[SemVer](https://semver.org/) rules apply. These changes affect the
app's code:

- Renaming a field changes a name that the app uses. So does renaming a
  parameter, in Swift and wherever the app passes arguments by name.
- An app that implements a callback interface has to add the new method.
- Adding a field to a record, even an optional one, breaks code that creates one in most
  languages.
- A new error code breaks a Swift `switch` over the domain that has no `default`.

### Check for breaking changes before a release

Commit your bindings with each release, and keep `c` in `targets` so that they include the
C header. Before the next release, compare the header with the one at the last release's
tag. (On Windows, use Git Bash, which has `grep`.)

```bash
weaveffi generate --target c
git diff v1.0.0:./bindings/c/kvstore.h bindings/c/kvstore.h |
  grep -E '^-.*(_contract_.*/\*|define .*_ABI_VERSION)'
```

Each line it prints means that existing bindings won't load: a declaration changed or is
gone, or a WeaveFFI upgrade changed the ABI revision. If it prints nothing, existing
bindings still load. It can't see swapped parameters or fields; to find those, compare the
output of `weaveffi extract` for each release (or the IDL itself, if you write one).

Then set the new version in `[package] version` (a Rust producer can use the crate's
instead), regenerate, build, and package.

## What you still do yourself

- **Publishing.** There's no `weaveffi publish`; run each ecosystem's own
  upload command on the artifacts.
- **License and README.** `package` puts the license's name in the manifests that
  have a field for it, but it doesn't add your `LICENSE` file ([issue
  129](https://github.com/weavefoundry/weaveffi/issues/129)), which pub.dev requires
  in every package. Each README is a short generated one. For a target packaged as a
  directory, copy your own files in before you publish. Do it after every `package`,
  which replaces the directory.
- **License and README for .NET.** After you copy your files in, also add this line to an
  `<ItemGroup>` in the `.csproj`, because NuGet leaves the license out without it:

  ```xml
  <None Include="LICENSE" Pack="true" PackagePath="/" />
  ```

  Then run `dotnet pack -p:PackageOutputPath=..` in the project's directory. Without that
  option, the new package goes to `bin/Release/`, and the one beside the project stays as
  it was.
- **npm.** npm publishes a scoped package as private unless you pass
  `--access public`. Pass it for each platform package too. If you ship both `node` and
  `wasm`, set a different `name` in `[generators.wasm]`. By default, both packages have
  the same name and version, and npm accepts only one of them ([issue
  211](https://github.com/weavefoundry/weaveffi/issues/211)).
- **Go.** The module path (`[generators.go] name`) must be the repository's, and
  from version 2 it must end in `/v2`, `/v3`, and so on. Publish by tagging the
  commit with the version, such as `v1.2.0`.
- **Kotlin.** The output is a Gradle project, not an `.aar` or `.jar`, so
  build one with Gradle.
- **Maven Central.** The generated publication has only the coordinates, the
  dependencies, and a sources JAR. Central also requires a name, a description, a
  URL, a license, a developer, and a source repository, along with a Javadoc JAR and
  a signature for every file. Add them to the packaged `build.gradle.kts`. See
  [Central's requirements](https://central.sonatype.org/publish/requirements/).
- **Prereleases.** npm, NuGet, and pub.dev accept a version such as
  `1.0.0-beta.1`, but `pip` and `gem` can't install the packages WeaveFFI writes
  with it ([issue 127](https://github.com/weavefoundry/weaveffi/issues/127)).
  npm 11 and later also need a tag, such as `npm publish --tag beta`. For Python and
  Ruby, copy `weaveffi.toml` to a second file, and change its `[package] version` to
  `1.0.0b1`. Keep everything else, because the CLI reads only the file you name:

  ```bash
  weaveffi package --config beta.toml --target python,ruby
  ```

  For C++, do the same with a plain number, such as `1.0.0`, because CMake accepts no
  other form.

## CI recipe

Build each platform on a runner that can, upload `target/weaveffi/`, then
package once:

```yaml
on:
  push: { tags: ["v*"] }

env:
  WEAVEFFI_VERSION: "{{version}}"   # the version of `weaveffi` in Cargo.toml

jobs:
  build:
    strategy:
      matrix:
        include:
          - runner: macos-latest
            platforms: darwin-arm64,darwin-x64,ios-arm64,ios-sim-arm64
            targets: >-
              aarch64-apple-darwin, x86_64-apple-darwin,
              aarch64-apple-ios, aarch64-apple-ios-sim
          - runner: ubuntu-latest
            platforms: linux-x64,android-arm64,android-x64,wasm32
            targets: aarch64-linux-android,x86_64-linux-android,wasm32-unknown-unknown
          - { runner: ubuntu-24.04-arm, platforms: linux-arm64, targets: "" }
          - { runner: windows-latest, platforms: windows-x64, targets: "" }
    runs-on: ${{ matrix.runner }}
    steps:
      - uses: actions/checkout@v7
      - uses: dtolnay/rust-toolchain@stable
        with:
          targets: ${{ matrix.targets }}
      - run: cargo install weaveffi-cli --locked --version "=${{ env.WEAVEFFI_VERSION }}"
      - run: weaveffi build --platforms ${{ matrix.platforms }} --strict
      - uses: actions/upload-artifact@v7
        with:
          name: weaveffi-${{ matrix.runner }}
          path: target/weaveffi/

  package:
    needs: build
    runs-on: macos-latest   # the XCFramework needs xcodebuild
    steps:
      - uses: actions/checkout@v7
      - uses: actions/download-artifact@v8
        with:
          pattern: weaveffi-*
          path: prebuilt
          merge-multiple: true
      - run: cargo install weaveffi-cli --locked --version "=${{ env.WEAVEFFI_VERSION }}"
      - run: >-
          weaveffi package --binaries prebuilt --strict
          --platforms darwin-arm64,darwin-x64,ios-arm64,ios-sim-arm64,linux-x64,linux-arm64,windows-x64,android-arm64,android-x64,wasm32
      - uses: actions/upload-artifact@v7   # download `dist`, and publish it
        with: { name: dist, path: dist/ }
```

The Linux runner finds the NDK through `ANDROID_NDK_HOME` (or the SDK
preinstalled on GitHub's images). If you can't build a platform, drop it from
both the matrix and the last command's `--platforms`.

GitHub's newest Ubuntu image has a recent glibc, so the libraries it links might
not load on older distributions (see [Linux and glibc](#linux-and-glibc)). To support those,
build in a container that has an older one:

1. Move `linux-x64` to a row of its own, because the container has no NDK for the
   Android platforms.
2. Add `container: quay.io/pypa/manylinux_2_28_x86_64` to that row, and the
   `_aarch64` image to the `linux-arm64` row.
3. Set `container: ${{ matrix.container }}` on the job. Rows without a value run
   on the runner itself.
4. Give the rows different artifact names, because two of them now use the same
   runner.
