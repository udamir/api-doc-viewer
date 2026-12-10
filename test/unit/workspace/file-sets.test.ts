// File sets (src/core/sets.ts, src/worker/workspace.ts, src/session/session.ts): a folder's files by path with content
// ids. The spec files shown are the roots; referenced files are inline; an orphan fragment is a library; limits;
// parsing, bundling and diffing reused by content id across loads; each content sent once; misses and an embed's
// entry read through the host's reader.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type * as Convert from '../../../src/worker/convert'
import type * as Docs from '../../../src/worker/docs'

const counts = vi.hoisted(() => ({ parse: 0, compare: 0 }))
vi.mock('../../../src/worker/convert', async (orig) => {
  const m = await orig<typeof Convert>()
  return {
    ...m,
    toDocument: (...a: Parameters<typeof m.toDocument>) => {
      counts.parse++
      return m.toDocument(...a)
    },
  }
})
vi.mock('../../../src/worker/docs', async (orig) => {
  const m = await orig<typeof Docs>()
  return {
    ...m,
    compareSession: (...a: Parameters<typeof m.compareSession>) => {
      counts.compare++
      return m.compareSession(...a)
    },
  }
})

import { FileReadError, type FileReader, type SetFile } from '../../../src/core/sets'
import { createSession, type Session } from '../../../src/session/session'
import { WorkerClient } from '../../../src/worker/client'
import { createHandler } from '../../../src/worker/handle'
import { store } from '../../../src/worker/store'

const sessions: Session[] = []
const open = () => {
  const s = createSession(undefined, { worker: false })
  sessions.push(s)
  return s
}
beforeEach(() => {
  store.clear()
  counts.parse = 0
  counts.compare = 0
})
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
  vi.restoreAllMocks()
})

const api = (paths: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths, ...extra })
const op = (schema: unknown) => ({ get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema } } } } } })
const lib = (schemas: Record<string, unknown>) => JSON.stringify({ components: { schemas } })
const file = (path: string, text: string, content = `c:${path}:${text}`): SetFile => ({ path, text, content })

/** a split spec: a root, its paths file (marked too, referenced), a shared fragment, an orphan fragment, a note */
const split = (money = 'number'): SetFile[] => [
  file('specs/main.yaml', api({ '/o': { $ref: 'paths/orders.yaml' } })),
  file(
    'specs/paths/orders.yaml',
    JSON.stringify({ openapi: '3.0.3', ...op({ $ref: '../common/schemas.yaml#/components/schemas/Money' }) }),
  ),
  file('specs/common/schemas.yaml', lib({ Money: { type: money } })),
  file('specs/common/unused.yaml', lib({ Old: { type: 'string' } })),
  file('specs/README.md', '# Notes'),
]

describe('roots', () => {
  it('shows the roots only: referenced files inline, an orphan fragment as a library, other files not parsed', async () => {
    const s = open()
    const info = await s.load({ set: { files: split(), root: 'specs' } })
    expect(info.files!.map((f) => [f.id, f.role])).toEqual([
      ['specs/main.yaml', 'api'],
      ['specs/common/unused.yaml', 'library'],
    ])
    expect(info.sources).toEqual(
      expect.arrayContaining([
        { path: 'specs/paths/orders.yaml', role: 'inline', usedBy: ['specs/main.yaml'] },
        { path: 'specs/common/schemas.yaml', role: 'inline', usedBy: ['specs/main.yaml'] },
      ]),
    )
    expect(s.outline()!.entries.has('specs/main.yaml:GET /o')).toBe(true)
    // definitions of an inline file stay in the root that uses them
    expect([...s.outline()!.entries.keys()].some((k) => k.startsWith('specs/main.yaml:') && k.includes('schemas.Money'))).toBe(true)
  })

  it("the host's roots win", async () => {
    const s = open()
    const info = await s.load({ set: { files: split(), roots: ['specs/paths/orders.yaml'] } })
    expect(info.files!.map((f) => f.id)).toEqual(['specs/paths/orders.yaml'])
  })

  it('an incomplete listing is said', async () => {
    const info = await open().load({ set: { files: split(), complete: false } })
    expect(info.complete).toBe(false)
  })
})

