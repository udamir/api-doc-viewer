# Changelog

## 0.2.0 (2026-12-06)

### Highlights

- **Build your own layout.** The sidebar, the changes bar, an entry's lines and the examples are separate components that work together on one controller, so you can place each one wherever your page needs it.
- **A changes bar.** In a comparison, a bar above the open entry counts its changes by type, filters them with a click and steps through them.
- **Examples next to what they describe.** Examples can sit beside each request or response, behind a Schema | Example tab, or in a sidebar, and in a comparison they show exactly which values changed.
- **JSON or YAML examples**, a dropdown for named examples, and resizable example columns and sidebars.
- **A cleaner, borderless look** and a **zoomable preview scrollbar**.

### Breaking changes

- **`'panel'` is now `'sidebar'`.** Replace `examples: 'panel'` with `examples: 'sidebar'` in options, in the `<api-viewer examples="…">` attribute and in `writeStyle`. The old value still works at runtime but is deprecated, and TypeScript no longer accepts it in `writeStyle`.
- **Examples are no longer shown in the lines.** The examples of bodies, responses and messages now always have a place of their own: the viewer shows them in a sidebar by default, in documentation and in comparisons; the embed, a lines view and a stack show them beside or after each section. In 0.1.0 they were in the lines by default. Choose the place with `examples`: `'block'`, `'tab'` or `'sidebar'`. TypeScript no longer accepts `'inline'`; at runtime `'inline'` (an option, `examples="inline"` on the element, a stored style) is read as `'block'`. `DEFAULT_STYLE` no longer sets `examples`. The CSS custom properties `--ex-bg`, `--ex-edge` and `--ex-border`, which styled examples in the lines, are gone.
- **Change-type filters now filter the lines too.** `filters`, `setFilters` and the sidebar's change filter also hide the filtered changes in the open entry and skip them in previous / next change. Clear the filters to see every change.
- **The changes bar replaces the change counts in the entry header.** The counts and the "N changes in this entry" list under an entry's title are gone. Pass `changesBar: false` (or `changes-bar="false"`) if you do not want the bar.
- **The sidebar no longer shows the document's version.**
- **`createExamples` looks and behaves differently.** It has one Examples heading and one item per example, titled by section (`Request`, `200 OK`), without "required" or the media type unless a body has several. It has no response selector: on its own it shows every response's examples, each titled by its response; with `picker: false`, or when it follows a controller's lines, it shows one response's (the one `setResponse` names, the lines' chosen one, else the first). The `pick` event is gone, and the `copy` event carries `side` and copies the whole pretty-printed example. If you styled its inner elements with your own CSS, check that CSS against the new markup.
- **No borders by default.** Frames around the lines and the examples, rules under the bars, the preview scrollbar's edge and the outlines of buttons and badges are gone; sidebars sit on a light tint, and in the dark theme the space around the lines has the lines' background. To bring edges back, set these CSS custom properties: `--av-divider` (between regions), `--lb-pane-border` and `--lb-pane-radius` (around the lines), `--lb-rule` (section bands), `--lb-ex-border` (around examples) and `--lb-mm-edge` (the preview's edge). The Themes and style guide has a recipe for the 0.1.0 look.

### New

Custom layouts

- `createController(session)` holds what the parts of a viewer share: the open entry, the mode, the layout, the change filters, the theme, the current change and the response shown. `createSidebar`, `createExamples`, `createChangesBar` and `createEntryView` join it with `{ controller }`. The built-in viewer exposes its own as `viewer.controller`. See the Custom shells guide.
- `createEntryView` shows the open entry's lines (documentation, side by side or inline) anywhere on the page.

Changes bar

- `createChangesBar` adds the bar on its own; the viewer shows it by default (`changesBar`, `setChangesBar()`, the element's `changes-bar` attribute).
- Click a counter to show only that change type, click again to show all, Shift + click to add or remove a type.
- It also has the side-by-side / inline switch, previous / next change with the position (`3 / 13`), and the entry's change list, which you can resize.
- The change list starts closed: click the status badge (`CHANGED 4 ▸`) to open it. Pass `expanded: true` to `createChangesBar` to start it open.

Examples

- New places for examples with the `examples` option: `'block'` puts each example in a column beside its request or response (or after it on narrow screens), `'tab'` adds a Schema | Example tab, and `'sidebar'` now works in comparisons too.
- In a comparison, each example shows what changed in its value: old and new values on one row inline, or before | after side by side, with moved array items and changed words marked. Array items are matched by their `id` (or `key`, `name`, `code`, `uuid`); an item whose id changed shows as one changed item, not as removed and added. XML, YAML and text examples are compared line by line. Examples are matched across versions even when renamed. This does not change any counts or filters. Hosts can compute the same diff with `diffExampleValues`.
- `exampleFormat` shows JSON examples as JSON, as YAML, or with a JSON | YAML toggle that starts on either (`'json'`, `'yaml'`, `'json-yaml'`, `'yaml-json'`). Available on every component, as the `example-format` attribute and in `writeStyle`. Copy copies the format shown, and the reader's choice is remembered on the page.
- The examples sidebar, the example block and column, and `createExamples` have one JSON | YAML toggle for all their examples, on the Examples heading.
- In a comparison, a block, a tab or a column also shows the examples made from the schema when a request or response has no example of its own, as documentation does. They are marked *generated* and never count as a change: no change marker, no stop for previous / next change; their value diff still shows what differs.
- Each example in the sidebar, a block or a tab shows its section's title (with the *generated* badge), then a row with a dropdown of its named examples and, in a comparison, Before | After | Diff, then its code.
- A block after a section and the Example tab's panel are part of the document: they show their whole example, scroll with the lines and appear in the preview scrollbar.
- The column beside a section and the examples sidebar can be resized by dragging their edge or with the arrow keys, and the sizes are remembered on the page.
- The examples sidebar and `createExamples` follow the response shown in the lines; when the lines list every response, they show the one last chosen. New methods for hosts: `ExamplesBlock.setResponse()`, `setPicker()` and `response`, and `LinesView.responses()`, `pickResponse()` and `onResponses()`.

Preview scrollbar

- The preview draws the lines in greys and only the changes in colour, so changes stand out.
- The preview can zoom: by default it fills the bar for short entries and fits long ones whole, still marking every change. Choose a fixed scale with `zoom` (`2` looks like the VS Code minimap) or `'fit'`, set `width`, or zoom on the bar with its buttons, Ctrl + wheel or the `+` `−` `0` keys (`zoomControls: false` hides them). Also available as the `scroll-zoom`, `scroll-width` and `scroll-zoom-controls` attributes.

Look

- Sidebar scrollbars appear only while the pointer is over them, without a track. Example code never has a scrollbar of its own; the examples sidebar scrolls as a whole and fills its height.
- New theme tokens for the new surfaces, among them `--ex-block-bg`, `--ex-block-head`, `--av-chrome-bg`, `--lb-band-bg` and `--lb-code-bg`.

Types

- TypeScript types for the new options and components are exported, among them `Controller`, `ChangesBar`, `EntryView`, `ExampleFormat`, `ExampleTab`, `ExampleKind`, `ScrollHeight`, `Zoom` and `ValueDiff`.

### Fixes

- In side-by-side changes, the tree connector of a field followed by siblings is drawn on both sides.
- A stacked view added to the page after it was created no longer draws one entry over the next.
- A body with several media types no longer gets a generated example next to the document's own example.
- Changing an example's summary or making a body required no longer shows the example as removed and added.
- The highlight of a line you jump to now also shows on changed lines.
- The "+N more" and dropdown lists of the lines' switches work with the keyboard.
- A field line scrolled into view no longer keeps a height a few pixels off: positions below it (and a stacked entry's examples column) no longer drift.

### Performance

- Example diffs run in the background worker and stay fast on large values: about 9 ms for a 165 KB JSON value with one edit in ten objects, about 13 ms for a reordered 250 KB array, and a batch of 20 examples of about 100 KB never blocks the worker for more than 50 ms at a time. Values over 256 KB are shown whole and marked "not compared: too large".
- Resizing an example column or the examples sidebar redraws the lines within the same frame as the drag: across 1,029 frames measured in 7 resize scenarios, no frame was blank or half-drawn and the line at the top of the view never moved.

### Requirements

Unchanged: Node.js 18 or newer; the package is ESM and runs in current browsers. `graphql` (`^16.11.0 || ^17.0.0`) is an optional peer dependency, needed only to read GraphQL documents without the worker (`worker: false`).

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
