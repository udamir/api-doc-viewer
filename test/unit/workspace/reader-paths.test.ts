// Paths read on demand (src/worker/workspace.ts, src/core/files.ts): a path a repository cannot hold is refused
// without asking the reader; paths are named as api-ref-bundler names them (`%` escapes decoded); a file read on
// demand hoists under a prefix told apart from the others; a reference with a malformed `%` escape is its file's
// error, not the load's.
import { beforeEach, describe, expect, it } from 'vite-plus/test'
import { hoistPrefixes, normPath, parseAddress, prefixOf, resolvePath } from '../../../src/core/files'
import type { WorkspaceRequest } from '../../../src/worker/protocol'
import { createHandler } from '../../../src/worker/handle'
import { store } from '../../../src/worker/store'

beforeEach(() => store.clear())

const api = (paths: Record<string, unknown>) => JSON.stringify({ openapi: '3.0.3', info: { title: 'T', version: '1' }, paths })
const op = (schema: unknown) => ({ get: { responses: { 200: { description: 'ok', content: { 'application/json': { schema } } } } } })
const lib = (schemas: Record<string, unknown>) => JSON.stringify({ components: { schemas } })
const limits = { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 }

/** a set of the given files loaded with a reader over `tree`; the paths asked; the entries' slices */
async function run(tree: Record<string, string>, files: string[], entries: string[]) {
  const calls: string[] = []
  const h = createHandler()
  const req = {
    id: 1,
    type: 'workspace',
    files: files.map((p) => ({ id: p, title: p, path: p, input: { text: tree[p]!, name: p } })),
    set: { read: true, limits },
  } as WorkspaceRequest
  const load = (await h.handle(req, undefined, {
    read: async (ask) => {
      calls.push(ask.path)
      return tree[ask.path] !== undefined ? { text: tree[ask.path]! } : null
    },
  })) as { files?: { id: string; ok: boolean; kind?: string; message?: string }[] }
  const slices: { problems?: { ref?: Record<string, unknown> }[]; lines?: unknown }[] = []
  for (const [i, entry] of entries.entries())
    slices.push((await h.handle({ id: i + 2, type: 'slice', doc: 'after', entry, full: true, file: files[0]! })) as (typeof slices)[number])
  return { load, calls, slices }
}

describe('paths', () => {
  it('normalized as api-ref-bundler names documents: `.`, `..` and `%` escapes', () => {
    expect(normPath('./a/./b.yaml')).toBe('a/b.yaml')
    expect(normPath('a/../b%20c.yaml')).toBe('b c.yaml')
    expect(normPath('100%.yaml')).toBe('100%.yaml')
    expect(normPath('a%zz/./b.yaml')).toBe('a%zz/b.yaml')
    expect(resolvePath('common/a%20b.yaml', 'specs/main.yaml')).toBe('specs/common/a b.yaml')
    expect(resolvePath('100%.yaml', 'specs/main.yaml')).toBe('specs/100%.yaml')
    // the referencing file's path is canonical already: its `%` are not decoded again
    expect(resolvePath('c.yaml', normPath('dir%2520x/a.yaml'))).toBe('dir%20x/c.yaml')
    expect(resolvePath('c%20d.yaml', 'https://x.test/a%20b/a.yaml')).toBe('https://x.test/a%20b/c%20d.yaml')
    expect(parseAddress('specs/a%20b.yaml#/x', [{ id: 'ab', path: 'specs/a b.yaml', title: 'a b.yaml' }])).toEqual({
      file: 'ab',
      pointer: '/x',
    })
  })

  it('a file read on demand gets a prefix of its own, told apart from those given', () => {
    const prefixes = hoistPrefixes(['specs/common.yaml'])
    expect(prefixOf(prefixes, 'specs/common.yaml')).toBe('common')
    expect(prefixOf(prefixes, 'specs/a/common.yaml')).toBe('a.common')
    expect(prefixOf(prefixes, 'specs/a/common.yaml')).toBe('a.common')
    expect(prefixOf(prefixes, 'specs/b/common.yml')).toBe('b.common')
    // the same folders taken already: numbered
    expect(prefixOf(prefixes, 'other/b/common.yaml')).toBe('other.b.common')
    expect(prefixOf(hoistPrefixes(['x/common.yaml', 'common.yaml']), 'common.yml')).toBe('common-2')
  })
})

