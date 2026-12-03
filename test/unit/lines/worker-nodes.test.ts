// Pointers into the normalized document (src/worker/nodes.ts, the handler's `resolve`), node entries drawn as types per
// format, the `examples` request, and handlers that keep their documents apart (one per page-mode session).
import { describe, expect, it } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { JSON_SCHEMA } from '../../../docs/.vitepress/examples/jsonschema-example'
import { generateExample, generateProtoExample } from '../../../src/core/generate'
import { get } from '../../../src/core/pointer'
import type { ApiInput } from '../../../src/core/types'
import { type ExampleItem, pairExamples } from '../../../src/lines/examples'
import { toDsl } from '../../helpers/dsl'
import { createHandler, type Handler } from '../../../src/worker/handle'
import { normalizePointer, resolvePointer } from '../../../src/worker/nodes'
import type { Request, Resolution, Response } from '../../../src/worker/protocol'
import { toDocument } from '../../../src/worker/convert'

const example = (id: string) => [...EXAMPLES, ...JSON_SCHEMA].find((e) => e.id === id)!

let seq = 1000
type Body = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never
const req = (h: Handler, r: Body, emit?: (m: Response) => void) => h.handle({ ...r, id: ++seq } as Request, emit)

async function loaded(id: string, diff = false): Promise<Handler> {
  const ex = example(id)
  const h = createHandler()
  const res =
    diff && ex.before
      ? await req(h, { type: 'compare', before: await ex.before(), after: await ex.after() })
      : await req(h, { type: 'load', input: await ex.after() })
  if (res.type === 'error') throw new Error(res.message)
  return h
}

async function resolve(h: Handler, pointer: string, doc: 'after' | 'merged' | 'before' = 'after'): Promise<Resolution> {
  const r = await req(h, { type: 'resolve', doc, pointer })
  if (r.type !== 'resolved') throw new Error(r.type === 'error' ? r.message : r.type)
  return r.resolution
}

/** how many lines the lines request streams for an entry (or a node entry) */
async function lineCount(h: Handler, entry: string, doc: 'after' | 'merged' = 'after'): Promise<number> {
  const done = await req(
    h,
    { type: 'lines', doc, entry, opened: [], variant: { docs: doc !== 'merged', annotations: true, examples: true, optionsList: false } },
    () => undefined,
  )
  if (done.type !== 'linesDone') throw new Error(done.type === 'error' ? done.message : done.type)
  return done.lines
}

