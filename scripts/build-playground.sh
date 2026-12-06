#!/usr/bin/env bash
# Build the browser playground's wasm32 module and generate its WeaveFFI Wasm
# bindings into docs/public/playground/.
#
# Usage:
#   scripts/build-playground.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

OUT_DIR="$REPO_ROOT/docs/public/playground"
TMP_GEN="$(mktemp -d)"
trap 'rm -rf "$TMP_GEN"' EXIT

echo "Building weaveffi-cli..."
cargo build -p weaveffi-cli

CLI="$REPO_ROOT/target/debug/weaveffi"

echo "Building weaveffi-playground for wasm32-unknown-unknown..."
"$CLI" build crates/weaveffi-playground --platforms wasm32 --strict

WASM_BIN="$REPO_ROOT/target/weaveffi/wasm32/weaveffi_playground.wasm"
if [ ! -f "$WASM_BIN" ]; then
  echo "ERROR: expected $WASM_BIN to be produced" >&2
  exit 1
fi

echo "Generating WeaveFFI WebAssembly bindings for weaveffi-playground..."
"$CLI" generate crates/weaveffi-playground \
  --target wasm \
  --library "$WASM_BIN" \
  -o "$TMP_GEN"

rm -rf "$OUT_DIR"
mkdir -p "$OUT_DIR"
cp "$TMP_GEN/wasm/index.js" "$TMP_GEN/wasm/runtime.js" "$TMP_GEN/wasm/linear.js" "$OUT_DIR/"
cp "$WASM_BIN" "$OUT_DIR/weaveffi_playground.wasm"

echo "Playground Wasm bundle ready in $OUT_DIR:"
ls -lh "$OUT_DIR"
