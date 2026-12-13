// The `usage` request of the worker's handler (src/worker/usage-request.ts): the usage index is built lazily and once per
// load (T-10); a comparison diffs the per-side lists on entry pairs (T-11) and its before and after modes show a side
// as it is (T-12). Fixtures: test/unit/fixtures/usage/ (`ops-v1.yaml` to `ops-v2.yaml`: Order -> Purchase, 404 Gone ->
// 400 Err, 200 Result -> Result2, Item.old -> Legacy replaced by Item.tag -> Tag).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vite-plus/test'
import type * as Docs from '../../../src/worker/docs'

/** every document session the handler makes (a load), to ask the usage index hook about it */
const made = vi.hoisted(() => [] as unknown[])
vi.mock('../../../src/worker/docs', async (orig) => {
  const m = await orig<typeof Docs>()
  return {
    ...m,
    docSession: (...a: Parameters<typeof m.docSession>) => {
      const s = m.docSession(...a)
      made.push(s)
      return s
    },
    compareSession: async (...a: Parameters<typeof m.compareSession>) => {
      const r = await m.compareSession(...a)
      made.push(r.session)
      return r
    },
  }
})

import { createHandler, type Handler } from '../../../src/worker/handle'
import type { HandlerSession } from '../../../src/worker/docs'
import type { DocKey, Request, Response, UsageItem, UsageResponse } from '../../../src/worker/protocol'
import { usageBuilt, usageOf } from '../../../src/worker/usage'

const dir = join(import.meta.dirname, '../fixtures/usage')
const input = (name: string) => ({ text: readFileSync(join(dir, name), 'utf8'), name })

let seq = 5000
type Body = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never
const req = (h: Handler, r: Body, emit?: (m: Response) => void) => h.handle({ ...r, id: ++seq } as Request, emit)

async function usage(h: Handler, doc: DocKey, entry: string): Promise<UsageResponse> {
  const r = await req(h, { type: 'usage', doc, entry })
  if (r.type !== 'usage') throw new Error(r.type === 'error' ? `${r.kind}: ${r.message}` : r.type)
  return r
}

const compared = async (): Promise<Handler> => {
  const h = createHandler()
  const r = await req(h, { type: 'compare', before: input('ops-v1.yaml'), after: input('ops-v2.yaml') })
  if (r.type !== 'compared') throw new Error(JSON.stringify(r))
  return h
}

const byEntry = (items: UsageItem[]) => Object.fromEntries(items.map((i) => [i.entry, i]))

describe('lazy and isolated', () => {
  it('T-10 no usage index before the usage request; built once; a second request reuses it; a new load drops it', async () => {
    const h = createHandler()
    const loaded = await req(h, { type: 'load', input: input('ops.yaml') })
    expect(loaded.type).toBe('loaded')
    const s = made.at(-1) as HandlerSession
    // the other requests never build it
    await req(h, { type: 'search', docs: ['after'], query: { text: 'Order' } })
    await req(h, { type: 'entryInfo', doc: 'after', entry: 'POST /orders' })
    await req(h, { type: 'facts', doc: 'after' })
    expect(usageBuilt(s, 'after')).toBe(false)
    expect(usageBuilt(s, 'before')).toBe(false)
    const first = await usage(h, 'after', 'POST /orders')
    expect(first.direction).toBe('uses')
    expect(usageBuilt(s, 'after')).toBe(true)
    // only the side asked for
    expect(usageBuilt(s, 'before')).toBe(false)
    const ix = await usageOf(s, 'after')
    await usage(h, 'after', 'schema Money')
    expect(await usageOf(s, 'after')).toBe(ix)
    // a new load: a new document session, its index unbuilt
    await req(h, { type: 'load', input: input('ops.yaml') })
    const next = made.at(-1) as HandlerSession
    expect(next).not.toBe(s)
    expect(usageBuilt(next, 'after')).toBe(false)
    await usage(h, 'after', 'POST /orders')
    expect(usageBuilt(next, 'after')).toBe(true)
  })

  it('T-10 a comparison builds the before and after indexes, never the merged one', async () => {
    const h = await compared()
    const s = made.at(-1) as HandlerSession
    expect([usageBuilt(s, 'before'), usageBuilt(s, 'after'), usageBuilt(s, 'merged')]).toEqual([false, false, false])
    const r = await usage(h, 'merged', 'POST /orders')
    expect(r.direction).toBe('uses')
    expect([usageBuilt(s, 'before'), usageBuilt(s, 'after'), usageBuilt(s, 'merged')]).toEqual([true, true, false])
  })
})

