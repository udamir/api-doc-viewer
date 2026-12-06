// Workspace files (src/core/files.ts): ids derived from paths, entry keys, addresses with a file, pairing of two sets.
import { describe, expect, it } from 'vite-plus/test'
import { entryKey, nameFiles, pairFiles, parseAddress, parseEntryKey } from '../../../src/core/files'

describe('file ids', () => {
  it('are derived from the path, without directory and extension, reduced to the allowed characters', () => {
    const f = nameFiles([
      { path: 'specs/pet store.v2.yaml', source: { text: '' } },
      { url: 'https://x.test/api/common.json' },
      { source: { text: '', name: 'schema.graphql' } },
      { source: { text: '' } },
    ])
    expect(f.map((x) => x.id)).toEqual(['pet_store.v2', 'common', 'schema', 'file4'])
    expect(f.map((x) => x.title)).toEqual(['pet store.v2.yaml', 'common.json', 'schema.graphql', 'file4'])
    expect(f[1]!.path).toBe('https://x.test/api/common.json')
  })

  it('collide: -2, -3 in list order; a given id is kept and wins', () => {
    const f = nameFiles([{ path: 'a/api.yaml' }, { path: 'b/api.yaml' }, { id: 'api', path: 'c/x.yaml' }, { path: 'd/api.json' }])
    expect(f.map((x) => x.id)).toEqual(['api-2', 'api-3', 'api', 'api-4'])
  })

  it('a duplicate or invalid given id is an error', () => {
    expect(() => nameFiles([{ id: 'a' }, { id: 'a' }])).toThrow(/twice/)
    expect(() => nameFiles([{ id: 'a:b' }])).toThrow(/letters/)
    expect(() => nameFiles([{ id: 'a#b' }])).toThrow()
  })
})

describe('entry keys', () => {
  it('split at the first colon: entry ids with colons and slashes stay whole', () => {
    expect(entryKey('petstore', 'GET /pets')).toBe('petstore:GET /pets')
    expect(parseEntryKey('events:op:onPetCreated')).toEqual({ file: 'events', entry: 'op:onPetCreated' })
    expect(parseEntryKey('shop:rpc:shop.v1.Inventory/CountPets')).toEqual({ file: 'shop', entry: 'rpc:shop.v1.Inventory/CountPets' })
    expect(parseEntryKey('api:node:/paths/~1a')).toEqual({ file: 'api', entry: 'node:/paths/~1a' })
    expect(parseEntryKey('document')).toEqual({ file: undefined, entry: 'document' })
  })
})

describe('addresses', () => {
  const files = nameFiles([{ path: 'specs/petstore.yaml' }, { path: 'specs/common.yaml' }])
  it('file#/pointer, file# the whole file, #/pointer without a file', () => {
    expect(parseAddress('petstore#/paths/~1pets/get', files)).toEqual({ file: 'petstore', pointer: '/paths/~1pets/get' })
    expect(parseAddress('petstore#', files)).toEqual({ file: 'petstore', pointer: '' })
    expect(parseAddress('#/components', files)).toEqual({ pointer: '/components' })
    expect(parseAddress('/components', files)).toEqual({ pointer: '/components' })
  })
  it('a path (or its last segment) where an id is expected, as a $ref copied from a document', () => {
    expect(parseAddress('common.yaml#/components/schemas/Pet', files)).toEqual({ file: 'common', pointer: '/components/schemas/Pet' })
    expect(parseAddress('specs/common.yaml#/x', files)).toEqual({ file: 'common', pointer: '/x' })
  })
})

describe('pairing', () => {
  const b = nameFiles([
    { path: 'v1/petstore.yaml' },
    { path: 'v1/notify.yaml' },
    { path: 'v1/orders.yaml' },
    { id: 'lib', path: 'v1/common.yaml' },
  ])
  const a = nameFiles([
    { path: 'v2/api/petstore.yaml' },
    { path: 'v2/events.yaml' },
    { path: 'v2/billing.yaml' },
    { id: 'lib', path: 'v2/common.yaml' },
  ])

  it('auto: same id, then path, then base name; the rest added or removed', () => {
    expect(pairFiles(b, a)).toEqual([
      { id: 'petstore', before: 'petstore', after: 'petstore' },
      { id: 'events', after: 'events' },
      { id: 'billing', after: 'billing' },
      { id: 'lib', before: 'lib', after: 'lib' },
      { id: 'notify', before: 'notify' },
      { id: 'orders', before: 'orders' },
    ])
  })

  it('by base name when ids differ', () => {
    const b2 = nameFiles([{ id: 'one', path: 'v1/x.yaml' }])
    const a2 = nameFiles([{ id: 'two', path: 'v2/x.yaml' }])
    expect(pairFiles(b2, a2)).toEqual([{ id: 'two', before: 'one', after: 'two' }])
  })

  it('explicit pairs first, the rest auto', () => {
    const p = pairFiles(b, a, [['notify', 'events']])
    expect(p.find((x) => x.id === 'events')).toEqual({ id: 'events', before: 'notify', after: 'events' })
    expect(p).toHaveLength(5)
  })

  it('a function replaces the passes', () => {
    const p = pairFiles(b, a, () => [['orders', 'billing']])
    expect(p.find((x) => x.id === 'billing')).toEqual({ id: 'billing', before: 'orders', after: 'billing' })
    expect(p.filter((x) => x.before && x.after)).toHaveLength(1)
  })

  it('a removed file whose id an after file took is told apart', () => {
    const b3 = nameFiles([{ id: 'x', path: 'a.yaml' }])
    const a3 = nameFiles([{ id: 'x', path: 'b.yaml' }])
    expect(pairFiles(b3, a3, () => [])).toEqual([
      { id: 'x', after: 'x' },
      { id: 'x-2', before: 'x' },
    ])
  })
})
