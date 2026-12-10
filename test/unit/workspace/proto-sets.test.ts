// Protobuf in file sets (src/worker/workspace.ts parseSetProto): each `.proto` file a file of its own, keyed by its import
// path under the set's root (or `proto.importRoots`), built with what it uses of the files it imports; the files that
// declare a service or that nothing imports are shown; misses read through the reader; pairs by path; reuse by content.
// The documents are the `multi-relations` Protobuf examples, given as a repository folder.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type * as ProtoCore from 'protoapi/core'

const builds = vi.hoisted(() => ({ n: 0 }))
const counted = async (m: typeof ProtoCore) => ({
  ...m,
  buildFromProtoAsync: (...a: Parameters<typeof m.buildFromProtoAsync>) => {
    builds.n++
    return m.buildFromProtoAsync(...a)
  },
})
vi.mock('protoapi/core', async (orig) => counted(await orig()))
vi.mock('protoapi', async (orig) => counted(await orig()))
import { multiSet } from '../../../docs/.vitepress/examples/multi-relations'
import type { FileReader, FileSet } from '../../../src/core/sets'
import { createSession, type Session } from '../../../src/session/session'
import { store } from '../../../src/worker/store'

const sessions: Session[] = []
const open = () => {
  const s = createSession(undefined, { worker: false })
  sessions.push(s)
  return s
}
beforeEach(() => {
  store.clear()
  builds.n = 0
})
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})

/** a Protobuf example's files (import path → text) */
const protos = (id: string, side: 'before' | 'after') => (multiSet(id)![side]()[0]!.source as { proto: Record<string, string> }).proto
/** the files under a folder, each with a content id of its text */
const folder = (dir: string, files: Record<string, string>, extra: Partial<FileSet> = {}): FileSet => ({
  root: dir,
  files: Object.entries(files).map(([p, text]) => ({ path: `${dir}/${p}`, text, content: `${p}#${hash(text)}` })),
  ...extra,
})
const hash = (t: string) => [...t].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7).toString(36)

describe('Protobuf files of a set', () => {
  it('each file with a service is shown, the files they import are inline, each its own file with its content', async () => {
    const s = open()
    const info = await s.load({ set: folder('proto', protos('multi-proto-shared', 'before')) })
    expect(info.files!.map((f) => [f.id, f.format, f.state])).toEqual([
      ['proto/orders.proto', 'protoapi', 'ready'],
      ['proto/billing.proto', 'protoapi', 'ready'],
    ])
    expect(info.sources).toEqual([
      { path: 'proto/common/money.proto', role: 'inline', usedBy: ['proto/orders.proto', 'proto/billing.proto'] },
      { path: 'proto/common/pagination.proto', role: 'inline', usedBy: ['proto/orders.proto'] },
    ])
    const keys = [...s.outline('after')!.entries.keys()]
    // what a file uses of an import is in its own document; its services only
    expect(keys).toContain('proto/orders.proto:rpc:acme.orders.v1.Orders/ListOrders')
    expect(keys).toContain('proto/orders.proto:messages:acme.common.v1.Money')
    expect(keys).toContain('proto/billing.proto:messages:acme.common.v1.Money')
    expect(keys.some((k) => k.startsWith('proto/billing.proto:rpc:acme.orders'))).toBe(false)
  })

  it('a file nothing imports is shown without a service; roots pick one file; imports through public re-exports', async () => {
    const s = open()
    const lone = { ...protos('multi-proto-imports', 'before'), 'misc/lone.proto': 'syntax = "proto3";\npackage misc;\nmessage Lone {}\n' }
    const info = await s.load({ set: folder('proto', lone) })
    expect(info.files!.map((f) => f.id)).toEqual(['proto/catalog.proto', 'proto/misc/lone.proto'])
    const one = await s.load({ set: folder('proto', lone, { roots: ['proto/catalog.proto'] }) })
    expect(one.files!.map((f) => [f.id, f.state])).toEqual([['proto/catalog.proto', 'ready']])
    expect(one.sources!.map((x) => x.path).sort()).toEqual([
      'proto/common/currency.proto',
      'proto/misc/lone.proto',
      'proto/model/product.proto',
      'proto/model/tax.proto',
      'proto/model/unit.proto',
    ])
  })

  it('import paths come from proto.importRoots (first match), not from the file’s folder', async () => {
    const files: FileSet = {
      files: [
        {
          path: 'api/svc/orders.proto',
          text: 'syntax = "proto3";\npackage o;\nimport "shared/money.proto";\nservice S { rpc A(shared.Money) returns (shared.Money); }\n',
        },
        { path: 'third_party/shared/money.proto', text: 'syntax = "proto3";\npackage shared;\nmessage Money { int64 units = 1; }\n' },
      ],
      proto: { importRoots: ['api', 'third_party/'] },
    }
    const info = await open().load({ set: files })
    expect(info.files!.map((f) => [f.id, f.state, f.error?.message])).toEqual([['api/svc/orders.proto', 'ready', undefined]])
    expect(info.sources).toEqual([{ path: 'third_party/shared/money.proto', role: 'inline', usedBy: ['api/svc/orders.proto'] }])
  })

  it('an import not in the set is read through the reader under each import root; a miss is a problem on the file', async () => {
    const asked: string[] = []
    const read: FileReader = async (path) => {
      asked.push(path)
      return path === 'vendor/geo/v1/region.proto'
        ? { text: 'syntax = "proto3";\npackage geo.v1;\nmessage Region { string code = 1; }\n', content: 'r1' }
        : null
    }
    const set: FileSet = {
      files: [
        {
          path: 'proto/a.proto',
          text: 'syntax = "proto3";\npackage a;\nimport "geo/v1/region.proto";\nimport "gone.proto";\nservice A { rpc R(geo.v1.Region) returns (geo.v1.Region); }\n',
        },
      ],
      root: 'proto',
      proto: { importRoots: ['proto', 'vendor'] },
    }
    const s = open()
    const info = await s.load({ set, read })
    expect(info.files![0]).toMatchObject({ id: 'proto/a.proto', state: 'ready' })
    expect(asked).toEqual(
      expect.arrayContaining(['proto/geo/v1/region.proto', 'vendor/geo/v1/region.proto', 'proto/gone.proto', 'vendor/gone.proto']),
    )
    expect(info.sources).toEqual([{ path: 'vendor/geo/v1/region.proto', role: 'inline', usedBy: ['proto/a.proto'], read: true }])
    expect(s.outline('after')!.entries.has('proto/a.proto:messages:geo.v1.Region')).toBe(true)
    const doc = (await s.resolve('proto/a.proto#')) as unknown
    expect(doc).toBeDefined()
  })

  it('a syntax error in the file is its error; one in an import is a problem, the file still shows', async () => {
    const info = await open().load({
      set: {
        files: [
          { path: 'p/bad.proto', text: 'syntax = "proto3";\nmessage {\n' },
          { path: 'p/ok.proto', text: 'syntax = "proto3";\nimport "broken.proto";\nservice S { rpc A(M) returns (M); }\nmessage M {}\n' },
          { path: 'p/broken.proto', text: 'syntax = "proto3";\nmessage X {' },
        ],
        root: 'p',
      },
    })
    const by = Object.fromEntries(info.files!.map((f) => [f.id, f]))
    expect(by['p/bad.proto']).toMatchObject({ state: 'error', error: { kind: 'parse' } })
    expect(by['p/ok.proto']).toMatchObject({ state: 'ready' })
  })
})

