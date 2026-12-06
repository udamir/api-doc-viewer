// Search over a whole document (src/worker/search.ts) and a workspace of several files (src/worker/workspace.ts), in
// Node through the worker's handler: the index build (the first search), query latency, and the load of a workspace.
// usage: npx vpx test/perf/search.ts [big-6000|huge-op-20k|workspace] [diff|docs] [repeat]
import { generateHugeOperationPair } from '../../docs/.vitepress/examples/generate-huge'
import { generateOpenApiPair } from '../../docs/.vitepress/examples/generate'
import type { SearchQuery } from '../../src/core/search'
import { createHandler } from '../../src/worker/handle'
import type { DocKey, Request } from '../../src/worker/protocol'

const which = process.argv[2] ?? 'big-6000'
const mode = process.argv[3] === 'docs' ? 'docs' : 'diff'
const repeat = Number(process.argv[4] ?? 5)
const h = createHandler()
let id = 0
const call = (r: Record<string, unknown>) => h.handle({ ...r, id: ++id } as Request)
const ms = (t0: number) => +(performance.now() - t0).toFixed(1)
const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return { p50: s[Math.floor(s.length / 2)], max: s.at(-1) }
}

if (which === 'workspace') {
  // 20 OpenAPI files of 300 operations (a copy of the generated pair each), sharing nothing; and the five-file example
  const { MULTI_AFTER, MULTI_BEFORE, MULTI_PAIRS } = await import('../../docs/.vitepress/examples/multi-example')
  const { nameFiles, pairFiles } = await import('../../src/core/files')
  const pair = generateOpenApiPair(300)
  const files = Array.from({ length: 20 }, (_, i) => ({ id: `api${i}`, title: `api${i}.json`, path: `api${i}.json`, input: { document: structuredClone(mode === 'diff' ? pair.after : pair.after) } }))
  const before = files.map((f) => ({ ...f, input: { document: structuredClone(pair.before) } }))
  const loads: number[] = []
  for (let r = 0; r < repeat; r++) {
    const t0 = performance.now()
    const res = mode === 'diff' ? await call({ type: 'workspace', before, after: files, pairs: files.map((f) => ({ id: f.id, before: f.id, after: f.id })) }) : await call({ type: 'workspace', files })
    if (res.type !== 'workspace') throw new Error(JSON.stringify(res))
    loads.push(ms(t0))
  }
  const single: number[] = []
  for (let r = 0; r < repeat; r++) {
    const t0 = performance.now()
    await (mode === 'diff' ? call({ type: 'compare', before: { document: pair.before }, after: { document: pair.after } }) : call({ type: 'load', input: { document: pair.after } }))
    single.push(ms(t0))
  }
  const ex: number[] = []
  const b = nameFiles(MULTI_BEFORE())
  const a = nameFiles(MULTI_AFTER())
  const w = (f: ReturnType<typeof nameFiles>[number]) => ({ id: f.id, title: f.title, path: f.path, input: f.source! })
  for (let r = 0; r < repeat; r++) {
    const t0 = performance.now()
    await call({ type: 'workspace', before: b.map(w), after: a.map(w), pairs: pairFiles(b, a, MULTI_PAIRS) })
    ex.push(ms(t0))
  }
  const sq: number[] = []
  await call({ type: 'workspace', files })
  for (let r = 0; r < repeat; r++) {
    let t = 0
    for (const f of files) {
      const t0 = performance.now()
      await call({ type: 'search', docs: ['after'], query: { text: `op${r}` }, file: f.id })
      t += performance.now() - t0
    }
    sq.push(+t.toFixed(1))
  }
  console.log(JSON.stringify({ mode, workspace20x300: stats(loads), oneFileOf300: stats(single), example5files: stats(ex), searchAll20Files: stats(sq) }))
} else {
  let doc: { before: unknown; after: unknown }
  if (which === 'huge-op-20k') doc = generateHugeOperationPair({ breadth: 150, depth: 5, fanout: 9 })
  else doc = generateOpenApiPair(6000)
  const t0 = performance.now()
  const res = mode === 'diff' ? await call({ type: 'compare', before: { document: doc.before }, after: { document: doc.after } }) : await call({ type: 'load', input: { document: doc.after } })
  if (res.type === 'error') throw new Error(res.message)
  const loadMs = ms(t0)
  const docs: DocKey[] = mode === 'diff' ? ['after', 'before'] : ['after']
  const queries: SearchQuery[] = [{ text: 'id' }, { text: 'name' }, { text: 'description' }, { text: 'zzz-none' }, { text: 'string' }, { text: 'Item' }]
  const first = performance.now()
  const r0 = await call({ type: 'search', docs, query: queries[0] })
  if (r0.type !== 'searched') throw new Error(JSON.stringify(r0))
  const firstMs = ms(first)
  const q: Record<string, number[]> = {}
  const hits: Record<string, number> = {}
  for (let r = 0; r < repeat; r++)
    for (const query of queries) {
      const t = performance.now()
      const res = await call({ type: 'search', docs, query })
      if (res.type !== 'searched') throw new Error('search')
      ;(q[query.text] ??= []).push(ms(t))
      hits[query.text] = res.total
    }
  console.log(
    JSON.stringify({
      which,
      mode,
      loadMs,
      firstSearchMs: firstMs,
      indexMs: +r0.ms.index.toFixed(1),
      queries: Object.fromEntries(Object.entries(q).map(([k, v]) => [k, { ...stats(v), matches: hits[k] }])),
      heapMB: +(process.memoryUsage().heapUsed / 1048576).toFixed(0),
    }),
  )
}
