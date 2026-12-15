// The overview's endpoints table (src/dom/viewer/overview-table.ts) in the main viewer: a tree grid of the sidebar's
// folders and entries with their columns per format, an entry opened to its description and changes, a click on an
// entry or a change, the keys, the sidebar's grouping and filters followed, and a virtual list on a large document.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { JSON_SCHEMA } from '../../../docs/.vitepress/examples/jsonschema-example'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'
import { narrow } from '../../helpers/narrow'
import type { VirtualList } from '../../../src/dom/virtual-list'

type VirtualListOptions = ConstructorParameters<typeof VirtualList>[0]

// T-08 reads the overview list's options (its `isVariable` and its height index) as the viewer built them
const lists: VirtualListOptions[] = []
vi.mock('../../../src/dom/virtual-list', async (original) => {
  const m = await original<typeof import('../../../src/dom/virtual-list')>()
  class Spy extends m.VirtualList {
    constructor(o: VirtualListOptions) {
      super(o)
      if (o.className === 'av-ovt-rows') lists.push(o)
    }
  }
  return { ...m, VirtualList: Spy }
})

const ex = (id: string) => [...EXAMPLES, ...JSON_SCHEMA].find((e) => e.id === id)!
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

async function viewerOn(input: Parameters<Session['load']>[0]): Promise<{ el: HTMLElement; v: Viewer; s: Session }> {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  const el = host()
  el.style.height = '600px'
  const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag', routing: 'none' })
  cleanups.push(() => v.destroy())
  await until(() => el.querySelectorAll('.av-ovt-entry').length > 0)
  return { el, v, s }
}
const rows = (el: HTMLElement, sel = '[role="row"]') =>
  [...el.querySelectorAll<HTMLElement>(`.av-ovt ${sel}`)].sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i))
const cells = (r: HTMLElement) => [...r.querySelectorAll<HTMLElement>(':scope > [role="gridcell"], :scope > [role="columnheader"]')]
const text = (x: Element) => (x.textContent ?? '').replace(/\s+/g, ' ').trim()
const entryRow = (el: HTMLElement, name: string) => rows(el, '.av-ovt-entry').find((r) => text(cells(r)[1]!) === name)
const groupText = (r: HTMLElement) => `${text(r.querySelector('b')!)} ${text(r.querySelector('.av-ovt-n')!)}`
const keydown = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))

/** a small API with descriptions and query parameters */
const shop = (version = '1.0.0', changed = false) => ({
  openapi: '3.1.0',
  info: { title: 'Shop', version },
  tags: [{ name: 'Orders' }, { name: 'Admin' }, { name: 'Admin/Users' }],
  paths: {
    '/orders': {
      get: {
        tags: ['Orders'],
        summary: 'List orders',
        description: `Lists **orders**, newest first. ${'More words about paging and filters. '.repeat(6)}`,
        parameters: [
          { name: 'limit', in: 'query' },
          { name: 'status', in: 'query', required: true },
        ],
      },
      post: { tags: ['Orders'], summary: 'Create order', ...(changed ? { deprecated: true } : {}) },
    },
    '/orders/{orderId}': {
      get: {
        tags: ['Orders'],
        operationId: 'getOrder',
        parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: changed ? 'string' : 'integer' } }],
      },
    },
    '/admin/users/{id}': { get: { tags: ['Admin/Users'], summary: 'Get user', description: 'One user.' } },
  },
})

/** a recursive model: Node holds Node[] and Other, Other points back to Node; the after side changes both */
const cyclic = (changed: boolean) => ({
  openapi: '3.0.3',
  info: { title: 'Cycles', version: changed ? '2' : '1' },
  paths: {
    '/nodes': {
      get: {
        summary: 'List nodes',
        responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } } } },
      },
      put: {
        summary: 'Replace nodes',
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Node' } } } },
        responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Other' } } } } },
      },
    },
  },
  components: {
    schemas: {
      Node: {
        type: 'object',
        properties: {
          name: { type: changed ? 'integer' : 'string' },
          children: { type: 'array', items: { $ref: '#/components/schemas/Node' } },
          other: { $ref: '#/components/schemas/Other' },
        },
      },
      Other: {
        type: 'object',
        properties: { back: { $ref: '#/components/schemas/Node' }, x: { type: 'string', ...(changed ? { format: 'uuid' } : {}) } },
      },
    },
  },
})

