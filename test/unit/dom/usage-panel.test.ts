// UsagePanel (src/dom/usage-panel.ts): the links of one entry in sections by kind of link (R-11): `Uses schemas`,
// `Used in operations`, `Used in schemas`, never mixed. Long lists (filter, groups, the 50-row cap), the per-section
// compare summary and marks, the file badge, the empty and failed texts, no intro sentence. Markup contract: a section
// is `section.av-lk-sec[role=group][data-link]` with its head `button.av-lk-sh[aria-expanded]` (the arrow chip
// `.av-lk-dir`, the title `.av-lk-st`, the count `.av-lk-sn`, the summary `.av-lk-sum`); a row is `a.av-lk-i` (the
// name in `.av-lk-t`, the place in `.av-lk-p`, `· N places` in `.av-lk-n2`, the file in `.av-lk-file`, the tag in
// `.av-lk-tag`); groups are `button.av-lk-g[aria-expanded]` with the count in their text; the filter is the sidebar's
// `.av-sb-search input`; `Show N more` is `button.av-lk-more`.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createViewer } from '../../../src/dom/viewer'
import { UsagePanel, type UsageRowInfo } from '../../../src/dom/usage-panel'
import { createSession, type EntryUsage } from '../../../src/session/session'
import type { UsageItem, UsageLink } from '../../../src/worker/protocol'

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
const marks = (items: UsageItem[]) => ({
  added: items.filter((i) => i.change === 'added').length,
  removed: items.filter((i) => i.change === 'removed').length,
})
/** an operation's links: one `uses` section */
const opUsage = (items: UsageItem[]): EntryUsage => schemaUsage({ uses: items }, true)
/** a schema's links: its three sections (an operation: `uses` only) */
const schemaUsage = (by: Partial<Record<UsageLink, UsageItem[]>>, op = false): EntryUsage => {
  const order: UsageLink[] = op ? ['uses'] : ['uses', 'usedInOperations', 'usedInSchemas']
  const sections = order.map((link) => ({ link, items: by[link] ?? [], ...marks(by[link] ?? []) }))
  const all = sections.flatMap((x) => x.items)
  const m = marks(all)
  return { entry: 'x', mode: m.added || m.removed ? 'diff' : 'after', sections, ...m, ms: 0 }
}
const item = (i: number, o: Partial<UsageItem> = {}): UsageItem => ({ entry: `schema S${i}`, place: `Response 200 · .s${i}`, ...o })
const op = (i: number, o: Partial<UsageItem> = {}): UsageItem => item(i, { entry: `GET /o${i}`, ...o })
const rows = (h: ParentNode) => [...h.querySelectorAll<HTMLElement>('a.av-lk-i')]
const heads = (h: ParentNode) => [...h.querySelectorAll<HTMLButtonElement>('button.av-lk-g')]
const sections = (h: ParentNode) => [...h.querySelectorAll<HTMLElement>('section.av-lk-sec')]
const sectionOf = (h: ParentNode, link: UsageLink) => sections(h).find((x) => x.dataset.link === link)!
const more = (h: ParentNode) => h.querySelector<HTMLButtonElement>('button.av-lk-more')
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? ''

