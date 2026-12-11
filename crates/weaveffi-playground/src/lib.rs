//! Browser playground producer for the WeaveFFI documentation site.
//!
//! This crate exposes WeaveFFI's own IDL parser, validator, YAML and JSON
//! serializers, and every registered language generator through WeaveFFI's
//! producer macros. `scripts/build-playground.sh` compiles it to
//! `wasm32-unknown-unknown` with `weaveffi build` and binds it with WeaveFFI's
//! own WebAssembly target, so the docs site's playground runs the same code
//! as the CLI.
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
    /// 1-indexed column in the input document, counted in Unicode scalar
    /// values, when located.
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

/// Result of converting an IDL document between YAML and JSON.
#[weaveffi::record]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConvertOutput {
    /// `true` when the document parsed and was written in the new format.
    pub ok: bool,
    /// The converted document when `ok` is `true`, empty otherwise.
    pub source: String,
    /// The parse or serialization error when `ok` is `false`.
    pub errors: Vec<DiagnosticItem>,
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

/// Parse, validate, and render an IDL document for one target.
///
/// `format` is `"yaml"` (or `"yml"`) or `"json"`. `package_name` plays the
/// role of `[package] name` in `weaveffi.toml`; a blank name falls back to
/// the CLI's default, `api`. `target_name` is one of the names
/// [`list_targets`] returns.
///
/// This function never fails: a parse error, validation errors, or an
/// unknown target come back as [`RenderOutput::errors`], sorted by their
/// position in `source`, with unlocated diagnostics last.
#[weaveffi::export]
pub fn render_idl(
    source: &str,
    format: &str,
    package_name: &str,
    target_name: &str,
) -> RenderOutput {
    let api = match parse_api_str(source, format) {
        Ok(api) => api,
        Err(err) => return RenderOutput::failed(vec![parse_error_item(&err)], Vec::new()),
    };

    let identity = Identity::named(package_name);
    let filename = if format == "json" {
        "api.json"
    } else {
        "api.yml"
    };
    let sources = Sources::single(filename, source);

    let model = match validate(&api, &identity, Some(&sources)) {
        Ok(model) => model,
        Err(diags) => {
            let mut errors: Vec<DiagnosticItem> = diags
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
            errors.sort_by_key(|d| (d.line.is_none(), d.line, d.column));
            return RenderOutput::failed(errors, Vec::new());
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
        let known: Vec<&str> = REGISTRY.iter().map(|d| d.name).collect();
        let error = DiagnosticItem {
            code: "UnknownTarget".to_string(),
            message: format!("unknown target '{target_name}'"),
            help: Some(format!("choose one of: {}", known.join(", "))),
            line: None,
            column: None,
        };
        return RenderOutput::failed(vec![error], warnings);
    };

    let files = desc
        .build_default()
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

/// Convert an IDL document from `from_format` to `to_format`, each
/// `"yaml"` (or `"yml"`) or `"json"`.
///
/// The output is what `weaveffi extract --format` writes for the same API,
/// so comments and the original layout aren't kept. Like [`render_idl`],
/// this never fails: a document that doesn't parse comes back as
/// [`ConvertOutput::errors`].
#[weaveffi::export]
pub fn convert_idl(source: &str, from_format: &str, to_format: &str) -> ConvertOutput {
    let failed = |error: DiagnosticItem| ConvertOutput {
        ok: false,
        source: String::new(),
        errors: vec![error],
    };
    let api = match parse_api_str(source, from_format) {
        Ok(api) => api,
        Err(err) => return failed(parse_error_item(&err)),
    };
    let serialized = match to_format {
        "yaml" | "yml" => serde_saphyr::to_string(&api).map_err(|e| e.to_string()),
        "json" => serde_json::to_string_pretty(&api)
            .map(|json| json + "\n")
            .map_err(|e| e.to_string()),
        other => {
            return failed(parse_error_item(&ParseError::UnsupportedFormat(
                other.to_string(),
            )))
        }
    };
    match serialized {
        Ok(source) => ConvertOutput {
            ok: true,
            source,
            errors: Vec::new(),
        },
        Err(message) => failed(DiagnosticItem {
            code: "SerializeError".to_string(),
            message,
            help: None,
            line: None,
            column: None,
        }),
    }
}

impl RenderOutput {
    /// A failed render carrying `errors` and any `warnings` found first.
    fn failed(errors: Vec<DiagnosticItem>, warnings: Vec<DiagnosticItem>) -> Self {
        Self {
            ok: false,
            files: Vec::new(),
            errors,
            warnings,
        }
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
    let message = match err {
        ParseError::Yaml { message, .. } | ParseError::Json { message, .. } => {
            deserializer_message(message).unwrap_or_else(|| err.to_string())
        }
        _ => err.to_string(),
    };
    DiagnosticItem {
        code: code.to_string(),
        message,
        help: err.help().map(|h| h.to_string()),
        line,
        column,
    }
}

/// The deserializer's own message without the location and source snippet
/// it embeds, since the playground reports the location separately.
///
/// `serde-saphyr` renders `error: line 4 column 4: <message>` followed by a
/// snippet, while `serde_json` appends ` at line 4 column 20`. Returns `None`
/// when nothing is left.
fn deserializer_message(raw: &str) -> Option<String> {
    let mut message = raw.lines().next().unwrap_or_default().trim();
    message = message.strip_prefix("error: ").unwrap_or(message);
    if let Some((head, rest)) = message.split_once(':') {
        if is_line_col(head) {
            message = rest.trim_start();
        }
    }
    if let Some((rest, tail)) = message.rsplit_once(" at ") {
        if is_line_col(tail) {
            message = rest;
        }
    }
    let message = message.trim();
    (!message.is_empty()).then(|| message.to_string())
}

/// Whether `s` reads `line N column M` or `line N, column M`.
fn is_line_col(s: &str) -> bool {
    let is_number = |n: &str| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit());
    s.strip_prefix("line ")
        .and_then(|rest| rest.split_once(" column "))
        .is_some_and(|(line, column)| {
            is_number(line.strip_suffix(',').unwrap_or(line)) && is_number(column)
        })
}

fn nonzero_u32(v: usize) -> Option<u32> {
    (v > 0).then(|| u32::try_from(v).unwrap_or(u32::MAX))
}

/// The 1-indexed line and column (in Unicode scalar values) of byte
/// `offset` in `src`, clamped to the end of `src` and rounded down to a
/// character boundary.
fn offset_to_line_col(src: &str, offset: usize) -> (u32, u32) {
    let mut clamped = offset.min(src.len());
    while !src.is_char_boundary(clamped) {
        clamped -= 1;
    }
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
    fn reports_validation_errors_in_source_order() {
        let bad = "version: \"0.13.0\"\nerrors:\n  - name: E\n    codes:\n      - { name: Zero, code: 0, message: zero }\nfunctions:\n  - name: bad\n    return: MissingType\n";
        let out = render_idl(bad, "yaml", "demo", "c");
        let codes: Vec<&str> = out.errors.iter().map(|d| d.code.as_str()).collect();
        assert_eq!(codes, ["InvalidErrorCode", "UnknownTypeRef"]);
        assert_eq!(out.errors[1].line, Some(8));
        assert_eq!(out.errors[1].column, Some(13));
    }

    #[test]
    fn converts_between_formats_without_changing_the_api() {
        let json = convert_idl(SAMPLE_IDL, "yaml", "json");
        assert!(json.ok, "{:?}", json.errors);
        assert!(json.source.trim_start().starts_with('{'));
        let yaml = convert_idl(&json.source, "json", "yaml");
        assert!(yaml.ok, "{:?}", yaml.errors);
        for (src, format) in [(&json.source, "json"), (&yaml.source, "yaml")] {
            assert_eq!(
                render_idl(src, format, "mathlib", "c"),
                render_idl(SAMPLE_IDL, "yaml", "mathlib", "c"),
            );
        }
    }

    #[test]
    fn reports_conversion_parse_errors() {
        let out = convert_idl("{ not json", "json", "yaml");
        assert!(!out.ok);
        assert!(out.source.is_empty());
        assert_eq!(out.errors[0].code, "JsonParseError");
    }

    #[test]
    fn reports_parse_errors() {
        let out = render_idl("version: [unclosed", "yaml", "demo", "c");
        assert!(!out.ok);
        assert_eq!(out.errors.len(), 1);
        assert_eq!(out.errors[0].code, "YamlParseError");
    }

    #[test]
    fn locates_yaml_parse_errors_without_repeating_the_location() {
        let src = "version: \"0.13.0\"\nfunctionz: []\n";
        let out = render_idl(src, "yaml", "demo", "c");
        let err = &out.errors[0];
        assert_eq!((err.line, err.column), (Some(2), Some(1)));
        assert!(
            err.message.starts_with("unknown field `functionz`"),
            "{}",
            err.message
        );
        assert!(!err.message.contains("line"), "{}", err.message);
        assert!(!err.message.contains('\n'), "{}", err.message);
    }

    #[test]
    fn locates_json_parse_errors_without_repeating_the_location() {
        let src = "{\n  \"version\": \"0.13.0\",\n  \"functions\": [1,]\n}";
        let out = render_idl(src, "json", "demo", "c");
        let err = &out.errors[0];
        assert_eq!(err.code, "JsonParseError");
        assert_eq!(err.line, Some(3));
        assert!(err.column.is_some());
        assert!(!err.message.contains(" at line "), "{}", err.message);
    }

    #[test]
    fn lists_registered_targets_for_unknown_target() {
        let out = render_idl(SAMPLE_IDL, "yaml", "demo", "rust");
        assert!(!out.ok);
        assert_eq!(out.errors[0].code, "UnknownTarget");
        let help = out.errors[0].help.as_deref().unwrap_or_default();
        for target in list_targets() {
            assert!(help.contains(&target.name), "{help}");
        }
    }

    #[test]
    fn blank_package_name_uses_cli_default() {
        let out = render_idl(SAMPLE_IDL, "yaml", "  ", "c");
        assert!(out.ok, "{:?}", out.errors);
        assert!(
            out.files.iter().any(|f| f.path == "api.h"),
            "{:?}",
            out.files
        );
    }

    #[test]
    fn strips_locations_from_deserializer_messages() {
        assert_eq!(
            deserializer_message("error: line 4 column 4: bad indent\n --> <input>:4:4").as_deref(),
            Some("bad indent")
        );
        assert_eq!(
            deserializer_message("trailing comma at line 4 column 20").as_deref(),
            Some("trailing comma")
        );
        assert_eq!(
            deserializer_message("unexpected end of input at line 1, column 1").as_deref(),
            Some("unexpected end of input")
        );
        assert_eq!(
            deserializer_message("expected `,` at the end").as_deref(),
            Some("expected `,` at the end")
        );
        assert_eq!(deserializer_message("line 1 column 1: ").as_deref(), None);
    }

    #[test]
    fn maps_offsets_to_one_indexed_positions() {
        let src = "ab\nçd\n";
        assert_eq!(offset_to_line_col(src, 0), (1, 1));
        assert_eq!(offset_to_line_col(src, 3), (2, 1));
        // Byte 5 is `d`, the second character after the two-byte `ç`.
        assert_eq!(offset_to_line_col(src, 5), (2, 2));
        // Byte 4 falls inside `ç` and rounds down to its start.
        assert_eq!(offset_to_line_col(src, 4), (2, 1));
        assert_eq!(offset_to_line_col(src, 999), (3, 1));
    }
}