describe('the overview table', () => {
  it('documentation: a tree grid with headers, group rows as the sidebar, the columns of an entry', async () => {
    const { el, v } = await viewerOn({ document: shop() })
    const grid = el.querySelector('.av-ovt [role="treegrid"]')!
    expect(grid.getAttribute('aria-label')).toBe('Endpoints')
    const head = rows(el, '.av-ovt-cols')[0]!
    expect(cells(head).map(text)).toEqual(['Open', 'Name', 'Method', 'Path', 'Description'])
    expect(cells(head).every((c) => c.getAttribute('role') === 'columnheader')).toBe(true)
    // the head row: the document's title
    expect(text(rows(el, '.av-ovt-head')[0]!)).toContain('Shop')
    // groups as the sidebar's folders (Admin holds only Admin/Users: one folder)
    expect(rows(el, '.av-ovt-group').map(groupText)).toEqual(['Orders 3', 'Admin/Users 1'])
    const list = entryRow(el, 'List orders')!
    const c = cells(list)
    expect(text(c[2]!)).toBe('GET')
    expect(c[3]!.innerHTML).toBe('/orders')
    expect(cells(entryRow(el, 'getOrder')!)[3]!.querySelector('.av-ovt-param')!.textContent).toBe('{orderId}')
    await until(() => text(cells(entryRow(el, 'List orders')!)[4]!) !== '')
    // no document-level row (the document's own entry), no query column
    expect(rows(el, '.av-ovt-entry').map((r) => r.querySelector('.av-ovt-name')!.getAttribute('data-entry'))).not.toContain('document')
    expect(el.querySelector('.av-ovt-q, .av-ovt-qs')).toBeNull()
    // the description as text, cut, the whole of it in the tooltip
    const d = cells(entryRow(el, 'List orders')!)[4]!
    expect(text(d)).toMatch(/^Lists orders, newest first\. .*…$/)
    expect(d.title).toContain('More words about paging')
    expect(d.innerHTML).not.toContain('**')
    // a long description opens to a row of its own
    const row = entryRow(el, 'List orders')!
    expect(row.getAttribute('aria-expanded')).toBe('false')
    row.querySelector<HTMLButtonElement>('.av-ovt-x')!.click()
    await until(() => rows(el, '.av-ovt-descrow').length === 1)
    expect(entryRow(el, 'List orders')!.getAttribute('aria-expanded')).toBe('true')
    // a short one does not open: a click on the row opens the entry
    cells(entryRow(el, 'Get user')!)[3]!.click()
    expect(v.state().entry).toBe('GET /admin/users/{id}')
  })

  it('a click on a name opens the entry; the keys move, open, close and open the entry', async () => {
    const { el, v } = await viewerOn({ document: shop() })
    entryRow(el, 'getOrder')!.querySelector<HTMLElement>('.av-ovt-name')!.click()
    expect(v.state().entry).toBe('GET /orders/{orderId}')
    v.navigate({ entry: undefined })
    await until(() => !!entryRow(el, 'List orders'))
    const vp = el.querySelector<HTMLElement>('.av-ovt [role="treegrid"]')!
    vp.focus()
    // the cursor is on the row clicked last
    expect(vp.getAttribute('aria-activedescendant')).toBe(entryRow(el, 'getOrder')!.id)
    keydown(vp, 'ArrowUp')
    keydown(vp, 'ArrowUp')
    expect(vp.getAttribute('aria-activedescendant')).toBe(entryRow(el, 'List orders')!.id)
    keydown(vp, 'ArrowRight')
    await until(() => entryRow(el, 'List orders')!.getAttribute('aria-expanded') === 'true')
    keydown(vp, 'ArrowLeft')
    await until(() => entryRow(el, 'List orders')!.getAttribute('aria-expanded') === 'false')
    keydown(vp, 'ArrowDown')
    expect(vp.getAttribute('aria-activedescendant')).toBe(entryRow(el, 'Create order')!.id)
    keydown(vp, 'Enter')
    expect(v.state().entry).toBe('POST /orders')
  })

  it('a comparison: changed only, a column of changes, an entry opened to its changes, a change shown at its line', async () => {
    const { el, v } = await viewerOn({ before: { document: shop() }, after: { document: shop('2.0.0', true) }, labels: ['1', '2'] })
    expect(cells(rows(el, '.av-ovt-cols')[0]!).map(text).at(-1)).toBe('Changes')
    // changed only: the unchanged entries are not listed
    expect(rows(el, '.av-ovt-entry').map((r) => text(cells(r)[1]!))).toEqual(['Create order', 'getOrder'])
    // the document's own entry changed (its version): no row, a link in the head that opens it at its lines
    const doc = el.querySelector<HTMLElement>('.av-ovt-head .av-ov-docopen[data-entry="document"]')!
    expect(doc.nextElementSibling!.textContent).toMatch(/^\d+ changes?$/)
    doc.click()
    expect(v.state().entry).toBe('document')
    v.navigate({ entry: undefined })
    await until(() => !!entryRow(el, 'getOrder'))
    const get = entryRow(el, 'getOrder')!
    expect(get.querySelector('.av-ovt-ch .av-dot.av-t-breaking')).toBeTruthy()
    // opened: its changes, asked for when it opens
    get.querySelector<HTMLButtonElement>('.av-ovt-x')!.click()
    await until(() => rows(el, '.av-ovt-change').length > 0)
    const change = rows(el, '.av-ovt-change')[0]!
    expect(change.getAttribute('aria-level')).toBe(String(Number(get.getAttribute('aria-level')) + 1))
    expect(text(change)).toMatch(/orderId/)
    // a click on it: the entry opens at the change's line
    change.click()
    await until(() => v.state().entry === 'GET /orders/{orderId}')
    await until(() => [...el.querySelectorAll('.av-lines .lb-pane > [data-k]')].some((x) => (x.textContent ?? '').includes('orderId')))
    // back on the overview: the filters of the viewer apply to the counts and the changes listed
    v.navigate({ entry: undefined })
    await until(() => !!entryRow(el, 'getOrder'))
    v.setFilters(['deprecated'])
    await until(() => rows(el, '.av-ovt-entry').every((r) => !r.querySelector('.av-ovt-ch .av-t-breaking')))
    expect(rows(el, '.av-ovt-entry').map((r) => text(cells(r)[1]!))).toEqual(['Create order'])
  })

  it('each change once: a change in a recursive type reached through several usages is one row, counted once', async () => {
    const { el, v, s } = await viewerOn({ before: { document: cyclic(false) }, after: { document: cyclic(true) }, labels: ['1', '2'] })
    const id = 'GET /nodes'
    const list = (await s.changes([id])).get(id)!
    // the type change of `name` is reported at every usage of Node (the response, children[], other.back…)
    const sum = s.info!.summary!.entries.get(id)!
    expect(sum.counts.reduce((a, b) => a + b, 0)).toBeGreaterThan(list.length)
    expect(new Set(list.map((g) => g.key)).size).toBe(list.length)
    expect(new Set(list.map((g) => g.description)).size).toBe(list.length)
    expect(sum.distinct!.reduce((a, b) => a + b, 0)).toBe(list.length)
    // the overview: the row's counts are the distinct changes; opened, one row per change, no "via …"
    const row = entryRow(el, 'List nodes')!
    const counted = [...row.querySelectorAll('.av-ovt-ch .av-cnt')].reduce((n, c) => n + Number(text(c)), 0)
    expect(counted).toBe(list.length)
    row.querySelector<HTMLButtonElement>('.av-ovt-x')!.click()
    await until(() => rows(el, '.av-ovt-change').length > 0)
    const changes = rows(el, '.av-ovt-change')
    expect(changes.length).toBe(list.length)
    expect(new Set(changes.map(text)).size).toBe(changes.length)
    expect(el.querySelector('.av-ovt .av-corigin')).toBeNull()
    expect(changes.some((r) => /\bvia\b|×/.test(text(r)))).toBe(false)
    // the entry head: its counts match its list
    v.navigate({ entry: id })
    // the list starts closed: its badge opens it
    await until(() => !!el.querySelector('.av-entry-head .av-cb-exp'))
    el.querySelector<HTMLElement>('.av-entry-head .av-cb-exp')!.click()
    await until(() => el.querySelectorAll('.av-entry-head .av-group').length > 0)
    const head = el.querySelector('.av-entry-head')!
    const headCounted = [...head.querySelectorAll('.av-cb-counts .av-cnt')].reduce((n, c) => n + Number(text(c)), 0)
    expect(headCounted).toBe(list.length)
    expect(text(head.querySelector('.av-cb-n')!)).toBe(String(list.length))
    // the overview head and the viewer's info count each change once too
    expect(Object.values(v.info()!.counts!)).toEqual([...s.info!.summary!.totalsDeduped])
  })

  it('no badge for a change type with no changes: the head counters and the row counts', async () => {
    const { el, s } = await viewerOn({ before: { document: cyclic(false) }, after: { document: cyclic(true) }, labels: ['1', '2'] })
    const u = s.info!.summary!.totalsDeduped
    const types = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified']
    const stats = [...el.querySelectorAll('.av-ovt-head .av-ov-stat')]
    expect(stats.length).toBe(u.filter((n) => n > 0).length)
    expect(stats.length).toBeLessThan(types.length)
    for (const st of stats) expect(Number(text(st.querySelector('b')!))).toBeGreaterThan(0)
    for (const c of el.querySelectorAll('.av-ovt-ch .av-cnt')) expect(Number(text(c))).toBeGreaterThan(0)
    // no changes at all: no counters, a note
    const s2 = createSession({ before: { document: cyclic(false) }, after: { document: cyclic(false) } }, { worker: false })
    cleanups.push(() => s2.destroy())
    await s2.whenReady()
    const el2 = host()
    el2.style.height = '600px'
    const v2 = createViewer(el2, { session: s2, showSchemas: true, grouping: 'tag', routing: 'none' })
    cleanups.push(() => v2.destroy())
    await until(() => !!el2.querySelector('.av-ovt-head .av-ov-none'))
    expect(el2.querySelector('.av-ovt-head .av-ov-stat')).toBeNull()
    expect(text(el2.querySelector('.av-ovt-head .av-ov-none')!)).toBe('No changes')
  })

  it("follows the sidebar's grouping and change filters", async () => {
    const { el } = await viewerOn({ before: { document: shop() }, after: { document: shop('2.0.0', true) }, labels: ['1', '2'] })
    el.querySelector<HTMLButtonElement>('.av-sb-more')!.click()
    el.querySelectorAll<HTMLButtonElement>('.av-sb-menu [role="menuitemradio"]')[1]!.click()
    await until(() => rows(el, '.av-ovt-group').some((r) => text(r.querySelector('b')!) === 'orders'))
    // the filter popover: every entry, then only the deprecated
    el.querySelector<HTMLButtonElement>('.av-sb-filter')!.click()
    el.querySelector<HTMLInputElement>('.av-sb-pop input[name="only"]')!.click()
    await until(() => rows(el, '.av-ovt-entry').length === 4)
    el.querySelector<HTMLInputElement>('.av-sb-pop input[name="severity"][value="deprecated"]')!.click()
    await until(() => rows(el, '.av-ovt-entry').length === 1)
  })

  it('Flat grouping: no group rows, endpoints by path then method', async () => {
    const { el } = await viewerOn({ document: shop() })
    el.querySelector<HTMLButtonElement>('.av-sb-more')!.click()
    const flat = [...el.querySelectorAll<HTMLButtonElement>('.av-sb-menu [role="menuitemradio"]')].find((b) => b.textContent === 'Flat')!
    flat.click()
    await until(() => rows(el, '.av-ovt-group').length === 0)
    const paths = rows(el, '.av-ovt-entry')
      .filter((r) => ['GET', 'POST', 'PUT', 'PATCH', 'DEL'].includes(text(cells(r)[2]!)))
      .map((r) => text(cells(r)[3] ?? r))
    expect(paths).toEqual([...paths].sort())
  })

  it('every format: its entries, badges and paths; no document or file rows', async () => {
    const gql = await viewerOn(await ex('graphql').after())
    expect(rows(gql.el, '.av-ovt-group').map((r) => text(r.querySelector('b')!))).toEqual(
      expect.arrayContaining(['Queries', 'Mutations', 'Types']),
    )
    const q = rows(gql.el, '.av-ovt-entry').find((r) => text(cells(r)[2]!) === 'QUERY')!
    expect(q).toBeTruthy()
    cleanups
      .splice(0)
      .reverse()
      .forEach((f) => f())
    const asy = await viewerOn(await ex('asyncapi').after())
    const badges = new Set(rows(asy.el, '.av-ovt-entry').map((r) => text(cells(r)[2]!)))
    expect([...badges].some((b) => b === 'SEND' || b === 'RECV')).toBe(true)
    cleanups
      .splice(0)
      .reverse()
      .forEach((f) => f())
    const proto = await viewerOn(await ex('proto').after())
    expect(rows(proto.el, '.av-ovt-entry').some((r) => text(cells(r)[2]!) === 'RPC')).toBe(true)
    expect(rows(proto.el, '.av-ovt-entry').some((r) => text(cells(r)[2]!) === 'FILE')).toBe(false)
    cleanups
      .splice(0)
      .reverse()
      .forEach((f) => f())
    const js = await viewerOn(await ex('jsonschema').after())
    // one section alone (Definitions): no group row
    expect(rows(js.el, '.av-ovt-group')).toEqual([])
    expect(rows(js.el, '.av-ovt-entry').length).toBeGreaterThan(1)
  })

  it('a large document: only the rows in view are drawn', async () => {
    const paths: Record<string, unknown> = {}
    for (let i = 0; i < 2000; i++)
      paths[`/v1/res${i % 40}/items${i}`] = { get: { tags: [`T${i % 40}`], summary: `Item ${i}`, description: `Item number ${i}.` } }
    const { el } = await viewerOn({ document: { openapi: '3.1.0', info: { title: 'Big', version: '1' }, paths } })
    expect(el.querySelector('.av-ovt [role="treegrid"]')!.getAttribute('aria-rowcount')).toBe(String(2 + 40 + 2000))
    expect(rows(el).length).toBeLessThan(80)
  })

  it('sorts by a column within each group: ascending, descending, then the sidebar order; aria-sort; keys on the header row', async () => {
    const { el } = await viewerOn({ before: { document: shop() }, after: { document: shop('2.0.0', true) }, labels: ['1', '2'] })
    el.querySelector<HTMLButtonElement>('.av-sb-filter')!.click()
    el.querySelector<HTMLInputElement>('.av-sb-pop input[name="only"]')!.click()
    await until(() => rows(el, '.av-ovt-entry').length === 4)
    const names = () => rows(el, '.av-ovt-entry').map((r) => text(cells(r)[1]!))
    const sortOf = (col: string) =>
      rows(el, '.av-ovt-cols')[0]!.querySelector(`[data-sort="${col}"]`)!.closest('[role="columnheader"]')!.getAttribute('aria-sort')
    const click = (col: string) => rows(el, '.av-ovt-cols')[0]!.querySelector<HTMLElement>(`[data-sort="${col}"]`)!.click()
    // the sidebar's order (by path, then method), groups kept
    expect(names()).toEqual(['List orders', 'Create order', 'getOrder', 'Get user'])
    expect(sortOf('name')).toBe('none')
    click('name')
    expect(sortOf('name')).toBe('ascending')
    expect(names()).toEqual(['Create order', 'getOrder', 'List orders', 'Get user'])
    click('name')
    expect(sortOf('name')).toBe('descending')
    expect(names()).toEqual(['List orders', 'getOrder', 'Create order', 'Get user'])
    click('name')
    expect(sortOf('name')).toBe('none')
    expect(names()).toEqual(['List orders', 'Create order', 'getOrder', 'Get user'])
    // by method (as a path item lists them), by the most severe change (stable: equal ones keep their order)
    click('method')
    expect(names()).toEqual(['List orders', 'getOrder', 'Create order', 'Get user'])
    click('changes')
    expect(sortOf('changes')).toBe('ascending')
    expect(sortOf('method')).toBe('none')
    expect(names()).toEqual(['getOrder', 'Create order', 'List orders', 'Get user'])
    // the keys: the header row, → to Path, Enter sorts by it
    click('changes')
    click('changes')
    const vp = el.querySelector<HTMLElement>('.av-ovt [role="treegrid"]')!
    vp.focus()
    keydown(vp, 'Home')
    keydown(vp, 'ArrowDown')
    expect(vp.getAttribute('aria-activedescendant')).toBe(rows(el, '.av-ovt-cols')[0]!.id)
    keydown(vp, 'ArrowRight')
    keydown(vp, 'ArrowRight')
    keydown(vp, 'Enter')
    expect(sortOf('path')).toBe('ascending')
    keydown(vp, ' ')
    expect(sortOf('path')).toBe('descending')
    expect(names()).toEqual(['getOrder', 'List orders', 'Create order', 'Get user'])
  })

  it('the column headers stay at the top while the table scrolls under them', async () => {
    const paths: Record<string, unknown> = {}
    for (let i = 0; i < 300; i++) paths[`/items${i}`] = { get: { summary: `Item ${i}` } }
    const { el } = await viewerOn({ document: { openapi: '3.1.0', info: { title: 'Long', version: '1' }, paths } })
    const sticky = el.querySelector<HTMLElement>('.av-ovt-sticky')!
    expect(sticky.hidden).toBe(true)
    expect(sticky.getAttribute('aria-hidden')).toBe('true')
    const sc = (el.querySelector('.av-ovt .lb-vp') as HTMLElement & { __scroller: { scrollTo(y: number): void; flush(): void } }).__scroller
    sc.scrollTo(3000)
    sc.flush()
    expect(sticky.hidden).toBe(false)
    expect([...sticky.querySelectorAll('[data-sort]')].map((b) => b.getAttribute('data-sort'))).toEqual(['name', 'method', 'path'])
    // a sort from the sticky headers
    sticky.querySelector<HTMLElement>('[data-sort="name"]')!.click()
    expect(sticky.querySelector('[data-s="ascending"] [data-sort="name"]')).toBeTruthy()
    sc.scrollTo(0)
    sc.flush()
    expect(sticky.hidden).toBe(true)
  })
})

