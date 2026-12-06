import type { ErrorResponse, LinesChunk, LinesDone, Request, Response, ResponseOf } from './protocol'
import { spawnWorker } from './spawn'
import type { Handler } from './handle'

type Pending = { resolve: (r: Response) => void; chunk?: (c: LinesChunk) => void }
type PageHandler = Handler

/** request ids are unique on the page: page-mode clients share the cancel set of the lines loop */
let seq = 0
type Body = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

/**
 * Request/response over the worker. Each call gets an id and resolves with the answer to its request type or an error;
 * it always settles: a worker crash, an unreadable message or `destroy()` answer the pending calls with an error.
 * With `mode: 'page'` (a session's `worker: false`) the same handler runs on the page, a lines stream cut in short
 * chunks with a task break between them; each page-mode client has a handler of its own (its own documents).
 */
export class WorkerClient {
  private worker?: Worker
  private pending = new Map<number, Pending>()
  private page?: Promise<PageHandler>
  /** page mode: loads and comparisons one after another, as the worker's queue runs them (the last one wins) */
  private loads: Promise<unknown> = Promise.resolve()
  private destroyed = false

  constructor(private mode: 'worker' | 'page' = 'worker') {}

  /** the page-mode handler, made on the first request */
  private pageHandler(): Promise<PageHandler> {
    this.page ??= import('./handle').then((m) => m.createHandler())
    return this.page
  }

  /** answer every pending call with a worker error */
  private failAll(message: string) {
    for (const [id, p] of this.pending) p.resolve({ id, type: 'error', kind: 'worker', message })
    this.pending.clear()
  }

  /**
   * The worker, spawned on first use. A worker that fails (it could not start: a script that does not load, a
   * cross-origin URL; or an uncaught error inside it) is terminated and dropped: its pending calls get an error and
   * the next request spawns a new one.
   */
  private ensure(): Worker {
    if (this.destroyed) throw new Error('the session was destroyed')
    if (!this.worker) {
      const w = spawnWorker()
      this.worker = w
      w.onmessage = (e: MessageEvent<Response>) => {
        if (this.worker !== w) return
        const p = this.pending.get(e.data.id)
        // a streamed request: chunks first, the request stays pending until its last answer
        if (e.data.type === 'linesChunk') {
          p?.chunk?.(e.data)
          return
        }
        this.pending.delete(e.data.id)
        p?.resolve(e.data)
      }
      w.onmessageerror = () => {
        if (this.worker === w) this.failAll('a worker message could not be read')
      }
      w.onerror = (e) => {
        if (this.worker !== w) return
        e.preventDefault?.()
        this.worker = undefined
        w.terminate()
        this.failAll(e.message || 'worker failed')
      }
    }
    return this.worker
  }

  async request<B extends Body>(body: B, onId?: (id: number) => void): Promise<ResponseOf[B['type']] | ErrorResponse> {
    const id = ++seq
    onId?.(id)
    const req = { ...body, id } as Request
    if (this.destroyed) return { id, type: 'error', kind: 'worker', message: 'the session was destroyed' }
    if (this.mode === 'page') {
      const { handle } = await this.pageHandler()
      if (req.type !== 'load' && req.type !== 'compare' && req.type !== 'workspace')
        return (await handle(req, undefined, { page: true })) as ResponseOf[B['type']] | ErrorResponse
      const run = this.loads.then(() => handle(req, undefined, { page: true }))
      this.loads = run.catch(() => undefined)
      return (await run) as ResponseOf[B['type']] | ErrorResponse
    }
    return new Promise((resolve) => {
      this.pending.set(id, { resolve: resolve as (r: Response) => void })
      try {
        this.ensure().postMessage(req)
      } catch (e) {
        this.pending.delete(id)
        resolve({ id, type: 'error', kind: 'worker', message: String((e as Error)?.message ?? e) })
      }
    })
  }

  /**
   * A streamed lines request: `onChunk` gets each chunk as it arrives (buffers transferred), the promise the end.
   * `cancel()` stops the stream between chunks (the worker reads it at once, not behind the stream) and no more chunks
   * reach `onChunk`.
   */
  stream(
    body: Omit<Extract<Request, { type: 'lines' }>, 'id'>,
    onChunk: (c: LinesChunk) => void,
  ): { id: number; done: Promise<LinesDone | ErrorResponse>; cancel: () => void } {
    const id = ++seq
    const req = { ...body, id } as Request
    let stop = false
    if (this.destroyed)
      return { id, done: Promise.resolve({ id, type: 'error', kind: 'worker', message: 'the session was destroyed' }), cancel: () => {} }
    if (this.mode === 'page') {
      const done = this.pageHandler().then(({ handle }) =>
        handle(
          req,
          (r) => {
            if (!stop && r.type === 'linesChunk') onChunk(r)
          },
          { page: true },
        ),
      ) as Promise<LinesDone | ErrorResponse>
      const cancel = () => {
        if (stop) return
        stop = true
        void import('./lines').then(({ cancelled }) => cancelled.add(id))
      }
      return { id, done, cancel }
    }
    const done = new Promise<LinesDone | ErrorResponse>((resolve) => {
      this.pending.set(id, { resolve: resolve as (r: Response) => void, chunk: onChunk })
      try {
        this.ensure().postMessage(req)
      } catch (e) {
        this.pending.delete(id)
        resolve({ id, type: 'error', kind: 'worker', message: String((e as Error)?.message ?? e) })
      }
    })
    const cancel = () => {
      if (stop) return
      stop = true
      const p = this.pending.get(id)
      if (p) p.chunk = undefined
      try {
        this.worker?.postMessage({ id: ++seq, type: 'cancel', target: id } satisfies Request)
      } catch {
        /* the worker is gone */
      }
    }
    return { id, done, cancel }
  }

  /**
   * A request that can be stopped (a search): `cancel()` sends a cancel the worker reads at once (the request then
   * answers with what it has, `cancelled`), and its answer is dropped
   */
  cancellable<B extends Body>(body: B): { done: Promise<ResponseOf[B['type']] | ErrorResponse>; cancel: () => void } {
    let stop = false
    let id = 0
    const done = (async () => {
      const r = this.request(body, (i) => (id = i))
      const res = await r
      return stop ? ({ id, type: 'error', kind: 'lines', message: 'cancelled' } as ErrorResponse) : res
    })()
    const cancel = () => {
      if (stop) return
      stop = true
      if (this.mode === 'page') void import('./lines').then(({ cancelled }) => cancelled.add(id))
      else
        try {
          this.worker?.postMessage({ id: ++seq, type: 'cancel', target: id } satisfies Request)
        } catch {
          /* the worker is gone */
        }
    }
    return { done, cancel }
  }

  destroy(): void {
    this.destroyed = true
    this.worker?.terminate()
    this.worker = undefined
    this.page = undefined
    this.failAll('the session was destroyed')
  }
}
