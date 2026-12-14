import type { Meta, StoryObj } from '@storybook/html-vite'
import { type LayoutStory, layoutStory } from './lib'

// The main shell's layout axes in combination: sidebar on / off × single / stacked
// × examples as the style says / in a column. 0.1.0's two displays are the Real documents stories.
const meta: Meta = {
  title: 'Shells/Layouts',
  parameters: { layout: 'fullscreen', docs: { description: { component: 'The main shell, `createViewer`, in combinations of its layout axes.' } } },
  tags: ['!autodocs'],
}
export default meta

const story = (o: LayoutStory): StoryObj => ({ render: (_a, { globals }) => layoutStory(o, globals) })

export const StackedWithSidebar = story({ example: 'openapi', diff: true, sidebar: true, pane: 'stacked', examples: 'style' })
export const SingleWithoutSidebar = story({ example: 'openapi', diff: true, sidebar: false, pane: 'single', examples: 'style', entry: 'GET /pets' })
// the changes bar left out of the layout: the lines start right under the entry's title
export const SingleWithoutChangesBar = story({ example: 'openapi', diff: true, sidebar: false, pane: 'single', examples: 'style', entry: 'GET /pets', changesBar: false })
/** the examples as a block after each section (the pet store's documentation) */
export const SingleWithExamplesBlock = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'block', entry: 'POST /pets' })
export const SingleWithExamplesColumn = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'sidebar', entry: 'POST /pets' })
// a comparison's examples column: Before | After | Diff per changed example (here generated examples, one side each)
export const SingleWithExamplesColumnChanges = story({ example: 'openapi', diff: true, sidebar: true, pane: 'single', examples: 'sidebar', entry: 'POST /pets' })
export const StackedWithExamplesColumn = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets' })
export const StackedWithSidebarAndExamples = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets' })
// examples 'sidebar' in the stacked pane: a column in each open entry, at the top of the view within its entry, with the
// examples of the section read (documentation; a comparison: Before | After | Diff per example; below 720 px in the
// lines; dark)
export const StackedWithExamplesPerEntry = story({ example: 'docs-openapi', diff: false, sidebar: false, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets' })
export const StackedWithExamplesPerEntryChanges = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets', layout: 'inline' })
export const StackedWithExamplesNarrow = story({ example: 'docs-openapi', diff: false, sidebar: false, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets', width: '640px' })
export const StackedWithExamplesDark = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets', theme: 'dark' })

// the sidebar's width: a handle on its right edge (drag, arrow keys); its default width as an option
export const ResizableSidebar = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'style', sidebarWidth: 420 })
// a stack's content centred within a largest width (bars, open entries and their examples columns)
export const StackedWithMaxWidth = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets', stackMaxWidth: 900 })
// an entry with request and response examples: both in its column, by section, the section read marked
// the change-type filters (`filters`; the changes bar's counters set them): only the breaking changes' lines, the
// changes bar's list and the sidebar's marks under the same filter
export const SingleChangeTypeFilters = story({ example: 'openapi', diff: true, sidebar: true, pane: 'single', examples: 'style', entry: 'POST /pets', filters: ['breaking'] })
export const StackedExamplesRequestAndResponse = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'sidebar', entry: 'POST /pets', examplesDrawn: 2 })

/** a host's control tokens: the changes bar's switch and buttons, the JSON | YAML toggle, the focus ring */
export const ControlTokens = story({
  example: 'openapi',
  diff: true,
  sidebar: false,
  pane: 'single',
  examples: 'block',
  entry: 'GET /pets',
  tokens: { '--av-ctl-h': '30px', '--av-ctl-radius': '4px', '--av-ctl-border': '1px solid #8a93a5', '--av-focus-ring': '2px dashed #d93a49' },
})

/** each change's JSON path on its row, from the entry (the full path in the tooltip) */
export const SingleWithChangePaths = story({
  example: 'openapi',
  diff: true,
  sidebar: false,
  pane: 'single',
  examples: 'style',
  entry: 'GET /pets',
  changePath: 'inline',
})

const ACTIONS = [
  { id: 'copy-link', label: 'Copy link', icon: 'link' as const },
  { id: 'copy-md', label: 'Copy Markdown link', icon: 'copy' as const },
]
/** a host's buttons on the entry's title line (Copy link, Copy Markdown link) */
export const SingleWithActions = story({
  example: 'docs-openapi',
  diff: false,
  sidebar: false,
  pane: 'single',
  examples: 'style',
  entry: 'POST /pets',
  actions: ACTIONS,
})
/** a host's buttons beside each bar of the stack */
export const StackedWithActions = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'style', actions: ACTIONS })

/** a comparison's changed descriptions by words (`wordDiff`; the changes bar's By words toggle pressed) */
export const SingleWordDiff = story({ example: 'word-diff', diff: true, sidebar: false, pane: 'single', examples: 'style', entry: 'pets:schema NewPet', layout: 'side-by-side', wordDiff: true })
export const SingleWordDiffInline = story({ example: 'word-diff', diff: true, sidebar: false, pane: 'single', examples: 'style', entry: 'pets:schema NewPet', layout: 'inline', wordDiff: true })
export const SingleWordDiffDark = story({
  example: 'word-diff',
  diff: true,
  sidebar: false,
  pane: 'single',
  examples: 'style',
  entry: 'pets:schema NewPet',
  layout: 'side-by-side',
  theme: 'dark',
  wordDiff: true,
})
