import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Signature and captions', parameters: { docs: { description: { component: 'GraphQL arguments: names after the field, captions over the argument and returned lines.' } } } } satisfies Meta

export const S01 = ex('Field with arguments', '', `=_0 z:▾ | n:pet | l:Pet
=_1 z:▾ | n:photos | a:size | a:limit | t:array[Photo] | p:never null
=_2 C:Arguments
=_2 n:size | l:PhotoSize
=_3 h:Default | c:MEDIUM
=_2 n:limit | t:integer
=_3 h:Default | c:5
=_2 C:Returns | t:array[Photo]
=_2 n:url | t:string <URL> | p:never null`)
export const S02 = ex('Arguments changed', 'Brackets and commas follow what each side shows.', `=_0 z:▾ | n:pet | l:Pet
~_1 z:▾ | n:photos | a:size | -a:limit | +a:cursor | t:array[Photo]
=_2 C:Arguments
=_2 n:size | l:PhotoSize
-b2 n:limit | t:integer
+b2 n:cursor | t:string | P:Required
=_2 C:Returns | t:array[Photo]
._2 2 fields`, 'changes')