describe('pointers', () => {
  it('normalizes the spellings of a pointer', () => {
    expect(normalizePointer('')).toBe('')
    expect(normalizePointer('#')).toBe('')
    expect(normalizePointer('#/')).toBe('')
    expect(normalizePointer('#/paths/~1pets/get')).toBe('/paths/~1pets/get')
    expect(normalizePointer('/a/b')).toBe('/a/b')
    expect(normalizePointer('#/components/schemas/My%20Pet')).toBe('/components/schemas/My Pet')
  })

  const cases: [string, string, string, string][] = [
    // example, an entry pointer, its id, a node inside an entry
    ['openapi', '#/paths/~1pets/get', 'GET /pets', '#/components/schemas/Pet/properties/category'],
    ['asyncapi', '#/operations/onUserSignedUp', 'op:onUserSignedUp', '#/components/messages/UserSignedUp/payload'],
    ['graphql', '#/components/objects/Book', 'type:objects/Book', '#/components/objects/Book/methods/author'],
    [
      'proto',
      '#/services/shop.v1.Shop/methods/GetOrder',
      'rpc:shop.v1.Shop/GetOrder',
      '#/components/messages/shop.v1.Order/properties/items',
    ],
    ['proto', '#/files/shop~1v1~1shop.proto', 'file:shop/v1/shop.proto', '#/components/messages/shop.v1.Item/properties/sku'],
    ['jsonschema', '#/$defs/Order', '$defs:Order', '#/$defs/Order/properties/lines'],
  ]
  it.each(cases)('%s: the document, an entry, a node, nothing', async (id, entryPtr, entryId, nodePtr) => {
    const h = await loaded(id === 'jsonschema' ? JSON_SCHEMA[0]!.id : id)
    expect(await resolve(h, '')).toEqual({ kind: 'document', pointer: '' })
    expect(await resolve(h, '#')).toEqual({ kind: 'document', pointer: '' })
    expect(await resolve(h, entryPtr)).toMatchObject({ kind: 'entry', entry: entryId })
    const n = await resolve(h, nodePtr)
    expect(n).toMatchObject({ kind: 'node', pointer: normalizePointer(nodePtr), entry: `node:${normalizePointer(nodePtr)}` })
    expect((n as { within?: string }).within).toBeTruthy()
    expect(await resolve(h, '#/no/such/thing')).toEqual({ kind: 'missing', pointer: '/no/such/thing' })
  })

  it.each(cases)('%s: a node is drawn as a type, its members one step in', async (id, _e, _i, nodePtr) => {
    const h = await loaded(id === 'jsonschema' ? JSON_SCHEMA[0]!.id : id)
    const p = normalizePointer(nodePtr)
    const n = await lineCount(h, `node:${p}`)
    expect(n).toBeGreaterThan(0)
  })

  it('draws the lines of a node: the label, then its members', async () => {
    const { buildEntryLines } = await import('../../../src/lines/entry-lines')
    const { sessionSource } = await import('../../helpers/fixture-lines')
    const { handle } = await import('../../../src/worker/handle')
    const { loadAdapter } = await import('../../../src/formats/registry')
    const { nodeEntry } = await import('../../../src/worker/nodes')
    const want: Record<string, [string, string[]]> = {
      openapi: ['/components/schemas/Pet/properties/category', ['l:category', 'n:name', 'n:children']],
      asyncapi: ['/components/messages/UserSignedUp/payload', ['l:payload', 'n:email']],
      graphql: ['/components/objects/Book/methods/author', ['l:author', 'n:name']],
      proto: ['/components/messages/shop.v1.Order/properties/items', ['l:items', 'n:sku', 'n:quantity']],
      [JSON_SCHEMA[0]!.id]: ['/$defs/Order/properties/lines', ['l:lines', 'n:sku']],
    }
    for (const [id, [p, words]] of Object.entries(want)) {
      const r = await handle({ id: ++seq, type: 'load', input: await example(id).after() })
      if (r.type !== 'loaded') throw new Error(r.type)
      const src = sessionSource(r.format, await loadAdapter(r.format), r.outlines)
      const built = await buildEntryLines(src, nodeEntry(`node:${p}`), { key: 'after' })
      const dsl = toDsl(built!.lines)
      for (const w of words) expect(dsl, `${id} ${p}`).toContain(w)
    }
  })

  it('diff: an entry or a node only the before version has resolves there', async () => {
    const h = await loaded('openapi', true)
    const ex = example('openapi')
    const before = (await toDocument(await ex.before!())) as Record<string, any>
    const after = (await toDocument(await ex.after())) as Record<string, any>
    // a property of a schema that the after version removed
    let removed: string | undefined
    for (const [name, s] of Object.entries<any>(before.components?.schemas ?? {}))
      for (const k of Object.keys(s?.properties ?? {}))
        if (after.components?.schemas?.[name] && get(after, `/components/schemas/${name}/properties/${k}`) === undefined)
          removed ??= `/components/schemas/${name}/properties/${k}`
    expect(removed).toBeTruthy()
    const r = await resolve(h, `#${removed}`, 'merged')
    expect(r).toMatchObject({ kind: 'node', side: 'before' })
    const kept = await resolve(h, '#/paths/~1pets/get', 'merged')
    expect(kept).toMatchObject({ kind: 'entry', entry: 'GET /pets', side: 'after' })
    // the removed node is drawn from the merged document, whole
    const n = await lineCount(h, `node:${removed}`, 'merged')
    expect(n).toBeGreaterThan(0)
  })

  it('resolvePointer prefers an entry to the document entry at the same pointer', () => {
    const outline = {
      title: '',
      format: 'openapi' as const,
      stats: [],
      groupings: [],
      groups: {},
      entries: new Map([
        ['document', { id: 'document', kind: 'document', title: 'API', pointer: '/info' }],
        ['x', { id: 'x', kind: 'schema', title: 'X', pointer: '/components/schemas/X' }],
      ]),
    }
    const doc = { info: { title: 'API' }, components: { schemas: { X: { type: 'object' } } } }
    expect(resolvePointer('#/info', [{ doc, outline }], outline)).toMatchObject({ kind: 'entry', entry: 'document' })
    expect(resolvePointer('#/components/schemas/X', [{ doc, outline }], outline)).toMatchObject({ kind: 'entry', entry: 'x' })
    expect(resolvePointer('#/components/schemas/X/type', [{ doc, outline }], outline).kind).toBe('missing')
  })
})

