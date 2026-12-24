import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { definePlugin } from '@astrojs/starlight/expressive-code';

const DOCS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(DOCS_DIR, '..');

// The workspace version as `major.minor`, the form dependency snippets pin.
const WORKSPACE_MINOR = (() => {
  const manifest = fs.readFileSync(path.join(REPO_ROOT, 'Cargo.toml'), 'utf8');
  const match = manifest.match(/\[workspace\.package\][^[]*?^version\s*=\s*"(\d+\.\d+)\./m);
  if (!match) throw new Error('ec-anchor-include: found no workspace version in Cargo.toml');
  return match[1];
})();
const VERSION_TOKEN = '{{version}}';

const INCLUDE_RE = /^[ \t]*\{\{#include[ \t]+([^}\s]+)\}\}[ \t]*$/;
const ANCHOR_START_RE = /ANCHOR:\s*([A-Za-z0-9_-]+)/;
const ANCHOR_END_RE = /ANCHOR_END:\s*([A-Za-z0-9_-]+)/;

/**
 * Resolve an mdBook-style `{{#include path[:anchor]}}` directive against the
 * repository root and return the extracted source lines.
 */
function readIncludedLines(spec) {
  const colonIdx = spec.lastIndexOf(':');
  let rawPath = spec;
  let anchor = null;

  if (colonIdx > 0 && !spec.slice(colonIdx + 1).includes('/')) {
    rawPath = spec.slice(0, colonIdx);
    anchor = spec.slice(colonIdx + 1);
  }

  // Strip leading `../` segments so paths written relative to `docs/src/...`
  // or directly from repo root (`examples/...`) both resolve cleanly.
  const normalized = rawPath.replace(/^(?:\.\.\/)+/, '');
  const resolved = path.resolve(REPO_ROOT, normalized);

  if (!fs.existsSync(resolved)) {
    throw new Error(
      `ec-anchor-include: missing included file "${rawPath}" (resolved to "${resolved}")`,
    );
  }

  const lines = fs.readFileSync(resolved, 'utf8').replace(/\r\n/g, '\n').split('\n');

  if (!anchor) {
    const out = lines.filter(
      (line) => !ANCHOR_START_RE.test(line) && !ANCHOR_END_RE.test(line),
    );
    while (out.length > 0 && out[out.length - 1] === '') {
      out.pop();
    }
    return out;
  }

  let capturing = false;
  let found = false;
  const captured = [];

  for (const line of lines) {
    const startMatch = line.match(ANCHOR_START_RE);
    const endMatch = line.match(ANCHOR_END_RE);

    if (!capturing) {
      if (startMatch && startMatch[1] === anchor) {
        capturing = true;
        found = true;
      }
      continue;
    }

    if (endMatch && endMatch[1] === anchor) {
      capturing = false;
      break;
    }

    // Strip nested anchor markers inside an enclosing anchor (such as
    // `examples/idl/contacts.yml:functions` containing `ANCHOR: async`).
    if (startMatch || endMatch) {
      continue;
    }

    captured.push(line);
  }

  if (!found) {
    throw new Error(`ec-anchor-include: missing ANCHOR "${anchor}" in "${resolved}"`);
  }
  if (capturing) {
    throw new Error(`ec-anchor-include: unclosed ANCHOR "${anchor}" in "${resolved}"`);
  }

  while (captured.length > 0 && captured[captured.length - 1] === '') {
    captured.pop();
  }
  return captured;
}

/**
 * Expressive Code plugin that expands `{{#include path[:anchor]}}` lines from
 * compile-tested repository files at build time, and `{{version}}` to the
 * workspace version, so a release doesn't have to edit the docs.
 */
export function pluginAnchorInclude() {
  return definePlugin({
    name: 'weaveffi-anchor-include',
    hooks: {
      preprocessCode({ codeBlock }) {
        const lines = codeBlock.getLines();
        for (const line of lines) {
          const at = line.text.indexOf(VERSION_TOKEN);
          if (at >= 0) line.editText(at, at + VERSION_TOKEN.length, WORKSPACE_MINOR);
        }
        for (let i = lines.length - 1; i >= 0; i--) {
          const match = lines[i].text.match(INCLUDE_RE);
          if (!match) continue;
          const replacement = readIncludedLines(match[1]);
          codeBlock.deleteLine(i);
          if (replacement.length > 0) {
            codeBlock.insertLines(i, replacement);
          }
        }
      },
    },
  });
}

/**
 * Expressive Code plugin that keeps the hidden "Terminal window" label of shell
 * blocks out of the search index, where it would show up in result excerpts.
 */
export function pluginUnindexedLabels() {
  return definePlugin({
    name: 'weaveffi-unindexed-labels',
    hooks: {
      postprocessRenderedBlock({ renderData }) {
        const caption = renderData.blockAst.children.find((c) => c.tagName === 'figcaption');
        const label = caption?.children.find((c) => c.properties?.className?.includes('sr-only'));
        if (label) label.properties['data-pagefind-ignore'] = '';
      },
    },
  });
}
