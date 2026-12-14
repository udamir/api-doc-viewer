// Schema examples (design 002 D-18, always on): a JSON-Schema-based schema entry and a Protobuf message get a generated
// `Example` line; an AsyncAPI message keeps today's examples; a GraphQL type gets none (Q-02); a comparison pairs the
// generated examples of both sides.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { generateExample } from '../../../src/core/generate'
import { type ExampleItem, pairExamples } from '../../../src/lines/examples'
import { createHandler, type Handler } from '../../../src/worker/handle'
import type { DocKey, Request, Response } from '../../../src/worker/protocol'

const dir = join(import.meta.dirname, '../fixtures/usage')
const file = (name: string) => ({ text: readFileSync(join(dir, name), 'utf8'), name })

let seq = 7000
type Body = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never
const req = (h: Handler, r: Body, emit?: (m: Response) => void) => h.handle({ ...r, id: ++seq } as Request, emit)

async function loaded(input: { text: string; name: string }): Promise<Handler> {
  const h = createHandler()
  const r = await req(h, { type: 'load', input })
  if (r.type !== 'loaded') throw new Error(r.type === 'error' ? r.message : r.type)
  return h
}
async function examples(h: Handler, entry: string, doc: DocKey = 'after'): Promise<ExampleItem[]> {
  const r = await req(h, { type: 'examples', doc, entry, opened: [] })
  if (r.type !== 'examples') throw new Error(r.type === 'error' ? r.message : r.type)
  return r.items
}
const value = (x: ExampleItem) => JSON.parse(x.parts[0]!.value) as Record<string, unknown>

describe('OpenAPI', () => {
  it('T-17 a schema entry gets one generated example titled Example', async () => {
    const h = await loaded(file('ops.yaml'))
    const items = await examples(h, 'schema Order')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ generated: true, title: 'Example' })
    const doc = JSON.parse(JSON.stringify((await import('yaml')).parse(file('ops.yaml').text)))
    expect(value(items[0]!)).toEqual(generateExample(doc.components.schemas.Order, { document: doc }))
  })

  it('T-17 the entry lines hold the example line: one Example line, produced the same each time', async () => {
    const h = await loaded(file('ops.yaml'))
    const count = async () => {
      const d = await req(
        h,
        {
          type: 'lines',
          doc: 'after',
          entry: 'schema Order',
          opened: [],
          variant: { docs: true, annotations: true, optionsList: false },
        },
        () => undefined,
      )
      if (d.type !== 'linesDone') throw new Error(d.type === 'error' ? d.message : d.type)
      return d.lines
    }
    const n = await count()
    expect(n).toBeGreaterThan(1)
    expect(await count()).toBe(n)
  })

  it('T-18 a schema with its own example: that example is the value', async () => {
    const text = `openapi: 3.1.0
info: { title: t, version: '1' }
paths: {}
components:
  schemas:
    Pet: { type: object, example: { id: own-1 }, properties: { id: { type: string }, n: { type: integer } } }
`
    const h = await loaded({ text, name: 'pets.yaml' })
    const items = await examples(h, 'schema Pet')
    expect(items).toHaveLength(1)
    expect(value(items[0]!)).toEqual({ id: 'own-1' })
  })
})

describe('other formats', () => {
  it('T-18 Protobuf: a message gets the sample of the Protobuf JSON mapping, the first oneof member set', async () => {
    const h = await loaded(file('shop.proto'))
    const items = await examples(h, 'messages:shop.v1.Order')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ generated: true, title: 'Example' })
    const v = value(items[0]!)
    expect(Array.isArray(v.items)).toBe(true)
    expect(v).toHaveProperty('card')
    expect(v).not.toHaveProperty('cash')
  })

  it('T-18 JSON Schema: a definition gets a generated example', async () => {
    const h = await loaded(file('person.schema.json'))
    const items = await examples(h, '$defs:Address')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ generated: true, title: 'Example' })
    expect(value(items[0]!)).toHaveProperty('city')
  })

  it('T-18 AsyncAPI: a message keeps today’s examples, nothing generated is added', async () => {
    const h = await loaded(file('async.yaml'))
    expect((await examples(h, 'message:orderPaid')).some((x) => x.generated && x.title === 'Example')).toBe(false)
  })

  it('T-18 GraphQL: a type gets no example (Q-02)', async () => {
    const h = await loaded(file('books.graphql'))
    expect(await examples(h, 'type:objects/Book')).toEqual([])
  })
})

describe('compare', () => {
  it('T-19 one generated example per side, paired as generated; the lines count no change of their own', async () => {
    const h = createHandler()
    const c = await req(h, { type: 'compare', before: file('ops-v1.yaml'), after: file('ops-v2.yaml') })
    if (c.type !== 'compared') throw new Error(JSON.stringify(c))
    // Item: Item.old -> Legacy becomes Item.tag -> Tag
    const items = await examples(h, 'schema Item', 'merged')
    expect(items.map((x) => x.side).sort()).toEqual(['after', 'before'])
    expect(items.every((x) => x.generated && x.title === 'Example')).toBe(true)
    const [before, after] = (['before', 'after'] as const).map((s) => items.filter((x) => x.side === s))
    expect(before![0]!.pair).toBe(after![0]!.pair)
    const pairs = pairExamples(before!, after!)
    expect(pairs).toHaveLength(1)
    expect(pairs[0]).toMatchObject({ generated: true })
    // the generated example line is no change of its own: no example carries a severity, and the entry's own changes
    // (what its head lists, from the diff) come from the diff only
    expect(items.every((x) => x.severity === undefined)).toBe(true)
    const plain = await req(h, { type: 'changes', entries: ['schema Item'] })
    if (plain.type !== 'changes') throw new Error(plain.type)
    expect(plain.groups[0]![1].length).toBeGreaterThan(0)
    // the lines of the entry: the example line adds no marked line (each side's example is unmarked)
    const d = await req(
      h,
      {
        type: 'lines',
        doc: 'merged',
        entry: 'schema Item',
        opened: [],
        variant: { docs: false, annotations: true, optionsList: false },
      },
      () => undefined,
    )
    if (d.type !== 'linesDone') throw new Error(d.type === 'error' ? d.message : d.type)
    expect(d.examples.length).toBeGreaterThan(0)
    expect(d.examples.every((x) => x.severity === undefined)).toBe(true)
  })
})
