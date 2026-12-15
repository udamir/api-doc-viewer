# Changelog

## 0.4.0 (unreleased)

- **Description links:** `links.rules` turns ticket ids into links; `` `Pet` `` and ref links in descriptions open that schema, across files.
- **Markdown:** descriptions render full CommonMark and GitHub Markdown (nested lists, quotes, bare URLs).
- **Changes:** a changed description marks only its changed words (**By words** or `disableWordDiff` shows it whole); a replaced value is amber, old struck; `changeMarks: 'added-removed'` (`change-marks`) keeps red and green.
- **Links tab:** `showLinks` adds `Examples | Links` to the right sidebar (the schemas an entry uses and where a schema is used, across files); schemas and Protobuf messages show a generated example.
- **History:** a `history` provider adds a History tab with an entry's or the document's versions; click one to view it, compare it with the current one or any two, then go back with one click.
- **Overview:** the overview uses the full width; set `--av-overview-max-width` to cap it.

## 0.3.5 (2026-12-11)

- **Breaking:** boolean options that defaulted to `true` are renamed to default to `false`, and the old names are removed: `sidebar`→`hideSidebar`, `changesBar`→`hideChangesBar`, `keys`→`disableKeys`, `hideUnchanged`→`showUnchanged`, `hideSchemas`→`showSchemas` (attributes likewise, e.g. `hide-sidebar`, `show-schemas`).
- **Breaking:** component options `content`→`namesOnly`, `picker`→`oneResponse`, `remember`→`forgetHeight`, `chain`→`isolateScroll`, `problemSummary`→`hideProblemSummary`, `focusable`→`unfocusable`; `setHideSchemas()`/`setHideUnchanged()`→`setShowSchemas()`/`setShowUnchanged()`, `outline().showSchemas`, `state().showUnchanged`, the `showUnchanged` event.
- **Show schemas:** left unset, `showSchemas` follows the format: off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf (messages listed); `true` or `false` applies to every format.
- **Fix:** "Show more" appears only when a description is actually cut (measured at its width, again on resize), changed descriptions too.
- **Overview table:** no Query column and no rows for documents or files; their facts stay in the head, and changed ones link to their lines.

## 0.3.4 (2026-12-10)

- **Breaking:** OpenAPI is grouped by paths and AsyncAPI by channels by default; set `grouping: 'tag'` / `'kind'` to keep the old grouping.
- **Breaking:** schemas are hidden by default for OpenAPI, AsyncAPI and GraphQL; set `hideSchemas: false` (`hide-schemas="false"`) to list them.
- **Show schemas:** a toggle in the sidebar's view options ("Show messages" for Protobuf), `setHideSchemas()`, `outline().hideSchemas`; Flat is one list per file, and a lone section or an emptied file has no folder.
- **gRPC examples:** every rpc's request and response gets a generated example (Protobuf JSON mapping), one per member of a top-level oneof, following the member picked.
- **Changes:** previous / next steps through every change in the entry's list (the counter equals the list) and reveals it; changes reached through references (oneof members, AsyncAPI message switches) are marked; option markers take their most severe colour.
- **Display:** booleans read `boolean`; long enum values wrap inside their column; inline mode puts a replaced description above the new one; the overview drops the referenced-files line.

## 0.3.3 (2026-12-10)

- **File paths in file sets:** files are shown under their full path (`protos/v1/orders.proto`), so same-named files in different folders stay apart.
- **File names from the host:** `SetFile.title` names a file exactly as given in the sidebar, overview, search, stack and comparison.

## 0.3.2 (2026-12-10)

- **Detection without a browser:** `api-doc-viewer/detect` (`describeFile`, `apiRoots`, `closureOf`) tells which files are APIs, which are roots and what each root references; pure, runs in Node and sandboxes.
- **Added and removed files in compare:** a side's `roots` may name a file that side does not have.
- **Protobuf in file sets:** each `.proto` file is built on its own, imports resolved from `set.root` or `proto.importRoots`.
- **Grouping without the sidebar:** `grouping` option, `setGrouping()` and `outline()`; the stack follows the grouping, and `entryInView` reports the entry at the top of the stack.
- **Styling tokens:** `--av-stack-inset`, `--av-overview-max-width`, `--av-overview-inset`; the lines follow `--av-bg`/`--av-panel`; a hidden examples column takes no width.
- **Names:** Protobuf APIs are titled by package or service, and schemas from same-named files get distinct names (`schemas.order`).

## 0.3.1 (2026-12-10)

- **Search through `$ref`:** an operation lists matches in the schemas it uses (`id` finds `GET /pets` via `Pet › id`).
- **Simpler search:** flat list of operations and schemas, clear button, no empty tabs.
- **Examples:** code on the page background in every placement.
- **Stacked view:** starts with Info, no Overview wrapper.
- **Preview scrollbar:** zoom controls off by default (`zoomControls: true` to show).

## 0.3.0 (2026-12-09)

- **Several files:** load a list of files or a whole folder (file set); `$ref`s between files are resolved, unchanged files reused.
- **Search:** across names, types, descriptions and examples, with tabs; `session.search()`.
- **Sandboxed frames and shadow roots:** inline Blob worker (`api-doc-viewer/worker-inline`), `worker: 'auto'`, adoptable styles.
- **Host routing:** route adapter, start route, push / replace.
- **Entry actions, change paths, description links, `embed.setSize()`.**
- **Accessibility:** WCAG AA contrast, valid roles, keyboard access.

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
