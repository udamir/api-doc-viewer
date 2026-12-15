// Task 007, phase 2: history on the controller (src/dom/controller.ts): the `history` option, `openHistory`,
// `closeHistory`, `state().history`, the `history` event, and the history / restore adopts (T-17 to T-20, T-44, T-48,
// T-59). The headless core is in history-mode.test.ts.
//
// Assumptions the design leaves open: the controller's history option is `ControllerOptions.history`; `implOf(ctl)
// .historyHost` exposes `watch` and `target()` (D-29); an `openHistory` call from the API reports cause 'api'.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { type Controller, createController, implOf } from '../../../src/dom/controller'
import { createSession, type Session, type SessionInput } from '../../../src/session/session'
import { fakeHistory, type FakeHistory, fixtureText, petsInput, until } from '../../helpers/history-provider'

const cleanups: (() => void)[] = []
afterEach(() => {
  vi.unstubAllGlobals()
  for (const f of cleanups.splice(0).reverse()) f()
})

const BAD = { text: 'openapi: [unclosed', name: 'bad.yaml' }

async function sessionOf(input: SessionInput | undefined): Promise<Session> {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  if (input !== undefined) await s.whenReady()
  return s
}
function controllerOn(s: Session, h: FakeHistory, o: { entry?: string; mode?: 'diff' | 'before' | 'after' } = {}): Controller {
  const ctl = createController(s, { history: h.provider, ...o } as never)
  cleanups.push(() => ctl.destroy())
  return ctl
}
/** the history state the controller shows (typed loosely until the phase's types land) */
const hist = (ctl: Controller) => (ctl.state() as { history?: Record<string, unknown> }).history
type HistoryEvent = { state: Record<string, unknown> | undefined; cause: string }
const historyEvents = (ctl: Controller) => {
  const seen: HistoryEvent[] = []
  ;(ctl as unknown as { on(e: string, cb: (x: HistoryEvent) => void): () => void }).on('history', (e) => seen.push(e))
  return seen
}
const api = (ctl: Controller) =>
  ctl as unknown as {
    openHistory(r: { version?: string; from?: string }): Promise<boolean>
    closeHistory(): Promise<void>
    setHistory(h: unknown): void
  }
const comparison = (labels?: [string, string]): SessionInput =>
  ({ before: petsInput(2), after: petsInput(3), ...(labels ? { labels } : {}) }) as SessionInput
const loadings = (s: Session) => {
  const seen: number[] = []
  s.on('loading', (e) => seen.push(e.generation))
  return seen
}

describe('T-17 enter and restore state (D-14)', () => {
  it('T-17 history shows the version in mode after with the entry kept; closing restores mode, entry, filters, layout and opened rows', async () => {
    const h = fakeHistory()
    const s = await sessionOf(comparison(['v2.0.0', 'v3.0.0']))
    const ctl = controllerOn(s, h, { entry: 'schema Pet', mode: 'before' })
    ctl.setFilters(['breaking', 'risky'])
    ctl.setLayout('inline')
    ctl.setShowUnchanged(true)
    implOf(ctl).opened('schema Pet').add('row-a')
    const saved = ctl.state()
    expect(saved).toMatchObject({ mode: 'before', entry: 'schema Pet' })

    expect(await api(ctl).openHistory({ version: 'v1' })).toBe(true)
    expect(hist(ctl)).toMatchObject({ mode: 'view', version: 'v1', status: 'ready' })
    expect(ctl.state()).toMatchObject({ mode: 'after', entry: 'schema Pet' })
    expect(s.input).toBe(h.contents.v1)

    await api(ctl).closeHistory()
    expect(hist(ctl)).toBeUndefined()
    expect(ctl.state()).toEqual(saved)
    expect(ctl.state()).toMatchObject({
      mode: 'before',
      entry: 'schema Pet',
      layout: 'inline',
      filters: ['breaking', 'risky'],
      showUnchanged: true,
    })
    expect(implOf(ctl).opened('schema Pet').has('row-a')).toBe(true)
    expect(ctl.info?.diff).toBe(true)
  })
})

