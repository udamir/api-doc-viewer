// The worker's lines request end to end (src/worker/lines.ts): the store the page builds from the streamed chunks
// equals the structure of the entry's one-shot lines; a cancelled stream stops and leaves nothing behind; a part
// opened on demand comes as the entry built again with the lines that were there under their keys.
import { describe, expect, it } from 'vite-plus/test'
import { generateCyclicPair } from '../../../docs/.vitepress/examples/generate-cyclic'
import { generateHugeOperationPair } from '../../../docs/.vitepress/examples/generate-huge'
import { hydrateSummary } from '../../../src/core/diff-index'
import type { ApiInput, EntryRef } from '../../../src/core/types'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines, type DocKey } from '../../../src/lines/entry-lines'
import { EntryStore, PART_KEYS } from '../../../src/lines/store/store'
import { chunkBuffers, StructureBuilder, type Variant } from '../../../src/lines/store/structure'
import { handle } from '../../../src/worker/handle'
import { cancelled, dropProductions } from '../../../src/worker/lines'
import type { LinesChunk, LinesDone, Request } from '../../../src/worker/protocol'
import { sessionSource } from '../../helpers/fixture-lines'
import { dumpStore } from '../../helpers/store-views'
import { allSpecs } from '../../helpers/specs'

async function session(before: ApiInput | undefined, after: ApiInput) {
  dropProductions()
  const res = before ? await handle({ id: 1, type: 'compare', before, after }) : await handle({ id: 1, type: 'load', input: after })
  if (res.type !== 'compared' && res.type !== 'loaded') throw new Error(res.type === 'error' ? res.message : res.type)
  const adapter = await loadAdapter(res.format)
  const summary = res.type === 'compared' ? hydrateSummary(res.summary) : undefined
  const keys: DocKey[] = res.type === 'compared' ? ['merged', 'after'] : ['after']
  return { src: sessionSource(res.format, adapter, res.outlines, summary), keys, outlines: res.outlines }
}

let seq = 100
/** a lines request through handle(), the chunks cloned as postMessage does, applied to a store */
async function stream(req: Omit<Extract<Request, { type: 'lines' }>, 'id'>, onChunk?: (c: LinesChunk, id: number) => void) {
  const id = ++seq
  const store = new EntryStore()
  const done = (await handle({ ...req, id } as Request, (m) => {
    if (m.type !== 'linesChunk') return
    const c = structuredClone(m, { transfer: chunkBuffers(m.chunk) })
    store.apply(c.chunk)
    onChunk?.(c, id)
  })) as LinesDone
  return { store, done, id }
}

const variants = (docs: boolean): Variant[] => [
  { docs, annotations: true, optionsList: false },
  { docs, annotations: false, optionsList: true },
]