describe('reading on demand', () => {
  it('a path with "?", "#", ":" or "\\" is refused without asking the reader, the path named', async () => {
    const tree = {
      'specs/main.yaml': api({
        '/q': op({ $ref: 'common.yaml?v=1#/components/schemas/M' }),
        '/w': op({ $ref: 'a\\b.yaml#/M' }),
        '/h': op({ $ref: 'a%23b.yaml#/M' }),
        '/c': op({ $ref: 'C:/x.yaml#/M' }),
      }),
      'specs/common.yaml': lib({ M: { type: 'string' } }),
    }
    const { load, calls, slices } = await run(tree, ['specs/main.yaml'], ['GET /q', 'GET /w', 'GET /h', 'GET /c'])
    expect(load.files?.[0]?.ok).toBe(true)
    expect(calls).toEqual([])
    expect(slices[0]!.problems?.[0]?.ref).toMatchObject({
      kind: 'unreadable',
      path: 'specs/common.yaml?v=1',
      reason: '"specs/common.yaml?v=1" is not a repository path: "?", "#", ":" and "\\" are not allowed',
    })
    expect(slices[1]!.problems?.[0]?.ref).toMatchObject({ kind: 'unreadable', path: 'specs/a\\b.yaml' })
    // `#` only as a decoded `%23`; a drive letter is no scheme (not remote): both refused too
    expect(slices[2]!.problems?.[0]?.ref).toMatchObject({ kind: 'unreadable', path: 'specs/a#b.yaml' })
    expect(slices[3]!.problems?.[0]?.ref).toMatchObject({ kind: 'unreadable', path: 'specs/C:/x.yaml' })
  })

  it('an entry with such a path fails the load with the reason', async () => {
    const h = createHandler()
    const res = (await h.handle(
      { id: 1, type: 'workspace', files: [], set: { entry: 'specs/main.yaml?raw', read: true, limits } },
      undefined,
      { read: async () => ({ text: api({}) }) },
    )) as { files?: { ok: boolean; message?: string }[] }
    expect(res.files?.[0]).toMatchObject({ ok: false, message: expect.stringContaining('is not a repository path') })
  })

  it('a `%` escape names the file it decodes to; files read on demand with one stem hoist apart', async () => {
    const tree = {
      'specs/main.yaml': api({
        '/a': op({ $ref: 'a/common.yaml#/components/schemas/M' }),
        '/b': op({ $ref: 'b/common.yaml#/components/schemas/M' }),
        '/c': op({ $ref: 'a%20c/common.yaml#/components/schemas/M' }),
      }),
      'specs/a/common.yaml': lib({ M: { type: 'string' } }),
      'specs/b/common.yaml': lib({ M: { type: 'number' } }),
      'specs/a c/common.yaml': lib({ M: { type: 'boolean' } }),
    }
    const { calls, slices } = await run(tree, ['specs/main.yaml'], ['GET /a', 'GET /b', 'GET /c'])
    expect(calls.sort()).toEqual(['specs/a c/common.yaml', 'specs/a/common.yaml', 'specs/b/common.yaml'])
    expect(slices.every((s) => !s.problems?.length)).toBe(true)
    const names = slices.map((s) => JSON.stringify(s).match(/[\w.-]*common(-\d)?\.M/)?.[0])
    expect(new Set(names).size).toBe(3)
    // the first read takes the stem, the others are told apart by their folders
    expect(names).toContain('common.M')
    expect(names.filter((n) => /^(a|b|a_c)\.common\.M$/.test(n ?? '')).length).toBe(2)
  })
})

