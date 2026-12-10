/// <reference lib="webworker" />
import { messageOf } from '../core/errors'
import { handle } from './handle'
import { cancelled, transferOf } from './lines'
import type { ReadAnswer, ReadAsk, Request, Response } from './protocol'

// the column buffers of a lines chunk move to the page (transfer list), they are not copied
const post = (res: Response) => (self as unknown as Worker).postMessage(res, transferOf(res))

// requests are handled one at a time; a newer request makes older queued ones obsolete (the client drops their results).
// A failure answers that request with an error and leaves the queue working for the next ones.
let queue = Promise.resolve()
/** reads a load asked the page for, by key, until the page answers */
const reads = new Map<number, (a: ReadAnswer) => void>()
let readKey = 0
/** a load's reader: the request's id goes with the ask, so the page answers with that request's reader */
const readerOf =
  (id: number) =>
  (ask: ReadAsk): Promise<ReadAnswer> =>
    new Promise((resolve) => {
      const key = ++readKey
      reads.set(key, resolve)
      post({ id, type: 'read', key, ask })
    })
self.onmessage = (e: MessageEvent<Request>) => {
  const req = e.data
  // a read answered: read at once (the load that asked waits for it, ahead in the queue)
  if (req.type === 'readResult') {
    const r = reads.get(req.key)
    reads.delete(req.key)
    r?.(req.answer)
    return
  }
  // a cancel is read at once (a stream checks it between chunks), not behind the stream it stops
  if (req.type === 'cancel') {
    cancelled.add(req.target)
    return
  }
  // a search runs beside the queue, in slices: an entry's lines asked meanwhile are not held behind it
  if (req.type === 'search') {
    // an answer that cannot be posted (it does not clone) is answered with the error instead
    void handle(req)
      .then(post)
      .catch((err: unknown) => {
        try {
          post({ id: req.id, type: 'error', kind: 'worker', message: messageOf(err) })
        } catch {
          /* the error itself cannot be sent */
        }
      })
    return
  }
  queue = queue
    .then(async () =>
      post(
        await handle(
          req,
          post,
          req.type === 'workspace' && (req.set?.read || req.sets?.before?.read || req.sets?.after?.read) ? { read: readerOf(req.id) } : {},
        ),
      ),
    )
    .catch((err: unknown) => {
      try {
        post({ id: req.id, type: 'error', kind: 'worker', message: messageOf(err) })
      } catch {
        /* the error itself cannot be sent */
      }
    })
}

// the first message: the worker loaded and runs (a client in 'auto' mode waits for it; see WorkerClient)
post({ id: 0, type: 'ready' })
