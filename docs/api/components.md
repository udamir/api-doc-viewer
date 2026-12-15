# Components

## Sidebar

```ts
function createSidebar(host: HTMLElement, options: SidebarOptions): Sidebar
```

The navigation of a session's document on its own, as a folder tree. It follows the session's loads.

- **The overview is the tree's first row**: an overview icon, "Overview" (the document's title in its tooltip) and, in a comparison, the document's own change mark. The sidebar shows no version: the version labels are in the overview's head, on the stack's Info section and in the host's own bar (`viewer.info().labels`). Clicking it (or Enter / Space on it; it is where the keyboard starts when the overview is shown) selects the overview; it is selected and scrolled into view while the overview is shown, and hidden while a search is typed. There is no title header.
- **The search line**: the search field, then, as separate icon buttons as tall as the field, in a comparison the **filter button** and the `⋯` **view options** button: `[search] [filter] [⋯]`.
- **View options**: the `⋯` button opens a menu (the menu button pattern: `aria-haspopup="menu"`, ↓ / ↑ / Enter / Space open it on the checked or last item, ↑ ↓ Home End move, Enter / Space choose, Esc closes back to the button) with the grouping as radio items (**Group by**: Tags / Paths / Flat for OpenAPI, Kinds / Channels / Flat for AsyncAPI, Kinds / Flat for GraphQL, Services / Flat for Protocol Buffers; JSON Schema has one section of definitions and no grouping), then **Show schemas** (**Show messages** for Protobuf: messages and enums), a check item (`menuitemcheckbox`; Enter / Space or a click switch it and the menu stays open) that lists or hides the schema and type entries (the `showSchemas` option).
- **Search** (`Search 35 endpoints`, the noun per format): every word must be in the entry (method or kind, title, path or signature, id) or in the name of one of its folders, so `lps symbol` finds everything under LPs › Symbols; folders with matches open. From two characters on it also searches the **content** of every entry ([Search](/guide/search)): names, types, descriptions, values and examples, in the worker, an entry with the definitions it uses through `$ref`s; the results are a flat list of entries (no folders, no file groups; the file's title `.av-sb-efile` after an entry's name when they span several files) with the matches under their entries (a row each: the kind of text, the text around the match with the match marked, in a comparison `was` / `now` for a text of one version only); only the entry is selected (the row the keyboard is on has a focus ring while the list has the focus; ← on a match goes to its entry), and a visually hidden live region (`.av-sb-status`) counts them for screen readers (`12 matches in content · 5 entries`). The field's clear button (`.av-sb-clear`, "Clear search", shown while there is text) and Escape in the field clear the search. While a query is typed, a tablist under the field (`.av-sb-tabs`, `role="tablist"`, ← → between the tabs) sorts the results, each tab with its count, a tab with no matches hidden (All always shown, the chosen tab kept): All, Title (the entries whose names match), Schema (names, types and values of the structure), Annotation (descriptions, examples, deprecation notes, extensions); a tab filters the matches found without searching again and stays while typing, an entry with more matches than listed ends with an `N more` row (`.av-o-more`), and the change filters are left aside so that every match is listed. A click on a match (or Enter on it) opens its entry at the match's line; Enter in the field opens the next match of the tab shown, Shift + Enter the previous one. `namesOnly: true` keeps the entries search only. A workspace of several files: a row per file above its tree (its format's badge, its version; in a comparison its status or its most severe change and the number of entries changed; a file that failed with its message), a click on it (or Enter) opens the file's own overview, its chevron opens and closes it ([Several files](/guide/files)). In a comparison the **filter button** beside the field opens the change filters (a dialog): Changed only, the statuses (added, removed, changed) and the change types, each with its count over the whole document, and Reset, which returns to the defaults (Changed only on, every status and change type); the button is highlighted while the filters differ from those defaults.
- **The tree**: folders (chevron, folder icon, `name (count)`), then entries (the method as coloured text in a fixed column — `DEL` for DELETE — or a kind of the same width: `QUERY` / `MUT` / `SUB`, `RPC`, `SEND` / `RECV` or `PUB` / `SUB`, `MSG`, `ENUM`, `FILE`, and a schema's shape `OBJ`, `ARR`, `ENUM`, `STR`, `INT`, `BOOL`, `ONEOF`, `ALLOF`…). Deprecated entries are struck through. A folder whose only content is one sub-folder is one folder named by both (`core/symbols`; the tag `Admin` holding only `Admin/Users` is `Admin/Users`), as deep as the chain goes, in every grouping; it counts what the inner folder holds. "Other tags" (OpenAPI's undeclared tags) is never merged with the folder it holds. In a comparison an entry without changes is grey (its method or kind too; `av-o-unch`), each entry with changes has one mark on the right (a dot in the colour of its most severe change, or an outlined `ADDED` / `REMOVED`), and a closed folder with changes a dot in the colour of the most severe change inside it (added and removed entries count by their own severity; the change filters apply). Documentation starts with the first level of folders open, a comparison with the folders that hold changes open, a search opens every folder; a selected entry opens its folders. A comparison starts with **Changed only** on (`filter: { changedOnly: false }` lists every entry).

Grouping:

| Format | Folders |
| --- | --- |
| OpenAPI, Tags | the root `tags` in their order, `/`-nested tags (or 3.2 `parent`) as sub-folders, undeclared tags under "Other tags", empty folders dropped; entries by path, then method |
| OpenAPI, Paths | the literal segments of the paths: `{param}` segments skipped (`/lps/{id}/symbols` → lps › symbols), the segments every path starts with (`/api/v1`) dropped; a deeper segment is a sub-folder only with at least two operations |
| OpenAPI, both | then `Webhooks` and `Schemas` |
| AsyncAPI | `Operations` (Kinds) or the literal segments of the channel addresses (Channels), then `Messages` and `Schemas` |
| GraphQL | `Queries`, `Mutations`, `Subscriptions`, then `Types` |
| Protocol Buffers | a folder per service (named without the package they share), then `Messages`; the `.proto` files are the document level: the overview shows them (syntax, package, imports, options) |
| Flat (every format but JSON Schema) | no folders: one list (a workspace: one per file), the kinds of entry in turn, each sorted — OpenAPI endpoints (by path, then method), webhooks, schemas; AsyncAPI operations, messages, schemas; GraphQL root fields (the badge says query, mutation or subscription), types; Protocol Buffers rpcs, messages; all but the endpoints by title. In any grouping a section of one kind alone (a file of messages only) has no folder around it |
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
| `grouping` | `'path'` (default), `'tag'` or `'flat'` for OpenAPI; `'channel'` (default), `'kind'` or `'flat'` for AsyncAPI; `'kind'` (default) or `'flat'` for GraphQL; `'service'` (default) or `'flat'` for Protocol Buffers. Kept until the next document (a load starts again from this option) |
| `filter` | the change filters at the start: `{ changedOnly?, statuses?, severities? }` (default: changed only, every status and change type) |
| `showSchemas` | `boolean \| undefined`: the schemas, types and messages listed too, or only what a client calls — operations, rpcs, root fields, files (unset: the format's default, off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf; a JSON Schema's definitions always listed); the search follows |
| `selected` | the selected entry (undefined: the overview) |
| `theme` | the theme of its own root |
| `namesOnly` | the search looks in the entries' names only, not in their content (default `false`) |

Methods: `select(entry, file?)` (undefined: the overview, with `file` that file's overview; opens the entry's folders), `setMode(mode)`, `setGrouping(grouping)`, `setFilter({ changedOnly?, statuses?, severities? })` (the ones not given stay; the defaults are `{ changedOnly: true, statuses: [], severities: [] }`), `setShowSchemas(show)`, `setTheme(theme)`, `focusSearch()`, `refresh()`, `destroy()`; `grouping` and `filter` read what is in use.

Events (`on`): `select` `{ entry, ref, file? }` when an entry is picked (click, Enter, Space) — `entry` is `undefined` for the overview row, and `ref` is then the document's own entry where the format has one (OpenAPI and AsyncAPI `document`, GraphQL `schema`, JSON Schema `root`, a Protobuf document's first file); in a workspace of several files `entry` is an entry key and a file's row picks the file's overview: `entry` undefined, `file` the file, `ref` its document entry; `filter` `{ query, grouping, showSchemas, changedOnly, statuses, severities }` when the reader changes the search, the grouping, **Show schemas** or the filters (not on `setFilter`); `hit` `{ hit, query }` when a match of the content search is picked (with a controller the entry opens at it; else the host opens it, `controller.revealHit` or its own way).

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

