// An example value in YAML: the text is js-yaml's (src/core/yaml-format.ts); the rows (src/core/value-yaml.ts) are
// the JSON rows of a value or of a value diff mapped onto that text, so the marks are the same rows' marks. Rows
// compared as text (rowsText: mark, depth, dashes, key, value).
import { describe, expect, it } from 'vite-plus/test'
import { parse } from 'yaml'
import { diffValues } from '../../../src/core/value-diff'
import { type JsonDiffRow, plainRows, rowsText, type ValueDiff } from '../../../src/core/value-rows'
import { yamlKind, yamlRows } from '../../../src/core/value-yaml'
import { yamlKey, yamlText } from '../../../src/core/yaml-format'

const diff = (b: unknown, a: unknown) => {
  const d: ValueDiff = diffValues(b, a)
  if (d.kind !== 'diff') throw new Error(`no diff: ${d.kind}`)
  return d
}
const yrows = (b: unknown, a: unknown) => rowsText(yamlRows(diff(b, a).rows))
/** a YAML row as the view draws it: indent, dashes, key, value */
const line = (r: JsonDiffRow) => '  '.repeat(r.depth) + (r.lead ?? '') + (r.key ?? '') + r.text
/** the rows of one value, as text: line for line js-yaml's text */
const rowsOf = (v: unknown) =>
  yamlRows(plainRows(v))
    .map((r) => line(r).trimEnd())
    .join('\n') + '\n'
/** the text of a value; its rows read as the same text; it reads back as the value */
const yaml = (v: unknown) => {
  const t = yamlText(v)
  expect(rowsOf(v)).toBe(t)
  expect(parse(t)).toEqual(v)
  return t
}

