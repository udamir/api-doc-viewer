import type { Meta, StoryObj } from '@storybook/html-vite'
import { LinesView, type LinesViewOptions } from '../../src/lines/view'
import type { ViewMode } from '../../src/lines/model'
import { parseLines } from '../../test/helpers/dsl'
import { component } from '../frame'

export default {
  title: 'Components/Examples placed',
  parameters: {
    docs: {
      description: {
        component:
          "A lines view's `examples` option: 'block' (a column beside each section, sticky, with a draggable width; side by side: a block after the section, its before | after under the lines' columns), 'tab' (a Schema | Example tab on each Body / Payload line) and 'sidebar' (a panel beside the lines, Before | After | Diff per example). In a comparison the example's value diff follows the lines' layout: inline lines, the inline body; side by side, before | after (the sidebar's Diff is always inline). Value diffs are display detail: never counted.",
      },
    },
  },
} satisfies Meta

const j = (v: unknown) => JSON.stringify(v)
const petB = { id: 10, name: 'Rex', status: 'available', tags: ['dog'] }
const petA = { id: 10, name: 'Rex', status: 'sold', tags: ['dog', 'adopted'], soldAt: '2026-11-30' }
const DESC_B = 'A friendly, house-trained Labrador who loves long walks on the beach and meeting new people.'
const DESC_A = 'A friendly, house-trained Labrador who loves long walks in the park and meeting new people.'

/** a request, three responses (200 and 404 changed, 500 not), a named example renamed: the comparison */
const CHANGES = `=_0 m:PATCH | n:/pets/{id}
S_0 Request body :: application/json
=_0 n:name | t:string
=_0 n:status | t:string
=_0 n:about | t:string
~a0 z:example | h:Example | -c:${j({ name: 'Rex', status: 'available', about: DESC_B })} | +c:${j({ name: 'Rex', status: 'sold', about: DESC_A })}
R~a 200 OK
=_0 z:▾ | t:Body | c:application/json
=_1 n:id | t:integer
=_1 n:name | t:string
=_1 n:status | t:string
=_1 n:tags | t:array
+n1 n:soldAt | t:string <date>
~a1 z:example | h:Example | -c:${j(petB)} | +c:${j(petA)}
R~a 404 Not found
=_0 z:▾ | t:Body | c:application/json
=_1 n:code | t:integer
=_1 n:message | t:string
~a1 z:example | h:Example | -x:missing | +x:not-found
~a2 z:example | h:Value | -c:${j({ code: 404, message: 'Pet not found' })} | +c:${j({ code: 404, message: 'No pet with this id' })}
=_1 z:example | h:Example | x:gone
=_2 z:example | h:Value | c:${j({ code: 404, message: 'Gone' })}
R=_ 500 Server error
=_0 z:▾ | t:Body | c:application/json
=_1 n:code | t:integer
=_1 z:example | h:Example | c:${j({ code: 500 })}`

/** the documentation of the after version */
const DOCS = CHANGES.split('\n')
  .filter((l) => !/^-/.test(l))
  .map((l) =>
    l
      .replace(/^([^S])(\S)(\d*)/, (_m, a: string, _b: string, d: string) => (a === 'R' ? 'R=_' : `=_${d}`))
      .split(' | ')
      .filter((t) => !t.startsWith('-'))
      .map((t) => (t.startsWith('+') ? t.slice(1) : t))
      .join(' | '),
  )
  .join('\n')

const users = Array.from({ length: 28 }, (_, i) => ({
  id: 1000 + i,
  name: ['Ada Lovelace', 'Alan Turing', 'Grace Hopper', 'Edsger Dijkstra'][i % 4],
  email: `user${1000 + i}@example.com`,
  role: i % 5 === 0 ? 'admin' : 'member',
  quota: { used: 100 + i * 7, limit: 1000 },
}))
const usersAfter = users.map((u) => (u.id === 1007 ? { ...u, role: 'owner' } : u.id === 1022 ? { ...u, email: 'grace@example.org' } : u))

/** a long example: a list of 28 users with two edits (folds, the column sticky while its section scrolls by) */
const LONG = `=_0 m:GET | n:/users
R~a 200 OK
=_0 z:▾ | t:Body | c:application/json
=_1 n:items | t:array
=_1 n:next | t:string
~a1 z:example | h:Example | -c:${j({ items: users, next: null })} | +c:${j({ items: usersAfter, next: null })}
R=_ 400 Bad request
=_0 z:▾ | t:Body | c:application/json
=_1 n:code | t:integer
${Array.from({ length: 30 }, (_, i) => `=_1 n:field${i} | t:string`).join('\n')}
=_1 z:example | h:Example | c:${j({ code: 400 })}`

interface Args {
  view: ViewMode
  examples: NonNullable<LinesViewOptions['examples']>
  dark?: boolean
  dsl?: string
}

function render(a: Args, globals: Record<string, string>): HTMLElement {
  const host = document.createElement('div')
  host.style.cssText = 'height: 760px'
  const dark = a.dark || globals.theme === 'dark'
  new LinesView(host, parseLines(a.dsl ?? (a.view === 'docs' ? DOCS : CHANGES)), {
    view: a.view,
    labels: ['v1.4.0', 'v2.0.0'],
    theme: dark ? 'dark' : 'light',
    examples: a.examples,
    scroll: 'standard',
  })
  return component(host, 'LinesView')
}

const story = (name: string, args: Args): StoryObj<Args> => ({ name, args, render: (a, { globals }) => render(a, globals) })

export const BlockDocs = story('Block · documentation', { view: 'docs', examples: 'block' })
export const BlockInline = story('Block · inline changes', { view: 'inline', examples: 'block' })
export const BlockSideBySide = story('Block · side by side', { view: 'side-by-side', examples: 'block' })
export const BlockDark = story('Block · inline changes, dark', { view: 'inline', examples: 'block', dark: true })
export const TabDocs = story('Tab · documentation', { view: 'docs', examples: 'tab' })
export const TabInline = story('Tab · inline changes', { view: 'inline', examples: 'tab' })
export const TabSideBySide = story('Tab · side by side', { view: 'side-by-side', examples: 'tab' })
export const TabDark = story('Tab · side by side, dark', { view: 'side-by-side', examples: 'tab', dark: true })
export const SidebarDocs = story('Sidebar · documentation', { view: 'docs', examples: 'sidebar' })
export const SidebarInline = story('Sidebar · inline changes', { view: 'inline', examples: 'sidebar' })
export const SidebarSideBySide = story('Sidebar · side by side', { view: 'side-by-side', examples: 'sidebar' })
export const SidebarDark = story('Sidebar · side by side, dark', { view: 'side-by-side', examples: 'sidebar', dark: true })
export const BlockLong = story('Block · a long example, inline changes', { view: 'inline', examples: 'block', dsl: LONG })
export const BlockLongSideBySide = story('Block · a long example, side by side', { view: 'side-by-side', examples: 'block', dsl: LONG })
