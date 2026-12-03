// The entry pipeline of the viewer in Node, stage by stage, on the generated huge operation (docs/.vitepress/examples/generate-huge.ts):
// worker compare, slice, row model, names of both versions, rows → lines, layout (first and after one toggle), and the
// HTML of one window of lines. One size per process.
// usage: npx vpx --expose-gc test/perf/pipeline.ts <small|medium|large> [docs|diff] [repeat]
import { hydrateEntryDiff, hydrateSummary, mergeEntryDiff } from '../../src/core/diff-index'
import { get } from '../../src/core/pointer'
import { graft, isStub } from '../../src/core/slice'
import type { EntryRef } from '../../src/core/types'
import { loadAdapter } from '../../src/formats/registry'
import { fromRows, rowNames, rowValues } from '../../src/lines/adapters/from-rows'
import { readerRows } from '../../src/lines/entry-lines'
import { emptyState, layout } from '../../src/lines/layout'
import { Projection } from '../../src/lines/store/projection'
import { EntryStore } from '../../src/lines/store/store'
import { StructureBuilder } from '../../src/lines/store/structure'
import { Pane } from '../../src/lines/render'
import { DEFAULT_STYLE } from '../../src/lines/style'
import { handle } from '../../src/worker/handle'
import { generateHugeOperationPair } from '../../docs/.vitepress/examples/generate-huge'

const SIZES = { small: { breadth: 60, depth: 4, fanout: 8 }, medium: { breadth: 150, depth: 5, fanout: 9 }, large: { breadth: 300, depth: 5, fanout: 12 } }
const size = (process.argv[2] ?? 'medium') as keyof typeof SIZES
const mode = process.argv[3] === 'docs' ? 'docs' : 'diff'
const repeat = Number(process.argv[4] ?? 3)
const gc = (globalThis as any).gc as (() => void) | undefined
const heap = () => { gc?.(); return process.memoryUsage().heapUsed / 1048576 }

const pair = generateHugeOperationPair(SIZES[size])
const t0 = performance.now()
const res = mode === 'diff'
  ? await handle({ id: 1, type: 'compare', before: { document: pair.before }, after: { document: pair.after } })
  : await handle({ id: 1, type: 'load', input: { document: pair.after } })
const compareMs = performance.now() - t0
if (res.type === 'error') throw new Error(res.message)
const key = mode === 'diff' ? 'merged' : 'after'
const outline = (res as any).outlines[key]
const entry = [...outline.entries.values()].find((e: EntryRef) => e.kind === 'operation' && /PUT/.test(e.badge?.text ?? ''))! as EntryRef
const adapter = await loadAdapter(res.type === 'compared' || res.type === 'loaded' ? res.format : 'openapi')
const summary = res.type === 'compared' ? hydrateSummary(res.summary) : undefined