describe('sections (R-11)', () => {
  it('an operation shows one section, Uses schemas, with an outgoing arrow and its count', () => {
    const { panel, host } = mount()
    panel.set(opUsage([item(1), item(2)]))
    expect(sections(host).map((x) => x.dataset.link)).toEqual(['uses'])
    const sec = sectionOf(host, 'uses')
    expect(sec.getAttribute('role')).toBe('group')
    expect(sec.getAttribute('aria-label')).toBe('Uses schemas, 2')
    expect(text(sec.querySelector('.av-lk-st'))).toBe('Uses schemas')
    expect(text(sec.querySelector('.av-lk-sn'))).toBe('2')
    const chip = sec.querySelector('.av-lk-dir')!
    expect(chip.getAttribute('aria-hidden')).toBe('true')
    expect(sec.dataset.dir).toBe('out')
    expect(panel.count).toBe(2)
  })

  it('a schema shows Uses schemas, Used in operations, Used in schemas; rows never mixed; arrows per direction', () => {
    const { panel, host } = mount()
    panel.set(schemaUsage({ uses: [item(1, { place: 'Pet.owner' })], usedInOperations: [op(1), op(2)], usedInSchemas: [item(3)] }))
    expect(sections(host).map((x) => [x.dataset.link, x.dataset.dir, x.getAttribute('aria-label')])).toEqual([
      ['uses', 'out', 'Uses schemas, 1'],
      ['usedInOperations', 'in', 'Used in operations, 2'],
      ['usedInSchemas', 'in', 'Used in schemas, 1'],
    ])
    expect(rows(sectionOf(host, 'uses')).map((r) => text(r.querySelector('.av-lk-t')))).toEqual(['S1'])
    expect(rows(sectionOf(host, 'usedInOperations')).map((r) => text(r.querySelector('.av-lk-t')))).toEqual(['GET /o1', 'GET /o2'])
    expect(rows(sectionOf(host, 'usedInSchemas')).map((r) => text(r.querySelector('.av-lk-t')))).toEqual(['S3'])
    // the arrows differ by direction
    const [a, b, c] = sections(host).map((x) => x.querySelector('.av-lk-dir')!.innerHTML)
    expect(a).not.toBe(b)
    expect(b).toBe(c)
    expect(panel.count).toBe(4)
  })

  it('no intro sentence in any case: an operation, a schema, empty, long, compared', () => {
    const intro = /directly|each at its first use|this operation reaches|use this schema/i
    const { panel, host } = mount()
    for (const u of [
      opUsage([item(1)]),
      opUsage([]),
      schemaUsage({ uses: [item(1)], usedInOperations: [op(2)] }),
      schemaUsage({}),
      schemaUsage({ usedInSchemas: Array.from({ length: 40 }, (_, i) => item(i)) }),
      schemaUsage({ usedInOperations: [op(1, { change: 'added' })] }),
    ]) {
      panel.set(u)
      expect(text(host)).not.toMatch(intro)
      expect(host.querySelector('.av-lk-d')).toBeNull()
    }
  })

  it('a section collapses from its head', () => {
    const { panel, host } = mount()
    panel.set(schemaUsage({ uses: [item(1)], usedInOperations: [op(1), op(2)] }))
    const head = sectionOf(host, 'usedInOperations').querySelector<HTMLButtonElement>('button.av-lk-sh')!
    expect(head.getAttribute('aria-expanded')).toBe('true')
    head.click()
    expect(head.getAttribute('aria-expanded')).toBe('false')
    expect(rows(sectionOf(host, 'usedInOperations'))).toHaveLength(0)
    expect(rows(host)).toHaveLength(1)
    head.click()
    expect(rows(sectionOf(host, 'usedInOperations'))).toHaveLength(2)
  })

  it('a row opens with the kind of its section', () => {
    const { panel, host } = mount()
    const seen: unknown[] = []
    panel.on('open', (e) => seen.push(e))
    panel.set(schemaUsage({ uses: [item(1)], usedInOperations: [op(2)] }))
    rows(sectionOf(host, 'usedInOperations'))[0]!.click()
    rows(sectionOf(host, 'uses'))[0]!.click()
    expect(seen).toEqual([
      { entry: 'GET /o2', section: 'usedInOperations' },
      { entry: 'schema S1', section: 'uses' },
    ])
  })
})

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
    panel.set(opUsage(items))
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
    panel.set(opUsage(items))
    const input = host.querySelector<HTMLInputElement>('.av-sb-search input')!
    input.value = 'Problem'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(rows(host)).toHaveLength(12)
  })

  it('T-27 a schema with 54 users: Used in operations 20 and Used in schemas 34, a filter over both', () => {
    const { panel, host } = mount()
    panel.set(
      schemaUsage({
        usedInOperations: Array.from({ length: 20 }, (_, i) => op(i)),
        usedInSchemas: Array.from({ length: 34 }, (_, i) => item(i + 20, { entry: i < 3 ? `schema Thing${i}` : `schema S${i + 20}` })),
      }),
    )
    expect(host.querySelector('.av-sb-search input')).not.toBeNull()
    expect(sections(host).map((x) => text(x.querySelector('.av-lk-sn')))).toEqual(['0', '20', '34'])
    // no sub-groups inside the incoming sections: their kind is the section
    expect(heads(host)).toHaveLength(0)
    const input = host.querySelector<HTMLInputElement>('.av-sb-search input')!
    input.value = 'Thing'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(rows(host)).toHaveLength(3)
    expect(rows(sectionOf(host, 'usedInSchemas'))).toHaveLength(3)
    expect(text(sectionOf(host, 'usedInOperations'))).toContain('No matches.')
  })

  it('T-27 12 items: the operation side is flat without a filter; a schema of 12 links neither', () => {
    const { panel, host } = mount()
    panel.set(opUsage(Array.from({ length: 12 }, (_, i) => item(i, { section: 'Parameters' }))))
    expect(host.querySelector('.av-sb-search')).toBeNull()
    expect(heads(host)).toHaveLength(0)
    expect(rows(host)).toHaveLength(12)
    panel.set(
      schemaUsage({
        usedInOperations: Array.from({ length: 5 }, (_, i) => op(i)),
        usedInSchemas: Array.from({ length: 7 }, (_, i) => item(i)),
      }),
    )
    expect(host.querySelector('.av-sb-search')).toBeNull()
    expect(heads(host)).toHaveLength(0)
    expect(sections(host).map((x) => x.getAttribute('aria-label'))).toEqual([
      'Uses schemas, 0',
      'Used in operations, 5',
      'Used in schemas, 7',
    ])
  })

  it('T-27 400 items in one group: 50 rows and Show 350 more; each press adds 100', () => {
    const { panel, host } = mount()
    panel.set(schemaUsage({ usedInSchemas: Array.from({ length: 400 }, (_, i) => item(i)) }))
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

  it('T-28 1 added and 1 removed among 5 unchanged: the section summary, the tags, the struck removed row, the count without it', () => {
    const { panel, host } = mount()
    panel.set(opUsage(marked(1)))
    const sec = sectionOf(host, 'uses')
    expect(text(sec.querySelector('.av-lk-sum'))).toBe('1 added · 1 removed')
    // the summary is the section's, in its head: no panel-wide line
    expect(sec.querySelector('.av-lk-sh .av-lk-sum')).not.toBeNull()
    expect(host.querySelectorAll('.av-lk-sum')).toHaveLength(1)
    const [added, removed, plain] = rows(host) as [HTMLElement, HTMLElement, HTMLElement]
    expect(text(added.querySelector('.av-lk-tag'))).toBe('added')
    expect(text(removed.querySelector('.av-lk-tag'))).toBe('removed')
    expect(removed.textContent).toContain('old place 1')
    expect(plain.querySelector('.av-lk-tag')).toBeNull()
    expect(added.getAttribute('aria-label')).toMatch(/, added$/)
    expect(removed.getAttribute('aria-label')).toMatch(/, removed$/)
    expect(text(sec.querySelector('.av-lk-sn'))).toBe('6')
    expect(panel.count).toBe(6)
  })

  it('T-28 only removed links: the summary names the non-zero part only', () => {
    const { panel, host } = mount()
    const xs = marked(3).map((x) => (x.change === 'added' ? { ...x, change: undefined } : x)) as UsageItem[]
    panel.set(opUsage(xs))
    expect(text(host.querySelector('.av-lk-sum'))).toBe('3 removed')
    expect(panel.count).toBe(4)
  })

  it('T-28 a schema: each section carries its own summary (Used in operations 4 · 2 added); unchanged sections none', () => {
    const { panel, host } = mount()
    panel.set(
      schemaUsage({
        uses: [item(1)],
        usedInOperations: [op(1), op(2), op(3, { change: 'added' }), op(4, { change: 'added' })],
        usedInSchemas: [item(5, { change: 'removed' }), item(6)],
      }),
    )
    const head = (l: UsageLink) => text(sectionOf(host, l).querySelector('.av-lk-sh'))
    expect(head('usedInOperations')).toBe('Used in operations 4 · 2 added')
    expect(head('usedInSchemas')).toBe('Used in schemas 1 · 1 removed')
    expect(head('uses')).toBe('Uses schemas 1')
    expect(sectionOf(host, 'uses').querySelector('.av-lk-sum')).toBeNull()
    expect(sectionOf(host, 'usedInOperations').getAttribute('aria-label')).toBe('Used in operations, 4, 2 added')
    expect(panel.count).toBe(6)
  })
})