describe('compared roots absent from one side', () => {
  const orders = (v: string) => file('specs/orders.yaml', api({ '/o': op({ type: v }) }))
  const other = file('specs/other.yaml', api({ '/x': op({ type: 'string' }) }))

  it('a root only in the after version is added, only in the before version removed; the other files are not shown', async () => {
    const s = open()
    const added = await s.load({
      before: { files: [other], roots: ['specs/orders.yaml'] },
      after: { files: [orders('number'), other], roots: ['specs/orders.yaml'] },
    })
    expect(added.files!.map((f) => [f.id, f.diff?.status])).toEqual([['specs/orders.yaml', 'added']])
    expect(added.summary!.entries.get('specs/orders.yaml:GET /o')?.status).toBe('added')
    const removed = await s.load({
      before: { files: [orders('number'), other], roots: ['specs/orders.yaml'] },
      after: { files: [other], roots: ['specs/orders.yaml'] },
    })
    expect(removed.files!.map((f) => [f.id, f.diff?.status])).toEqual([['specs/orders.yaml', 'removed']])
  })

  it('a root of neither version, or not a repository path, is an input error', async () => {
    await expect(
      open().load({ before: { files: [other], roots: ['specs/none.yaml'] }, after: { files: [other], roots: ['specs/none.yaml'] } }),
    ).rejects.toMatchObject({ kind: 'input', message: expect.stringContaining('neither version') })
    await expect(open().load({ before: { files: [other], roots: ['../x.yaml'] }, after: { files: [other] } })).rejects.toMatchObject({
      kind: 'input',
    })
  })
})

describe('checks and limits', () => {
  it('bad paths, files outside the root and unknown roots are input errors', async () => {
    await expect(open().load({ set: { files: [file('../a.yaml', api({}))] } })).rejects.toMatchObject({ kind: 'input' })
    await expect(open().load({ set: { files: [file('a.yaml', api({}))], root: 'specs' } })).rejects.toMatchObject({
      kind: 'input',
      message: expect.stringContaining('not under'),
    })
    await expect(open().load({ set: { files: [file('a.yaml', api({}))], roots: ['b.yaml'] } })).rejects.toMatchObject({ kind: 'input' })
  })

  it('more files or characters than the limits: too-large', async () => {
    await expect(open().load({ set: { files: split() }, limits: { maxFiles: 2 } })).rejects.toMatchObject({
      kind: 'too-large',
      message: expect.stringContaining('limits.maxFiles'),
    })
    await expect(open().load({ set: { files: split() }, limits: { maxBytes: 10 } })).rejects.toMatchObject({ kind: 'too-large' })
  })

  it('references nested deeper than maxDepth: the root fails with too-large', async () => {
    const s = open()
    await expect(s.load({ set: { files: split(), roots: ['specs/main.yaml'] }, limits: { maxDepth: 1 } })).rejects.toMatchObject({
      kind: 'too-large',
      message: expect.stringContaining('limits.maxDepth'),
    })
  })
})

