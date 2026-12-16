# Layouts and embedding

The package has two shells over one [session](/api/session): the **main viewer** (`createViewer`: sidebar, entries, examples column) and the **embed** (`createEmbed`: the lines of one JSON pointer, nothing else). Both read the same session, so several of them on a page parse the document once, in one worker.

Neither draws a toolbar or a status bar. The live components on these pages are the library's own, each made by the call shown above it with only the options that section is about; the [demo](/demo) adds the demo's bars (`docs/.vitepress/theme/demo/toolbar.ts`, `docs/.vitepress/theme/demo/statusbar.ts`), built on the viewer's public API: `state()`, `info()`, `stats()`, the `state` and `stats` events and the setters ([Build your own bar](/api/#build-your-own-bar)).

## Layout axes of the main viewer

Three independent options; any combination works, and each can change at run time.

| Axis | Option | Values | Method |
| --- | --- | --- | --- |
| Sidebar | `hideSidebar` | `false` (default) / `true` | `viewer.setSidebar(on)` |
| Pane | `pane` | `'single'` (default): one entry at a time; `'stacked'`: every entry a bar that opens in place, like a Swagger page | `viewer.setPane(pane)` |
| Examples | `examples` | `'style'` (default: as the viewer style says, else `'sidebar'`), `'sidebar'` in a column beside the entry (stacked: in each open entry), `'block'` beside or after each section, `'tab'` behind a Schema \| Example tab ([Examples](/guide/examples)) | `viewer.setExamples(x)` |

```ts
createViewer(el, { source, pane: 'stacked', examples: 'sidebar' })
```

The **sidebar** is a folder tree: on top a search field (`/` focuses it, Enter opens the first match, the arrows move through the tree) and beside it, as buttons of their own, in a comparison a filter button for Changed only, the statuses and the change types, and a `⋯` view options menu (Group by: Tags, Paths or Flat; AsyncAPI Kinds, Channels or Flat; GraphQL Kinds or Flat; Protocol Buffers Services or Flat — Flat lists the entries without folders, one list per file, the kinds in turn: endpoints, webhooks, schemas…; a section of one kind alone, such as a file of messages only, has no folder around it); its right edge is a handle that resizes it (drag it, or focus it and use the arrow keys; a double click goes back to the default; the width is kept page-wide; option `sidebarWidth`); then the tree: its first row is the **Overview** (an overview icon and, in a comparison, the document's own change mark; a click opens it), then folders with their counts and entries with their method or kind. A folder that only holds one sub-folder is one folder (`core/symbols`). Documentation starts with the first level of folders open, a comparison with the folders that hold changes open and with Changed only on; a closed folder with changes shows a dot in the colour of its most severe change; the open entry's folders open by themselves. The overview row opens the **overview**: the document's head and a table of its entries grouped as the sidebar groups them, each opening to its changes ([The overview](/guide/changes#the-overview)). The same component works on its own: [`createSidebar`](/api/components#sidebar).

A stack starts with the document's own sections — **Info** (open, with the file's band in a workspace and the change summary in a comparison), Servers, Security… — each a bar of its own, with no title or document bar above them; the sidebar's Overview row scrolls to Info, and expand / collapse all act on them like on any entry.

