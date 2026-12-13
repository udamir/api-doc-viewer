/**
 * The viewer's lines source: an entry's structure streamed from the worker (src/worker/lines.ts), one stream per
 * variant, the last two kept. Opening a part on demand drops the streams (the worker builds the entry again with the
 * part laid out, the keys of the lines that were there unchanged); closing cancels what is in flight.
 */
import type { ChangeGroup } from '../core/types'
import type { ProblemCounts } from '../lines/parts'
import { ChunkStream, type LinesSource, StreamCache, type Variant } from '../lines/source'
import type { WorkerClient } from '../worker/client'
import type { DocKey, LinesDone } from '../worker/protocol'

class WorkerStream extends ChunkStream {
  cancel: () => void = () => undefined
  closed = false
}

/** what a host hears of an entry's stream (the viewer's entry head and status bar) */
export interface LinesSourceHooks {
  /** the entry's change list (with the first chunk) */
  onGroups?: (groups: ChangeGroup[]) => void
  /** a chunk was applied: production lines received so far, ms since the request */
  onChunk?: (lines: number, ms: number, first: boolean) => void
  /** the stream ended */
  onDone?: (d: LinesDone, ms: number) => void
  onError?: (message: string) => void
}

export class WorkerLinesSource implements LinesSource {
  private cache = new StreamCache<WorkerStream>(2)
  private counts: ProblemCounts | undefined
  private problemCbs = new Set<(p: ProblemCounts) => void>()
  private closed = false
  /** told once when the source closes (the session forgets it) */
  onClose: (() => void) | undefined

  constructor(
    private client: WorkerClient,
    private req: { doc: DocKey; entry: string; opened: Set<string>; part?: number; file?: string; schemaExamples?: true },
    private hooks: LinesSourceHooks = {},
  ) {}

  stream(v: Variant): WorkerStream {
    return this.cache.get(v, () => this.start(v), drop)
  }

  private start(v: Variant): WorkerStream {
    const s = new WorkerStream()
    if (this.closed) {
      s.fail('closed')
      return s
    }
    const t0 = performance.now()
    let first = true
    const h = this.client.stream(
      {
        type: 'lines',
        doc: this.req.doc,
        entry: this.req.entry,
        opened: [...this.req.opened],
        variant: v,
        ...(this.req.part !== undefined ? { part: this.req.part } : {}),
        ...(this.req.file !== undefined ? { file: this.req.file } : {}),
        ...(this.req.schemaExamples ? { schemaExamples: true as const } : {}),
      },
      (c) => {
        if (s.closed) return
        s.estimate = c.estimate
        if (c.examples) s.examples = c.examples
        if (c.groups) this.hooks.onGroups?.(c.groups)
        s.feed(c.chunk)
        this.hooks.onChunk?.(c.chunk.lines, performance.now() - t0, first)
        first = false
      },
    )
    s.cancel = h.cancel
    void h.done.then((d) => {
      if (s.closed) return
      if (d.type === 'error') {
        s.fail(d.message)
        this.hooks.onError?.(d.message)
        return
      }
      if (d.cancelled) return
      s.examples = d.examples
      this.counts = d.problems
      for (const cb of this.problemCbs) cb(d.problems)
      this.hooks.onDone?.(d, performance.now() - t0)
    })
    return s
  }

  /** the entry's errors and warnings once known (a stack bar shows them) */
  problems(cb: (p: ProblemCounts) => void): () => void {
    if (this.counts) cb(this.counts)
    this.problemCbs.add(cb)
    return () => this.problemCbs.delete(cb)
  }

  async openPart(rowId: string): Promise<void> {
    this.req.opened.add(rowId)
    this.cache.clear(drop)
  }

  close() {
    if (this.closed) return
    this.closed = true
    this.cache.clear(drop)
    this.problemCbs.clear()
    const cb = this.onClose
    this.onClose = undefined
    cb?.()
  }
}

function drop(s: WorkerStream) {
  s.closed = true
  s.cancel()
}
