# Controller and entry view

The parts of a viewer — the sidebar, the changes bar, an entry's lines, the examples — work together through a
**controller**: the state they share, without any DOM. Connect each component to one and lay them out yourself
([Custom shells](/guide/custom-shell)); the built-in [`createViewer`](/api/) runs on one too (`viewer.controller`).

## createController

```ts
function createController(session: Session, options?: ControllerOptions): Controller
```

It follows the session's loads (each load starts where `start` says) and holds the reader's state. Destroying it
leaves the session as it is; the components connected stop following it.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `layout` | `'side-by-side' \| 'inline'` | `'side-by-side'` | how a comparison's lines are drawn |
| `disableWordDiff` | `boolean` | `false` | a comparison's changed descriptions whole instead of by words ([Descriptions by words](/guide/changes#descriptions-by-words)) |
| `changeMarks` | `'changed' \| 'added-removed'` | `'changed'` | how a replaced value is coloured ([Colours of a change](/guide/changes#colours-of-a-change)) |
| `filters` | [`DiffType`](/api/types#difftype)`[]` | every type | the change types kept |
| `showUnchanged` | `boolean` | `false` | unchanged fields start unfolded |
| `theme` | `'light' \| 'dark' \| 'system'` | `'system'` | the components' theme |
| `entry` | `string` | none | the entry open at the first load |
| `mode` | `'diff' \| 'before' \| 'after'` | `'diff'` for a comparison | the mode of the first load |
| `history` | [`HistoryProvider`](/api/types#history) | none | the host's versions of an entry or of the document: the examples block's History tab and history mode, as the viewer's [`history`](/api/#vieweroptions) |
| `start` | `(info) => { mode?, entry? }` | | where each load starts (default: `mode` and `entry` at the first load, then what was open, when the new document has it) |

| Member | Meaning |
| --- | --- |
| `session`, `info` | the session, the load drawn (`undefined` before the first) |
| `state(): ControllerState` | the state (a copy; also the `state` event) |
| `navigate({ entry?, mode?, file? })` | open an entry (`entry: undefined`: none) and / or switch the mode; what is not given stays. A workspace of several files: `file` without an entry shows that file's overview |
| `setLayout(layout)` | side by side or inline |
| `setWordDiff(on)` | changed descriptions by words, or whole (the `wordDiff` event; the same value does nothing) |
| `setChangeMarks(marks)` | how a replaced value is coloured (the `changeMarks` event; the same value does nothing) |
| `setFilters(types)` | the change types kept: the lines (a changed line of a type filtered out leaves with its lines), their scrollbar's ticks, previous / next, the changes bar's list and the sidebar's severity filter and marks |
| `setShowUnchanged(show)`, `setTheme(theme)` | |
| `nextChange(dir?)` | the next (1) or previous (-1) change of the open entry's change list (of the types kept, in the list's order), revealed at its line as a click on the list does; returns `{ position, total }` (undefined: no lines) |
| `revealChange(entry, change, { usage? })` | a comparison: open the entry at a change (a `ChangeGroup` of its list, or a merged pointer); what hides its line opens, the line is scrolled into view and highlighted. Needs an entry view on the controller. Resolves whether a line was shown (`false` too when a reload or `destroy()` comes first; it never rejects) |
| `reveal(entry, pointer)` | open the entry at a document pointer, in the mode shown (documentation or changes): what hides its line opens, the line is scrolled into view and highlighted. Resolves whether a line was shown (never rejects) |
| `revealHit(hit, query?)` | open a [search](/api/session#search)'s hit at its line (showing a version: the one its text is in) and mark the query in the lines |
| `setHighlight(query)` | mark a text in every line drawn (`undefined`: none; the `highlight` event); the matches are drawn with the CSS Custom Highlight API as `::highlight(av-find)` |
| `pickResponse(status)` | show a response in the open entry's lines (a switch: its option picked); `false` when they have none of that status |
| `setHistory(history)` | set or unset the history provider; in history mode the document loaded is put back first |
| `openHistory(route): Promise<boolean>` | history mode: `{ version }` View, `{ from }` Diff with the current version, `{ from, version }` Diff of two; resolves `true` once shown. The same route again does nothing (one in error is read again); View of the version marked `current` leaves history mode; it waits for a host load in flight |
| `closeHistory(): Promise<void>` | leave history mode: the document loaded comes back at the reader's entry, mode and opened rows |
| `lines` | the open entry's `LinesView` (an entry view draws it), `undefined` when none |
| `on(event, cb)`, `destroy()` | |

```ts
interface ControllerState {
  mode: 'diff' | 'before' | 'after'
  entry: string | undefined                      // a workspace of several files: an entry key ('petstore:GET /pets')
  file?: string                                  // a workspace: the open entry's file, or the file whose overview is shown
  layout: 'side-by-side' | 'inline'           // the layout picked
  appliedLayout: 'side-by-side' | 'inline'    // the layout drawn: inline on a narrow viewer (the viewer limits it by its width)
  wordDiff: boolean                              // changed descriptions by words
  changeMarks: ChangeMarks                       // 'changed' | 'added-removed'
  view: 'docs' | 'side-by-side' | 'inline'       // how the lines are drawn: the applied layout in diff mode, else docs
  filters: DiffType[]                            // in severity order
  showUnchanged: boolean
  theme: 'light' | 'dark' | 'system'
  appliedTheme: 'light' | 'dark'
  change: { position: number; total: number } | undefined   // k / N (position 0: not stepped yet)
  responses: ResponsesState | undefined          // the open entry's responses as its lines show them
  history?: HistoryState                         // history mode: the version shown or the two compared
}
```

Events: `load` (the session's load, the state started again), `unload` (the session destroyed), `navigate`
`{ entry, mode, previous }`, `filters` `{ types }`, `layout` `{ layout }`, `wordDiff` `{ on }`, `changeMarks` `{ marks }`, `showUnchanged` `{ show }`, `theme`
`{ theme, applied, system }`, `changes` `{ entry, groups }` (the open entry's change list: with its lines, or from the
session when no entry view is connected), `position` (`{ position, total }`), `lines` `{ view }` (the open entry's
lines drawn or closed), `response` (`ResponsesState`), `history` `{ state, cause }` (history mode started, changed or
ended: `state` undefined; `cause` `'user'`, `'api'` or `'load'`), and `state` after any of them. History mode's loads
are `load` events too (the components draw the version from them); a host load ends history mode (a `history` event
with cause `'load'`) before its own `load`. `destroy()` in history mode puts the document loaded back into the session,
which outlives the controller.

## Components on a controller

Each component takes `controller` in its options and keeps working without one.

| Component | With `{ controller }` |
| --- | --- |
| [`createSidebar`](/api/components#sidebar) | `session` is not needed. Its mode is the controller's, the open entry is selected (its folders opened), a pick opens the entry; its severity filter is the controller's filters both ways (none checked: every type). Changed only and the statuses only narrow the sidebar |
| [`createChangesBar`](/api/components#changes-bar) | drawn from the open entry in a comparison (its status, counts, change list, the filters, the layout, `k / N`), hidden (`root.hidden`) otherwise; its counters call `setFilters`, its switch `setLayout`, ↑ ↓ `nextChange`, a change of its list `revealChange` |
| [`createExamples`](/api/components#examples) | `session` is not needed. Shows the open entry's examples in the mode shown; while the lines show one response at a time, its Responses section shows that response, and a response picked there is picked in the lines. Its theme follows the controller's unless `theme` is given |
| [`createEntryView`](#createentryview) | the open entry's lines |
| [`createHistoryBar`](#createhistorybar) | history mode's bar: shown in history mode only |

Mounted alone (not inside a viewer), each makes its host a root of its own (`av-root`, with the controller's theme).
A component can be destroyed and created again at any time: it starts from the controller's current state.

## createHistoryBar

```ts
function createHistoryBar(host: HTMLElement, options: { controller: Controller }): HistoryBar
```

The bar the viewer puts above the lines in history mode: a **History** chip, **View | Diff** (a radio group), the
version picker (in Diff the before and after pickers with the swap button between them), a status (a spinner while
loading, an error with Retry) and **Close** (back to the document loaded: the current version, or the comparison). Hidden (`root.hidden`) outside
history mode. `root`, `destroy()`. DOM classes in [Components](/api/components#history-bar).

## createEntryView

```ts
function createEntryView(host: HTMLElement, options: EntryViewOptions): EntryView
```

The open entry's lines, streamed from the session, as the controller says: its entry and mode, the layout, the
change-type filters, hide unchanged and the theme. A document entry is one stack (its parts, Info open, then every
entry of the API, grouped as the outline); a Protobuf file has what it declares stacked under its lines. Previous /
next and `revealChange` act on it, and the examples follow the response its lines show. No entry open: the host is
empty. The main viewer's single pane is one.

| Option | Meaning |
| --- | --- |
| `controller` | the controller (required) |
| `scroll` | the scrollbar beside the lines, as [`LinesViewOptions.scroll`](/api/lines#scrolling-and-the-scrollbar) (default: the viewer style's, else `'preview'`); its ticks mark the change types kept |
| `examples` | where examples go, in documentation and in a comparison ([Examples](/guide/examples)): `'style'` (default) as the [viewer style](/guide/styling#viewer-style) says (unset there: `'block'`), `'block'` beside or after each section, `'tab'` behind a Schema \| Example tab on each section, `'sidebar'` in the view's own panel beside the lines, `'external'` out of the lines with no panel (an examples block on the controller shows them: `createExamples(host, { controller })`); `'panel'` is the deprecated earlier name of `'sidebar'`; an earlier `'inline'` is read as `'block'` |
| `exampleFormat` | `'json'` / `'yaml'` (always, no toggle) or `'json-yaml'` / `'yaml-json'` (a JSON \| YAML toggle that starts on JSON / on YAML); default: the style's `exampleFormat`, else `'json-yaml'` ([JSON or YAML](/guide/examples#json-or-yaml)) |
| `height`, `maxHeight` | `'fill'` (default): it fills its host, which gives it a height; `'auto'`: as tall as its lines up to `maxHeight` |
| `showSchemas` | a document entry's stack lists the schemas, types and messages too, or only what a client calls (unset: the format's default, off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf; a JSON Schema's definitions always) |
| `grouping` | a document entry's stack is grouped as this outline grouping (default the outline's first) |

Members: `root` (the host), `lines` (the open entry's `LinesView`), `setScroll(scroll)`, `setExamples(examples)`,
`expandAll()`, `collapseAll()`, `on(event, cb)` — `lines` `{ entry, view }` once an entry's lines are drawn (or none),
`error` `{ message }` — and `destroy()`.

```ts
const controller = createController(session, { entry: 'GET /pets' })
const lines = createEntryView(main, { controller, examples: 'external' })
createExamples(side, { controller })
next.onclick = () => controller.nextChange(1)
```
