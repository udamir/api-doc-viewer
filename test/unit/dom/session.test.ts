// The headless session (src/session/session.ts) in page mode: load, compare, reload, superseded loads, destroy, two
// sessions apart, lines sources closed with their generation, pointers and examples.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createSession, type Session } from '../../../src/session/session'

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