describe('the overview as cards (T-08)', () => {
  it('t08_cards: entry rows are variable and measured while cards show; fixed heights come back; rows, keys and order stay', async () => {
    const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    // a card is taller than a table row; happy-dom has no layout, so the measuring reads this
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('av-ovt-entry') ? 96 : 0
      },
    })
    cleanups.push(() => {
      if (own) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', own)
      else delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight
      vi.unstubAllGlobals()
    })
    lists.length = 0
    const s = createSession(
      { before: { document: shop() }, after: { document: shop('2.0.0', true) }, labels: ['1', '2'] },
      { worker: false },
    )
    cleanups.push(() => s.destroy())
    await s.whenReady()
    const { el, resize } = await narrow(1300, cleanups, { session: s, entry: false, showSchemas: true, grouping: 'tag' })
    await until(() => el.querySelectorAll('.av-ovt-entry').length > 0)
    const list = lists.at(-1)!
    const indexOfEntries = () => [...el.querySelectorAll<HTMLElement>('.av-ovt-entry')].map((r) => Number(r.dataset.i))
    const keys = () => [...Array(list.count()).keys()].map((i) => list.keyOf(i))
    const keysBefore = keys()
    const ids = indexOfEntries()
    expect(ids.length).toBeGreaterThan(0)
    const h = (i: number) => (list.heights() as unknown as { heightOf(i: number): number }).heightOf(i)
    const fixed = ids.map(h)
    for (const i of ids) expect(list.isVariable?.(i)).toBe(false)

    await resize(390)
    await until(() => ids.every((i) => list.isVariable?.(i) === true))
    await until(() => ids.every((i) => h(i) === 96))
    expect(keys()).toEqual(keysBefore)

    await resize(1300)
    await until(() => ids.every((i) => list.isVariable?.(i) === false))
    expect(ids.map(h)).toEqual(fixed)
    expect(keys()).toEqual(keysBefore)
  })
})