describe('titles', () => {
  it("a .proto file's title is its single service, else its package; a GraphQL schema has none", async () => {
    const info = await open().load({
      set: {
        files: [
          {
            path: 'p/orders.proto',
            text: 'syntax = "proto3";\npackage shop.v1;\nimport "types.proto";\nservice Orders { rpc A(shop.v1.T) returns (shop.v1.T); }\n',
          },
          {
            path: 'p/two.proto',
            text: 'syntax = "proto3";\npackage shop.v2;\nservice A { rpc X(M) returns (M); }\nservice B { rpc Y(M) returns (M); }\nmessage M {}\n',
          },
          { path: 'p/types.proto', text: 'syntax = "proto3";\npackage shop.v1;\nmessage T {}\n' },
          { path: 'p/lone.proto', text: 'syntax = "proto3";\nmessage L {}\n' },
          { path: 'p/schema.graphql', text: 'type Query { a: Int }\n' },
        ],
        root: 'p',
        roots: ['p/orders.proto', 'p/two.proto', 'p/types.proto', 'p/lone.proto', 'p/schema.graphql'],
      },
    })
    expect(Object.fromEntries(info.files!.map((f) => [f.id, f.apiTitle]))).toEqual({
      'p/orders.proto': 'Orders',
      'p/two.proto': 'shop.v2',
      'p/types.proto': 'shop.v1',
      'p/lone.proto': undefined,
      'p/schema.graphql': undefined,
    })
  })
})

describe('Protobuf sets compared', () => {
  it('pairs by path; a change of a shared import counts in each file and once in the totals', async () => {
    const s = open()
    const info = await s.load({
      before: folder('proto', protos('multi-proto-shared', 'before')),
      after: folder('proto', protos('multi-proto-shared', 'after')),
    })
    expect(info.files!.map((f) => [f.id, f.diff?.status])).toEqual([
      ['proto/orders.proto', 'changed'],
      ['proto/billing.proto', 'changed'],
    ])
    const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0)
    const each = info.files!.reduce((n, f) => n + sum(f.diff!.summary!.totals), 0)
    expect(sum(info.summary!.totalsDeduped)).toBeLessThan(each)
  })

  it('a file whose build has the same contents on both sides is unchanged; a file added or removed as a whole', async () => {
    const before = protos('multi-proto-shared', 'before')
    const after = { ...before, 'orders.proto': protos('multi-proto-shared', 'after')['orders.proto']! }
    const s = open()
    const info = await s.load({ before: folder('proto', before), after: folder('proto', after) })
    expect(Object.fromEntries(info.files!.map((f) => [f.id, f.diff?.status]))).toEqual({
      'proto/orders.proto': 'changed',
      'proto/billing.proto': 'unchanged',
    })
    const { 'billing.proto': _gone, ...rest } = before
    const removed = await s.load({ before: folder('proto', before), after: folder('proto', rest) })
    expect(removed.files!.find((f) => f.id === 'proto/billing.proto')?.diff?.status).toBe('removed')
  })

  it('a second load of the same contents builds no file again', async () => {
    const s = open()
    const set = folder('proto', protos('multi-proto-shared', 'before'))
    await s.load({ set })
    const first = builds.n
    expect(first).toBeGreaterThan(0)
    await s.load({ set })
    expect(builds.n).toBe(first)
    // a changed import builds the files that import it again
    const changed = folder('proto', {
      ...protos('multi-proto-shared', 'before'),
      'common/money.proto': protos('multi-proto-shared', 'after')['common/money.proto']!,
    })
    await s.load({ set: changed })
    expect(builds.n).toBeGreaterThan(first)
  })
})
