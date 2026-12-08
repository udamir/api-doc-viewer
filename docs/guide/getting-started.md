# Getting started

## Install

```bash
npm install api-doc-viewer
```

The package is an ES module with its stylesheet, a Web Worker and one chunk per format, loaded on demand.

`graphql` is an optional peer dependency (`^16.11.0 || ^17.0.0`). The Web Worker carries its own copy, so GraphQL documents need nothing more by default; with `worker: false` they are read on the page and need `graphql` installed (`npm install graphql`). npm and pnpm install it with the package unless peer installs are turned off; a bundler that cannot resolve it can leave it external (Vite: `build.rollupOptions.external: ['graphql']`), and a GraphQL document read on the page without it fails with a clear error.

## Show a document

```ts
import { createViewer } from 'api-doc-viewer'
import 'api-doc-viewer/style.css'

const viewer = createViewer(document.getElementById('viewer')!, {
  source: { url: '/specs/petstore.yaml' },
})
```

The element needs a height: the viewer fills it and scrolls inside, with its own scrolling (beside the lines, a preview of them is their scrollbar; `scroll: 'standard'` draws a thin bar instead; `writeStyle({ scroll })` sets it for every viewer on the page).

```css
#viewer { height: 100vh; }
```

## Compare two versions

```ts
createViewer(el, {
  compare: {
    before: { url: '/specs/petstore-1.4.yaml' },
    after: { url: '/specs/petstore-2.0.yaml' },
    labels: ['v1.4', 'v2.0'],
  },
})
```

The overview lists what was removed, added, renamed and changed, with totals per severity; every entry shows its changes on the words that changed.

<LiveViewer example="openapi" mode="changes" height="520px" />

## Bundlers

The package is ESM. The comparison worker ships as one file, `api-doc-viewer.worker.js`, loaded with
`new URL('./api-doc-viewer.worker.js', import.meta.url)`: Vite, webpack 5 and Rollup (with an `import.meta.url` asset
plugin) copy it as an asset with no configuration. It holds the engines (api-smart-diff, yaml, graphql, gqlapi,
protoapi) and loads only when a document is opened. With `worker: false` the same engines load on the page on demand
(graphql from the host's install, see [Install](#install)); each format's adapter is a chunk of its own.

### Sandboxed frames and other worker rules

Where the worker file cannot be loaded — a sandboxed frame (origin `null`) starts workers only from `blob:` URLs, a bundler that does not copy the asset — the worker can be made by the host:

```ts
// every session made without its own `worker` option: a Blob worker made of the inlined worker source
const { useInlineWorker } = await import('api-doc-viewer/worker-inline')
useInlineWorker()

// or per session or shell: a factory, or 'auto' (the worker, and the page when it cannot start)
createViewer(el, { source, worker: () => new Worker(myWorkerUrl) })
createViewer(el, { source, worker: 'auto' })
```

`api-doc-viewer/worker-inline` carries the worker's source text (`workerSource`, about 2.6 MB, 0.6 MB gzipped), so import it on demand. `inlineWorker()` makes one classic Blob worker of it, `useInlineWorker()` is `setWorkerFactory(inlineWorker)`. With `worker: 'auto'` a worker that cannot start (its constructor throws, or it fails before its first message) is dropped and the session runs on the page from then on; the session's `notice` event (`{ kind: 'worker-fallback', message }`) says so. The custom element takes `worker="auto"`, its factory comes from `setWorkerFactory`.

## Without a bundler: the custom element

```html
<link rel="stylesheet" href="https://unpkg.com/api-doc-viewer/dist/api-doc-viewer.css" />
<script type="module">
  import { defineApiViewer } from 'https://unpkg.com/api-doc-viewer/dist/api-doc-viewer.js'
  defineApiViewer()
</script>

<api-viewer src="/specs/petstore.yaml" style="height: 80vh"></api-viewer>
<api-viewer before="/specs/v1.yaml" after="/specs/v2.yaml" layout="inline"></api-viewer>
```

See [Custom element](/api/element) for every attribute.

## Next

- [Inputs and formats](/guide/formats): YAML, JSON, GraphQL SDL, `.proto` files, objects, URLs and referenced files.
- [Layouts and embedding](/guide/displays): the layout axes (sidebar, single or stacked, examples column) and the embed by JSON pointer.
- [Session and components](/api/session): one parse for several shells, the sidebar and the examples block on their own.
- [API reference](/api/): every option, method and event.
