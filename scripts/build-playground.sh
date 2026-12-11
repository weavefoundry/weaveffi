#!/usr/bin/env bash
# Build the browser playground's wasm32 module and generate its WeaveFFI Wasm
# bindings into docs/public/playground/<hash>/, where <hash> is a digest of
# the bundle's files. A new bundle gets a new URL, so a browser can never pair
# a cached index.js with a newer .wasm; docs/astro.config.mjs finds the
# directory at build time.
#
# Usage:
#   scripts/build-playground.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

TARGET_DIR="${CARGO_TARGET_DIR:-$REPO_ROOT/target}"
OUT_DIR="$REPO_ROOT/docs/public/playground"
TMP_GEN="$(mktemp -d)"
trap 'rm -rf "$TMP_GEN"' EXIT

echo "Building weaveffi-cli..."
cargo build -p weaveffi-cli

CLI="$TARGET_DIR/debug/weaveffi"

# The module is downloaded by every playground visitor, so optimize the
# release build for size and strip the symbol name section. These settings
# apply to this build only; the workspace's release profile is unchanged.
echo "Building weaveffi-playground for wasm32-unknown-unknown..."
CARGO_PROFILE_RELEASE_OPT_LEVEL=s \
CARGO_PROFILE_RELEASE_LTO=true \
CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
CARGO_PROFILE_RELEASE_STRIP=symbols \
  "$CLI" build crates/weaveffi-playground --platforms wasm32 --strict

WASM_BIN="$TARGET_DIR/weaveffi/wasm32/weaveffi_playground.wasm"
if [ ! -f "$WASM_BIN" ]; then
  echo "ERROR: expected $WASM_BIN to be produced" >&2
  exit 1
fi

echo "Generating WeaveFFI WebAssembly bindings for weaveffi-playground..."
"$CLI" generate crates/weaveffi-playground \
  --target wasm \
  --library "$WASM_BIN" \
  -o "$TMP_GEN"

BUNDLE="$TMP_GEN/bundle"
mkdir -p "$BUNDLE"
# Copy every generated module so a new import in index.js can't go missing.
cp "$TMP_GEN"/wasm/*.js "$BUNDLE/"
cp "$WASM_BIN" "$BUNDLE/weaveffi_playground.wasm"
HASH="$(cd "$BUNDLE" && cat $(ls | LC_ALL=C sort) | shasum -a 256 | cut -c1-12)"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"
mv "$BUNDLE" "$OUT_DIR/$HASH"

echo "Playground Wasm bundle ready in $OUT_DIR/$HASH:"
ls -lh "$OUT_DIR/$HASH"
