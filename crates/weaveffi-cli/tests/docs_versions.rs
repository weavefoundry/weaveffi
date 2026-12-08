//! Keep the version numbers the docs site hard-codes in sync with the
//! workspace: crate dependency snippets and the IDL schema version in
//! examples and playground presets.

use std::path::{Path, PathBuf};

use weaveffi_model::ir::CURRENT_SCHEMA_VERSION;

/// The docs site's `src` directory.
fn docs_src() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/src")
}

/// Every Markdown page under `docs/src/content/docs`, as `(path, text)`.
fn doc_pages() -> Vec<(PathBuf, String)> {
    let mut pages = Vec::new();
    let mut stack = vec![docs_src().join("content/docs")];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).expect("read docs dir") {
            let path = entry.expect("dir entry").path();
            if path.is_dir() {
                stack.push(path);
            } else if matches!(
                path.extension().and_then(|e| e.to_str()),
                Some("md" | "mdx")
            ) {
                let text = std::fs::read_to_string(&path).expect("read doc");
                pages.push((path, text));
            }
        }
    }
    assert!(!pages.is_empty(), "found no docs pages");
    pages
}

/// The workspace version as `major.minor`, the form the docs pin.
fn workspace_minor() -> String {
    let mut parts = env!("CARGO_PKG_VERSION").split('.');
    format!(
        "{}.{}",
        parts.next().expect("major"),
        parts.next().expect("minor")
    )
}

/// The version a `Cargo.toml` dependency line pins for a `weaveffi` crate,
/// or `None` when the line declares no such dependency or pins no version
/// (a `path` or `git` dependency).
fn dependency_version(line: &str) -> Option<&str> {
    let (key, value) = line.trim().split_once('=')?;
    let key = key.trim();
    if key != "weaveffi" && !key.starts_with("weaveffi-") {
        return None;
    }
    let value = value.trim();
    let quoted = match value.find("version") {
        Some(at) if value.starts_with('{') => value[at + "version".len()..]
            .trim_start()
            .strip_prefix('=')?
            .trim_start(),
        _ => value,
    };
    quoted.strip_prefix('"')?.split('"').next()
}

/// The versions `cargo add weaveffi@X` or `weaveffi-cli@X` names in `line`.
fn cargo_add_versions(line: &str) -> impl Iterator<Item = &str> {
    line.split_whitespace().filter_map(|word| {
        let (krate, version) = word.split_once('@')?;
        (krate == "weaveffi" || krate.starts_with("weaveffi-")).then_some(version)
    })
}

#[test]
fn docs_crate_versions_match_workspace() {
    let expected = workspace_minor();
    let mut checked = 0usize;
    for (path, text) in doc_pages() {
        for (idx, line) in text.lines().enumerate() {
            let versions = dependency_version(line)
                .into_iter()
                .chain(cargo_add_versions(line));
            for version in versions {
                checked += 1;
                assert_eq!(
                    version,
                    expected,
                    "{}:{}: a weaveffi crate pins \"{version}\", but the workspace is at \
                     \"{expected}\": {}",
                    path.display(),
                    idx + 1,
                    line.trim()
                );
            }
        }
    }
    assert!(
        checked > 0,
        "expected at least one weaveffi crate dependency snippet in the docs"
    );
}

#[test]
fn docs_idl_schema_versions_are_current() {
    let playground = docs_src().join("components/PlaygroundApp.astro");
    let playground_text = std::fs::read_to_string(&playground).expect("read PlaygroundApp.astro");
    let mut files = doc_pages();
    files.push((playground.clone(), playground_text));

    let mut playground_presets = 0usize;
    for (path, text) in &files {
        for (idx, line) in text.lines().enumerate() {
            // A playground preset opens its template literal on this line.
            let trimmed = line.trim();
            let trimmed = trimmed.strip_prefix("code: `").unwrap_or(trimmed);
            let Some(version) = trimmed
                .strip_prefix("version: \"")
                .and_then(|rest| rest.split('"').next())
            else {
                continue;
            };
            if *path == playground {
                playground_presets += 1;
            }
            assert_eq!(
                version,
                CURRENT_SCHEMA_VERSION,
                "{}:{}: an IDL example declares schema version \"{version}\", but WeaveFFI \
                 only accepts \"{CURRENT_SCHEMA_VERSION}\"",
                path.display(),
                idx + 1
            );
        }
    }
    assert!(
        playground_presets > 0,
        "expected the playground presets to declare a schema version"
    );
}

#[test]
fn dependency_version_reads_every_form() {
    assert_eq!(dependency_version(r#"weaveffi = "0.26""#), Some("0.26"));
    assert_eq!(dependency_version(r#"  weaveffi-cli="0.25""#), Some("0.25"));
    assert_eq!(
        dependency_version(r#"weaveffi = { version = "0.24", features = ["0.26"] }"#),
        Some("0.24")
    );
    assert_eq!(
        dependency_version(r#"weaveffi = { path = "../weaveffi" }"#),
        None
    );
    assert_eq!(dependency_version(r#"weaveffi_ffi = "1.0""#), None);
    assert_eq!(dependency_version("let weaveffi = 3;"), None);
    assert_eq!(
        cargo_add_versions("cargo add weaveffi@0.26 serde@1").collect::<Vec<_>>(),
        ["0.26"]
    );
}
