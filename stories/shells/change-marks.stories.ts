import type { Meta, StoryObj } from '@storybook/html-vite'
import { type LayoutStory, layoutStory } from './lib'

// How a comparison colours a replaced value (api-viewer-next#006): 'changed' (the default) in a colour of its own on
// both sides, the old one struck; 'added-removed' the old one removed and the new one added. Added and removed things
// stay green and red either way. Pet store (type replaced, limit replaced, required switched on, enum value replaced)
// and the word-diff example (description runs: replaced, inserted, deleted).
const meta: Meta = {
  title: 'Shells/Change marks',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: "A replaced value: the changed colour (default) or added / removed (`changeMarks: 'added-removed'`)." } },
  },
  tags: ['!autodocs'],
}
export default meta

const view = (o: Partial<LayoutStory>): StoryObj => ({
  render: (_a, { globals }) =>
    layoutStory({ example: 'openapi', diff: true, sidebar: false, pane: 'single', examples: 'style', entry: 'GET /pets/{petId}', ...o }, globals),
})
const words = (o: Partial<LayoutStory>): StoryObj => view({ example: 'word-diff', entry: 'pets:schema NewPet', ...o })

/** changed (default): a replaced value amber on both sides, the old one struck */
export const Changed = view({ layout: 'side-by-side' })
export const ChangedInline = view({ layout: 'inline' })
export const ChangedDark = view({ layout: 'side-by-side', theme: 'dark' })
export const ChangedInlineDark = view({ layout: 'inline', theme: 'dark' })
/** added-removed: the old value as removed, the new as added */
export const AddedRemoved = view({ layout: 'side-by-side', changeMarks: 'added-removed' })
export const AddedRemovedInline = view({ layout: 'inline', changeMarks: 'added-removed' })
export const AddedRemovedDark = view({ layout: 'side-by-side', theme: 'dark', changeMarks: 'added-removed' })
export const AddedRemovedInlineDark = view({ layout: 'inline', theme: 'dark', changeMarks: 'added-removed' })
/** description runs: one background per run, replaced amber, inserted green, deleted red and struck */
export const WordRuns = words({ layout: 'side-by-side' })
export const WordRunsInlineDark = words({ layout: 'inline', theme: 'dark' })
export const WordRunsAddedRemoved = words({ layout: 'inline', changeMarks: 'added-removed' })
export const WordRunsAddedRemovedDark = words({ layout: 'side-by-side', theme: 'dark', changeMarks: 'added-removed' })
