import type { Meta, StoryObj } from '@storybook/html-vite'
import { renderCase } from '../lib'
import { ex } from './kit'

export default { title: 'Components/Request and responses', parameters: { docs: { description: { component: 'One structure for both: a heading line, then section bars with fields at the top level.' } } } } satisfies Meta

export const S01 = ex('Operation', '', `=_0 m:PUT | n:/pets/{petId}
=_1 h:Summary | x:Replace a pet
S_0 Path :: 1 parameter
=_0 n:petId | t:string <UUID> | P:Required
S_0 Header :: 1 parameter
=_0 n:If-Match | t:string | P:Required
S_0 Request body :: application/json · required
=_0 n:name | t:string | P:Required
R=_ 200 OK :: Pet replaced
=_0 z:▾ | t:Headers
=_1 n:ETag | t:string | P:Always sent
=_0 z:▾ | t:Body | c:application/json | l:Pet
=_1 n:id | t:string <UUID> | i:Response only
R=_ 412 Precondition Failed :: The pet changed since you read it
=_0 z:▾ | t:Body | c:application/problem+json | l:Problem
=_1 n:title | t:string | P:Required`)


const COLLAPSED = `=_0 m:GET | n:/pets/{petId}
S_0 Path :: 1 parameter
=_0 n:petId | t:string <UUID> | P:Required
R=_ 200 OK :: The pet
=_0 z:▾ | t:Body | c:application/json | l:Pet
=_1 n:id | t:string <UUID>
=_1 n:name | t:string
R=_ 429 Too Many Requests
=_0 z:▾ | t:Body | c:application/json | l:Problem
=_1 n:retryAfter | t:integer`

/** the Responses bar closed (clicked once drawn): the bar alone, without the chosen response's "OK The pet" line */
export const S02: StoryObj = {
  name: 'Responses, collapsed',
  render: (_a, { globals }) => {
    const el = renderCase({ title: 'Responses, collapsed', note: 'A closed Responses bar folds the chosen response\'s title line with its content', dsl: COLLAPSED }, 'docs', globals)
    let tries = 0
    const close = () => {
      const bar = [...el.querySelectorAll<HTMLElement>('.lb-rhline[data-act="toggle"]')].find((x) => /Responses/i.test(x.textContent ?? ''))
      if (bar && el.isConnected) {
        if (bar.getAttribute('aria-expanded') === 'true') bar.click()
      } else if (++tries < 120) requestAnimationFrame(close)
    }
    requestAnimationFrame(close)
    return el
  },
}
