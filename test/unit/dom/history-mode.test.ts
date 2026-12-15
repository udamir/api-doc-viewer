// Task 007, phase 1: the headless history core on a plain session (src/session/history.ts `HistoryMode`): paging,
// cancellation, list errors, View, Diff, exit and cache, host loads, read errors, supersede, file sets with content
// ids, synchronous throws, setProvider, host load during a read (T-06 to T-16, T-45, T-46, T-51).
//
// Assumptions the design leaves open (see the phase report): `open(route, target)` takes the open entry's target as
// its second argument; `core.on(cb)` reports `{ state, cause }` for every change (state undefined: history ended).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { HistoryMode, type HistoryChange, type HistoryList, type HistoryProvider, type HistoryTarget } from '../../../src/session/history'
import { createSession, type Session, type SessionInput } from '../../../src/session/session'
import { recordedSession } from '../../helpers/fake-worker'
import {
  deferred,
  entryTarget,
  fakeHistory,
  fixtureText,
  manyVersions,
  overviewTarget,
  petsInput,
  tick,
  until,
  version,
} from '../../helpers/history-provider'

const made: Session[] = []
afterEach(() => {
  for (const s of made.splice(0)) s.destroy()
})

async function start(original: SessionInput = petsInput(3), h = fakeHistory()) {
  const session = createSession(original, { worker: false })
  made.push(session)
  await session.whenReady()
  const core = new HistoryMode(session, h.provider)
  const changes: HistoryChange[] = []
  core.on((c) => changes.push(c))
  const loadings: number[] = []
  session.on('loading', (e) => loadings.push(e.generation))
  const target = entryTarget()
  return { session, core, h, changes, loadings, target, original }
}
/** the last list a watcher was given */
function watched(core: HistoryMode, target: HistoryTarget) {
  const seen: HistoryList[] = []
  const stop = core.watch(target, (l) => seen.push(l))
  return { seen, stop, last: () => seen[seen.length - 1] }
}
const has = (s: Session, key: string) => !!s.outline('after')?.entries.has(key)

describe('T-06 paging', () => {
  it('T-06 one list call for two watchers, the cursor is the previous next, no next means no more calls', async () => {
    const h = fakeHistory({ versions: manyVersions(70) })
    const { core, target } = await start(petsInput(3), h)
    const a = watched(core, target)
    const b = watched(core, target)
    await until(() => a.last()?.status === 'ready' && b.last()?.status === 'ready')
    expect(h.calls.list).toHaveLength(1)
    expect(h.calls.list[0]).toMatchObject({ limit: 30, target })
    expect(h.calls.list[0]!.cursor).toBeUndefined()
    expect(a.last()!.versions).toHaveLength(30)
    const next1 = a.last()!.next
    expect(next1).toBeTruthy()
    core.more(target)
    await until(() => a.last()?.versions.length === 60)
    expect(h.calls.list[1]!.cursor).toBe(next1)
    const next2 = a.last()!.next
    core.more(target)
    await until(() => a.last()?.versions.length === 70)
    expect(h.calls.list[2]!.cursor).toBe(next2)
    expect(a.last()!.versions.map((v) => v.id)).toEqual(manyVersions(70).map((v) => v.id))
    expect(b.last()!.versions).toHaveLength(70)
    expect(a.last()!.next).toBeUndefined()
    core.more(target)
    await tick()
    expect(h.calls.list).toHaveLength(3)
  })

  it('T-06 more shows a loading marker while the next page is on its way', async () => {
    const h = fakeHistory({ versions: manyVersions(70) })
    const { core, target } = await start(petsInput(3), h)
    const a = watched(core, target)
    await until(() => a.last()?.status === 'ready')
    h.gate.list = deferred()
    core.more(target)
    await until(() => a.last()?.more === 'loading')
    h.gate.list.resolve()
    await until(() => a.last()?.versions.length === 60 && a.last()?.more === undefined)
  })

  it('T-06 the provider pageSize is the limit', async () => {
    const h = fakeHistory({ versions: manyVersions(70), pageSize: 10 })
    const { core, target } = await start(petsInput(3), h)
    const a = watched(core, target)
    await until(() => a.last()?.status === 'ready')
    expect(h.calls.list[0]!.limit).toBe(10)
  })
})