describe('resolution in a set', () => {
  it('a missing file is an error on the ref, with the ref, the path, the referrer and the side', async () => {
    const files = [file('specs/a.yaml', api({ '/m': op({ $ref: 'nothing.yaml#/components/schemas/X' }) }))]
    const info = await open().load({ before: { files }, after: { files } })
    expect(info.files!.map((f) => f.diff!.status)).toEqual(['unchanged'])
    const h = createHandler()
    await h.handle({
      id: 1,
      type: 'workspace',
      files: files.map((f) => ({ id: f.path, title: f.path, path: f.path, input: { text: f.text!, name: f.path } })),
      set: { read: false, limits: { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 } },
    })
    const sl = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /m', full: true, file: 'specs/a.yaml' })) as {
      problems?: unknown[]
    }
    expect(sl.problems).toEqual([
      expect.objectContaining({
        level: 'error',
        ref: { kind: 'missing', ref: 'nothing.yaml#/components/schemas/X', path: 'specs/nothing.yaml', from: 'specs/a.yaml' },
      }),
    ])
  })

  it("a ref that leaves the set's root is outside (no reader)", async () => {
    const h = createHandler()
    await h.handle({
      id: 1,
      type: 'workspace',
      files: [
        {
          id: 'specs/a.yaml',
          title: 'a',
          path: 'specs/a.yaml',
          input: { text: api({ '/m': op({ $ref: '../other/x.yaml#/X' }) }), name: 'a.yaml' },
        },
      ],
      set: { root: 'specs', read: false, limits: { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 } },
    })
    const sl = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /m', full: true, file: 'specs/a.yaml' })) as {
      problems?: any[]
    }
    expect(sl.problems?.[0]?.ref).toMatchObject({ kind: 'outside', path: 'other/x.yaml' })
  })

  it('a `.md` description is read from the set by its resolved path', async () => {
    const s = open()
    await s.load({
      set: {
        files: [
          file('specs/a.yaml', api({ '/m': { get: { description: { $ref: 'docs/m.md' }, responses: { 200: { description: 'ok' } } } } })),
          file('specs/docs/m.md', 'From **the set**'),
        ],
      },
    })
    const h = createHandler()
    await h.handle({
      id: 1,
      type: 'workspace',
      files: [
        {
          id: 'specs/a.yaml',
          title: 'a',
          path: 'specs/a.yaml',
          input: {
            text: api({ '/m': { get: { description: { $ref: 'docs/m.md' }, responses: { 200: { description: 'ok' } } } } }),
            name: 'specs/a.yaml',
          },
        },
        { id: 'specs/docs/m.md', title: 'm', path: 'specs/docs/m.md', input: { text: 'From **the set**', name: 'specs/docs/m.md' } },
      ],
      set: { read: false, limits: { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 } },
    })
    const sl = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /m', full: true, file: 'specs/a.yaml' })) as {
      doc: any
      problems?: unknown
    }
    expect(sl.doc.paths['/m'].get.description).toBe('From **the set**')
    expect(sl.problems).toBeUndefined()
  })
})

describe('in-place .proto references', () => {
  const proto = 'syntax = "proto3";\nmessage M { string a = 1; }\n'
  const doc = api({ '/m': op({ $ref: 'protos/m.proto' }) })
  const slice = async (root: string | undefined, protoKey: string) => {
    const h = createHandler()
    await h.handle({
      id: 1,
      type: 'workspace',
      files: [
        { id: 'specs/a.yaml', title: 'a', path: 'specs/a.yaml', input: { text: doc, name: 'specs/a.yaml' } },
        { id: 'specs/protos/m.proto', title: 'm', path: 'specs/protos/m.proto', input: { proto: { [protoKey]: proto } } },
      ],
      set: { ...(root ? { root } : {}), read: false, limits: { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 } },
    })
    return (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /m', full: true, file: 'specs/a.yaml' })) as {
      doc: any
      problems?: unknown[]
    }
  }

  it("a document's `.proto` reference is read from the set's .proto files (with and without a root)", async () => {
    for (const [root, key] of [
      [undefined, 'specs/protos/m.proto'],
      ['specs', 'protos/m.proto'],
    ] as const) {
      const sl = await slice(root, key)
      expect(sl.problems).toBeUndefined()
      const schema = sl.doc.paths['/m'].get.responses['200'].content['application/json'].schema
      expect(schema).toMatchObject({ schema: proto })
    }
  })
})

