// The worker's content store (src/worker/store.ts): texts by content id, least recently used first out by their total
// length (never the one just put), parses kept with their text, bundles capped by count.
import { describe, expect, it } from 'vite-plus/test'
import { store } from '../../../src/worker/store'

describe('content store', () => {
  it('keeps a text once; a parse goes with its text; nothing parsed for a content it does not hold', () => {
    store.clear()
    store.put('a', 'one')
    store.put('a', 'other text')
    expect(store.text('a')).toBe('one')
    expect(store.text('zz')).toBeUndefined()
    store.setParsed('a', 'doc', { doc: { x: 1 } })
    store.setParsed('missing', 'doc', { doc: 1 })
    expect(store.parsed('a', 'doc')).toEqual({ doc: { x: 1 } })
    expect(store.parsed('a', 'graphql')).toBeUndefined()
    expect(store.parsed('missing', 'doc')).toBeUndefined()
  })

  it('drops the least recently used texts past its budget, never the one just put', () => {
    store.clear()
    const big = 'x'.repeat(12_000_000)
    store.put('1', big)
    store.put('2', big)
    // '1' used again: '2' is now the least recently used
    expect(store.text('1')).toBe(big)
    store.put('3', big)
    expect(store.has('2')).toBe(false)
    expect(store.has('1')).toBe(true)
    expect(store.has('3')).toBe(true)
    // a text larger than the budget is still kept (the one just put)
    store.put('huge', 'y'.repeat(40_000_000))
    expect(store.has('huge')).toBe(true)
    expect(store.has('1')).toBe(false)
    store.clear()
  })

  it('keeps at most 1000 bundles, the oldest out first; a bundle set again is the newest', () => {
    store.clear()
    for (let i = 0; i < 1000; i++) store.setBundle(`b${i}`, i)
    store.setBundle('b0', 0)
    store.setBundle('new', 'n')
    expect(store.bundle('b0')).toBe(0)
    expect(store.bundle('b1')).toBeUndefined()
    expect(store.bundle<string>('new')).toBe('n')
    store.clear()
    expect(store.bundle('new')).toBeUndefined()
  })
})