describe('T-07 cancellation', () => {
  it('T-07 unwatching before the answer aborts the list and drops the late page; the next target is delivered', async () => {
    const h = fakeHistory()
    const { core } = await start(petsInput(3), h)
    h.gate.list = deferred()
    const A = entryTarget('GET /pets', '/paths/~1pets/get')
    const B = entryTarget('POST /pets', '/paths/~1pets/post')
    const a = watched(core, A)
    await until(() => h.calls.list.length === 1)
    a.stop()
    const b = watched(core, B)
    await until(() => h.calls.list.length === 2)
    expect(h.calls.list[0]!.signal.aborted).toBe(true)
    expect(h.calls.list[1]!.signal.aborted).toBe(false)
    h.gate.list.resolve()
    await until(() => b.last()?.status === 'ready')
    await tick()
    expect(a.seen.some((l) => l.status === 'ready')).toBe(false)
    expect(b.last()!.versions).toHaveLength(3)
  })

  it('T-07 a target another watcher still holds is not aborted', async () => {
    const h = fakeHistory()
    const { core, target } = await start(petsInput(3), h)
    h.gate.list = deferred()
    const a = watched(core, target)
    const b = watched(core, target)
    a.stop()
    await until(() => h.calls.list.length === 1)
    expect(h.calls.list[0]!.signal.aborted).toBe(false)
    h.gate.list.resolve()
    await until(() => b.last()?.status === 'ready')
  })
})

describe('T-08 list errors and null', () => {
  it('T-08 a throw is the error state with its message, retry asks again; null is none', async () => {
    const h = fakeHistory()
    const { core, target } = await start(petsInput(3), h)
    h.impl.list = () => {
      throw new Error('503')
    }
    const a = watched(core, target)
    await until(() => a.last()?.status === 'error')
    expect(a.last()!.error).toContain('503')
    h.impl.list = () => ({ versions: [version('v1')] })
    core.retry(target)
    await until(() => a.last()?.status === 'ready')
    expect(h.calls.list).toHaveLength(2)
    expect(a.last()!.versions.map((v) => v.id)).toEqual(['v1'])

    const other = overviewTarget()
    h.impl.list = () => null
    const o = watched(core, other)
    await until(() => o.last()?.status === 'none')
    expect(o.last()!.versions).toEqual([])
  })
})

describe('T-09 View', () => {
  it('T-09 reads the version, loads its input, owns its generation', async () => {
    const { session, core, h, target, original } = await start()
    expect(core.owns(session.info!.generation)).toBe(false)
    const info = await core.open({ version: 'v1' }, target)
    expect(info).toBeTruthy()
    expect(h.calls.read).toHaveLength(1)
    expect(h.calls.read[0]).toMatchObject({ target, version: 'v1' })
    expect(h.calls.read[0]!.signal).toBeInstanceOf(AbortSignal)
    expect(has(session, 'GET /legacy')).toBe(true)
    expect(session.input).toBe(h.contents.v1)
    expect(session.info!.diff).toBe(false)
    expect(core.owns(session.info!.generation)).toBe(true)
    expect(core.original).toBe(original)
  })
})

describe('T-10 Diff with current', () => {
  it('T-10 one read, a comparison labelled with the versions, the after side is the original by identity', async () => {
    const { session, core, h, target, original } = await start()
    const w = watched(core, target)
    await until(() => w.last()?.status === 'ready')
    const info = await core.open({ from: 'v1' }, target)
    expect(info).toBeTruthy()
    expect(h.calls.read.map((r) => r.version)).toEqual(['v1'])
    expect(session.info!.diff).toBe(true)
    expect(session.info!.labels).toEqual(['v1.0.0', 'v3.0.0'])
    const input = session.input as { before: unknown; after: unknown }
    expect(input.before).toBe(h.contents.v1)
    expect(input.after).toBe(original)
    expect(core.version('v1')).toMatchObject({ label: 'v1.0.0' })
  })
})