describe('YAML text of a value (js-yaml), and its rows line for line', () => {
  it('nested objects: key: value, an opener key: with its members indented under it', () => {
    const v = { name: 'Rex', owner: { name: 'Ann', address: { city: 'Oslo', zip: 1234 } }, ok: true, gone: null }
    expect(yaml(v)).toBe(
      ['name: Rex', 'owner:', '  name: Ann', '  address:', '    city: Oslo', '    zip: 1234', 'ok: true', 'gone: null', ''].join('\n'),
    )
  })

  it('arrays of objects: each item on its dash with its first member, the others under it', () => {
    const v = { pets: [{ id: 1, name: 'Rex', tags: ['a', 'b'] }, { id: 2 }], matrix: [[1, 2], [3]] }
    expect(yaml(v)).toBe(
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
        '',
      ].join('\n'),
    )
  })

  it('a root array, a root scalar, empty {} and []', () => {
    expect(yaml([{ a: {} }, [], 'x'])).toBe(['- a: {}', '- []', '- x', ''].join('\n'))
    expect(yaml({})).toBe('{}\n')
    expect(yaml([])).toBe('[]\n')
    expect(yaml('plain')).toBe('plain\n')
    expect(yaml(42)).toBe('42\n')
    // `n` is a YAML 1.1 boolean: a quoted key
    expect(yaml({ e: {}, l: [], n: [{}] })).toBe(['e: {}', 'l: []', '"n":', '  - {}', ''].join('\n'))
  })

  it('multiline strings: literal blocks, a line per row, indented under their key or item', () => {
    expect(yaml({ text: 'line one\nline two', tab: 'a\tb' })).toBe(['text: |-', '  line one', '  line two', 'tab: "a\\tb"', ''].join('\n'))
    const v = {
      o: { t: 'x\ny\n', keep: 'a\n\n' },
      a: ['p\nq', ['r\ns'], { k: 'u\n\nv' }],
      lead: '  sp\nx',
      crlf: 'a\r\nb',
    }
    expect(yaml(v)).toBe(
      [
        'o:',
        '  t: |',
        '    x',
        '    y',
        '  keep: |+',
        '    a',
        '',
        'a:',
        '  - |-',
        '    p',
        '    q',
        '  - - |-',
        '      r',
        '      s',
        '  - k: |-',
        '      u',
        '',
        '      v',
        'lead: |2-',
        '    sp',
        '  x',
        'crlf: "a\\r\\nb"',
        '',
      ].join('\n'),
    )
    expect(yaml('a\nb')).toBe('|-\n  a\n  b\n')
  })

  it('special scalars are quoted: booleans and null words, numbers, dates, ": ", " #", leading - : #, spaces, empty', () => {
    const s = ['yes', 'No', 'on', 'OFF', 'true', 'null', '~', '', '123', '1.0', '1.5', '0x1f', '.inf', '2026-01-01']
    const more = ['a: b', 'a #b', ' x', 'x ', '-x', ':x', '#x', '@x', '*a', '&a', '!t', '%p', '"q"', '[1]', '{a}', 'y', 'n']
    for (const x of [...s, ...more]) {
      const t = yaml({ v: x })
      expect(t, x).toMatch(/^v: "/)
    }
    expect(yaml({ v: 'yes', w: '1.0', x: '-x', y: '', z: 'a #b' })).toBe(
      ['v: "yes"', 'w: "1.0"', 'x: "-x"', '"y": ""', 'z: "a #b"', ''].join('\n'),
    )
    // plain where nothing else reads it
    for (const x of ['Rex', 'a b c', 'image/png', 'user@example.com', 'snake_case', 'v1.2-beta', 'Ünïcode', 'Yesterday', "it's", 'x,y']) {
      expect(yaml({ v: x }), x).toBe(`v: ${x}\n`)
    }
  })

  it('keys are written by js-yaml too, quoted where they need it', () => {
    const v = { '200': 'ok', 'a b': 1, 'x-y': 2, '': 3, on: 4, 'k: v': 5 }
    const t = yaml(v)
    expect(t).toBe(['"200": ok', 'a b: 1', 'x-y: 2', '"": 3', '"on": 4', '"k: v": 5', ''].join('\n'))
    expect(yamlKey('a\nb')).toBe('"a\\nb"')
  })

  it('numbers as js-yaml writes them, and a mixed value round-trips', () => {
    expect(yaml({ n: [1e-7, -19.99, 1e21, 0] })).toBe(['"n":', '  - 1.e-7', '  - -19.99', '  - 1e+21', '  - 0', ''].join('\n'))
    yaml({
      id: 'a1b2',
      when: '2026-12-05T10:00:00Z',
      price: -19.99,
      flags: [true, false, null],
      nested: { deep: [{ a: [{ b: { c: 'd' } }] }] },
      quote: 'say "hi" \\ bye',
      unicode: 'naïve café ☕',
      text: 'one\ntwo',
    })
  })

  it('colours: a block header and {} [] punctuation, numbers, literals, the rest strings', () => {
    expect(['|-', '|', '|2-', '{}', '[]'].map(yamlKind)).toEqual(['p', 'p', 'p', 'p', 'p'])
    expect(['1', '-19.99', '1.e-7', '1e+21'].map(yamlKind)).toEqual(['n', 'n', 'n', 'n'])
    expect(['true', 'null', 'Rex', '1a', '"1.0"', '-x'].map(yamlKind)).toEqual(['l', 'l', 's', 's', 's', 's'])
    expect(
      yamlRows(plainRows({ t: 'a\n12' }))
        .filter((r) => r.block)
        .map((r) => r.text),
    ).toEqual(['a', '12'])
  })
})

