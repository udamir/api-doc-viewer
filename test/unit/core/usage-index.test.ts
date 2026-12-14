// The usage index (src/worker/usage.ts): what an operation reaches and what uses a schema, per format, from fixtures in
// test/unit/fixtures/usage/. The labels are made as the usage request makes them (test/helpers/usage-session.ts).
import { describe, expect, it } from 'vite-plus/test'
import { fixtureSession, sessionOf, usedByOf, usesOf } from '../../helpers/usage-session'

describe('OpenAPI', () => {
  it('T-01 an operation lists each schema it reaches once, with its first-use place, in document order', async () => {
    const s = await fixtureSession('ops.yaml')
    const rows = await usesOf(s, 'POST /orders')
    expect(rows.map((r) => [r.id, r.place])).toEqual([
      ['schema NewOrder', 'Request body'],
      ['schema Item', 'NewOrder.items[]'],
      ['schema Money', 'Item.price'],
      ['schema Order', 'Response 201'],
    ])
    expect(rows.filter((r) => r.id === 'schema Money')).toHaveLength(1)
  })

  it('T-02 a schema inside a component response or parameter reads at the use: Response 404, Parameter limit', async () => {
    const s = await fixtureSession('ops.yaml')
    const rows = await usesOf(s, 'GET /orders')
    expect(rows.map((r) => r.id)).toEqual(['schema Limit', 'schema Order', 'schema Money', 'schema Error'])
    expect(rows.find((r) => r.id === 'schema Error')).toMatchObject({ place: 'Response 404' })
    expect(rows.find((r) => r.id === 'schema Limit')).toMatchObject({ section: 'Parameters', place: 'Parameter limit' })
    // the transit homes are never listed
    expect(rows.map((r) => r.id).join()).not.toMatch(/NotFound|PageLimit/)
  })

  it('T-03 a schema lists its direct users grouped per user, with the count of places; not indirect ones', async () => {
    const s = await fixtureSession('ops.yaml')
    const rows = await usedByOf(s, 'schema Money')
    expect(rows).toEqual([
      { id: 'GET /prices', place: 'Response 200', places: 1 },
      { id: 'schema Item', place: 'Item.price', places: 1 },
      { id: 'schema Order', place: 'Order.total', places: 2 },
    ])
    expect(rows.map((r) => r.id)).not.toContain('schema NewOrder')
    expect(rows.map((r) => r.id)).not.toContain('document')
  })

  it('T-04 a self reference is no edge; a cycle ends and lists each schema once', async () => {
    const s = await fixtureSession('ops.yaml')
    expect(await usedByOf(s, 'schema Node')).toEqual([])
    expect((await usesOf(s, 'GET /nodes')).map((r) => r.id)).toEqual(['schema A', 'schema B'])
    // A and B use each other
    expect((await usedByOf(s, 'schema A')).map((r) => r.id)).toEqual(['GET /nodes', 'schema B'])
  })
})

describe('other formats', () => {
  it('T-06 AsyncAPI 3.0 and 2.6: an operation reaches its message and the message payload; the payload is used by the message', async () => {
    for (const [name, op] of [
      ['async.yaml', 'op:onOrderPaid'],
      ['async-v2.yaml', 'subscribe:orders.paid'],
    ] as const) {
      const s = await fixtureSession(name)
      expect(
        (await usesOf(s, op)).map(({ id, place }) => ({ id, place })),
        name,
      ).toEqual([
        { id: 'message:orderPaid', place: 'Message orderPaid' },
        { id: 'schema:OrderPaid', place: 'orderPaid · Payload' },
      ])
      const users = await usedByOf(s, 'schema:OrderPaid')
      expect(
        users.map((u) => u.id),
        name,
      ).toEqual(['message:orderPaid'])
      expect(
        (await usedByOf(s, 'message:orderPaid')).map((u) => u.id),
        name,
      ).toEqual([op])
    }
  })

  it('T-07 GraphQL: arguments and the return type of a root field; a field of a type', async () => {
    const s = await fixtureSession('books.graphql')
    expect(await usesOf(s, 'queries:books')).toEqual([
      { id: 'type:inputObjects/BookFilter', section: 'Arguments', place: 'Argument filter' },
      { id: 'type:objects/Book', place: 'Returns' },
      { id: 'type:objects/Author', place: 'Book.author' },
    ])
    expect(await usedByOf(s, 'type:objects/Author')).toEqual([{ id: 'type:objects/Book', place: 'Book.author', places: 1 }])
  })

  it('T-08 Protobuf: an rpc reaches its request and response and what they hold; a message lists its users', async () => {
    const s = await fixtureSession('shop.proto')
    const rows = await usesOf(s, 'rpc:shop.v1.Shop/CreateOrder')
    expect(rows.map((r) => [r.id, r.place.replace(/^Order\.items.*/, 'Order.items')])).toEqual([
      ['messages:shop.v1.CreateOrderRequest', 'Request'],
      ['messages:shop.v1.Order', 'Response'],
      ['messages:shop.v1.Item', 'Order.items'],
    ])
    expect(await usedByOf(s, 'messages:shop.v1.Item')).toEqual([
      { id: 'messages:shop.v1.Order', place: expect.stringMatching(/^Order\.items/), places: 1 },
    ])
  })

  it('T-08 Protobuf: the fields of an extend block read as extend .f; the block is one user with its places', async () => {
    const s = await sessionOf({
      name: 'ext.proto',
      text:
        'syntax = "proto2";\npackage p;\nmessage Note { optional string t = 1; }\n' +
        'message Order { optional string id = 1; extensions 100 to 200; }\n' +
        'extend Order { optional Note note = 100; repeated Note notes = 101; }\n',
    })
    expect(await usedByOf(s, 'messages:p.Note')).toEqual([{ id: expect.stringMatching(/^extend:/), place: 'extend .note', places: 2 }])
  })

  it('T-09 JSON Schema: a definition lists the definition that references it', async () => {
    const s = await fixtureSession('person.schema.json')
    expect(await usedByOf(s, '$defs:Address')).toEqual([{ id: '$defs:Person', place: 'Person.home', places: 1 }])
  })
})
