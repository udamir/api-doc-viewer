# Changelog

## Unreleased

### Highlights

- **Search finds fields through `$ref`.** An operation now lists the matches in the schemas it uses, in its request body, parameters and responses, through nested references and across files: `id` lists `GET /pets` with `Pet › id`.
- **Simpler search results.** A flat list of operations and schemas (no tag folders or file groups; the file's name beside an entry when results span several files), no summary line, and tabs without matches hidden.

### New

- A clear button in the sidebar's search field (also Escape); it shows while there is text.
- `DocHit.via`: the name of the definition a hit was found in when the entry uses it through a `$ref`; `path` then starts with it (`Pet › id`).

### Changes

- The preview scrollbar's zoom controls (Auto, Fit, 2px, − +, Ctrl / Alt / ⌘ + wheel, `+ − 0`) are now off by default; turn them on with `scroll: { mode: 'preview', zoomControls: true }` or the element's `scroll-zoom-controls` attribute. The preview still zooms by itself (`zoom: 'auto'`).
- The stacked pane starts with the document's sections (Info open) instead of an "Overview" heading and a document bar; the file band, the change summary and the version labels are on Info.
- Example code sits on the page's own background, inset in its card, in every placement (sidebar, stacked column, block, tab), light and dark.
- `session.search()`: `total` and `entries` also count the matches an entry has through its `$ref`s.

### Fixes

- A search match is no longer highlighted as a second selection: only its operation or schema shows as selected, with a focus ring on the row the keyboard is on while the list has focus.
- The stacked examples column marks the examples of the section being read by their title colour instead of a blue left-edge bar.
- An entry's lines without an examples column in view no longer expose an empty tree item to screen readers.

## 0.3.0 (2026-12-09)

### Highlights

- **Several files in one viewer.** Load a list of documents, formats mixed, or two lists to compare file by file: the sidebar has a row per file, the stack a band per file, the overview a files table, and `$ref`s between files are resolved.
- **Split specifications.** Pass every file of a folder as a file set (path, text, content id): the viewer shows the spec files, draws the files they reference inline, and resolves `$ref`s by exact path. A second load or a comparison reuses unchanged files, so a 200-file set with 20 changed files loads again in about 120 ms.
- **Search through every document.** The sidebar's search also looks in names, types, descriptions, values and examples, lists the matches in tabs (All, Title, Schema, Annotation) and opens an entry at the matching line; `session.search()` gives the same matches to your code.
- **Runs in sandboxed frames and shadow roots.** A Blob worker from `api-doc-viewer/worker-inline`, `worker: 'auto'` falling back to the page, an adoptable stylesheet from `api-doc-viewer/styles`, and popups, focus and keys that work inside a shadow root.
- **Host routing.** A route adapter gives the start route and gets every move, marked push or replace.

### New

- Several files: `files` for one version, `before` / `after` lists with `pairs` for a comparison, in the viewer, embed, element (whitespace-separated URLs) and session; `navigate({ file })` and `state().file`; entry keys (`entryKey`, `parseEntryKey`) and `parseAddress`.
- File sets: `set` input for viewer, embed, element and session, `roots`, `limits` (`DEFAULT_LIMITS`: 200 files, 10,000,000 characters, 32 levels; a larger set fails with `too-large`), `pairs: 'path'` for comparisons, and a `read(path)` reader for references outside the set and for an embed that opens one operation of a split spec.
- Repository paths as file ids (`specs/orders.yaml`); addresses such as `specs/orders.yaml#/paths/~1orders/post`.
- A reference that cannot be followed is an error on its line with the reference as written, the path it resolves to, the file that holds it and why (missing, outside the root, remote, unreadable, over a limit); a reader reports its own failures with `FileReadError`, and is never asked for a path with `?`, `#`, `:` or `\`. Paths are read with their `%` escapes decoded (`a%20b.yaml` is `a b.yaml`); a reference with a malformed escape is its file's error.
- `session.search(query, { mode, limit, perEntry })` and `tabOfField`; Enter and Shift + Enter step through the matches in the sidebar.
- `worker` takes a factory or `'auto'`; `setWorkerFactory`, `inlineWorker`, `useInlineWorker`; a `notice` event when the page takes over.
- `routing` takes a `RouteAdapter`; `initial` opens the first entry without drawing the overview first; the `navigate` event gains `cause` and `how`.
- `portal` option for popup lists; `styleText`, `styleSheet()`, `adoptStyles(root)`.
- Entry actions: `actions` adds icon buttons to an entry's title line and stack bar (for example Copy link); the `action` event (`av-action` on the element) gives the entry, its file, pointer and address.
- Change paths: each change carries its JSON path (and in a set, its address); `changePath: 'tooltip' | 'inline' | 'none'` shows it, `c` copies it and fires the viewer's `copyPath` event (`av-copy-path` on the element), so a frame without clipboard access can copy it itself.
- Description links: a `link` event and a `links` option (`target`, `onClick`) to route relative links through the host; the element fires a cancelable `av-link`. `target` applies to external links; relative and `#` links open in the page that shows the viewer.
- The element's events are typed (`ApiViewerElementEventMap`): `addEventListener('av-navigate', …)` gets its `detail`.
- `embed.setSize()` changes height and maximum height without reloading; the element's `height` and `max-height` no longer recreate it.
- Control tokens: `--av-ctl-h`, `--av-ctl-radius`, `--av-ctl-border`, `--av-focus-ring`.

### Fixes

- An example taller than the view, in a column beside its section, scrolls with the lines until its end is in view, so all of it can be read; columns fold into blocks after their sections (and back) as soon as the lines cross 900 px.
- The standard scrollbar hides while the content fits, and gives its width back to the content.
- The overview no longer opens an empty examples sidebar.
- Search matches are shaded in browsers without the CSS Custom Highlight API.
- Accessibility: text colours meet WCAG AA contrast in light and dark, the line tree and example blocks use valid roles, landmarks have distinct names, the files table scrolls by keyboard and opens a file with Enter, and control names match their visible text.
- `revealChange()` and `reveal()` resolve `false` instead of rejecting when a reload or `destroy()` happens while they run.

## 0.2.0 (2026-12-06)

- **Custom layouts:** place the sidebar, changes bar, lines and examples anywhere with `createController`.
- **Changes bar:** change counts, filters by type, side by side / inline, previous / next change.
- **Examples:** beside each section, in a tab or in a sidebar; JSON or YAML; value diffs in comparisons.
- **Preview scrollbar:** colours only the changes and can zoom.
- **Borderless look.**

## 0.1.0 (2026-12-03)

First release: a light, framework-free viewer for API documents and for the changes between two versions of one.

### Features

- **Five formats.** OpenAPI 3.0–3.2, AsyncAPI 2.x–3.0, GraphQL (SDL), Protocol Buffers (proto2, proto3, editions) and JSON Schema (draft-04 to 2020-12), loaded from a URL, text or an object, all shown the same way: fields with their types, rules and examples, requests and responses, choices, and problems found in the document.
- **Documentation and changes.** Show one version, or the changes between two. Each change is classified by api-smart-diff as breaking, risky, non-breaking, deprecated, annotation or unclassified, the changed words are marked, and you can step through changes or click one to jump to its line.
- **Layouts.** Changes side by side or inline, one entry at a time or all stacked, with or without the sidebar, examples in the lines or in a column.
- **Navigation sidebar.** A tree grouped by tags, paths or flat (AsyncAPI by kinds or channels), with search, keyboard navigation and, in a comparison, filters by change type and status. Resizable in the viewer.
- **Overview.** The document's header and a sortable table of every endpoint, with its changes in a comparison.
- **Examples.** Request, response and message examples, generated from the schema when the document has none; in a comparison, both versions side by side.
- **Large documents.** Only the visible lines are in the page: an entry of 178,000 lines shows its first lines in under a second and scrolls smoothly, and a stack of 6,000 operations jumps in one frame. A minimap-style preview or a thin scrollbar marks the changes.
- **Embedding.** `createViewer` for the full viewer, `createEmbed` for one operation, schema or field by JSON pointer, and the `<api-viewer>` custom element for both without a bundler.
- **Session API.** `createSession` parses and compares documents in a Web Worker, so several viewers on a page share the work. The sidebar (`createSidebar`), the examples block (`createExamples`) and the line renderer (`LinesView`) can be used on their own.
- **Theming.** Light and dark themes, CSS custom properties, a page-wide style, and one stylesheet that does not affect the rest of the page.

### Requirements

Node.js 18 or newer; the package is ESM and runs in current browsers. `graphql` (`^16.11.0 || ^17.0.0`) is an optional peer dependency, needed only to read GraphQL documents without the worker (`worker: false`); the worker includes its own copy.
