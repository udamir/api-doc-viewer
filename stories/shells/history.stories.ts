import type { Meta, StoryObj } from '@storybook/html-vite'
import { type EmbedStory, embedStory, type LayoutStory, layoutStory } from './lib'

// The History tab and history mode (task 007): the approved prototype's cases (design.md § UI) on the demo's Pet store
// versions (v2.0.0 current, v1.5.0 derived, v1.4.0) with the stories' fake provider (stories/shells/history.ts), light
// and dark. A row click views a version, its Diff icon (hover, focus, always on touch) compares it with the current one;
// the bar's before and after pickers and the swap button compare any two.
const meta: Meta = {
  title: 'Shells/History',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "The viewer's `history` provider: a History tab in the right sidebar (`Examples | Links | History`) with an entry's or the document's versions, and history mode: **View** a version, **Diff** it with the current one or two versions with each other, then back with one click. The history bar takes the changes bar's place; in Diff the changes bar's own row stays under it.",
      },
    },
  },
  tags: ['!autodocs'],
}
export default meta

const PET = 'GET /pets/{petId}'
const viewer = (o: Partial<LayoutStory>): StoryObj => ({
  render: (_a, { globals }) =>
    layoutStory({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'sidebar', entry: PET, showLinks: true, history: {}, ...o }, globals),
})
const dark = (o: Partial<LayoutStory>): StoryObj => viewer({ ...o, theme: 'dark' })
const embed = (o: Partial<EmbedStory>): StoryObj => ({
  render: (_a, { globals }) =>
    embedStory({ example: 'docs-openapi', diff: false, pointer: '#/paths/~1pets~1{petId}/get', examples: 'sidebar', history: {}, ...o }, globals),
})

// 1. the normal view: `Examples | Links | History`, the Examples tab shown, History counted
const tabNormal: Partial<LayoutStory> = { example: 'openapi-examples', history: { tab: 'examples' } }
export const TabNormal = viewer(tabNormal)
export const TabNormalDark = dark(tabNormal)
// 2a. an operation's versions; the v1.5.0 row focused: its Diff icon shows
const listOperation: Partial<LayoutStory> = { history: { focus: 'v1.5.0' } }
export const ListOperation = viewer(listOperation)
export const ListOperationDark = dark(listOperation)
// 2b–2e. loading, no versions, an error with Retry, a long list (Load more; loading more)
export const ListLoading = viewer({ history: { list: 'hang' } })
export const ListLoadingDark = dark({ history: { list: 'hang' } })
export const ListEmpty = viewer({ history: { list: 'empty' } })
export const ListEmptyDark = dark({ history: { list: 'empty' } })
export const ListError = viewer({ history: { list: 'error' } })
export const ListErrorDark = dark({ history: { list: 'error' } })
export const ListLong = viewer({ history: { list: 'long' } })
export const ListLongDark = dark({ history: { list: 'long' } })
export const ListLongLoadingMore = viewer({ history: { list: 'long-more-hang', more: true } })
export const ListLongLoadingMoreDark = dark({ history: { list: 'long-more-hang', more: true } })
// 3a. a schema's versions; 3b. the Overview with document history (a History-only column), and without it (no column)
export const ListSchema = viewer({ entry: 'schema Pet' })
export const ListSchemaDark = dark({ entry: 'schema Pet' })
const overview: Partial<LayoutStory> = { entry: '' }
export const Overview = viewer(overview)
export const OverviewDark = dark(overview)
const overviewNone: Partial<LayoutStory> = { entry: '', history: { noOverview: true } }
export const OverviewNone = viewer(overviewNone)
export const OverviewNoneDark = dark(overviewNone)
// 4. View a past version; its Examples tab shows that version's examples
export const View = viewer({ history: { open: { version: 'v1.5.0' } } })
export const ViewDark = dark({ history: { open: { version: 'v1.5.0' } } })
const viewExamples: Partial<LayoutStory> = { example: 'openapi-examples', history: { tab: 'examples', open: { version: 'v1.4.0' } } }
export const ViewExamplesTab = viewer(viewExamples)
export const ViewExamplesTabDark = dark(viewExamples)
// 5. Diff of a past version with the current one (before / after badges, the swap button); its before picker open
export const Diff = viewer({ history: { open: { from: 'v1.5.0' } } })
export const DiffDark = dark({ history: { open: { from: 'v1.5.0' } } })
export const DiffPickerOpen = viewer({ history: { open: { from: 'v1.5.0' }, picker: 'before' } })
export const DiffPickerOpenDark = dark({ history: { open: { from: 'v1.5.0' }, picker: 'before' } })
// 6. Diff of two past versions: the range between them marked
const diffPast: Partial<LayoutStory> = { history: { open: { from: 'v1.4.0', version: 'v1.5.0' } } }
export const DiffPast = viewer(diffPast)
export const DiffPastDark = dark(diffPast)
// 7a–7c. a comparison (Changes): the list tags its before and after; View and Diff from Changes (Close returns to them)
const changes = (h: LayoutStory['history']): Partial<LayoutStory> => ({ example: 'openapi', diff: true, history: h })
export const ChangesList = viewer(changes({}))
export const ChangesListDark = dark(changes({}))
export const ChangesView = viewer(changes({ open: { version: 'v1.5.0' } }))
export const ChangesViewDark = dark(changes({ open: { version: 'v1.5.0' } }))
export const ChangesDiff = viewer(changes({ open: { from: 'v1.5.0' } }))
export const ChangesDiffDark = dark(changes({ open: { from: 'v1.5.0' } }))
// 8a. the stacked pane: each open entry's column has the tab; the whole stack in history Diff, the bar above it
const stacked = (h: LayoutStory['history']): Partial<LayoutStory> => ({ pane: 'stacked', sidebar: false, history: h })
export const Stacked = viewer(stacked({}))
export const StackedDark = dark(stacked({}))
export const StackedDiff = viewer(stacked({ open: { from: 'v1.5.0' } }))
export const StackedDiffDark = dark(stacked({ open: { from: 'v1.5.0' } }))
// 8b. the embed: `Examples | History`; View; Diff
export const Embed = embed({})
export const EmbedDark = embed({ theme: 'dark' })
export const EmbedView = embed({ history: { open: { version: 'v1.5.0' } } })
export const EmbedViewDark = embed({ history: { open: { version: 'v1.5.0' } }, theme: 'dark' })
export const EmbedDiff = embed({ history: { open: { from: 'v1.5.0' } } })
export const EmbedDiffDark = embed({ history: { open: { from: 'v1.5.0' } }, theme: 'dark' })
// an entry the version lacks (absent: the bar and the tab stay); examples in the lines: a History-only column
const absent: Partial<LayoutStory> = { entry: 'GET /owners/{ownerId}/pets', history: { open: { version: 'v1.4.0' }, absent: true } }
export const Absent = viewer(absent)
export const AbsentDark = dark(absent)
const block: Partial<LayoutStory> = { examples: 'block', showLinks: false }
export const BlockColumn = viewer(block)
export const BlockColumnDark = dark(block)
