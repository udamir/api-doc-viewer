import type { Meta } from '@storybook/html-vite'
import { ex } from './kit'

export default { title: 'Components/Description', parameters: { docs: { description: { component: 'Markdown text (paragraphs, lists, tables, code, links) clamped to two lines with Show more; one state per line for both sides. JSON values stay on one line until Show pretty.' } } } } satisfies Meta

export const S01 = ex('Short', '', `=_0 n:name | t:string
=_1 q:The pet's name as the owner calls it.`)
export const S02 = ex('Long', 'Clamped, Show more opens it.', `=_0 n:note | t:string
=_1 q:Free text from the shop. It can hold several paragraphs: delivery instructions, the reason for a return, or anything the customer wrote when the order was placed. The viewer keeps the first two lines and offers Show more, so a long note does not push the next fields out of view. In a diff the state is shared by both sides.`)
export const S03 = ex('JSON example', 'A JSON object or list stays on one line; Show pretty indents it, Show less folds it again.', `=_0 n:payload | t:object
=_1 h:Example | c:{"order":{"id":"7c0e9a2e-11f5-4b8e-9d4c-1c7e5a2b9f00","items":[{"sku":"PET-FOOD-12","quantity":2},{"sku":"PET-TOY-3","quantity":1}],"shipping":{"method":"express","address":{"street":"1 Main St","city":"Springfield"}}}}`)
export const S04 = ex('Markdown table', 'A GitHub-style table: header, separator, rows; colons in the separator align a column. A wide table scrolls on its own.', `=_0 n:Cookie | t:string
=_1 q:The API reads these cookies:\u0004\u0005 Name \u0005 Description \u0005 Required \u0005\u0004\u0005---\u0005---\u0005:---:\u0005\u0004\u0005 ROUTE-ID \u0005 Routing identifier used by the load balancer in front of the service. A new one is issued if it was not sent. \u0005 no \u0005\u0004\u0005 SESSION-ID \u0005 Session identifier returned with the response cookies; send it back with every request of the session. \u0005 yes \u0005`)
export const S05 = ex('Markdown', 'Paragraphs, a list, inline code and a link.', `=_0 n:filter | t:string
=_1 q:Filter expression for the list.\u0004\u0004Supported operators:\u0004- **eq**: equal, for example \`status eq open\`\u0004- **in**: one of a list\u0004\u0004See [the filter guide](https://example.com/filters).`)
export const S06 = ex('JSON example changed', 'Each side keeps its own value; Show pretty opens both at once.', `~a0 n:payload | t:object
~a1 h:Example | -c:{"order":{"id":"7c0e9a2e","items":[{"sku":"PET-FOOD-12","quantity":2}]}} | +c:{"order":{"id":"7c0e9a2e","items":[{"sku":"PET-FOOD-12","quantity":3},{"sku":"PET-TOY-3","quantity":1}]}}`, 'changes')
