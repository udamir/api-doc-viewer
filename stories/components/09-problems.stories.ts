import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Problem chip', parameters: { docs: { description: { component: 'Errors (red) and warnings (amber) right after the value they are about; in changes they keep their colour.' } } } } satisfies Meta

export const S01 = ex('Errors and warnings', '', `=_0 m:GET | n:/pets
=_1 h:Summary | x:List pets
=_0 n:owner | X:Broken reference | c:#/components/schemas/Ownr
=_0 n:limit | t:number
=_1 h:Default | c:"10" | X:A string, expected a number
=_0 n:phone | t:string <phone-number> | Y:Unknown format`)
export const S02 = ex('In changes', 'A new error has a green outline, a fixed one a red outline.', `~b0 n:owner | -t:object | -l:Owner | +X:Broken reference | +c:#/components/schemas/Ownr
=_0 n:limit | t:number
~n1 h:Default | -c:"10" | -X:A string, expected a number | +c:10`, 'changes')