describe('YAML rows of a value diff: the same marks as the JSON rows', () => {
  it('a changed scalar: one replaced row, old → new as YAML scalars', () => {
    expect(yrows({ name: 'Rex', price: 19.99 }, { name: 'Max', price: 24.5 })).toBe(
      ['~0 name: Rex → Max', '~0 price: 19.99 → 24.5'].join('\n'),
    )
    expect(yrows({ v: 'yes' }, { v: 'no' })).toBe('~0 v: "yes" → "no"')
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
    expect(rowsText(y)).toBe(['=0 - id: 2 ↕1', '=1 "n": b', '=0 - id: 1', '=1 "n": a'].join('\n'))
  })

  it('a value replaced by another type: removed rows then added rows', () => {
    expect(yrows({ v: { a: 1 } }, { v: [1] })).toBe(['-0 v:', '-1 a: 1', '+0 v:', '+1 - 1'].join('\n'))
  })

  it('empty {} and [] as values and as changes', () => {
    // an empty object that gained a member: its opener is on both sides (the JSON rows' `{`), the member added
    expect(yrows({ a: {}, b: [] }, { a: { x: 1 }, b: [] })).toBe(['=0 a:', '+1 x: 1', '=0 b: []'].join('\n'))
    expect(yrows({ a: [1], b: 1 }, { a: [], b: 1 })).toBe(['=0 a:', '-1 - 1', '=0 b: 1'].join('\n'))
    expect(yrows({ a: 1 }, { a: {} })).toBe(['-0 a: 1', '+0 a: {}'].join('\n'))
  })

  it("a long string's word marks: on the YAML text shown, plain or quoted", () => {
    const b = 'A friendly dog who loves long walks on the beach and meeting new people'
    const a = 'A friendly dog who loves long walks in the park and meeting new people'
    const y = yamlRows(diff({ about: b }, { about: a }).rows)
    const r = y.find((x) => x.mark === 'replace')!
    expect(r.text).toBe(a)
    expect(r.words!.a.map((s) => s.t).join('')).toBe(a)
    expect(r.words!.b.map((s) => s.t).join('')).toBe(b)
    expect(r.words!.a.filter((s) => s.x).map((s) => s.t.trim())).toEqual(['in', 'park'])
    // quoted by js-yaml (`: `): the marks on its quoted text
    const q = yamlRows(diff({ about: b + ': x' }, { about: a + ': x' }).rows).find((x) => x.mark === 'replace')!
    expect(q.text).toBe(JSON.stringify(a + ': x'))
    expect(q.words!.a.map((s) => s.t).join('')).toBe(q.text)
    expect(q.words!.b.map((s) => s.t).join('')).toBe(q.was)
    expect(q.words!.a.filter((s) => s.x).map((s) => s.t.trim())).toEqual(['in', 'park'])
    // quoted on one side only: each side's marks are its own text
    const o = yamlRows(diff({ about: b }, { about: a + ' #1' }).rows).find((x) => x.mark === 'replace')!
    expect(o.was).toBe(b)
    expect(o.text).toBe(JSON.stringify(a + ' #1'))
    expect(o.words!.b.map((s) => s.t).join('')).toBe(o.was)
    expect(o.words!.a.map((s) => s.t).join('')).toBe(o.text)
  })

  it('multiline strings changed: a block under one header, its changed lines replaced with word marks', () => {
    const b = { t: 'first line\nthe quick brown fox\nlast line', n: 1 }
    const a = { t: 'first line\nthe quick red fox\nlast line', n: 1 }
    const y = yamlRows(diff(b, a).rows)
    expect(rowsText(y)).toBe(
      ['=0 t: |-', '=1 first line', '~1 the quick brown fox → the quick red fox', '=1 last line', '=0 "n": 1'].join('\n'),
    )
    const r = y.find((x) => x.mark === 'replace')!
    expect(r.words!.a.filter((s) => s.x).map((s) => s.t)).toEqual(['red'])
    expect(y.filter((x) => x.block).every((x) => x.pointer === '/t')).toBe(true)
    // a line added
    expect(yrows({ t: 'a\nb' }, { t: 'a\nb\nc' })).toBe(['=0 t: |-', '=1 a', '=1 b', '+1 c'].join('\n'))
  })

  it('a one-line string that became multiline: the old value removed, the new block added', () => {
    expect(yrows({ t: 'a' }, { t: 'a\nb' })).toBe(['-0 t: a', '+0 t: |-', '+1 a', '+1 b'].join('\n'))
    // an added multiline value: every line of its block added
    expect(yrows({}, { t: 'a\nb' })).toBe(['+0 t: |-', '+1 a', '+1 b'].join('\n'))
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
