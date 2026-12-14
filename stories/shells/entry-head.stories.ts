import type { Meta, StoryObj } from '@storybook/html-vite'
import { changesBarStory } from './lib'

// The changes bar on its own, fed with data (the viewer draws one above an open entry's lines in a comparison).
const meta: Meta = {
  title: 'Shells/Changes bar',
  // its earlier title's id: the story ids (and the UI cases and baselines that name them) stay shells-entry-head--*
  id: 'shells-entry-head',
  parameters: { layout: 'fullscreen', docs: { description: { component: '`createChangesBar` on its own.' } } },
  tags: ['!autodocs'],
}
export default meta

// its list open (option `expanded`), closed (the default), and at a height of its own
export const ChangesBar: StoryObj = { name: 'List open', render: (_a, { globals }) => changesBarStory({ groups: 9, expanded: true }, globals) }
export const ChangesBarClosed: StoryObj = { name: 'List closed', render: (_a, { globals }) => changesBarStory({ groups: 30 }, globals) }
export const ChangesBarResized: StoryObj = { name: 'List at its own height', render: (_a, { globals }) => changesBarStory({ groups: 30, expanded: true, listHeight: 130 }, globals) }
export const ChangesBarPaths: StoryObj = {
  name: 'List with change paths',
  render: (_a, { globals }) => changesBarStory({ groups: 9, expanded: true, changePath: 'inline' }, globals),
}
/** the By words toggle (a comparison's changed descriptions by words), left of the layout switch */
export const ChangesBarByWords: StoryObj = { name: 'By words toggle', render: (_a, { globals }) => changesBarStory({ groups: 9, wordDiff: false }, globals) }
