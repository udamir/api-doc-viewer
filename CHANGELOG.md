# Changelog

## Unreleased

### Features

- **Zoomable preview scrollbar.** The preview now zooms: by default (`zoom: 'auto'`) a short entry is drawn at up to 6 px per line to fill the bar and a long one is fitted whole, its lines aggregated so each pixel row shows the most severe change under it, and a severity gutter marks every change at any scale. Choose a fixed scale (`zoom: 2` for VS Code's minimap, up to 6) or `'fit'`, set the width (`width`), and zoom on the bar with its hover buttons (Auto, Fit, 2px, −, +), Ctrl / Alt / ⌘ + wheel or `+` `−` `0` (`zoomControls: false` turns them off). Also as the element's `scroll-zoom`, `scroll-width` and `scroll-zoom-controls` attributes and the page-wide style's `scrollZoom` and `scrollWidth`.

## 0.1.0

First release: a light, framework-free viewer for API documents and the changes between two versions of one.

### Features

- **Formats.** OpenAPI 3.0–3.2, AsyncAPI 2.x–3.0, GraphQL (SDL), Protocol Buffers (proto2, proto3, editions) and JSON Schema (draft-04 to 2020-12), read from a URL, text or an object, all drawn in one reading vocabulary: fields with their types, rules and examples, requests and responses, choices, problems found in the document.
- **Documentation and changes.** The documentation of one version, or the changes between two, classified by api-smart-diff as breaking, risky, non-breaking, deprecated, annotation or unclassified, marked word by word, with next / previous change navigation and a click from any change to its line.
- **Layouts.** Changes side by side or as inline changes; one entry at a time or every entry stacked; the sidebar on or off; examples in the lines or in a column beside them.
- **Navigation sidebar.** A folder tree grouped by tags, paths or flat (AsyncAPI by kinds or channels, each format its own way), with search and keyboard navigation and, in a comparison, filters by change type and status; resizable in the viewer.
- **Overview.** The document's head and a table of every endpoint (name, method, path, query parameters, description and, in a comparison, its changes), sortable by column, grouped as the sidebar groups.
- **Examples.** Request, response and message examples, generated from the schema where the document has none, in the lines or in a column; in a comparison both sides paired. Each example starts on one line with a Show pretty action that draws it indented and coloured (the style's `examplesExpanded` starts them pretty).
- **Large documents.** Only the lines in view are in the page and the viewer scrolls them itself, with a minimap-style preview or a thin scrollbar with change ticks: an entry of 178,000 lines shows its first lines in under a second and scrolls every frame on time, and a stack of 6,000 operations jumps in one frame.
- **Embedding.** `createViewer` for the full viewer, `createEmbed` for the lines of one operation, schema or field by JSON pointer, and the `<api-viewer>` custom element for both without a bundler.
- **Session API.** `createSession` parses, compares and holds a document in a Web Worker, so several viewers on a page share one parse; the sidebar (`createSidebar`), the examples block (`createExamples`) and the line renderer (`LinesView`) can be used on their own.
- **Theming.** Light and dark themes, CSS custom properties, a page-wide viewer style, and one stylesheet whose rules never reach the host page.

### Requirements

Node.js 18 or newer (`engines`); the package is ESM and runs in current browsers. `graphql` (`^16.11.0 || ^17.0.0`) is an optional peer dependency: GraphQL documents read on the page (`worker: false`) need it installed; the worker carries its own copy.