describe('T-18 absent entry (D-15)', () => {
  it('T-18 an entry in neither version is absent and kept, in View and in Diff of two past versions', async () => {
    const h = fakeHistory()
    const ctl = controllerOn(await sessionOf(petsInput(3)), h, { entry: 'schema Owner' })
    expect(ctl.state().entry).toBe('schema Owner')
    await api(ctl).openHistory({ version: 'v1' })
    expect(hist(ctl)).toMatchObject({ absent: true })
    expect(ctl.state().entry).toBe('schema Owner')
    await api(ctl).openHistory({ from: 'v1', version: 'v2' })
    expect(hist(ctl)).toMatchObject({ mode: 'diff', from: 'v1', version: 'v2', absent: true })
    expect(ctl.state()).toMatchObject({ mode: 'diff', entry: 'schema Owner' })
  })

  it('T-18 an entry the versions compare as added is present', async () => {
    const h = fakeHistory()
    const ctl = controllerOn(await sessionOf(petsInput(3)), h, { entry: 'POST /pets' })
    await api(ctl).openHistory({ from: 'v1', version: 'v2' })
    expect(hist(ctl)).toMatchObject({ mode: 'diff', status: 'ready' })
    expect(hist(ctl)?.absent).toBeFalsy()
    expect(ctl.state()).toMatchObject({ mode: 'diff', entry: 'POST /pets' })
  })
})

describe('T-19 Changes original (Q-04)', () => {
  it('T-19 Diff of a past version with a comparison compares it with the after side; closing brings the comparison back', async () => {
    const h = fakeHistory()
    const original = comparison(['v2.0.0', 'v3.0.0']) as { before: unknown; after: unknown }
    const s = await sessionOf(original as SessionInput)
    const ctl = controllerOn(s, h, { entry: 'GET /pets' })
    expect(ctl.state().mode).toBe('diff')
    expect(await api(ctl).openHistory({ from: 'v1' })).toBe(true)
    expect(hist(ctl)).toMatchObject({ mode: 'diff', from: 'v1', changes: true })
    const input = s.input as { before: unknown; after: unknown }
    expect(input.before).toBe(h.contents.v1)
    expect(input.after).toBe(original.after)
    expect(ctl.info?.labels[0]).toBe('v1.0.0')

    await api(ctl).closeHistory()
    expect(s.input).toBe(original)
    expect(ctl.info?.diff).toBe(true)
    expect(ctl.info?.labels).toEqual(['v2.0.0', 'v3.0.0'])
    expect(ctl.state().mode).toBe('diff')
    expect(hist(ctl)).toBeUndefined()
  })

  it('T-19 one document as the original is not a changes state', async () => {
    const ctl = controllerOn(await sessionOf(petsInput(3)), fakeHistory())
    await api(ctl).openHistory({ version: 'v1' })
    expect(hist(ctl)?.changes).toBeFalsy()
  })
})

describe('T-20 events', () => {
  it('T-20 history: loading, ready, loading, error, undefined, each with cause api; state.history mirrors them', async () => {
    const h = fakeHistory()
    const ctl = controllerOn(await sessionOf(petsInput(3)), h, { entry: 'GET /pets' })
    const events = historyEvents(ctl)
    const mirrored: unknown[] = []
    ctl.on('state', (st) => {
      const x = (st as { history?: { status: string } }).history
      const last = mirrored[mirrored.length - 1]
      const now = x ? x.status : undefined
      if (now !== last || mirrored.length === 0) mirrored.push(now)
    })
    await api(ctl).openHistory({ version: 'v1' })
    h.impl.read = (ctx) => {
      if (ctx.version === 'v2') throw new Error('gone')
      return h.contents[ctx.version]!
    }
    expect(await api(ctl).openHistory({ version: 'v2' })).toBe(false)
    expect(hist(ctl)).toMatchObject({ status: 'error', error: { message: expect.stringContaining('gone') } })
    await api(ctl).closeHistory()

    expect(events.map((e) => e.state?.status)).toEqual(['loading', 'ready', 'loading', 'error', undefined])
    expect(events.map((e) => e.cause)).toEqual(['api', 'api', 'api', 'api', 'api'])
    expect(events[0]!.state).toMatchObject({ mode: 'view', version: 'v1' })
    expect(events[2]!.state).toMatchObject({ mode: 'view', version: 'v2' })
    expect(mirrored).toEqual(['loading', 'ready', 'loading', 'error', undefined])
    expect(hist(ctl)).toBeUndefined()
  })
})

