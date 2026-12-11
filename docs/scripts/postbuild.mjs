import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.join(DOCS_DIR, 'dist');

const rawBase = process.env.DOCS_BASE ?? '/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

// Legacy mdBook `.html` routes mapped to their Starlight directory paths. The
// mdBook `README.md` chapters were served as `index.html`, which Starlight's
// own `generators/` and `api/` pages replace.
const LEGACY_REDIRECTS = [
  ['intro.html', ''],
  ['print.html', ''],
  ['toc.html', ''],
  ['getting-started.html', 'getting-started/'],
  ['architecture.html', 'architecture/'],
  ['samples.html', 'samples/'],
  ['comparison.html', 'comparison/'],
  ['faq.html', 'faq/'],
  ['stability.html', 'stability/'],
  ['roadmap.html', 'roadmap/'],
  ['guides/producer-macro.html', 'guides/producer-macro/'],
  ['guides/errors-and-memory.html', 'guides/errors-and-memory/'],
  ['guides/async.html', 'guides/async/'],
  ['guides/config.html', 'guides/config/'],
  ['guides/packaging.html', 'guides/packaging/'],
  ['guides/extract.html', 'guides/extract/'],
  ['reference/idl.html', 'reference/idl/'],
  ['reference/abi.html', 'reference/abi/'],
  ['reference/value-buffers.html', 'reference/value-buffers/'],
  ['reference/naming.html', 'reference/naming/'],
  ['reference/completions.html', 'reference/completions/'],
  ['generators/c.html', 'generators/c/'],
  ['generators/cpp.html', 'generators/cpp/'],
  ['generators/swift.html', 'generators/swift/'],
  ['generators/kotlin.html', 'generators/kotlin/'],
  ['generators/node.html', 'generators/node/'],
  ['generators/wasm.html', 'generators/wasm/'],
  ['generators/python.html', 'generators/python/'],
  ['generators/dotnet.html', 'generators/dotnet/'],
  ['generators/dart.html', 'generators/dart/'],
  ['generators/go.html', 'generators/go/'],
  ['generators/ruby.html', 'generators/ruby/'],
  ['api/rust.html', 'api/rust-map/'],
  ['api/doc-style.html', 'api/doc-style/'],
];

if (!fs.existsSync(DIST_DIR)) {
  console.error(`postbuild: ${DIST_DIR} does not exist.`);
  process.exit(1);
}

/**
 * When deploying under a non-root base (`/dev/`, `/v0.26/`), rewrite internal
 * root-relative hrefs inside Markdown content so links stay within that
 * version's subtree. Links tagged `data-root-link` intentionally point to `/`.
 */
function rewriteVersionedLinks(dir) {
  if (base === '/') return 0;
  let updated = 0;
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.html')) {
        const html = fs.readFileSync(full, 'utf8');
        const next = html.replace(
          /<a\b([^>]*?)\bhref="(\/(?!\/)[^"]*)"([^>]*)>/g,
          (whole, pre, href, post) => {
            if (pre.includes('data-root-link') || post.includes('data-root-link')) {
              return whole;
            }
            if (href === base || href.startsWith(base)) {
              return whole;
            }
            const prefixed = `${base}${href.slice(1)}`;
            return `<a${pre}href="${prefixed}"${post}>`;
          },
        );
        if (next !== html) {
          fs.writeFileSync(full, next, 'utf8');
          updated++;
        }
      }
    }
  };
  walk(dir);
  return updated;
}

/**
 * Fail the build when an `{{#include ...}}` directive reached the HTML, which
 * happens when one sits outside a fenced code block, where the Expressive Code
 * plugin in `ec-anchor-include.mjs` doesn't see it.
 */
function findUnexpandedIncludes(dir) {
  const found = [];
  const walk = (cur) => {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.name.endsWith('.html') && fs.readFileSync(full, 'utf8').includes('{{#include')) {
        found.push(path.relative(dir, full));
      }
    }
  };
  walk(dir);
  return found;
}

const unexpanded = findUnexpandedIncludes(DIST_DIR);
if (unexpanded.length > 0) {
  console.error(`postbuild: unexpanded {{#include}} directives in ${unexpanded.join(', ')}`);
  process.exit(1);
}

const rewrittenCount = rewriteVersionedLinks(DIST_DIR);

for (const [legacyFile, targetSlug] of LEGACY_REDIRECTS) {
  const fullDest = `${base}${targetSlug}`;
  const outPath = path.join(DIST_DIR, legacyFile);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="robots" content="noindex" />
    <title>Redirecting to ${fullDest}</title>
    <link rel="canonical" href="${fullDest}" />
    <meta http-equiv="refresh" content="0; url=${fullDest}" />
    <script>
      window.location.replace(${JSON.stringify(fullDest)} + window.location.hash);
    </script>
  </head>
  <body>
    <p>Redirecting to <a href="${fullDest}">${fullDest}</a>...</p>
  </body>
</html>
`;
  fs.writeFileSync(outPath, html, 'utf8');
}

console.log(
  `postbuild: generated ${LEGACY_REDIRECTS.length} legacy redirects` +
    (rewrittenCount > 0 ? ` and prefixed base "${base}" in ${rewrittenCount} HTML files` : ''),
);
