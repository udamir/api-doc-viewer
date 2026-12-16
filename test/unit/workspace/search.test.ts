// Search over the whole document (src/worker/search.ts) through the session: what is indexed per entry and kind of
// text, entries owning their definitions, a comparison's two versions joined, limits, cancel, a workspace's files.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { MULTI_AFTER, MULTI_BEFORE, MULTI_PAIRS } from '../../../docs/.vitepress/examples/multi-example'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createSession, type Session } from '../../../src/session/session'

const sessions: Session[] = []
const open = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  sessions.push(s)
  await s.whenReady()
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})
const pets = async () => open(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
const petsDiff = async () => {
  const e = EXAMPLES.find((x) => x.id === 'openapi')!
  return open({ before: await e.before!(), after: await e.after() })
}

describe('the index', () => {
  it('names, types, descriptions, values; a field indexed once, under the schema that has it', async () => {
    const s = await pets()
    const r = await s.search('vaccinated')
    expect(r.hits.filter((h) => !h.via).map((h) => [h.entry, h.field, h.pointer])).toEqual([
      ['schema Pet', 'name', '/components/schemas/Pet/properties/vaccinated'],
    ])
    const d = await s.search('A paged array')
    expect(d.hits[0]).toMatchObject({ entry: 'GET /pets', field: 'description', path: 'responses › 200 › description' })
    const v = await s.search('fish')
    expect(v.hits.map((h) => [h.entry, h.field])).toContainEqual(['schema Kind', 'value'])
  })

  it('a $ref names its target: a type hit at the reference', async () => {
    const s = await pets()
    const r = await s.search({ text: 'NewPet', in: ['type'] })
    expect(r.hits.map((h) => h.entry)).toContain('POST /pets')
  })

  it('an operation lists the matches of the schemas it uses by $ref (response, request body, nested), each once', async () => {
    const s = await pets()
    const r = await s.search('vaccinated')
    // the response body `array[Pet]` of GET /pets: Pet's field, at its pointer in Pet, named through Pet
    expect(r.hits.find((h) => h.entry === 'GET /pets')).toMatchObject({
      field: 'name',
      pointer: '/components/schemas/Pet/properties/vaccinated',
      path: 'Pet › vaccinated',
      via: 'Pet',
    })
    // the request body of POST /pets (NewPet, which is Pet's base) and every operation that returns a Pet
    expect(r.hits.map((h) => h.entry)).toEqual(expect.arrayContaining(['GET /pets', 'POST /pets', 'GET /pets/{petId}', 'schema Pet']))
    // one hit per location within an entry, though Pet is used in several places
    for (const e of new Set(r.hits.map((h) => h.entry))) expect(r.hits.filter((h) => h.entry === e)).toHaveLength(1)
    expect(r.entries).toBe(new Set(r.hits.map((h) => h.entry)).size)
    // nested: Pet uses Owner, so an operation returning a Pet has Owner's fields too (and the default response's
    // `x-request-id` header, by the shared response's $ref)
    const id = await s.search({ text: 'id', in: ['name'] })
    expect(id.hits.filter((h) => h.entry === 'GET /pets').map((h) => h.path)).toEqual([
      'components › responses › UnexpectedError › headers › x-request-id',
      'Pet › id',
      'Owner › id',
    ])
    // a parameter's schema by $ref, and the request body by $ref
    const p = await open({
      document: {
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        paths: {
          '/a': {
            post: {
              parameters: [{ name: 'q', in: 'query', schema: { $ref: '#/components/schemas/Filter' } }],
              requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Body' } } } },
              responses: { '200': { description: 'ok' } },
            },
          },
        },
        components: {
          schemas: {
            Filter: { type: 'object', properties: { zebraFilter: { type: 'string' } } },
            Body: { type: 'object', properties: { zebraBody: { $ref: '#/components/schemas/Body' } } },
          },
        },
      },
    })
    const z = await p.search('zebra')
    expect(z.hits.filter((h) => h.entry === 'POST /a').map((h) => h.path)).toEqual(['Filter › zebraFilter', 'Body › zebraBody'])
    // a cycle (Body uses itself) is walked once
    expect(z.hits.filter((h) => h.entry === 'schema Body').map((h) => h.path)).toEqual(['zebraBody'])
  })

  it('the hits through a $ref are located in the operation’s lines', async () => {
    const s = await pets()
    const r = await s.search('vaccinated')
    const h = r.hits.find((x) => x.entry === 'GET /pets/{petId}')!
    const at = await s.locate(h.entry, h.pointer)
    expect(at.key).toMatch(/^L\d+$/)
    expect(at.how).not.toBe('entry')
  })

  it('the kinds searched, whole words, case', async () => {
    const s = await pets()
    const all = await s.search('pet')
    const names = await s.search({ text: 'pet', in: ['name'] })
    expect(names.total).toBeLessThan(all.total)
    expect(names.hits.every((h) => h.field === 'name')).toBe(true)
    const whole = await s.search({ text: 'pet', wholeWord: true })
    expect(whole.total).toBeLessThan(all.total)
    expect((await s.search({ text: 'PET', caseSensitive: true })).total).toBe(0)
  })

  it('limits: per entry and in all, the totals exact', async () => {
    const s = await pets()
    const all = await s.search('e')
    expect(all.total).toBeGreaterThan(0)
    const few = await s.search('pe', { limit: 3, perEntry: 1 })
    expect(few.hits.length).toBeLessThanOrEqual(3)
    expect(few.truncated).toBe(true)
    expect(new Set(few.hits.map((h) => h.entry)).size).toBe(few.hits.length)
    expect(few.total).toBe((await s.search('pe')).total)
  })

  it('the matches per kind of text (exact), the hits left out per entry', async () => {
    const s = await pets()
    const r = await s.search('pe')
    const sum = Object.values(r.byField).reduce((a, b) => a + b, 0)
    expect(sum).toBe(r.total)
    const few = await s.search('pe', { perEntry: 1 })
    expect(Object.values(few.byField).reduce((a, b) => a + b, 0)).toBe(r.total)
    // each entry cut: its hits left out, per kind
    const shown = new Map<string, number>()
    for (const h of few.hits) shown.set(h.entry, (shown.get(h.entry) ?? 0) + 1)
    const all = new Map<string, number>()
    for (const h of r.hits) all.set(h.entry, (all.get(h.entry) ?? 0) + 1)
    const left = new Map(few.more.map(([e, m]) => [e, Object.values(m).reduce((a, b) => a + b, 0)]))
    for (const [e, n] of all) expect((shown.get(e) ?? 0) + (left.get(e) ?? 0)).toBe(n)
  })

  it('extensions and deprecation notes are annotations of their own kinds', async () => {
    const s = await open({
      document: {
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        paths: { '/a': { get: { 'x-internal-note': 'owned by billing', responses: { '200': { description: 'ok' } } } } },
      },
    })
    const r = await s.search('billing')
    expect(r.hits.map((h) => h.field)).toEqual(['extension'])
    const g = await open({ graphql: 'type Query { a: Int @deprecated(reason: "use the b field") b: Int }' })
    const d = await g.search('the b field')
    expect(d.hits.map((h) => h.field)).toEqual(['description'])
  })

  it('a search is cancelled', async () => {
    const s = await pets()
    const q = s.search('pet')
    q.cancel()
    await expect(q).rejects.toMatchObject({ kind: 'cancelled' })
    // the next one runs
    expect((await s.search('pet')).total).toBeGreaterThan(0)
  })
})

describe('a comparison', () => {
  it('both versions joined: the same text once (both), a text of one version with its side and change', async () => {
    const s = await petsDiff()
    const r = await s.search('pet')
    expect(r.hits.some((h) => h.side === 'both')).toBe(true)
    const sides = new Set(r.hits.map((h) => h.side))
    expect(sides.has('before') || sides.has('after')).toBe(true)
    const changed = r.hits.find((h) => h.change)
    expect(changed?.change?.type).toBeDefined()
    // one version only
    const after = await s.search('pet', { mode: 'after' })
    expect(after.hits.every((h) => h.side === undefined)).toBe(true)
  })
})

describe('a workspace', () => {
  it('every file searched; hits by entry key with their file; a shared definition in its own file and under the entries that use it', async () => {
    const s = await open({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const r = await s.search('category')
    const own = r.hits.filter((h) => !h.via)
    expect(own.map((h) => [h.entry, h.file, h.side])).toEqual([['common:schema Pet', 'common', 'after']])
    // the operations of other files that use common.yaml's Pet: its field through it
    expect(r.hits.filter((h) => h.via).map((h) => [h.entry, h.file, h.path])).toEqual([
      ['petstore:GET /pets', 'petstore', 'Pet › category'],
      ['petstore:POST /pets', 'petstore', 'Pet › category'],
      ['petstore:GET /pets/{petId}', 'petstore', 'Pet › category'],
      ['events:op:onPetCreated', 'events', 'Pet › category'],
    ])
    const e = await s.search('email')
    // a channel no entry owns: its texts are the operation's that uses it
    expect(e.hits.map((h) => h.entry)).toEqual(['events:op:onPetAdopted'])
    const k = await s.search('kind')
    expect(new Set(k.hits.map((h) => h.file))).toEqual(new Set(['petstore', 'events', 'shop', 'common']))
    // a hit's pointer is located in its entry's lines (in its own file, and through the shared definition)
    const at = await s.locate(own[0]!.entry, own[0]!.pointer)
    expect(at.key).toMatch(/^L\d+$/)
    const via = r.hits.find((h) => h.entry === 'petstore:POST /pets')!
    expect((await s.locate(via.entry, via.pointer)).key).toMatch(/^L\d+$/)
  })
})
