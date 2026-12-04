import type { Meta, StoryObj } from '@storybook/html-vite'
import { customShellStory } from './lib'

// A host's own shell: `createController` and the components connected to it (`createSidebar`, `createChangesBar`,
// `createEntryView`, `createExamples`), placed in a CSS grid by the host. Built from the public API only.
const meta: Meta = {
  title: 'Shells/Custom shell',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'The components on one controller, laid out by the host: sidebar, changes bar, lines, examples.' } },
  },
  tags: ['!autodocs'],
}
export default meta

export const Docs: StoryObj = { render: (_a, { globals }) => customShellStory({ example: 'docs-openapi', diff: false, entry: 'POST /pets' }, globals) }
export const Changes: StoryObj = { render: (_a, { globals }) => customShellStory({ example: 'openapi', diff: true, entry: 'POST /pets' }, globals) }
