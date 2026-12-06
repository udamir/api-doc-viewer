// The page's side of example value diffs (src/lines/value-diffs.ts): a pair is pending until the batch of its turn is
// answered (one call per batch, each pair asked once), then known; a failing differ answers 'error'; a reset drops
// what is known and ignores late answers; at most the last 128 are kept.
import { describe, expect, it } from 'vite-plus/test'
import type { ValueDiff, ValueDiffPair } from '../../../src/core/value-rows'
import { diffExampleValues, pageDiffer, ValueDiffCache, type ValueDiffer } from '../../../src/lines/value-diffs'

const tick = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 3; i++) await tick()
}
const pair = (before: string, after: string, media?: [string, string]): ValueDiffPair => ({ before, after, ...(media ? { media } : {}) })

/** a differ that records its batches and answers `same` (or what `answer` says) */
function recorder(answer: (p: ValueDiffPair) => ValueDiff = () => ({ kind: 'same', formatting: false })) {
  const batches: ValueDiffPair[][] = []
  const differ: ValueDiffer = async (ps) => {
    batches.push(ps)
    return ps.map(answer)
  }
  return { batches, differ }
}

describe('ValueDiffCache', () => {
  it('pending, then one batch for every pair asked in the same turn (each once), then known; onReady once', async () => {
    const r = recorder()
    let ready = 0
    const c = new ValueDiffCache(r.differ, () => ready++)
    const a = pair('{"a":1}', '{"a":2}')
    const b = pair('x', 'y')
    expect(c.get(a)).toBe('pending')
    expect(c.get(b)).toBe('pending')
    expect(c.get(a)).toBe('pending')
    expect(r.batches).toEqual([])
    await settle()
    expect(r.batches).toEqual([[a, b]])
    expect(ready).toBe(1)
    expect(c.get(a)).toEqual({ kind: 'same', formatting: false })
    // known: not asked again
    await settle()
    expect(r.batches).toHaveLength(1)
  })

  it('the same texts in other media types are another pair', async () => {
    const r = recorder()
    const c = new ValueDiffCache(r.differ, () => {})
    c.get(pair('a', 'b'))
    c.get(pair('a', 'b', ['application/json', 'application/xml']))
    await settle()
    expect(r.batches[0]).toHaveLength(2)
  })

  it("a differ that fails: each pair of the batch is skipped as 'error' with its message", async () => {
    let ready = 0
    const c = new ValueDiffCache(
      () => Promise.reject(new Error('worker gone')),
      () => ready++,
    )
    const p = pair('1', '2')
    c.get(p)
    await settle()
    expect(ready).toBe(1)
    expect(c.get(p)).toEqual({ kind: 'skip', reason: 'error', message: 'worker gone' })
  })

  it('an answer missing for a pair is an error, not a pending pair forever', async () => {
    const c = new ValueDiffCache(
      async () => [],
      () => {},
    )
    const p = pair('1', '2')
    c.get(p)
    await settle()
    expect(c.get(p)).toEqual({ kind: 'skip', reason: 'error' })
  })

  it('reset (a new session): what is known is dropped, a late answer is ignored, the new differ is asked', async () => {
    let release: (d: ValueDiff[]) => void = () => {}
    const slow: ValueDiffer = () => new Promise((r) => (release = r))
    const fresh = recorder(() => ({ kind: 'skip', reason: 'too-large' }))
    let ready = 0
    const c = new ValueDiffCache(slow, () => ready++)
    const p = pair('1', '2')
    c.get(p)
    await settle()
    c.reset(fresh.differ)
    release([{ kind: 'same', formatting: false }])
    await settle()
    expect(ready).toBe(0)
    expect(c.get(p)).toBe('pending')
    await settle()
    expect(c.get(p)).toEqual({ kind: 'skip', reason: 'too-large' })
  })

  it('destroyed: nothing asked is sent, a late answer is ignored', async () => {
    const r = recorder()
    let ready = 0
    const c = new ValueDiffCache(r.differ, () => ready++)
    c.get(pair('1', '2'))
    c.destroy()
    await settle()
    expect(r.batches).toEqual([])
    expect(ready).toBe(0)
  })

  it('keeps the last 128: the least recently used goes first', async () => {
    const r = recorder()
    const c = new ValueDiffCache(r.differ, () => {})
    const ps = Array.from({ length: 129 }, (_, i) => pair(String(i), 'x'))
    for (const p of ps.slice(0, 128)) c.get(p)
    await settle()
    // the first one used again: the second is the oldest now
    expect(c.get(ps[0]!)).not.toBe('pending')
    c.get(ps[128]!)
    await settle()
    expect(c.get(ps[0]!)).not.toBe('pending')
    expect(c.get(ps[1]!)).toBe('pending')
  })
})

describe('the page differ', () => {
  it('compares on the page what the worker would: a diff, the same, a media type change', async () => {
    const [d, same, media] = await pageDiffer([
      pair('{"a":1}', '{"a":2}'),
      pair('{"a":1,"b":2}', '{"b":2,"a":1}'),
      pair('{"a":1}', '<a>1</a>', ['application/json', 'application/xml']),
    ])
    expect(d!.kind).toBe('diff')
    expect(same).toEqual({ kind: 'same', formatting: true })
    expect(media!.kind === 'diff' && media!.note).toBe('media')
    expect(await diffExampleValues(pair('"a"', '"b"'), { maxText: 1 })).toEqual({ kind: 'skip', reason: 'too-large' })
  })
})
