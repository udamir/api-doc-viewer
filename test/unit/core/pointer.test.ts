import { describe, expect, it } from 'vite-plus/test'
import { escape, get, join, lastKey, parent, refToPointer, resolveRef, segments, toPointer, unescape } from '../../../src/core/pointer'

describe('JSON pointers', () => {
  it('escapes and unescapes keys', () => {
    expect(escape('a/b~c')).toBe('a~1b~0c')
    expect(unescape('a~1b~0c')).toBe('a/b~c')
    expect(join('/paths', '/pets/{id}')).toBe('/paths/~1pets~1{id}')
    expect(toPointer(['paths', '/pets', 0])).toBe('/paths/~1pets/0')
  })
  it('splits, navigates and reads', () => {
    expect(segments('/paths/~1pets/get')).toEqual(['paths', '/pets', 'get'])
    expect(parent('/a/b/c')).toBe('/a/b')
    expect(lastKey('/paths/~1pets')).toBe('/pets')
    const doc = { paths: { '/pets': { get: { tags: ['a', 'b'] } } } }
    expect(get(doc, '/paths/~1pets/get/tags/1')).toBe('b')
    expect(get(doc, '/paths/~1nope')).toBeUndefined()
    expect(get(doc, '')).toBe(doc)
  })
  it('turns local references into pointers', () => {
    expect(refToPointer('#/components/schemas/Pet')).toBe('/components/schemas/Pet')
    expect(refToPointer('#')).toBe('')
    expect(refToPointer('other.yaml#/x')).toBeUndefined()
    const doc = { $defs: { A: { type: 'string' } } }
    expect(resolveRef(doc, '#/$defs/A')).toBe('/$defs/A')
  })
})
