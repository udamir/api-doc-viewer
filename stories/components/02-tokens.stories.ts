import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Tokens', parameters: { docs: { description: { component: 'The words of a line, one component per token kind.' } } } } satisfies Meta

export const S01 = ex('Names', 'Plain, required, deprecated and parent names.', `=_0 n:id | t:identifier
=_0 n:name | t:string | P:Required
=_0 N:nickname | t:string | w:Deprecated
=_0 z:▾ | n:owner | l:Person
=_1 n:email | t:string <email address>`)
export const S02 = ex('Type phrases and labels', 'Types read as words; formats go in brackets; references are labelled by title or name.', `=_0 n:createdAt | t:string <date and time>
=_0 n:items | t:array[OrderItem]
=_0 n:labels | t:map of string
=_0 n:price | t:number <double>
=_0 n:payload | t:any value`)
export const S03 = ex('Method badges', 'HTTP methods and operation kinds of every format.', `=_0 m:GET | n:/pets
=_0 m:POST | n:/pets
=_0 m:PUT | n:/pets/{id}
=_0 m:PATCH | n:/pets/{id}
=_0 m:DELETE | n:/pets/{id}
=_0 m:QUERY | n:pets
=_0 m:MUTATION | n:createPet
=_0 m:SUBSCRIPTION | n:petAdopted
=_0 m:SEND | n:order.created
=_0 m:RECEIVE | n:order.shipped
=_0 m:RPC | n:GetPet`)
export const S04 = ex('Notes, text and code', 'Small words after a field, plain text, inline code.', `=_0 n:status | t:array[string] | o:?status=open,paid
=_0 h:Access | x:OAuth 2 with | c:pets:read | o:or | x:API key in header | c:X-Api-Key`)
