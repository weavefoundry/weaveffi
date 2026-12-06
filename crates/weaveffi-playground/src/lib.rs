//! Browser playground producer for the WeaveFFI documentation site.
//!
//! This crate exposes WeaveFFI's own IDL parser, validator, and eleven
//! language generators through WeaveFFI's producer macros so the docs site's
//! interactive playground compiles to `wasm32-unknown-unknown` and binds
//! through WeaveFFI's own WebAssembly target.
#![deny(missing_docs)]
#![warn(clippy::missing_errors_doc)]
#![warn(clippy::missing_panics_doc)]
#![warn(clippy::doc_markdown)]

use miette::Diagnostic as _;
use weaveffi_cli::targets::REGISTRY;
use weaveffi_model::ir::CURRENT_SCHEMA_VERSION;
use weaveffi_model::model::ABI_VERSION;
use weaveffi_model::parse::{parse_api_str, ParseError};
use weaveffi_model::pkg::Identity;
use weaveffi_model::validate::{collect_warnings, validate, Sources, ValidationError};

/// One rendered output file produced by a language target.
#[weaveffi::record]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GeneratedFile {
    /// Path relative to the target's output directory.
    pub path: String,
    /// Rendered UTF-8 source text.
    pub contents: String,
}

/// One error or advisory warning produced while parsing or validating an IDL.
#[weaveffi::record]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DiagnosticItem {
    /// Stable diagnostic code (for example `UnknownTypeRef` or `YamlParseError`).
    pub code: String,
    /// Human-readable error or warning message.
    pub message: String,
    /// Optional suggestion describing how to resolve the issue.
    pub help: Option<String>,
    /// 1-indexed line in the input document, when located.
    pub line: Option<u32>,
    /// 1-indexed column in the input document, when located.
    pub column: Option<u32>,
}

/// Summary metadata for one registered generator target.
#[weaveffi::record]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TargetInfo {
    /// Target token (`"c"`, `"swift"`, `"python"`, and so on).
    pub name: String,
    /// One-line description from the CLI registry.
    pub description: String,
}

/// Result of parsing, validating, and rendering an IDL for one target.
#[weaveffi::record]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderOutput {
    /// `true` when parsing, validation, and rendering all succeeded.
    pub ok: bool,
    /// Rendered files when `ok` is `true`, empty otherwise.
    pub files: Vec<GeneratedFile>,
    /// Parse, validation, or target-lookup errors.
    pub errors: Vec<DiagnosticItem>,
    /// Non-fatal advisory lints (populated when validation succeeds).
    pub warnings: Vec<DiagnosticItem>,
}

/// Return the IDL schema version supported by this build.
#[weaveffi::export]
pub fn current_schema_version() -> String {
    CURRENT_SCHEMA_VERSION.to_string()
}

/// Return the C ABI revision supported by this build.
#[weaveffi::export]
pub fn current_abi_version() -> u32 {
    ABI_VERSION
}

/// List every registered language target in registry order.
#[weaveffi::export]
pub fn list_targets() -> Vec<TargetInfo> {
    REGISTRY
        .iter()
        .map(|desc| TargetInfo {
            name: desc.name.to_string(),
            description: desc.description.to_string(),
        })
        .collect()
}

/// Parse `source` (in `"yaml"` or `"json"` format), validate it under
/// `package_name`, and render every file emitted by `target_name`.
#[weaveffi::export]
pub fn render_idl(
    source: &str,
    format: &str,
    package_name: &str,
    target_name: &str,
) -> RenderOutput {
    let api = match parse_api_str(source, format) {
        Ok(api) => api,
        Err(err) => {
            return RenderOutput {
                ok: false,
                files: Vec::new(),
                errors: vec![parse_error_item(&err)],
                warnings: Vec::new(),
            };
        }
    };

    let clean_name = package_name.trim();
    let pkg = if clean_name.is_empty() {
        "demo"
    } else {
        clean_name
    };
    let identity = Identity::named(pkg);
    let filename = if format.eq_ignore_ascii_case("json") {
        "api.json"
    } else {
        "api.yml"
    };
    let sources = Sources::single(filename, source);

    let model = match validate(&api, &identity, Some(&sources)) {
        Ok(model) => model,
        Err(diags) => {
            let errors = diags
                .diagnostics
                .iter()
                .map(|diag| {
                    let (line, column) = diag
                        .span
                        .map(|span| offset_to_line_col(source, span.offset()))
                        .map_or((None, None), |(l, c)| (Some(l), Some(c)));
                    DiagnosticItem {
                        code: validation_code(&diag.error),
                        message: diag.error.to_string(),
                        help: diag.help().map(|h| h.to_string()),
                        line,
                        column,
                    }
                })
                .collect();
            return RenderOutput {
                ok: false,
                files: Vec::new(),
                errors,
                warnings: Vec::new(),
            };
        }
    };

    let warnings = collect_warnings(&api)
        .into_iter()
        .map(|w| DiagnosticItem {
            code: w.code().to_string(),
            message: w.to_string(),
            help: None,
            line: None,
            column: None,
        })
        .collect();

    let Some(desc) = REGISTRY.iter().find(|d| d.name == target_name) else {
        return RenderOutput {
            ok: false,
            files: Vec::new(),
            errors: vec![DiagnosticItem {
                code: "UnknownTarget".to_string(),
                message: format!("unknown target '{target_name}'"),
                help: Some(
                    "choose one of: c, cpp, swift, kotlin, node, wasm, python, dotnet, dart, go, ruby"
                        .to_string(),
                ),
                line: None,
                column: None,
            }],
            warnings,
        };
    };

    let target = match desc.build(toml::Table::new()) {
        Ok(target) => target,
        Err(err) => {
            return RenderOutput {
                ok: false,
                files: Vec::new(),
                errors: vec![DiagnosticItem {
                    code: "TargetConfigError".to_string(),
                    message: err.to_string(),
                    help: None,
                    line: None,
                    column: None,
                }],
                warnings,
            };
        }
    };

    let files = target
        .render(&model)
        .into_iter()
        .map(|file| GeneratedFile {
            path: file.path.into_string(),
            contents: file.contents,
        })
        .collect();

    RenderOutput {
        ok: true,
        files,
        errors: Vec::new(),
        warnings,
    }
}

