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

const blurb = (i: number, w: string) =>
  `Pet ${i}: a friendly, house-trained companion who loves long walks ${w} and meeting new people; vaccinated, chipped and ready for a new home.`
const pets = (w: string) => Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `Pet ${i + 1}`, about: blurb(i + 1, i === 2 ? w : 'on the beach') }))

/**
 * A tall document for the column's divider: a request whose example wraps (its spacer follows the column's width), a
 * response of 40 fields with an added one near its end (a change marker under the spacer), in a short view that scrolls
 */
const TALL = `=_0 m:PUT | n:/pets
S_0 Request body :: application/json
=_0 n:pets | t:array
=_0 n:next | t:string
~a0 z:example | h:Example | -c:${j({ pets: pets('on the beach'), next: null })} | +c:${j({ pets: pets('in the park'), next: null })}
R~a 200 OK
=_0 z:▾ | t:Body | c:application/json
${Array.from({ length: 40 }, (_, i) => (i === 34 ? '+n1 n:adoptedAt | t:string <date>' : `=_1 n:field${i} | t:string`)).join('\n')}
=_1 z:example | h:Example | c:${j({ field0: 'a' })}`

const order = (n: number, o: Record<string, unknown> = {}) => ({
  id: `ord-${n}`,
  items: [
    { sku: 'PET-FOOD-12', qty: 2, price: 18.5 },
    { sku: 'LEASH-RED', qty: 1, price: 12 },
  ],
  shipping: { method: 'standard', address: { line1: '1 Market St', city: 'Oslo', zip: '0150', country: 'NO' } },
  note: 'Leave at the door\nRing twice',
  ...o,
})

/** a request with seven named examples, long names: one changed, one renamed, one added, one removed (the picker's "+N more") */
const MANY = `=_0 m:POST | n:/orders
S_0 Request body :: application/json
=_0 n:id | t:string
=_0 n:items | t:array
=_0 n:shipping | t:object
=_0 n:note | t:string
=_0 z:example | h:Example | x:standard-domestic-order
=_1 z:example | h:Value | c:${j(order(1))}
~u0 z:example | h:Example | x:international-order-with-customs-declaration
~u1 z:example | h:Value | -c:${j(order(2, { customs: { value: 30.5, currency: 'EUR' } }))} | +c:${j(order(2, { customs: { value: 42, currency: 'EUR', hsCode: '2309.10' }, shipping: { method: 'express', address: { line1: '5 Rue de Rivoli', city: 'Paris', zip: '75001', country: 'FR' } } }))}
~u0 z:example | h:Example | -x:gift-wrapped | +x:gift-order-with-a-personal-message
=_1 z:example | h:Value | c:${j(order(3, { gift: { wrap: true, message: 'Happy birthday!' } }))}
=_0 z:example | h:Example | x:subscription-renewal-every-month
=_1 z:example | h:Value | c:${j(order(4, { subscription: { every: 'month', next: '2027-01-05' } }))}
=_0 z:example | h:Example | x:bulk-order-for-a-shelter
=_1 z:example | h:Value | c:${j(order(5, { items: [{ sku: 'PET-FOOD-25', qty: 40, price: 31 }] }))}
+n0 z:example | h:Example | x:pickup-at-the-store-with-no-shipping
+_1 z:example | h:Value | c:${j({ ...order(6), shipping: null, pickup: { store: 'Oslo Central', at: '2026-12-24T10:00:00Z' } })}
-b0 z:example | h:Example | x:cash-on-delivery
-_1 z:example | h:Value | c:${j(order(7, { payment: 'cash' }))}
R=_ 201 Created
=_0 z:▾ | t:Body | c:application/json
=_1 n:id | t:string
=_1 z:example | h:Example | c:${j({ id: 'ord-1', status: 'placed', yes: 'no', on: true, empty: {}, none: [] })}`

/** the documentation of the after version of MANY */
const MANY_DOCS = MANY.split('\n')
  .filter((l) => !/^-/.test(l))
  .map((l) =>
    l
      .replace(/^([^SR])(\S)(\d*)/, (_m, _a: string, _b: string, d: string) => `=_${d}`)
      .split(' | ')
      .filter((t) => !t.startsWith('-'))
      .map((t) => (t.startsWith('+') ? t.slice(1) : t))
      .join(' | '),
  )
  .join('\n')

interface Args {
  view: ViewMode
  examples: NonNullable<LinesViewOptions['examples']>
  dark?: boolean
  dsl?: string
  /** JSON | YAML: the option's mode (default 'json-yaml': a toggle that starts on JSON) */
  format?: 'json' | 'yaml' | 'json-yaml' | 'yaml-json'
  /** the column's share */
  column?: number
  /** a fixed style (block height, sidebar width) */
  style?: LinesViewOptions['style']
  height?: number
  /** the scrollbar (default 'standard') */
  scroll?: 'standard' | 'preview'
}

