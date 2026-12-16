// The viewer's pure parts: routing and the overview page (the sidebar's tree: test/unit/dom/sidebar.test.ts).
import { describe, expect, it } from 'vite-plus/test'
import { DIFF_TYPES } from '../../../src/core/diff-types'
import { hydrateSummary } from '../../../src/core/diff-index'
import type { ChangeGroup, DiffType } from '../../../src/core/types'
import { buildTree, filterTree, flatten } from '../../../src/dom/sidebar-tree'
import { overviewHeadHtml, pathHtml, tableRows } from '../../../src/dom/viewer/overview'
import { readRoute, writeRoute } from '../../../src/dom/viewer/routing'
import { handle } from '../../../src/worker/handle'
import { allSpecs } from '../../helpers/specs'

const spec = allSpecs().find((s) => s.id === 'openapi/3.1/changes')!

async function compared() {
  const res = await handle({ id: 1, type: 'compare', before: spec.before!, after: spec.after })
  if (res.type !== 'compared') throw new Error('compare failed')
  return { outline: res.outlines.merged!, summary: hydrateSummary(res.summary), format: res.format }
}
describe('routing', () => {
  it('reads and writes the entry and mode, keeping other parameters', () => {
    expect(readRoute('#mode=diff&entry=GET%20%2Fpets')).toEqual({ entry: 'GET /pets', mode: 'diff' })
    expect(readRoute('#mode=nonsense')).toEqual({ entry: undefined, mode: undefined })
    const h = writeRoute('#example=openapi&entry=old', { entry: 'GET /pets', mode: 'before' })
    expect(readRoute(h)).toEqual({ entry: 'GET /pets', mode: 'before' })
    expect(new URLSearchParams(h.slice(1)).get('example')).toBe('openapi')
    expect(writeRoute('#entry=x&mode=diff', {})).toBe('#')
  })
})