fn parse_error_item(err: &ParseError) -> DiagnosticItem {
    let (code, line, column) = match err {
        ParseError::Yaml { line, column, .. } => {
            ("YamlParseError", nonzero_u32(*line), nonzero_u32(*column))
        }
        ParseError::Json { line, column, .. } => {
            ("JsonParseError", nonzero_u32(*line), nonzero_u32(*column))
        }
        ParseError::UnsupportedFormat(_) => ("UnsupportedFormat", None, None),
        ParseError::Io { .. } => ("IoError", None, None),
        ParseError::UnknownExtension { .. } => ("UnknownExtension", None, None),
        ParseError::ImportCycle { .. } => ("ImportCycle", None, None),
        ParseError::ImportVersion { .. } => ("ImportVersion", None, None),
    };
    DiagnosticItem {
        code: code.to_string(),
        message: err.to_string(),
        help: err.help().map(|h| h.to_string()),
        line,
        column,
    }
}

fn nonzero_u32(v: usize) -> Option<u32> {
    (v > 0).then(|| u32::try_from(v).unwrap_or(u32::MAX))
}

fn offset_to_line_col(src: &str, offset: usize) -> (u32, u32) {
    let clamped = offset.min(src.len());
    let prefix = &src[..clamped];
    let line = prefix.bytes().filter(|&b| b == b'\n').count() + 1;
    let col = prefix
        .rsplit_once('\n')
        .map_or(prefix, |(_, tail)| tail)
        .chars()
        .count()
        + 1;
    (
        u32::try_from(line).unwrap_or(u32::MAX),
        u32::try_from(col).unwrap_or(u32::MAX),
    )
}

fn validation_code(err: &ValidationError) -> String {
    serde_json::to_value(err)
        .ok()
        .and_then(|v| v.get("code").and_then(|c| c.as_str()).map(str::to_string))
        .unwrap_or_else(|| "ValidationError".to_string())
}

weaveffi::export_runtime!();

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE_IDL: &str = r#"version: "0.13.0"
doc: Sample calculator API
errors:
  - name: MathError
    doc: Arithmetic failures
    codes:
      - name: DivisionByZero
        code: 1
        message: division by zero
functions:
  - name: add
    doc: Add two integers
    params:
      - { name: a, type: i32 }
      - { name: b, type: i32 }
    return: i32
  - name: div
    doc: Divide two integers
    params:
      - { name: a, type: i32 }
      - { name: b, type: i32 }
    return: i32
    throws: MathError
"#;

    #[test]
    fn renders_all_targets() {
        let targets = list_targets();
        assert_eq!(targets.len(), 11);
        for target in targets {
            let out = render_idl(SAMPLE_IDL, "yaml", "mathlib", &target.name);
            assert!(out.ok, "target {} failed: {:?}", target.name, out.errors);
            assert!(
                !out.files.is_empty(),
                "target {} emitted no files",
                target.name
            );
        }
    }

    #[test]
    fn reports_validation_errors_with_location() {
        let bad = "version: \"0.13.0\"\nfunctions:\n  - name: bad\n    return: MissingType\n";
        let out = render_idl(bad, "yaml", "demo", "python");
        assert!(!out.ok);
        assert_eq!(out.errors.len(), 1);
        assert_eq!(out.errors[0].code, "UnknownTypeRef");
        assert_eq!(out.errors[0].line, Some(4));
    }

    #[test]
    fn reports_parse_errors() {
        let out = render_idl("version: [unclosed", "yaml", "demo", "c");
        assert!(!out.ok);
        assert_eq!(out.errors.len(), 1);
        assert_eq!(out.errors[0].code, "YamlParseError");
    }
}
