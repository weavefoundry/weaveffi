#!/usr/bin/env bash
# Type-check and build the Astro Starlight documentation site, validating every
# internal link, heading anchor, and `{{#include ...}}` snippet from examples/.
#
# Usage:
#   scripts/check-links.sh
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: node and npm must be installed on PATH." >&2
  exit 1
fi

if [ ! -d docs/node_modules ]; then
  echo "Installing docs dependencies..."
  npm --prefix docs ci
fi

echo "Type-checking Astro components..."
npm --prefix docs run check

echo "Building Starlight docs and validating all internal links and anchors..."
npm --prefix docs run build

echo "All documentation links and includes are valid."
