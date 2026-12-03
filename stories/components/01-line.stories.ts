import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Line', parameters: { docs: { description: { component: 'One row of the viewer. Its role decides indent, chevron column and look.' } } } } satisfies Meta

export const S01 = ex('Field', 'A field: name, type phrase, label; leaves keep an empty chevron column.', `=_0 n:petId | t:string <UUID>
=_0 n:owner | l:Person
=_0 n:tags | t:array[string]`)
export const S02 = ex('Detail', 'Details hang under their field: a small label, then values that wrap under the first value.', `=_0 n:status | t:string
=_1 q:Order status, set by the shop.
=_1 h:Allowed | e:placed | e:approved | e:shipped | e:delivered | e:returned | e:cancelled | e:on hold | e:lost in transit
=_1 h:Default | c:placed`)
export const S03 = ex('Operation', 'The operation line starts at the left edge; its details sit one small step in.', `=_0 m:GET | n:/pets/{petId}
=_1 h:Summary | x:Get a pet
=_1 q:Returns one pet with its owner and vaccination record.
=_1 h:Operation | c:getPet
=_1 h:Tags | v:Pets`)
export const S04 = ex('Section', 'A plain section bar.', `S_0 Arguments :: 2
=_0 n:first | t:integer
=_0 n:after | t:string <cursor>`)
export const S05 = ex('Fold', 'Unchanged fields fold into one line inside their block.', `=_0 z:▾ | n:pet | l:Pet
~n1 n:name | t:string | +P:Required
._1 6 fields`, 'changes')
