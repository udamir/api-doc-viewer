# Changelog

## 0.2.0 (2026-12-06)

### Highlights

- **Build your own layout.** The sidebar, the changes bar, an entry's lines and the examples are separate components that work together on one controller, so you can place each one wherever your page needs it.
- **Changes bar.** Above the open entry in a comparison: its status with the number of changes, a counter per change type that filters them, the side-by-side / inline switch, previous / next change and the change list.
- **Examples next to what they describe.** Beside or after each request and response, behind a Schema | Example tab, or in a sidebar, as JSON or YAML; in a comparison each example shows exactly which values changed.
- **A cleaner look.** No borders by default, and a preview scrollbar that draws the lines in greys, colours only the changes and can zoom.

### New

- `createController(session)` holds what the parts of a viewer share (open entry, mode, layout, change filters, theme, current change, response shown); `createSidebar`, `createChangesBar`, `createEntryView` and `createExamples` join it with `{ controller }`, and the viewer exposes its own as `viewer.controller`.
- `createEntryView` shows the open entry's lines (documentation, side by side or inline) anywhere on the page.
- `createChangesBar`, and the viewer's `changesBar` option (`setChangesBar()`, the `changes-bar` attribute): a click on a counter shows only that change type, Shift + click adds or removes one; the status badge (`CHANGED 4 ▸`) opens the change list, which you can resize.
- `examples: 'block' | 'tab' | 'sidebar'` places examples beside or after each section, behind a Schema | Example tab, or in a sidebar; the viewer uses the sidebar by default, the embed, a lines view and a stack use blocks.
- Example blocks and tab panels are part of the document: they show the whole example, scroll with the lines and appear in the preview scrollbar.
- In a comparison every example shows Before, After and a value diff, with changed words and moved array items marked; array items are matched even when their id changed, and `diffExampleValues` gives hosts the same diff.
- Examples made from the schema are shown in comparisons too, marked *generated*, and never count as a change.
- `exampleFormat: 'json' | 'yaml' | 'json-yaml' | 'yaml-json'` (also the `example-format` attribute and `writeStyle`): one JSON | YAML toggle on the Examples heading switches every example, Copy copies the format shown, and the reader's choice is remembered on the page.
- Several named examples of one request or response are offered in a dropdown.
- The examples column and the examples sidebar can be resized by dragging their edge or with the arrow keys; the sizes are remembered on the page.
- The preview scrollbar can zoom: by default it fills the bar for short entries and fits long ones whole; set `zoom` (`2` looks like the VS Code minimap, or `'fit'`) and `width`, or zoom with its buttons, Ctrl + wheel or `+` `−` `0` (`scroll-zoom`, `scroll-width`, `scroll-zoom-controls` attributes).
- Change-type filters also hide the filtered changes in the open entry and skip them in previous / next change.
- TypeScript types for the new options and components, among them `Controller`, `ChangesBar`, `EntryView`, `ExampleFormat`, `ExampleTab`, `ExampleKind`, `ScrollHeight`, `Zoom` and `ValueDiff`.

### Fixes

- In side-by-side changes, the tree connector of a field followed by siblings is drawn on both sides.
- A stacked view added to the page after it was created no longer draws one entry over the next.
- A body with several media types no longer gets a generated example next to the document's own example.
- Changing an example's summary or making a body required no longer shows the example as removed and added.
- The highlight of a line you jump to now also shows on changed lines.
- The "+N more" and dropdown lists of the lines' switches work with the keyboard.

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