describe('reuse by content id', () => {
  it('the page keeps its contents until the last session on the page is destroyed', async () => {
    const a = createSession(undefined, { worker: false })
    const b = createSession(undefined, { worker: false })
    await a.load({ set: { files: split() } })
    await b.load({ set: { files: split() } })
    const id = split()[0]!.content!
    a.destroy()
    await new Promise((r) => setTimeout(r, 0))
    expect(store.has(id)).toBe(true)
    b.destroy()
    await vi.waitFor(() => expect(store.has(id)).toBe(false))
  })

  it('a second load parses no file whose content it already has', async () => {
    const s = open()
    await s.load({ set: { files: split() } })
    const first = counts.parse
    expect(first).toBe(4)
    await s.load({ set: { files: split() } })
    expect(counts.parse).toBe(first)
    // one file changed: only that one is parsed again
    const changed = split().map((f) => (f.path === 'specs/common/schemas.yaml' ? file(f.path, lib({ Money: { type: 'string' } })) : f))
    await s.load({ set: { files: changed } })
    expect(counts.parse).toBe(first + 1)
  })

  it('a pair whose closures have the same contents is unchanged without a diff', async () => {
    const s = open()
    const changed = split().map((f) => (f.path === 'specs/common/unused.yaml' ? file(f.path, lib({ Old: { type: 'number' } })) : f))
    const info = await s.load({ before: { files: split() }, after: { files: changed } })
    // the root's closure is the same on both sides: no diff for it; the orphan fragment changed: diffed
    expect(counts.compare).toBe(1)
    expect(info.files!.find((f) => f.id === 'specs/main.yaml')!.diff!.status).toBe('unchanged')
    expect(info.files!.find((f) => f.id === 'specs/common/unused.yaml')!.diff!.status).toBe('changed')
    // the root's money changed: diffed, changed
    counts.compare = 0
    const info2 = await s.load({ before: { files: split() }, after: { files: split('string') } })
    expect(counts.compare).toBe(1)
    expect(info2.files!.find((f) => f.id === 'specs/main.yaml')!.diff!.status).toBe('changed')
    expect(info2.summary!.totals.some((n) => n > 0)).toBe(true)
  })

  it('each content is sent once; a worker that lost it asks for it again', async () => {
    const bodies: any[] = []
    const real = WorkerClient.prototype.request
    vi.spyOn(WorkerClient.prototype, 'request').mockImplementation(function (this: WorkerClient, body: any, ...rest: any[]) {
      if (body.type === 'workspace') bodies.push(body)
      return (real as any).call(this, body, ...rest)
    })
    const s = open()
    await s.load({ set: { files: split() } })
    await s.load({ set: { files: split() } })
    const texts = (b: any) => b.files.filter((f: any) => f.input).length
    expect(texts(bodies[0])).toBe(5)
    expect(texts(bodies[1])).toBe(0)
    store.clear()
    const info = await s.load({ set: { files: split() } })
    expect(info.files!.length).toBe(2)
    expect(bodies.length).toBe(4)
    expect(texts(bodies[2])).toBe(0)
    expect(texts(bodies[3])).toBe(5)
  })
})

