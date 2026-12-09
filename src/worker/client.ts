import { messageOf } from '../core/errors'
import type { ErrorResponse, LinesChunk, LinesDone, ReadAnswer, ReadAsk, Request, Response, ResponseOf } from './protocol'
import { spawnWorker, type WorkerFactory } from './factory'
import type { Handler } from './handle'

type Pending = { resolve: (r: Response) => void; chunk?: (c: LinesChunk) => void; read?: Reader }
/** a workspace load's reader: what the worker asks for, answered on the page */
export type Reader = (ask: ReadAsk) => Promise<ReadAnswer>
type PageHandler = Handler

/** request ids are unique on the page: page-mode clients share the cancel set of the lines loop */
let seq = 0
/** clients running on the page: they share the content store (texts, parses, bundles), emptied when the last goes */
let pageClients = 0
type Body = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never

/** how a client runs its requests: in a worker, on the page, or in a worker with the page as the fallback */
type ClientMode = 'worker' | 'page' | 'auto'

interface ClientOptions {
  /** makes the worker (default: the factory of `setWorkerFactory`, else the package's worker file) */
  factory?: WorkerFactory
  /** 'auto': the worker could not start and the requests run on the page from now on */
  onFallback?: (message: string) => void
}

/**
 * Request/response over the worker. Each call gets an id and resolves with the answer to its request type or an error;
 * it always settles: a worker crash, an unreadable message or `destroy()` answer the pending calls with an error.
 * With `mode: 'page'` (a session's `worker: false`) the same handler runs on the page, a lines stream cut in short
 * chunks with a task break between them; each page-mode client has a handler of its own (its own documents).
 * With `mode: 'auto'` the first request waits for the worker to say it started; a worker that cannot start (its
 * constructor throws, or it fails before its first message: a script a sandboxed frame may not load) is dropped, the
 * client runs on the page from then on and `onFallback` is told once. Later crashes respawn the worker as in 'worker'.
 */
export class WorkerClient {
  private worker?: Worker
  private pending = new Map<number, Pending>()
  private page?: Promise<PageHandler>
  /** page mode: loads and comparisons one after another, as the worker's queue runs them (the last one wins) */
  private loads: Promise<unknown> = Promise.resolve()
  private destroyed = false
  /** this client made a page handler (counted in pageClients until destroyed) */
  private onPage = false
  private mode: ClientMode
  /** 'auto': settles with where requests run once the worker started or failed to */
  private started?: Promise<'worker' | 'page'>
  private settle?: (where: 'worker' | 'page') => void
  private options: ClientOptions

  constructor(mode: ClientMode = 'worker', options: ClientOptions = {}) {
    this.mode = mode
    this.options = options
  }

  /** where requests run: the worker or the page ('auto': once the worker said it started, or failed) */
  private route(): 'worker' | 'page' | Promise<'worker' | 'page'> {
    if (this.mode !== 'auto') return this.mode
    if (!this.started) {
      this.started = new Promise((resolve) => (this.settle = resolve))
      try {
        this.ensure()
      } catch (e) {
        this.fallback(messageOf(e))
      }
    }
    return this.started
  }

  /** 'auto': the worker could not start; from now on the page runs every request */
  private fallback(message: string) {
    this.mode = 'page'
    this.settle?.('page')
    this.settle = undefined
    this.options.onFallback?.(`the worker could not start (${message || 'unknown error'}): running on the page`)
  }

