# createViewer

<!-- T-38: the options, setters, attributes, session.usage(), the 'usage' link kind and the demo parameters are documented in docs/api and docs/guide -->

```ts
function createViewer(host: HTMLElement, options?: ViewerOptions): Viewer
```

The main shell: sidebar, entries (one at a time or stacked) and an optional examples column. At 1200 px and wider it has **no toolbar and no status bar**; narrower, it shows only a compact bar of its own with the title and the buttons that apply: the panel button below 1200 px (on the side sheet, 640–1199 px, when the entry has examples or links), the drawer and search buttons below 900 px (with the sidebar on) ([Narrow screens and touch](/guide/displays#narrow-screens-and-touch)). `hideCompactToolbar` leaves it out. The mode switch, layout and filter controls, style and theme buttons, or a line of stats are the host's to draw, on the state, info and stats below and their events ([Build your own bar](#build-your-own-bar)). Mounts into `host` (which needs a height) and returns its API. It draws a [session](/api/session): one given in `session` (shared with other shells, never destroyed by the viewer), or its own, made from `source` / `compare` (or loaded later with `setSource` / `setCompare`) and destroyed with it.

## ViewerOptions

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `session` | [`Session`](/api/session) | — | a session to draw, shared with other shells |
| `source` | [`ApiInput`](/api/types#apiinput) | — | the document to show (own session) |
| `files` | [`ApiFile`](/api/types#apifile)`[]` | — | several documents, one workspace (formats may be mixed): each file a group in the sidebar, the stack and the overview ([Several files](/guide/files)) |
| `compare` | `{ before: ApiInput; after: ApiInput; labels?: [string, string] }`, `{ before: ApiFile[]; after: ApiFile[]; labels?; pairs?: FilePairing }` or `{ before: FileSet; after: FileSet; labels?; pairs?; read?: { before?, after? }; limits? }` | — | two versions to compare, two lists of files (paired by id, then path, then base name; [`pairs`](/api/types#filepairing) to say otherwise), or two [file sets](/guide/files#file-sets) (paired by path); `labels` name them in the UI (commit ids, branch names…; default `before` and `after`): the modes, the sidebar, the overview's head, the side-by-side columns, the stack's title. The documents' own `info.version` is never used as a label |
| `layout` | `'side-by-side' \| 'inline'` | `'side-by-side'` | how changes are drawn |
| `filters` | [`DiffType`](/api/types#difftype)`[]` | all | severities counted and listed |
| `showUnchanged` | `boolean` | `false` | unchanged fields start unfolded in changes |
| `theme` | `'light' \| 'dark' \| 'system'` | `'system'` | color theme |
| `set` | [`FileSet`](/api/types#fileset-setfile-filereader) | — | every file of a folder at one version (paths, texts, content ids): its spec files shown, the files they use inline ([File sets](/guide/files#file-sets)); `compare` takes two sets as `{ before, after, labels }` |
| `read`, `limits` | [`FileReader`](/api/types#fileset-setfile-filereader), `{ maxFiles?, maxBytes?, maxDepth? }` | —, `DEFAULT_LIMITS` (200 files, 10,000,000 characters, 32 levels of references) | with `set`: reads the files its references need outside it ([Reading on demand](/guide/files#reading-on-demand)); how much a set (each side of two sets) may hold: a larger one fails with `too-large` |
| `worker` | `boolean \| 'auto' \| (() => Worker)` | `true` | own session: parse, compare and build the entries' lines in a Web Worker (`false`: on the page, in short tasks; a function makes the worker; `'auto'`: the page when the worker cannot start) |
| `hideSidebar` | `boolean` | `false` | layout axis: no outline beside the entries |
| `sidebarWidth` | `number` | `300` | the sidebar's width in px (180 to 640) until the reader resizes it: a handle on its right edge (a focusable `separator` with `aria-valuenow`) is dragged, or moved with ← → (Shift: more), Home and End; a double click goes back to this width. The reader's width is kept page-wide (localStorage, as the viewer style is) and wins on the next load; `setSidebarWidth` sets it from a host |
| `grouping` | `string` | the format's own | how the entries are grouped and ordered in the sidebar, the stacked pane and the overview's table, with the sidebar off too: OpenAPI `'path'` (default), `'tag'` or `'flat'`; AsyncAPI `'channel'` (default), `'kind'` or `'flat'`; GraphQL `'kind'` or `'flat'`; Protobuf `'service'` or `'flat'`. Kept across loads; the reader may change it in the sidebar's view options; `setGrouping`, `outline()`, `state().grouping` |
| `pane` | `'single' \| 'stacked'` | `'single'` | layout axis: one entry at a time, or every entry stacked |
| `stackMaxWidth` | `number \| string` | the whole width | the widest a stack's content is — its title, bars, open entries and their examples columns — centred in the pane: px or a CSS length (`'960px'`, `'70rem'`, `'90%'`); the stacked pane and a document's stack in the single pane |
| `exampleFormat` | `'json' \| 'yaml' \| 'json-yaml' \| 'yaml-json'` | the style's, else `'json-yaml'` | how examples show a JSON value, in blocks, tabs, the examples column and the stacked entries' columns: always JSON / YAML, or a JSON \| YAML toggle that starts on JSON / on YAML ([JSON or YAML](/guide/examples#json-or-yaml)) |
| `examples` | `'style' \| 'block' \| 'tab' \| 'sidebar'` | `'style'` | layout axis, the same in documentation and in a comparison ([Examples](/guide/examples)): `'style'` as the [viewer style](/guide/styling#viewer-style) says (unset there: `'sidebar'`); `'block'` beside or after each section; `'tab'` a Schema \| Example tab on each section; `'sidebar'` a column beside the entry — in the stacked pane a column in each open entry, sticky within it, with every example of the entry by section, the section being read marked (below 720 px: a block after each section). The column's Responses section shows one response: the one the lines show when they show one at a time (a pick in either goes to the other), else its own selector. In a comparison each changed example has Before \| After \| Diff ([The value diff](/guide/examples#the-value-diff)). `'panel'` is the deprecated earlier name of `'sidebar'`; an earlier `'inline'` is read as `'block'` |
| `hideChangesBar` | `boolean` | `false` | a comparison: no [changes bar](/api/components#changes-bar) above the open entry's lines — its status, a counter per change type that filters (as `setFilters`), the side-by-side / inline switch, previous / next change with the position, and the change list (closed at the start, opened by the status badge; resizable), the lines start right under the entry's title; `setChangesBar` |
| `disableWordDiff` | `boolean` | `false` | a comparison: a changed description shows the whole old and new text. Default: only its changed words are marked (removed struck; a replaced run in the changed colour, a lone addition or removal green or red; side by side each column its own text), a near-total rewrite stays whole ([Descriptions by words](/guide/changes#descriptions-by-words)); the changes bar's **By words** button (pressed by default) toggles it; `setWordDiff`, `state().wordDiff` |
| `changeMarks` | `'changed' \| 'added-removed'` | `'changed'` | a comparison: how a replaced value (a type, a bound, a description run) is coloured. `'changed'`: the old and new value in the changed colour (amber), the old one struck; a lone addition or removal stays green or red. `'added-removed'`: old red, new green ([Colours of a change](/guide/changes#colours-of-a-change)); `setChangeMarks`, `state().changeMarks` |
| `changePath` | `'none' \| 'tooltip' \| 'inline'` | `'tooltip'` | where each change of the change lists (the changes bar's, the overview's) is: its JSON path (a workspace: its address in the file that declares it) in the row's tooltip, also on the row from the entry (`'inline'`), or nowhere; `setChangePath` |
| `portal` | `HTMLElement \| ShadowRoot` | the shell's root node | where its dropdowns, menus and tooltips open (a shadow root the stylesheet is adopted in; see [In a shadow root](/guide/styling#in-a-shadow-root)) |
| `actions` | `EntryAction[] \| (c: EntryActionContext) => EntryAction[]` | | a host's buttons on each entry (Copy link, Open in…): `{ id, label, icon?: 'link' \| 'copy' \| 'external' \| 'more' }`, icons at the right end of the entry's title line and beside its bar in a stack, `label` their accessible name and tooltip; Tab reaches them, Enter or Space presses. The function form gets `{ entry, file?, mode, pointer, address }` (`address` `#/paths/~1orders/post`, in a workspace `orders#/paths/~1orders/post`). A press is the `action` event; the viewer does nothing else (no clipboard). `setActions` |
| `links` | [`LinkOptions`](/api/types#linkcontext-linkoptions) `{ target?, onClick?, rules?, disableSchemaLinks? }` | | links in descriptions ([Links in descriptions](/guide/lines#links-in-descriptions)): where external http(s) links open (default `'_blank'`, `rel="noopener noreferrer"`; relative links open in the page itself, whatever `target` says; a `#…` link never changes the page's route); `onClick` gets every click on one with `{ href, text, entry?, file?, origin, schema? }` (`href` as written, a relative path stays relative) and returns true when the host handled it (the browser then does nothing). `rules` turns text such as ticket ids into links (`[{ pattern: '\\bAV-(\\d+)\\b', href: 'https://tracker/issue/$1' }]`); schema names in code spans (`` `Pet` ``, `` `shop.v1.Order` ``) open their entry unless `disableSchemaLinks`. A link with a refused scheme is `#` and goes nowhere; `setLinks` |
| `routing` | `'hash' \| 'none' \| RouteAdapter` | `'hash'` | where the open entry, file and mode live: `location.hash`; nowhere (the host follows `navigate`); or the host's router, `{ read(): ViewerRoute; write(route, how: 'push' \| 'replace'): void; listen?(cb): () => void }` (see [Routing](/guide/displays#routing)) |
| `initial` | `ViewerRoute` | — | with `routing: 'none'`: where the first load starts (`{ entry?, file?, mode? }`), drawn without the overview first |
| `expand` | `'none' \| 'all' \| 'first'` | `'none'` | stacked: entries open at the start |
| `showSchemas` | `boolean \| undefined` | unset | list the schemas, types and Protobuf messages too (`true`), or only what a client calls (`false`: operations, rpcs, root fields, plus the document and files). Unset = the format's default: off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf. Hidden ones are left out of the sidebar, the stacks and the outline's search (a link, a route or `navigate` still opens them; in a comparison the operations keep their changes). A JSON Schema's definitions are its entries: always listed. The reader switches it with **Show schemas** in the sidebar's view options; `setShowSchemas`, `outline().showSchemas` |
| `showLinks` | `boolean` | `false` | a **Links** tab beside **Examples** in the examples column (the single pane's and each stacked entry's): an operation lists the schemas it uses, a schema the schemas it uses and the operations and schemas it is used in, each kind in its own section, and a click opens one ([Links](/guide/displays#links)); `setShowLinks` |
| `history` | [`HistoryProvider`](/api/types#history) | none | the host's versions of an entry or of the document: a **History** tab in the right sidebar (with examples in the lines, a column with History only; on the Overview, the document's history when the host returns it) and history mode, View or Diff of a version ([History](/guide/displays#history)); `setHistory`, `openHistory`, `closeHistory`, `state().history`, the `history` event. Here "history" is the provider's versions, not the browser's back / forward history |
| `disableKeys` | `boolean` | `false` | the viewer's [keys](#keys) off: every key left to the page |
| `hideCompactToolbar` | `boolean` | `false` | below 1200 px of the viewer's width, no compact bar above it (by default it is there, with the buttons that apply at its width): a host with its own header opens the drawer and the sheet with `openNav`, `openPanel` and `closeOverlays` ([Host header](#host-header)); `setCompactToolbar`. The attribute `hide-compact-toolbar` |
| `scroll` | `'style' \| 'preview' \| 'standard' \| 'none' \| { mode?, width?, markers?, zoom?, zoomControls? }` | `'style'` | the scrollbar of every pane of lines: a miniature of the lines with the changes highlighted (no ticks), or a thin bar with ticks for the changes (of the change types the `filters` keep) and the problems (hidden while the content fits), or none ([Scrolling and the scrollbar](/api/lines#scrolling-and-the-scrollbar)); `{ markers: false }` no ticks; `'style'`: the [viewer style's](/guide/styling#viewer-style) `scroll`, else `'preview'` |

## Viewer

| Member | Meaning |
| --- | --- |
| `session` | the session drawn |
| `controller` | the viewer's [controller](/api/controller): its open entry, mode, layout, filters, previous / next and the response shown. Components connected to it (`createExamples(el, { controller: viewer.controller })`, …) work with the viewer |
| `state(): ViewerState` | the reader's state: mode, open entry, pane, layout, filters, hide unchanged, theme (a copy; also the `state` event) |
| `info(): ViewerInfo \| undefined` | the document shown: title, version, format, its modes with their labels, change counts per type; `undefined` before a load |
| `setSource(input): Promise<void>` | show one document, several (`ApiFile[]`: one workspace) or a file set (`{ set, read?, limits? }`); in a shared session every shell on it reloads |
| `setCompare(before, after, labels?, { pairs? }?): Promise<void>` | compare two versions, or two lists of files (`ApiFile[]`); `setCompare({ before, after, labels?, pairs?, read?, limits? })` compares two file sets |
| `navigate({ entry?, mode?, file? })` | open an entry (its id; `undefined` for the overview) and/or switch `'diff' \| 'before' \| 'after'`. A workspace: `entry` an entry key (`petstore:GET /pets`), or `file` with the entry's id in it; `file` alone opens that file's own overview |
| `setPane('single' \| 'stacked')` | one entry at a time, or every entry stacked |
| `setSidebar(on)` | show or hide the outline |
| `setGrouping(grouping)` | how the entries are grouped and ordered (see `grouping`): the sidebar, the stack (drawn again) and the overview's table follow |
| `setShowSchemas(show)` | schemas and types listed (`true`) or left out (`false`); see `showSchemas`: the sidebar, the stack and the overview's table follow |
| `setShowLinks(show)` | the Links tab: see `showLinks`; changed in place |
| `setHistory(history)` | set or unset the history provider; in history mode the document loaded is put back first |
| `openHistory(route): Promise<boolean>` | history mode: show a version (`{ version }`), compare one with the current version (`{ from }`) or two versions (`{ from, version }`, `from` the before side). Resolves `true` once shown (`false`: replaced by a newer call or a host load, or failed: `state().history.status` is `'error'`). The same route again does nothing; a route in error is read again; View of the version marked `current` leaves history mode |
| `closeHistory(): Promise<void>` | leave history mode: the document loaded before comes back at the entry, mode, opened rows and position the reader had |
| `outline(): ViewerOutline \| undefined` | the outline of the mode shown as the stack and the sidebar group it: `{ mode, grouping, showSchemas, groups, entries }` (`grouping` the outline's grouping in use: `'flat'` or one the format does not have is its first), for a host's own table of contents |
| `setStackMaxWidth(width)` | the stacks' largest content width (px or a CSS length; `undefined`: the whole width) |
| `setSidebarWidth(px)` | the sidebar's width (clamped to 180–640; not kept as the reader's) |
| `setExamples(examples)` | where examples go: `'style'`, `'block'`, `'tab'` or `'sidebar'` (`state().examples`) |
| `setLayout('side-by-side' \| 'inline')` | switch the layout of changes |
| `setFilters(types)` | severities counted and listed; the same setting as the severities of the sidebar's filter dialog (all types: none checked); the changes bar's counters set it too |
| `setActions(actions)` | other buttons on each entry (see `actions`) |
| `setWordDiff(on)` | changed descriptions by words, or whole (see `disableWordDiff`) |
| `setChangeMarks(marks)` | how a replaced value is coloured (see `changeMarks`) |
| `setChangePath(display)` | where each change of the change lists is: `'none'`, `'tooltip'`, `'inline'` (see `changePath`) |
| `setLinks(links)` | other link options (see `links`): the open descriptions are drawn again with the new rules |
| `setChangesBar(on)` | the changes bar above an entry's lines in a comparison: shown, or left out of the layout (`state().changesBar`) |
| `setShowUnchanged(show)` | unchanged fields shown (`true`) or folded |
| `setTheme(theme)` | `'light'`, `'dark'` or `'system'` |
| `setCompactToolbar(on)` | the compact bar below 1200 px shown (`true`) or left out (`false`; see `hideCompactToolbar`), changed in place |
| `openNav({ search? }?): boolean` | open the entries: below 900 px the drawer (`search: true`: in search mode, its field focused); at 900–1199 px a sidebar folded to a rail expands; with `search` a docked sidebar's search field takes the focus. Returns whether something opened or took the focus (`false` with the sidebar off, or nothing to do) |
| `openPanel(tab?): boolean` | below 1200 px open the examples sheet (the side sheet, or the phone's bottom sheet) on a tab, `'examples'`, `'links'` or `'history'`; at 1200 px and wider only that tab of the docked column is shown. Returns whether the sheet opened (`false` with nothing to show, as on the overview) |
| `closeOverlays(): boolean` | close the drawer and the sheet (the phone's sheet goes back to its peek); returns whether something closed. The focus goes back where it was before the overlay opened |
| `setScroll(scroll)` | the panes' scrollbar: `'preview'`, `'standard'`, `'none'` (or an object with its width, and the preview's `zoom` and `zoomControls`), `'style'` to follow the viewer style again; the position stays (`state().scroll`: the mode drawn, also after a style change) |
| `nextChange(dir = 1)` | go to the next (`1`) or previous (`-1`) change of the open entry's change list, revealed at its line (where it stopped: `stats().change`; its `total` is the number of changes listed) |
| `revealChange(entry, change, { usage? }): Promise<boolean>` | a comparison: open an entry at one of its changes — its line scrolls into view and is highlighted, what hides it opens first (a closed parent, an option or a response not chosen, a part not laid out); `change` is a `ChangeGroup` of the entry's change list (`session.changes`, the entry head's; `usage`: which of its usages) or a merged document pointer; switches to the changes when a version is shown; resolves whether a line was shown. `nextChange` goes on from it |
| `expandAll()` / `collapseAll()` | open or close every line of the open entry (or every entry of the stack) |
| `stats(): ViewerStats` | timings and sizes of the last load and the open entry, the change position |
| `on(event, callback): () => void` | listen; returns the function that stops listening |
| `destroy()` | remove the viewer and its listeners (and its own session with its worker) |

A failed load or draw does not throw: the viewer shows the message and emits `error`.

## Events

| Event | Payload | When |
| --- | --- | --- |
| `ready` | `{ format: FormatId }` | a document or comparison finished loading |
| `navigate` | `{ entry?: string; mode: Mode; file?: string; history?: HistoryRoute; cause: 'user' \| 'api' \| 'load'; how: 'push' \| 'replace' }` | an entry or mode was opened (from the UI, the router or `navigate`); a workspace: `file` the entry's file, or the file whose overview is shown. `cause`: the reader, the host's `navigate()` (so a host can ignore its own echo), or where a load landed; `how`: `push` when the route changed, `replace` when it did not (a load always replaces) |
| `state` | `ViewerState` | the state changed: navigation, a load, any setter, the system theme (with `theme: 'system'`) |
| `error` | `{ kind: string; message: string }` | loading, comparing or drawing failed (`kind`: `parse`, `unsupported`, `compare`, `worker`, `slice`, `lines`, `load`) |
| `history` | `{ state: HistoryState \| undefined; cause: 'user' \| 'api' \| 'load' }` | history mode started, changed (loading, shown, failed) or ended (`state` undefined): `cause` the reader (the tab, the bar), the host's call, or a host load that ended it. History loads emit this, not `ready` |
| `stats` | `ViewerStats` | the stats changed (an entry opened, its lines arrived, `n` / `p`) |
| `action` | `EntryActionContext & { id; anchor }` | one of the `actions` was pressed: on which entry (`entry`, `file?`, `mode`, `pointer`, `address`), its `id`, and the button (`anchor`, to place a popover or a toast by it) |
| `entryInView` | `{ entry: string \| undefined; file?: string; mode: Mode }` | the stacked pane: the entry at the top of the view changed, as the reader scrolls (or an entry was revealed, or the lines above moved); a document's Info, Servers… stand for the document entry, `undefined` above the first entry. Not a navigation: the route and `state().entry` stay (a host that wants its URL to follow writes it with replace) |
| `link` | `LinkContext` `{ href, text, entry?, file?, origin, schema? }` | a link in a description was clicked (before `links.onClick`); `entry` the entry it belongs to (none in an overview), `file` its file in a workspace; `origin` `'text'` (written by the author), `'rule'` (made by a link rule) or `'schema'` (a schema link: `schema` `{ entry, file? }` the entry it opens, which the viewer then opens unless `onClick` returned true) |
| `copyPath` | `{ group: ChangeGroup; path: string }` | `c` on a change of the changes bar's list: where the change is (its JSON path, in a workspace its address), copied where the page may write the clipboard; a frame without clipboard access copies `path` itself (`av-copy-path` on the element) |

```ts
const viewer = createViewer(el, { source: { url: '/openapi.yaml' } })
viewer.on('ready', ({ format }) => console.log('loaded', format))
viewer.on('navigate', ({ entry }) => history.replaceState(null, '', `?entry=${entry ?? ''}`))
viewer.on('error', ({ kind, message }) => console.error(kind, message))
```

## ViewerStats

| Field | Meaning |
| --- | --- |
| `format` | the loaded format |
| `rows` | lines of the open entry received so far (all of them once its lines have all arrived) |
| `dom` | DOM nodes inside the viewer |
| `convertMs`, `compareMs`, `indexMs`, `hydrateMs` | load timings |
| `diffs`, `marks`, `unresolved` | comparison sizes |
| `firstLinesMs` | time from opening the entry to its first lines |
| `buildMs` | time from opening the entry to its last lines |
| `change` | `{ position, total }`: the change `n` / `p` (or `nextChange`) stopped at in the open entry, 1-based (`total: 0`: no changes); `undefined` before |

## ViewerState

| Field | Type | Meaning |
| --- | --- | --- |
| `mode` | `'diff' \| 'before' \| 'after'` | the changes, or the documentation of one version (`'after'` for one document) |
| `entry` | `string \| undefined` | the open (single) or revealed (stacked) entry; `undefined`: the overview. A workspace: an entry key |
| `file?` | `string` | a workspace: the open entry's file |
| `pane`, `layout`, `sidebar`, `examples` | | the layout axes (`examples` as set: `'style'` included) and the layout of changes |
| `appliedLayout` | `'side-by-side' \| 'inline'` | the layout of changes as drawn: `layout`, except below 640 px of the viewer's width (always inline) and at 640–899 px (inline until Side by side is picked there) |
| `overlay` | `'none' \| 'nav' \| 'search' \| 'panel'` | below 1200 px: what is open over the viewer, the drawer (in search mode), the examples sheet, or nothing (a docked sidebar or column and the phone sheet's peek are `'none'`) |
| `scroll` | `'preview' \| 'standard' \| 'none'` | the panes' scrollbar as drawn (the option, else the style's, else `'preview'`) |
| `sidebarWidth` | `number` | the sidebar's width, px |
| `changesBar` | `boolean` | the changes bar shown above an entry's lines in a comparison |
| `grouping` | `string` | the grouping chosen (`grouping`, `setGrouping`, the sidebar's view options): `'tag'`, `'path'`, `'kind'`, `'channel'`, `'service'`, `'flat'` |
| `filters` | [`DiffType`](/api/types#difftype)`[]` | the change types listed, in severity order |
| `showUnchanged` | `boolean` | unchanged fields shown |
| `theme` | `'light' \| 'dark' \| 'system'` | as set |
| `appliedTheme` | `'light' \| 'dark'` | as drawn (`'system'` resolved) |
| `history?` | [`HistoryState`](/api/types#history) | history mode: the version shown or the two compared, its status; absent outside it |

## ViewerInfo

| Field | Type | Meaning |
| --- | --- | --- |
| `format` | [`FormatId`](/api/types#formatid) | the format |
| `title`, `version?`, `specVersion?` | `string` | of the version shown (in `'before'` mode: the before document's); `version` is the document's own `info.version`, metadata the viewer does not show as a version label |
| `diff` | `boolean` | a comparison |
| `labels` | `[string, string]` | the versions' labels: `compare.labels` as given, else `['before', 'after']` |
| `modes` | `{ mode, label }[]` | `diff` ("Changes"), `before` and `after` (their labels) for a comparison; `after` alone for one document |
| `counts?` | `Record<DiffType, number>` | a comparison: changes per type over the whole document, each change once (a change in a shared or recursive type reported at many usages counts once; in [`DIFF_TYPES`](/api/types#difftype) order; the same in every mode). A workspace: over every file, a change of a file other files use counted once |
| `files?` | [`FileInfo`](/api/types#fileinfo)`[]` | a workspace: its files (a comparison: its pairs); `title` then says how many, `format` is the first file's |

## Build your own bar

Everything a toolbar shows comes from `info()` and `state()`, and follows the `state` event; every control is one call. The portal's [demo](/demo) has one, written this way: `docs/.vitepress/theme/demo/toolbar.ts` (the modes, Expand all / Collapse, the Style popup with show unchanged and the style bar, the theme), with the demo's own example picker and layout (Sidebar, Stacked, Embedded with an entry picker on `session.outline()`) in `docs/.vitepress/theme/demo/demo.ts` and `docs/.vitepress/theme/demo/statusbar.ts` (the stats line and the keys).

```ts
import { createViewer, DIFF_LABEL, DIFF_TYPES } from 'api-doc-viewer'

const viewer = createViewer(el, { compare: { before, after, labels: ['v1', 'v2'] } })

function render() {
  const s = viewer.state()
  const info = viewer.info()
  title.textContent = info ? `${info.title}${info.diff ? ` ${info.labels[0]} → ${info.labels[1]}` : ''}` : ''
  modes.innerHTML = (info?.diff ? info.modes : [])
    .map((m) => `<button data-mode="${m.mode}" aria-pressed="${m.mode === s.mode}">${m.label}</button>`)
    .join('')
  chips.innerHTML = info?.counts && s.mode === 'diff'
    ? DIFF_TYPES.map((t) => `<button data-type="${t}" aria-pressed="${s.filters.includes(t)}">${DIFF_LABEL[t]} ${info.counts![t]}</button>`).join('')
    : ''
}
viewer.on('state', render)
modes.onclick = (e) => {
  const m = (e.target as HTMLElement).dataset.mode
  if (m) viewer.navigate({ mode: m as 'diff' | 'before' | 'after' })
}
// and so on: setPane, setLayout, setFilters, setShowUnchanged, expandAll / collapseAll, setTheme, setScroll;
// the viewer style: readStyle / writeStyle / onStyle (/guide/styling)
viewer.on('stats', (st) => (status.textContent = `${st.rows} lines${st.change ? ` · change ${st.change.position}/${st.change.total}` : ''}`))
```

## Host header

Below 1200 px the viewer draws a compact bar with the buttons of its drawer and its sheet. A host with a header of its own shows one bar: it leaves the viewer's out and calls the viewer from its buttons, keeping their `aria-expanded` in sync with `state().overlay`.

```ts
const viewer = createViewer(host, { source, hideCompactToolbar: true })
menuButton.onclick = () => viewer.openNav()
searchButton.onclick = () => viewer.openNav({ search: true })
panelButton.onclick = () => viewer.openPanel('examples')
viewer.on('state', (s) => {
  menuButton.setAttribute('aria-expanded', String(s.overlay === 'nav' || s.overlay === 'search'))
  panelButton.setAttribute('aria-expanded', String(s.overlay === 'panel'))
})
```

`setCompactToolbar(true)` shows the viewer's bar again. The [embed](/api/embed) has no compact bar, drawer or sheet.

## DOM

Every pane scrolls with the component's own scroller (`.lb-sc` > `.lb-vp` viewport and `.lb-mm` scrollbar, `.lb-mm-preview` or `.lb-mm-standard`; no native scrollbar): the entry pane, the stack, the outline, the change list, the overview and the examples column. The root gets `av-root`, `av-diff` (changes shown), `av-inline`, and per layout axis `av-stacked` (stacked pane), `av-sidebar-off` (single pane without sidebar), `av-sidebar-on` (stacked pane with sidebar), `av-ex-panel` (the single pane's examples column, `aside.av-expane`). In the stacked pane an open entry with examples gets `av-stk-x` and its column `aside.av-stk-ex` (an [examples block](/api/components#examples) inside), placed by a transform. The outline is `aside.av-outline` (the [sidebar component](/api/components#sidebar)). The overview is `.av-overview`: its endpoints table `.av-ovt` (`av-ovt-diff` in a comparison; `data-facts="1"` once the descriptions are drawn) is a `role="treegrid"` viewport of rows `.av-ovt-row`: the document's head `.av-ovt-head` (`.av-ov`), the column headers `.av-ovt-cols` (`role="columnheader"` with `aria-sort`; the sortable ones hold a `button.av-ovt-sort[data-sort]`; a copy, `.av-ovt-sticky`, stays at the top of the view once they scroll away), folders `.av-ovt-group`, entries `.av-ovt-entry` (`.av-ovt-docrow` the document's own entry, `.av-ovt-open` opened, `.av-ovt-dep` deprecated; `a.av-ovt-name[data-entry]`, the open button `.av-ovt-x`, `.av-ovt-path` with `.av-ovt-param`, `.av-ovt-d`, `.av-ovt-ch`), and under an opened entry `.av-ovt-descrow` and `.av-ovt-change` rows.

## Keys

Scrolling keys (arrows, Page Up / Down, Space, Home / End) act in the pane that has the focus. The viewer's own keys act only where the focus is in the viewer: in the entry pane `n` / `p` next and previous change, `e` / `E` expand and collapse all (also on a bar of the stacked pane); in the changes bar's change list Enter or Space shows the focused change at its line and `c` copies where it is (its path or address; also the viewer's `copyPath` event); in the overview's table ↑ ↓, Page Up / Down, Home / End move, → opens an entry (its changes or its description), ← closes it or goes back to its entry, Enter opens the entry or shows the change, Space opens or closes; on its header row ← → choose a column and Enter or Space sorts by it; anywhere in the viewer `/` (or Ctrl/⌘ F) focuses the search (the entries and, from two characters on, the content: Enter / Shift + Enter in it open the next / previous match). Enter / Space open or close the focused line. `disableKeys: true` turns off `n`, `p`, `e`, `E`, `/` and Ctrl/⌘ F (a host that binds them itself calls `nextChange`, `expandAll`, `collapseAll`). The viewer shows no hint for them: that is the host's (the demo's status bar lists them).