describe('worker lines request', () => {
  const specs = allSpecs().filter((s) => !s.id.startsWith('openapi/2.0/'))
  for (const spec of specs)
    it(`e2e ${spec.id}: the streamed store of every entry equals its one-shot structure`, { timeout: 60_000 }, async () => {
      const { src, keys, outlines } = await session(spec.before, spec.after)
      for (const key of keys)
        for (const e of outlines[key]!.entries.values()) {
          if (e.kind === 'document') continue
          const one = await buildEntryLines(src, e, { key })
          if (!one) continue
          for (const v of variants(key !== 'merged')) {
            const { store, done } = await stream({ type: 'lines', doc: key, entry: e.id, opened: [], variant: v, first: 3, chunk: 7 })
            expect(done.type, `${key} ${e.id}`).toBe('linesDone')
            const want = new EntryStore()
            want.apply(new StructureBuilder(v).push(one.lines, true))
            expect(dumpStore(store), `${key} ${e.id} ${JSON.stringify(v)}`).toEqual(dumpStore(want))
          }
        }
    })

  it('a document entry: its parts, one chunk each, and its title', async () => {
    const spec = allSpecs().find((s) => s.id.startsWith('openapi/3.1/'))!
    const { outlines } = await session(spec.before, spec.after)
    const doc = [...outlines.after!.entries.values()].find((e) => e.kind === 'document')!
    const info = await handle({ id: 2, type: 'entryInfo', doc: 'after', entry: doc.id })
    if (info.type !== 'entryInfo') throw new Error(info.type)
    expect(info.parts!.length).toBeGreaterThan(0)
    const { store, done } = await stream({ type: 'lines', doc: 'after', entry: doc.id, opened: [], variant: variants(true)[0]!, part: 0 })
    expect(done.chunks).toBe(1)
    expect(store.n).toBeGreaterThan(0)
  })

  it('stops a cancelled stream between chunks and forgets the cancel', async () => {
    const pair = generateHugeOperationPair({ breadth: 60, depth: 4, fanout: 8 })
    const { outlines } = await session({ document: pair.before }, { document: pair.after })
    const e = [...outlines.merged!.entries.values()].find((x) => x.kind === 'operation' && /PUT/.test(x.badge?.text ?? ''))!
    let chunks = 0
    const { done, id } = await stream(
      { type: 'lines', doc: 'merged', entry: e.id, opened: [], variant: variants(false)[0]!, chunk: 500 },
      (_c, rid) => {
        chunks++
        if (chunks === 2) cancelled.add(rid)
      },
    )
    expect(done.cancelled).toBe(true)
    expect(chunks).toBe(2)
    expect(done.lines).toBeLessThan(13_000)
    expect(cancelled.has(id)).toBe(false)
    // asked again: the lines produced so far are replayed, the producer goes on, the store is the whole entry
    const again = await stream({ type: 'lines', doc: 'merged', entry: e.id, opened: [], variant: variants(false)[0]!, chunk: 500 })
    expect(again.done.cancelled).toBeUndefined()
    expect(again.store.lines).toBe(again.done.lines)
    expect(again.done.lines).toBeGreaterThan(13_000)
  })

  it('a part opened on demand: the entry again, the lines that were there under their keys, new ones from 2^30', async () => {
    const pair = generateCyclicPair()
    const { src, outlines } = await session(undefined, { document: pair.after })
    const e = [...outlines.after!.entries.values()].find((x: EntryRef) => x.kind === 'operation')!
    const v = variants(true)[0]!
    const before = await stream({ type: 'lines', doc: 'after', entry: e.id, opened: [], variant: v })
    const one = (await buildEntryLines(src, e, { key: 'after' }))!.lines
    const at = one.findIndex((l) => l.cycle)
    expect(at).toBeGreaterThan(0)
    const row = one[at]!.cycle!
    const after = await stream({ type: 'lines', doc: 'after', entry: e.id, opened: [row], variant: v })
    const opened = (await buildEntryLines(src, e, { key: 'after', opened: new Set([row]) }))!.lines
    expect(after.done.lines).toBe(opened.length)
    expect(opened.length).toBeGreaterThan(one.length)
    // every key of the store before is still there, naming the same line text; the new lines take the part range
    const text = (s: EntryStore, i: number) => JSON.stringify(s.tokens(i).filter((t) => t.kind !== 'switch'))
    const keysBefore = new Map<string, string>()
    for (let i = 0; i < before.store.n; i++) keysBefore.set(before.store.keyOf(i), text(before.store, i))
    let fresh = 0
    for (let i = 0; i < after.store.n; i++) {
      const k = after.store.keyOf(i)
      const n = Number(k.slice(1))
      if (/^L\d+$/.test(k) && n >= PART_KEYS) fresh++
      else if (keysBefore.has(k) && k !== 'L' + at) expect(text(after.store, i), k).toBe(keysBefore.get(k))
    }
    // at least the lines the part added are new (a line that moved or changed elsewhere may be new too)
    expect(fresh).toBeGreaterThanOrEqual(opened.length - one.length)
    // the part's own line keeps its key: it opens where the reader clicked
    expect(after.store.itemOf('L' + at)).toBeGreaterThanOrEqual(0)
  })
})

describe('schemaExamples in the production key', () => {
  const ops = async () => {
    dropProductions()
    const text = (await import('node:fs')).readFileSync(new URL('../fixtures/usage/ops.yaml', import.meta.url), 'utf8')
    const res = await handle({ id: 1, type: 'load', input: { text, name: 'ops.yaml' } })
    if (res.type !== 'loaded') throw new Error(res.type === 'error' ? res.message : res.type)
  }
  const flag = (on: boolean) => (on ? { schemaExamples: true as const } : {})
  const lines = async (entry: string, on: boolean) => {
    const { done } = await stream({
      type: 'lines',
      doc: 'after',
      entry,
      opened: [],
      variant: { docs: true, annotations: true, optionsList: false },
      ...flag(on),
    })
    return done.lines
  }
  const examples = async (entry: string, on: boolean) => {
    const r = await handle({ id: ++seq, type: 'examples', doc: 'after', entry, opened: [], ...flag(on) })
    if (r.type !== 'examples') throw new Error(r.type === 'error' ? r.message : r.type)
    return r.items
  }

  it('T-20 a schema entry is produced apart with and without the flag, in either order, for lines and examples', async () => {
    await ops()
    const off = await lines('schema Order', false)
    const on = await lines('schema Order', true)
    expect(on).toBeGreaterThan(off)
    expect(await lines('schema Order', false)).toBe(off)
    expect(await lines('schema Order', true)).toBe(on)
    expect(await examples('schema Order', false)).toEqual([])
    expect(await examples('schema Order', true)).toHaveLength(1)
    expect(await examples('schema Order', false)).toEqual([])
  })

  it('T-20 an operation is identical with and without the flag', async () => {
    await ops()
    expect(await lines('POST /orders', true)).toBe(await lines('POST /orders', false))
    expect(await examples('POST /orders', true)).toEqual(await examples('POST /orders', false))
  })

  it('T-20 locate carries the flag: a pointer inside the schema is found with and without it', async () => {
    await ops()
    const at = async (on: boolean) => {
      const r = await handle({
        id: ++seq,
        type: 'locate',
        doc: 'after',
        entry: 'schema Order',
        opened: [],
        pointers: ['/components/schemas/Order/properties/id'],
        ...flag(on),
      })
      if (r.type !== 'located') throw new Error(r.type === 'error' ? r.message : r.type)
      return r
    }
    expect((await at(false)).how).toBe('exact')
    expect((await at(true)).how).toBe('exact')
  })
})