describe('reader', () => {
  const tree: Record<string, string> = {
    'specs/main.yaml': api({
      '/o': op({ $ref: 'common/schemas.yaml#/components/schemas/Money' }),
      '/x': op({ $ref: 'gone.yaml#/X' }),
      '/f': op({ $ref: 'secret.yaml#/X' }),
    }),
    'specs/common/schemas.yaml': lib({ Money: { type: 'number' } }),
  }
  const reader =
    (calls: string[]): FileReader =>
    async (path) => {
      calls.push(path)
      if (path === 'specs/secret.yaml') throw new FileReadError('forbidden', "can't read specs/secret.yaml")
      return tree[path] ?? null
    }

  it("an embed's entry and its closure read on demand, each path once; a missing file and a refusal are problems", async () => {
    const calls: string[] = []
    const s = open()
    const info = await s.load({ entry: 'specs/main.yaml', read: reader(calls) })
    expect(info.files!.map((f) => f.id)).toEqual(['specs/main.yaml'])
    expect(calls.sort()).toEqual(['specs/common/schemas.yaml', 'specs/gone.yaml', 'specs/main.yaml', 'specs/secret.yaml'])
    expect(info.sources).toEqual([{ path: 'specs/common/schemas.yaml', role: 'inline', usedBy: ['specs/main.yaml'], read: true }])
    const h = createHandler()
    await h.handle(
      {
        id: 1,
        type: 'workspace',
        files: [],
        set: { entry: 'specs/main.yaml', read: true, limits: { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 } },
      },
      undefined,
      {
        read: async (ask) =>
          tree[ask.path] !== undefined
            ? { text: tree[ask.path]! }
            : ask.path.endsWith('secret.yaml')
              ? { error: { kind: 'forbidden', message: 'no' } }
              : null,
      },
    )
    const gone = (await h.handle({ id: 2, type: 'slice', doc: 'after', entry: 'GET /x', full: true, file: 'specs/main.yaml' })) as {
      problems?: any[]
    }
    expect(gone.problems?.[0]?.ref).toMatchObject({ kind: 'missing', path: 'specs/gone.yaml' })
    const secret = (await h.handle({ id: 3, type: 'slice', doc: 'after', entry: 'GET /f', full: true, file: 'specs/main.yaml' })) as {
      problems?: any[]
    }
    expect(secret.problems?.[0]?.ref).toMatchObject({ kind: 'unreadable', reason: 'no' })
  })

  it('an entry the reader does not have fails the load', async () => {
    await expect(open().load({ entry: 'specs/none.yaml', read: async () => null })).rejects.toMatchObject({ kind: 'missing' })
  })

  it('a set reads its misses through the reader', async () => {
    const calls: string[] = []
    const s = open()
    const info = await s.load({ set: { files: [file('specs/main.yaml', tree['specs/main.yaml']!)] }, read: reader(calls) })
    expect(calls).toContain('specs/common/schemas.yaml')
    expect(info.sources?.some((x) => x.path === 'specs/common/schemas.yaml' && x.read)).toBe(true)
  })

  it('a reader that never answers does not hold up the next load', async () => {
    const s = open()
    const first = s.load({ entry: 'specs/main.yaml', read: () => new Promise<string | null>(() => {}) })
    await new Promise((r) => setTimeout(r, 10))
    const info = await s.load({ set: { files: [file('specs/a.yaml', api({ '/a': op({ type: 'string' }) }))] } })
    expect(info.files!.map((f) => f.id)).toEqual(['specs/a.yaml'])
    await expect(first).rejects.toMatchObject({ kind: 'superseded' })
  })

  it('any newer load aborts the reads in flight, a plain document too', async () => {
    const signals: AbortSignal[] = []
    const s = open()
    const first = s.load({
      entry: 'specs/main.yaml',
      read: (_path, ctx) => {
        signals.push(ctx.signal)
        return new Promise<string | null>(() => {})
      },
    })
    await new Promise((r) => setTimeout(r, 10))
    await s.load({ text: api({ '/a': op({ type: 'string' }) }) })
    expect(signals.length).toBeGreaterThan(0)
    expect(signals.every((x) => x.aborted)).toBe(true)
    await expect(first).rejects.toMatchObject({ kind: 'superseded' })
  })

  it("in a comparison, each side's reads count against that side's maxBytes", async () => {
    const big = lib({ Money: { type: 'number', description: 'x'.repeat(300) } })
    const root = file('specs/main.yaml', api({ '/o': op({ $ref: 'common/schemas.yaml#/components/schemas/Money' }) }))
    const read: FileReader = async (path) => (path === 'specs/common/schemas.yaml' ? big : null)
    const limit = root.text!.length + big.length + 10
    const info = await open().load({
      before: { files: [root] },
      after: { files: [root] },
      read: { before: read, after: read },
      limits: { maxBytes: limit },
    })
    // each side read the fragment once, within its own limit: inline on both sides
    expect(info.files!.map((f) => f.id)).toEqual(['specs/main.yaml'])
    expect(info.sources?.filter((x) => x.read).length).toBe(2)
  })
})
