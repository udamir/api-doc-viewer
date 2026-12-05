# Changelog

## Unreleased

### Features

- **Custom shells.** Build your own layout around the viewer's parts and have them work together on one document or comparison: `createController(session)` holds the open entry, the mode, the layout, the change-type filters, previous / next change and the response shown, and `createSidebar`, `createChangesBar`, `createExamples` and the new `createEntryView` (the open entry's lines, in documentation, side by side or inline) connect to it with `{ controller }`. A pick in the sidebar opens the entry's lines, the bar's counters filter the lines and the sidebar's marks, previous / next is one position for every part, and the examples follow the response the lines show. The built-in viewer runs on a controller too and exposes it as `viewer.controller`, so more components can join it. See the Custom shells guide.
- **Changes bar.** Above an open entry's lines in a comparison, the entry's status and a counter per change type that is also a quick filter (a click keeps that type only, again shows every type; Shift + click adds or removes one), the side-by-side / inline switch, previous / next change with the position (`3 / 13`), and the entry's change list behind an expand / collapse action, resizable with a handle (drag or arrow keys; the height is kept page-wide). It replaces the entry head's counts and "N changes in this entry" list. A component of its own, `createChangesBar`; the viewer's `changesBar: false` (`setChangesBar`, the element's `changes-bar="false"`) leaves it out, and the lines start right under the entry's title.
- **Examples by Request and Responses.** The examples panel, the stacked entries' columns and the embed's panel show the examples in sections, Request and Responses. The Responses section shows one response: the one the lines show when they show one at a time (a status picked in the panel is picked in the lines too), or with the options list one picked in the panel's own selector. `ExamplesBlock.setResponse` and `response`, `LinesView.responses()`, `pickResponse` and `onResponses` for hosts.
- **Zoomable preview scrollbar.** The preview now zooms: by default (`zoom: 'auto'`) a short entry is drawn at up to 6 px per line to fill the bar and a long one is fitted whole, its lines aggregated so each pixel row shows the most severe change under it, and a severity gutter marks every change at any scale. Choose a fixed scale (`zoom: 2` for VS Code's minimap, up to 6) or `'fit'`, set the width (`width`), and zoom on the bar with its hover buttons (Auto, Fit, 2px, −, +), Ctrl / Alt / ⌘ + wheel or `+` `−` `0` (`zoomControls: false` turns them off). Also as the element's `scroll-zoom`, `scroll-width` and `scroll-zoom-controls` attributes and the page-wide style's `scrollZoom` and `scrollWidth`.

### Changes

- **Borderless look.** The viewer, the embed and the custom-shell components draw no frames: no box around an entry's lines or the examples, no rule under the changes bar, no edge on the preview scrollbar, and no outlines on chips, switches, badges and buttons (they are filled). The sidebar and the examples column sit on a tint of their own without border lines, Request / Responses are soft tinted bands without rules, a quiet hairline is left between the before and after columns, and tree guides are drawn at half strength (full while the pointer or the keyboard is in the lines). The content area is one background in both themes. In the dark theme a changed line's band is calmer, the pressed segment of a switch is raised, example code blocks are lifted from the page, and the sidebar's selection is stronger. A thin scrollbar's thumb shows only while the pointer is over its pane. To bring edges back, set `--av-divider` (between the regions), `--lb-pane-border` and `--lb-pane-radius` (around the lines), `--lb-rule` (on the section bands and parts), `--lb-ex-border` (around the examples), `--lb-mm-edge` (the preview's edge), or change the surfaces with `--av-chrome-bg`, `--lb-band-bg`, `--lb-col-divider`; see Themes and style.
- **Example titles.** Examples are titled by their section, `Request` or `200 OK`, with the *generated* badge after the title; no "required" and no media type, unless the body has several media types (then `200 OK · application/xml`). The examples block's `picker` option is now the Responses section's selector, and its `pick` event carries `{ where, status }`.
- **Examples in the lines start on one line.** With `examples: 'inline'` and in a comparison, an example drawn among the fields starts as one line (the value as written, cut with an ellipsis) with a Show pretty action that draws it indented and coloured, and Collapse to go back; the reader's choice is kept per example. The new style option `examplesExpanded` starts them pretty. The examples panel, the stacked entries' columns, the embed's panel and `createExamples` always show their values pretty-printed, with Copy.
- **Quieter sidebars.** The scrollbars of the navigation sidebar and the examples column show only while the pointer is over them (or while dragged or focused from the keyboard).
- **No generated example beside the document's.** A request body or response with several media types no longer gets a generated example for a media type without one when another media type has the document's example.
- **The embed's examples columns stay in place.** Embedding a whole document with `examples: 'panel'`, each open entry's examples column stays at the top of its entry instead of following the view; the viewer's stacked pane keeps following the reading line.

### Fixes

- **Stacked bars no longer overlap.** A stack created before it was in the page (a viewer inserted after it was made) kept an estimated height for its first bars, so a bar under a group heading was drawn over by the next one (in the OpenAPI 3.2 newsroom document, `QUERY /articles` over `GET /articles`).

## 0.1.0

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