describe('T-11 Diff of two past versions', () => {
  it('T-11 the first side comes from the cache, one more read, the summary has the added operation', async () => {
    const { session, core, h, target } = await start()
    await core.open({ from: 'v1' }, target)
    expect(h.calls.read).toHaveLength(1)
    const info = await core.open({ from: 'v1', version: 'v2' }, target)
    expect(info).toBeTruthy()
    expect(h.calls.read.map((r) => r.version)).toEqual(['v1', 'v2'])
    expect(session.info!.diff).toBe(true)
    expect(info!.summary!.entries.get('POST /pets')?.status).toBe('added')
  })
})

describe('T-12 exit and cache', () => {
  it('T-12 close loads the original and clears it; opening v1 again reads nothing', async () => {
    const { session, core, h, target, original } = await start()
    await core.open({ version: 'v1' }, target)
    await core.open({ version: 'v2' }, target)
    expect(h.calls.read.map((r) => r.version)).toEqual(['v1', 'v2'])
    const back = await core.close()
    expect(back).toBeTruthy()
    expect(session.input).toBe(original)
    expect(core.original).toBeUndefined()
    expect(has(session, 'GET /legacy')).toBe(false)
    await core.open({ version: 'v1' }, target)
    expect(h.calls.read).toHaveLength(2)
    expect(session.input).toBe(h.contents.v1)
    expect(core.original).toBe(original)
  })
})

describe('T-13 a host load ends history (D-16)', () => {
  it('T-13 cause load, no restore load, caches cleared', async () => {
    const { session, core, h, changes, loadings, target } = await start()
    await core.open({ version: 'v1' }, target)
    const before = loadings.length
    const hostInput = petsInput(2)
    await session.load(hostInput)
    expect(loadings.length).toBe(before + 1)
    expect(changes[changes.length - 1]).toEqual({ state: undefined, cause: 'load' })
    expect(session.input).toBe(hostInput)
    await tick()
    expect(loadings.length).toBe(before + 1)
    expect(core.original).toBeUndefined()
    // the cache was cleared: v1 is read again, and the host's input is the new original
    await core.open({ version: 'v1' }, target)
    expect(h.calls.read.filter((r) => r.version === 'v1')).toHaveLength(2)
    expect(core.original).toBe(hostInput)
  })
})

