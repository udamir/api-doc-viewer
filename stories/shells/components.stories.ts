import type { Meta, StoryObj } from '@storybook/html-vite'
import { examplesStory, sidebarStory } from './lib'

// The standalone components fed by a session: the sidebar and the examples block.
const meta: Meta = {
  title: 'Shells/Components',
  parameters: { layout: 'fullscreen', docs: { description: { component: '`createSidebar` and `createExamples` on their own.' } } },
  tags: ['!autodocs'],
}
export default meta

export const Sidebar: StoryObj = { render: (_a, { globals }) => sidebarStory({ example: 'docs-openapi', diff: false }, globals) }
export const SidebarChanges: StoryObj = { render: (_a, { globals }) => sidebarStory({ example: 'openapi', diff: true }, globals) }
export const Examples: StoryObj = { render: (_a, { globals }) => examplesStory({ example: 'docs-openapi', diff: false, entry: 'POST /pets' }, globals) }
export const ExamplesChanges: StoryObj = { render: (_a, { globals }) => examplesStory({ example: 'openapi', diff: true, entry: 'POST /pets' }, globals) }
export const ExamplesAsyncApi: StoryObj = { render: (_a, { globals }) => examplesStory({ example: 'asyncapi', diff: false, entry: 'op:onUserSignedUp' }, globals) }
