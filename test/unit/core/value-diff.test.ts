// The comparison of two example values (src/core/value-diff.ts): rows of both sides, marks, moves, words, text diffs,
// budgets; and the folding of unchanged runs (src/core/value-rows.ts). Rows are compared as text (rowsText).
import { describe, expect, it } from 'vite-plus/test'
import { diffValues, diffValueTexts, increasingRun, matchArray } from '../../../src/core/value-diff'
import { foldRows, plainRows, rowsText, type ValueDiff, wordDiff } from '../../../src/core/value-rows'

const rows = (d: ValueDiff) => {
  if (d.kind !== 'diff') throw new Error(`no diff: ${d.kind}`)
  return rowsText(d.rows)
}
const diff = (b: unknown, a: unknown) => {
  const d = diffValues(b, a)
  if (d.kind !== 'diff') throw new Error(`no diff: ${d.kind}`)
  return d
}

describe('values', () => {
  it('a changed scalar is one replaced row; the others stay', () => {
    const d = diff({ name: 'Rex', price: 19.99, ok: false }, { name: 'Rex', price: 24.5, ok: true })
    expect(rowsText(d.rows)).toBe(['=0 {', '=1 "name": "Rex",', '~1 "price": 19.99 → 24.5,', '~1 "ok": false → true', '=0 }'].join('\n'))
    expect(d.counts).toEqual({ add: 0, remove: 0, replace: 2, move: 0 })
    expect(d.changes.map((c) => c.label)).toEqual(['~price', '~ok'])
  })

  it('a property added and one removed: the removed one stays where it was, commas per side', () => {
    const d = diff({ id: 1, tag: 'x', name: 'Rex' }, { id: 1, name: 'Rex', birthDate: '2020-01-01' })
    expect(rowsText(d.rows)).toBe(
      ['=0 {', '=1 "id": 1,', '-1 "tag": "x",|', '=1 "name": "Rex"|,', '+1 "birthDate": "2020-01-01"', '=0 }'].join('\n'),
    )
    expect(d.changes.map((c) => [c.action, c.pointer])).toEqual([
      ['remove', '/tag'],
      ['add', '/birthDate'],
    ])
    // the last member before the addition gains a comma after only
    expect(d.rows.find((r) => r.key === '"name": ')!.comma).toEqual([false, true])
  })

  it('a nested change four levels down: the path in after coordinates', () => {
    const b = { order: { payment: { card: { exp: { year: 2026 } } } } }
    const a = { order: { payment: { card: { exp: { year: 2028 } } } } }
    const d = diff(b, a)
    expect(d.changes).toEqual([{ action: 'replace', pointer: '/order/payment/card/exp/year', label: '~order.payment.card.exp.year' }])
  })

  it('key order alone is no change', () => {
    expect(diffValues({ a: 1, b: 2 }, { b: 2, a: 1 })).toEqual({ kind: 'same', formatting: false })
    expect(diffValueTexts({ before: '{"a":1,"b":2}', after: '{"b":2,"a":1}' })).toEqual({ kind: 'same', formatting: true })
  })

  it('a $diff key in the data is data (the meta key is a Symbol)', () => {
    const d = diff({ $diff: 1 }, { $diff: 2 })
    expect(d.changes[0]!.pointer).toBe('/$diff')
  })

  it('a type change: a scalar replaced, a container replaced by a removed block and an added block', () => {
    const d = diff({ id: '42', dims: { w: 1 }, discount: null }, { id: 42, dims: [1], discount: 0.1 })
    expect(d.changes.map((c) => c.label)).toEqual(['id: string → number', 'dims: object → array', 'discount: null → number'])
    expect(rowsText(d.rows)).toContain('-1 "dims": {\n-2 "w": 1\n-1 },\n+1 "dims": [\n+2 1\n+1 ],')
  })

  it('a whole example against nothing: the rows of one side', () => {
    expect(rowsText(plainRows({ a: [1] }, 'after', 'add'))).toBe(['+0 {', '+1 "a": [', '+2 1', '+1 ]', '+0 }'].join('\n'))
  })
})

