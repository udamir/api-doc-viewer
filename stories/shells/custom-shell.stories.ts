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
// the change-type filters on the controller (`filters`, or `setFilters` / the changes bar's counters): the lines of the
// types filtered out are hidden, the changes bar lists and counts only the changes shown, the sidebar marks follow
export const ChangesBreakingOnly: StoryObj = {
  name: 'Changes, breaking only (change-type filters)',
  render: (_a, { globals }) => customShellStory({ example: 'openapi', diff: true, entry: 'POST /pets', filters: ['breaking'] }, globals),
}
// the entry view with examples of its own placement ('block'): no examples block beside it
export const ChangesExamplesBlock: StoryObj = {
  name: "Changes, the entry view's examples as blocks",
  render: (_a, { globals }) => customShellStory({ example: 'openapi-examples', diff: true, entry: 'GET /pets/{petId}', examples: 'block' }, globals),
}
