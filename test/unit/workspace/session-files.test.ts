// A workspace of several files in one session (src/session/session.ts with `files`, src/worker/workspace.ts): formats
// mixed, `$ref`s between files bundled, entry keys and addresses, two sets compared file by file.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { MULTI_AFTER, MULTI_BEFORE, MULTI_PAIRS } from '../../../docs/.vitepress/examples/multi-example'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createSession, type Session } from '../../../src/session/session'
import { createHandler } from '../../../src/worker/handle'
import { skeleton } from '../../../src/worker/workspace'

const sessions: Session[] = []
const open = () => {
  const s = createSession(undefined, { worker: false })
  sessions.push(s)
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})

describe('a workspace of files', () => {
  it('loads every file, formats mixed; entries by entry key; libraries last', async () => {
    const s = open()
    const info = await s.load({ files: MULTI_AFTER() })
    expect(info.diff).toBe(false)
    expect(info.format).toBe('openapi')
    expect(info.formats).toEqual(['openapi', 'asyncapi', 'protoapi'])
    expect(info.files!.map((f) => [f.id, f.format, f.role, f.state])).toEqual([
      ['petstore', 'openapi', 'api', 'ready'],
      ['events', 'asyncapi', 'api', 'ready'],
      ['billing', 'openapi', 'api', 'ready'],
      ['shop', 'protoapi', 'api', 'ready'],
      ['common', 'openapi', 'library', 'ready'],
    ])
    expect(s.file('petstore')).toMatchObject({ title: 'petstore.yaml', version: '1.5.0', apiTitle: 'Pet store', refs: ['common'] })
    expect(s.file('common')!.usedBy).toEqual(['petstore', 'events'])
    const o = s.outline()!
    expect(o.entries.get('petstore:GET /pets')).toMatchObject({ id: 'petstore:GET /pets', file: 'petstore', pointer: '/paths/~1pets/get' })
    expect(o.entries.get('shop:rpc:shop.v1.Inventory/CountPets')?.file).toBe('shop')
    // each file a group at the top of every grouping
    expect(o.groups.tag!.map((g) => g.id)).toEqual(['F:petstore', 'F:events', 'F:billing', 'F:shop', 'F:common'])
    expect(s.outline('after', 'events')!.entries.has('events:op:onPetCreated')).toBe(true)
    expect(s.entry('billing:POST /invoices')?.title).toBe('Create an invoice')
  })

  it('a $ref to another file is resolved in place; the hoisted definition is listed only in its own file', async () => {
    const s = open()
    await s.load({ files: MULTI_AFTER() })
    const o = s.outline()!
    expect([...o.entries.keys()].filter((k) => k.includes('Pet') && k.includes('schema'))).toEqual(['common:schema Pet'])
    const h = createHandler()
    const files = MULTI_AFTER().map((f, i) => ({
      id: ['petstore', 'events', 'billing', 'shop', 'common'][i]!,
      title: f.path!,
      path: f.path!,
      input: f.source!,
    }))
    const w = await h.handle({ id: 1, type: 'workspace', files })
    expect(w.type).toBe('workspace')
    const sl = await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'POST /pets', full: true, file: 'petstore' })
    expect(sl.type).toBe('slice')
    const doc = (sl as { doc: any }).doc
    expect(doc.components.schemas['common.Pet'].properties.category.enum).toEqual(['dog', 'cat', 'bird'])
    expect(doc.paths['/pets'].post.requestBody.content['application/json'].schema.$ref).toBe('#/components/schemas/common.Pet')
  })

  it('addresses: file#/pointer, file#, a pointer without a file in the first file that has it', async () => {
    const s = open()
    await s.load({ files: MULTI_AFTER() })
    expect(await s.resolve('common#/components/schemas/Pet')).toMatchObject({ kind: 'entry', entry: 'common:schema Pet', file: 'common' })
    expect(await s.resolve('common.yaml#/components/schemas/Pet')).toMatchObject({ entry: 'common:schema Pet' })
    expect(await s.resolve('petstore#')).toEqual({ kind: 'document', pointer: '', file: 'petstore' })
    expect(await s.resolve('#')).toEqual({ kind: 'document', pointer: '' })
    expect(await s.resolve('#/paths/~1invoices/get')).toMatchObject({ kind: 'entry', entry: 'billing:GET /invoices', file: 'billing' })
    expect(await s.resolve('#/nothing/here')).toMatchObject({ kind: 'missing' })
  })

  it('lines, facts and locate by entry key', async () => {
    const s = open()
    await s.load({ files: MULTI_AFTER() })
    const f = await s.facts()
    expect(f.size).toBeGreaterThan(0)
    expect([...f.values()].every((x) => typeof x.d === 'string')).toBe(true)
    expect([...f.keys()].every((k) => s.outline()!.entries.has(k))).toBe(true)
    const at = await s.locate('petstore:GET /pets', '/paths/~1pets/get/parameters/0')
    expect(at.key).toMatch(/^L\d+$/)
    const info = await s.entryInfo('shop:file:shop.proto')
    expect(info.declarations?.map((d) => d.id)).toContain('shop:rpc:shop.v1.Inventory/CountPets')
  })

  it("one file failing is that file's error; all failing reject the load", async () => {
    const s = open()
    const info = await s.load({ files: [...MULTI_AFTER(), { id: 'broken', source: { text: 'openapi: [', name: 'broken.yaml' } }] })
    expect(s.file('broken')).toMatchObject({ state: 'error', error: { kind: 'parse' } })
    expect(info.files!.filter((x) => x.state === 'ready')).toHaveLength(5)
    await expect(open().load({ files: [{ id: 'broken', source: { text: 'openapi: [', name: 'broken.yaml' } }] })).rejects.toMatchObject({
      kind: 'parse',
    })
    await expect(open().load({ files: [{ id: 'a' }, { id: 'a' }] })).rejects.toMatchObject({ kind: 'input' })
  })

  it('files: [one] draws as one document (no file level), its entries by entry key', async () => {
    const ex = EXAMPLES.find((e) => e.id === 'openapi')!
    const s = open()
    await s.load({ files: [{ id: 'pets', source: (await ex.after()) as never }] })
    const o = s.outline()!
    expect(o.groups.tag!.some((g) => g.id.startsWith('F:'))).toBe(false)
    expect(o.entries.has('pets:GET /pets')).toBe(true)
  })
})

