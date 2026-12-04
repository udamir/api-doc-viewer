import type { Meta, StoryObj } from '@storybook/html-vite'
import { changesBarStory } from './lib'

// The changes bar on its own, fed with data (the viewer draws one above an open entry's lines in a comparison).
const meta: Meta = {
  title: 'Shells/Entry head',
  parameters: { layout: 'fullscreen', docs: { description: { component: '`createChangesBar` on its own.' } } },
  tags: ['!autodocs'],
}
export default meta

// its list open (12 changes or fewer), closed (more), and at a height of its own
export const ChangesBar: StoryObj = { render: (_a, { globals }) => changesBarStory({ groups: 9 }, globals) }
export const ChangesBarClosed: StoryObj = { render: (_a, { globals }) => changesBarStory({ groups: 30 }, globals) }
export const ChangesBarResized: StoryObj = { render: (_a, { globals }) => changesBarStory({ groups: 30, expanded: true, listHeight: 130 }, globals) }
