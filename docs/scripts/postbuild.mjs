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
  // Rustdoc, which the docs workflow copies here, writes no index of its crates.
  ['api/rust/index.html', 'api/rust/weaveffi/'],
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

/** The built pages whose HTML matches `test`, relative to the output directory. */
function findPages(test) {
  return fs
    .readdirSync(DIST_DIR, { recursive: true })
    .filter((file) => file.endsWith('.html'))
    .filter((file) => test(fs.readFileSync(path.join(DIST_DIR, file), 'utf8')));
}

// Fail when a directive that `ec-anchor-include.mjs` expands reached the HTML,
// which happens to one outside a fenced code block.
const unexpanded = findPages((html) => html.includes('{{#include') || html.includes('{{version}}'));
if (unexpanded.length > 0) {
  console.error(`postbuild: unexpanded {{...}} directives in ${unexpanded.join(', ')}`);
  process.exit(1);
}

// When a Markdown page has an error (a missing include, for example), Astro
// logs it, publishes the page empty, and still exits 0. The 404 page has only a
// banner.
const empty = findPages((html) =>
  /class="sl-markdown-content"[^>]*>\s*<\/div>/.test(html),
).filter((file) => file !== '404.html');
if (empty.length > 0) {
  console.error(`postbuild: pages without content (see the errors above): ${empty.join(', ')}`);
  process.exit(1);
}

// The minified scripts drop their license comments, so publish the notices.
const notices = ['@astrojs/starlight', 'highlight.js', 'pagefind'].flatMap((name) => {
  const license = path.join(DOCS_DIR, 'node_modules', name, 'LICENSE');
  // Pagefind's `LICENSE` is a directory of several.
  const files = fs.statSync(license).isDirectory()
    ? fs.readdirSync(license, { recursive: true }).map((file) => path.join(license, file))
    : [license];
  return files
    .filter((file) => fs.statSync(file).isFile())
    .map((file) => `${name}\n${'='.repeat(name.length)}\n\n${fs.readFileSync(file, 'utf8').trim()}\n`);
});
fs.writeFileSync(path.join(DIST_DIR, 'third-party-licenses.txt'), notices.join('\n\n'), 'utf8');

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