function render(a: Args, globals: Record<string, string>): HTMLElement {
  const host = document.createElement('div')
  host.style.cssText = `height: ${a.height ?? 760}px`
  const dark = a.dark || globals.theme === 'dark'
  new LinesView(host, parseLines(a.dsl ?? (a.view === 'docs' ? DOCS : CHANGES)), {
    view: a.view,
    labels: ['v1.4.0', 'v2.0.0'],
    theme: dark ? 'dark' : 'light',
    examples: a.examples,
    scroll: a.scroll ?? 'standard',
    // the option's mode: a toggle starts where it says (a reader's pick, kept page-wide, wins over the start)
    exampleFormat: a.format ?? 'json-yaml',
    ...(a.column !== undefined ? { examplesColumn: a.column } : {}),
    ...(a.style ? { style: a.style } : {}),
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

// JSON | YAML: the toggle in each example's title line; YAML draws the same rows with the same marks
export const YamlDocs = story('YAML · documentation, block', { view: 'docs', examples: 'block', format: 'yaml-json' })
export const YamlInline = story('YAML · inline changes, block', { view: 'inline', examples: 'block', format: 'yaml-json' })
export const YamlSideBySide = story('YAML · side by side, block', { view: 'side-by-side', examples: 'block', format: 'yaml-json' })
export const YamlSidebar = story('YAML · side by side, sidebar', { view: 'side-by-side', examples: 'sidebar', format: 'yaml-json' })
export const YamlTabDark = story('YAML · tab, dark', { view: 'inline', examples: 'tab', format: 'yaml-json', dark: true })
// the four modes of exampleFormat: always JSON, always YAML (no toggle), a toggle that starts on JSON / on YAML
export const FormatJson = story("Format · 'json': always JSON, no toggle", { view: 'docs', examples: 'block', format: 'json' })
export const FormatYaml = story("Format · 'yaml': always YAML, no toggle", { view: 'docs', examples: 'block', format: 'yaml' })
export const FormatJsonYaml = story("Format · 'json-yaml' (default): a toggle, starts on JSON", { view: 'docs', examples: 'block', format: 'json-yaml' })
export const FormatYamlJson = story("Format · 'yaml-json': a toggle, starts on YAML", { view: 'docs', examples: 'block', format: 'yaml-json' })
// examples in the lines: the toggle beside Collapse once a value is open (here open from the start)
export const InlineToggleDocs = story('In the lines · JSON | YAML, documentation', {
  view: 'docs',
  examples: 'inline',
  style: { examplesExpanded: true },
})
export const InlineToggleChanges = story('In the lines · JSON | YAML, inline changes', {
  view: 'inline',
  examples: 'inline',
  style: { examplesExpanded: true },
})
export const InlineYamlDocs = story("In the lines · 'yaml-json', documentation, dark", {
  view: 'docs',
  examples: 'inline',
  format: 'yaml-json',
  dark: true,
  style: { examplesExpanded: true },
})
// several named examples: the segmented picker, "+N more" with a list when the names do not fit
export const ManyNamedDocs = story('Named examples · seven, long names, documentation', { view: 'docs', examples: 'block', dsl: MANY_DOCS })
export const ManyNamedInline = story('Named examples · seven, long names, inline changes', { view: 'inline', examples: 'block', dsl: MANY })
export const ManyNamedSideBySide = story('Named examples · seven, side by side', { view: 'side-by-side', examples: 'block', dsl: MANY })
export const ManyNamedTab = story('Named examples · seven, tab', { view: 'inline', examples: 'tab', dsl: MANY })
export const ManyNamedSidebar = story('Named examples · seven, sidebar', { view: 'inline', examples: 'sidebar', dsl: MANY })
// sizes: the column's share, a block's height (its code scrolls inside it), the sidebar's width
export const ColumnWide = story('Resize · the column at 55 %', { view: 'inline', examples: 'block', column: 0.55, dsl: LONG })
export const BlockHeight = story('Resize · a block after the section, 200 px', {
  view: 'side-by-side',
  examples: 'block',
  dsl: LONG,
  style: { examplesHeight: 200 },
})
export const TabHeight = story('Resize · a tab panel, 160 px', { view: 'inline', examples: 'tab', dsl: LONG, style: { examplesHeight: 160 } })
export const SidebarWidth = story('Resize · the sidebar at 520 px', {
  view: 'side-by-side',
  examples: 'sidebar',
  style: { examplesSidebar: 520 },
})
export const ColumnTall = story('Resize · the column of a tall document, preview scrollbar', {
  view: 'inline',
  examples: 'block',
  dark: true,
  dsl: TALL,
  height: 520,
  scroll: 'preview',
})
