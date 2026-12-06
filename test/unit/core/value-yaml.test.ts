// An example value's rows in YAML syntax (src/core/value-yaml.ts): built from the JSON rows of a value or of a value
// diff, so the marks are the same rows' marks. Rows compared as text (rowsText: mark, depth, dashes, key, value).
import { describe, expect, it } from 'vite-plus/test'
import { parse } from 'yaml'
import { diffValues } from '../../../src/core/value-diff'
import { plainRows, rowsText, type ValueDiff } from '../../../src/core/value-rows'
import { yamlRows, yamlString, yamlText } from '../../../src/core/value-yaml'

const diff = (b: unknown, a: unknown) => {
  const d: ValueDiff = diffValues(b, a)
  if (d.kind !== 'diff') throw new Error(`no diff: ${d.kind}`)
  return d
}
const yrows = (b: unknown, a: unknown) => rowsText(yamlRows(diff(b, a).rows))

describe('YAML text of a value', () => {
  it('nested objects: key: value, an opener key: with its members indented under it', () => {
    const v = { name: 'Rex', owner: { name: 'Ann', address: { city: 'Oslo', zip: 1234 } }, ok: true, gone: null }
    expect(yamlText(v)).toBe(
      ['name: Rex', 'owner:', '  name: Ann', '  address:', '    city: Oslo', '    zip: 1234', 'ok: true', 'gone: null'].join('\n'),
    )
    expect(parse(yamlText(v))).toEqual(v)
  })

  it('arrays of objects: each item on its dash with its first member, the others under it', () => {
    const v = { pets: [{ id: 1, name: 'Rex', tags: ['a', 'b'] }, { id: 2 }], matrix: [[1, 2], [3]] }
    expect(yamlText(v)).toBe(
      [
        'pets:',
        '  - id: 1',
        '    name: Rex',
        '    tags:',
        '      - a',
        '      - b',
        '  - id: 2',
        'matrix:',
        '  - - 1',
        '    - 2',
        '  - - 3',
      ].join('\n'),
    )
    expect(parse(yamlText(v))).toEqual(v)
  })

  it('a root array, a root scalar, empty {} and []', () => {
    expect(yamlText([{ a: {} }, [], 'x'])).toBe(['- a: {}', '- []', '- x'].join('\n'))
    expect(yamlText({})).toBe('{}')
    expect(yamlText([])).toBe('[]')
    expect(yamlText('plain')).toBe('plain')
    expect(yamlText(42)).toBe('42')
    expect(parse(yamlText({ e: {}, l: [], n: [{}] }))).toEqual({ e: {}, l: [], n: [{}] })
  })

  it('multiline strings stay on one row, double-quoted with \\n', () => {
    const v = { text: 'line one\nline two', tab: 'a\tb' }
    expect(yamlText(v)).toBe('text: "line one\\nline two"\ntab: "a\\tb"')
    expect(parse(yamlText(v))).toEqual(v)
  })

  it('special scalars are quoted: booleans and null words, numbers, dates, ": ", " #", leading and trailing spaces', () => {
    const s = [
      'yes',
      'No',
      'on',
      'OFF',
      'true',
      'null',
      '~',
      '',
      '123',
      '1.5',
      '2026-01-01',
      'a: b',
      'a #b',
      ' x',
      'x ',
      '-x',
      '@x',
      '*a',
      '&a',
      '!t',
      '%p',
      '"q"',
      "it's",
      '[1]',
      '{a}',
      '.inf',
      'y',
      'n',
    ]
    for (const x of s) {
      expect(yamlString(x), x).toMatch(/^"/)
      expect(parse(`v: ${yamlString(x)}`), x).toEqual({ v: x })
    }
    // plain where nothing else reads it
    for (const x of ['Rex', 'a b c', 'image/png', 'user@example.com', 'snake_case', 'v1.2-beta', 'Ünïcode', 'Yesterday']) {
      expect(yamlString(x), x).toBe(x)
      expect(parse(`v: ${yamlString(x)}`), x).toEqual({ v: x })
    }
  })

  it('keys that need it are quoted the same way', () => {
    const v = { '200': 'ok', 'a b': 1, 'x-y': 2, '': 3, on: 4, 'k: v': 5 }
    const t = yamlText(v)
    expect(t).toContain('"200": ok')
    expect(t).toContain('a b: 1')
    expect(t).toContain('"on": 4')
    expect(t).toContain('"": 3')
    expect(parse(t)).toEqual(v)
  })

  it('round-trips a mixed value through the yaml parser', () => {
    const v = {
      id: 'a1b2',
      when: '2026-12-05T10:00:00Z',
      price: -19.99,
      ratio: 1e-7,
      flags: [true, false, null],
      nested: { deep: [{ a: [{ b: { c: 'd' } }] }] },
      quote: 'say "hi" \\ bye',
      unicode: 'naïve café ☕',
    }
    expect(parse(yamlText(v))).toEqual(v)
  })
})

describe('YAML rows of a value diff: the same marks as the JSON rows', () => {
  it('a changed scalar: one replaced row, old → new as YAML scalars', () => {
    expect(yrows({ name: 'Rex', price: 19.99 }, { name: 'Max', price: 24.5 })).toBe(
      ['~0 name: Rex → Max', '~0 price: 19.99 → 24.5'].join('\n'),
    )
  })

  it('members added and removed in a nested object', () => {
    expect(yrows({ a: { x: 1, w: 2 } }, { a: { x: 1, z: 3 } })).toBe(['=0 a:', '=1 x: 1', '-1 w: 2', '+1 z: 3'].join('\n'))
    // `y` is a YAML 1.1 boolean: quoted, as a key too
    expect(yrows({ y: 1 }, { y: 2 })).toBe('~0 "y": 1 → 2')
  })

  it('an array of objects: an added item is one dash row and its members, all added', () => {
    const t = yrows(
      { pets: [{ id: 1, name: 'Rex' }] },
      {
        pets: [
          { id: 1, name: 'Rex' },
          { id: 2, name: 'Max' },
        ],
      },
    )
    expect(t).toBe(['=0 pets:', '=1 - id: 1', '=2 name: Rex', '+1 - id: 2', '+2 name: Max'].join('\n'))
  })

  it("an item's first member changed: the change on the item's dash row", () => {
    const t = yrows({ pets: [{ id: 1, name: 'Rex' }] }, { pets: [{ id: 1, name: 'Max' }] })
    expect(t).toBe(['=0 pets:', '=1 - id: 1', '~2 name: Rex → Max'].join('\n'))
    const u = yrows([{ name: 'Rex', id: 1 }], [{ name: 'Max', id: 1 }])
    expect(u).toBe(['~0 - name: Rex → Max', '=1 id: 1'].join('\n'))
  })

  it("an item's first member removed: the dash on a row of its own (the item is on both sides)", () => {
    const t = yrows([{ a: 1, b: 2 }], [{ b: 2 }])
    expect(t).toBe(['=0 -', '-1 a: 1', '=1 b: 2'].join('\n'))
  })

  it('a moved item keeps its move on its dash row', () => {
    const d = diff(
      [
        { id: 1, n: 'a' },
        { id: 2, n: 'b' },
      ],
      [
        { id: 2, n: 'b' },
        { id: 1, n: 'a' },
      ],
    )
    const y = yamlRows(d.rows)
    const moved = d.rows.filter((r) => r.moved !== undefined).map((r) => r.moved)
    expect(y.filter((r) => r.moved !== undefined).map((r) => r.moved)).toEqual(moved)
    expect(y.every((r) => r.lead === undefined || r.lead === '- ')).toBe(true)
  })

  it('a value replaced by another type: removed rows then added rows', () => {
    expect(yrows({ v: { a: 1 } }, { v: [1] })).toBe(['-0 v:', '-1 a: 1', '+0 v:', '+1 - 1'].join('\n'))
  })

  it('empty {} and [] as values and as changes', () => {
    // an empty object that gained a member: its opener is on both sides (the JSON rows' `{`), the member added
    expect(yrows({ a: {}, b: [] }, { a: { x: 1 }, b: [] })).toBe(['=0 a:', '+1 x: 1', '=0 b: []'].join('\n'))
    expect(yrows({ a: [1], b: 1 }, { a: [], b: 1 })).toBe(['=0 a:', '-1 - 1', '=0 b: 1'].join('\n'))
  })

  it("a long string's word marks: the quotes taken off a plain string, kept on a quoted one", () => {
    const b = 'A friendly dog who loves long walks on the beach and meeting new people'
    const a = 'A friendly dog who loves long walks in the park and meeting new people'
    const y = yamlRows(diff({ about: b }, { about: a }).rows)
    const r = y.find((x) => x.mark === 'replace')!
    expect(r.text).toBe(a)
    expect(r.words!.a.map((s) => s.t).join('')).toBe(a)
    expect(r.words!.b.map((s) => s.t).join('')).toBe(b)
    expect(r.words!.a.filter((s) => s.x).map((s) => s.t.trim())).toEqual(['in', 'park'])
    const q = yamlRows(diff({ about: b + ': x' }, { about: a + ': x' }).rows).find((x) => x.mark === 'replace')!
    expect(q.text).toBe(JSON.stringify(a + ': x'))
    expect(q.words!.a.map((s) => s.t).join('')).toBe(JSON.stringify(a + ': x'))
  })

  it('multiline strings changed: one replaced row', () => {
    expect(yrows({ t: 'a\nb' }, { t: 'a\nc' })).toBe('~0 t: "a\\nb" → "a\\nc"')
  })

  it('every mark and pointer of the JSON rows that YAML has a row for is kept', () => {
    const b = { list: [{ id: 1, tags: ['x'] }, { id: 2 }], meta: { v: 1 } }
    const a = { list: [{ id: 1, tags: ['x', 'y'] }, { id: 3 }], meta: { v: 2 }, extra: true }
    const d = diff(b, a)
    const y = yamlRows(d.rows)
    const marks = (rs: typeof y) =>
      rs.filter((r) => r.mark && !(r.key === undefined && /^[}\]]$/.test(r.text))).map((r) => `${r.mark}${r.pointer}`)
    // closers and item openers fold into other rows; the marks of value rows are the same
    const json = marks(d.rows.filter((r) => !(r.key === undefined && (r.text === '{' || r.text === '['))))
    expect(marks(y)).toEqual(json)
    // the docs rows of one value: the rows the plain JSON has
    expect(yamlRows(plainRows(a)).every((r) => !r.mark)).toBe(true)
  })

  it('is cached per rows array', () => {
    const d = diff({ a: 1 }, { a: 2 })
    expect(yamlRows(d.rows)).toBe(yamlRows(d.rows))
  })
})
