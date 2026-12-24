---
title: "Naming"
description: "How package identity and IDL identifiers map to C symbols, package names, error types, and target language conventions."
---

Every name WeaveFFI emits derives from two things: the library's
**identity** (what the library is called) and the **IDL names** (what the
API calls things). This page states both sets of rules.

## Identity

The CLI resolves one identity per library from `weaveffi.toml` and, for a
Rust producer, `Cargo.toml` (the full rules are in
[Project Configuration](/guides/config/#package)):

| Field | Meaning | Rust producer | IDL |
|-------|---------|---------------|-----|
| `name` | package name as published | `[package] name`, else the crate's package name | `[package] name`, else the IDL file's name up to its first `.` |
| `prefix` | C symbol prefix (`{p}`) | the crate's library name | `[package] c_prefix`, else snake(`name`) |
| `library` | native library base name | same as `prefix` | `[package] library`, else snake(`name`) |
| `version`, `description`, `license`, `authors`, `homepage`, `repository` | metadata | `[package]`, falling back to `Cargo.toml` | `[package]` |

Two conversions turn an arbitrary name into identifiers:

- **snake**: lowercase ASCII letters and digits, with every run of other
  characters collapsed to one `_` and leading and trailing `_` dropped; a
  leading digit gets a `lib_` prefix. `my-kv.store` becomes `my_kv_store`,
  `3d-engine` becomes `lib_3d_engine`.
- **PascalCase** (of a package name): each run of letters and digits starts a word whose
  first letter is uppercased, and existing capitals are kept; a leading digit gets
  an `N` prefix. `my-kv.store` becomes `MyKvStore`. (Iterator and error types use [another
  conversion](#c-identifiers).)

A `c_prefix` you set is itself converted with snake. Setting `c_prefix` or
`library` for a Rust producer is an error, because the attributes derive the
prefix from the crate. A library read on its own with `--library` (no crate or
IDL) takes its prefix from its embedded metadata, its `library` from its file
name, and its `name` from `[package] name`, else the prefix.

Throughout these docs, `{p}` stands for the prefix and `{P}` for the prefix
uppercased.

## Package names

Each target names its package, module, or namespace after the identity, and
a `[generators.<target>]` table can override it with `name` (see
[Project Configuration](/guides/config/#generatorstarget)). By default:

| Target | Default names |
|--------|---------------|
| C | header `{library}.h` (and `{library}_buffer.h`); include guard `{P}_H`; export macro `{P}_API` |
| C++ | header `{library}.hpp`, which includes `{library}.h`; one namespace `{library}` |
| Swift | SwiftPM package, product, and module `PascalCase(name)` |
| Kotlin | package `{p}`; free functions on an `object` named `PascalCase(name)` |
| Node.js, WebAssembly | npm package `{name}` |
| Python | distribution `{name}`; import package `{p}` |
| .NET | namespace, assembly, and NuGet ID `PascalCase(name)`; free functions on the static class `{Namespace}Library` |
| Dart | package `{p}` |
| Go | module path `{name}`; package `{p}` without its underscores |
| Ruby | gem `{name}`; module `PascalCase(name)` |

Each language page is authoritative for its names and their overrides. For
the `kvstore` sample (crate `kvstore`) that's `kvstore.h`, the Swift module
`Kvstore`, and `import kvstore` in Python.

**Library loading.** Every target finds the native library by its `library` name, in the
platform's file naming (`lib{library}.dylib`, `lib{library}.so`, `{library}.dll`, or
`{library}.wasm`):

- **C, C++, Swift, and Go** link it when they're built, through the platform linker. A
  packaged Swift library is linked statically. For C++, the CMake target that `generate`
  writes also links the file that `{P}_LIBRARY` names when it's set (the packaged one
  doesn't).
- **The other targets** load it at run time. They also accept a full path in the
  environment variable `{P}_LIBRARY` (for example `KVSTORE_LIBRARY`), which wins over
  bundled and system copies. WebAssembly reads it only in Node.js.

Nothing a generator emits is named after WeaveFFI; the only mentions are
comments (the generated-file header and notes on regenerating or packaging), the
file name of the Swift runtime source (`WeaveFFIRuntime.swift`), and the
`.weaveffi/` directory of generation records. Two
libraries built with WeaveFFI therefore never collide in symbol names, packages,
types, or environment variables.

## One namespace

A library is one namespace. Record, enum, error domain, interface, callback
interface, and free-function names are unique across the whole library
(`DuplicateName`), and error-code names are unique across every domain
(`DuplicateErrorCodeName`). That holds however the definition is split: an
IDL across files with `imports:`, a Rust crate across modules and files. A
type reference is therefore always the bare name. Member names (parameters,
fields, variants, interface members, and callback methods) are scoped to
their owner.

## C identifiers

C identifiers are the prefix and the IDL name, verbatim: `kvstore_open_store`
for a function, `kvstore_Store_open` for a member, and
`kvstore_KvError_KeyNotFound` for an error code. The one exception is an
iterator's type, which spells the function name in PascalCase
(`kvstore_Store_KeysIterator` for `Store.keys`). The full table is in the
[C ABI contract](/reference/abi/#signatures); validation rejects any API in
which two declarations produce the same identifier (`SymbolCollision`).

The PascalCase of an iterator's type, and of the [error types](#errors), isn't the one
that [package names](#identity) use:

1. Split the name into words at each `_`, before a capital that follows a lowercase
   letter, and before the last capital of a run when a lowercase letter comes right after
   it. A digit doesn't end a run or a word, so `scan_v2Beta` splits before `Beta`.
2. Uppercase each word's first letter, and lowercase the rest, so `get_HTTP_items` becomes
   `GetHttpItems`.

The contract check doesn't cover an iterator type's name. If you write bindings by hand
and get it wrong, you find out from a missing symbol.

## Identifiers in generated code

IDL names are expected in `snake_case` for functions, parameters, and
fields, and in `PascalCase` for types, variants, and error codes. The
validator accepts any [identifier](/reference/idl/#validation), so names in
other styles are re-cased on a best-effort basis.

**Functions, methods, parameters, and fields** follow each language's
convention:

| Target | Functions and methods | Parameters | Fields |
|--------|-----------------------|------------|--------|
| C, C++, Python, Ruby | `get_stats` | `max_size` | `created_at` |
| Swift, Kotlin, Dart | `getStats` | `maxSize` | `createdAt` |
| Node.js, WebAssembly | `getStats` | `maxSize` | `created_at` (the IDL's spelling) |
| Go, .NET | `GetStats` | `maxSize` | `CreatedAt` |

**Types** (records, enums, interfaces, callback interfaces, error domains)
keep their IDL names, except where a language idiom adds a prefix or suffix (an `I` on a
.NET interface, for example). Go also capitalizes initialisms, in types as in every other
name, so `HttpRequest` becomes `HTTPRequest`. **C-style enum
variants** follow the target's enum idiom (`.volatile` in Swift, say).

**Constructors.** A constructor named `new` becomes the language's
constructor (`init`, `__init__`, `initialize`, a C++ or C# constructor);
other constructors become static factories (`Store.open`). Each language
page describes its layout.

### Errors

Each target has a root error type and one type (or case) per error domain and
code, named from the IDL with at most one idiomatic suffix (`Error` or
`Exception`).

The root's name depends on the target:

- C++, Python, Go, and Ruby: `Error`. Python falls back to the library's name
  in PascalCase plus `Error` when the API declares its own `Error`.
- Swift: the module name plus `RuntimeError` (`KvstoreRuntimeError`).
- Kotlin: `FfiException`.
- .NET and Dart: `NativeException`. .NET puts the last segment of its namespace in
  front (`KvstoreNativeException`) when a type already has that name.
- Node.js and WebAssembly: the package name in [PascalCase](#c-identifiers) plus `Error`
  (`KvstoreError`), or plus `LibraryError` when a declaration already has that
  name (`CodecLibraryError` beside the `codec` sample's `CodecError` domain).

Domains and codes mostly follow one rule: convert the name to
[PascalCase](#c-identifiers), strip one trailing `Exceptions`, `Exception`, `Errors`, or
`Error`, then add the target's suffix. That's `Exception` in Kotlin, .NET, and Dart, and
`Error` elsewhere:

| IDL name | With `Error` | With `Exception` |
|----------|--------------|------------------|
| domain `KvError` | `KvError` | `KvException` |
| domain `KitchenErrors` | `KitchenError` | `KitchenException` |
| domain `Failure` | `FailureError` | `FailureException` |
| code `KEY_NOT_FOUND` | `KeyNotFoundError` | `KeyNotFoundException` |

Write code names without a suffix (`KeyNotFound`, not `KeyNotFoundError`) and let the
generator add it. The exceptions to the rule:

- **C** uses the IDL's names as they are (`kvstore_KvError_KeyNotFound`).
- **Swift's enum cases** (`.keyNotFound`), and the code classes that **Kotlin, .NET, and
  Ruby** nest in their domain (`KvException.KeyNotFound`), take no suffix. These four
  keep a suffix that the code already has.
- **In Python**, a code that would hide a builtin gets the domain's name in front, so
  `Timeout` in `KvError` becomes `KvTimeoutError`.
- **In Python, Go, Node.js, and WebAssembly**, a code whose class would have
  another type's name also gets the domain's name in front. For example, `Parse` in
  `DocErrors` becomes `DocParseError` beside a record named `ParseError`. In C++, that
  pair doesn't compile ([issue
  143](https://github.com/weavefoundry/weaveffi/issues/143)).

Don't name any type just `Error`: it clashes with the root type or the language's
own, and the C++, Go, and Swift bindings don't compile. If it's an error domain, the .NET
bindings don't compile either, and TypeScript reports errors ([issue
69](https://github.com/weavefoundry/weaveffi/issues/69)). [C++](/generators/cpp/#known-limitations),
[Swift](/generators/swift/#known-limitations),
[Go](/generators/go/#known-limitations),
[.NET](/generators/dotnet/#known-limitations),
[Python](/generators/python/#known-limitations),
[Dart](/generators/dart/#known-limitations), and [Node.js and
WebAssembly](/generators/node/#known-limitations) have more names to avoid.

### Reserved words

A generated name gains a trailing `_` when it would clash in the target
language:

- **Keywords.** `default` becomes `default_`. Ruby, Node.js, and WebAssembly allow
  keywords as method names, so their members keep them (`entry.end`). .NET escapes
  a keyword parameter instead (`@default`). A few keywords are missed and don't
  compile, such as a callback parameter named `long` in Go ([issue
  143](https://github.com/weavefoundry/weaveffi/issues/143)).
- **Interface members** whose target spelling matches a member the generated
  object wrapper declares or inherits (its release method, say), so the
  wrapper keeps working. Each [language page](/generators/) lists its reserved
  member names.
- **Free functions** that clash with another name the target emits:
  - in Go, one spelled like a type, a constructor, or a static: the `kvstore` sample's
    async `open_store` is `OpenStore_`, because the constructor `Store.open` is
    `OpenStore`;
  - in Go, .NET, and C++, one with a name the bindings define themselves, such as `Check`
    or `detail` (each language page lists its own);
  - in Node.js and WebAssembly, one named `init` (`init_`), a name the WebAssembly package
    exports itself;
  - in Kotlin and Ruby, one that every object has a method for (`toString_`, `freeze_`).

In C, members are prefixed symbols, but a member named `clone` or `destroy`
lowers to the same symbol as the interface's own `_clone` or `_destroy`, so
validation rejects it (`SymbolCollision`).

## Target names

A target is named after what its consumer identifies with. That's the language
when the output is idiomatic to one language (`swift`, `python`, `kotlin`). It's
the runtime when several languages consume the output equally or two targets
share a language: `dotnet` serves C#, F#, and Visual Basic, and `node` and
`wasm` both emit JavaScript. A deployment platform is never a target name:
`kotlin` covers Android and the desktop JVM. The same token names the `--target`
value, the `[generators.<target>]` table, the output directory, and the page
under [Generators](/generators/).
