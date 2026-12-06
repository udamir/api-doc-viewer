// Examples of a comparison: collected once per side from the lines (examplesOf, exampleSides) and paired across
// versions (pairExamples): by place, media type, name, then position; renamed examples, generated ↔ written.
import { describe, expect, it } from 'vite-plus/test'
import { type ExampleItem, examplesOf, exampleSides, pairExamples } from '../../../src/lines/examples'
import { parseLines } from '../../helpers/dsl'

const item = (where: string, value: string, o: Partial<ExampleItem> = {}): ExampleItem => ({
  where,
  generated: false,
  parts: [{ label: '', value }],
  ...o,
})
const show = (ps: ReturnType<typeof pairExamples>) =>
  ps.map(
    (p) =>
      `${p.where}${p.title ? ':' + p.title : ''} ${p.status}${p.renamedFrom !== undefined ? ` from ${p.renamedFrom}` : ''}${p.documented ? ` documented-${p.documented}` : ''}${p.generated ? ' generated' : ''}`,
  )

describe('collected from a comparison', () => {
  const lines = parseLines(`S_0 Request body :: application/json
=_0 n:name | t:string
~a0 z:example | h:Example | -x:dog | +x:puppy
~a1 z:example | h:Value | -c:{"name":"Rex"} | +c:{"name":"Rex","age":1}
+a0 z:example | h:Example | x:cat
+a1 z:example | h:Value | c:{"name":"Tom"}
S_0 404 Not found
-a0 z:example | h:Example | c:{"code":404}`)

  it('each example once per side it is on, tagged; documentation lines untagged', () => {
    const items = examplesOf(lines)
    expect(items.map((x) => `${x.side}:${x.title ?? ''}:${x.parts[0]!.value}`)).toEqual([
      'after:puppy:{"name":"Rex","age":1}',
      'after:cat:{"name":"Tom"}',
      'before:dog:{"name":"Rex"}',
      'before::{"code":404}',
    ])
    const docs = examplesOf(parseLines('S_0 Request body\n=_0 z:example | h:Example | c:{"a":1}'))
    expect(docs[0]!.side).toBeUndefined()
    expect(exampleSides(docs)).toEqual({ before: docs, after: docs, diff: false })
  })

  it('split and paired: a renamed and edited example, an added one, a removed response example', () => {
    const { before, after, diff } = exampleSides(examplesOf(lines))
    expect(diff).toBe(true)
    expect(before.every((x) => x.side === undefined)).toBe(true)
    expect(show(pairExamples(before, after))).toEqual([
      'Request body · application/json:puppy changed from dog',
      'Request body · application/json:cat added',
      '404 Not found removed',
    ])
  })
})

describe('pairExamples', () => {
  it('a summary edit of a single example stays one changed pair; required in the place changes nothing', () => {
    const ps = pairExamples(
      [item('Request body · application/json', '1', { title: 'A' })],
      [item('Request body · application/json · required', '2', { title: 'B' })],
    )
    expect(show(ps)).toEqual(['Request body · application/json · required:B changed from A'])
  })

  it('a named example renamed with the same value: unchanged, renamed from', () => {
    const b = [
      item('200 OK', '{"a":1}', { title: 'cat' }),
      item('200 OK', '{"b":1}', { title: 'bird' }),
      item('200 OK', '{"c":1}', { title: 'dog' }),
    ]
    const a = [
      item('200 OK', '{"a":1}', { title: 'cat' }),
      item('200 OK', '{"b":1}', { title: 'parrot' }),
      item('200 OK', '{"c":2}', { title: 'dog' }),
    ]
    expect(show(pairExamples(b, a))).toEqual(['200 OK:cat unchanged', '200 OK:parrot unchanged from bird', '200 OK:dog changed'])
  })

  it('equal values by JSON, not by text (key order)', () => {
    expect(pairExamples([item('R', '{"a":1,"b":2}')], [item('R', '{"b":2,"a":1}')])[0]!.status).toBe('unchanged')
  })

  it('generated ↔ written: documented added / removed; both generated: generated', () => {
    const b = [
      item('Request body', '{"n":"string"}', { generated: true }),
      item('200 OK', '{"id":1}'),
      item('201 Created', '{}', { generated: true }),
    ]
    const a = [
      item('Request body', '{"n":"Rex"}'),
      item('200 OK', '{"id":0}', { generated: true }),
      item('201 Created', '{"x":""}', { generated: true }),
    ]
    expect(show(pairExamples(b, a))).toEqual([
      'Request body changed documented-added',
      '200 OK changed documented-removed',
      '201 Created changed generated',
    ])
  })

  it('by media type: the same response in two media types pairs each with its own', () => {
    const b = [item('200 OK', '{"a":1}', { media: 'application/json' }), item('200 OK', '<a/>', { media: 'application/xml' })]
    const a = [item('200 OK', '<a>1</a>', { media: 'application/xml' }), item('200 OK', '{"a":1}', { media: 'application/json' })]
    const ps = pairExamples(b, a)
    expect(ps.map((p) => `${p.after?.media} ${p.status}`)).toEqual(['application/xml changed', 'application/json unchanged'])
  })

  it('the lines paired them (`pair`): kept as a pair, whatever their titles and values', () => {
    const b = [item('200 OK', '{"a":1}', { title: 'x', pair: 7 }), item('200 OK', '{"b":1}', { title: 'y', pair: 8 })]
    const a = [item('200 OK', '{"b":2}', { title: 'x', pair: 8 }), item('200 OK', '{"a":1}', { title: 'z', pair: 7 })]
    expect(show(pairExamples(b, a))).toEqual(['200 OK:x changed from y', '200 OK:z unchanged from x'])
  })

  it('never across places: a 200 example removed and a 201 example added stay removed and added (the removed first: nothing before it)', () => {
    expect(show(pairExamples([item('200 OK', '{"a":1}')], [item('201 Created', '{"a":1}')]))).toEqual([
      '200 OK removed',
      '201 Created added',
    ])
  })

  it('several renamed and edited in one place: no guess, each added and removed (one left on each side pairs)', () => {
    const b = [item('R', '1', { title: 'a' }), item('R', '2', { title: 'b' })]
    const a = [item('R', '3', { title: 'c' }), item('R', '4', { title: 'd' })]
    expect(show(pairExamples(b, a)).sort()).toEqual(['R:a removed', 'R:b removed', 'R:c added', 'R:d added'])
    expect(show(pairExamples(b.slice(0, 1), a.slice(0, 1)))).toEqual(['R:c changed from a'])
  })

  it('position among the same title; a removed example keeps its place after the one before it', () => {
    expect(show(pairExamples([item('R', '1'), item('R', '2'), item('R', '9')], [item('R', '1'), item('R', '3')]))).toEqual([
      'R unchanged',
      'R changed',
      'R removed',
    ])
  })
})
