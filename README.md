# api-doc-viewer

<img alt="npm" src="https://img.shields.io/npm/v/api-doc-viewer"> <img alt="npm" src="https://img.shields.io/npm/dm/api-doc-viewer?label=npm"> ![GitHub Workflow Status (with event)](https://img.shields.io/github/actions/workflow/status/udamir/api-doc-viewer/ci.yml) <img alt="npm type definitions" src="https://img.shields.io/npm/types/api-doc-viewer"> <img alt="GitHub" src="https://img.shields.io/github/license/udamir/api-doc-viewer"> [![docs](https://img.shields.io/badge/docs-portal-blue)](https://udamir.github.io/api-doc-viewer/)

A light, framework-free viewer for API documents and their changes: **OpenAPI 3.x, AsyncAPI 2.x–3.x, GraphQL, gRPC Protobuf and JSON Schema**, read in one vocabulary. 
It shows the documentation of one version, or the changes between two — side by side or inline, classified by [api-smart-diff](https://github.com/udamir/api-smart-diff) as breaking, risky, non-breaking, deprecated or annotation.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/public/screenshots/changes-dark.webp">
  <img alt="The changes between two versions of the Pet store OpenAPI document, side by side: the sidebar with the changed endpoints and schemas, POST /pets open with its changes bar and its changed words marked, its examples in a column" src="docs/public/screenshots/changes-light.webp">
</picture>

**[Documentation](https://udamir.github.io/api-doc-viewer/)** · **[Storybook](https://udamir.github.io/api-doc-viewer/storybook/)** · **[Demo](https://udamir.github.io/api-doc-viewer/demo)**

## Features

- Five formats, one reading vocabulary: fields with their types, rules and examples, requests and responses, choices, problems in the document.
- Documentation and changes: every change classified and marked on the words that changed, with next / previous change navigation.
- Combinable layouts: side by side or inline changes, one entry or every entry stacked, sidebar on or off, examples with each section, behind a tab or in a column.
- Examples in JSON or YAML, generated from the schema where the document has none; in a comparison, what changed inside each example.
- An overview of every document and a navigation sidebar with change filters and a search through every entry's names, types, descriptions, values and examples.
- Several documents in one viewer, formats mixed, `$ref`s between them resolved; two sets of files compared file by file.
- Split specifications: every file of a folder passed as a file set, `$ref`s resolved by exact path, unchanged files reused on the next load.
- Large documents: a Web Worker, lines drawn on demand, the viewer's own scrolling with a preview scrollbar.
- Embeddable: the full viewer, an embed of one operation, schema or field by JSON pointer, or the `<api-viewer>` custom element.
- Fits the host: sandboxed frames (an inline worker), shadow roots (an adoptable stylesheet), the host's router, its own actions on each entry and its handling of description links.
- Your own shell: the sidebar, the changes bar, an entry's lines and the examples as components on one controller, placed where your layout wants them.
- No framework, one stylesheet that never reaches the host page, light and dark themes.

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
