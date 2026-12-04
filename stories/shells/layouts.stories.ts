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
export const SingleWithExamplesColumn = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'panel', entry: 'POST /pets' })
// a comparison has no examples column (single or stacked): its examples are a block in the lines, before beside after
export const SingleWithExamplesColumnChanges = story({ example: 'openapi', diff: true, sidebar: true, pane: 'single', examples: 'panel', entry: 'POST /pets' })
export const StackedWithExamplesColumn = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'panel', entry: 'POST /pets' })
export const StackedWithSidebarAndExamples = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'panel', entry: 'POST /pets' })
// examples 'panel' in the stacked pane: a column in each open entry, at the top of the view within its entry, with the
// examples of the section read (documentation; a comparison: no column, the examples in the lines; below 720 px in the
// lines; dark)
export const StackedWithExamplesPerEntry = story({ example: 'docs-openapi', diff: false, sidebar: false, pane: 'stacked', examples: 'panel', entry: 'POST /pets' })
export const StackedWithExamplesPerEntryChanges = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'panel', entry: 'POST /pets', layout: 'inline' })
export const StackedWithExamplesNarrow = story({ example: 'docs-openapi', diff: false, sidebar: false, pane: 'stacked', examples: 'panel', entry: 'POST /pets', width: '640px' })
export const StackedWithExamplesDark = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'panel', entry: 'POST /pets', theme: 'dark' })

// the sidebar's width: a handle on its right edge (drag, arrow keys); its default width as an option
export const ResizableSidebar = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'single', examples: 'style', sidebarWidth: 420 })
// a stack's content centred within a largest width (bars, open entries and their examples columns)
export const StackedWithMaxWidth = story({ example: 'openapi', diff: true, sidebar: false, pane: 'stacked', examples: 'panel', entry: 'POST /pets', stackMaxWidth: 900 })
// an entry with request and response examples: both in its column, by section, the section read marked
export const StackedExamplesRequestAndResponse = story({ example: 'docs-openapi', diff: false, sidebar: true, pane: 'stacked', examples: 'panel', entry: 'POST /pets', examplesDrawn: 2 })