describe('T-14 read errors (D-22)', () => {
  const kindOf = async (text: string) => {
    const s = createSession(undefined, { worker: false })
    made.push(s)
    return s.load({ text, name: 'bad.yaml' }).then(
      () => undefined,
      (e: { kind: string }) => e.kind,
    )
  }
  const BAD = 'openapi: [unclosed'

  it('T-14 a read that throws is the error state with its message; the session stays on the original', async () => {
    const { session, core, h, changes, target, original } = await start()
    h.impl.read = () => {
      throw new Error('gone')
    }
    expect(await core.open({ version: 'v1' }, target)).toBeUndefined()
    const last = changes[changes.length - 1]!
    expect(last.state).toMatchObject({ mode: 'view', status: 'error', error: { message: expect.stringContaining('gone') } })
    expect(session.input).toBe(original)
    h.impl.read = (ctx) => h.contents[ctx.version]!
    expect(await core.open({ version: 'v1' }, target)).toBeTruthy()
    expect(h.calls.read).toHaveLength(2)
  })

  it('T-14 a file set against a document is an error of kind input', async () => {
    const { session, core, h, changes, target, original } = await start()
    h.contents.vs = { set: { files: [{ path: 'api.yaml', text: fixtureText(1) }] } }
    expect(await core.open({ from: 'vs' }, target)).toBeUndefined()
    expect(changes[changes.length - 1]!.state).toMatchObject({ status: 'error', error: { kind: 'input' } })
    expect(session.input).toBe(original)
  })

  it('T-14 invalid YAML: the parse error kind of the session, then Retry reads again and loads, and later opens work', async () => {
    const parseKind = await kindOf(BAD)
    expect(parseKind).toBeTruthy()
    const { session, core, h, changes, target } = await start()
    h.contents.v1 = { text: BAD, name: 'pets.yaml' }
    expect(await core.open({ version: 'v1' }, target)).toBeUndefined()
    expect(changes[changes.length - 1]!.state).toMatchObject({ status: 'error', error: { kind: parseKind } })
    expect(session.state).toBe('error')
    expect(session.info).toBeDefined()
    // Retry: the provider now returns valid YAML; the same route reads again (not the cached text)
    h.contents.v1 = petsInput(1)
    const reads = h.calls.read.length
    expect(await core.open({ version: 'v1' }, target)).toBeTruthy()
    expect(h.calls.read.length).toBe(reads + 1)
    expect(changes[changes.length - 1]!.state).toMatchObject({ status: 'ready' })
    expect(session.state).toBe('ready')
    expect(session.input).toBe(h.contents.v1)
  })

  it('T-14 after an invalid version (session in error with info) View and Diff still load', async () => {
    const { session, core, h, target } = await start()
    h.contents.v1 = { text: BAD, name: 'pets.yaml' }
    await core.open({ version: 'v1' }, target)
    expect(session.state).toBe('error')
    expect(await core.open({ version: 'v2' }, target)).toBeTruthy()
    expect(session.input).toBe(h.contents.v2)
    h.contents.v1 = { text: BAD, name: 'pets.yaml' }
    await core.open({ version: 'v1' }, target).catch(() => undefined)
    expect(session.state).toBe('error')
    expect(await core.open({ from: 'v2' }, target)).toBeTruthy()
    expect(session.info!.diff).toBe(true)
  })
})

describe('T-15 supersede', () => {
  it('T-15 a newer open aborts the read in flight; one ready, owned, with the newer version', async () => {
    const { session, core, h, target } = await start()
    const readies: number[] = []
    session.on('ready', (i) => readies.push(i.generation))
    const slow = deferred()
    h.gate.readFor.v1 = slow
    const p1 = core.open({ version: 'v1' }, target)
    await until(() => h.calls.read.length === 1)
    const p2 = core.open({ version: 'v2' }, target)
    expect(await p2).toBeTruthy()
    expect(h.calls.read[0]!.signal.aborted).toBe(true)
    slow.resolve()
    expect(await p1).toBeUndefined()
    await tick()
    expect(session.input).toBe(h.contents.v2)
    expect(readies).toHaveLength(1)
    expect(core.owns(readies[0]!)).toBe(true)
  })
})

describe('T-16 file sets with content ids (D-11)', () => {
  const api = (path: string, rev: string) =>
    `openapi: 3.1.0\ninfo: { title: ${path}, version: '1' }\npaths:\n  /${path}:\n    get:\n      summary: ${rev}\n      responses:\n        '200': { description: ok }\n`
  const file = (path: string, rev: string) => ({ path, text: api(path, rev), content: `${path}-${rev}` })
  const set = (b: string) => ({ files: [file('a.yaml', 'r1'), file('b.yaml', b), file('c.yaml', 'r1')] })

  it('T-16 the history load sends text for the changed file only, the restore sends none', async () => {
    const original = { set: set('r1') }
    const { session, posted } = recordedSession(original)
    made.push(session)
    await session.whenReady()
    const h = fakeHistory({ contents: { v1: { set: set('r0') } } })
    const core = new HistoryMode(session, h.provider)
    const textOf = (n: number) => {
      const req = posted('workspace')[n] as { files?: { path: string; input?: unknown }[] }
      return (req.files ?? []).filter((f) => f.input !== undefined).map((f) => f.path)
    }
    expect(textOf(0)).toEqual(['a.yaml', 'b.yaml', 'c.yaml'])
    await core.open({ version: 'v1' }, entryTarget())
    expect(posted('workspace')).toHaveLength(2)
    expect(textOf(1)).toEqual(['b.yaml'])
    await core.close()
    expect(posted('workspace')).toHaveLength(3)
    expect(textOf(2)).toEqual([])
  })
})

