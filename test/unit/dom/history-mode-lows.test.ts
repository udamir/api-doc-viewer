// Task 007, phase 2: tests for the Lows of the phase 1 verification (work/verify-phase1.md) on the headless core
// (src/session/history.ts `HistoryMode`): F-03 a failed `more` and `retry`, the 20-list trim; F-01 the trim keeps a
// list just watched; F-04 `setProvider` during an open reports its end.
//
// Assumption for F-04 (the report is not specified further): the end of a stopped open is reported as history ended,
// `{ state: undefined, cause: 'api' }`, so the last reported state is no longer `loading`.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { HistoryMode, type HistoryChange, type HistoryList, type HistoryTarget } from '../../../src/session/history'
import { createSession, type Session } from '../../../src/session/session'
import { deferred, entryTarget, fakeHistory, manyVersions, petsInput, tick, until } from '../../helpers/history-provider'

const made: Session[] = []
afterEach(() => {
  for (const s of made.splice(0)) s.destroy()
})
async function start(h = fakeHistory()) {
  const session = createSession(petsInput(3), { worker: false })
  made.push(session)
  await session.whenReady()
  const core = new HistoryMode(session, h.provider)
  return { session, core, h }
}
function watched(core: HistoryMode, target: HistoryTarget) {
  const seen: HistoryList[] = []
  const stop = core.watch(target, (l) => seen.push(l))
  return { seen, stop, last: () => seen[seen.length - 1]! }
}
const target = (i: number) => entryTarget(`E${i}`, `/paths/~1e${i}/get`)

describe('F-03 a failed more, then retry', () => {
  it('F-03 the first page stays, status stays ready with the error, retry asks for that page again and clears it', async () => {
    const h = fakeHistory({ versions: manyVersions(70) })
    const { core } = await start(h)
    const t = target(0)
    const w = watched(core, t)
    await until(() => w.last().status === 'ready')
    const real = h.impl.list
    let fail = true
    h.impl.list = (ctx) => {
      if (ctx.cursor !== undefined && fail) throw new Error('page gone')
      return real(ctx)
    }
    core.more(t)
    await until(() => w.last().error !== undefined)
    expect(w.last()).toMatchObject({ status: 'ready', error: expect.stringContaining('page gone') })
    expect(w.last().versions).toHaveLength(30)
    expect(w.last().more).toBeUndefined()
    expect(w.last().next).toBeDefined()

    fail = false
    core.retry(t)
    await until(() => w.last().versions.length === 60)
    expect(w.last().error).toBeUndefined()
    expect(w.last().more).toBeUndefined()
    expect(h.calls.list.map((c) => c.cursor)).toEqual([undefined, '30', '30'])
  })
})

describe('F-03 the 20-list trim', () => {
  it('F-03 the 21st list evicts the oldest one nobody watches; a list watched is kept', async () => {
    const h = fakeHistory()
    const { core } = await start(h)
    const stops: (() => void)[] = []
    for (let i = 0; i < 20; i++) {
      const w = watched(core, target(i))
      await until(() => w.last().status === 'ready')
      stops.push(w.stop)
    }
    expect(h.calls.list).toHaveLength(20)
    // list 0 is unwatched (the oldest candidate), list 1 stays watched
    stops[0]!()
    const w20 = watched(core, target(20))
    await until(() => w20.last().status === 'ready')
    expect(h.calls.list).toHaveLength(21)
    // list 1 (watched) is still there: no new call; list 0 was evicted: a new call
    const w1 = watched(core, target(1))
    expect(w1.last().status).toBe('ready')
    expect(h.calls.list).toHaveLength(21)
    const w0 = watched(core, target(0))
    expect(w0.last().status).toBe('loading')
    await until(() => w0.last().status === 'ready')
    expect(h.calls.list).toHaveLength(22)
  })
})

describe('F-01 the trim does not evict a list just watched', () => {
  it('F-01 with 20 lists watched, the 21st still pages (more) and retries', async () => {
    const h = fakeHistory({ versions: manyVersions(70) })
    const { core } = await start(h)
    for (let i = 0; i < 20; i++) {
      const w = watched(core, target(i))
      await until(() => w.last().status === 'ready')
    }
    const t = target(20)
    const w = watched(core, t)
    await until(() => w.last().status === 'ready')
    core.more(t)
    await until(() => w.last().versions.length === 60)
    expect(h.calls.list.filter((c) => c.target.address === t.address).map((c) => c.cursor)).toEqual([undefined, '30'])

    // and a failed first page of it can be retried
    const t2 = target(21)
    const real = h.impl.list
    let fail = true
    h.impl.list = (ctx) => {
      if (fail && ctx.target.address === t2.address) throw new Error('down')
      return real(ctx)
    }
    const w2 = watched(core, t2)
    await until(() => w2.last().status === 'error')
    fail = false
    core.retry(t2)
    await until(() => w2.last().status === 'ready')
  })
})

describe('F-04 setProvider during an open', () => {
  it('F-04 the open ends undefined and the core reports that history ended, not a stuck loading', async () => {
    const h = fakeHistory()
    const { core } = await start(h)
    const changes: HistoryChange[] = []
    core.on((c) => changes.push(c))
    const gate = deferred()
    h.gate.read = gate
    const pending = core.open({ version: 'v1' }, target(0))
    await until(() => h.calls.read.length === 1)
    expect(changes[changes.length - 1]!.state).toMatchObject({ status: 'loading' })

    core.setProvider(fakeHistory().provider)
    gate.resolve()
    expect(await pending).toBeUndefined()
    await tick()
    expect(changes[changes.length - 1]).toEqual({ state: undefined, cause: 'api' })
    expect(core.original).toBeUndefined()
  })
})
