// The overview table's worker requests on the generated 6,000-operation comparison: the facts of every entry (each
// mode's document), the change list of every changed entry (`changes`), and `locate` of every change of the first
// 200 changed entries; timings in Node, the requests as the worker answers them.
// usage: npx vpx test/perf/overview-requests.ts [operations=6000]
import { generateOpenApiPair } from '../../docs/.vitepress/examples/generate'
import type { ChangeGroup } from '../../src/core/types'
import { handle } from '../../src/worker/handle'
import type { LocatedResponse, Request } from '../../src/worker/protocol'

const n = Number(process.argv[2] ?? 6000)
const { before, after } = generateOpenApiPair(n)
let id = 0
const ask = async <T>(r: Record<string, unknown>) => (await handle({ ...r, id: ++id } as Request)) as T
const t0 = performance.now()
const res = await handle({ id: ++id, type: 'compare', before: { document: before }, after: { document: after } })
if (res.type !== 'compared') throw new Error(res.type)
const compareMs = performance.now() - t0
const out: Record<string, unknown> = { operations: n, compareMs: Math.round(compareMs) }
for (const doc of ['merged', 'after'] as const) {
  const a = performance.now()
  const f = await ask<{ facts: [string, unknown][] }>({ type: 'facts', doc })
  out[`facts ${doc}`] = { ms: Math.round(performance.now() - a), entries: f.facts.length, kB: Math.round(JSON.stringify(f.facts).length / 1024) }
}
const changed = res.summary.entries.filter(([, s]) => s.changes.length).map(([e]) => e)
let a = performance.now()
const g = await ask<{ groups: [string, ChangeGroup[]][] }>({ type: 'changes', entries: changed })
out.changesAll = { ms: Math.round(performance.now() - a), entries: changed.length, groups: g.groups.reduce((s, [, x]) => s + x.length, 0) }
a = performance.now()
await ask({ type: 'changes', entries: [changed[0]] })
out.changesOne = { ms: +(performance.now() - a).toFixed(1) }
const times: number[] = []
const how: Record<string, number> = {}
for (const [entry, groups] of g.groups.slice(0, 200))
  for (const grp of groups) {
    if (!grp.pointers.length) continue
    const b = performance.now()
    const r = await ask<LocatedResponse>({ type: 'locate', doc: 'merged', entry, opened: [], pointers: grp.pointers })
    times.push(performance.now() - b)
    how[r.how ?? 'none'] = (how[r.how ?? 'none'] ?? 0) + 1
  }
times.sort((x, y) => x - y)
out.locate = { n: times.length, p50: +times[times.length >> 1]!.toFixed(2), p95: +times[Math.floor(times.length * 0.95)]!.toFixed(2), max: +times.at(-1)!.toFixed(1), how }
console.log(JSON.stringify(out, null, 1))