  /** the page-mode handler, made on the first request */
  private pageHandler(): Promise<PageHandler> {
    if (!this.page) {
      pageClients++
      this.onPage = true
      this.page = import('./handle').then((m) => m.createHandler())
    }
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
      const w = (this.options.factory ?? spawnWorker)()
      this.worker = w
      w.onmessage = (e: MessageEvent<Response>) => {
        // only the worker's own answers: a request's id (a number) and a type
        if (this.worker !== w || typeof e.data?.id !== 'number' || typeof e.data.type !== 'string') return
        if (e.data.type === 'ready') {
          this.settle?.('worker')
          this.settle = undefined
          return
        }
        const p = this.pending.get(e.data.id)
        // a load asks for a file: read on the page, the answer posted back (the load stays pending)
        if (e.data.type === 'read') {
          const { id, key, ask } = e.data
          const reply = (answer: ReadAnswer) => {
            if (this.worker === w) w.postMessage({ id, type: 'readResult', key, answer } satisfies Request)
          }
          if (!p?.read) reply({ error: { kind: 'unavailable', message: 'no reader' } })
          else p.read(ask).then(reply, (err: unknown) => reply({ error: { kind: 'unavailable', message: messageOf(err) } }))
          return
        }
        // a streamed request: chunks first, the request stays pending until its last answer
        if (e.data.type === 'linesChunk') {
          p?.chunk?.(e.data)
          return
        }
        this.pending.delete(e.data.id)
        p?.resolve(e.data)
      }
      // a message that could not be read: its request is not known, so the worker is dropped with every pending call
      // (as on a crash; the next request starts a new one) rather than kept answering calls already failed
      w.onmessageerror = () => {
        if (this.worker !== w) return
        this.worker = undefined
        w.terminate()
        this.failAll('a worker message could not be read')
      }
      w.onerror = (e) => {
        if (this.worker !== w) return
        e.preventDefault?.()
        this.worker = undefined
        w.terminate()
        // 'auto' and it never started: the page takes over (nothing was posted to it yet)
        if (this.settle) this.fallback(e.message || 'worker failed')
        else this.failAll(e.message || 'worker failed')
      }
    }
    return this.worker
  }

  async request<B extends Body>(body: B, onId?: (id: number) => void, read?: Reader): Promise<ResponseOf[B['type']] | ErrorResponse> {
    const id = ++seq
    onId?.(id)
    const req = { ...body, id } as Request
    if (this.destroyed) return { id, type: 'error', kind: 'worker', message: 'the session was destroyed' }
    const where = this.route()
    if ((typeof where === 'string' ? where : await where) === 'page') {
      if (this.destroyed) return { id, type: 'error', kind: 'worker', message: 'the session was destroyed' }
      const { handle } = await this.pageHandler()
      if (req.type !== 'load' && req.type !== 'compare' && req.type !== 'workspace')
        return (await handle(req, undefined, { page: true })) as ResponseOf[B['type']] | ErrorResponse
      const run = this.loads.then(() => handle(req, undefined, { page: true, ...(read ? { read } : {}) }))
      this.loads = run.catch(() => undefined)
      return (await run) as ResponseOf[B['type']] | ErrorResponse
    }
    if (this.destroyed) return { id, type: 'error', kind: 'worker', message: 'the session was destroyed' }
    return new Promise((resolve) => {
      this.pending.set(id, { resolve: resolve as (r: Response) => void, ...(read ? { read } : {}) })
      try {
        this.ensure().postMessage(req)
      } catch (e) {
        this.pending.delete(id)
        resolve({ id, type: 'error', kind: 'worker', message: messageOf(e) })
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
    let onPage = false
    const viaPage = (): Promise<LinesDone | ErrorResponse> => {
      onPage = true
      return this.pageHandler().then(({ handle }) =>
        handle(
          req,
          (r) => {
            if (!stop && r.type === 'linesChunk') onChunk(r)
          },
          { page: true },
        ),
      ) as Promise<LinesDone | ErrorResponse>
    }
    const viaWorker = () =>
      new Promise<LinesDone | ErrorResponse>((resolve) => {
        if (stop) return resolve({ id, type: 'error', kind: 'lines', message: 'cancelled' })
        if (this.destroyed) return resolve({ id, type: 'error', kind: 'worker', message: 'the session was destroyed' })
        this.pending.set(id, { resolve: resolve as (r: Response) => void, chunk: onChunk })
        try {
          this.ensure().postMessage(req)
        } catch (e) {
          this.pending.delete(id)
          resolve({ id, type: 'error', kind: 'worker', message: messageOf(e) })
        }
      })
    const where = this.route()
    const done =
      typeof where === 'string' ? (where === 'page' ? viaPage() : viaWorker()) : where.then((w) => (w === 'page' ? viaPage() : viaWorker()))
    let finished = false
    void done.then(() => (finished = true))
    const cancel = () => {
      if (stop) return
      stop = true
      // a stream that already ended is not cancelled: the cancel set holds only running requests
      if (finished) return
      if (onPage) {
        void import('./lines').then(({ cancelled }) => cancelled.add(id))
        return
      }
      const p = this.pending.get(id)
      if (!p) return
      p.chunk = undefined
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
    let finished = false
    let id = 0
    const done = (async () => {
      const r = this.request(body, (i) => (id = i))
      const res = await r
      finished = true
      return stop ? ({ id, type: 'error', kind: 'lines', message: 'cancelled' } as ErrorResponse) : res
    })()
    const cancel = () => {
      if (stop) return
      stop = true
      // a request that already answered is not cancelled: the cancel set holds only running requests
      if (finished) return
      if (this.mode === 'page') void import('./lines').then(({ cancelled }) => cancelled.add(id))
      else if (this.pending.has(id))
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
    // the last client on the page: the content store it shared is released
    if (this.onPage) {
      this.onPage = false
      if (--pageClients === 0) void import('./store').then(({ store }) => store.clear())
    }
    this.failAll('the session was destroyed')
  }
}