With the sidebar beside a stack, a click in the outline opens that entry in the stack and scrolls to it. In the single pane the examples column beside the entry shows its examples (its width is dragged on its inner edge, 260–720 px, kept page-wide). In the stacked pane **each open entry has its own examples column**, beside its lines (`min(40%, 360px)` wide): it stays at the top of the view while you read the entry and stops at the entry's top and bottom; it shows every example of the entry in the order of its sections — the request body's and each response's (a message's) — in sections, Request and Responses, each titled by its section (`Request`, `201 Created`; no media type unless the body has several, not "required", which the lines say); the Responses section shows one response — the one the lines show, or with the options list the one picked in the column's selector — the section you are reading named in its head, its examples' titles in the accent colour and scrolled into view; a click on an example (or its place) scrolls to that example's line in the entry. A column taller than the view scrolls on its own (the wheel scrolls it first, then the stack). Entries without examples have no column, and below 720 px of width the examples go into a block after each section. The viewer style's `examples: 'sidebar'` does the same. A comparison has the same columns: one **Before | After | Diff** control, beside JSON | YAML on the row under the column's heading, switches every changed example and opens on Diff, what changed inside its value ([The value diff](/guide/examples#the-value-diff)); added, removed and unchanged examples say so, without severity colours (examples are data). With `'block'` or `'tab'` the examples stay with their sections in both panes.

<LiveViewer example="docs-openapi" pane="stacked" height="520px" />

Every entry stacked, without the sidebar:

<LiveViewer example="docs-openapi" pane="stacked" hide-sidebar height="460px" />

One entry with the examples column:

<LiveViewer example="openapi" mode="changes" examples="sidebar" height="520px" />

The columns in each stacked entry need a stack at least 720 px wide, wider than this page's viewers (they show the examples in blocks): see them in the [demo](/demo) with the Stacked layout and Style → Examples: Sidebar.

Only the bars and lines in view are in the DOM, so a stack of thousands of operations scrolls like a short one. The stack scrolls as one pane, with one scrollbar over it. The preview draws the open entries' lines and each closed entry as one bar, its most severe change marked in the severity gutter; at the auto zoom the whole stack fits the bar (each bar up to 6 px tall); the standard bar ticks where each entry starts, the changes of the open entries at their lines, and a closed entry's most severe change over its bar.

## Embedding one operation, schema or field

`createEmbed` draws what a JSON pointer into the document addresses, with no outline or entry head:

- `''` or `#`: the whole document, stacked;
- an entry's pointer: an operation (`#/paths/~1pets/get`), a schema (`#/components/schemas/Pet`), a GraphQL type (`#/components/objects/Book`), an rpc (`#/services/shop.v1.Shop/methods/GetOrder`), a message;
- any other node: its subtree (`#/components/schemas/Pet/properties/category`, an inline response schema, a GraphQL field).

```ts
import { createEmbed } from 'api-doc-viewer'

const embed = createEmbed(el, { source: { url: '/specs/petstore.yaml' }, pointer: '#/paths/~1pets/post' })
embed.on('link', ({ pointer }) => embed.setPointer(pointer))
```

<LiveViewer example="docs-openapi" pointer="#/paths/~1pets/post" height="420px" />

The embed's examples go with each section by default (`'block'`, unless the viewer style says otherwise; [Examples](/guide/examples)). With `examples: 'sidebar'` it puts an operation's examples in a column beside its lines, in documentation and in a comparison (Before | After | Diff); its Responses section follows the response the lines show. Embedding the whole document (or a Protobuf file), each open entry's examples column is **fixed at the top of its entry**: it does not follow the reading line as the viewer's stacked pane does, it scrolls away with its entry (an embed is part of its page).

A type name in the lines that is an entry of the document (a schema, a type, a message) is a link: clicking it emits `link` with that entry's pointer; the page decides what to do. In a comparison (`mode: 'diff'`, the default for two versions) the pointer is looked up in the new version first and in the old one for what was removed. See [the pointers of each format](/api/embed#pointers).

<LiveViewer example="openapi" mode="changes" pointer="#/components/schemas/Pet" height="420px" />

### Height

An embed is as tall as its lines up to `maxHeight` (default `'80vh'`), then they scroll: it fits a page's flow. With `height: 'fill'` it fills its host, which gives it a height. `embed.setSize({ height?, maxHeight? })` changes either at run time (a panel resized, a page that grows the embed): the lines, the scroll position and what is open stay, nothing is loaded again. On the custom element the `height` and `max-height` attributes do the same.

