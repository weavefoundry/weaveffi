# Contributing to WeaveFFI

## Development environment

1. Install the [Rust toolchain](https://rustup.rs/) (stable channel),
   [`just`](https://github.com/casey/just), and `cargo-insta`
   (`cargo install just cargo-insta --locked`). If you already have Rust, run
   `rustup update stable` first. The macro UI tests compare exact compiler
   messages, so they fail on an older compiler ([issue
   80](https://github.com/weavefoundry/weaveffi/issues/80)).
2. Clone the repository:

```bash
git clone https://github.com/weavefoundry/weaveffi.git
cd weaveffi
```

3. Build the workspace:

```bash
cargo build --workspace
```

4. Run all tests (without `just`, run `cargo insta test --workspace --check`):

```bash
just test
```


## Claiming an issue

To avoid duplicate work, claim an issue before you start on it:

1. Check the issue's assignee and any linked pull requests. If either exists, the issue is taken.
2. Comment on the issue to claim it and wait for a maintainer to assign it to you before opening a pull request.
3. If you stop working on an assigned issue, leave a comment so it can be reassigned.

Unsolicited pull requests for issues that are already assigned or already have an open pull request will be closed as duplicates, even if the work is good.

## Everyday workflow

The `justfile` wraps the commands CI runs:

| Command | What it does |
|---------|--------------|
| `just check` | Runs `cargo fmt --check`, Clippy (with the doc lints), and rustdoc, denying warnings |
| `just test` | Runs every test with `cargo insta test --workspace --check`, which fails on snapshot drift |
| `just snapshots` | Accepts snapshot changes after you review them |
| `just fixtures [targets...]` | Compile-checks the generated fixtures with each language's toolchain |
| `just conformance` | Runs the end-to-end conformance harness (for one language, `ONLY=python just conformance`) |
| `just docs` | Builds the playground and the Starlight docs site |

Run `just check` and `just test` before every push. Changes to a generator
should also pass that target's fixture check and conformance lanes. Some code
is shared, so check every target it reaches: `targets/js/` renders both Node.js
and WebAssembly, `cabi.rs` renders the C header that C, C++, Swift, and Go ship,
and `codegen/` can affect them all.

To try a change by hand, use `cargo run --` in place of `weaveffi`:

```bash
cargo run -- generate samples/kvstore -o bindings
```

### Snapshot tests

Snapshot tests (`crates/weaveffi-cli/tests/snapshots.rs`) render every
registered target for every fixture in `crates/weaveffi-cli/tests/fixtures/`
and pin the exact output for the `kitchen_sink` fixture, file by file, using
[`cargo-insta`](https://insta.rs/). Fixed files (runtimes, package
manifests, and READMEs, listed per target by `Target::fixed_files`) aren't
snapshotted, and a target's copy of the C header is asserted byte-equal to
the C target's own header instead. The other fixtures are covered by the
fixture compile checks, the determinism test, and targeted assertions in
each target's unit tests (`tests.rs`, or `mod.rs` for C), which should test only
target-specific naming, escaping, and configuration, not what the snapshot
already pins. When
output changes on purpose, write the new output to `.snap.new` files, then review
it (`a` accepts, `r` rejects, and `s` skips):

```bash
cargo insta test --workspace
cargo insta review
```

To check one target quickly, name it:

```bash
cargo insta test -p weaveffi-cli --test snapshots -- python
```

Review every diff. Commit accepted `.snap` files in the same commit as the
code that produced them, and never commit `.snap.new` files; CI rejects
pending snapshots. If you rename or remove a generated file, delete its old snapshot
yourself, because CI doesn't notice one that no test uses.

### The JSON Schema

CI also checks that `weaveffi.schema.json` matches the IR, but `just check` and
`just test` don't. After changing `crates/weaveffi-model/src/ir.rs`, even just a doc
comment, regenerate it:

```bash
cargo test -p weaveffi-model --test regen_schema -- --ignored
```

### Changing the IDL

A new IDL feature touches every layer, in this order:

1. Change the types in `crates/weaveffi-model/src/ir.rs`. Add any validation rule to
   `src/validate/`, with a test.
2. Carry the change through the model (`src/model/`), the signatures in
   `contract.rs` if it affects a call, and the producer macros. A new type or kind of
   call also needs support in the runtime (`crates/weaveffi/src/rt/`). If the change
   breaks the C ABI, raise `ABI_VERSION` in both `crates/weaveffi-model/src/model/mod.rs`
   and `crates/weaveffi/src/rt/mod.rs`.
3. If the previous release would reject or misread the new format, bump
   `CURRENT_SCHEMA_VERSION`, and update the `version:` of every IDL in the repository
   and the docs (`git grep -F` finds the old one).
4. Regenerate the JSON Schema.
5. Use the feature in the `kitchen_sink` fixture, update every generator, and review
   the snapshots.
6. Use it in `samples/kvstore`, and assert it in every language's consumer.
7. Document it in the [IDL reference](docs/src/content/docs/reference/idl.md) and the
   [producer macro guide](docs/src/content/docs/guides/producer-macro.md). If it changes
   the C ABI, update the [ABI contract](docs/src/content/docs/reference/abi.md) too, and
   for a new revision, everything that names the old one
   (`git grep -iE "revision 6|ABI-6|ABI_VERSION 6"`).

### Fixing a bug the docs mention

The docs warn about many open bugs and link each one's issue. When you fix a bug, remove
its warnings in the same pull request. For issue 66, this finds them:

```bash
git grep -nw "issues/66"
```

### Fixture compile checks

Snapshots prove the text didn't change, not that it compiles.
`cargo xtask fixtures <target>` generates every fixture and compiles or
type-checks it with the target language's toolchain (through
`scripts/fixtures/<target>.sh`). Run it for any target whose output you
change; CI runs one job per target. A missing tool (including `mypy` 1.x for
Python) is reported as a skip locally and fails the check when `CI=true`. The Python
and Ruby checks (and conformance lanes) need Python 3.10 and Ruby 3.2 or
newer: they use the `python3` and `ruby` on PATH when those are new enough,
and otherwise look for a `python3.N` on PATH or Homebrew's Ruby (see
`scripts/toolchains.sh`).

### Conformance

`cargo xtask conformance` (or `conformance/run.sh`) builds the three sample producers (`calculator`,
`codec`, and `kvstore`; see [Samples](docs/src/content/docs/samples.md)) with leak
counters on, generates bindings, and runs real consumers in every language against
them: one lane per sample per language, named `<lang>-<sample>`, with its consumer in
`conformance/<lang>/` (WebAssembly runs the Node.js ones). C has two more:
`c-producer-exports`, for a producer written in C, and `c-examples`, for the C and
C++ code in the docs. Each consumer must exit 0 with every leak counter at zero. A new feature belongs in `samples/kvstore` (or in
`samples/codec`'s vector table, for a new wire shape), with assertions in
every language's consumer.

Run one language, run a language and a single lane, or skip lanes and reuse the
generated bindings:

```bash
cargo xtask conformance --only python
cargo xtask conformance --only c,go-kvstore
cargo xtask conformance --skip wasm --no-gen
```

`--lane-timeout` (or `LANE_TIMEOUT`) sets the per-lane limit in seconds
(default 300), and `ONLY`, `SKIP`, and `SKIP_GEN` in the environment work as
the flags do. A missing toolchain skips its language with a note locally and
fails it when `CI=true`. The WebAssembly lanes also need the
`wasm32-unknown-unknown` Rust target (`rustup target add
wasm32-unknown-unknown`), and fail without it.

`cargo xtask skew` checks the C bindings against a library of a different version:
bindings older than the library load it, a changed declaration is reported
by its path, and a declaration the library lacks fails to link. (Bindings that load
the library at run time report a missing one by name instead.)

`crates/weaveffi-cli/tests/generator_proptest.rs` renders random valid APIs
with every registered target and compiles the C header for each.

## Documentation

- **Prose docs** live under `docs/src/content/docs/` and build with
  [Astro Starlight](https://starlight.astro.build/). Follow `AGENTS.md` for
  style. `scripts/check-links.sh` type-checks Astro components, expands
  `{{#include}}` examples, and validates every internal link and heading
  anchor; CI runs it on every PR. In a code block, write a WeaveFFI crate's
  version as `{{version}}`; the build fills in the workspace version. Add a new page to
  the sidebar in `docs/astro.config.mjs`; the build doesn't notice if it's missing.
- **API docs** come from Rust doc comments. Every public item in the library
  crates has one, enforced by `#![deny(missing_docs)]` and the Clippy doc
  lints (`missing_errors_doc`, `missing_panics_doc`, `missing_safety_doc`,
  `doc_markdown`). See the
  [doc comment style guide](docs/src/content/docs/api/doc-style.md).

The docs site needs Node.js 22.12 or later. Install its dependencies once
with `npm --prefix docs ci`, then preview it with `just docs-dev` or build it
with `just docs`. The playground's Wasm bundle needs the
`wasm32-unknown-unknown` Rust target (`rustup target add
wasm32-unknown-unknown`); `just docs` builds it, and for `just docs-dev` run
`bash scripts/build-playground.sh` first if you want the playground working
in preview.

## Adding a new generator

Read the [architecture guide](docs/src/content/docs/architecture.mdx) first; its "Adding a
generator" section is the checklist. In short: add
`crates/weaveffi-cli/src/targets/<lang>/` implementing `Target` (rendering
from the bindings stored on the model, dispatching each value on its
`Crossing` from `codegen/values.rs`, and using the shared emitters in
`codegen/`), register
it with one entry in `REGISTRY` in `crates/weaveffi-cli/src/targets/mod.rs`
(which also adds it to `--target`, the config tables, and the determinism
tests), update the other lists of targets that the checklist names, add
`scripts/fixtures/<lang>.sh` and `conformance/<lang>/` and list the target in the
CI matrices and in `TARGETS` and `LANGS` in `xtask/src/main.rs` (a test checks
these against the registry), and document it, with its tier, under `docs/src/content/docs/generators/`.

## Fuzzing

Fuzz harnesses for the parsers, the validator, the library-metadata decoder, and
the runtime's value-buffer decoders live in `crates/weaveffi-fuzz` and are
driven by [`cargo-fuzz`](https://github.com/rust-fuzz/cargo-fuzz) +
`libFuzzer`. They require nightly Rust because the libFuzzer sanitizer flags
are unstable.

Install once:

```bash
rustup toolchain install nightly
cargo install cargo-fuzz --locked
```

Seed a target's corpus from its committed seeds and the snapshot fixtures
(needs `pip install pyyaml`), then run it for 60 seconds (swap the target
name for any of `fuzz_parse_yaml`, `fuzz_parse_json`, `fuzz_parse_type_ref`,
`fuzz_validate`, `fuzz_value_buffer`, `fuzz_meta_frames`):

```bash
python3 crates/weaveffi-fuzz/seed_corpus.py fuzz_parse_yaml \
    crates/weaveffi-fuzz/corpus/fuzz_parse_yaml
cargo +nightly fuzz run \
    --fuzz-dir crates/weaveffi-fuzz \
    --features fuzzing \
    fuzz_parse_yaml \
    -- -max_total_time=60
```

Drop `-max_total_time=60` to fuzz indefinitely.

### Triaging a crash

When libFuzzer finds an input that panics or aborts it writes the bytes to
`crates/weaveffi-fuzz/artifacts/<target>/crash-<hash>`. To triage:

1. Pretty-print the input as the target sees it:

   ```bash
   cargo +nightly fuzz fmt \
       --fuzz-dir crates/weaveffi-fuzz \
       --features fuzzing \
       <target> \
       crates/weaveffi-fuzz/artifacts/<target>/crash-<hash>
   ```

2. Minimize the reproducer:

   ```bash
   cargo +nightly fuzz tmin \
       --fuzz-dir crates/weaveffi-fuzz \
       --features fuzzing \
       <target> \
       crates/weaveffi-fuzz/artifacts/<target>/crash-<hash>
   ```

3. Convert the minimized input into a regression test in `weaveffi-model`
   (which owns the parsers, the validator, and the metadata decoder) or
   `weaveffi` (which owns the value-buffer decoders) **before** fixing the bug,
   so the failure is locked in and can't regress.

## Commit conventions

This repo uses Conventional Commits for all commits. Keep it simple: we don't use scopes.

Use the form:

```
<type>: <subject>

[optional body]

[optional footer(s)]
```

Subject rules:

- Imperative mood, starting with a lowercase letter, no trailing period, 72
  characters or fewer
- UTF-8 allowed; avoid emoji in the subject

Keep every line of the body to 100 characters or fewer. CI checks each commit in the
pull request, so one long line fails it.

Accepted types:

- `build`: build system or external dependencies (e.g., package.json, tooling)
- `chore`: maintenance (no app behavior change)
- `ci`: continuous integration configuration (workflows, pipelines)
- `docs`: documentation only
- `feat`: user-facing feature or capability
- `fix`: bug fix
- `perf`: performance improvements
- `refactor`: code change that neither fixes a bug nor adds a feature
- `revert`: revert of a previous commit
- `style`: formatting/whitespace (no code behavior)
- `test`: add/adjust tests only

Examples:

```text
feat: add SwiftPM scaffolding for Swift bindings
fix: correct C string ownership in Kotlin generator
docs: document memory management and error mapping
style: format generated TypeScript definitions
chore: update Gradle wrapper and Android build scripts
ci: add workflow to build Wasm target
perf: speed up header parser for large C APIs
refactor: extract template engine from codegen core
test: add fixtures for calculator sample
revert: revert "perf: speed up header parser for large C APIs"
```

Breaking changes:

- Put `!` after the type in the pull request's title. A squash merge keeps only the
  title, so release-plz never sees a `BREAKING CHANGE:` footer in a commit.

```text
feat!: switch JS generator from callbacks to Promises
```

## Versioning and releases

- Every published crate shares one version, set once in the root
  `Cargo.toml` (`[workspace.package]`).
- Releases are automated by [release-plz](https://release-plz.dev/)
  (`release-plz.toml`, `.github/workflows/release.yml`). Once a `feat`, `fix`, `perf`,
  `revert`, or breaking (`!`) commit has changed a published crate, each push to `main`
  opens or updates a release PR that bumps the version and updates `CHANGELOG.md`. CI
  runs on that PR, but GitHub doesn't require it to pass, so check it before you merge.
- Merging the release PR publishes every crate to crates.io, tags
  `v{version}`, and creates the GitHub release, which triggers
  `.github/workflows/release-binaries.yml` to attach prebuilt `weaveffi`
  binaries (the archives `cargo binstall weaveffi-cli` resolves). Once
  they're attached, the same workflow adds their `SHA256SUMS` and the
  Homebrew formula rendered from them (`scripts/render-formula.py` fills in
  `packaging/homebrew/weaveffi.rb.in`), and pushes the formula to
  [weavefoundry/homebrew-tap](https://github.com/weavefoundry/homebrew-tap)
  with the `HOMEBREW_TAP_TOKEN` organization secret.
- While the version is `0.x`, breaking changes and `feat` commits bump the minor
  version, and `fix`, `perf`, and `revert` commits bump the patch version. Only `feat`, `fix`,
  `perf`, and `revert` commits appear in the changelog.
- Don't bump versions or edit `CHANGELOG.md` by hand.
- Publishing needs `CARGO_REGISTRY_TOKEN`, a repository secret, and `RELEASE_TOKEN`, an
  organization secret. With GitHub's built-in token instead, the release would start
  neither the binaries nor the docs.
- The release also publishes the docs. Don't push to `main` until they're up, because a
  push can cancel a docs run that's still waiting.

If a release stops partway:

- **A crate didn't publish:** rerun the failed job, which skips the crates that did. If
  the fix needs a commit, merge it from a branch whose name starts with `release-plz-`.
  Other merges don't publish.
- **Every crate is published, but there's no GitHub release:** a rerun may not make one.
  Run `gh release create v{version} --target <commit> --title v{version} --notes "<notes>"`
  with the release commit and its changelog entry.
- **The binaries or the Homebrew formula failed:** rerun the failed jobs. After 30 days,
  run `gh workflow run release-binaries.yml -f tag=v{version}`, which replaces every
  archive.
- **The docs didn't deploy:** run `gh workflow run docs.yml -f tag=v{version}`.

### Branching rules

- `main`: default branch.
- All work branches are created from `main`.

#### Branch naming

- Use lowercase kebab-case; no spaces; keep names concise (aim ≤ 40 chars).
- Branch prefixes match Conventional Commit types:
  - `feat/<short-desc>`
  - `fix/<short-desc>`
  - `chore/<short-desc>`
  - `docs/<short-desc>`
  - `ci/<short-desc>`
  - `refactor/<short-desc>`
  - `test/<short-desc>`
  - `perf/<short-desc>`
  - `build/<short-desc>`

Examples:

```text
feat/struct-codegen
fix/swift-string-ownership
docs/contributing-guidelines
ci/add-wasm-workflow
build/update-clap
refactor/extract-template-engine
test/calculator-fixtures
fix/android-load-crash
```

## CI

- **CI** (`ci.yml`): formatting, clippy, rustdoc, and a build of
  `weaveffi-model` without its IDL features; the test suite with snapshot
  checks on Linux, macOS, and Windows; `weaveffi generate --check` on
  every sample, the JSON Schema drift check, and a `wasm32` build of every sample
  whose embedded metadata must match the native build's, along with a build of the
  docs playground; the fixture compile
  check per target; the conformance harness per language on Linux and macOS
  (and, for Python, .NET, and Node.js, on Windows); the version-skew check;
  an MSRV build; Miri over the runtime's unit tests; an Android job that
  runs `weaveffi build` with the NDK; and a package install smoke test
  (`scripts/package-smoke.sh`) on Linux and macOS.
- **Quality** (`quality.yml`): `cargo deny`, `cargo audit`, `cargo machete`,
  coverage with `cargo llvm-cov`, and the docs link check.
- **Docs** (`docs.yml`): builds and deploys the Starlight docs site (with the playground) and rustdoc, under `/dev/` from `main` and under `/v<major>.<minor>/` (and, for the newest release, the site root) from a release tag. A docs change reaches the site root with the next release.
- **Bench** (`bench.yml`): a weekly sampled benchmark run, uploaded as an
  artifact. Pull requests run each benchmark once in `ci.yml`.
- **Fuzz** (`fuzz.yml`): a daily 60-second run of every fuzz target from a
  corpus seeded with the committed seeds and the snapshot fixtures.
- **PR Lint** (`pr-lint.yml`): checks the PR title and commit messages
  against Conventional Commits.
- **Release** (`release.yml`) and **Release binaries**
  (`release-binaries.yml`): see above.

## Security

- Do not commit secrets or credentials.

## License

By contributing, you agree that your contributions are licensed under the repository's MIT OR Apache-2.0 License.