describe('arrays', () => {
  it('a shifted list: one removed at the head, one added at the tail (LCS, not three replaces)', () => {
    expect(rows(diffValues({ tags: ['a', 'b', 'c'] }, { tags: ['b', 'c', 'd'] }))).toBe(
      ['=0 {', '=1 "tags": [', '-2 "a",|', '=2 "b",', '=2 "c"|,', '+2 "d"', '=1 ]', '=0 }'].join('\n'),
    )
  })

  it('items matched by id: removed, added, moved and edited in one list', () => {
    const b = [
      { id: 1, n: 'Bowl', qty: 1 },
      { id: 2, n: 'Leash', qty: 1 },
      { id: 3, n: 'Ball', qty: 2 },
    ]
    const a = [
      { id: 3, n: 'Ball', qty: 2 },
      { id: 2, n: 'Leash', qty: 3 },
      { id: 4, n: 'Collar', qty: 1 },
    ]
    const d = diff(b, a)
    expect(d.counts).toEqual({ add: 1, remove: 1, replace: 1, move: 1 })
    expect(d.changes.map((c) => c.label)).toEqual(['−[0]', '↕ [0]', '~[1].qty', '+[2]'])
    // the moved item says where it was
    expect(d.rows.find((r) => r.moved !== undefined)!.moved).toBe(2)
  })

  it('an edited item between two kept ones is compared inside (gap paired by position)', () => {
    const d = diff([1, { a: 1 }, 3], [1, { a: 2 }, 3])
    expect(d.changes).toEqual([{ action: 'replace', pointer: '/1/a', label: '~[1].a' }])
  })

  it('nested arrays', () => {
    expect(diff([[1, 2], [3]], [[1, 2, 5], [3]]).changes).toEqual([{ action: 'add', pointer: '/0/2', label: '+[0][2]' }])
  })

  it('matchArray: identity key, then LCS, then position; over the budget, the head and tail by equality', () => {
    expect(matchArray([{ id: 1 }, { id: 2 }], [{ id: 2, q: 3 }])).toEqual({ mapped: { 1: 0 }, added: [], removed: [0] })
    expect(matchArray(['a', 'b', 'c'], ['b', 'c', 'd'])).toEqual({ mapped: { 1: 0, 2: 1 }, added: [2], removed: [0] })
    const r = matchArray(['x', 'a', 'y'], ['x', 'b', 'y'], { identityKeys: [], maxLcsCells: 0 })
    expect(r).toEqual({ mapped: { 0: 0, 1: 1, 2: 2 }, added: [], removed: [], approximate: true })
  })

  it('identity: the first of id, key, name, code, uuid that every item has, scalar and unique per side', () => {
    // no id: by name, so a reordered and edited item is one moved and edited item, not removed + added
    expect(matchArray([{ name: 'a', v: 1 }, { name: 'b' }], [{ name: 'b' }, { name: 'a', v: 2 }])).toEqual({
      mapped: { 0: 1, 1: 0 },
      added: [],
      removed: [],
    })
    // id repeated on a side: the next key (code)
    expect(
      matchArray(
        [
          { id: 1, code: 'x' },
          { id: 1, code: 'y' },
        ],
        [{ id: 1, code: 'y' }],
      ),
    ).toEqual({ mapped: { 1: 0 }, added: [], removed: [0] })
    // a key one item lacks, or an object as a key, is not an identity: the next one (uuid)
    expect(
      matchArray(
        [
          { key: 'k', uuid: 'u1' },
          { uuid: 'u2', key: { k: 1 } },
        ],
        [{ uuid: 'u2' }],
      ),
    ).toEqual({ mapped: { 1: 0 }, added: [], removed: [0] })
    // no identity at all: equal items by LCS, the rest paired by position
    expect(matchArray([{ a: 1 }, { b: 1 }], [{ a: 1 }, { b: 2 }])).toEqual({ mapped: { 0: 0, 1: 1 }, added: [], removed: [] })
    // identities with nothing in common: every item removed and added (never paired by position)
    expect(matchArray([{ id: 1 }], [{ id: 2 }])).toEqual({ mapped: {}, added: [0], removed: [0] })
    // the keys are an option
    expect(matchArray([{ sku: 'a' }, { sku: 'b' }], [{ sku: 'b' }], { identityKeys: ['sku'], maxLcsCells: 1000 })).toEqual({
      mapped: { 1: 0 },
      added: [],
      removed: [0],
    })
  })

  it('an item whose identity changed (value or type) is one changed item, not removed and added', () => {
    // the pet store's generated GET /pets example: `id` 0 → a uuid string, the rest equal
    const pet = (id: unknown, tag: unknown) => ({
      id,
      category: { id, name: 'string' },
      name: 'doggie',
      photoUrls: ['string'],
      tags: [{ id: tag, name: 'string' }],
      status: 'available',
    })
    const uuid = '3fa85f64-5717-4562-b3fc-2c963f66afa6'
    const d = diff([pet(0, 0)], [pet(uuid, uuid)])
    expect(d.counts).toEqual({ add: 0, remove: 0, replace: 3, move: 0 })
    expect(d.changes.map((c) => c.label)).toEqual([
      '[0].id: number → string',
      '[0].category.id: number → string',
      '[0].tags[0].id: number → string',
    ])
    // no whole item on one side
    expect(d.rows.filter((r) => r.side !== 'both')).toEqual([])
    expect(matchArray([{ id: 1, name: 'a' }], [{ id: '1', name: 'a' }])).toEqual({ mapped: { 0: 0 }, added: [], removed: [] })
  })

  it('a reordered list is still matched by identity; items unlike any other stay removed and added', () => {
    const d = diff(
      [
        { id: 1, name: 'cat' },
        { id: 2, name: 'dog' },
        { id: 3, name: 'fish' },
      ],
      [
        { id: 3, name: 'fish' },
        { id: 1, name: 'cat' },
        { id: 4, name: 'bird' },
        { id: 5, name: 'dog' },
      ],
    )
    // 2 → 5 alike (`name` equal): one changed item; 4 is like no item: added; 3 moved
    expect(d.counts).toEqual({ add: 1, remove: 0, replace: 1, move: 1 })
    expect(
      matchArray(
        [
          { id: 1, v: 'a' },
          { id: 2, v: 'b' },
        ],
        [
          { id: 1, v: 'a' },
          { id: 3, v: 'c' },
        ],
      ),
    ).toEqual({
      mapped: { 0: 0 },
      added: [1],
      removed: [1],
    })
    expect(matchArray([{ id: 1 }, { id: 2, v: 'b' }], [{ id: 1 }])).toEqual({ mapped: { 0: 0 }, added: [], removed: [1] })
  })

  it('items matched by name: an item moved and edited is one move and one replace in the rows', () => {
    const d = diff(
      [
        { name: 'Bowl', qty: 1 },
        { name: 'Leash', qty: 1 },
      ],
      [
        { name: 'Leash', qty: 2 },
        { name: 'Bowl', qty: 1 },
      ],
    )
    expect(d.counts).toEqual({ add: 0, remove: 0, replace: 1, move: 1 })
    expect(d.changes.map((c) => c.label)).toEqual(['↕ [0]', '~[0].qty'])
  })

  it('increasingRun: the longest run that kept its order', () => {
    expect([...increasingRun([2, 0, 1])].sort()).toEqual([0, 1])
    expect([...increasingRun([0, 1, 2])].sort()).toEqual([0, 1, 2])
  })
})