describe('T-44 restore fails (D-22)', () => {
  it('T-44 the original from a url that fails on the restore: the history ends, the session reports the error', async () => {
    const body = fixtureText(3)
    let ok = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!ok) throw new Error('network down')
        return new Response(body, { status: 200 })
      }),
    )
    const s = await sessionOf({ url: 'http://example.test/pets.yaml' } as SessionInput)
    const ctl = controllerOn(s, fakeHistory(), { entry: 'GET /pets' })
    const events = historyEvents(ctl)
    const errors: unknown[] = []
    s.on('error', (e) => errors.push(e))
    expect(await api(ctl).openHistory({ version: 'v1' })).toBe(true)
    expect(hist(ctl)).toMatchObject({ status: 'ready' })

    ok = false
    await api(ctl).closeHistory()
    expect(hist(ctl)).toBeUndefined()
    expect(errors).toHaveLength(1)
    expect(s.state).toBe('error')
    expect(events[events.length - 1]).toMatchObject({ state: undefined })
  })
})

describe('T-48 no-op and current routes', () => {
  it('T-48 the route already shown is a no-op: true, no read, no load', async () => {
    const h = fakeHistory()
    const s = await sessionOf(petsInput(3))
    const ctl = controllerOn(s, h, { entry: 'GET /pets' })
    await api(ctl).openHistory({ version: 'v1' })
    const reads = h.calls.read.length
    const seen = loadings(s)
    const events = historyEvents(ctl)
    expect(await api(ctl).openHistory({ version: 'v1' })).toBe(true)
    expect(h.calls.read).toHaveLength(reads)
    expect(seen).toHaveLength(0)
    expect(events).toHaveLength(0)
    expect(hist(ctl)).toMatchObject({ version: 'v1', status: 'ready' })
  })

  it('T-48 View of the version marked current is the exit; outside history it does nothing', async () => {
    const h = fakeHistory()
    const original = petsInput(3)
    const s = await sessionOf(original)
    const ctl = controllerOn(s, h, { entry: 'GET /pets' })
    const host = (
      implOf(ctl) as unknown as { historyHost: { watch(t: unknown, cb: (l: { status: string }) => void): () => void; target(): unknown } }
    ).historyHost
    let status = ''
    const stop = host.watch(host.target(), (l) => (status = l.status))
    cleanups.push(stop)
    await until(() => status === 'ready')

    const seen = loadings(s)
    await api(ctl).openHistory({ version: 'v3' })
    expect(seen).toHaveLength(0)
    expect(hist(ctl)).toBeUndefined()
    expect(h.calls.read).toHaveLength(0)

    await api(ctl).openHistory({ version: 'v1' })
    expect(hist(ctl)).toMatchObject({ version: 'v1' })
    await api(ctl).openHistory({ version: 'v3' })
    expect(hist(ctl)).toBeUndefined()
    expect(s.input).toBe(original)
  })
})

describe('T-59 session states for openHistory (D-16, N1)', () => {
  it('T-59 a session never loaded, a destroyed one and one whose first load failed resolve false with no read', async () => {
    const h = fakeHistory()
    // never loaded
    const empty = await sessionOf(undefined)
    expect(await api(controllerOn(empty, h)).openHistory({ version: 'v1' })).toBe(false)
    // destroyed
    const gone = await sessionOf(petsInput(3))
    const goneCtl = controllerOn(gone, h)
    gone.destroy()
    expect(await api(goneCtl).openHistory({ version: 'v1' })).toBe(false)
    // first load failed
    const bad = await sessionOf(undefined)
    await bad.load(BAD).catch(() => undefined)
    expect(bad.state).toBe('error')
    expect(await api(controllerOn(bad, h)).openHistory({ version: 'v1' })).toBe(false)
    expect(h.calls.read).toHaveLength(0)
  })

  it('T-59 a failed host reload after a loaded document counts as ready: shows v1 and the exit restores the loaded input', async () => {
    const h = fakeHistory()
    const original = petsInput(3)
    const s = await sessionOf(original)
    const ctl = controllerOn(s, h, { entry: 'GET /pets' })
    await s.load(BAD).catch(() => undefined)
    expect(s.state).toBe('error')
    expect(s.info).toBeTruthy()

    expect(await api(ctl).openHistory({ version: 'v1' })).toBe(true)
    expect(s.input).toBe(h.contents.v1)
    expect(hist(ctl)).toMatchObject({ status: 'ready', version: 'v1' })
    await api(ctl).closeHistory()
    expect(s.input).toBe(original)
    expect(hist(ctl)).toBeUndefined()
  })
})
