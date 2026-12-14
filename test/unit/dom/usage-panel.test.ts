// UsagePanel (src/dom/usage-panel.ts): the links of one entry. Long lists (filter, groups, the 50-row cap), the compare
// marks and summary, the file badge, the empty and failed texts. Markup contract: a row is `a.av-lk-i` (the name in
// `.av-lk-t`, the place in `.av-lk-p`, `· N places` in `.av-lk-n2`, the file in `.av-lk-file`, the tag in `.av-lk-tag`);
// groups are `button.av-lk-g[aria-expanded]` with the count in their text; the summary is `.av-lk-sum`; the filter is
// the sidebar's `.av-sb-search input`; `Show N more` is `button.av-lk-more`.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createViewer } from '../../../src/dom/viewer'
import { UsagePanel, type UsageRowInfo } from '../../../src/dom/usage-panel'
import { createSession, type EntryUsage } from '../../../src/session/session'
import type { UsageItem } from '../../../src/worker/protocol'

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

/** a panel whose entries are `schema X` (kind schema) or `GET /x` (kind operation), files by `files` */
function mount(files: Record<string, string> = {}, file?: string) {
  const host = document.createElement('div')
  document.body.append(host)
  const describe = (entry: string): UsageRowInfo => {
    const op = /^[A-Z]+ /.test(entry)
    return {
      title: entry.replace(/^schema /, ''),
      kind: op ? 'operation' : 'schema',
      badge: { text: op ? entry.split(' ')[0]! : '{}', tone: op ? 'method' : 'shape' },
      ...(files[entry] ? { file: files[entry] } : {}),
    }
  }
  const panel = new UsagePanel(host, { describe, ...(file ? { file } : {}) })
  cleanups.push(() => panel.destroy())
  return { panel, host }
}
const usage = (direction: 'uses' | 'usedBy', items: UsageItem[], added = 0, removed = 0): EntryUsage => ({
  entry: 'x',
  mode: added || removed ? 'diff' : 'after',
  direction,
  items,
  added,
  removed,
  ms: 0,
})
const item = (i: number, o: Partial<UsageItem> = {}): UsageItem => ({ entry: `schema S${i}`, place: `Response 200 · .s${i}`, ...o })
const rows = (h: ParentNode) => [...h.querySelectorAll<HTMLElement>('a.av-lk-i')]
const heads = (h: ParentNode) => [...h.querySelectorAll<HTMLButtonElement>('button.av-lk-g')]
const more = (h: ParentNode) => h.querySelector<HTMLButtonElement>('button.av-lk-more')
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

