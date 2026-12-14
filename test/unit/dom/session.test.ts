// The headless session (src/session/session.ts) in page mode: load, compare, reload, superseded loads, destroy, two
// sessions apart, lines sources closed with their generation, pointers and examples.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { multiSet } from '../../../docs/.vitepress/examples/multi-relations'
import { createSession, type Session } from '../../../src/session/session'
import { createHandler } from '../../../src/worker/handle'
import type { Request, Response } from '../../../src/worker/protocol'

const ex = (id: string) => EXAMPLES.find((e) => e.id === id)!
const sessions: Session[] = []
const track = (s: Session) => {
  sessions.push(s)
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})

describe('session', () => {
  it('loads a document: state, events, outline, default mode', async () => {
    const s = track(createSession(undefined, { worker: false }))
    expect(s.state).toBe('empty')
    const seen: string[] = []
    s.on('loading', () => seen.push('loading'))
    s.on('ready', () => seen.push('ready'))
    const info = await s.load(await ex('openapi').after())
    expect(info).toMatchObject({ format: 'openapi', diff: false, generation: 1 })
    expect(seen).toEqual(['loading', 'ready'])
    expect(s.state).toBe('ready')
    expect(s.defaultMode()).toBe('after')
    expect(s.entry('GET /pets')?.pointer).toBe('/paths/~1pets/get')
    expect(s.outline('diff')).toBeUndefined()
  })

  it('compares: the merged outline, the summary, diff mode first', async () => {
    const e = ex('openapi')
    const s = track(createSession({ before: await e.before!(), after: await e.after(), labels: ['v1', 'v2'] }, { worker: false }))
    const info = await s.whenReady()
    expect(info.diff).toBe(true)
    expect(info.labels).toEqual(['v1', 'v2'])
    expect(info.summary?.entries.size).toBeGreaterThan(0)
    expect(s.defaultMode()).toBe('diff')
    expect(s.outline('diff')?.entries.size).toBeGreaterThan(0)
    expect(s.outline('before')?.entries.size).toBeGreaterThan(0)
  })

  it('a newer load supersedes an older one; a reload bumps the generation and closes the old sources', async () => {
    const s = track(createSession(undefined, { worker: false }))
    const first = s.load(await ex('graphql').after())
    const second = s.load(await ex('openapi').after())
    await expect(first).rejects.toMatchObject({ kind: 'superseded' })
    const info = await second
    expect(info.format).toBe('openapi')
    const src = s.lines('GET /pets')
    const st = src.stream({ docs: true, annotations: true, optionsList: false })
    await new Promise<void>((r) => {
      if (st.ready) return r()
      st.listen(() => r())
    })
    expect(st.store.n).toBeGreaterThan(0)
    const again = await s.load(await ex('proto').after())
    expect(again.generation).toBe(info.generation + 1)
    // the source of the older generation is closed: a new stream fails
    const late = src.stream({ docs: true, annotations: false, optionsList: false })
    expect(late.error).toBe('closed')
  })

  it('a failed load reports an error and keeps the last document', async () => {
    const s = track(createSession(undefined, { worker: false }))
    await s.load(await ex('openapi').after())
    const errors: string[] = []
    s.on('error', (e) => errors.push(e.kind))
    await expect(s.load({ text: '{ not: [ valid' })).rejects.toBeTruthy()
    expect(s.state).toBe('error')
    expect(errors.length).toBe(1)
    expect(s.info?.format).toBe('openapi')
  })

  it('two page-mode sessions keep their documents apart', async () => {
    const a = track(createSession(await ex('openapi').after(), { worker: false }))
    const b = track(createSession(await ex('graphql').after(), { worker: false }))
    await Promise.all([a.whenReady(), b.whenReady()])
    expect(await a.resolve('#/paths/~1pets/get')).toMatchObject({ kind: 'entry', entry: 'GET /pets' })
    expect(await b.resolve('#/paths/~1pets/get')).toMatchObject({ kind: 'missing' })
    expect(await b.resolve('#/components/objects/Book')).toMatchObject({ kind: 'entry' })
  })

  it('examples: documentation, and both sides paired in diff mode', async () => {
    const e = ex('openapi')
    const s = track(createSession({ before: await e.before!(), after: await e.after() }, { worker: false }))
    await s.whenReady()
    const docs = await s.examples('POST /pets', 'after')
    expect(docs.items.length).toBeGreaterThan(0)
    expect(docs.pairs).toBeUndefined()
    const diff = await s.examples('POST /pets', 'diff')
    expect(diff.before).toBeDefined()
    expect(diff.pairs?.length).toBeGreaterThan(0)
  })

  it('examples in diff mode: each side read on its own, paired by place and title (an example added before others)', async () => {
    const e = ex('grpc')
    const s = track(createSession({ before: await e.before!(), after: await e.after() }, { worker: false }))
    await s.whenReady()
    const diff = await s.examples('rpc:transport.v1.TransportService/DeliveryMessage', 'diff')
    // the request's cancel member is new: the response's members still pair with themselves
    expect(diff.pairs!.map((p) => [p.before?.title, p.after?.title, p.status])).toEqual([
      ['auth', 'auth', 'unchanged'],
      ['ping', 'ping', 'unchanged'],
      ['subscribe', 'subscribe', 'unchanged'],
      [undefined, 'cancel', 'added'],
      ['auth', 'auth', 'unchanged'],
      ['quote', 'quote', 'changed'],
      ['error', 'error', 'unchanged'],
    ])
  })

  it('destroy: state, event, no more loads', async () => {
    const s = createSession(await ex('openapi').after(), { worker: false })
    await s.whenReady()
    let destroyed = false
    s.on('destroy', () => {
      destroyed = true
    })
    s.destroy()
    expect(destroyed).toBe(true)
    expect(s.state).toBe('destroyed')
    expect(s.outline()).toBeUndefined()
    await expect(s.load(await ex('openapi').after())).rejects.toMatchObject({ kind: 'destroyed' })
    expect(s.lines('GET /pets').stream({ docs: true, annotations: true, optionsList: false }).error).toBe('closed')
  })
})

