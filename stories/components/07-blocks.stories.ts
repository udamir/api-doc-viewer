import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Blocks', parameters: { docs: { description: { component: 'Frames or gutter lines per open block (toolbar); shading stops after 4 levels; added and removed blocks are hatched on the other side.' } } } } satisfies Meta

export const S01 = ex('Nested blocks', 'Six levels deep.', `=_0 z:▾ | n:order | l:Order
=_1 z:▾ | n:customer | l:Customer
=_2 z:▾ | n:address | l:Address
=_3 z:▾ | n:geo | l:GeoPoint
=_4 z:▾ | n:precision | l:Precision
=_5 n:meters | t:number
=_4 n:lat | t:number
=_3 n:city | t:string
=_2 n:email | t:string <email address>
=_1 n:total | t:number`)
export const S02 = ex('Closed and open', 'A closed parent keeps its chevron; click to open.', `=_0 z:▸ | n:owner | l:Person | o:6 fields
=_0 z:▾ | n:microchip | t:object
=_1 n:code | t:string | P:Required
=_1 n:implantedAt | t:string <date>`)
export const S03 = ex('Added and removed blocks', 'One hatched area on the side where the block does not exist; only the first line shows the glyph.', `+n0 z:▾ | n:microchip | t:object
+_1 n:code | t:string | P:Required
+_2 h:Pattern | c:^\\d{15}$
+_1 n:implantedAt | t:string <date>
-b0 z:▾ | n:legacy | t:object
-_1 n:tag | t:string`, 'changes')
