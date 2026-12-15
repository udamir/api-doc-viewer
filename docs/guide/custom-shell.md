# Custom shells

`createViewer` is a complete shell: its own layout around the sidebar, the changes bar, the lines and the examples. When a
page needs its own layout (its own header, its own grid, the parts in places the viewer does not put them), build the
shell yourself from the same components and connect them to one **controller**.

The controller holds what the parts share: the open entry and the mode, the comparison's layout, the change-type
filters, hide unchanged, the theme, previous / next change and where it stopped, and the response the lines show. Each
component connected to it follows that state and sends what the reader does back to it:

| Component | Connected with `{ controller }` |
| --- | --- |
| `createSidebar` | its mode is the controller's, the open entry is selected, a pick opens the entry; its severity filter is the change-type filters |
| `createChangesBar` | shows the open entry's changes in a comparison (hidden otherwise); its counters filter, its switch sets the layout, ↑ ↓ step, a change of its list is revealed at its line |
| `createEntryView` | draws the open entry's lines (docs, side by side or inline), with the filters, the layout, hide unchanged and the theme; what previous / next and a revealed change act on |
| `createExamples` | shows the open entry's examples; follows the response the lines show, and a response picked there is picked in the lines |

Every component works without a controller too, as before.

## A complete example

The sidebar on the left, the changes bar on top, the lines in the middle and the examples on the right, in a CSS grid:

```html
<div class="shell">
  <aside class="nav"></aside>
  <header class="bar"></header>
  <main class="lines"></main>
  <aside class="examples"></aside>
</div>

<style>
  .shell {
    display: grid;
    grid-template-columns: 280px minmax(0, 1fr) 340px;
    grid-template-rows: auto minmax(0, 1fr);
    height: 100vh;
  }
  .nav { grid-row: 1 / 3; min-height: 0; display: flex; flex-direction: column; }
  .bar { grid-column: 2 / 4; padding: 0 12px; }
  .lines { min-height: 0; min-width: 0; }   /* the entry view fills its host: give it a height */
  .examples { min-height: 0; overflow: auto; }
</style>
```

```ts
import {
  createChangesBar,
  createController,
  createEntryView,
  createExamples,
  createSession,
  createSidebar,
} from 'api-doc-viewer'
import 'api-doc-viewer/style.css'

const session = createSession({ before: { url: '/v1.yaml' }, after: { url: '/v2.yaml' }, labels: ['v1', 'v2'] })
const controller = createController(session, { entry: 'GET /pets', layout: 'side-by-side' })

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!
createSidebar($('.nav'), { controller })
createChangesBar($('.bar'), { controller })
// the examples leave the lines for the block on the right (a comparison: Before | After | Diff there)
createEntryView($('.lines'), { controller, examples: 'external' })
createExamples($('.examples'), { controller })
```

That is the whole wiring: a pick in the sidebar opens the entry's lines; a counter of the bar hides the lines of the
other change types, moves the sidebar's marks to the most severe change kept and recounts `k / N`; ↑ ↓ in the bar and
`controller.nextChange()` share one position; a response picked in the lines' switch is the one the examples show.

<LiveViewer example="openapi" mode="changes" component="custom-shell" height="560px" />

## Driving it from the page

The controller is also the host's handle on the shell: its state, its setters, its events.

```ts
// your own mode switch, filter chips, keys
controller.navigate({ mode: 'before' })
controller.setFilters(['breaking'])
document.addEventListener('keydown', (e) => {
  if (e.key === 'n') controller.nextChange(1)
  if (e.key === 'p') controller.nextChange(-1)
})

// open an entry at one of its changes
const groups = (await session.changes(['GET /pets'])).get('GET /pets')!
await controller.revealChange('GET /pets', groups[0]!)

// your own status line
controller.on('state', (s) => {
  status.textContent = `${s.entry ?? 'Overview'} · ${s.view} · ${s.change ? `${s.change.position} / ${s.change.total}` : ''}`
})
```

Components can be destroyed and created again at any time (a panel closed and reopened, a responsive layout that moves
the examples under the lines): a component created on a controller starts from its current state.

## The built-in viewer runs on a controller too

`createViewer` builds its parts on a controller of its own, the same way, and exposes it as `viewer.controller`: you can
connect more components to the built-in shell, for instance an examples block outside it:

```ts
const viewer = createViewer(el, { source: { url: '/openapi.yaml' } })
createExamples(document.querySelector('#side')!, { controller: viewer.controller })
```

What stays the viewer's own: its layout axes (sidebar on / off, single / stacked, the examples column), the overview
table, routing, the sidebar's resize handle, its loading and error messages, its keys and its narrow layouts (the compact
bar, the drawer and the sheets).

Standalone components are not size containers: a custom shell keeps its own layout at every width (its own media or
container queries place them). On a touch screen (a coarse pointer) they get the touch sizes all the same: 44 px rows,
tabs and buttons, change paths on the row, no resize handles.

See the [controller reference](/api/controller) for every option, method and event.