describe('compare', () => {
  it('T-11 diff mode: the operation side is a set diff of the per-side lists; a renamed schema is unchanged', async () => {
    const h = await compared()
    const r = await usage(h, 'merged', 'POST /orders')
    expect(r.direction).toBe('uses')
    expect(r).toMatchObject({ added: 2, removed: 2 })
    const e = byEntry(r.items)
    expect(e['schema Result2']).toMatchObject({ change: 'added', place: 'Response 200' })
    expect(e['schema Err']).toMatchObject({ change: 'added', place: 'Response 400' })
    expect(e['schema Result']).toMatchObject({ change: 'removed' })
    expect(e['schema Gone']).toMatchObject({ change: 'removed' })
    // Order -> Purchase: the same link, the merged id, no mark
    expect(e['schema Purchase']).toBeDefined()
    expect(e['schema Purchase']!.change).toBeUndefined()
    expect(e['schema Order']).toBeUndefined()
    expect(r.items).toHaveLength(5)
  })

  it('T-11 diff mode, schema side: Item.tag -> Tag is an added link, Item.old -> Legacy a removed one', async () => {
    const h = await compared()
    const tag = await usage(h, 'merged', 'schema Tag')
    expect(tag.direction).toBe('usedBy')
    expect(tag).toMatchObject({ added: 1, removed: 0 })
    expect(tag.items).toEqual([expect.objectContaining({ entry: 'schema Item', change: 'added' })])
    const legacy = await usage(h, 'merged', 'schema Legacy')
    expect(legacy).toMatchObject({ added: 0, removed: 1 })
    expect(legacy.items).toEqual([expect.objectContaining({ entry: 'schema Item', change: 'removed' })])
    // Item itself: used by GET /items before and after
    const item = await usage(h, 'merged', 'schema Item')
    expect(item).toMatchObject({ added: 0, removed: 0 })
    expect(item.items.map((i) => [i.entry, i.change])).toEqual([['GET /items', undefined]])
  })

  it('T-12 before and after show that side as it is, without marks', async () => {
    const h = await compared()
    const before = await usage(h, 'before', 'POST /orders')
    expect(before.items.map((i) => i.entry)).toEqual(['schema Order', 'schema Result', 'schema Gone'])
    const after = await usage(h, 'after', 'POST /orders')
    expect(after.items.map((i) => i.entry)).toEqual(['schema Purchase', 'schema Result2', 'schema Err'])
    for (const r of [before, after]) {
      expect(r).toMatchObject({ added: 0, removed: 0 })
      expect(r.items.every((i) => i.change === undefined)).toBe(true)
    }
  })

  it('T-12 a removed schema in diff mode lists its old users as removed; an added one its new users as added', async () => {
    const h = await compared()
    const gone = await usage(h, 'merged', 'schema Gone')
    expect(gone.direction).toBe('usedBy')
    expect(gone).toMatchObject({ added: 0, removed: 1 })
    expect(gone.items).toEqual([expect.objectContaining({ entry: 'POST /orders', change: 'removed' })])
    const err = await usage(h, 'merged', 'schema Err')
    expect(err).toMatchObject({ added: 1, removed: 0 })
    expect(err.items).toEqual([expect.objectContaining({ entry: 'POST /orders', change: 'added' })])
  })
})
