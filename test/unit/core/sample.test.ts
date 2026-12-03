import { describe, expect, it } from 'vite-plus/test'
import { sampleOf } from '../../../src/core/sample'

describe('generated examples', () => {
  it('follows types, formats, examples and defaults', () => {
    const s = sampleOf({
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        n: { type: 'integer', minimum: 3 },
        tag: { type: 'string', default: 'x' },
        list: { type: 'array', items: { type: 'boolean' } },
      },
    }) as Record<string, unknown>
    expect(typeof s.id).toBe('string')
    expect(s.n).toBeGreaterThanOrEqual(3)
    expect(s.tag).toBe('x')
    expect(Array.isArray(s.list)).toBe(true)
  })
  it('stops at cycles and at the depth limit', () => {
    const doc = { $defs: { Node: { type: 'object', properties: { child: { $ref: '#/$defs/Node' } } } } }
    const resolve = (v: unknown) => ((v as { $ref?: string })?.$ref === '#/$defs/Node' ? doc.$defs.Node : v)
    const s = sampleOf({ $ref: '#/$defs/Node' }, { resolve })
    expect(s).toBeTypeOf('object')
    expect(JSON.stringify(s).length).toBeLessThan(200)
  })
})

describe('the size of generated examples', () => {
  it('stops after the value budget on mutually recursive types', () => {
    // ten types, each with three links to the others: depth alone would allow 3^6 objects
    const defs: Record<string, any> = {}
    for (let i = 0; i < 10; i++)
      defs['T' + i] = {
        type: 'object',
        properties: {
          id: { type: 'string' },
          a: { $ref: `#/$defs/T${(i + 1) % 10}` },
          b: { $ref: `#/$defs/T${(i + 2) % 10}` },
          c: { type: 'array', items: { $ref: `#/$defs/T${(i + 3) % 10}` } },
        },
      }
    const resolve = (v: unknown) => {
      const r = (v as { $ref?: string })?.$ref
      return r ? defs[r.split('/').pop()!] : v
    }
    const json = JSON.stringify(sampleOf({ $ref: '#/$defs/T0' }, { resolve }), null, 2)
    expect(json.split('\n').length).toBeLessThan(400)
    const small = JSON.stringify(sampleOf({ $ref: '#/$defs/T0' }, { resolve, maxValues: 10 }))
    expect(small.length).toBeLessThan(json.length)
  })
})