describe('T-05 route history fields (D-12)', () => {
  const params = (h: string) => new URLSearchParams(h.replace(/^#/, ''))
  const base = { entry: 'GET /pets', mode: 'after' as const }

  it('T-05 View writes history=<id>; Diff with current writes historyFrom with an empty history; both; none removes them', () => {
    const view = params(writeRoute('#example=x', { ...base, history: { version: 'v1' } } as never))
    expect(view.get('history')).toBe('v1')
    expect(view.has('historyFrom')).toBe(false)
    expect(view.get('example')).toBe('x')
    expect(view.get('entry')).toBe('GET /pets')

    const cur = params(writeRoute('#example=x', { ...base, history: { from: 'v1' } } as never))
    expect(cur.get('historyFrom')).toBe('v1')
    expect(cur.has('history')).toBe(true)
    expect(cur.get('history')).toBe('')

    const both = params(writeRoute('#example=x', { ...base, history: { from: 'a', version: 'b' } } as never))
    expect([both.get('historyFrom'), both.get('history')]).toEqual(['a', 'b'])

    const none = params(writeRoute('#example=x&history=v1&historyFrom=v0', base))
    expect(none.has('history')).toBe(false)
    expect(none.has('historyFrom')).toBe(false)
    expect(none.get('example')).toBe('x')
  })

  it('T-05 readRoute reads each form back; the round trip is equal', () => {
    expect(readRoute('#entry=x&history=v1')).toMatchObject({ history: { version: 'v1' } })
    expect(readRoute('#historyFrom=v1&history=')).toMatchObject({ history: { from: 'v1' } })
    expect(readRoute('#historyFrom=a&history=b')).toMatchObject({ history: { from: 'a', version: 'b' } })
    expect((readRoute('#entry=x&mode=diff') as { history?: unknown }).history).toBeUndefined()
    for (const history of [{ version: 'v1' }, { from: 'v1' }, { from: 'a', version: 'b' }]) {
      const h = writeRoute('#example=x', { ...base, history } as never)
      expect(readRoute(h)).toEqual({ ...base, history })
    }
  })
})

describe('overview', () => {
  it('the head: the totals of a comparison and its labels, escaped', async () => {
    const { outline, summary, format } = await compared()
    const html = overviewHeadHtml({ format, outline: { ...outline, title: 'A <b>title</b>' }, summary, label: 'v1 → v2' })
    expect(html).toContain('A &lt;b&gt;title&lt;/b&gt;')
    expect(html).toContain('<div class="av-ov-sub">v1 → v2</div>')
    // a counter per change type the comparison has, none for the others
    DIFF_TYPES.forEach((d, i) => expect(html.includes(`av-t-${d}`)).toBe(summary.totalsDeduped[i]! > 0))
    expect(summary.totalsDeduped.some((n) => n === 0)).toBe(true)
    // the document's own version is not a version label
    expect(outline.version).toBeTruthy()
    expect(html).not.toContain(`v${outline.version}`)
    expect(html).not.toContain('av-ov-ver')
    const docs = overviewHeadHtml({ format, outline })
    expect(docs).not.toContain('av-ov-sub')
    expect(docs).not.toContain(outline.version!)
    expect(docs).toContain('av-ov-stats')
  })

  it("the table's rows: the sidebar's folders as groups, opened entries with their description and changes", async () => {
    const { outline, summary } = await compared()
    const tree = buildTree({ outline, summaries: summary.entries, grouping: 'tag' })
    const filtered = filterTree(tree, '', { changedOnly: true, statuses: [], severities: [] })
    const base = { filtered, diff: true, open: new Set<string>(), changes: new Map(), types: new Set(DIFF_TYPES) }
    const rows = tableRows(base)
    expect(rows.slice(0, 2).map((r) => r.k)).toEqual(['head', 'cols'])
    // every row of the filtered tree, in its order
    const leaves = flatten(filtered, new Map(), true).filter((r) => r.k === 'leaf')
    // no document level (the document's own entry, though changed: the head has it), every row of the filtered tree
    expect(filtered.docs!.map((l) => l.id)).toEqual(['document'])
    expect(rows.filter((r) => r.k === 'entry').map((r) => (r.k === 'entry' ? r.l.id : ''))).toEqual(
      leaves.map((r) => (r.k === 'leaf' ? r.l.id : '')),
    )
    // a group counts the rows listed under it
    const groups = rows.filter((r) => r.k === 'group')
    expect(groups.length).toBeGreaterThan(0)
    for (const gr of groups)
      if (gr.k === 'group')
        expect(gr.count).toBe(
          rows.filter(
            (r) =>
              r.k === 'entry' &&
              r.key.startsWith(`e:${gr.n.f.id}`) &&
              (r.key[`e:${gr.n.f.id}`.length] === ':' || r.key[`e:${gr.n.f.id}`.length] === '/'),
          ).length,
        )
    // opened: its changes wait, then come (of the types listed)
    const first = rows.find((r) => r.k === 'entry' && r.expandable)!
    const id = first.k === 'entry' ? first.l.id : ''
    const open = new Set([first.key])
    expect(tableRows({ ...base, open }).find((r) => r.k === 'note')?.k).toBe('note')
    const g = (type: DiffType, key: string): ChangeGroup => ({
      key,
      type,
      action: 'replace',
      description: key,
      scope: '',
      count: 1,
      path: '/x',
      pointers: ['/x'],
    })
    const changes = new Map([[id, [g('breaking', 'a'), g('annotation', 'b')]]])
    const opened = tableRows({ ...base, open, changes })
    expect(opened.filter((r) => r.k === 'change').map((r) => (r.k === 'change' ? r.g.key : ''))).toEqual(['a', 'b'])
    const onlyBreaking = tableRows({ ...base, open, changes, types: new Set<DiffType>(['breaking']) })
    expect(onlyBreaking.filter((r) => r.k === 'change').length).toBe(1)
    // a long description: a row of its own when opened (documentation: what opens an entry)
    const docs = filterTree(buildTree({ outline, grouping: 'tag' }), '', undefined)
    const long = 'word '.repeat(60).trim()
    const facts = new Map([[id, { d: long }]])
    const drows = tableRows({ filtered: docs, diff: false, open: new Set(), changes: new Map(), facts, types: new Set(DIFF_TYPES) })
    const e = drows.find((r) => r.k === 'entry' && r.l.id === id)!
    expect(e.k === 'entry' && e.expandable).toBe(true)
    const withDesc = tableRows({
      filtered: docs,
      diff: false,
      open: new Set([e.key]),
      changes: new Map(),
      facts,
      types: new Set(DIFF_TYPES),
    })
    expect(withDesc.find((r) => r.k === 'desc')).toMatchObject({ text: long })
  })

  it('a path with its parameters marked', () => {
    expect(pathHtml('/pets/{petId}/photos')).toBe('/pets/<span class="av-ovt-param">{petId}</span>/photos')
    expect(pathHtml('/a/:id/<b>')).toBe('/a/<span class="av-ovt-param">:id</span>/&lt;b&gt;')
  })
})
