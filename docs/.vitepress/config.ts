import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'

const root = fileURLToPath(new URL('../..', import.meta.url))

// GitHub Pages serves the portal at /api-doc-viewer/; Storybook is built into /storybook/ beside it (docs workflow)
export default defineConfig({
  title: 'api-doc-viewer',
  description: 'Documentation and changes of OpenAPI, AsyncAPI, GraphQL, Protobuf and JSON Schema in one light viewer',
  base: '/api-doc-viewer/',
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['coverage/**'],
  // the Storybook build is copied into the output by the docs workflow
  ignoreDeadLinks: [/^\/storybook\//],
  head: [['link', { rel: 'icon', href: '/api-doc-viewer/favicon.svg', type: 'image/svg+xml' }]],
  themeConfig: {
    logo: '/favicon.svg',
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'API', link: '/api/', activeMatch: '/api/' },
      { text: 'Examples', link: '/examples/', activeMatch: '/examples/' },
      { text: 'Demo', link: '/demo' },
      { text: 'Storybook', link: '/storybook/', target: '_blank', rel: 'noopener' },
      { text: 'Changelog', link: '/changelog' },
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Guide',
          items: [
            { text: 'Getting started', link: '/guide/getting-started' },
            { text: 'Inputs and formats', link: '/guide/formats' },
            { text: 'Documentation and changes', link: '/guide/changes' },
            { text: 'Several files', link: '/guide/files' },
            { text: 'Search', link: '/guide/search' },
            { text: 'Layouts and embedding', link: '/guide/displays' },
            { text: 'Custom shells', link: '/guide/custom-shell' },
            { text: 'Reading the lines', link: '/guide/lines' },
            { text: 'Examples', link: '/guide/examples' },
            { text: 'Themes and style', link: '/guide/styling' },
            { text: 'Performance', link: '/guide/performance' },
          ],
        },
      ],
      '/api/': [
        {
          text: 'API reference',
          items: [
            { text: 'createViewer', link: '/api/' },
            { text: 'createEmbed', link: '/api/embed' },
            { text: 'Session', link: '/api/session' },
            { text: 'Controller and entry view', link: '/api/controller' },
            { text: 'Sidebar, examples, changes bar', link: '/api/components' },
            { text: 'Custom element', link: '/api/element' },
            { text: 'Lines view', link: '/api/lines' },
            { text: 'Types', link: '/api/types' },
          ],
        },
      ],
      '/examples/': [
        {
          text: 'Examples',
          items: [
            { text: 'Overview', link: '/examples/' },
            { text: 'OpenAPI', link: '/examples/openapi' },
            { text: 'AsyncAPI', link: '/examples/asyncapi' },
            { text: 'GraphQL', link: '/examples/graphql' },
            { text: 'Protocol Buffers', link: '/examples/protobuf' },
            { text: 'JSON Schema', link: '/examples/json-schema' },
            { text: 'Embedding', link: '/examples/embedding' },
            { text: 'Large documents', link: '/examples/large' },
          ],
        },
      ],
    },
    socialLinks: [{ icon: 'github', link: 'https://github.com/udamir/api-doc-viewer' }],
    search: { provider: 'local' },
    editLink: { pattern: 'https://github.com/udamir/api-doc-viewer/edit/main/docs/:path', text: 'Edit this page' },
    footer: { message: 'Released under the MIT License.' },
  },
  vite: {
    // the viewer's sources and the demo examples live outside docs/
    server: { fs: { allow: [root] } },
    worker: { format: 'es' },
    build: { chunkSizeWarningLimit: 4000 },
  },
})