describe('long lists', () => {
  it('T-27 an operation with 55 schemas in 3 sections: a filter, groups with counts, collapsible; the filter runs over all', () => {
    const { panel, host } = mount()
    const sections = ['Parameters', 'Response 200', 'Response 400']
    const items = Array.from({ length: 55 }, (_, i) =>
      item(i, {
        section: sections[i < 20 ? 0 : i < 40 ? 1 : 2]!,
        entry: i % 5 === 0 && i < 55 ? `schema Problem${i}` : `schema Thing${i}`,
      }),
    )
    panel.set(usage('uses', items))
    expect(host.querySelector('.av-sb-search input')).not.toBeNull()
    expect(heads(host).map((h) => text(h))).toEqual([
      expect.stringMatching(/Parameters.*20/),
      expect.stringMatching(/Response 200.*20/),
      expect.stringMatching(/Response 400.*15/),
    ])
    expect(rows(host)).toHaveLength(55)
    const first = heads(host)[0]!
    expect(first.getAttribute('aria-expanded')).toBe('true')
    first.click()
    expect(first.getAttribute('aria-expanded')).toBe('false')
    expect(rows(host)).toHaveLength(35)
    first.click()
    const input = host.querySelector<HTMLInputElement>('.av-sb-search input')!
    input.value = 'Problem'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(rows(host)).toHaveLength(11)
  })

  it('T-27 the filter keeps exactly the matching 12 of the list', () => {
    const { panel, host } = mount()
    const items = Array.from({ length: 30 }, (_, i) =>
      item(i, { section: 'Response 200', entry: i < 12 ? `schema Problem${i}` : `schema Thing${i}` }),
    )
    panel.set(usage('uses', items))
    const input = host.querySelector<HTMLInputElement>('.av-sb-search input')!
    input.value = 'Problem'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(rows(host)).toHaveLength(12)
  })

  it('T-27 a schema with 54 users: Operations and Schemas groups, a filter', () => {
    const { panel, host } = mount()
    const items = Array.from({ length: 54 }, (_, i) => (i < 20 ? item(i, { entry: `GET /o${i}` }) : item(i)))
    panel.set(usage('usedBy', items))
    expect(host.querySelector('.av-sb-search input')).not.toBeNull()
    expect(heads(host).map((h) => text(h))).toEqual([expect.stringMatching(/Operations.*20/), expect.stringMatching(/Schemas.*34/)])
  })

  it('T-27 12 items: the operation side is flat without a filter; the schema side keeps its two group headings', () => {
    const { panel, host } = mount()
    panel.set(
      usage(
        'uses',
        Array.from({ length: 12 }, (_, i) => item(i, { section: 'Parameters' })),
      ),
    )
    expect(host.querySelector('.av-sb-search')).toBeNull()
    expect(heads(host)).toHaveLength(0)
    expect(rows(host)).toHaveLength(12)
    panel.set(
      usage(
        'usedBy',
        Array.from({ length: 12 }, (_, i) => (i < 5 ? item(i, { entry: `GET /o${i}` }) : item(i))),
      ),
    )
    expect(host.querySelector('.av-sb-search')).toBeNull()
    expect(heads(host).map((h) => text(h))).toEqual([expect.stringMatching(/Operations.*5/), expect.stringMatching(/Schemas.*7/)])
  })

  it('T-27 400 items in one group: 50 rows and Show 350 more; each press adds 100', () => {
    const { panel, host } = mount()
    panel.set(
      usage(
        'usedBy',
        Array.from({ length: 400 }, (_, i) => item(i)),
      ),
    )
    expect(rows(host)).toHaveLength(50)
    expect(text(more(host))).toBe('Show 350 more')
    more(host)!.click()
    expect(rows(host)).toHaveLength(150)
    expect(text(more(host))).toBe('Show 250 more')
    for (let i = 0; i < 3; i++) more(host)!.click()
    expect(rows(host)).toHaveLength(400)
    expect(more(host)).toBeNull()
  })
})

describe('compare marks', () => {
  const marked = (n: number) => {
    const xs = Array.from({ length: 7 }, (_, i) => item(i, { section: 'Response 200' }))
    xs[0] = { ...xs[0]!, change: 'added' }
    for (let i = 1; i <= n; i++) xs[i] = { ...xs[i]!, change: 'removed', place: `old place ${i}` }
    return xs
  }

  it('T-28 1 added and 1 removed among 5 unchanged: the summary, the tags, the struck removed row, the count without it', () => {
    const { panel, host } = mount()
    const xs = marked(1)
    panel.set(usage('uses', xs, 1, 1))
    expect(text(host.querySelector('.av-lk-sum'))).toBe('1 added · 1 removed')
    const [added, removed, plain] = rows(host) as [HTMLElement, HTMLElement, HTMLElement]
    expect(text(added.querySelector('.av-lk-tag'))).toBe('added')
    expect(text(removed.querySelector('.av-lk-tag'))).toBe('removed')
    expect(removed.textContent).toContain('old place 1')
    expect(plain.querySelector('.av-lk-tag')).toBeNull()
    expect(added.getAttribute('aria-label')).toMatch(/, added$/)
    expect(removed.getAttribute('aria-label')).toMatch(/, removed$/)
    expect(panel.count).toBe(6)
  })

  it('T-28 only removed links: the summary names the non-zero part only', () => {
    const { panel, host } = mount()
    const xs = marked(3).map((x) => (x.change === 'added' ? { ...x, change: undefined } : x)) as UsageItem[]
    panel.set(usage('uses', xs, 0, 3))
    expect(text(host.querySelector('.av-lk-sum'))).toBe('3 removed')
    expect(panel.count).toBe(4)
  })
})

