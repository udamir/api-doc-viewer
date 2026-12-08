import type { Meta, StoryObj } from '@storybook/html-vite'
import { shadowStory } from './lib'

// The main shell mounted in a shadow root: its stylesheet adopted by the root, its dropdowns and menus in the root
// (`portal`), a search's matches marked in the root's lines.
const meta: Meta = {
  title: 'Shells/Shadow root',
  parameters: { layout: 'fullscreen', docs: { description: { component: 'The main shell, `createViewer`, in a shadow root (`adoptStyles`, `portal`).' } } },
  tags: ['!autodocs'],
}
export default meta

export const Viewer: StoryObj = { render: (_a, { globals }) => shadowStory({ example: 'docs-openapi', diff: false, entry: 'POST /pets' }, globals) }
