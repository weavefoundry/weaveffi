//! Keep crate version snippets in the docs site in sync with the workspace version.

use std::path::Path;

#[test]
fn docs_crate_versions_match_workspace() {
    let mut parts = env!("CARGO_PKG_VERSION").split('.');
    let expected = format!(
        "{}.{}",
        parts.next().expect("major"),
        parts.next().expect("minor")
    );
    let docs_root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../docs/src/content/docs");
    let mut stack = vec![docs_root];
    let mut checked = 0usize;

    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).expect("read docs dir") {
            let path = entry.expect("dir entry").path();
            if path.is_dir() {
                stack.push(path);
                continue;
            }
            if !matches!(
                path.extension().and_then(|e| e.to_str()),
                Some("md" | "mdx")
            ) {
                continue;
            }
            let text = std::fs::read_to_string(&path).expect("read doc");
            for (idx, line) in text.lines().enumerate() {
                let trimmed = line.trim();
                if !(trimmed.starts_with("weaveffi =") || trimmed.starts_with("weaveffi-cli =")) {
                    continue;
                }
                checked += 1;
                assert!(
                    trimmed.contains(&format!("\"{expected}\"")),
                    "{}:{}: expected weaveffi crate version \"{expected}\", found: {trimmed}",
                    path.display(),
                    idx + 1
                );
            }
        }
    }

    assert!(
        checked > 0,
        "expected at least one crate dependency snippet in docs"
    );
}