```ts
const embed = createEmbed(el, { session, pointer: '#/paths/~1pets/get', maxHeight: 400 })
expandButton.onclick = () => embed.setSize({ maxHeight: 'none' })
```

## Narrow screens and touch

Both shells adapt to the width of their own host, not the window's: the shell's root is a CSS size container (`container: av / inline-size`), so a viewer in a 600 px column of a wide page lays itself out for 600 px. The root takes its width from its parent; in a shrink-to-fit parent (an inline-block, a `flex: none` item) give the host a width. Three fixed widths change the layout (they are not tokens):

| Host width | Main viewer |
| --- | --- |
| 1200 px and wider | as on a desktop: sidebar, entry and the examples column side by side |
| 900–1199 px | a **compact bar** above the viewer (the title and a panel button); the sidebar stays docked, and its rail button folds it to a column of method tokens; the examples column becomes a **side sheet** over the lines, opened from the bar |
| 640–899 px | the sidebar becomes a **drawer** opened by the bar's menu button (the search button opens it in search mode; `/` and Ctrl/⌘ F too); the examples stay in the **side sheet**, opened by the bar's panel button; a comparison is drawn **inline** by default (Side by side still applies when picked) |
| below 640 px | the examples sit in a **bottom sheet** that peeks 88 px high with its tabs (a tap or a drag opens it); comparisons are always inline, the changes bar is one compact row (status chip, previous / next, a menu with the counters and By words), and the overview shows its entries as cards |

The drawer and the sheets are modal inside the viewer: the rest of it is inert, Tab stays inside and Escape, a tap outside or the close button closes them. The layout picked (`state().layout`) is kept when the width draws another; `state().appliedLayout` is the layout drawn. Resizing keeps the open entry, its opened lines and the reading position.

```ts
viewer.on('state', (s) => layoutButton.setAttribute('aria-pressed', String(s.appliedLayout === 'side-by-side')))
```

