# Changelog

## 0.3.4 (2026-12-10)

- **Breaking:** OpenAPI is grouped by paths and AsyncAPI by channels by default; set `grouping: 'tag'` (OpenAPI) or `'kind'` (AsyncAPI) to keep the old grouping.
- **Breaking:** schemas and types are hidden by default for OpenAPI, AsyncAPI and GraphQL; set `hideSchemas: false` (`hide-schemas="false"`) to list them.
- **Show schemas:** a toggle in the sidebar's view options ("Show messages" for Protobuf), plus `setHideSchemas()` and `outline().hideSchemas`; with schemas hidden, operations sit at the top level and files with nothing left are left out.
- **Flat grouping:** one list per file with no section folders; a lone section (a file of messages only) has no folder either.
- **Type names:** booleans read `boolean` (was `yes / no`) in every format.
- **Overview:** a file set's overview no longer lists the referenced files under the stats.
- **gRPC examples:** every rpc's request and response gets a generated example in the Protobuf JSON mapping, one per member of a top-level oneof, following the member picked in the lines.
- **Fixes:** changes reached through references (a Protobuf oneof member using messages of an imported file) mark the member and are stepped through by previous / next; option change markers take the colour of their most severe change; the change counter follows a picked option; a oneof no longer says "optional".
- **Fixes:** previous / next steps through every change of the entry's list (the counter equals the list), opening what hides each; Protobuf and GraphQL fields show the enum values and the type description whose descriptions changed.
- **Fixes:** AsyncAPI message switches (a 2.x message oneOf, a 3.0 reply) mark the messages that reach changes through references; a description change of a schema used by an operation is listed and marked there too.
- **Fix:** inline changes show a replaced description as the old one above the new one, full width, instead of side by side.
- **Fix:** long allowed and default values (enum names) wrap at `_`, `.`, `/` and camelCase inside their column instead of running over the divider or being clipped.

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