describe('in a comparison', () => {
  it('files read on demand are named within their side, whatever order the reads answer in', async () => {
    const before = {
      'specs/main.yaml': api({ '/a': op({ $ref: 'v1/common.yaml#/components/schemas/M' }) }),
      'specs/v1/common.yaml': lib({ M: { type: 'string' } }),
    }
    const after = {
      'specs/main.yaml': api({ '/a': op({ $ref: 'v2/common.yaml#/components/schemas/M' }) }),
      'specs/v2/common.yaml': lib({ M: { type: 'number' } }),
    }
    const wf = (t: Record<string, string>) => [
      {
        id: 'specs/main.yaml',
        title: 'main.yaml',
        path: 'specs/main.yaml',
        input: { text: t['specs/main.yaml']!, name: 'specs/main.yaml' },
      },
    ]
    const h = createHandler()
    await h.handle(
      {
        id: 1,
        type: 'workspace',
        before: wf(before),
        after: wf(after),
        pairs: [{ id: 'specs/main.yaml', before: 'specs/main.yaml', after: 'specs/main.yaml' }],
        sets: { before: { read: true, limits }, after: { read: true, limits } },
      },
      undefined,
      {
        read: async (ask) => {
          const t: Record<string, string> = ask.side === 'before' ? before : after
          // the before version's reads answer last
          if (ask.side === 'before') await new Promise((r) => setTimeout(r, 20))
          return t[ask.path] !== undefined ? { text: t[ask.path]! } : null
        },
      },
    )
    const sl = JSON.stringify([
      await h.handle({ id: 2, type: 'slice', doc: 'before', entry: 'GET /a', full: true, file: 'specs/main.yaml' }),
      await h.handle({ id: 3, type: 'slice', doc: 'after', entry: 'GET /a', full: true, file: 'specs/main.yaml' }),
    ])
    // both versions hoist the file under `common` (a $ref and a root each), not `common-2` in the one read last
    expect(sl.match(/schemas\/common\.M"/g)?.length).toBe(4)
    expect(sl).not.toContain('common-2')
  })
})

describe('a malformed `%` escape', () => {
  it("is the referring file's error, named; the other files load", async () => {
    const tree = {
      'specs/main.yaml': api({ '/p': op({ $ref: '100%.yaml#/components/schemas/M' }) }),
      'specs/other.yaml': api({ '/o': op({ type: 'string' }) }),
      'specs/100%.yaml': lib({ M: { type: 'string' } }),
    }
    const { load } = await run(tree, ['specs/main.yaml', 'specs/other.yaml'], [])
    expect(load.files).toEqual([
      { id: 'specs/main.yaml', ok: false, kind: 'parse', message: 'a reference holds a malformed "%" escape: `100%.yaml`' },
      expect.objectContaining({ id: 'specs/other.yaml', ok: true }),
    ])
  })

  it('a file that uses such a file loads, its reference unreadable; one read on demand names the reference', async () => {
    const tree = {
      'specs/main.yaml': api({
        '/u': op({ $ref: 'bad.yaml#/components/schemas/M' }),
        '/r': op({ $ref: 'read.yaml#/components/schemas/M' }),
      }),
      'specs/bad.yaml': JSON.stringify({ components: { schemas: { M: { $ref: '100%.yaml#/components/schemas/M' } } } }),
      'specs/read.yaml': JSON.stringify({ components: { schemas: { M: { $ref: '50%.yaml#/components/schemas/M' } } } }),
    }
    const { load, slices } = await run(tree, ['specs/main.yaml', 'specs/bad.yaml'], ['GET /u', 'GET /r'])
    expect(load.files?.find((f) => f.id === 'specs/main.yaml')?.ok).toBe(true)
    expect(load.files?.find((f) => f.id === 'specs/bad.yaml')?.message).toContain('`100%.yaml`')
    expect(slices[0]!.problems?.[0]?.ref).toMatchObject({ kind: 'unreadable', path: 'specs/bad.yaml' })
    expect(slices[1]!.problems?.[0]?.ref).toMatchObject({
      kind: 'unreadable',
      path: 'specs/read.yaml',
      reason: expect.stringContaining('`50%.yaml`'),
    })
  })
})
