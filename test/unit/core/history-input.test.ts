// Task 007, phase 1: the pure helpers of the headless history core (src/session/history.ts): the sides of an input,
// pairing, the view input, the content LRU, and pairing settings and labels (T-01, T-02, T-03, T-04, T-57).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { ApiFile } from '../../../src/core/files'
import type { FileSetCompareInput, FileSetInput } from '../../../src/core/sets'
import { ContentCache, HistoryMode, pairInputs, sidesOf, viewInput, type HistoryContent } from '../../../src/session/history'
import { createSession, SessionError, type Session, type SessionInput } from '../../../src/session/session'
import { deferred, fakeHistory, overviewTarget, tick, version } from '../../helpers/history-provider'

const doc = (t: string) => ({ text: `openapi: 3.1.0\ninfo: { title: ${t}, version: '1' }\npaths: {}\n`, name: `${t}.yaml` })
const files = (t: string): ApiFile[] => [{ id: 'a', source: doc(t) }]
const reader = async () => null
const setOf = (t: string) => ({ files: [{ path: 'api.yaml', text: doc(t).text, content: `c-${t}` }] })

describe('T-01 the sides of every input kind (D-11)', () => {
  it('T-01 an ApiInput is the current side, with no before', () => {
    const a = doc('a')
    const s = sidesOf(a)
    expect(s.current).toBe(a)
    expect(s.before).toBeUndefined()
  })
  it('T-01 a comparison: current is after, before is before', () => {
    const before = doc('b')
    const after = doc('a')
    const s = sidesOf({ before, after })
    expect(s.current).toBe(after)
    expect(s.before).toBe(before)
  })
  it('T-01 a file list is its files; a compared pair of lists gives after and before', () => {
    const f = files('f')
    expect(sidesOf({ files: f })).toEqual({ current: f })
    const b = files('b')
    const a = files('a')
    const s = sidesOf({ before: b, after: a })
    expect(s.current).toBe(a)
    expect(s.before).toBe(b)
  })
  it('T-01 a file set is itself; a set comparison gives the after side with its reader and limits', () => {
    const input: FileSetInput = { set: setOf('s'), read: reader, limits: { maxFiles: 3 } }
    const s = sidesOf(input)
    expect(s.current).toBe(input)
    expect(s.before).toBeUndefined()
    const rb = async () => null
    const ra = async () => null
    const cmp: FileSetCompareInput = { before: setOf('b'), after: setOf('a'), read: { before: rb, after: ra }, limits: { maxDepth: 4 } }
    const c = sidesOf(cmp)
    expect(c.current).toEqual({ set: cmp.after, read: ra, limits: cmp.limits })
    expect(c.before).toEqual({ set: cmp.before, read: rb, limits: cmp.limits })
  })
  it('T-01 an embed entry input has no sides', () => {
    const s = sidesOf({ entry: 'specs/pets.yaml', read: async () => null })
    expect(s.current).toBeUndefined()
    expect(s.before).toBeUndefined()
  })
})

describe('T-02 pairing (D-11)', () => {
  it('T-02 two ApiInputs pair into before, after and labels', () => {
    const a = doc('a')
    const b = doc('b')
    expect(pairInputs(a, b, ['v1', 'v2'])).toEqual({ before: a, after: b, labels: ['v1', 'v2'] })
  })
  it('T-02 two file lists pair into a FilesCompareInput', () => {
    const a = files('a')
    const b = files('b')
    expect(pairInputs(a, b, ['v1', 'v2'])).toMatchObject({ before: a, after: b, labels: ['v1', 'v2'] })
  })
  it("T-02 two file sets pair into a set comparison with each side's reader and the to side's limits", () => {
    const rf = async () => null
    const rt = async () => null
    const from: FileSetInput = { set: setOf('a'), read: rf, limits: { maxFiles: 1 } }
    const to: FileSetInput = { set: setOf('b'), read: rt, limits: { maxFiles: 9 } }
    const p = pairInputs(from, to, ['v1', 'v2']) as FileSetCompareInput
    expect(p.before).toBe(from.set)
    expect(p.after).toBe(to.set)
    expect(p.labels).toEqual(['v1', 'v2'])
    expect(p.read).toEqual({ before: rf, after: rt })
    expect(p.limits).toEqual({ maxFiles: 9 })
  })
  it('T-02 an ApiInput with a file set does not pair: a SessionError of kind input', () => {
    const run = () => pairInputs(doc('a'), { set: setOf('b') }, ['v1', 'v2'])
    expect(run).toThrow(SessionError)
    expect(run).toThrowError(expect.objectContaining({ kind: 'input' }))
    const rev = () => pairInputs({ set: setOf('b') }, doc('a'), ['v1', 'v2'])
    expect(rev).toThrowError(expect.objectContaining({ kind: 'input' }))
  })
})