DOM: `aside.av-outline` (as in the main viewer): `.av-sb-head` (`.av-sb-bar`: `.av-sb-search` with `input.av-search` and the `.av-sb-clear` button, then the `.av-sb-btn` buttons `.av-sb-filter` and `.av-sb-more` the view options button; `.av-sb-pop` the filter dialog, `.av-sb-menu` the view options menu with `.av-sb-mi` items), the tree on the component's scroller with the `.av-o-ovw` overview row, `.av-o-group` folders and `.av-o-entry` entries (`.av-o-sel` selected, `.av-o-dep` deprecated, `.av-o-unch` unchanged in a comparison). Rows are 26 px, drawn as a virtual list: on 6,000 operations only the rows in view are in the DOM. Mounted alone, the host gets `av-root av-sidebar-root`.

## Examples

```ts
function createExamples(host: HTMLElement, options?: ExamplesOptions): ExamplesBlock
```

An entry's examples — request and response bodies, message payloads and headers, generated from the schema where the document has none (a body with an example of the document in any of its media types gets none generated) — as a sidebar: one **Examples** heading, then the request's examples and those of one response (and AsyncAPI's messages; other places last). Each example is one header row and its code on the lines' own background (`--lb-code-bg`, the main body's), Copy a hover icon in the code's corner.

- **Documentation:** the title and the value pretty-printed.
- **A comparison:** both sides paired ([pairExamples](#generating-examples)). One **Before | After | Diff** control on the control row under the heading (a radio group, ← / →) applies to every changed example; it opens on Diff and keeps the reader's choice for the next entry. Before and After show that version pretty-printed; Diff shows the value diff in the inline body (one column: `old → new` on a row, − / + rows, word marks in long strings, `↕ moved from [i]`, unchanged runs folded to "… N unchanged lines"). An unchanged example shows its code with no control, an added or removed one the word *added* / *removed*, a renamed one `old → new` in its title, a generated one *generated* (*now generated*, *now documented* when one side is written). The value diff is display detail: never counted.

The responses: no selector. On its own the block shows every response's examples, each item titled by its response; with `oneResponse: true` (and whenever it follows lines) it shows one response's: the one `setResponse` names (the lines' chosen one), else the first. Each example is titled with its section's title — `Request`, `200 OK`, `Message · Light measured`, then ` · ` and its name — no media type and no "required", except when the body has several media types: then each example names its own (`200 OK · application/xml`).

| Option | Meaning |
| --- | --- |
| `session` | with it, `show(entry, mode?)` asks the session (a comparison: both versions' examples, generated ones included, paired; their value diffs in its worker) |
| `controller` | a [controller](/api/controller) to work with: the block shows its open entry and follows the response its lines show |
| `items` / `diff` | or the examples as data: `ExampleItem[]`, or `{ before, after }` (items given as data without `kind` / `label` / `status` are read from their `where`) |
| `oneResponse` | one response's examples, the one `setResponse` names, else the first (default `false`: every response's; a block on a `controller` or linked to lines: always `true`) |
| `go` | each example leads to its line: its title is a button, a click on the example emits `go` (the examples column of a stacked entry) |
| `placeLabel` | `(where) => string`: an example's title instead of its section's |
| `valueDiff` | a comparison's value diffs: a `ValueDiffer` (default: the session's, else compared on the page), or `false` (Diff shows the after value) |
| `exampleFormat` | `'json'` / `'yaml'` (always, no toggle) or `'json-yaml'` / `'yaml-json'` (a JSON \| YAML toggle that starts on JSON / on YAML): how a JSON value shows (default: the page-wide style's `exampleFormat`, else `'json-yaml'`); the reader's pick on a toggle is kept in the style's `exampleFormatPick` |
| `showUnchanged` | a Diff shows every unchanged row (no folds) |
| `showLinks` | an **Examples \| Links** tablist in the heading in place of the title (with a `session`, for an operation, webhook, rpc or root field, or a schema, type or message): the Links tab lists, in sections, the schemas an operation or a schema uses and the operations and schemas a schema is used in; default `false`; `setShowLinks` |
| `usageHref` | `(entry) => string \| undefined`: a Links item's `href` (a middle click opens a tab) |
| `theme`, `title` | |

Each item is laid out in rows: its title row (the title, the *generated* badge, *added* / *removed*), its control row when it has one (the named examples' dropdown), its code. Several named examples of one place (an `examples` map) are one item: the one shown (the reader's pick; in a comparison the first that changed) with a dropdown of their names (Enter, Space or ↓ opens its list, ↑ / ↓ / Home / End / Enter / Escape in it), a change dot on the changed ones and `old → new` on a renamed one. The heading holds only its title, or its Examples | Links tabs. Under it, at the top of the Examples content (not on the Links tab), one control row applies to every example: a comparison's **Before | After | Diff** on the left (when a changed example is shown) and, when an example shown has a JSON object or array as its value, one **JSON | YAML** toggle on the right (each a radio group, ← / →); no row when neither applies. Copy copies the format shown ([JSON or YAML](/guide/examples#json-or-yaml)).

Methods: `show(entry, mode?)`, `setItems(items | { before, after })`, `setResponse(status)` (the response shown — a host's lines' chosen one; one without examples is named, none shown; `undefined`: the first), `response` (the status shown while one response shows), `setOneResponse(one)` (one response, or every one), `mark(where)` (the examples of a place get `lb-ex-on`; returns the first), `setTheme(theme)`, `destroy()`. Events: `copy` `{ item, part, side }` (the copied text is the example's value pretty-printed; `side` `'before'` for the Before tab or a removed example), `go` `{ item, where, index }` (option `go`; a click on Copy or on the control is not one), `usage` `{ entry, file?, section }` (a Links item chosen: a click or Enter; `section` the kind of link). `showUsage(entry, mode?)` lists an entry's links in a block fed with `setItems`.

**Links tab.** The tabs follow the tabs pattern (← / → / Home / End, the tab chosen kept page-wide in the style's `sideTab`); the count on **Links** leaves removed links out. Each kind of link is a section (**Uses schemas**, **Used in operations**, **Used in schemas**) whose head shows a direction arrow, the count and, in a comparison, its own `N added · N removed`, and collapses it. Above 12 links the tab has a filter, and an operation's list is grouped by the section of first use; each group shows 50 rows, then **Show N more**; ↑ / ↓ move between the filter, the section and group heads, the rows and Show more, Enter opens a row. DOM: the tablist `.lb-xseg.av-lk-tabs[role=tablist]`, the count `.av-lk-n`, the panel `.av-lk-pane[role=tabpanel] > .av-lk`, a section `section.av-lk-sec[role=group][data-link][data-dir=out|in]` with its head `button.av-lk-sh` (arrow `.av-lk-dir`, title `.av-lk-st`, count `.av-lk-sn`, summary `.av-lk-sum`), a row `a.av-lk-i` (name `.av-lk-t`, place `.av-lk-p`, file `.av-lk-file`, tag `.av-lk-tag`).

**History tab.** With a controller that has a [`history`](/api/controller#createcontroller) provider, the heading's tabs add **History** (Examples | Links | History; only History on the Overview or with examples in the lines). Its panel lists the open target's versions in rows of one fixed height (`--av-hs-row-h`, default `48px`; set it on the root to change every row): line 1 the label and its badges, line 2 the date, author and message, each cut with an ellipsis. A click (Enter, Space) on a row views the version; its Diff icon compares it with the current one (shown on hover and focus, always under `(hover: none)`). ↑ / ↓ / Home / End move between rows; Tab goes from a row to its Diff icon, then to Load more. DOM: the panel `.av-hs` with its header `.av-hs-hd`, the list `ol.av-hs-list[aria-label]`, a row `li.av-hs-i[data-v]` (`av-hs-cur` the current version, `av-hs-on` the one shown, `av-hs-range` inside a Diff's range) with its main button `button.av-hs-main` (`aria-current` while viewed; `.av-hs-lab`, the badges `.av-hs-tag.av-hs-tag-{current,viewing,before,after}`, `.av-hs-meta`) and its slot `.av-hs-acts > button.av-hs-diff`; the states `.av-hs-skel[role=status]` (loading), `.av-hs-none` (empty), `.av-hs-err[role=alert]` with `button.av-hs-retry`, and `button.av-hs-more` (Load more, `aria-busy` while loading).

**Beside lines.** The viewer's examples column (single pane), each open entry's column in a stack and the embed's panel show the response the lines show on their switch (segments or a dropdown); with the options list (every response listed), the one last chosen there, else the first. The same holds in a comparison.

`ExampleItem`: `where` (the place as the section's line reads it: the key of its place), `kind` (`'request'`, `'response'`, `'message'`, `'other'`), `label` (its section's title), `status` (a response's: `200`, `4XX`, `default`), `media` (when its body has several media types), `title`, `description`, `generated`, `parts`; collected from a comparison's lines, `side` (`'before'` / `'after'`) and `pair` (the same number on both sides of one example).

DOM: `aside.lb-ex.av-examples > .lb-xs` with its heading `.lb-xs-hd` (JSON \| YAML `.lb-xfmt[role=radiogroup] > button.lb-xfm[role=radio][data-fmt]` on its right), and per example `div.lb-xs-i.lb-ex-i[data-i]` (`lb-ex-added`, `lb-ex-removed`, `lb-ex-changed`, `lb-ex-unchanged` in a comparison): its title row `.lb-xs-h` (the title `.lb-xs-t`, the *generated* badge `.lb-xw.lb-xgen`, quiet words `.lb-xw`), its control row `.lb-xs-c` (the named examples' dropdown `.lb-xpick.lb-swdd`: its button `.lb-swdd-b[data-act="pop"][aria-haspopup=listbox]`, the list `.lb-swpop > .lb-swo[role=option][data-act="ex-pick"]`; the control `.lb-xseg[role=tablist] > button.lb-xsg[role=tab][data-tab]` with its dot `.lb-xdot`) and its code `.lb-xcode` (`button.lb-xcp` Copy, `.lb-xbody` the [value body](/guide/examples#the-value-diff)).

## Changes bar

```ts
function createChangesBar(host: HTMLElement, options?: ChangesBarOptions): ChangesBar
```

An entry's changes at a glance, the bar the viewer draws above an open entry's lines in a comparison (`hideChangesBar: true` leaves it out). Data in, events out: the host decides what a click does.

- **Status and counters.** The entry's status, and a counter per change type with changes (each change once, as the list has it). A counter is a quick filter: a click keeps that type only, the same click again every type; Shift / Ctrl / ⌘ + click adds or removes one type. A type not kept is drawn dimmed.
- **By words.** A **By words** button left of the layout switch (with `wordDiff` in the data; `aria-pressed`): changed descriptions by words or whole.
- **Layout.** The side-by-side / inline switch (with `layout` in the data).
- **Navigation.** Previous / next change and where the reader is, `k / N` (with `position` in the data; `–` before the first step).
- **The change list.** Opened and closed by the status badge, which also shows how many changes are listed (`CHANGED 9 ▸`; closed at the start). A row: the change's severity dot, its description and `×N` when it is seen at several usages; a click or Enter asks for its line, the next usage on each click (`· 2/3`). Where a shared definition declares the change is in the row's tooltip, not in the row. Where the change is (its JSON path; a workspace: its address in the file that declares it, `common#/components/schemas/Pet/properties/tag`) is in the tooltip too, or with `changePath: 'inline'` also on a second, muted line of the row, from the entry (`requestBody › content › application/json › schema › properties › name`); `c` on a focused row copies it (where the page may write the clipboard) and emits `copyPath`. Open, the list's height is set with the handle under it: drag it, or focus it and use ↑ ↓ (Shift: more), Home and End; a double click resets it; 2 to 24 rows, kept page-wide (localStorage, as the sidebar's width).

| Option | Meaning |
| --- | --- |
| `expanded` | the list open at the start (default: closed; the status badge opens it) |
| `listHeight` | the list's height in px at the start (default: the reader's, else 8 rows) |
| `forgetHeight` | do not keep the reader's height page-wide (default `false`) |
| `changePath` | where each change is: `'tooltip'` (default) the row's tooltip, `'inline'` also a second line of the row, `'none'` nowhere; `setChangePath` |
| `controller` | a [controller](/api/controller) to work with: the bar is drawn from its open entry (hidden when it has no changes to show) and its counters, switch, previous / next and list act on it; no `update` needed |

`update(data)` draws an entry's changes: `{ status?, counts?, groups, filters?, layout?, wordDiff?, position?, base? }` — `counts` per change type in `DIFF_TYPES` order, `groups` the entry's change list (`ChangeGroup[]`, every type: the bar lists those `filters` keeps), `position` `{ position, total }`, `base` the entry's pointer (an inline path starts there). Methods: `setPosition(p)`, `setChangePath(display)`, `setExpanded(on)`, `expanded`, `setListHeight(px)`, `listHeight`, `on(event, cb)`, `destroy()`. Events: `filters` `{ types }`, `layout` `{ layout }`, `wordDiff` `{ on }`, `step` `{ dir }`, `reveal` `{ group, usage }`, `expand` `{ expanded }`, `resize` `{ height }`, `copyPath` `{ group, path }`.

```ts
const bar = createChangesBar(el)
bar.update({ status: 'changed', counts: summary.distinct, groups, filters: [...types], layout: 'side-by-side', position: { position: 0, total: 12 } })
bar.on('filters', ({ types }) => viewer.setFilters(types))
bar.on('reveal', ({ group, usage }) => viewer.revealChange(entryId, group, { usage }))
```

DOM: `div.av-cb[role=region]` with its row `.av-cb-row` (`button.av-cb-exp.av-status[aria-expanded]`: the status `.av-cb-st`, the number of changes listed `.av-cb-n` and a chevron, one badge that opens and closes the list (a plain `span.av-status` when nothing is listed); `.av-cb-counts > button.av-cb-cnt[data-type][aria-pressed]`, `.av-cb-seg > button.av-cb-wd[aria-pressed]`, `.av-cb-seg > button.av-cb-lay[data-layout][aria-pressed]`, `.av-cb-nav` with `button.av-cb-step[data-dir]` and `.av-cb-pos`), and the open list `.av-cb-list` (`.av-glist` of `.av-group` rows, `.av-cb-grip[role=separator]` with `aria-valuenow` in px and `aria-valuetext` in rows).

## History bar

[`createHistoryBar`](/api/controller#createhistorybar) on a controller; the viewer and the embed draw the same bar in history mode. DOM: `.av-hb[role=region][aria-label=History]` with the chip `.av-hb-chip`, **View | Diff** `.av-hb-seg[role=radiogroup] > button[role=radio][data-mode]`, the pickers `.av-hb-picks > button.av-hb-pick[data-side=view|before|after][aria-haspopup=listbox]` and between them the swap button `button.av-hb-swap` (Diff only; `aria-disabled` while no version is marked current), the status `.av-hb-status[aria-live=polite]` (an error: `.av-hb-err` with `button.av-hb-retry`), and the exit `button.av-hb-exit` (its label `.av-hb-exit-l`). A picker's list opens in the popup layer: `.av-hb-opt[role=option][data-id]`. The viewer's root gets `av-history` and `av-history-view` or `av-history-diff` in history mode, and a stripe on the main pane's edge in `--av-history-accent`; an entry the version lacks is `.av-hb-absent` in place of its lines.

## Generating examples

```ts
function generateExample(schema: unknown, options?: { document?: unknown; direction?: 'request' | 'response'; maxDepth?: number; maxValues?: number }): unknown
function generateProtoExample(document: unknown, messagePointer: string, options?: { maxDepth?: number; maxValues?: number }): unknown
function pairExamples(before: readonly ExampleItem[], after: readonly ExampleItem[]): ExamplePair[]
```

`generateExample` makes the value the lines show as a "generated" example: what the schema gives (`example`, `examples`, `default`, `const`, the first `enum` value), else a value from its type and format; local `$ref`s are resolved in `document`; `direction: 'request'` leaves read-only properties out, `'response'` write-only ones; cycles and `maxDepth` (6) stop the descent, `maxValues` (200) caps its size. `generateProtoExample` gives a Protobuf message's JSON mapping from a normalized (protoapi) document. `pairExamples` pairs two sides' examples: the sides of one example of a comparison's lines first, then by place (the section's kind, a response's status, the media type), name and position, then — among what is left in a place — equal values (a renamed example: `renamedFrom`) and, when one is left on each side, those two (renamed and edited, `example` moved to `examples`); a generated example pairs like a written one (`documented: 'added' | 'removed'` when one side is written, `generated: true` when both are made from the schema).

```ts
function diffExampleValues(pair: ValueDiffPair, options?: ValueDiffOptions): Promise<ValueDiff>
interface ValueDiffPair { before: string; after: string; media?: [before: string | undefined, after: string | undefined] }
```

`diffExampleValues` compares two example values on the page (one-line JSON or text): api-smart-diff's generic engine with no classification rule and a Symbol meta key, arrays matched by an identity key (`id`, `key`, `name`, `code`, `uuid`), else LCS on deep equality, else by position; moves, word marks in long strings, and a line diff for text, YAML or XML values or a media type change. A `ValueDiff` is `{ kind: 'diff', format, rows, changes, counts, note?, approximate? }`, `{ kind: 'same', formatting }` (equal values; `formatting` when only key order or whitespace differ) or `{ kind: 'skip', reason }` (over a budget: 256 KB of text, 20,000 values per side, 30,000 rows; an LCS over 250,000 cells falls back to matching by position, `approximate`). A session's `valueDiffs(pairs, options?)` does the same in its worker. Never counted: no severity, no `Counts`.

```ts
generateExample({ $ref: '#/components/schemas/Pet' }, { document: openapi, direction: 'request' })
// { name: 'Rex', kind: 'dog', … }
```
