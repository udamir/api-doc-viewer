import type { Meta, StoryObj } from '@storybook/html-vite'
import type { EntryRef } from '../../src/core/types'
import { EntryStack } from '../../src/dom/stack'
import { parseLines } from '../../test/helpers/dsl'
import { component } from '../frame'
import { ex } from './kit'

export default {
  title: 'Components/Examples in changes',
  parameters: {
    docs: {
      description: {
        component:
          "In a comparison a section's examples are one block in its lines: side by side the before example on the left and the after one on the right, row by row in the two diff columns (a missing side shaded); inline the before value above the after value. Each example carries its status as a whole (added, removed, changed) on its first line, with no severity colours: examples are data. Out of the lines (block, tab, sidebar) see Components/Examples placed.",
      },
    },
  },
} satisfies Meta

const REQUEST = `S_0 Request body :: application/json · required
=_0 n:amount | t:integer | P:Required
~u0 z:example | h:Example | -x:card | +x:card — A card payment
~u1 z:example | h:Value | -c:{"paymentId":"p-1","amount":12.5,"method":"card"} | +c:{"paymentId":"5f0e9a2c-0000-4000-8000-000000000001","amount":1250,"method":"card"}
+n0 z:example | h:Example | x:refund — A refund
+_1 z:example | h:Value | c:{"paymentId":"p-9","amount":-500,"method":"card","refund":true}
-b0 z:example | h:Example | x:cash
-_1 z:example | h:Value | c:{"paymentId":"p-2","amount":7,"method":"cash"}
R=_ 201 Created :: Payment accepted
=_0 z:▾ | t:Body | c:application/json | l:Payment
=_1 n:id | t:string <UUID> | P:Required
=_0 z:example | h:Example | c:{"id":"5f0e9a2c-0000-4000-8000-000000000001"}
R+_ 202 Accepted :: Payment queued
+_0 z:▾ | t:Body | c:application/json | l:Queued
+_1 n:ticket | t:string | P:Required
+_0 z:example | h:Example | c:{"ticket":"q-17"}`

export const S01 = ex(
  'Side by side and inline',
  'A request body with a changed, an added and a removed example, then two responses: an unchanged example and an added one (its response is new). The toolbar picks side by side, inline or both.',
  REQUEST,
  'changes',
)

export const S02 = ex(
  'A changed example only',
  'One example whose title and value changed: the before value on the left, the after value on the right (inline: before above after).',
  `S_0 Request body :: application/json
~u0 z:example | h:Example | -c:{"name":"Rex","tag":"dog"} | +c:{"name":"Rex","tag":"dog","age":3}`,
  'changes',
)

/** a stack of two entries in a comparison, side by side, examples 'sidebar': a column in each open entry, one Before | After | Diff for its examples */
function stacked(g: Record<string, string>): HTMLElement {
  const host = document.createElement('div')
  host.className = 'av-root sb-stack-host'
  host.dataset.theme = g.theme === 'dark' ? 'dark' : 'light'
  const entries: Record<string, { title: string; dsl: string }> = {
    pay: { title: 'POST /payments', dsl: `=_0 m:POST | n:/payments\n${REQUEST}` },
    pet: {
      title: 'PUT /pets/{petId}',
      dsl: `=_0 m:PUT | n:/pets/{petId}\nS_0 Request body :: application/json\n~u0 z:example | h:Example | -c:{"name":"Rex","tag":"dog"} | +c:{"name":"Rex","tag":"dog","age":3}`,
    },
  }
  new EntryStack(host, {
    items: Object.entries(entries).map(([id, x]) => ({ e: { id, kind: 'operation', title: x.title, pointer: '' } as EntryRef, open: true })),
    load: async (e) => parseLines(entries[e.id]!.dsl),
    lines: () => ({ view: g.layout === 'inline' ? 'inline' : 'side-by-side', theme: g.theme === 'dark' ? 'dark' : 'light', legend: false, examples: 'sidebar' }),
    height: 'auto',
    maxHeight: 'none',
    scroll: 'none',
  })
  const root = document.createElement('div')
  root.className = 'sb-stack'
  const head = document.createElement('div')
  head.className = 'sb-head'
  head.innerHTML = '<b>Stacked, side by side</b><span>Two open entries of a stack in a comparison, examples set to “sidebar”: each open entry has its examples column beside its lines, one Before | After | Diff and one JSON | YAML on the row under its heading, for every example.</span>'
  root.append(head, component(host, 'EntryStack'))
  return root
}

export const S03: StoryObj = { name: 'Stacked entries', render: (_a, { globals }) => stacked(globals) }
