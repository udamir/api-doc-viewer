# Changelog

## 0.2.0 (2026-12-06)

### Highlights

- **Custom shells.** Place the sidebar, the changes bar, an entry's lines and the examples wherever your layout wants them and have them work together on one document or comparison through a public controller.
- **Changes bar.** Above an open entry in a comparison: the entry's status, a counter per change type that is also a filter, the side-by-side / inline switch, previous / next change with its position, and the entry's change list.
- **Examples with their sections, and what changed inside them.** Examples can sit beside or after each section, behind a Schema | Example tab, or in a sidebar; in a comparison each example shows a value diff of its own.
- **JSON or YAML examples, named examples, resizable example areas.**
- **Borderless look** and a **zoomable preview scrollbar**.

### Breaking changes

- `examples: 'panel'` → `examples: 'sidebar'` (viewer and lines options, the element's `examples` attribute, the page-wide style). `'panel'` is still read as `'sidebar'` and is deprecated; in TypeScript, `writeStyle({ examples: 'panel' })` no longer compiles. Use `'sidebar'`.
- The viewer shows examples in a sidebar beside the lines by default, in documentation and in comparisons (previously in the lines); the embed shows each section's example beside or after it (`'block'`). `DEFAULT_STYLE.examples` and `readStyle().examples` are unset unless a reader or host set them. To keep the 0.1.0 behaviour, pass `examples: 'inline'` (or `examples="inline"` on the element), or `writeStyle({ examples: 'inline' })`.
- A comparison now moves its examples out of the lines with every `examples` value except `'inline'` (`'external'` included); in 0.1.0 a comparison always kept them in the lines.
- Examples drawn in the lines start on one line, cut with an ellipsis, with a Show pretty action (previously pretty-printed). Set the style's `examplesExpanded: true` to start them pretty-printed.
- The change-type filters (the viewer's `filters`, `setFilters`, the sidebar's severity filter) now also filter the open entry's lines and previous / next change, not only the change list and the scrollbar's marks. Clear the filters to see every change.
- `createExamples` renders new markup: one *Examples* heading and one item per example (`.lb-xs-i`, its header `.lb-xs-h` and title `.lb-xs-t`, the code in `.lb-xcode` / `.lb-xbody`), titled by section (`Request`, `200 OK`, plus the media type only when a body has several), with no "required" and no media type in the title, and no Request / Responses headings. Host CSS written against the 0.1.0 inner classes needs updating.
- `createExamples`: the `picker` option is now the selector of responses (the block shows the request's examples and those of one response); the `pick` event carries `{ where, status }` and the `copy` event carries `side` (`'before'` or `'after'`) and copies the whole example pretty-printed.
- The viewer's entry head no longer shows the change counts and the "N changes in this entry" list: the changes bar replaces them. Pass `changesBar: false` (or `changes-bar="false"`) to leave the bar out.
- The navigation sidebar no longer shows the document's version on the overview row.
- Borderless look by default: no frames around an entry's lines or the examples, no rules under the bars, no edge on the preview scrollbar, no outlines on chips, switches, badges and buttons; the sidebars sit on a tint of their own, and in the dark theme the space around the lines has the lines' background. To bring edges back, set the new tokens `--av-divider` (between regions), `--lb-pane-border` and `--lb-pane-radius` (around the lines), `--lb-rule` (section bands), `--lb-ex-border` (around examples), `--lb-mm-edge` (the preview's edge), or change surfaces with `--av-chrome-bg`, `--lb-band-bg`, `--lb-col-divider`. See Themes and style.

### New

- `createController(session, options?)`: the shared state of a shell (open entry, mode, layout, change-type filters, hide unchanged, theme, previous / next change, the response shown) with events. `createSidebar`, `createExamples`, `createChangesBar` and `createEntryView` join it with `{ controller }`; the viewer exposes its own as `viewer.controller`. See the Custom shells guide.
- `createEntryView(host, { controller })`: the open entry's lines (documentation, side by side or inline) for a custom shell.
- `createChangesBar(host, options?)`: the changes bar as a component (counters as filters: a click keeps that type, Shift + click adds or removes one; layout switch; previous / next with `3 / 13`; the change list, expandable and resizable, its height kept page-wide). In the viewer: `changesBar` option, `setChangesBar()`, the element's `changes-bar` attribute.
- `examples: 'block'`: each section's example (request body, the response shown, an AsyncAPI message's payload) in a sticky column beside the section, as wide as you drag it; under 900 px and beside side-by-side changes, a block after the section.
- `examples: 'tab'`: a Schema | Example tab on each Body / Payload line that shows the example in place of the fields; `examplesTab` sets the tab a section opens on.
- `examples: 'sidebar'` works in comparisons too, with Before | After | Diff per changed example.
- Example value diff in comparisons: changed values drawn as `old → new` with − / + rows inline, or before | after row by row side by side; arrays matched by `id`, `key`, `name`, `code` or `uuid`, else by their longest equal run (moved items say so); word marks on long strings; XML, YAML and text examples and media type changes compared line by line; unchanged runs folded to three rows of context. Examples are paired across versions by section, media type and name, renamed and generated ↔ written ones included. It is display only (no count, badge, filter or navigation stop changes), runs in the session's worker (`session.valueDiffs(pairs)`), and `diffExampleValues(pair)` gives it to a host; `valueDiff: false` turns it off on a lines view.
- `exampleFormat: 'json' | 'yaml' | 'json-yaml' | 'yaml-json'` (viewer, embed, `LinesView`, `createExamples`, `createEntryView`, the element's `example-format` attribute and the page-wide style): every example with a JSON value can show as JSON or YAML (including its value diff, with the same marks), always one of them or with a JSON | YAML toggle that starts on either. The reader's pick on a toggle is kept page-wide; Copy copies the format shown.
- Named examples: several named examples of one section show as a segmented picker in the example's title line (overflow behind **+N more**, change dots, renames as `old → new`, keyboard support).
- Resize handles: the column beside a section (width, the style's `examplesColumn`), a block after a section and an Example tab's panel (height, `examplesHeight`; by default as tall as the code up to 480 px), and the examples sidebar (width, `examplesSidebar`, 380 px by default, 260–720). Drag or use the arrow keys; sizes are kept page-wide.
- Examples follow the response the lines show: the examples sidebar, the embed's panel and `createExamples` show the request's examples and those of one response. `ExamplesBlock.setResponse()`, `response` and `setPicker()`; `LinesView.responses()`, `pickResponse()` and `onResponses()`.
- Zoomable preview scrollbar: `zoom: 'auto'` (default) fills the bar for short entries and fits long ones, aggregating lines by the most severe change; `zoom: 'fit'` or a fixed scale (`2` for a VS Code-like minimap, up to 6); `width`; hover buttons, Ctrl / Alt / ⌘ + wheel and `+` `−` `0` (`zoomControls: false` turns them off). Also the element's `scroll-zoom`, `scroll-width` and `scroll-zoom-controls` attributes and the style's `scrollZoom` and `scrollWidth`.
- `LinesView` options `changeTypes` (the change types whose lines are shown) and `examplesColumn`.
- `ExamplePair` tells `renamedFrom`, `documented` (`'added'` / `'removed'`: one side was generated from the schema) and `generated`; `ExampleItem` carries `kind`, `label`, `status`, `media`, `side`, `pair` and `severity`.
- New theme tokens: `--ex-block-bg`, `--ex-block-head`, `--lb-code-bg`, `--lb-btn-bg`, `--lb-btn-hover-bg`, `--av-nav-selected`, `--av-seg-on`, `--av-seg-on-shadow`, plus the edge tokens listed above.
- The scrollbars of the navigation sidebar and the examples column show only while the pointer is over them (or while dragged or focused).

### Fixes

- In side-by-side changes, a field followed by siblings keeps its tree connector on both sides.
- A stacked view created before it was in the page no longer draws a bar over the next one.
- A request body or response with several media types no longer gets a generated example beside the document's own example of another media type.
- A changed summary or "required" no longer splits an example into a removed and an added one.
- The flash of a line revealed from the change list or previous / next now shows on changed lines too.
- The lists of the lines' switches ("+N more", dropdowns) work from the keyboard: ↑ / ↓ / Home / End, Enter or Space, Escape or Tab.

### Performance

- The example value diff runs within budgets in the worker: on a 165 KB JSON value (1,000 objects, one edit in ten) a comparison takes about 9 ms, on a 250 KB reordered array about 13 ms; a batch of 20 pairs of about 100 KB keeps every task between two yields under 50 ms. Values over 256 KB are shown whole, marked "not compared: too large", and a diff stops at 30,000 rows.

### Requirements

Unchanged: Node.js 18 or newer (`engines`); the package is ESM and runs in current browsers. `graphql` (`^16.11.0 || ^17.0.0`) remains an optional peer dependency, needed only for GraphQL documents read on the page (`worker: false`).

## 0.1.0 (2026-12-03)

First release: a light, framework-free viewer for API documents and the changes between two versions of one.

### Features

- **Formats.** OpenAPI 3.0–3.2, AsyncAPI 2.x–3.0, GraphQL (SDL), Protocol Buffers (proto2, proto3, editions) and JSON Schema (draft-04 to 2020-12), read from a URL, text or an object, all drawn in one reading vocabulary: fields with their types, rules and examples, requests and responses, choices, problems found in the document.
- **Documentation and changes.** The documentation of one version, or the changes between two, classified by api-smart-diff as breaking, risky, non-breaking, deprecated, annotation or unclassified, marked word by word, with next / previous change navigation and a click from any change to its line.
- **Layouts.** Changes side by side or as inline changes; one entry at a time or every entry stacked; the sidebar on or off; examples in the lines or in a column beside them.
- **Navigation sidebar.** A folder tree grouped by tags, paths or flat (AsyncAPI by kinds or channels, each format its own way), with search and keyboard navigation and, in a comparison, filters by change type and status; resizable in the viewer.
- **Overview.** The document's head and a table of every endpoint (name, method, path, query parameters, description and, in a comparison, its changes), sortable by column, grouped as the sidebar groups.
- **Examples.** Request, response and message examples, generated from the schema where the document has none, in the lines or in a column; in a comparison both sides paired.
- **Large documents.** Only the lines in view are in the page and the viewer scrolls them itself, with a minimap-style preview or a thin scrollbar with change ticks: an entry of 178,000 lines shows its first lines in under a second and scrolls every frame on time, and a stack of 6,000 operations jumps in one frame.
- **Embedding.** `createViewer` for the full viewer, `createEmbed` for the lines of one operation, schema or field by JSON pointer, and the `<api-viewer>` custom element for both without a bundler.
- **Session API.** `createSession` parses, compares and holds a document in a Web Worker, so several viewers on a page share one parse; the sidebar (`createSidebar`), the examples block (`createExamples`) and the line renderer (`LinesView`) can be used on their own.
- **Theming.** Light and dark themes, CSS custom properties, a page-wide viewer style, and one stylesheet whose rules never reach the host page.

### Requirements

Node.js 18 or newer (`engines`); the package is ESM and runs in current browsers. `graphql` (`^16.11.0 || ^17.0.0`) is an optional peer dependency: GraphQL documents read on the page (`worker: false`) need it installed; the worker carries its own copy.
