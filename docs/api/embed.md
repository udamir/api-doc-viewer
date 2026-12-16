# createEmbed

```ts
function createEmbed(host: HTMLElement, options: EmbedOptions): Embed
```

The embedded shell: the lines of what one JSON pointer addresses, with no outline or entry head. Mode, layout and theme come from the options.

| Option | Type | Default | Meaning |
| --- | --- | --- | --- |
| `pointer` | `string` | — | `''` or `#`: the whole document, stacked; an entry's pointer; any node's pointer. A workspace of several files: an address (`petstore#/paths/~1pets/get`; `petstore#` that file stacked; `#` every file stacked, each after a band with its name) |
| `session` | [`Session`](/api/session) | — | a shared session (else its own, from `source` / `compare`, destroyed with the embed) |
| `source`, `files`, `compare`, `set`, `limits`, `worker` | | | as [`createViewer`](/api/) |
| `entry`, `read` | `string`, [`FileReader`](/api/types#fileset-setfile-filereader) | — | one file of a split spec by its path, its references read on demand: only what the pointer's entry needs is read ([Reading on demand](/guide/files#reading-on-demand)); `read` with `set`: the files its references need outside the set |
| `mode` | `'diff' \| 'before' \| 'after'` | `'diff'` for a comparison | changes, or one side's documentation |
| `layout` | `'side-by-side' \| 'inline'` | `'side-by-side'` | how changes are drawn; below 640 px of the embed's width always inline, and at 640–899 px inline unless `setLayout('side-by-side')` is called there |
| `portal` | `HTMLElement \| ShadowRoot` | the shell's root node | where its dropdowns, menus and tooltips open (a shadow root the stylesheet is adopted in; see [In a shadow root](/guide/styling#in-a-shadow-root)) |
| `actions` | `EntryAction[] \| (c) => EntryAction[]` | | a host's buttons on the entry's title line, and beside each bar of a whole document's stack, as the viewer's [`actions`](/api/#vieweroptions); a press is the `action` event; `setActions` |
| `disableWordDiff` | `boolean` | `false` | a comparison's changed descriptions whole instead of by words, as the viewer's [`disableWordDiff`](/api/#vieweroptions); `setWordDiff` |
| `changeMarks` | `'changed' \| 'added-removed'` | `'changed'` | how a replaced value is coloured, as the viewer's [`changeMarks`](/api/#vieweroptions); `setChangeMarks` |
| `links` | `{ target?, onClick?, rules?, disableSchemaLinks? }` | | links in descriptions, as the viewer's [`links`](/api/#vieweroptions); a schema link does not navigate, it emits `link` with `kind: 'type'`; `setLinks` |
| `theme` | `'light' \| 'dark' \| 'system'` | `'system'` | |
| `showUnchanged` | `boolean` | `false` | unchanged lines shown, not behind folds |
| `exampleFormat` | `'json' \| 'yaml' \| 'json-yaml' \| 'yaml-json'` | the style's, else `'json-yaml'` | how examples show a JSON value: always JSON / YAML, or a JSON \| YAML toggle that starts on JSON / on YAML ([JSON or YAML](/guide/examples#json-or-yaml)) |
| `examples` | `'style' \| 'block' \| 'tab' \| 'sidebar'` | `'style'` | where examples go, the same in documentation and in a comparison ([Examples](/guide/examples)): `'style'` as the [viewer style](/guide/styling#viewer-style) says (unset there: `'block'`); `'block'` beside or after each section; `'tab'` a Schema \| Example tab on each section; `'sidebar'` a column beside the lines (a comparison: Before \| After \| Diff per changed example) whose Responses section follows the response the lines show. The whole document (`pointer: '#'`) or a Protobuf file with `'sidebar'`: a column in each open entry, **fixed at the top of its entry** — it scrolls away with the entry instead of following the view as the viewer's stacked pane does. `'panel'` is the deprecated earlier name of `'sidebar'`; an earlier `'inline'` is read as `'block'` |
| `expand`, `showSchemas` | | | the whole document's stack |
| `showLinks` | `boolean` | `false` | the Links tab beside the examples column, as the viewer's ([`showLinks`](/api/#vieweroptions)); a Links item clicked is a `link` event of kind `'usage'`; `setShowLinks` |
| `scroll` | `'style' \| 'standard' \| 'preview' \| 'none' \| { mode?, width?, markers?, zoom?, zoomControls? }` | `'style'` | the scrollbar: a thin bar with ticks for the changes and problems (hidden while the lines fit), a preview of the lines (no ticks), or none ([Scrolling and the scrollbar](/api/lines#scrolling-and-the-scrollbar)); `'style'`: the [viewer style's](/guide/styling#viewer-style) `scroll`, else `'standard'`; `setScroll` changes it |
| `height` | `'auto' \| 'fill'` | `'auto'` | `'auto'`: as tall as the lines up to `maxHeight`, then they scroll (fits a page's flow and any auto-height parent); `'fill'`: fills the host, which must give it a height; `setSize` changes it |
| `maxHeight` | `number \| string` | `'80vh'` | `'auto'`: the largest height, px or a CSS length (`'none'`: no limit) |
| `stackMaxWidth` | `number \| string` | the whole width | the whole document's stack (`pointer: '#'`): the widest its content is, centred (px or a CSS length) |

| Member | Meaning |
| --- | --- |
| `session`, `resolution` | the session; what the pointer resolved to |
| `setPointer(pointer): Promise<Resolution \| undefined>` | show another pointer (`kind: 'missing'` when it addresses nothing; `undefined` before a load, when resolving failed, or when a newer pointer replaced it) |
| `setMode(mode)`, `setLayout(layout)`, `setTheme(theme)`, `setScroll(scroll)`, `setWordDiff(on)`, `setChangeMarks(marks)` | |
| `setActions(actions)` | other buttons on the entry |
| `setLinks(links)` | other link options (see `links`) |
| `setShowLinks(show)` | the Links tab, changed in place |
| `setHistory(history)` | set or unset the history provider (option `history`, as the viewer's [`history`](/api/#vieweroptions)): the examples panel gets **Examples \| History** (with examples in the lines, a panel with History only); in history mode the document loaded is put back first |
| `openHistory(route): Promise<boolean>`, `closeHistory(): Promise<void>` | history mode, as the viewer's: the pointer is shown at that version (View) or compared (Diff), with the history bar above the lines; a pointer the version lacks reads "Not in v1.4.0." |
| `historyState` | history mode's [`HistoryState`](/api/types#history) (`undefined`: the document loaded) |
| `setSize({ height?, maxHeight? })` | another height: the lines, the position and what is open stay, and nothing is loaded again; what is left out keeps its value |
| `expandAll()`, `collapseAll()` | |
| `on(event, cb)` | `ready` `{ resolution }`, `link` `{ kind, pointer, entry, text, file?, href?, section? }`: `kind: 'type'` a type name that is an entry, or a schema link in a description (`pointer` and `entry` the entry it names; a workspace: `pointer` an address, `entry` an entry key; a definition of another file, drawn as `common.Pet`, links to that file), `kind: 'description'` a link in a description (`href` as written; `pointer` and `entry` the entry it belongs to), `kind: 'usage'` an item of the Links tab (`pointer` and `entry` the entry it names, `text` its name, `section` its section: `'uses'`, `'usedInOperations'` or `'usedInSchemas'`), `action` `{ id, anchor, entry, file?, mode, pointer, address }`, `error` `{ kind, message }` (`missing` for a pointer that addresses nothing), `history` `{ state, cause }` (history mode started, changed or ended) |
| `destroy()` | |

In history mode the embed draws View as `after` and Diff as `diff`, whatever its `mode` (a `setMode` there applies to the version shown, and the embed's own mode comes back on exit), and its draws emit `history`, not `ready` (nor the element's `av-ready`). An embed of one file of a split spec (`entry` with `read`) compares a version with the current one only when the provider's list marks a version `current`. `destroy()` in history mode puts the document loaded back into a session the embed does not own.

The embed scrolls itself: by default it is as tall as its lines up to `maxHeight` and scrolls past it; with `height: 'fill'` its host gives it a height. Either way the lines are drawn as they come into view (see [Scrolling and the scrollbar](/api/lines#scrolling-and-the-scrollbar)). DOM: the host gets `av-root av-embed` (`av-embed-auto` with `height: 'auto'`, `av-diff`, `av-inline`); the lines are in `.av-embed-in`; a message (nothing at the pointer, an error) is `.av-embed-msg`. A type name that is an entry of the document (a schema, a GraphQL type, a message) gets `av-link` on hover and emits `link` on click.

The embed adapts to its own width as the viewer does ([Narrow screens and touch](/guide/displays#narrow-screens-and-touch)), but it has no compact bar, drawer or sheet: `hideCompactToolbar`, `setCompactToolbar`, `openNav`, `openPanel`, `closeOverlays` and `state().overlay` do not apply (`<api-viewer pointer>` ignores `hide-compact-toolbar`). Below 900 px an examples column (`examples: 'sidebar'`) moves under the lines, up to `60vh` high and scrolling on its own; at 900–1199 px it is narrower.

## Pointers

A pointer is an RFC 6901 JSON pointer into the **normalized document** — the document as the viewer reads it, after conversion: `''`, `#`, `/a/b` and `#/a/b` (percent-decoded) are accepted.

| Format | Normalized document | Entries | Nodes |
| --- | --- | --- | --- |
| OpenAPI 3.x | the document | `#/paths/~1pets/get`, `#/webhooks/newPet/post`, `#/components/schemas/Pet`, `#/info` (the document entry) | `#/components/schemas/Pet/properties/name`, `#/paths/~1pets/get/responses/200/content/application~1json/schema` |
| AsyncAPI 2.x / 3.0 | the document | `#/operations/sendLight` (3.0), `#/channels/light/publish` (2.x), `#/components/messages/Light`, `#/components/schemas/Light` | `#/components/messages/Light/payload`, `#/components/schemas/Light/properties/lumens` |
| GraphQL SDL | GraphApi (gqlapi) | `#/queries/books`, `#/mutations/addBook`, `#/components/objects/Book` (`interfaces`, `inputObjects`, `enums`, `unions`, `scalars`, `directives`) | `#/components/objects/Book/methods/author`, `#/queries/books/args/genre` |
| Protocol Buffers | ProtoApi (protoapi) | `#/services/shop.v1.Shop/methods/GetOrder`, `#/components/messages/shop.v1.Order`, `#/components/enums/shop.v1.Status`, `#/files/shop~1v1~1shop.proto` | `#/components/messages/shop.v1.Order/properties/items` |
| JSON Schema | the schema | `#/$defs/Order` (or `definitions`) | `#/$defs/Order/properties/lines`, `#/properties/id` |

Resolution: `''` is the whole document; a pointer equal to an entry's is that entry; any other object, array or boolean schema at the pointer is a node, drawn as a type (its label, its members one step in). In `diff` mode the pointer is looked up in the new version first, then in the old one (a removed entry or node); the node is drawn from the merged document. A node has no change list of its own.