describe('two sets of files compared', () => {
  it('pairs files: changed, renamed, added, removed, unchanged; each pair its summary', async () => {
    const s = open()
    const info = await s.load({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS, labels: ['v1', 'v2'] })
    expect(info.diff).toBe(true)
    expect(info.labels).toEqual(['v1', 'v2'])
    expect(info.files!.map((f) => [f.id, f.diff?.status])).toEqual([
      ['petstore', 'changed'],
      ['events', 'renamed'],
      ['billing', 'added'],
      ['shop', 'unchanged'],
      ['orders', 'removed'],
      ['common', 'changed'],
    ])
    expect(s.file('events')!.diff).toMatchObject({
      before: { id: 'notify', title: 'notify.yaml' },
      after: { id: 'events', title: 'events.yaml' },
    })
    expect(s.file('petstore')!.version).toEqual({ before: '1.4.0', after: '1.5.0' })
    const e = info.summary!.entries
    expect(e.get('petstore:POST /pets')?.status).toBe('added')
    expect(e.get('petstore:DELETE /pets/{petId}')?.status).toBe('removed')
    // a removed file's operations are removed (breaking), an added file's added
    expect(e.get('orders:GET /orders')).toMatchObject({ status: 'removed' })
    expect(e.get('orders:GET /orders')!.counts[0]).toBe(1)
    expect(e.get('billing:GET /invoices')?.status).toBe('added')
    // a change of the shared file reaches the entries that use it
    expect(e.get('petstore:GET /pets/{petId}')?.status).toBe('changed')
    expect(e.get('events:op:onPetCreated')?.status).toBe('changed')
    expect(e.get('common:schema Pet')?.status).toBe('changed')
  })

  it('a change of a shared file counts in every file that uses it, once in the workspace total', async () => {
    const s = open()
    const info = await s.load({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const sum = (c: readonly number[]) => c.reduce((a, b) => a + b, 0)
    const files = info.files!
    const perFile = files.reduce((n, f) => n + sum(f.diff?.summary?.totalsDeduped ?? [0]), 0)
    expect(sum(info.summary!.totalsDeduped)).toBeLessThan(perFile)
    expect(sum(info.summary!.totals)).toBe(files.reduce((n, f) => n + sum(f.diff?.summary?.totals ?? [0]), 0))
  })

  it('auto pairing: a renamed file is a removal and an addition', async () => {
    const s = open()
    const info = await s.load({ before: MULTI_BEFORE(), after: MULTI_AFTER() })
    expect(s.file('events')!.diff?.status).toBe('added')
    expect(s.file('notify')!.diff?.status).toBe('removed')
    expect(info.files).toHaveLength(7)
  })

  it('change lists by entry key; the merged outline of every pair', async () => {
    const s = open()
    await s.load({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const m = await s.changes(['petstore:GET /pets', 'events:op:onPetAdopted'])
    expect(m.get('petstore:GET /pets')!.length).toBeGreaterThan(0)
    expect(m.get('events:op:onPetAdopted')!.length).toBeGreaterThan(0)
    expect(s.outline('diff')!.entries.has('orders:GET /orders')).toBe(true)
    expect(s.outline('after')!.entries.has('orders:GET /orders')).toBe(false)
  })

  it('a pair of two formats is not compared (an error of that pair)', async () => {
    const s = open()
    await s.load({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: [['orders', 'events']] })
    expect(s.file('events')).toMatchObject({ state: 'error', error: { kind: 'unsupported' } })
  })
})

describe('skeleton', () => {
  it('keeps the markers and info, empties the rest', () => {
    expect(
      skeleton({ openapi: '3.1.0', info: { title: 't' }, paths: { '/a': {} }, components: { schemas: {} }, tags: [{ name: 'x' }], x: 1 }),
    ).toEqual({
      openapi: '3.1.0',
      info: { title: 't' },
      paths: {},
      components: {},
      tags: [],
    })
  })
})
