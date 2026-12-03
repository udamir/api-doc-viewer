// Member names from a document never reach a prototype: a slice, a pointer lookup, a decycled copy, a generated
// example and a merged row keep `__proto__`, `constructor` and `prototype` as data, and Object.prototype stays clean.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { get, own, setOwn } from '../../../src/core/pointer'
import { sampleOf } from '../../../src/core/sample'
import { graft, sliceDocument } from '../../../src/core/slice'
import { decycle } from '../../../src/worker/decycle'

const PAYLOAD = '{"__proto__":{"polluted":"yes"},"components":{"schemas":{"A":{"properties":{"x":{"$ref":"#/__proto__/polluted"}}}}}}'

const clean = () => {
  expect(({} as any).polluted).toBeUndefined()
  expect((Object as any).polluted).toBeUndefined()
  expect((Function.prototype as any).polluted).toBeUndefined()
}
afterEach(() => {
  delete (Object.prototype as any).polluted
  delete (Object as any).polluted
  delete (Function.prototype as any).polluted
})

describe('slices', () => {
  it.each([false, true])('the reproduced payload, rootMembers %s: no pollution, __proto__ survives as data', (rootMembers) => {
    const doc = JSON.parse(PAYLOAD)
    const r = sliceDocument(doc, ['/components/schemas/A'], undefined, rootMembers)
    clean()
    const out = r.doc as any
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
    expect(Object.hasOwn(out, '__proto__')).toBe(true)
    expect(own(out, '__proto__')).toEqual({ polluted: 'yes' })
    expect(out.components.schemas.A.properties.x.$ref).toBe('#/__proto__/polluted')
  })

  it('constructor / prototype paths reach only own members', () => {
    const doc = JSON.parse(
      '{"constructor":{"prototype":{"polluted":"yes"}},"components":{"schemas":{"A":{"properties":{"x":{"$ref":"#/constructor/prototype/polluted"},"y":{"$ref":"#/__proto__/polluted"},"z":{"$ref":"#/toString"}}}}}}',
    )
    const r = sliceDocument(doc, ['/components/schemas/A'], undefined, false)
    clean()
    expect((r.doc as any).constructor).toEqual({ prototype: { polluted: 'yes' } })
    expect(Object.hasOwn(r.doc as object, 'toString')).toBe(false)
  })

  it('a slice over the budget stubs under an own __proto__ without touching the prototype', () => {
    const doc = JSON.parse('{"paths":{"/a":{"get":{"__proto__":{"deep":{"polluted":"yes"}}}}}}')
    const r = sliceDocument(doc, ['/paths/~1a/get'], 1, false)
    clean()
    const get_ = (r.doc as any).paths['/a'].get
    expect(Object.hasOwn(get_, '__proto__')).toBe(true)
    expect(r.stubs).toEqual(['/paths/~1a/get/__proto__'])
  })

  it('graft keeps __proto__ as data', () => {
    const target: any = {}
    graft(target, JSON.parse('{"__proto__":{"polluted":"yes"},"a":{"__proto__":{"polluted":"yes"}}}'))
    clean()
    expect(Object.getPrototypeOf(target)).toBe(Object.prototype)
    expect(own(target, '__proto__')).toEqual({ polluted: 'yes' })
    expect(own(target.a, '__proto__')).toEqual({ polluted: 'yes' })
  })
})

describe('pointers', () => {
  it('get reads own members only', () => {
    const doc = JSON.parse('{"__proto__":{"x":1},"a":[1,2]}')
    expect(get(doc, '/__proto__/x')).toBe(1)
    expect(get({}, '/__proto__')).toBeUndefined()
    expect(get({}, '/constructor')).toBeUndefined()
    expect(get({}, '/constructor/prototype')).toBeUndefined()
    expect(get({ a: {} }, '/a/toString')).toBeUndefined()
    expect(get(doc, '/a/1')).toBe(2)
  })

  it('setOwn defines __proto__ as an own member', () => {
    const o: any = {}
    setOwn(o, '__proto__', { polluted: 'yes' })
    setOwn(o, 'constructor', 1)
    clean()
    expect(Object.getPrototypeOf(o)).toBe(Object.prototype)
    expect(Object.keys(o)).toEqual(['__proto__', 'constructor'])
  })
})

describe('document copies', () => {
  it('decycle keeps an own __proto__ as data', () => {
    const shared = { a: { b: 1 } }
    const doc = JSON.parse('{"__proto__":{"polluted":"yes"},"x":{}}')
    doc.x.one = shared
    doc.x.two = shared
    const r = decycle(doc)
    clean()
    expect(r.refs).toBe(1)
    const out = r.doc as any
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype)
    expect(own(out, '__proto__')).toEqual({ polluted: 'yes' })
  })

  it('an example of a schema with a __proto__ property', () => {
    const schema = JSON.parse(
      '{"allOf":[{"type":"object","properties":{"__proto__":{"type":"object","properties":{"polluted":{"type":"string","example":"yes"}}}}},{"type":"object","properties":{"b":{"type":"integer"}}}]}',
    )
    const ex = sampleOf(schema) as any
    clean()
    expect(Object.getPrototypeOf(ex)).toBe(Object.prototype)
    expect(own(ex, '__proto__')).toEqual({ polluted: 'yes' })
    expect(Object.keys(ex)).toEqual(['__proto__', 'b'])
  })
})