describe('files', () => {
  it('T-29 the file badge shows only on rows of another file than the viewed entry’s', () => {
    const { panel, host } = mount({ 'schema Money': 'common', 'schema Address': 'common', 'schema Order': 'orders' }, 'orders')
    panel.set(
      usage('uses', [
        { entry: 'schema Order', place: 'Response 200' },
        { entry: 'schema Money', place: 'Order.total' },
        { entry: 'schema Address', place: 'Order.shipping' },
      ]),
    )
    const badges = rows(host).map((r) => text(r.querySelector('.av-lk-file')))
    expect(badges).toEqual(['', 'common', 'common'])
  })
})

describe('long names', () => {
  it('a row name and place cut with an ellipsis carry their full text in a title (phase-4 verify F13)', () => {
    const { panel, host } = mount()
    const long = 'schema AVeryLongSchemaNameThatDoesNotFitInANarrowColumnAtAll'
    panel.set(usage('uses', [{ entry: long, place: 'Response 200 · data.items[].attributes.relationships.owner' }]))
    const row = rows(host)[0]!
    expect(row.querySelector('.av-lk-t')!.getAttribute('title')).toBe(long.replace(/^schema /, ''))
    expect(row.querySelector('.av-lk-p')!.getAttribute('title')).toBe('Response 200 · data.items[].attributes.relationships.owner')
  })
})

describe('empty and failed', () => {
  it('T-32 no items: the texts of each side; a failed request', () => {
    const { panel, host } = mount()
    panel.set(usage('uses', []))
    expect(text(host)).toContain('This operation uses no schemas.')
    expect(panel.count).toBe(0)
    panel.set(usage('usedBy', []))
    expect(text(host)).toContain('Nothing uses this schema.')
    expect(text(host)).not.toContain('This operation uses no schemas.')
    panel.fail('worker said no')
    expect(text(host)).toContain('Links could not be computed.')
    expect(host.querySelector('[title*="worker said no"]')).not.toBeNull()
    expect(panel.count).toBe(0)
  })

  it('T-32 the descriptions of each side', () => {
    const { panel, host } = mount()
    panel.set(usage('uses', [item(1, { section: 'Parameters' })]))
    expect(text(host)).toContain('Schemas this operation reaches, each at its first use.')
    panel.set(usage('usedBy', [item(1)]))
    expect(text(host)).toContain('Operations and schemas that use this schema directly.')
  })

  it('T-32 a failing request: the tab reads Links without a number and the panel says it could not be computed', async () => {
    const s = createSession(
      {
        text: 'openapi: 3.1.0\ninfo: { title: t, version: "1" }\npaths:\n  /a:\n    get:\n      responses:\n        "200": { description: ok }\n',
        name: 'a.yaml',
      },
      { worker: false },
    )
    cleanups.push(() => s.destroy())
    await s.whenReady()
    s.usage = async () => {
      throw new Error('boom')
    }
    const el = document.createElement('div')
    el.style.height = '800px'
    document.body.append(el)
    const v = createViewer(el, { session: s, routing: 'none', examples: 'panel', showLinks: true })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    v.navigate({ entry: 'GET /a' })
    const tab = () =>
      [...el.querySelectorAll<HTMLElement>('[role="tablist"][aria-label="Sidebar view"] [role="tab"]')].find((t) =>
        t.textContent!.startsWith('Links'),
      )
    await until(() => !!tab())
    await new Promise((r) => setTimeout(r, 50))
    expect(tab()!.textContent!.trim()).toBe('Links')
    tab()!.click()
    await until(() => text(el.querySelector('[role="tabpanel"]')).includes('Links could not be computed.'))
  })
})
