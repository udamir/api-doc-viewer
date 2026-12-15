import type { Meta, StoryObj } from '@storybook/html-vite'
import { type LayoutStory, layoutStory } from './lib'

// The main shell at the widths of its size classes (api-viewer-next#008): it lays itself out from its own width, so the
// `width` arg (the host's width; empty: the page's) is what a phone, a tablet or a narrow desktop gives it. The UI runner
// sets it in the URL (`args=width:390px`) and resizes the page (`{ resize: w }`).
interface AdaptiveArgs {
  /** the shell's width, a CSS length (empty: the page's) */
  width: string
}

const meta: Meta<AdaptiveArgs> = {
  title: 'Shells/Adaptive',
  args: { width: '' },
  argTypes: { width: { control: 'text' } },
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'The main shell, `createViewer`, at phone, tablet and narrow desktop widths (the `width` arg).' } },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: LayoutStory): StoryObj<AdaptiveArgs> => ({
  render: (a, { globals }) => layoutStory({ ...o, ...(a.width ? { width: a.width } : {}) }, globals),
})

const OPERATION = 'GET /pets/{petId}'

/** an operation's changes, inline: below 900 px the lines wrap and the examples column leaves the grid */
export const Changes = story({
  example: 'openapi',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  layout: 'inline',
  showLinks: true,
})
/** side by side chosen: drawn inline below 640 px, and below 900 px until Side by side is picked there */
export const ChangesSide = story({
  example: 'openapi',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
  layout: 'side-by-side',
  showLinks: true,
})
/** long descriptions, enum names, a pattern and a default (v2.0.0 → v2.1.0): they wrap on a narrow shell */
export const LongValues = story({
  example: 'long-values',
  diff: true,
  sidebar: true,
  pane: 'single',
  examples: 'sidebar',
  entry: OPERATION,
})
