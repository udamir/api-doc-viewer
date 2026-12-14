// The usage index and the `usage` request (src/worker/usage.ts, usage-request.ts, usage-files.ts) in Node through the
// worker's handler: the build (the first request of a load), a query on the built index, and the join of a 200-file set.
// Exits 1 when a gate of the design (002 T-36) is missed: build p50 <= 15 ms (huge-op-20k) and <= 100 ms (6,000
// operations), the users of `Error` <= 10 ms. The numbers go into docs/guide/performance.md.
// usage: npx vpx test/perf/usage.ts [repeat]
import { generateHugeOperationPair } from '../../docs/.vitepress/examples/generate-huge'
import { generateOpenApiPair } from '../../docs/.vitepress/examples/generate'
import type { SetFile } from '../../src/core/sets'
import { createSession } from '../../src/session/session'
import { createHandler } from '../../src/worker/handle'
import type { Request, UsageResponse } from '../../src/worker/protocol'
import { store } from '../../src/worker/store'

const repeat = Number(process.argv[2] ?? 7)
let failures = 0
let id = 0
const ms = (t0: number) => +(performance.now() - t0).toFixed(1)
const p50 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!
const gate = (what: string, got: number, max: number) => {
  const ok = got <= max
  if (!ok) failures++
  console.log(`  ${ok ? '✓' : '✗'} ${what}: ${got} ms (gate ${max} ms)`)
}

/** a usage request of an entry; an error response is a failure of the run */
async function usage(h: ReturnType<typeof createHandler>, entry: string): Promise<UsageResponse> {
  const r = await h.handle({ id: ++id, type: 'usage', doc: 'after', entry } as Request)
  if (r.type !== 'usage') throw new Error(r.type === 'error' ? `usage of ${entry}: ${r.message}` : `usage of ${entry}: ${r.type}`)
  return r
}

/** the build: a fresh load, then the first usage request (builds the index); the query: a second request on it */
async function measure(label: string, doc: unknown, buildGate: number, queryEntry?: string, queryGate?: number) {
  const build: number[] = []
  const query: number[] = []
  let items = 0
  for (let i = 0; i < repeat; i++) {
    const h = createHandler()
    const loaded = await h.handle({ id: ++id, type: 'load', input: { document: structuredClone(doc) } as never })
    if (loaded.type !== 'loaded') throw new Error(loaded.type === 'error' ? loaded.message : loaded.type)
    const entries = [...loaded.outlines.after!.entries.values()]
    const op = entries.find((e) => e.kind === 'operation')
    if (!op) throw new Error(`${label}: no operation`)
    const t0 = performance.now()
    const first = await usage(h, op.id)
    build.push(ms(t0))
    items = first.sections[0]!.items.length
    if (queryEntry) {
      const t1 = performance.now()
      const users = await usage(h, queryEntry)
      query.push(ms(t1))
      if (!users.sections.some((x) => x.link !== 'uses' && x.items.length)) throw new Error(`${label}: ${queryEntry} has no users`)
    }
  }
  console.log(`${label}: first operation lists ${items} schemas`)
  gate(`${label} build + first request, p50`, p50(build), buildGate)
  if (queryEntry) gate(`${label} users of ${queryEntry}, p50`, p50(query), queryGate!)
}

const huge = generateHugeOperationPair({ breadth: 150, depth: 5, fanout: 9 })
await measure('huge-op-20k', huge.after, 15)
await measure('6,000 operations', generateOpenApiPair(6000).after, 100, 'schema Error', 10)

// ---- a set of 200 files: 20 OpenAPI roots, 180 fragments of shared schemas ----------------------------------------------------
const ROOTS = 20
const PER_ROOT = 9
// each fragment's schema uses the next fragment of its root (a chain of 9 files: the workspace allows 32 levels)
const fragment = (i: number) =>
  `components:\n  schemas:\n    S${i}:\n      type: object\n      properties:\n        id: { type: string }\n` +
  ((i + 1) % PER_ROOT ? `        next: { $ref: './f${i + 1}.yaml#/components/schemas/S${i + 1}' }\n` : '')
const root = (r: number) => {
  const lines = ['openapi: 3.1.0', `info: { title: API ${r}, version: '1' }`, 'paths:']
  for (let k = 0; k < PER_ROOT; k++) {
    const f = r * PER_ROOT + k
    lines.push(`  /r${r}/f${k}:`, '    get:', '      responses:', "        '200':", '          description: ok', '          content:', '            application/json:', `              schema: { $ref: '../fragments/f${f}.yaml#/components/schemas/S${f}' }`)
  }
  return lines.join('\n') + '\n'
}
const files: SetFile[] = []
for (let r = 0; r < ROOTS; r++) files.push({ path: `specs/roots/api${r}.yaml`, text: root(r), content: `root-${r}` })
for (let f = 0; f < ROOTS * PER_ROOT; f++) files.push({ path: `specs/fragments/f${f}.yaml`, text: fragment(f), content: `frag-${f}` })
const join: number[] = []
const rest: number[] = []
for (let i = 0; i < repeat; i++) {
  store.clear()
  const s = createSession(undefined, { worker: false })
  const info = await s.load({ set: { files, root: 'specs' } })
  const keys = info.files!.flatMap((f) => [...(s.outline('after', f.id)?.entries.values() ?? [])].filter((e) => e.kind === 'operation').map((e) => e.id))
  if (!keys.length) throw new Error('the set shows no operation')
  const t0 = performance.now()
  const first = await s.usage(keys[0]!)
  join.push(ms(t0))
  if (!first.sections[0]?.items.length) throw new Error('the first operation of the set lists nothing')
  const t1 = performance.now()
  for (const k of keys.slice(1)) await s.usage(k)
  rest.push(ms(t1))
  s.destroy()
}
console.log(`200-file set: first request (the join) p50 ${p50(join)} ms; the other ${ROOTS * PER_ROOT - 1} operations p50 ${p50(rest)} ms`)

console.log(failures ? `\n${failures} gate(s) missed` : '\nall gates passed')
process.exit(failures ? 1 : 0)
