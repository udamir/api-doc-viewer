import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Value chips', parameters: { docs: { description: { component: 'Allowed values, tags, range and length bounds; quotes only when a string would read as another type.' } } } } satisfies Meta

export const S01 = ex('Allowed values', 'Chips that wrap under the first value.', `=_0 n:size | t:string
=_1 h:Allowed | e:SMALL | e:MEDIUM | e:LARGE`)
export const S02 = ex('Range and length', 'Comparison signs; exclusive bounds use > and <.', `=_0 n:quantity | t:integer
=_1 h:Range | e:≥ 1 | e:≤ 999
=_0 n:ratio | t:number
=_1 h:Range | e:> 0 | e:< 1
=_0 n:code | t:string
=_1 h:Length | e:= 3`)
export const S03 = ex('Quotes', 'A string keeps quotes only when it looks like another type.', `=_0 n:version | t:string
=_1 h:Default | c:"2"
=_0 n:status | t:string
=_1 h:Default | c:open
=_0 n:flag | t:string
=_1 h:Example | c:"true"`)
export const S04 = ex('Range changed', 'Each bound is its own chip with its own mark.', `=_0 n:limit | t:integer
~b1 h:Range | e:≥ 1 | -e:≤ 100 | +e:≤ 500`, 'changes')
