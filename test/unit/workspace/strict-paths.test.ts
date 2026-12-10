// Strict path resolution in a workspace (src/worker/workspace.ts) and path ids (src/core/files.ts): a `$ref` resolves
// to the exact path it names; one that climbs above the root, a URL that is not one of the files, a missing file and a
// file that could not be read are problems on the `$ref`'s line (never re-rooted, never guessed by base name).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { hoistPrefixes, nameFiles, pairFiles, validFileId } from '../../../src/core/files'
import { createSession, type Session } from '../../../src/session/session'
import { createHandler } from '../../../src/worker/handle'

const sessions: Session[] = []
const open = () => {
  const s = createSession(undefined, { worker: false })
  sessions.push(s)
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})

const api = (paths: Record<string, unknown>) => JSON.stringify({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths })
const op = (schema: unknown) => ({ get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema } } } } } })
const lib = (schemas: Record<string, unknown>) => JSON.stringify({ components: { schemas } })

/** a workspace's problems of a file's entry, through the worker's slice */
async function problems(files: { id: string; path: string; text: string }[], file: string, entry: string) {
  const h = createHandler()
  await h.handle({
    id: 1,
    type: 'workspace',
    files: files.map((f) => ({ id: f.id, title: f.path, path: f.path, input: { text: f.text, name: f.path } })),
  })
  const sl = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry, full: true, file })) as { problems?: unknown[]; doc: any }
  return sl
}

describe('path ids', () => {
  it('a repository path is a valid id; ":", "#", whitespace, "..", "." and empty segments are not', () => {
    for (const ok of ['specs/orders.yaml', 'a', 'a.b-c_d', 'x/y/z.json']) expect(validFileId(ok)).toBe(true)
    for (const bad of ['a:b', 'a#b', 'a b', '/a', 'a/', 'a//b', '../a', 'a/./b', 'a/../b', '', 'a?b']) expect(validFileId(bad)).toBe(false)
    expect(nameFiles([{ id: 'specs/orders.yaml', source: { text: '' } }])[0]!.id).toBe('specs/orders.yaml')
  })

  it('hoisted prefixes: the stem of the id; colliding stems told apart by their folders, else numbered in sorted id order', () => {
    expect([...hoistPrefixes(['specs/common.yaml', 'b/common.yaml', 'orders'])]).toEqual([
      ['b/common.yaml', 'b.common'],
      ['orders', 'orders'],
      ['specs/common.yaml', 'specs.common'],
    ])
    expect([...hoistPrefixes(['api/paths/order.yaml', 'api/schemas/order.yaml', 'v2/paths/order.yaml'])]).toEqual([
      ['api/paths/order.yaml', 'api.paths.order'],
      ['api/schemas/order.yaml', 'schemas.order'],
      ['v2/paths/order.yaml', 'v2.paths.order'],
    ])
    // the same path but for the extension: numbered
    expect([...hoistPrefixes(['a/order.yaml', 'a/order.json'])]).toEqual([
      ['a/order.json', 'order'],
      ['a/order.yaml', 'order-2'],
    ])
  })

  it("pairing 'path': by id and path only, no base-name guess", () => {
    const b = nameFiles([{ id: 'one', path: 'v1/orders.yaml' }])
    const a = nameFiles([{ id: 'two', path: 'v2/orders.yaml' }])
    expect(pairFiles(b, a, 'path')).toEqual([
      { id: 'two', after: 'two' },
      { id: 'one', before: 'one' },
    ])
    expect(pairFiles(b, a)).toEqual([{ id: 'two', before: 'one', after: 'two' }])
  })

  it('a workspace with path ids: entry keys, addresses and short hoisted names', async () => {
    const s = open()
    await s.load({
      files: [
        {
          id: 'specs/orders.yaml',
          path: 'specs/orders.yaml',
          source: { text: api({ '/o': op({ $ref: '../common/schemas.yaml#/components/schemas/Money' }) }), name: 'orders.yaml' },
        },
        {
          id: 'common/schemas.yaml',
          path: 'common/schemas.yaml',
          source: { text: lib({ Money: { type: 'number' } }), name: 'schemas.yaml' },
        },
      ],
    })
    expect(s.outline()!.entries.has('specs/orders.yaml:GET /o')).toBe(true)
    expect(await s.resolve('specs/orders.yaml#/paths/~1o/get')).toMatchObject({
      kind: 'entry',
      entry: 'specs/orders.yaml:GET /o',
      file: 'specs/orders.yaml',
    })
    const sl = await problems(
      [
        {
          id: 'specs/orders.yaml',
          path: 'specs/orders.yaml',
          text: api({ '/o': op({ $ref: '../common/schemas.yaml#/components/schemas/Money' }) }),
        },
        { id: 'common/schemas.yaml', path: 'common/schemas.yaml', text: lib({ Money: { type: 'number' } }) },
      ],
      'specs/orders.yaml',
      'GET /o',
    )
    expect(Object.keys(sl.doc.components.schemas)).toEqual(['schemas.Money'])
    expect(sl.problems).toBeUndefined()
  })
})