const time = <T>(f: () => T): [T, number] => { const a = performance.now(); const r = f(); return [r, performance.now() - a] }
const runs: Record<string, number[]> = {}
const add = (k: string, ms: number) => (runs[k] ??= []).push(ms)
let lines: any[] = []
let rowCount = 0
let stubRounds = 0
let views: any[] = []
const base = heap()
for (let r = 0; r < repeat; r++) {
  const a = performance.now()
  const sl = await handle({ id: 2, type: 'slice', doc: key, entry: entry.id, full: process.env.STUBS !== '1' })
  if (sl.type !== 'slice') throw new Error('slice')
  add('slice', performance.now() - a)
  const diff = sl.diff ? hydrateEntryDiff(sl.diff) : undefined
  const view = adapter.entry(sl.doc, entry.id)!
  let [m, rowsMs] = time(() => readerRows(adapter, view, sl.doc, diff))
  // the parts not sent with the slice, loaded and grafted until none is left (what the viewer does)
  let stubMs = 0, rounds = 0
  for (let seen = ''; ; ) {
    const stubs = [...new Set(m.rows.filter((x) => x.stub).map((x) => x.stub!))]
    if (!stubs.length || stubs.join('\n') === seen) break
    seen = stubs.join('\n')
    const t = performance.now()
    const sub = await handle({ id: 4, type: 'subtree', doc: key, pointers: stubs })
    if (sub.type !== 'slice') break
    graft(sl.doc, sub.doc)
    if (diff && sub.diff) mergeEntryDiff(diff, sub.diff, sub.roots, (q) => isStub(get(sl.doc, q)))
    stubMs += performance.now() - t
    const [m2, ms2] = time(() => readerRows(adapter, view, sl.doc, diff))
    m = m2
    rowsMs += ms2
    rounds++
  }
  add('stubs (worker + graft)', stubMs)
  add('rows (all rounds)', rowsMs)
  stubRounds = rounds
  let names: any
  if (mode === 'diff') {
    const slices: Record<string, any> = {}
    for (const k of ['before', 'after'] as const) slices[k] = await handle({ id: 3, type: 'slice', doc: k, entry: entry.id, full: true })
    const [, namesMs] = time(() => {
      const side = (k: 'before' | 'after') => { const s = slices[k]; const v = adapter.entry(s.doc, entry.id); return v ? readerRows(adapter, v, s.doc, undefined).rows : undefined }
      const b = side('before'), af = side('after')
      names = { before: b && rowNames(b), after: af && rowNames(af), afterValues: af && rowValues(af) }
    })
    add('names (both versions)', namesMs)
  }
  const [ls, linesMs] = time(() => fromRows({ format: res.type === 'compared' || res.type === 'loaded' ? res.format : 'openapi', view, rows: m.rows, doc: m.document, diff, problems: sl.problems, status: summary?.entries.get(entry.id)?.status, names, maxLines: Infinity }))
  add('fromRows', linesMs)
  lines = ls
  const view0 = mode === 'diff' ? 'side-by-side' : 'docs'
  const state = emptyState()
  const [vs, layoutMs] = time(() => layout(lines, view0, state, { annotations: true, chevron: 'triangle' }))
  add('layout (first)', layoutMs)
  views = vs
  const toggle = vs.find((v) => v.expandable && v.expanded && v.role === 'field')
  if (toggle) state.open.set(toggle.key, false)
  const [, toggleMs] = time(() => layout(lines, view0, state, { annotations: true, chevron: 'triangle' }))
  add('layout (after a toggle)', toggleMs)
  const [, paneMs] = time(() => Pane(vs.slice(0, 80), { view: view0, style: DEFAULT_STYLE, more: new Set() }, ['before', 'after']))
  add('render 80 lines', paneMs)
  // what the viewer runs instead of layout(): the structure step (in the worker), its store and projection (page)
  const variant = { docs: view0 === 'docs', annotations: true, examples: true, optionsList: false }
  const [chunk, structMs] = time(() => new StructureBuilder(variant).push(lines, true))
  add('structure (StructureBuilder, all lines)', structMs)
  const store = new EntryStore()
  const [, applyMs] = time(() => store.apply(chunk))
  add('store (apply the chunk)', applyMs)
  const [p, projMs] = time(() => new Projection(store, { view: view0 }))
  add('projection (first)', projMs)
  let ti = -1
  for (let k = 1; k < p.count && ti < 0; k++) if (p.isParent(p.visible[k]!)) ti = p.visible[k]!
  const [, ptMs] = time(() => {
    p.toggle(ti, false)
    for (let k = 0; k < 80; k++) p.viewAt(k)
  })
  add('projection toggle + 80 views', ptMs)
  rowCount = m.rows.length
}
const after = heap()
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!
console.log(JSON.stringify({ size, mode, schemaNodes: pair.nodes, compareMs: Math.round(compareMs), rows: rowCount, stubRounds, lines: lines.length, views: views.length, retainedMB: +(after - base).toFixed(1), stages: Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, Math.round(med(v))])) }))