describe('T-03 the view input', () => {
  it('T-03 an ApiInput and a file set as given, a file list as { files }', () => {
    const a = doc('a')
    expect(viewInput(a)).toBe(a)
    const f = files('f')
    expect(viewInput(f)).toEqual({ files: f })
    const s: FileSetInput = { set: setOf('s') }
    expect(viewInput(s)).toBe(s)
  })
})

describe('T-04 the content LRU (D-07, D-17)', () => {
  const content = (id: string): HistoryContent => doc(id)
  const counting = () => {
    const reads: string[] = []
    const read = (id: string) => async () => {
      reads.push(id)
      return content(id)
    }
    return { reads, read }
  }
  it('T-04 keeps at most 5: the oldest unused is evicted and read again', async () => {
    const c = new ContentCache()
    const { reads, read } = counting()
    for (const id of ['v1', 'v2', 'v3', 'v4', 'v5', 'v6']) await c.get(id, read(id))
    expect(reads).toEqual(['v1', 'v2', 'v3', 'v4', 'v5', 'v6'])
    expect(c.has('v1')).toBe(false)
    expect(['v2', 'v3', 'v4', 'v5', 'v6'].every((id) => c.has(id))).toBe(true)
    await c.get('v1', read('v1'))
    expect(reads.filter((r) => r === 'v1')).toHaveLength(2)
    // v2 was the oldest when v1 came back: gone; v3 is a hit
    await c.get('v3', read('v3'))
    expect(reads.filter((r) => r === 'v3')).toHaveLength(1)
  })
  it('T-04 a hit refreshes its place (v2 reused stays while v3 is evicted)', async () => {
    const c = new ContentCache()
    const { reads, read } = counting()
    for (const id of ['v1', 'v2', 'v3', 'v4', 'v5']) await c.get(id, read(id))
    await c.get('v1', read('v1'))
    await c.get('v6', read('v6'))
    expect(c.has('v1')).toBe(true)
    expect(c.has('v2')).toBe(false)
    expect(reads.filter((r) => r === 'v1')).toHaveLength(1)
  })
  it('T-04 two parallel gets of one id read once', async () => {
    const c = new ContentCache()
    const gate = deferred()
    let n = 0
    const read = async () => {
      n++
      await gate.promise
      return content('v7')
    }
    const a = c.get('v7', read)
    const b = c.get('v7', read)
    gate.resolve()
    const [x, y] = await Promise.all([a, b])
    expect(n).toBe(1)
    expect(x).toBe(y)
  })
  it('T-04 an aborted read is not cached, whether the reader rejects or answers late', async () => {
    const c = new ContentCache()
    const ac = new AbortController()
    const gate = deferred()
    let n = 0
    const slow = async (signal: AbortSignal) => {
      n++
      await gate.promise
      if (signal.aborted) throw new Error('aborted')
      return content('v8')
    }
    const p = c.get('v8', slow, ac.signal)
    ac.abort()
    gate.resolve()
    await expect(p).rejects.toBeTruthy()
    expect(c.has('v8')).toBe(false)
    await c.get('v8', slow)
    expect(n).toBe(2)
    // a reader that ignores the signal and answers after the abort: still not cached
    const c2 = new ContentCache()
    const ac2 = new AbortController()
    const g2 = deferred()
    const late = async () => {
      await g2.promise
      return content('v9')
    }
    const p2 = c2.get('v9', late, ac2.signal).catch(() => undefined)
    ac2.abort()
    g2.resolve()
    await p2
    await tick()
    expect(c2.has('v9')).toBe(false)
  })
})

