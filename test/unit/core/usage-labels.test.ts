// Location labels (src/worker/usage-labels.ts): a site pointer relative to its holder, per format, with the raw tail as
// the fallback (design D-10).
import { describe, expect, it } from 'vite-plus/test'
import { placeOf } from '../../../src/worker/usage-labels'

const op = '/paths/~1orders/post'
const schemaHolder = '/components/schemas/Order'

describe('placeOf', () => {
  it('T-05 OpenAPI heads: a response header, a callback', () => {
    const doc = {
      openapi: '3.1.0',
      paths: { '/orders': { post: { responses: { '200': { headers: { 'X-Rate': { schema: { type: 'integer' } } } } } } } },
    }
    expect(placeOf('openapi', doc, op, 'POST /orders', `${op}/responses/200/headers/X-Rate/schema`, true).place).toBe(
      'Response 200 · header X-Rate',
    )
    expect(placeOf('openapi', doc, op, 'POST /orders', `${op}/callbacks/onPaid`, true).place).toBe('Callback onPaid')
  })

  it('T-05 a schema tail reads as a dotted path; combiners are transparent; an unknown token is the raw tail', () => {
    const at = (tail: string) => placeOf('openapi', {}, schemaHolder, 'Order', schemaHolder + tail, false).place
    expect(at('/additionalProperties')).toBe('Order{}')
    expect(at('/allOf/0/properties/x')).toBe('Order.x')
    expect(at('/prefixItems/1')).toBe('Order[]')
    expect(at('/x-foo')).toBe('Order/x-foo')
    // a site at the holder root reads as the holder's name
    expect(at('')).toBe('Order')
  })

  it('T-05 Protobuf: a field of an extend block reads as extend .f, its tail after it', () => {
    const ext = '/components/extensions/p.note'
    expect(placeOf('protoapi', {}, ext, 'Order', ext, true).place).toBe('extend .note')
    expect(placeOf('protoapi', {}, ext, 'Order', '/components/extensions/p.notes/items', false).place).toBe('Order · extend .notes[]')
  })
})