/** a worker that runs the page handler and records its requests (as test/unit/dom/worker-factory.test.ts) */
class FakeWorker {
  onmessage: ((e: MessageEvent<Response>) => void) | null = null
  onmessageerror: (() => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  posted: Request[] = []
  private h = createHandler()
  constructor() {
    setTimeout(() => this.onmessage?.({ data: { id: 0, type: 'ready' } } as MessageEvent<Response>), 0)
  }
  postMessage(req: Request) {
    this.posted.push(req)
    void this.h
      .handle(req, (r) => this.onmessage?.({ data: r } as MessageEvent<Response>), { page: true })
      .then((r) => this.onmessage?.({ data: r } as MessageEvent<Response>))
  }
  terminate() {}
  addEventListener() {}
}

describe('session.usage', () => {
  const ops = () => ({ text: readFileSync(join(import.meta.dirname, '../fixtures/usage/ops.yaml'), 'utf8'), name: 'ops.yaml' })
  const bare = <T extends { ms: number }>({ ms: _ms, ...rest }: T) => rest

  it('T-21 the same links in worker and page mode; the entry and the mode named; ids as the outline has them', async () => {
    const made: FakeWorker[] = []
    const w = track(createSession(ops(), { worker: () => made[made.push(new FakeWorker()) - 1] as unknown as Worker }))
    const p = track(createSession(ops(), { worker: false }))
    await Promise.all([w.whenReady(), p.whenReady()])
    for (const key of ['POST /orders', 'GET /orders', 'schema Money', 'schema Order', 'schema Node']) {
      const a = await w.usage(key)
      const b = await p.usage(key)
      expect(bare(a)).toEqual(bare(b))
      expect(a).toMatchObject({ entry: key, mode: 'after' })
    }
    const order = await p.usage('POST /orders')
    expect(order.sections.map((x) => x.link)).toEqual(['uses'])
    expect(order.sections[0]!.items.map((i) => [i.entry, i.place])).toEqual([
      ['schema NewOrder', 'Request body'],
      ['schema Item', 'NewOrder.items[]'],
      ['schema Money', 'Item.price'],
      ['schema Order', 'Response 201'],
    ])
    expect(order).toMatchObject({ added: 0, removed: 0 })
    const money = await p.usage('schema Money', 'after')
    expect(money.sections.map((x) => [x.link, x.items.map((i) => i.entry)])).toEqual([
      ['uses', []],
      ['usedInOperations', ['GET /prices']],
      ['usedInSchemas', ['schema Item', 'schema Order']],
    ])
    expect((await p.usage('document')).sections).toEqual([])
  })

  it('T-21 a second call is served from the cache: one request per entry and mode', async () => {
    const made: FakeWorker[] = []
    const s = track(createSession(ops(), { worker: () => made[made.push(new FakeWorker()) - 1] as unknown as Worker }))
    await s.whenReady()
    const usageRequests = () => made[0]!.posted.filter((r) => r.type === 'usage')
    const first = await s.usage('POST /orders')
    expect(usageRequests()).toHaveLength(1)
    const again = await s.usage('POST /orders')
    expect(usageRequests()).toHaveLength(1)
    expect(again).toEqual(first)
    await s.usage('POST /orders', 'after')
    expect(usageRequests()).toHaveLength(1)
    await s.usage('schema Money')
    expect(usageRequests()).toHaveLength(2)
    // a reload drops the cache
    await s.load(ops())
    await s.usage('POST /orders')
    expect(usageRequests()).toHaveLength(3)
  })

  it('T-21 a comparison: diff mode marks, before and after modes do not', async () => {
    const dir = join(import.meta.dirname, '../fixtures/usage')
    const f = (name: string) => ({ text: readFileSync(join(dir, name), 'utf8'), name })
    const s = track(createSession({ before: f('ops-v1.yaml'), after: f('ops-v2.yaml') }, { worker: false }))
    await s.whenReady()
    const diff = await s.usage('POST /orders')
    expect(diff).toMatchObject({ mode: 'diff', added: 2, removed: 2 })
    expect(
      diff.sections[0]!.items.filter((i) => i.change === 'removed')
        .map((i) => i.entry)
        .sort(),
    ).toEqual(['schema Gone', 'schema Result'])
    const before = await s.usage('POST /orders', 'before')
    expect(before).toMatchObject({ mode: 'before', added: 0, removed: 0 })
    expect(before.sections[0]!.items.map((i) => i.entry)).toContain('schema Order')
  })

  it('T-21 a workspace returns entry keys', async () => {
    const s = track(createSession(undefined, { worker: false }))
    await s.load({ files: multiSet('multi-openapi-shared')!.after() })
    const r = await s.usage('common:schema Money')
    expect(r.entry).toBe('common:schema Money')
    const items = r.sections.flatMap((x) => x.items)
    expect(items.length).toBeGreaterThan(0)
    for (const i of items) expect(i.entry).toMatch(/^[a-z]+:/)
    expect(r.sections.find((x) => x.link === 'usedInSchemas')!.items.map((i) => i.entry)).toContain('orders:schema Order')
    expect(await s.usage('common:schema Money')).toEqual(r)
  })
})