describe('T-57 pairs and labels (D-11, F11, F12)', () => {
  const made: Session[] = []
  afterEach(() => {
    for (const s of made.splice(0)) s.destroy()
  })
  const start = async (input: SessionInput, h = fakeHistory({ contents: { v1: files('v1'), v2: files('v2') } })) => {
    const session = createSession(input, { worker: false })
    made.push(session)
    await session.whenReady()
    return { session, h, core: new HistoryMode(session, h.provider) }
  }

  it('T-57 a files comparison keeps its pairs; a set comparison keeps its pairs', async () => {
    const { session, core } = await start({ before: files('b'), after: files('a'), pairs: 'path' as const, labels: ['b', 'a'] })
    expect(await core.open({ from: 'v1' }, overviewTarget())).toBeTruthy()
    expect(session.input).toMatchObject({ pairs: 'path' })
    await core.close()

    const h = fakeHistory({ contents: { v1: { set: setOf('v1') }, v2: { set: setOf('v2') } } })
    const s2 = await start({ before: setOf('b'), after: setOf('a'), pairs: 'auto' as const }, h)
    expect(await s2.core.open({ from: 'v1' }, overviewTarget())).toBeTruthy()
    expect(s2.session.input).toMatchObject({ pairs: 'auto' })
  })

  it('T-57 without pairs on the original the pair carries none (the session defaults apply)', async () => {
    const { session, core } = await start({ files: files('o') })
    await core.open({ from: 'v1' }, overviewTarget())
    expect((session.input as { pairs?: unknown }).pairs).toBeUndefined()
  })

  it('T-57 labels: the row label, else the id; the current side from the current row, else the original after label, else current', async () => {
    // rows known: v1 'v1.0.0'; current row v3 'v3.0.0'
    const h = fakeHistory({ contents: { v1: doc('v1'), v2: doc('v2') } })
    const a = await start({ before: doc('b'), after: doc('a'), labels: ['old', 'new'] }, h)
    const stop = a.core.watch({ kind: 'overview', address: '#' }, () => undefined)
    await tick(50)
    await a.core.open({ from: 'v1' }, overviewTarget())
    expect((a.session.input as { labels: [string, string] }).labels).toEqual(['v1.0.0', 'v3.0.0'])
    stop()

    // rows unknown (no list watched): the id; the current side: the original comparison's after label
    const b = await start({ before: doc('b'), after: doc('a'), labels: ['old', 'new'] }, fakeHistory({ contents: { v1: doc('v1') } }))
    await b.core.open({ from: 'v1' }, overviewTarget())
    expect((b.session.input as { labels: [string, string] }).labels).toEqual(['v1', 'new'])

    // the original is not a comparison and no current row is known: `current`
    const c = await start(doc('o'), fakeHistory({ contents: { v1: doc('v1') } }))
    await c.core.open({ from: 'v1' }, overviewTarget())
    expect((c.session.input as { labels: [string, string] }).labels).toEqual(['v1', 'current'])

    // a list with no current row: the original after label
    const noCurrent = fakeHistory({ versions: [version('v2'), version('v1', { label: 'one' })], contents: { v1: doc('v1') } })
    const d = await start({ before: doc('b'), after: doc('a'), labels: ['old', 'new'] }, noCurrent)
    const stopD = d.core.watch({ kind: 'overview', address: '#' }, () => undefined)
    await tick(50)
    await d.core.open({ from: 'v1' }, overviewTarget())
    expect((d.session.input as { labels: [string, string] }).labels).toEqual(['one', 'new'])
    stopD()
  })
})