describe('strings and text', () => {
  const LB = 'A friendly Labrador who loves long walks on the beach and meeting new people every single day.'
  const LA = 'A friendly Labrador who loves long walks in the park and meeting new people every single day.'

  it('a long string replaced gets word marks; a short one does not', () => {
    const d = diff({ about: LB, s: 'a' }, { about: LA, s: 'b' })
    const long = d.rows.find((r) => r.key === '"about": ')!
    expect(long.words!.b.filter((s) => s.x).map((s) => s.t)).toEqual(['on', 'beach'])
    expect(long.words!.a.filter((s) => s.x).map((s) => s.t)).toEqual(['in', 'park'])
    expect(d.rows.find((r) => r.key === '"s": ')!.words).toBeUndefined()
  })

  it('wordDiff over its budget: none (replaced whole)', () => {
    expect(wordDiff('a b c', 'a x c', 0)).toBeUndefined()
  })

  it('a YAML example: a line diff with word marks', () => {
    const d = diffValueTexts({ before: 'name: Rex\nkind: dog\nage: 3', after: 'name: Rex\nkind: cat\nage: 3\nchip: true' })
    expect(rows(d)).toBe(['=0 name: Rex', '~0 kind: dog → kind: cat', '=0 age: 3', '+0 chip: true'].join('\n'))
    expect(d.kind === 'diff' && d.note).toBe('text')
  })

  it('a media type change compares the texts line by line, without word marks', () => {
    const d = diffValueTexts({
      before: '{"name":"Rex"}',
      after: '<pet><name>Rex</name></pet>',
      media: ['application/json', 'application/xml'],
    })
    if (d.kind !== 'diff') throw new Error(d.kind)
    expect(d.note).toBe('media')
    expect(d.rows.every((r) => !r.words)).toBe(true)
  })

  it('formatting only (whitespace, indentation) is no change', () => {
    expect(diffValueTexts({ before: '<a>\n  <b>1</b>\n</a>', after: '<a>\n    <b>1</b>\n</a>' })).toEqual({
      kind: 'same',
      formatting: true,
    })
  })
})