describe('files', () => {
  it('T-29 the file badge shows only on rows of another file than the viewed entry’s', () => {
    const { panel, host } = mount({ 'schema Money': 'common', 'schema Address': 'common', 'schema Order': 'orders' }, 'orders')
    panel.set(
      opUsage([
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
    panel.set(opUsage([{ entry: long, place: 'Response 200 · data.items[].attributes.relationships.owner' }]))
    const row = rows(host)[0]!
    expect(row.querySelector('.av-lk-t')!.getAttribute('title')).toBe(long.replace(/^schema /, ''))
    expect(row.querySelector('.av-lk-p')!.getAttribute('title')).toBe('Response 200 · data.items[].attributes.relationships.owner')
  })
})

describe('empty and failed', () => {
  it('T-32 no items: each section stays with 0 and a short None line; a failed request', () => {
    const { panel, host } = mount()
    panel.set(opUsage([]))
    expect(sections(host).map((x) => x.getAttribute('aria-label'))).toEqual(['Uses schemas, 0'])
    expect(text(sectionOf(host, 'uses').querySelector('.av-lk-none'))).toBe('None.')
    expect(panel.count).toBe(0)
    panel.set(schemaUsage({ usedInOperations: [op(1)] }))
    expect(text(sectionOf(host, 'uses').querySelector('.av-lk-none'))).toBe('None.')
    expect(sectionOf(host, 'usedInOperations').querySelector('.av-lk-none')).toBeNull()
    expect(text(sectionOf(host, 'usedInSchemas').querySelector('.av-lk-none'))).toBe('None.')
    panel.fail('worker said no')
    expect(text(host)).toContain('Links could not be computed.')
    expect(host.querySelector('[title*="worker said no"]')).not.toBeNull()
    expect(sections(host)).toHaveLength(0)
    expect(panel.count).toBe(0)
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
