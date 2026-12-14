import type { Meta, StoryObj } from '@storybook/html-vite'
import { type LayoutStory, layoutStory } from './lib'

// Changed descriptions compared by words (the default; `disableWordDiff` and the changes bar's By words toggle turn it
// off) on the word-diff example (pets.yaml and status.proto): one story per case of the approved prototype, side by
// side and inline.
const meta: Meta = {
  title: 'Shells/Word diff',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'Changed descriptions with only their changed words marked (the default; `disableWordDiff` or the By words toggle shows them whole).' } },
  },
  tags: ['!autodocs'],
}
export default meta

const view = (o: Partial<LayoutStory>): StoryObj => ({
  render: (_a, { globals }) =>
    layoutStory({ example: 'word-diff', diff: true, sidebar: false, pane: 'single', examples: 'style', ...o }, globals),
})

/** 1, 3, 4: a small edit (only the added words, underlined), a near-total rewrite (the whole texts, as without the
 * option) and a changed link and code span (marks inside them, their own look kept): NewPet's properties */
export const SmallEditRewriteLinkAndCode = view({ entry: 'pets:schema NewPet', layout: 'side-by-side' })
export const SmallEditRewriteLinkAndCodeInline = view({ entry: 'pets:schema NewPet', layout: 'inline' })
export const SmallEditRewriteLinkAndCodeDark = view({ entry: 'pets:schema NewPet', layout: 'side-by-side', theme: 'dark' })
/** 2: a long text: the change below the fold; Show more counts it (the interaction scenario opens it) */
export const LongText = view({ entry: 'pets:POST /pets', layout: 'side-by-side' })
export const LongTextInline = view({ entry: 'pets:POST /pets', layout: 'inline' })
/** 5: enum value descriptions (Protobuf): one by words, one rewrite kept whole */
export const EnumValues = view({ entry: 'status:enums:shop.v1.PetStatus', layout: 'side-by-side' })
export const EnumValuesInline = view({ entry: 'status:enums:shop.v1.PetStatus', layout: 'inline' })
export const EnumValuesDark = view({ entry: 'status:enums:shop.v1.PetStatus', layout: 'inline', theme: 'dark' })
/** a list item and a line of a code block changed: each block diffed on its own (Pet's properties) */
export const ListAndCodeBlock = view({ entry: 'pets:schema Pet', layout: 'side-by-side' })
export const ListAndCodeBlockInline = view({ entry: 'pets:schema Pet', layout: 'inline' })
export const ListAndCodeBlockDark = view({ entry: 'pets:schema Pet', layout: 'inline', theme: 'dark' })
/** 6: `disableWordDiff`: the whole texts */
export const OptionOff = view({ entry: 'pets:schema NewPet', layout: 'side-by-side', disableWordDiff: true })
/** 7: the By words toggle in the changes bar, on by default (the interaction scenario presses it off and on) */
export const Toggle = view({ entry: 'pets:schema NewPet', layout: 'side-by-side' })
/** the stacked pane: every open entry follows the option */
export const Stacked = view({ entry: 'pets:schema NewPet', pane: 'stacked', layout: 'inline' })