describe('strict resolution', () => {
  it('`../` inside the root resolves; above the root is a problem, never re-rooted', async () => {
    const files = [
      {
        id: 'a',
        path: 'specs/a.yaml',
        text: api({ '/in': op({ $ref: '../x.yaml#/components/schemas/X' }), '/out': op({ $ref: '../../x.yaml#/components/schemas/X' }) }),
      },
      { id: 'x', path: 'x.yaml', text: lib({ X: { type: 'string' } }) },
    ]
    const inside = await problems(files, 'a', 'GET /in')
    expect(inside.problems).toBeUndefined()
    const above = await problems(files, 'a', 'GET /out')
    expect(above.problems).toEqual([
      expect.objectContaining({
        level: 'error',
        ref: { kind: 'outside', ref: '../../x.yaml#/components/schemas/X', path: '../x.yaml', from: 'specs/a.yaml' },
        message: expect.stringContaining('leaves the files of this workspace'),
      }),
    ])
  })

  it('a base-name match is not a resolution: the exact path is missing', async () => {
    const files = [
      { id: 'a', path: 'specs/a.yaml', text: api({ '/m': op({ $ref: 'other/schemas.yaml#/components/schemas/X' }) }) },
      { id: 'lib', path: 'lib/schemas.yaml', text: lib({ X: { type: 'string' } }) },
    ]
    const sl = await problems(files, 'a', 'GET /m')
    expect(sl.problems).toEqual([
      expect.objectContaining({
        level: 'error',
        ref: { kind: 'missing', ref: 'other/schemas.yaml#/components/schemas/X', path: 'specs/other/schemas.yaml', from: 'specs/a.yaml' },
        message: expect.stringContaining('not found'),
      }),
    ])
  })

  it('a reference inside a referenced file names that file, as written there', async () => {
    const files = [
      { id: 'a', path: 'specs/a.yaml', text: api({ '/p': { $ref: 'paths/p.yaml' } }) },
      { id: 'p', path: 'specs/paths/p.yaml', text: JSON.stringify(op({ $ref: '../nothing.yaml#/components/schemas/N' })) },
    ]
    const h = createHandler()
    const res = (await h.handle({
      id: 1,
      type: 'workspace',
      files: files.map((f) => ({ id: f.id, title: f.path, path: f.path, input: { text: f.text, name: f.path } })),
    })) as any
    expect(res.files[0].ok).toBe(true)
    const sl = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /p', full: true, file: 'a' })) as any
    expect(sl.problems[0].ref).toEqual({
      kind: 'missing',
      ref: '../nothing.yaml#/components/schemas/N',
      path: 'specs/nothing.yaml',
      from: 'specs/paths/p.yaml',
    })
  })

  it('a URL that is not one of the files is a remote reference, not fetched', async () => {
    const sl = await problems(
      [{ id: 'a', path: 'a.yaml', text: api({ '/r': op({ $ref: 'https://example.test/s.yaml#/X' }) }) }],
      'a',
      'GET /r',
    )
    expect((sl.problems as any[])[0]).toMatchObject({ level: 'error', ref: { kind: 'remote', path: 'https://example.test/s.yaml' } })
  })

  it('a reference to a file that failed to parse is unreadable; in a comparison the side is named', async () => {
    const s = open()
    const before = [
      { id: 'a', path: 'a.yaml', source: { text: api({ '/u': op({ $ref: 'bad.yaml#/components/schemas/B' }) }), name: 'a.yaml' } },
      { id: 'bad', path: 'bad.yaml', source: { text: 'a: [unclosed', name: 'bad.yaml' } },
    ]
    const info = await s.load({ before, after: before, pairs: 'path' })
    expect(info.files!.find((f) => f.id === 'bad')!.state).toBe('error')
    const h = createHandler()
    const wf = before.map((f) => ({ id: f.id, title: f.path, path: f.path, input: f.source }))
    await h.handle({
      id: 1,
      type: 'workspace',
      before: wf,
      after: wf,
      pairs: [
        { id: 'a', before: 'a', after: 'a' },
        { id: 'bad', before: 'bad', after: 'bad' },
      ],
    })
    const sl = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /u', full: true, file: 'a' })) as any
    expect(sl.problems[0].ref).toMatchObject({ kind: 'unreadable', path: 'bad.yaml', side: 'after' })
    expect(sl.problems[0].message).toContain('in the after version')
  })
})