describe('budgets', () => {
  it('a text over maxText, a value over maxNodes, rows over maxRows: skipped as too large', () => {
    expect(diffValueTexts({ before: '"a"', after: '"b"' }, { maxText: 2 })).toEqual({ kind: 'skip', reason: 'too-large' })
    expect(diffValues([1, 2, 3], [1, 2, 4], { maxNodes: 2 })).toEqual({ kind: 'skip', reason: 'too-large' })
    expect(diffValues([1, 2, 3], [1, 2, 4], { maxRows: 2 })).toEqual({ kind: 'skip', reason: 'too-large' })
  })

  it('an array over the LCS budget is matched by position and says so', () => {
    const b = Array.from({ length: 600 }, (_, i) => `v${i}`)
    const a = [...b].reverse()
    const d = diffValues(b, a)
    if (d.kind !== 'diff') throw new Error(d.kind)
    expect(d.approximate).toBe(true)
  })

  it('a large value with two edits stays fast and folds to a few rows', () => {
    const users = Array.from({ length: 1000 }, (_, i) => ({
      id: i,
      name: `user ${i}`,
      email: `u${i}@x.org`,
      quota: { used: i, limit: 1000 },
    }))
    const after = users.map((u) => (u.id === 7 ? { ...u, name: 'changed' } : u.id === 900 ? { ...u, quota: { used: 1, limit: 2000 } } : u))
    const t = performance.now()
    const d = diff(users, after)
    expect(performance.now() - t).toBeLessThan(500)
    expect(d.changes.map((c) => c.pointer)).toEqual(['/7/name', '/900/quota/used', '/900/quota/limit'])
    const shown = foldRows(d.rows, 3, () => false, false)
    expect(shown.length).toBeLessThan(20)
    const folds = shown.filter((x) => 'fold' in x)
    expect(folds).toHaveLength(3)
    // a fold says where the code after it is
    expect('fold' in folds[0]! && folds[0].fold.at).toMatch(/^\[[67]\]/)
  })
})

describe('folds', () => {
  const d = diff(
    Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i])),
    Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i === 10 ? -1 : i])),
  )

  it('unchanged runs fold, keeping 3 rows next to a change and none at the edges', () => {
    const shown = foldRows(d.rows, 3, () => false, false)
    const text = shown.map((x) => ('fold' in x ? `… ${x.fold.to - x.fold.from}` : (x.row.key ?? x.row.text))).join(' ')
    expect(text).toBe('… 8 "k7":  "k8":  "k9":  "k10":  "k11":  "k12":  "k13":  … 7')
  })

  it('a fold opened by the reader, or Show unchanged, shows every row', () => {
    expect(foldRows(d.rows, 3, (id) => id === 'f0', false).filter((x) => 'fold' in x)).toHaveLength(1)
    expect(foldRows(d.rows, 3, () => false, true)).toHaveLength(d.rows.length)
  })

  it('an unchanged value never folds', () => {
    expect(foldRows(plainRows({ a: Array.from({ length: 50 }, (_, i) => i) }), 3, () => false, false)).toHaveLength(54)
  })
})
