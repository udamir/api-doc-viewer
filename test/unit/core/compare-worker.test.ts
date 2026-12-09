// The worker's entry (src/worker/compare.worker.ts) over a fake worker global: it says it is ready, answers requests
// one after another, reads `cancel` and `readResult` at once (not behind the queue), asks the page for a set's misses
// and answers a request whose handling or posting failed with an error.
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import type { Request, Response } from '../../../src/worker/protocol'

const posted: Response[] = []
let failPost: ((r: Response) => boolean) | undefined
const fake: { onmessage: ((e: { data: Request }) => void) | null; postMessage: (r: Response) => void } = {
  onmessage: null,
  postMessage: (r) => {
    if (failPost?.(r)) throw new Error('DataCloneError')
    posted.push(r)
  },
}
vi.stubGlobal('self', fake)

const send = (req: Request) => fake.onmessage!({ data: req })
const answer = (id: number) =>
  vi.waitFor(() => posted.find((r) => r.id === id && r.type !== 'read') ?? Promise.reject(new Error('no answer')))

const doc = JSON.stringify({
  openapi: '3.1.0',
  info: { title: 'T', version: '1' },
  paths: { '/a': { get: { responses: { 200: { description: 'ok' } } } } },
})
const limits = { maxFiles: 200, maxBytes: 1e7, maxDepth: 32 }

beforeAll(async () => {
  await import('../../../src/worker/compare.worker')
})

describe('compare.worker', () => {
  it('says it is ready first', () => {
    expect(posted[0]).toEqual({ id: 0, type: 'ready' })
  })

  it('answers a load, and a search beside the queue', async () => {
    send({ id: 1, type: 'load', input: { text: doc } } as Request)
    expect(await answer(1)).toMatchObject({ type: 'loaded', format: 'openapi' })
    send({ id: 2, type: 'search', docs: ['after'], query: { text: 'ok' } } as Request)
    expect(await answer(2)).toMatchObject({ type: 'searched' })
  })

  it('a cancel and an unknown read answer are read at once and answer nothing', () => {
    const n = posted.length
    send({ id: 3, type: 'cancel', target: 999 } as Request)
    send({ id: 4, type: 'readResult', key: 12345, answer: null } as Request)
    expect(posted.length).toBe(n)
  })

  it("a set's miss is asked of the page; the page's answer lets the load finish", async () => {
    send({
      id: 5,
      type: 'workspace',
      files: [],
      set: { entry: 'specs/a.yaml', read: true, limits },
    } as Request)
    const ask = await vi.waitFor(() => {
      const r = posted.find((x): x is Extract<Response, { type: 'read' }> => x.type === 'read' && x.id === 5)
      if (!r) throw new Error('no ask')
      return r
    })
    expect(ask.ask).toMatchObject({ path: 'specs/a.yaml' })
    send({ id: 6, type: 'readResult', key: ask.key, answer: { text: doc } } as Request)
    expect(await answer(5)).toMatchObject({ type: 'workspace', files: [expect.objectContaining({ id: 'specs/a.yaml', ok: true })] })
  })

  it('a search whose answer cannot be posted answers with the error', async () => {
    failPost = (r) => r.type === 'searched'
    send({ id: 7, type: 'search', docs: ['after'], query: { text: 'ok' }, file: 'specs/a.yaml' } as Request)
    expect(await answer(7)).toMatchObject({ type: 'error', kind: 'worker', message: 'DataCloneError' })
    failPost = undefined
  })

  it('a queued request whose answer cannot be posted answers with the error; the queue goes on', async () => {
    failPost = (r) => r.type === 'loaded'
    send({ id: 8, type: 'load', input: { text: doc } } as Request)
    expect(await answer(8)).toMatchObject({ type: 'error', kind: 'worker' })
    failPost = undefined
    send({ id: 9, type: 'load', input: { text: doc } } as Request)
    expect(await answer(9)).toMatchObject({ type: 'loaded' })
  })
})
