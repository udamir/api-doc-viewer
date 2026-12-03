import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Badges', parameters: { docs: { description: { component: 'Every field badge, then Deprecated, then required, at the right end in that order.' } } } } satisfies Meta

export const S01 = ex('Right-hand order', 'Response only, Deprecated, required.', `=_0 n:id | t:string <UUID> | i:Response only
=_0 N:legacyId | t:string | w:Deprecated | P:Required
=_0 n:nickname | t:string | p:never null | i:Request only | P:Required`)
export const S02 = ex('Required changed', 'The star and the word carry the same mark.', `~b0 n:email | t:string <email address> | +P:Required`, 'changes')
export const S03 = ex('Every badge', 'Every right-hand badge the viewer draws, one shape, told apart by colour: neutral, accent (Response / Request only, not expanded), amber (Deprecated), teal (recursive); then required / optional.', `=_0 n:id | t:string <UUID> | i:Response only | P:Required
=_0 n:password | t:string | i:Request only | P:Required
=_0 N:legacyId | t:string | w:Deprecated
=_0 n:children | t:array[Category] | p:recursive
=_0 n:url | t:string | p:never null
=_0 n:tags | t:array[string] | p:never null | p:items never null
=_0 n:grid | t:array[array[integer]] | p:inner lists never null
=_0 n:cells | t:array[array[integer]] | p:inner items never null
=_0 o:#3 | n:note | t:string | p:may be unset
=_0 o:#4 | n:email | t:string | p:one of contact
=_0 n:X-Request-Id | t:string <UUID> | P:Always sent
=_0 n:payload | t:object | i:not expanded
=_0 l:Status | t:enum | p:closed | p:local
=_0 l:@cacheControl | t:directive | p:repeatable
=_0 e:STATUS_UNSPECIFIED | o:0 | p:Default`)
export const S04 = ex('Badges changed', 'A badge that appears or goes away is marked like any changed word.', `~b0 n:id | t:string <UUID> | +i:Response only | P:Required
~d0 N:legacyId | t:string | +w:Deprecated
~r0 n:url | t:string | -p:never null
~b0 n:note | t:string | -p:may be unset | +P:Required`, 'changes')
