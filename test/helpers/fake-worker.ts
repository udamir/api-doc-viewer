// A worker that runs the page handler and records the requests it gets: tests count what a shell asks of the worker
// (a `usage` request, a `lines` request with `schemaExamples`).
import { createSession, type Session, type SessionInput } from '../../src/session/session'
import { createHandler } from '../../src/worker/handle'
import type { Request, Response } from '../../src/worker/protocol'

export class FakeWorker {
  onmessage: ((e: MessageEvent<Response>) => void) | null = null
  onmessageerror: (() => void) | null = null
  onerror: ((e: ErrorEvent) => void) | null = null
  posted: Request[] = []
  private h = createHandler()
  constructor() {
    setTimeout(() => this.onmessage?.({ data: { id: 0, type: 'ready' } } as MessageEvent<Response>), 0)
  }
  postMessage(req: Request) {
    this.posted.push(req)
    void this.h
      .handle(req, (r) => this.onmessage?.({ data: r } as MessageEvent<Response>), { page: true })
      .then((r) => this.onmessage?.({ data: r } as MessageEvent<Response>))
  }
  terminate() {}
  addEventListener() {}
}

/** a session on a recording worker; `posted(type)` the requests of a type sent so far */
export function recordedSession(input?: SessionInput): { session: Session; posted: (type?: Request['type']) => Request[] } {
  const made: FakeWorker[] = []
  const session = createSession(input, { worker: () => made[made.push(new FakeWorker()) - 1] as unknown as Worker })
  return { session, posted: (type) => (made[0]?.posted ?? []).filter((r) => !type || r.type === type) }
}
