import type { Meta, StoryObj } from '@storybook/html-vite'
import { type LayoutStory, layoutStory } from './lib'

// The viewer's examples axis on the pet store with examples: 'inline', 'block', 'tab' and 'sidebar', in documentation and in
// both layouts of a comparison, light and dark.
const meta: Meta = {
  title: 'Shells/Examples',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "The viewer's `examples` axis on the pet store with examples (`GET /pets/{petId}`: a named example edited, another renamed). `'inline'`: in the lines; `'block'`: a column beside each section (documentation, inline changes) or a block after it (side by side); `'tab'`: a Schema | Example tab on each Body line; `'sidebar'` (the viewer's default): a column beside the entry, Before | After | Diff per changed example. A comparison's example diff follows the lines' layout; it is never counted. `exampleFormat` picks JSON, YAML or a JSON | YAML toggle.",
      },
    },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: Partial<LayoutStory> & Pick<LayoutStory, 'examples'>): StoryObj => ({
  render: (_a, { globals }) =>
    layoutStory({ example: 'openapi-examples', diff: true, sidebar: true, pane: 'single', entry: 'GET /pets/{petId}', ...o }, globals),
})

// 'inline' (the lines' own default): each example on its line, one line until Show pretty
export const InlineDocumentation = story({ examples: 'inline', diff: false })
export const InlineInline = story({ examples: 'inline', layout: 'inline' })
export const InlineSideBySide = story({ examples: 'inline', layout: 'side-by-side' })
export const BlockDocumentation = story({ examples: 'block', diff: false })
export const BlockInline = story({ examples: 'block', layout: 'inline' })
export const BlockSideBySide = story({ examples: 'block', layout: 'side-by-side' })
export const BlockDark = story({ examples: 'block', layout: 'inline', theme: 'dark' })
export const TabDocumentation = story({ examples: 'tab', diff: false })
export const TabInline = story({ examples: 'tab', layout: 'inline' })
export const TabSideBySide = story({ examples: 'tab', layout: 'side-by-side' })
export const TabDark = story({ examples: 'tab', layout: 'side-by-side', theme: 'dark' })
export const SidebarDocumentation = story({ examples: 'sidebar', diff: false })
export const SidebarInline = story({ examples: 'sidebar', layout: 'inline' })
export const SidebarSideBySide = story({ examples: 'sidebar', layout: 'side-by-side' })
export const SidebarDark = story({ examples: 'sidebar', layout: 'side-by-side', theme: 'dark' })
/** the array example of `GET /pets`: an item moved, one edited, one added, one removed */
export const SidebarList = story({ examples: 'sidebar', layout: 'inline', entry: 'GET /pets' })
export const BlockList = story({ examples: 'block', layout: 'side-by-side', entry: 'GET /pets' })
/** the viewer's `exampleFormat`: a JSON | YAML toggle that starts on YAML, in the sidebar and in blocks */
export const SidebarYaml = story({ examples: 'sidebar', layout: 'side-by-side', exampleFormat: 'yaml-json' })
export const BlockYamlDocumentation = story({ examples: 'block', diff: false, exampleFormat: 'yaml-json' })
