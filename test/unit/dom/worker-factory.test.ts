// Where a session runs its requests (src/worker/client.ts, src/worker/factory.ts): a host's worker factory, the
// factory set for every session (setWorkerFactory), and 'auto', which falls back to the page when the worker cannot
// start (and says so once with a `notice`). The fake workers answer with the page handler, as the real one would.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createSession, type Session } from '../../../src/session/session'
import { createViewer } from '../../../src/dom/viewer'
import { setWorkerFactory } from '../../../src/worker/factory'
import { createHandler } from '../../../src/worker/handle'
import type { Request, Response } from '../../../src/worker/protocol'

const doc = {
  openapi: '3.1.0',
  info: { title: 'T', version: '1' },
  paths: { '/a': { get: { responses: { 200: { description: 'ok' } } } } },
}

/** a worker that runs the page handler and posts its answers, after a `ready` first message */
class FakeWorker {
  onmessage: ((e: MessageEvent<Response>) => void) | null = null
  onmessageerror: (() => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  posted: Request[] = []
  terminated = false
  private h = createHandler()
  constructor(readonly fails = false) {
    setTimeout(() => {
      if (this.fails) this.onerror?.({ message: 'cannot load', preventDefault() {} } as ErrorEvent)
      else this.onmessage?.({ data: { id: 0, type: 'ready' } } as MessageEvent<Response>)
    }, 0)
  }
  postMessage(req: Request) {
    this.posted.push(req)
    void this.h
      .handle(req, (r) => this.onmessage?.({ data: r } as MessageEvent<Response>), { page: true })
      .then((r) => this.onmessage?.({ data: r } as MessageEvent<Response>))
  }
  terminate() {
    this.terminated = true
  }
  addEventListener() {}
}

/** a fake worker, kept in `made` */
const make = (made: FakeWorker[], fails = false): Worker => {
  const w = new FakeWorker(fails)
  made.push(w)
  return w as unknown as Worker
}

const sessions: Session[] = []
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
  setWorkerFactory(undefined)
})

describe('worker factory', () => {
  it("a session's factory makes its worker, once; requests go to it", async () => {
    const made: FakeWorker[] = []
    const s = createSession(undefined, { worker: () => make(made) })
    sessions.push(s)
    const info = await s.load({ document: doc })
    expect(info.format).toBe('openapi')
    await s.entryInfo('GET /a')
    expect(made).toHaveLength(1)
    expect(made[0]!.posted.map((r) => r.type)).toEqual(['load', 'entryInfo'])
  })

  it('setWorkerFactory: the factory of every session made without its own (a viewer without `worker`)', async () => {
    const made: FakeWorker[] = []
    setWorkerFactory(() => make(made))
    const el = document.createElement('div')
    document.body.append(el)
    const v = createViewer(el, { source: { document: doc }, routing: 'none' })
    await v.session.whenReady()
    expect(made).toHaveLength(1)
    v.destroy()
    el.remove()
  })

  it("'auto': a worker that fails before its first message → the page runs the requests, one notice", async () => {
    const made: FakeWorker[] = []
    const s = createSession(undefined, { worker: 'auto' })
    sessions.push(s)
    setWorkerFactory(() => make(made, true))
    const notices: string[] = []
    s.on('notice', (n) => notices.push(n.kind))
    const info = await s.load({ document: doc })
    expect(info.format).toBe('openapi')
    await s.entryInfo('GET /a')
    expect(made).toHaveLength(1)
    expect(made[0]!.terminated).toBe(true)
    expect(made[0]!.posted).toEqual([])
    expect(notices).toEqual(['worker-fallback'])
  })

  it("'auto': a constructor that throws → the page, one notice", async () => {
    const s = createSession(undefined, { worker: 'auto' })
    sessions.push(s)
    setWorkerFactory(() => {
      throw new Error('SecurityError')
    })
    const notices: string[] = []
    s.on('notice', (n) => notices.push(n.message))
    expect((await s.load({ document: doc })).format).toBe('openapi')
    expect(notices).toHaveLength(1)
    expect(notices[0]).toContain('SecurityError')
  })

  it("'auto': a worker that starts is used; no notice", async () => {
    const made: FakeWorker[] = []
    setWorkerFactory(() => make(made))
    const s = createSession(undefined, { worker: 'auto' })
    sessions.push(s)
    const notices: unknown[] = []
    s.on('notice', (n) => notices.push(n))
    await s.load({ document: doc })
    expect(made[0]!.posted.map((r) => r.type)).toEqual(['load'])
    expect(notices).toEqual([])
  })

  it('worker: false makes no worker', async () => {
    let made = 0
    setWorkerFactory(() => {
      made++
      return new FakeWorker() as unknown as Worker
    })
    const s = createSession(undefined, { worker: false })
    sessions.push(s)
    await s.load({ document: doc })
    expect(made).toBe(0)
  })
})
