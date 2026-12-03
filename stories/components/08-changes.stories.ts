import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Change marks', parameters: { docs: { description: { component: 'Gutter glyph and strip, hatched missing cells, token marks, inherited tint.' } } } } satisfies Meta

export const S01 = ex('Added, removed, changed, renamed', '', `+n0 n:cursor | t:string
-b0 n:offset | t:integer
~b0 n:id | -t:integer | +t:string <UUID>
>n0 -n:customer | +n:ownerId | t:string <UUID>`, 'changes')
export const S02 = ex('Only the words that changed', '', `~r0 n:status | t:string
~r1 h:Allowed | e:placed | -e:approved | +e:confirmed | e:shipped`, 'changes')
