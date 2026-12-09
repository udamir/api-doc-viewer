// The viewer's router (src/dom/viewer/routing.ts): a host adapter reads where each load starts and is told every move
// with 'push' (the route changed) or 'replace'; routing 'none' starts at `initial` without drawing the overview first
// and listens to nothing; the navigate event says what moved the viewer (the reader, the host's navigate(), a load).
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createViewer, type ViewerEvents } from '../../../src/dom/viewer'
import { hashAdapter, type RouteAdapter, type ViewerRoute } from '../../../src/dom/viewer/routing'
import { createSession } from '../../../src/session/session'
import { host } from '../../helpers/geometry'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const op = (summary: string) => ({ summary, responses: { '200': { description: 'ok' } } })
const doc = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: { '/pets': { get: op('List pets') }, '/stores': { get: op('List stores') } },
}

async function viewer(o: Parameters<typeof createViewer>[1]) {
  const session = createSession(undefined, { worker: false })
  cleanups.push(() => session.destroy())
  const el = host()
  el.style.height = '600px'
  const events: ViewerEvents['navigate'][] = []
  const v = createViewer(el, { session, ...o })
  cleanups.push(() => v.destroy())
  v.on('navigate', (e) => events.push(e))
  return { v, el, session, events }
}

describe('routing', () => {
  it("'none' + initial: the first load opens the entry, the overview is never drawn; no popstate listener", async () => {
    const add = vi.spyOn(window, 'addEventListener')
    const { v, el, session, events } = await viewer({ routing: 'none', initial: { entry: 'GET /stores' } })
    // the overview's head would be drawn into .av-ov-head: watch for it
    let overviewDrawn = false
    const mo = new MutationObserver(() => {
      if (el.querySelector('.av-ov-head, .av-ovt-row')) overviewDrawn = true
    })
    mo.observe(el, { subtree: true, childList: true })
    await session.load({ document: doc })
    await until(() => events.length > 0)
    mo.disconnect()
    expect(v.state().entry).toBe('GET /stores')
    expect(overviewDrawn).toBe(false)
    expect(events[0]).toMatchObject({ entry: 'GET /stores', cause: 'load', how: 'replace' })
    expect(add.mock.calls.some(([t]) => String(t) === 'popstate')).toBe(false)
    // a reload keeps what is open
    await session.load({ document: doc })
    await until(() => events.length > 1)
    expect(v.state().entry).toBe('GET /stores')
  })

  it("an adapter: read() on every load, write() with 'push' for moves and 'replace' for loads; cause per mover", async () => {
    const written: [ViewerRoute, string][] = []
    let start: ViewerRoute = { entry: 'GET /pets' }
    let listener: ((r: ViewerRoute) => void) | undefined
    const adapter: RouteAdapter = {
      read: vi.fn(() => start),
      write: (r, how) => written.push([r, how]),
      listen: (cb) => {
        listener = cb
        return () => (listener = undefined)
      },
    }
    const { v, session, events } = await viewer({ routing: adapter })
    await session.load({ document: doc })
    await until(() => events.length > 0)
    expect(adapter.read).toHaveBeenCalledTimes(1)
    expect(v.state().entry).toBe('GET /pets')
    expect(written).toEqual([[{ entry: 'GET /pets' }, 'replace']])
    // the host's navigate(): cause 'api', a push
    v.navigate({ entry: 'GET /stores' })
    expect(events.at(-1)).toMatchObject({ entry: 'GET /stores', cause: 'api', how: 'push' })
    expect(written.at(-1)).toEqual([{ entry: 'GET /stores' }, 'push'])
    // the reader (through the controller): cause 'user'
    v.controller.navigate({ entry: 'GET /pets' })
    expect(events.at(-1)).toMatchObject({ entry: 'GET /pets', cause: 'user', how: 'push' })
    // an in-view change that keeps the route: replace
    v.setPane('stacked')
    expect(events.at(-1)).toMatchObject({ how: 'replace', cause: 'user' })
    // a history move from the host's router: opened, not written back
    const n = written.length
    listener!({ entry: 'GET /stores' })
    expect(v.state().entry).toBe('GET /stores')
    expect(written).toHaveLength(n)
    // a reload starts where read() says
    start = {}
    await session.load({ document: doc })
    await until(() => (adapter.read as ReturnType<typeof vi.fn>).mock.calls.length === 2 && v.state().entry === undefined)
    expect(written.at(-1)).toEqual([{}, 'replace'])
    v.destroy()
    expect(listener).toBeUndefined()
  })
})

describe('hash routing and the history entry', () => {
  it("a replace keeps the entry's state (a host router's data); a push starts a new entry", () => {
    history.replaceState({ host: 'router data' }, '', '#')
    const a = hashAdapter()
    a.write({ entry: 'GET /a' }, 'replace')
    expect(location.hash).toContain('entry=')
    expect(history.state).toEqual({ host: 'router data' })
    a.write({ entry: 'GET /b' }, 'push')
    expect(history.state).toBeNull()
  })
})
