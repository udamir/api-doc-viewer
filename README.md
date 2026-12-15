# api-doc-viewer

<img alt="npm" src="https://img.shields.io/npm/v/api-doc-viewer"> <img alt="npm" src="https://img.shields.io/npm/dm/api-doc-viewer?label=npm"> ![GitHub Workflow Status (with event)](https://img.shields.io/github/actions/workflow/status/udamir/api-doc-viewer/ci.yml) <img alt="npm type definitions" src="https://img.shields.io/npm/types/api-doc-viewer"> <img alt="GitHub" src="https://img.shields.io/github/license/udamir/api-doc-viewer"> [![docs](https://img.shields.io/badge/docs-portal-blue)](https://udamir.github.io/api-doc-viewer/)

A light, framework-free viewer for API documents and their changes: **OpenAPI 3.x, AsyncAPI 2.x–3.x, GraphQL, gRPC Protobuf and JSON Schema**, read in one vocabulary. 
It shows the documentation of one version, or the changes between two — side by side or inline, classified by [api-smart-diff](https://github.com/udamir/api-smart-diff) as breaking, risky, non-breaking, deprecated or annotation.

**[Documentation](https://udamir.github.io/api-doc-viewer/)** · **[Storybook](https://udamir.github.io/api-doc-viewer/storybook/)** · **[Demo](https://udamir.github.io/api-doc-viewer/demo)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/screenshots/changes-dark.webp">
  <img alt="The changes between two versions of the Pet store OpenAPI document, side by side: the sidebar with the changed endpoints and schemas, POST /pets open with its changes bar and its changed words marked, its examples in a column" src="docs/public/screenshots/changes-light.webp">
</picture>

## Features

- **Five formats** - OpenAPI, AsyncAPI, GraphQL, Protobuf and JSON Schema, shown the same way.
- **Changes** - every change classified, changed words marked, next / previous navigation.
- **Layouts** - side by side or inline, one entry or stacked, sidebar on or off.
- **Examples** - JSON or YAML, generated from the schema when missing, diffed in comparisons.
- **Links** - the schemas an entry uses and the operations and schemas a schema is used in, beside the examples, across files.
- **History** - the versions of an entry from the host, viewed or compared.
- **Search** - names, types, descriptions and examples, including fields reached through `$ref`.
- **Several files** - mixed formats, `$ref`s between files resolved, compared file by file.
- **Split specs** - a whole folder as a file set, unchanged files reused on reload.
- **Large documents** - Web Worker, lines drawn on demand, preview scrollbar.
- **Embedding** - full viewer, one operation or schema by JSON pointer, or `<api-viewer>`.
- **Host integration** - sandboxed frames, shadow roots, host routing, entry actions, ticket and schema links in descriptions.
- **Custom shells** - sidebar, changes bar, lines and examples as separate components.
- **No framework** - one scoped stylesheet, light and dark themes.

## Install

```bash
npm install api-doc-viewer
```

GraphQL documents read on the page (`worker: false`) need `graphql` installed too (an optional peer dependency).

## Quick start

```ts
import { createViewer } from 'api-doc-viewer'
import 'api-doc-viewer/style.css'

createViewer(document.querySelector('#viewer')!, {
  compare: { before: { url: '/specs/v1.yaml' }, after: { url: '/specs/v2.yaml' }, labels: ['v1', 'v2'] },
})
```

Or as a custom element, after `defineApiViewer()`:

```html
<api-viewer src="/specs/petstore.yaml" style="height: 80vh"></api-viewer>
```

Or your own shell, each part where your layout puts it, working together on one controller:

```ts
import { createChangesBar, createController, createEntryView, createExamples, createSession, createSidebar } from 'api-doc-viewer'

const controller = createController(createSession({ before: { url: '/v1.yaml' }, after: { url: '/v2.yaml' } }))
createSidebar(nav, { controller })
createChangesBar(bar, { controller })
createEntryView(main, { controller, examples: 'external' })
createExamples(aside, { controller })
```

More in the [guide](https://udamir.github.io/api-doc-viewer/guide/getting-started) and the [API reference](https://udamir.github.io/api-doc-viewer/api/).

## Development

```bash
pnpm install
pnpm dev          # the documentation portal with the demo
pnpm test         # unit and DOM tests
pnpm test:ui      # UI regression over the built Storybook
pnpm verify       # typechecks, regenerated fixtures and stories, headless checks
pnpm build:lib    # the package into dist/
```

Every script, the code map and the fixture workflow: [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
