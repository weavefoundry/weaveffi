import fs from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import { satteri } from '@astrojs/markdown-satteri';
import { inlineCode } from './scripts/inline-code.mjs';
import { tableScroll } from './scripts/table-scroll.mjs';
import { pluginAnchorInclude, pluginUnindexedLabels } from './scripts/ec-anchor-include.mjs';

const site = 'https://weaveffi.com';
const rawBase = process.env.DOCS_BASE ?? '/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const siteTitle = process.env.DOCS_TITLE ?? 'WeaveFFI';
const versionKind = process.env.DOCS_VERSION_KIND ?? 'latest'; // 'latest' | 'dev' | 'archived'

// The version switcher and banner label this build `v{major}.{minor}`. The docs
// workflow passes it in; local builds read it from the workspace manifest.
if (!process.env.DOCS_VERSION_LABEL) {
  const manifest = fs.readFileSync(new URL('../Cargo.toml', import.meta.url), 'utf8');
  const [, major, minor] =
    manifest.match(/\[workspace\.package\][^[]*?^version\s*=\s*"(\d+)\.(\d+)\./m) ?? [];
  process.env.DOCS_VERSION_LABEL = major ? `v${major}.${minor}` : 'latest';
}
// `scripts/build-playground.sh` writes the playground's Wasm bundle to
// `public/playground/<hash>/`; the playground page loads it from there.
const playgroundDir = (() => {
  const root = new URL('./public/playground/', import.meta.url);
  if (!fs.existsSync(root)) return '';
  const dirs = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(new URL(`${d.name}/index.js`, root)))
    .map((d) => ({ name: d.name, mtime: fs.statSync(new URL(d.name, root)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  return dirs.length ? `playground/${dirs[0].name}/` : '';
})();

const isNonLatest = versionKind === 'dev' || versionKind === 'archived';

// Validate internal links strictly on root builds (`/`). Versioned `/dev/` and
// `/vX.Y/` builds share the exact same Markdown sources and prefix root-relative
// links in `scripts/postbuild.mjs`.
const enableLinksValidator = base === '/';

// Starlight already emits og:title, og:description, og:url, og:site_name, and
// twitter:card; these add the social preview image (a PNG, since most social
// sites don't render SVG previews) and an icon for iOS home screens.
const head = [
  { tag: 'meta', attrs: { property: 'og:image', content: `${site}${base}og-image.png` } },
  { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
  { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
  {
    tag: 'meta',
    attrs: {
      property: 'og:image:alt',
      content: 'WeaveFFI: one API definition, eleven idiomatic languages.',
    },
  },
  { tag: 'meta', attrs: { name: 'twitter:image', content: `${site}${base}og-image.png` } },
  { tag: 'link', attrs: { rel: 'apple-touch-icon', href: `${base}apple-touch-icon.png` } },
];

if (isNonLatest) {
  head.push({
    tag: 'meta',
    attrs: {
      name: 'robots',
      content: 'noindex, follow',
    },
  });
}

export default defineConfig({
  site,
  base,
  trailingSlash: 'always',
  markdown: {
    processor: satteri({ hastPlugins: [inlineCode(), tableScroll()] }),
  },
  vite: {
    define: { __WF_PLAYGROUND_DIR__: JSON.stringify(playgroundDir) },
  },
  integrations: [
    starlight({
      // src/pages/404.astro renders the not-found page.
      disable404Route: true,
      title: siteTitle,
      description:
        'Generate idiomatic, type-safe bindings for eleven languages from one API definition over a shared C ABI.',
      favicon: '/favicon.svg',
      logo: {
        src: './src/assets/logo.svg',
      },
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/weavefoundry/weaveffi',
        },
      ],
      editLink: {
        baseUrl: 'https://github.com/weavefoundry/weaveffi/edit/main/docs/',
      },
      customCss: ['./src/styles/custom.css'],
      // Rank by how much a page says about a term, not by how large a share of
      // the page it takes up. Otherwise short pages that mention a term outrank
      // the long guide or reference page that covers it.
      //
      // Index `#`, `+`, and `-` too, so searches for `c#`, `c++`, and `--check`
      // match more than their letters.
      pagefind: { index: { includeCharacters: '#+-' }, ranking: { termFrequency: 0 } },
      head,
      expressiveCode: {
        themes: ['github-dark-default', 'github-light-default'],
        plugins: [pluginAnchorInclude(), pluginUnindexedLabels()],
        styleOverrides: {
          borderRadius: '0.5rem',
        },
      },
      components: {
        SocialIcons: './src/components/SocialIcons.astro',
        Banner: './src/components/Banner.astro',
        MarkdownContent: './src/components/MarkdownContent.astro',
      },
      plugins: enableLinksValidator
        ? [
            starlightLinksValidator({
              errorOnRelativeLinks: true,
              exclude: [
                '/api/rust/**',
                '/weaveffi.schema.json',
                '/playground/**',
              ],
            }),
          ]
        : [],
      sidebar: [
        {
          label: 'Start Here',
          items: [
            { label: 'Getting Started', slug: 'getting-started' },
            { label: 'Using a Package', slug: 'guides/using-a-package' },
            {
              label: 'Playground',
              slug: 'playground',
              badge: { text: 'Wasm', variant: 'tip' },
            },
          ],
        },
        {
          label: 'Guides',
          items: [
            { label: 'The Rust Producer Macros', slug: 'guides/producer-macro' },
            { label: 'Export an Existing Crate', slug: 'guides/existing-crate' },
            { label: 'Writing a Producer in C or C++', slug: 'guides/c-producer' },
            { label: 'Errors and Memory', slug: 'guides/errors-and-memory' },
            { label: 'Async and Cancellation', slug: 'guides/async' },
            { label: 'Project Configuration', slug: 'guides/config' },
            { label: 'Packaging', slug: 'guides/packaging' },
            { label: 'Library Mode', slug: 'guides/extract' },
            { label: 'Troubleshooting', slug: 'guides/troubleshooting' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'CLI Reference', slug: 'reference/cli' },
            { label: 'IDL Schema', slug: 'reference/idl' },
            { label: 'C ABI Contract', slug: 'reference/abi' },
            { label: 'Value Buffers', slug: 'reference/value-buffers' },
            { label: 'Naming', slug: 'reference/naming' },
            { label: 'Shell Completions', slug: 'reference/completions' },
          ],
        },
        {
          label: 'Generators',
          items: [
            { label: 'Capability Matrix', slug: 'generators' },
            { label: 'C', slug: 'generators/c' },
            { label: 'C++', slug: 'generators/cpp' },
            { label: 'Swift', slug: 'generators/swift' },
            { label: 'Kotlin', slug: 'generators/kotlin' },
            { label: 'Node.js', slug: 'generators/node' },
            { label: 'WebAssembly', slug: 'generators/wasm' },
            { label: 'Python', slug: 'generators/python' },
            { label: '.NET', slug: 'generators/dotnet' },
            { label: 'Dart', slug: 'generators/dart' },
            { label: 'Go', slug: 'generators/go' },
            { label: 'Ruby', slug: 'generators/ruby' },
          ],
        },
        {
          label: 'Project',
          items: [
            { label: 'Architecture', slug: 'architecture' },
            { label: 'Samples and Examples', slug: 'samples' },
            { label: 'Comparison', slug: 'comparison' },
            { label: 'FAQ', slug: 'faq' },
            { label: 'Stability and Versioning', slug: 'stability' },
            { label: 'Roadmap', slug: 'roadmap' },
          ],
        },
        {
          label: 'API',
          items: [
            { label: 'Rust Crates', slug: 'api' },
            { label: 'Rust API Map', slug: 'api/rust-map' },
            { label: 'Doc Comment Style', slug: 'api/doc-style' },
            // Starlight adds the base itself.
            { label: 'Rustdoc Reference', link: '/api/rust/weaveffi/' },
          ],
        },
      ],
    }),
  ],
});
