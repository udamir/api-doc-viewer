// A worker that fails is replaced: its pending calls get an error, the next request spawns a new worker. Nothing is
// sent after destroy(). The worker is a fake: one that fails at start, then ones that answer with the real handler.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import type { Request, Response } from '../../../src/worker/protocol'

class FakeWorker {
  onmessage: ((e: { data: Response }) => void) | null = null
  onerror: ((e: { message: string; preventDefault: () => void }) => void) | null = null
  onmessageerror: (() => void) | null = null
  terminated = false
  posted: Request[] = []
  constructor(private behaviour: 'fail' | 'work') {
    // a script that does not load fails right after the constructor, before any answer
    if (behaviour === 'fail') setTimeout(() => this.onerror?.({ message: 'worker script failed to load', preventDefault: () => {} }), 0)
  }
  postMessage(req: Request) {
    if (this.terminated) throw new Error('postMessage on a terminated worker')
    this.posted.push(req)
    if (this.behaviour === 'fail') return
    void handler.then(async ({ handle }) => {
      const res = await handle(req, (r) => this.onmessage?.({ data: r }))
      if (!this.terminated) this.onmessage?.({ data: res })
    })
  }
  terminate() {
    this.terminated = true
  }
}

const plan: ('fail' | 'work')[] = []
const spawned: FakeWorker[] = []
vi.mock('../../../src/worker/spawn', () => ({
  defaultWorker: () => {
    const w = new FakeWorker(plan.shift() ?? 'work')
    spawned.push(w)
    return w
  },
}))
const handler = import('../../../src/worker/handle').then((m) => m.createHandler())
const { WorkerClient } = await import('../../../src/worker/client')
const { createSession } = await import('../../../src/session/session')

const doc = {
  openapi: '3.1.0',
  info: { title: 'T', version: '1' },
  paths: { '/a': { get: { responses: { 200: { description: 'OK' } } } } },
}

beforeEach(() => {
  plan.length = 0
  spawned.length = 0
})
afterEach(() => vi.useRealTimers())

describe('worker client: a failed worker is replaced', () => {
  it('the first load fails with the worker error, the second spawns a new worker and succeeds', async () => {
    plan.push('fail')
    const s = createSession(undefined)
    await expect(s.load({ document: doc })).rejects.toMatchObject({ kind: 'worker', message: 'worker script failed to load' })
    expect(spawned).toHaveLength(1)
    expect(spawned[0]!.terminated).toBe(true)
    const info = await s.load({ document: doc })
    expect(info.format).toBe('openapi')
    expect(spawned).toHaveLength(2)
    expect(spawned[1]!.terminated).toBe(false)
    s.destroy()
    expect(spawned[1]!.terminated).toBe(true)
  })

  it('an error inside a running worker fails its pending calls and the next request gets a new worker', async () => {
    const c = new WorkerClient('worker')
    expect((await c.request({ type: 'load', input: { document: doc } } as any)).type).toBe('loaded')
    const w = spawned[0]!
    // a request in flight when the worker dies: it settles with the error, not never
    const pending = c.request({ type: 'load', input: { document: doc } } as any)
    w.onerror!({ message: 'boom', preventDefault: () => {} })
    expect(await pending).toMatchObject({ type: 'error', kind: 'worker', message: 'boom' })
    expect(w.terminated).toBe(true)
    // a late message from the dead worker is ignored
    expect(() => w.onmessage!({ data: { id: 9999, type: 'loaded' } as any })).not.toThrow()
    expect((await c.request({ type: 'load', input: { document: doc } } as any)).type).toBe('loaded')
    expect(spawned).toHaveLength(2)
    c.destroy()
  })

  it('nothing is posted after destroy: requests and streams answer with an error', async () => {
    const c = new WorkerClient('worker')
    await c.request({ type: 'load', input: { document: doc } } as any)
    c.destroy()
    const r = await c.request({ type: 'load', input: { document: doc } } as any)
    expect(r).toMatchObject({ type: 'error', kind: 'worker' })
    const st = c.stream({ type: 'lines' } as any, () => {})
    expect(await st.done).toMatchObject({ type: 'error', kind: 'worker' })
    expect(() => st.cancel()).not.toThrow()
    expect(spawned).toHaveLength(1)
    expect(spawned[0]!.posted).toHaveLength(1)
  })

  it('a worker that cannot be constructed: an error now, a retry on the next request', async () => {
    const c = new WorkerClient('worker')
    const mod = await import('../../../src/worker/spawn')
    const spy = vi.spyOn(mod, 'defaultWorker').mockImplementationOnce(() => {
      throw new Error('cross-origin worker')
    })
    expect(await c.request({ type: 'load', input: { document: doc } } as any)).toMatchObject({
      type: 'error',
      message: 'cross-origin worker',
    })
    spy.mockRestore()
    expect((await c.request({ type: 'load', input: { document: doc } } as any)).type).toBe('loaded')
    c.destroy()
  })
})

describe('worker client: messages and cancels', () => {
  it('a message that cannot be read drops the worker: pending calls fail, the next request gets a new worker', async () => {
    const c = new WorkerClient('worker')
    await c.request({ type: 'load', input: { document: doc } } as any)
    const w = spawned[0]!
    const pending = c.request({ type: 'load', input: { document: doc } } as any)
    w.onmessageerror!()
    expect(await pending).toMatchObject({ type: 'error', kind: 'worker', message: 'a worker message could not be read' })
    expect(w.terminated).toBe(true)
    expect((await c.request({ type: 'load', input: { document: doc } } as any)).type).toBe('loaded')
    expect(spawned).toHaveLength(2)
    c.destroy()
  })

  it('a message without a request id is ignored', async () => {
    const c = new WorkerClient('worker')
    await c.request({ type: 'load', input: { document: doc } } as any)
    const w = spawned[0]!
    expect(() => w.onmessage!({ data: { type: 'loaded' } as any })).not.toThrow()
    expect(() => w.onmessage!({ data: null as any })).not.toThrow()
    expect((await c.request({ type: 'load', input: { document: doc } } as any)).type).toBe('loaded')
    c.destroy()
  })

  it('a request that already answered is not cancelled: no cancel is posted', async () => {
    const c = new WorkerClient('worker')
    await c.request({ type: 'load', input: { document: doc } } as any)
    const w = spawned[0]!
    const q = c.cancellable({ type: 'search', query: { text: 'a' }, docs: ['after'] } as any)
    await q.done
    q.cancel()
    const st = c.stream({ type: 'lines', doc: 'after', entry: 'GET /a', variant: 'docs' } as any, () => {})
    await st.done
    st.cancel()
    expect(w.posted.filter((r) => r.type === 'cancel')).toHaveLength(0)
    c.destroy()
  })
})