describe('handlers keep their documents apart', () => {
  it('two handlers, two documents', async () => {
    const a = await loaded('openapi')
    const b = await loaded('graphql')
    expect(await resolve(a, '#/paths/~1pets/get')).toMatchObject({ kind: 'entry' })
    expect(await resolve(b, '#/paths/~1pets/get')).toMatchObject({ kind: 'missing' })
    expect(await resolve(b, '#/components/objects/Book')).toMatchObject({ kind: 'entry' })
    const la = await req(a, {
      type: 'lines',
      doc: 'after',
      entry: 'GET /pets',
      opened: [],
      variant: { docs: true, annotations: true, examples: true, optionsList: false },
    })
    const lb = await req(b, {
      type: 'lines',
      doc: 'after',
      entry: 'GET /pets',
      opened: [],
      variant: { docs: true, annotations: true, examples: true, optionsList: false },
    })
    expect(la.type).toBe('linesDone')
    expect(lb.type).toBe('error')
  })
})

describe('examples', () => {
  it('the examples request: an operation with documented and generated examples', async () => {
    const h = await loaded('openapi')
    const r = await req(h, { type: 'examples', doc: 'after', entry: 'POST /pets', opened: [] })
    if (r.type !== 'examples') throw new Error(r.type === 'error' ? r.message : r.type)
    expect(r.items.length).toBeGreaterThan(0)
    expect(r.items.every((x) => x.parts.length > 0)).toBe(true)
  })

  const item = (where: string, value: string, title?: string): ExampleItem => ({
    where,
    generated: false,
    parts: [{ label: '', value }],
    ...(title ? { title } : {}),
  })
  it('pairs both sides by place and title', () => {
    const before = [item('Request', '{"a":1}'), item('200 OK', '{"b":1}'), item('404', '{"e":1}')]
    const after = [item('Request', '{"a":2}'), item('200 OK', '{"b":1}'), item('201', '{"c":1}')]
    const pairs = pairExamples(before, after)
    expect(pairs.map((p) => `${p.where}:${p.status}`)).toEqual(['Request:changed', '200 OK:unchanged', '404:removed', '201:added'])
    // the same place twice: the n-th pairs with the n-th
    const twice = pairExamples([item('R', '1'), item('R', '2')], [item('R', '1'), item('R', '3')])
    expect(twice.map((p) => p.status)).toEqual(['unchanged', 'changed'])
  })

  it('generateExample resolves local references, follows the direction, stops at cycles', () => {
    const doc = {
      components: {
        schemas: {
          Pet: {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid', readOnly: true },
              name: { type: 'string', example: 'Rex' },
              owner: { $ref: '#/components/schemas/Owner' },
            },
          },
          Owner: { type: 'object', properties: { pets: { type: 'array', items: { $ref: '#/components/schemas/Pet' } } } },
        },
      },
    }
    const v = generateExample({ $ref: '#/components/schemas/Pet' }, { document: doc }) as Record<string, any>
    expect(v.name).toBe('Rex')
    expect(typeof v.id).toBe('string')
    expect(v.owner).toBeTypeOf('object')
    const req = generateExample(doc.components.schemas.Pet, { document: doc, direction: 'request' }) as Record<string, unknown>
    expect('id' in req).toBe(false)
    expect(JSON.stringify(generateExample({ $ref: '#/components/schemas/Owner' }, { document: doc })).length).toBeLessThan(2000)
  })

  it('generateProtoExample: the JSON mapping of a message', async () => {
    const d = await toDocument((await example('proto').after()) as ApiInput)
    const v = generateProtoExample(d, '#/components/messages/shop.v1.Item') as Record<string, unknown>
    expect(Object.keys(v)).toContain('sku')
  })
})
