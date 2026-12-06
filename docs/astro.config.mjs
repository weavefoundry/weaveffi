import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import { pluginAnchorInclude } from './scripts/ec-anchor-include.mjs';

const rawBase = process.env.DOCS_BASE ?? '/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
const siteTitle = process.env.DOCS_TITLE ?? 'WeaveFFI';
const versionKind = process.env.DOCS_VERSION_KIND ?? 'latest'; // 'latest' | 'dev' | 'archived'
const isNonLatest = versionKind === 'dev' || versionKind === 'archived';

// Validate internal links strictly on root builds (`/`). Versioned `/dev/` and
// `/vX.Y/` builds share the exact same Markdown sources and prefix root-relative
// links in `scripts/postbuild.mjs`.
const enableLinksValidator = base === '/';

const head = [
  {
    tag: 'meta',
    attrs: {
      property: 'og:type',
      content: 'website',
    },
  },
  {
    tag: 'meta',
    attrs: {
      property: 'og:site_name',
      content: 'WeaveFFI',
    },
  },
  {
    tag: 'meta',
    attrs: {
      property: 'og:image',
      content: 'https://weaveffi.com/og-image.svg',
    },
  },
  {
    tag: 'meta',
    attrs: {
      name: 'twitter:card',
      content: 'summary_large_image',
    },
  },
  {
    tag: 'meta',
    attrs: {
      name: 'twitter:image',
      content: 'https://weaveffi.com/og-image.svg',
    },
  },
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
  site: 'https://weaveffi.com',
  base,
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: siteTitle,
      description:
        'Generate idiomatic, type-safe bindings for 11 languages from one API definition over a stable C ABI.',
      favicon: '/favicon.svg',
      logo: {
        src: './public/favicon.svg',
        alt: 'WeaveFFI',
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
      head,
      expressiveCode: {
        themes: ['github-dark-default', 'github-light-default'],
        plugins: [pluginAnchorInclude()],
        styleOverrides: {
          borderRadius: '0.5rem',
        },
      },
      components: {
        Header: './src/components/Header.astro',
        Banner: './src/components/Banner.astro',
      },
      plugins: enableLinksValidator
        ? [
            starlightLinksValidator({
              errorOnRelativeLinks: false,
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
            { label: 'Doc Comment Style', slug: 'api/doc-style' },
          ],
        },
        {
          label: 'API',
          items: [
            { label: 'Rust Crates', slug: 'api' },
            { label: 'Rust API Map', slug: 'api/rust-map' },
            {
              label: 'Rustdoc Reference',
              link: `${base}api/rust/weaveffi/`,
              attrs: { target: '_blank', rel: 'noopener' },
            },
          ],
        },
      ],
    }),
  ],
});