A host with a header of its own can leave the compact bar out (`hideCompactToolbar: true`) and drive the drawer and the sheet from its buttons with `openNav()`, `openPanel()` and `closeOverlays()`, reading `state().overlay` ([Host header](/api/#host-header)).

On a touch screen (a coarse pointer) the rows, tabs, toggles and buttons are at least 44 px tall, change paths are shown on the row instead of in a tooltip, and the panes use the standard scrollbar instead of the preview (also below 900 px) and have no resize handles.

The **embed** has no compact bar, drawer or sheet. Below 900 px its examples panel moves under the lines (up to `60vh`, scrolling on its own) and a comparison is drawn inline by default; at 900–1199 px the panel beside the lines is narrower.

## Several shells, one session

```ts
import { createSession, createViewer, createEmbed } from 'api-doc-viewer'

const session = createSession({ url: '/specs/petstore.yaml' })
createViewer(document.getElementById('viewer')!, { session })
createEmbed(document.getElementById('pet')!, { session, pointer: '#/components/schemas/Pet' })
```

A shell given a session never destroys it; `session.destroy()` stops its worker. Loading another document into a shared session (`session.load`, or `setSource` on any viewer on it) reloads every shell on it.

## Hiding schemas

For OpenAPI, AsyncAPI and GraphQL the sidebar, the stacks and the overview keep by default only what a client calls (operations, webhooks, rpcs, root fields) plus the document and its files; schemas and types still show where they are used. Protobuf lists its messages and enums by default. `showSchemas` set to `true` or `false` applies to every format; left unset, each format keeps its default. A JSON Schema's definitions are its entries: always listed. The reader switches it with **Show schemas** in the sidebar's `⋯` menu (**Show messages** for Protobuf). With them hidden, a section of operations alone (Flat's Endpoints, AsyncAPI's Operations, GraphQL's Fields, Protobuf's RPCs) gives way to its entries at the top level, and a file of a workspace with nothing left is left out of the sidebar, the stack and the overview.

## Links

`showLinks: true` (attribute `show-links`, `setShowLinks()`) adds a tab beside Examples in the right sidebar: **Examples | Links N**.

Each kind of link has its own section, never mixed; a section head shows an arrow (→ the entry uses, ← the entry is used in), its title and its count.

- **An operation** (an OpenAPI operation or webhook, an AsyncAPI operation, a GraphQL root field, a gRPC rpc): **Uses schemas**, every schema it reaches, nested references included, each once, with the place of its first use (`Request body`, `Response 200`, `Item.price`). More than 12 are grouped by section.
- **A schema** (a type, a message, an enum): **Uses schemas** (the schemas it references directly, `Pet.owner`), **Used in operations** and **Used in schemas** (what references it directly, at the place inside the user), each with the number of places. An empty section reads `None.`
- **A file set**: links cross files; an item from another file carries its file name.
- **A comparison**: before and after list that version's links; changes lists both, with added and removed links marked, and each section head counts its own (`Used in operations 4 · 2 added`).

A long list has a filter; ↑ / ↓ move through it and Enter opens the item. A click opens the entry in the viewer; the embed emits `link` with `kind: 'usage'`. Links to schemas work with schemas hidden from the sidebar. The choice of tab is kept page-wide. There is no tab for a document or a file entry, where examples are in the lines (`examples: 'block'` or `'tab'`), or in a stack narrower than 720 px.

## History

A host that keeps earlier versions of its API (a repository's commits or tags) gives the viewer a `history` provider: `list` returns the versions of an entry or of the whole document, newest first, a page at a time, and `read` returns the whole document (or the files) at one version. The viewer then has a **History** tab in the right sidebar: **Examples | Links | History** (**Examples | History** without `showLinks`).

```ts
createViewer(el, {
  source: { url: '/openapi.yaml' },
  history: {
    list: async ({ target, cursor, limit, signal }) => {
      const r = await fetch(`/api/history?address=${encodeURIComponent(target.address)}&cursor=${cursor ?? ''}&limit=${limit}`, { signal })
      return r.ok ? r.json() : null                 // { versions: [{ id, label, date, author?, message?, current? }], next? }
    },
    read: async ({ version, signal }) => ({ text: await (await fetch(`/api/spec?at=${version}`, { signal })).text() }),
  },
})
```

- **The tab** lists the open entry's versions (an operation, a schema, a message…), or on the Overview the document's: there the right sidebar appears with History only, once the host returns document history (`null`: none, no column). Each row shows the version's label, in Diff its **before** or **after** badge, the date (`2026-12-02`), the author and the message; the version shown is the highlighted row; rows show no per-version changes and keep one height (`--av-hs-row-h`, 48 px). The tab shows loading, empty and error (with **Retry**) states, and **Load more** while the host has more pages. ↑ / ↓ move between rows.
- **View**: a click on a row shows the entry as it was in that version, read-only, with the usual renderers; the Examples and Links tabs follow the version shown.
- **Diff**: a row's Diff icon (shown on hover and keyboard focus, always on touch) compares that version with the current one, with the changes' own display (side by side or inline, By words, the change marks). The two sides are marked **before** and **after** in the list and the bar.
- **The history bar** takes the changes bar's place: a History chip, **View | Diff**, the version picker (in Diff the before and after pickers, which compare any two versions, with a **swap** button between them; the pickers list version labels only) and **Close**, which goes back to the document as loaded at the entry, mode and position the reader had. In Diff the changes bar's own row (counts, By words, layout, previous / next) stays under it.
- **Changes**: when the viewer shows a comparison, the list marks its before and after versions, and **Close** goes back to the comparison and its mode.
- **An entry a version lacks** shows a message in place of its lines; the bar and the tab stay.
- **Stacked and embedded**: each open entry's examples column in the stacked pane has the tab (with examples in the lines, a stack has no History UI); the bar is above the stack, and the whole stack shows the version. The embed gets **Examples | History** in its examples panel, or a panel with History only when its examples are in the lines.
- **Route**: history mode is in the route (`#entry=…&history=v1.5.0`; Diff `historyFrom=v1.4.0&history=`), so a reload or a shared link reopens it, and Back leaves it.
- **A host load** (`setSource`, `setCompare`) ends history mode; `setHistory` and `destroy()` in history mode first put back the document loaded.

History mode loads the version into the session, so other shells on a shared session show it too, without a bar: give a shell with history its own session. A version's content is read once and kept for the next few switches; giving the files of a [file set](/guide/files#file-sets) content ids lets the viewer reuse what did not change.

## Buttons on an entry

`actions` puts a host's buttons on each entry: icons at the right end of its title line (in a stack, beside its bar), the same for every entry or chosen per entry by a function. The viewer draws them and emits `action`; what a button does is the host's (copy a link, open the file in an editor):

```ts
const viewer = createViewer(el, {
  files,
  actions: ({ file }) => [
    { id: 'link', label: 'Copy link', icon: 'link' },
    ...(file ? [{ id: 'open', label: `Open ${file.path}`, icon: 'external' as const }] : []),
  ],
})
viewer.on('action', ({ id, address, file, anchor }) => {
  if (id === 'link') navigator.clipboard.writeText(`${location.origin}/api#${address}`)
  if (id === 'open') openInEditor(file!.path)
})
```

The context names the entry (`entry`, its `EntryRef`), its `file` in a workspace, the `mode`, its `pointer` and its `address` (`orders#/paths/~1orders/post`); the event adds the button's `id` and the button itself (`anchor`, to place a popover by it). `setActions` changes them; the embed takes the same option, and the custom element an `actions` property (its event is `av-action`).

## Links in descriptions

Links in descriptions are drawn as links: external ones open in a new tab (`links: { target: '_self' }` in the same one), relative, `#` and `mailto:` links in the page that shows the viewer, a link with a scheme other than http(s) or mailto goes nowhere. Every click is the `link` event (`{ href, text, entry?, file? }`, `href` as written, so a relative link to another file of a repository stays relative), and `links.onClick` returns `true` when the host handled the click, which the browser then leaves alone:

```ts
createViewer(el, {
  set,
  links: {
    onClick: ({ href, file }, e) => {
      if (/^[a-z]+:/i.test(href)) return false        // absolute: let the browser open it
      router.open(resolvePath(file, href))            // a repository path: the host's own page
      return true
    },
  },
})
```

The custom element dispatches `av-link` (cancelable): `preventDefault()` keeps the browser from following the link.

## Routing

With `routing: 'hash'` (the default) the open entry and mode live in `location.hash` (`#mode=diff&entry=GET%20%2Fpets`), so back / forward and links work; other hash parameters are kept. [History mode](#history) adds `history` (the version shown; empty in a Diff with the current version) and `historyFrom` (the before version of a Diff); a host router gets them as `route.history` (`{ version?, from? }`).

A host with its own router passes an adapter: `read()` gives the route each load starts at, `write(route, how)` gets every move, `'push'` when the entry, file or mode changed and `'replace'` when it did not (where a load landed, a layout switched), and `listen(cb)`, when given, delivers the router's back / forward moves (opened, not written back).

```ts
createViewer(el, {
  set,
  routing: {
    read: () => parseSub(ctx.sub),                   // { entry?, file?, mode? }
    write: (route, how) => ctx.setSub(subOf(route), how),
  },
})
```

With `routing: 'none'` nothing is read or written and no `popstate` listener is installed: the host follows the `navigate` event (`cause` says whether the reader, the host's own `navigate()` or a load moved the viewer, `how` whether the route changed) and gives `initial` for the first load (`{ entry: 'GET /pets' }`, `{ file: 'specs/orders.yaml' }`), which then opens without drawing the overview first; later loads keep what is open.