describe('T-45 synchronous throws (D-17)', () => {
  it('T-45 list and read that throw before returning a promise are an error state and a failed open', async () => {
    const unhandled: unknown[] = []
    const on = (e: unknown) => unhandled.push(e)
    process.on('unhandledRejection', on)
    try {
      const provider: HistoryProvider = {
        list() {
          throw new Error('boom list')
        },
        read() {
          throw new Error('boom read')
        },
      }
      const { session, core, changes, target, original } = await start()
      core.setProvider(provider)
      const w = watched(core, target)
      await until(() => w.last()?.status === 'error')
      expect(w.last()!.error).toContain('boom list')
      expect(await core.open({ version: 'v1' }, target)).toBeUndefined()
      expect(changes[changes.length - 1]!.state).toMatchObject({
        status: 'error',
        error: { message: expect.stringContaining('boom read') },
      })
      expect(session.input).toBe(original)
      await tick(50)
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', on)
    }
  })
})

describe('T-46 setProvider clears (D-17)', () => {
  it('T-46 aborts the list and read in flight, the next watch and read use the new provider', async () => {
    const { core, h, target } = await start()
    // v1 cached
    await core.open({ version: 'v1' }, target)
    await core.close()
    h.gate.list = deferred()
    h.gate.readFor.v2 = deferred()
    const w = watched(core, target)
    const p = core.open({ version: 'v2' }, target)
    await until(() => h.calls.list.length === 1 && h.calls.read.length === 2)
    const other = fakeHistory()
    core.setProvider(other.provider)
    expect(h.calls.list[0]!.signal.aborted).toBe(true)
    expect(h.calls.read[1]!.signal.aborted).toBe(true)
    h.gate.list.resolve()
    h.gate.readFor.v2!.resolve()
    expect(await p).toBeUndefined()
    await tick()
    expect(w.seen.some((l) => l.status === 'ready')).toBe(false)
    const w2 = watched(core, target)
    await until(() => w2.last()?.status === 'ready')
    expect(other.calls.list).toHaveLength(1)
    expect(h.calls.list).toHaveLength(1)
    await core.open({ version: 'v1' }, target)
    expect(other.calls.read.map((r) => r.version)).toEqual(['v1'])
  })
})

describe('T-51 a host load during a read (D-16, F3)', () => {
  it('T-51 the read is aborted, open resolves undefined, only the host load runs', async () => {
    const { session, core, h, loadings, target } = await start()
    const slow = deferred()
    h.gate.readFor.v1 = slow
    const p = core.open({ version: 'v1' }, target)
    await until(() => h.calls.read.length === 1)
    const hostInput = petsInput(2)
    const base = loadings.length
    const load = session.load(hostInput)
    expect(h.calls.read[0]!.signal.aborted).toBe(true)
    slow.resolve()
    await load
    expect(await p).toBeUndefined()
    await tick()
    expect(loadings.length).toBe(base + 1)
    expect(session.input).toBe(hostInput)
    expect(has(session, 'POST /pets')).toBe(true)
  })

  it('T-51 an open while a host load is in flight waits and saves the host input as the original', async () => {
    const { session, core, h, target } = await start()
    const hostInput = petsInput(2)
    const load = session.load(hostInput)
    const p = core.open({ version: 'v1' }, target)
    await load
    expect(await p).toBeTruthy()
    expect(core.original).toBe(hostInput)
    expect(session.input).toBe(h.contents.v1)
  })
})
