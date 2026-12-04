# Components

## Sidebar

```ts
function createSidebar(host: HTMLElement, options: SidebarOptions): Sidebar
```

The navigation of a session's document on its own, as a folder tree. It follows the session's loads.

- **The overview is the tree's first row**: an overview icon, "Overview" (the document's title in its tooltip), the version label (in a comparison `before → after`, in a version's documentation that version's label; the document's own version is not shown) and, in a comparison, the document's own change mark. Clicking it (or Enter / Space on it; it is where the keyboard starts when the overview is shown) selects the overview; it is selected and scrolled into view while the overview is shown, and hidden while a search is typed. There is no title header.
- **The search line**: the search field, then, as separate icon buttons as tall as the field, in a comparison the **filter button** and the `⋯` **view options** button: `[search] [filter] [⋯]`.
- **View options**: the `⋯` button opens a menu (the menu button pattern: `aria-haspopup="menu"`, ↓ / ↑ / Enter / Space open it on the checked or last item, ↑ ↓ Home End move, Enter / Space choose, Esc closes back to the button) with the grouping as radio items: Tags / Paths / Flat for OpenAPI, Kinds / Channels / Flat for AsyncAPI, Kinds / Flat for GraphQL, Services / Flat for Protocol Buffers. JSON Schema has one section of definitions and no button.
- **Search** (`Search 35 endpoints`, the noun per format): every word must be in the entry (method or kind, title, path or signature, id) or in the name of one of its folders, so `lps symbol` finds everything under LPs › Symbols; folders with matches open. In a comparison the **filter button** beside the field opens the change filters (a dialog): Changed only, the statuses (added, removed, changed) and the change types, each with its count over the whole document, and Reset, which returns to the defaults (Changed only on, every status and change type); the button is highlighted while the filters differ from those defaults.
- **The tree**: folders (chevron, folder icon, `name (count)`), then entries (the method as coloured text in a fixed column — `DEL` for DELETE — or a kind of the same width: `QUERY` / `MUT` / `SUB`, `RPC`, `SEND` / `RECV` or `PUB` / `SUB`, `MSG`, `ENUM`, `FILE`, and a schema's shape `OBJ`, `ARR`, `ENUM`, `STR`, `INT`, `BOOL`, `ONEOF`, `ALLOF`…). Deprecated entries are struck through. A folder whose only content is one sub-folder is one folder named by both (`core/symbols`; the tag `Admin` holding only `Admin/Users` is `Admin/Users`), as deep as the chain goes, in every grouping; it counts what the inner folder holds. "Other tags" (OpenAPI's undeclared tags) is never merged with the folder it holds. In a comparison an entry without changes is grey (its method or kind too; `av-o-unch`), each entry with changes has one mark on the right (a dot in the colour of its most severe change, or an outlined `ADDED` / `REMOVED`), and a closed folder with changes a dot in the colour of the most severe change inside it (added and removed entries count by their own severity; the change filters apply). Documentation starts with the first level of folders open, a comparison with the folders that hold changes open, a search opens every folder; a selected entry opens its folders. A comparison starts with **Changed only** on (`filter: { changedOnly: false }` lists every entry).

Grouping:

| Format | Folders |
| --- | --- |
| OpenAPI, Tags | the root `tags` in their order, `/`-nested tags (or 3.2 `parent`) as sub-folders, undeclared tags under "Other tags", empty folders dropped; entries by path, then method |
| OpenAPI, Paths | the literal segments of the paths: `{param}` segments skipped (`/lps/{id}/symbols` → lps › symbols), the segments every path starts with (`/api/v1`) dropped; a deeper segment is a sub-folder only with at least two operations |
| OpenAPI, both | then `Webhooks` and `Schemas` |
| AsyncAPI | `Operations` (Kinds) or the literal segments of the channel addresses (Channels), then `Messages` and `Schemas` |
| GraphQL | `Queries`, `Mutations`, `Subscriptions`, then `Types` |
| Protocol Buffers | a folder per service (named without the package they share), then `Messages` and `Files` |
| Flat (every format but JSON Schema) | no tag, path, channel or service folders: one section per kind of entry, each sorted — OpenAPI `Endpoints` (by path, then method), `Webhooks`, `Schemas`; AsyncAPI `Operations`, `Messages`, `Schemas`; GraphQL `Fields` (the root fields; the badge says query, mutation or subscription), `Types`; Protocol Buffers `RPCs`, `Messages`, `Files`; every section but Endpoints by title |
| JSON Schema | the root schema is the overview row; `Definitions` |

The sidebar of a comparison, as `createSidebar` draws it on a session:

<LiveViewer example="openapi" mode="changes" component="sidebar" height="480px" />

and of a document, grouped Flat:

<LiveViewer example="docs-openapi" component="sidebar" grouping="flat" height="480px" />

| Option | Meaning |
| --- | --- |
| `session` | the session listed (not needed with `controller`) |
| `controller` | a [controller](/api/controller) to work with: the mode is its mode, the open entry is selected, a pick opens it, the severity filter is its change-type filters |
| `mode` | `'diff' \| 'before' \| 'after'` (default: the session's default mode) |
| `grouping` | `'tag'` (default), `'path'` or `'flat'` for OpenAPI; `'kind'` (default), `'channel'` or `'flat'` for AsyncAPI; `'kind'` (default) or `'flat'` for GraphQL; `'service'` (default) or `'flat'` for Protocol Buffers. Kept until the next document (a load starts again from this option) |
| `filter` | the change filters at the start: `{ changedOnly?, statuses?, severities? }` (default: changed only, every status and change type) |
| `hideSchemas` | only what a client calls (operations, rpcs, root fields, files) |
| `selected` | the selected entry (undefined: the overview) |
| `theme` | the theme of its own root |

Methods: `select(entry)` (undefined: the overview; opens the entry's folders), `setMode(mode)`, `setGrouping(grouping)`, `setFilter({ changedOnly?, statuses?, severities? })` (the ones not given stay; the defaults are `{ changedOnly: true, statuses: [], severities: [] }`), `setHideSchemas(hide)`, `setTheme(theme)`, `focusSearch()`, `refresh()`, `destroy()`; `grouping` and `filter` read what is in use.

Events (`on`): `select` `{ entry, ref }` when an entry is picked (click, Enter, Space) — `entry` is `undefined` for the overview row, and `ref` is then the document's own entry where the format has one (OpenAPI and AsyncAPI `document`, GraphQL `schema`, JSON Schema `root`); `filter` `{ query, grouping, changedOnly, statuses, severities }` when the reader changes the search, the grouping or the filters (not on `setFilter`).

```ts
type SidebarStatus = 'added' | 'removed' | 'changed' | 'unchanged'
interface SidebarFilter {
  changedOnly: boolean
  statuses: ('added' | 'removed' | 'changed')[]   // none: every status
  severities: DiffType[]                         // none: every change type
}
```

A sidebar, a changes bar, an entry's lines and an examples block that work together connect to one [controller](/api/controller) ([Custom shells](/guide/custom-shell)); without one, the host wires the events itself:

```ts
const sidebar = createSidebar(nav, { session })
const embed = createEmbed(main, { session, pointer: '#' })
sidebar.on('select', ({ entry, ref }) => {
  sidebar.select(entry)
  embed.setPointer(ref ? `#${ref.pointer}` : '#')
})
```

Keys: `/` focuses the search (anywhere in the sidebar; in the main viewer anywhere in the viewer), Esc clears it (a second Esc leaves it), Enter opens the first match, ↓ moves into the tree. In the tree ↑ ↓, Page Up / Down, Home / End move, → opens a folder or moves into it, ← closes it or goes to the parent, Enter or Space picks, Esc goes back to the search. The filter dialog: Esc closes it, Tab stays inside it.

Accessibility: the tree is `role="tree"` (the focused row is its `aria-activedescendant`), rows are `treeitem`s with `aria-level`, folders `aria-expanded`, entries `aria-selected`; the view options button `aria-haspopup="menu"` and `aria-expanded`, its items `menuitemradio` with `aria-checked`; the filter button `aria-haspopup="dialog"` and `aria-expanded`, the popover `role="dialog"`.

**In the main viewer** the sidebar is the outline: picking an entry opens it, the overview row opens the overview, the open entry is selected and its folders opened (also after a mode switch), and the change types are one setting: the filter dialog's severities are `viewer.setFilters` (none checked: every type), and `viewer.setFilters(types)` checks them in the dialog. Changed only and the statuses only narrow the sidebar.

DOM: `aside.av-outline` (as in the main viewer): `.av-sb-head` (`.av-sb-bar`: `.av-sb-search` with `input.av-search`, then the `.av-sb-btn` buttons `.av-sb-filter` and `.av-sb-more` the view options button; `.av-sb-pop` the filter dialog, `.av-sb-menu` the view options menu with `.av-sb-mi` items), the tree on the component's scroller with the `.av-o-ovw` overview row, `.av-o-group` folders and `.av-o-entry` entries (`.av-o-sel` selected, `.av-o-dep` deprecated, `.av-o-unch` unchanged in a comparison). Rows are 26 px, drawn as a virtual list: on 6,000 operations only the rows in view are in the DOM. Mounted alone, the host gets `av-root av-sidebar-root`.

## Examples

```ts
function createExamples(host: HTMLElement, options?: ExamplesOptions): ExamplesBlock
```

An entry's examples — request and response bodies, message payloads and headers, generated from the schema where the document has none (a body with an example of the document in any of its media types gets none generated) — in sections: **Request**, **Responses** (and **Messages** for AsyncAPI; other places last, without a heading). The Responses section shows the examples of one response at a time, with a selector of the responses that have examples (`200`, `404`, …; two or more). In a comparison it shows both sides paired: added, removed, changed (before and after side by side) or unchanged.

Each example is titled with its section's title: `Request`, `200 OK`, `Message · Light measured` — no media type and no "required", except when the body has several media types: then each example names its own (`200 OK · application/xml`). A generated example has its badge after the title, on the same line (`200 OK generated`); a named example's own title is on the line below.

| Option | Meaning |
| --- | --- |
| `session` | with it, `show(entry, mode?)` asks the session |
| `controller` | a [controller](/api/controller) to work with: the block shows its open entry and follows the response its lines show (a response picked in the block is picked in the lines) |
| `items` / `diff` | or the examples as data: `ExampleItem[]`, or `{ before, after }` (items given as data without `kind` / `label` / `status` are read from their `where`) |
| `picker` | the Responses section's selector (default `true`, shown for two responses or more); `false`: the response shown is the one `setResponse` names, else the first |
| `go` | each example leads to its line: its title is a button, a click on the example emits `go` (the examples column of a stacked entry) |
| `placeLabel` | `(where) => string`: an example's title instead of its section's |
| `expanded` | values start pretty-printed (`true`) or on one line (`false`); default: the page-wide style's `examplesExpanded` (`false`), followed when it changes. Each value that can collapse has its own Show pretty / Collapse; both sides of a changed example open together |
| `theme`, `title` | |

Methods: `show(entry, mode?)`, `setItems(items | { before, after })`, `setResponse(status)` (the response the Responses section shows — a host's lines' chosen one; one without examples is named, none shown; `undefined`: the first), `response` (the status shown), `mark(where)` (the examples of a place get `lb-ex-on`; returns the first), `setTheme(theme)`, `destroy()`. Events: `copy` `{ item, part }` (the copied text is always the pretty value, collapsed or not), `pick` `{ where, status }` (a response picked in the selector), `go` `{ item, where, index }` (option `go`; a click on Show pretty, Collapse or Copy is not one).

**Beside lines.** The viewer's examples column (single pane), each open entry's column in a stack and the embed's panel follow the lines' responses: while the lines show one response at a time (segments or a dropdown), the Responses section shows that response, and a response picked in the section is picked in the lines; with the options list (every response listed) the section keeps its own selector. A comparison has no column: its examples are a block in the lines, one per section.

`ExampleItem`: `where` (the place as the section's line reads it: the key of its place), `kind` (`'request'`, `'response'`, `'message'`, `'other'`), `label` (its section's title), `status` (a response's: `200`, `4XX`, `default`), `media` (when its body has several media types), `title`, `description`, `generated`, `parts`.

DOM: `aside.lb-ex.av-examples`, a section per kind `div.lb-ex-sec[data-sec]` with its head `.lb-ex-sh` (`.lb-ex-sn` its name; the Responses selector `.lb-ex-rs > button.lb-ex-rb[data-act="ex-resp"][data-status][aria-selected]`), `section.lb-ex-i` (`lb-ex-added`, `lb-ex-removed`, `lb-ex-changed`, `lb-ex-unchanged` in a comparison; `.lb-ex-sides > .lb-ex-side[data-side]` for a changed one) with its title `.lb-ex-w` (and `.lb-ex-g` generated), each value `.lb-ex-p` with its head `.lb-ex-ph` (`button.lb-ex-tg[data-act="pretty-ex"][aria-expanded][aria-controls]`, `button.lb-ex-cp`) and `pre.lb-ex-v` (`lb-ex-v1` while collapsed).

## Changes bar

```ts
function createChangesBar(host: HTMLElement, options?: ChangesBarOptions): ChangesBar
```

An entry's changes at a glance, the bar the viewer draws above an open entry's lines in a comparison (`changesBar: false` leaves it out). Data in, events out: the host decides what a click does.

- **Status and counters.** The entry's status, and a counter per change type with changes (each change once, as the list has it). A counter is a quick filter: a click keeps that type only, the same click again every type; Shift / Ctrl / ⌘ + click adds or removes one type. A type not kept is drawn dimmed.
- **Layout.** The side-by-side / inline switch (with `layout` in the data).
- **Navigation.** Previous / next change and where the reader is, `k / N` (with `position` in the data; `–` before the first step).
- **The change list.** Behind an expand / collapse action (`9 changes`; open at the start with 12 changes or fewer). A row: the change's severity dot, its description and `×N` when it is seen at several usages; a click or Enter asks for its line, the next usage on each click (`· 2/3`). Where a shared definition declares the change is in the row's tooltip, not in the row. Open, the list's height is set with the handle under it: drag it, or focus it and use ↑ ↓ (Shift: more), Home and End; a double click resets it; 2 to 24 rows, kept page-wide (localStorage, as the sidebar's width).

| Option | Meaning |
| --- | --- |
| `expanded` | the list open at the start (default: open with 12 changes or fewer) |
| `listHeight` | the list's height in px at the start (default: the reader's, else 8 rows) |
| `remember` | keep the reader's height page-wide (default `true`) |
| `controller` | a [controller](/api/controller) to work with: the bar is drawn from its open entry (hidden when it has no changes to show) and its counters, switch, previous / next and list act on it; no `update` needed |

`update(data)` draws an entry's changes: `{ status?, counts?, groups, filters?, layout?, position? }` — `counts` per change type in `DIFF_TYPES` order, `groups` the entry's change list (`ChangeGroup[]`, every type: the bar lists those `filters` keeps), `position` `{ position, total }`. Methods: `setPosition(p)`, `setExpanded(on)`, `expanded`, `setListHeight(px)`, `listHeight`, `on(event, cb)`, `destroy()`. Events: `filters` `{ types }`, `layout` `{ layout }`, `step` `{ dir }`, `reveal` `{ group, usage }`, `expand` `{ expanded }`, `resize` `{ height }`.

```ts
const bar = createChangesBar(el)
bar.update({ status: 'changed', counts: summary.distinct, groups, filters: [...types], layout: 'side-by-side', position: { position: 0, total: 12 } })
bar.on('filters', ({ types }) => viewer.setFilters(types))
bar.on('reveal', ({ group, usage }) => viewer.revealChange(entryId, group, { usage }))
```

DOM: `div.av-cb[role=region]` with its row `.av-cb-row` (`.av-status`, `.av-cb-counts > button.av-cb-cnt[data-type][aria-pressed]`, `button.av-cb-exp[aria-expanded]`, `.av-cb-seg > button.av-cb-lay[data-layout][aria-pressed]`, `.av-cb-nav` with `button.av-cb-step[data-dir]` and `.av-cb-pos`), and the open list `.av-cb-list` (`.av-glist` of `.av-group` rows, `.av-cb-grip[role=separator]` with `aria-valuenow` in px and `aria-valuetext` in rows).

## Generating examples

```ts
function generateExample(schema: unknown, options?: { document?: unknown; direction?: 'request' | 'response'; maxDepth?: number; maxValues?: number }): unknown
function generateProtoExample(document: unknown, messagePointer: string, options?: { maxDepth?: number; maxValues?: number }): unknown
function pairExamples(before: ExampleItem[], after: ExampleItem[]): ExamplePair[]
```

`generateExample` makes the value the lines show as a "generated" example: what the schema gives (`example`, `examples`, `default`, `const`, the first `enum` value), else a value from its type and format; local `$ref`s are resolved in `document`; `direction: 'request'` leaves read-only properties out, `'response'` write-only ones; cycles and `maxDepth` (6) stop the descent, `maxValues` (200) caps its size. `generateProtoExample` gives a Protobuf message's JSON mapping from a normalized (protoapi) document. `pairExamples` pairs two sides' examples by place and title.

```ts
generateExample({ $ref: '#/components/schemas/Pet' }, { document: openapi, direction: 'request' })
// { name: 'Rex', kind: 'dog', … }
```
