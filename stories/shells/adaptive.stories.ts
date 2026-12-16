import type { Meta, StoryObj } from '@storybook/html-vite'
import { embedStory, type EmbedStory, type LayoutStory, layoutStory } from './lib'

// The main shell at the widths of its size classes (api-viewer-next#008): it lays itself out from its own width, so the
// `width` arg (the host's width; empty: the page's) is what a phone, a tablet or a narrow desktop gives it. The UI runner
// sets it in the URL (`args=width:390px`) and resizes the page (`{ resize: w }`).
interface AdaptiveArgs {
  /** the shell's width, a CSS length (empty: the page's) */
  width: string
}

const meta: Meta<AdaptiveArgs> = {
  title: 'Shells/Adaptive',
  args: { width: '' },
  argTypes: { width: { control: 'text' } },
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'The main shell, `createViewer`, at phone, tablet and narrow desktop widths (the `width` arg).' } },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: LayoutStory): StoryObj<AdaptiveArgs> => ({
  render: (a, { globals }) => layoutStory({ ...o, ...(a.width ? { width: a.width } : {}) }, globals),
})

const OPERATION = 'GET /pets/{petId}'

/** an operation with its examples column and Links tab: below 1200 px the column is a sheet, below 900 px the outline a drawer */
export const Operation = story({
  example: 'openapi-examples',
  diff: false,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  showLinks: true,
})
/** an operation's changes, inline: below 900 px the lines wrap and the examples column leaves the grid */
export const Changes = story({
  example: 'openapi',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  layout: 'inline',
  showLinks: true,
})
/** side by side chosen: drawn inline below 640 px, and below 900 px until Side by side is picked there */
export const ChangesSide = story({
  example: 'openapi',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  layout: 'side-by-side',
  showLinks: true,
})
/** long descriptions, enum names, a pattern and a default (v2.0.0 → v2.1.0): they wrap on a narrow shell */
export const LongValues = story({
  example: 'long-values',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
})

/** the overview of a documentation: below 640 px the endpoints are cards (D-07) */
export const Overview = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'style' })
/** the overview of a comparison: cards with the change badges; below 900 px the description column is gone */
export const OverviewChanges = story({ example: 'openapi', diff: true, sidebar: true, pane: 'single', examples: 'style' })
/** a schema's changes, inline */
export const Schema = story({
  example: 'openapi',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: 'schema Pet',
  layout: 'inline',
  showLinks: true,
  sideTab: 'links',
})
/** every entry stacked: placement rules as today; below 640 px the bars wrap */
export const Stacked = story({ example: 'openapi', diff: true, sidebar: true, pane: 'stacked', examples: 'sidebar', layout: 'inline' })
/** a single version (a documentation) stacked: the stack's bars and entries on a phone (api-viewer-next#008 T-15, Phase 6 F3) */
export const StackedSingle = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'sidebar' })

// History (task 007) on the narrow shells (api-viewer-next#008 Phase 8), with the stories' fake provider
// (stories/shells/history.ts): below 640 px the history bar is two rows (the chip, View | Diff and the exit's icon,
// then the pickers sharing a row, their lists as wide as it); the compact bar's subtitle names the versions shown
/** View of a past version (v1.5.0): one picker, its date and author */
export const HistoryView = story({
  example: 'docs-openapi',
  diff: false,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  showLinks: true,
  history: { open: { version: 'v1.5.0' } },
})
/** Diff of a past version with the current one: the before and after pickers with the swap button between them */
export const HistoryDiff = story({
  example: 'docs-openapi',
  diff: false,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  showLinks: true,
  history: { open: { from: 'v1.5.0' } },
})
/** the History tab beside Examples and Links: in the phone's peek and the side sheet (D-08) */
export const HistoryTab = story({
  example: 'openapi-examples',
  diff: false,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  showLinks: true,
  history: { tab: 'examples' },
})

const embed = (o: EmbedStory): StoryObj<AdaptiveArgs> => ({
  render: (a, { globals }) => embedStory({ ...o, ...(a.width ? { width: a.width } : {}) }, globals),
})
const POINTER = '#/paths/~1pets~1{petId}/get'

/**
 * The embed (`createEmbed`) of an operation with its examples in a panel beside the lines: 320 px narrower at
 * 900-1199 px, under the lines below 900 px (as tall as its examples, up to 60vh). It has no bar and no overlays.
 */
export const Embedded = embed({ example: 'openapi-examples', diff: false, pointer: POINTER, examples: 'sidebar' })
/** the embed of an operation's changes, side by side chosen: drawn inline below 900 px (D-18), the panel under the lines */
export const EmbeddedChanges = embed({ example: 'openapi', diff: true, pointer: POINTER, mode: 'diff', examples: 'sidebar' })

/**
 * A host with its own header (api-viewer-next#008 D-32): `hideCompactToolbar` leaves the viewer's bar out, and the
 * host's Entries and Panel buttons call `openNav()` and `openPanel()`; their `aria-expanded` follows `state().overlay`.
 */
export const HostHeader: StoryObj<AdaptiveArgs> = {
  render: (a, { globals }) => {
    const page = document.createElement('div')
    if (a.width) page.style.width = a.width
    const head = document.createElement('div')
    head.style.cssText = 'display:flex;align-items:center;gap:8px;height:48px;padding:0 8px;box-sizing:border-box;border-bottom:1px solid #ccd;font:14px system-ui,sans-serif'
    head.innerHTML =
      '<button type="button" data-host="nav" aria-expanded="false">Entries</button>' +
      '<b style="flex:1">Host header</b>' +
      '<button type="button" data-host="panel" aria-expanded="false">Panel</button>'
    const [nav, panel] = [...head.querySelectorAll('button')]
    const viewer = layoutStory(
      {
        example: 'openapi-examples',
        diff: false,
        sidebar: true,
        pane: 'single',
        examples: 'sidebar',
        entry: OPERATION,
        showLinks: true,
        hideCompactToolbar: true,
        height: 'calc(100vh - 48px)',
        ...(a.width ? { width: a.width } : {}),
        onViewer: (v) => {
          nav!.addEventListener('click', () => v.openNav())
          panel!.addEventListener('click', () => v.openPanel())
          v.on('state', (s) => {
            nav!.setAttribute('aria-expanded', String(s.overlay === 'nav' || s.overlay === 'search'))
            panel!.setAttribute('aria-expanded', String(s.overlay === 'panel'))
          })
        },
      },
      globals,
    )
    page.append(head, viewer)
    return page
  },
}
