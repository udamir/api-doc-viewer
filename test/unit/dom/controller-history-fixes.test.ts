// Task 007, phase 2 verify fixes (work/verify-phase2.md): F-01 `absent` follows the reader's navigation in history
// mode (D-15); F-02 `setProvider` / `setHistory` while a version is shown restore the original; F-03 which `load`
// events are history's own and how a host load is told apart (D-16).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { type Controller, type ControllerEvents, createController, implOf } from '../../../src/dom/controller'
import { HistoryMode, type HistoryChange } from '../../../src/session/history'
import { createSession, type Session, type SessionInput } from '../../../src/session/session'
import { deferred, entryTarget, fakeHistory, type FakeHistory, petsInput, until } from '../../helpers/history-provider'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
})

async function sessionOf(input: SessionInput): Promise<Session> {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
function controllerOn(s: Session, h: FakeHistory, entry?: string): Controller {
  const ctl = createController(s, { history: h.provider, ...(entry !== undefined ? { entry } : {}) })
  cleanups.push(() => ctl.destroy())
  return ctl
}

describe('F-01 absent follows navigation in history mode (D-15)', () => {
  it('F-01 an entry the version has is present after navigating to it; one it lacks is absent again', async () => {
    const ctl = controllerOn(await sessionOf(petsInput(3)), fakeHistory(), 'schema Owner')
    expect(await ctl.openHistory({ version: 'v1' })).toBe(true)
    expect(ctl.state().history?.absent).toBe(true)

    const seen: (boolean | undefined)[] = []
    ctl.on('state', (st) => seen.push(st.history?.absent))
    ctl.navigate({ entry: 'GET /pets' })
    expect(ctl.state().history?.absent).toBeFalsy()
    expect(ctl.state().history).toMatchObject({ version: 'v1', status: 'ready' })
    expect(seen[seen.length - 1]).toBeFalsy()

    ctl.navigate({ entry: 'schema Owner' })
    expect(ctl.state().history?.absent).toBe(true)
    expect(seen[seen.length - 1]).toBe(true)
  })

  it('F-01 outside history mode navigation sets no history state', async () => {
    const ctl = controllerOn(await sessionOf(petsInput(3)), fakeHistory(), 'GET /pets')
    ctl.navigate({ entry: 'schema Owner' })
    expect(ctl.state().history).toBeUndefined()
  })
})

describe('F-02 a new provider while a version is shown', () => {
  it('F-02 the core restores the original, then reports that history ended', async () => {
    const original = petsInput(3)
    const s = await sessionOf(original)
    const h = fakeHistory()
    const core = new HistoryMode(s, h.provider)
    cleanups.push(() => core.dispose(false))
    const changes: HistoryChange[] = []
    core.on((c) => changes.push(c))
    expect(await core.open({ version: 'v1' }, entryTarget())).toBeTruthy()
    expect(s.input).toBe(h.contents.v1)

    core.setProvider(fakeHistory().provider)
    await until(() => changes[changes.length - 1]!.state === undefined)
    expect(changes[changes.length - 1]).toEqual({ state: undefined, cause: 'api' })
    expect(s.input).toBe(original)
    expect(s.state).toBe('ready')
    expect(core.original).toBeUndefined()
  })

  it('F-02 controller setHistory in history mode: the original, mode and entry come back; the new provider opens', async () => {
    const original = { before: petsInput(2), after: petsInput(3), labels: ['v2.0.0', 'v3.0.0'] } as SessionInput
    const s = await sessionOf(original)
    const ctl = controllerOn(s, fakeHistory(), 'GET /pets')
    ctl.navigate({ mode: 'before' })
    const saved = ctl.state()
    expect(await ctl.openHistory({ version: 'v1' })).toBe(true)
    const events: ControllerEvents['history'][] = []
    ctl.on('history', (e) => events.push(e))

    const next = fakeHistory()
    ctl.setHistory(next.provider)
    await until(() => ctl.state().history === undefined)
    expect(events).toEqual([{ state: undefined, cause: 'api' }])
    expect(s.input).toBe(original)
    expect(ctl.state()).toEqual(saved)

    expect(await ctl.openHistory({ version: 'v2' })).toBe(true)
    expect(next.calls.read.map((c) => c.version)).toEqual(['v2'])
  })

  it('F-02 controller setHistory(undefined) during a read: the open resolves false and history ends', async () => {
    const original = petsInput(3)
    const s = await sessionOf(original)
    const h = fakeHistory()
    const ctl = controllerOn(s, h, 'GET /pets')
    h.gate.read = deferred()
    const pending = ctl.openHistory({ version: 'v1' })
    await until(() => h.calls.read.length === 1)
    expect(ctl.state().history).toMatchObject({ status: 'loading' })

    ctl.setHistory(undefined)
    h.gate.read.resolve()
    expect(await pending).toBe(false)
    expect(ctl.state().history).toBeUndefined()
    expect(s.input).toBe(original)
  })
})

describe('F-03 history loads and host loads (D-16)', () => {
  it('F-03 every load event of an open and a close is history`s own; a host load ends history before its load event', async () => {
    const s = await sessionOf(petsInput(3))
    const ctl = controllerOn(s, fakeHistory(), 'GET /pets')
    const owns = (g: number) => implOf(ctl).hist.owns(g)
    const log: string[] = []
    ctl.on('load', (info) => log.push(`load:${owns(info.generation) ? 'history' : 'host'}`))
    ctl.on('history', (e) => log.push(`history:${e.state?.status ?? 'end'}:${e.cause}`))

    await ctl.openHistory({ version: 'v1' })
    await ctl.closeHistory()
    expect(log).toEqual(['history:loading:api', 'load:history', 'history:ready:api', 'load:history', 'history:end:api'])

    log.length = 0
    await ctl.openHistory({ version: 'v1' })
    log.length = 0
    await s.load(petsInput(2))
    expect(log).toEqual(['history:end:load', 'load:host'])
    expect(ctl.state().history).toBeUndefined()
  })
})
