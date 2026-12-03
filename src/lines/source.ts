/**
 * Where a LinesView's lines come from: a source gives, per structure variant, a stream that fills an EntryStore chunk
 * by chunk (src/lines/store). The viewer's source is the worker (src/dom/lines-source.ts: the entry's lines built there
 * and streamed in document order); `localSource` encodes a `Line[]` on the page (stories, tests, fixed pages).
 */
import { examplesOf, type ExampleItem } from './examples'
import type { Line } from './model'
import { type ProblemCounts, problemCounts } from './parts'
import { EntryStore, type StoreChange } from './store/store'
import { StructureBuilder, type StoreChunk, type StructureFacts, type Variant, variantKey } from './store/structure'

export type { Variant } from './store/structure'

export type LinesStreamEvent =
  | { type: 'chunk'; change: StoreChange; at?: Int32Array }
  | { type: 'done' }
  | { type: 'error'; message: string }

/** the structure of one variant of an entry, filling as chunks arrive */
export interface LinesStream {
  readonly store: EntryStore
  /** production lines expected in all (the scroll height holds the lines not received yet) */
  readonly estimate: number
  /** the examples panel's items so far */
  readonly examples: ExampleItem[]
  /** the first chunk arrived (the stream can be drawn) */
  readonly ready: boolean
  readonly error?: string
  /** chunks applied, the end, a failure; returns the unsubscribe */
  listen(cb: (ev: LinesStreamEvent) => void): () => void
}

export interface LinesSource {
  /** the stream of a variant (the last ones are kept: switching back costs nothing) */
  stream(variant: Variant): LinesStream
  /** a part opened on demand (a recursive type, a repeated type): the next streams carry it, keys unchanged */
  openPart?(rowId: string): Promise<void>
  /** the entry's errors and warnings, once known (a stack bar shows them); returns the unsubscribe */
  problems?(cb: (p: ProblemCounts) => void): () => void
  /** stop the work in flight and drop what is kept */
  close(): void
}

/** a stream fed by chunks (the worker's, or one push on the page) */
export class ChunkStream implements LinesStream {
  readonly store = new EntryStore()
  estimate = 0
  examples: ExampleItem[] = []
  ready = false
  error?: string
  private cbs = new Set<(ev: LinesStreamEvent) => void>()
  listen(cb: (ev: LinesStreamEvent) => void) {
    this.cbs.add(cb)
    return () => this.cbs.delete(cb)
  }
  /** apply a chunk and tell the listeners */
  feed(c: StoreChunk) {
    const change = this.store.apply(c)
    this.ready = true
    for (const cb of [...this.cbs]) cb({ type: 'chunk', change, ...(change.moved && c.at ? { at: c.at } : {}) })
    if (c.done) for (const cb of [...this.cbs]) cb({ type: 'done' })
  }
  fail(message: string) {
    this.error = message
    for (const cb of [...this.cbs]) cb({ type: 'error', message })
  }
}

/** keep the streams of the last variants */
export class StreamCache<S extends LinesStream> {
  private map = new Map<string, S>()
  constructor(private keep = 2) {}
  get(v: Variant, make: () => S, drop?: (s: S) => void): S {
    const k = variantKey(v)
    let s = this.map.get(k)
    if (s) {
      this.map.delete(k)
      this.map.set(k, s)
      return s
    }
    s = make()
    this.map.set(k, s)
    while (this.map.size > this.keep) {
      const first = this.map.keys().next().value!
      const old = this.map.get(first)!
      this.map.delete(first)
      drop?.(old)
    }
    return s
  }
  values() {
    return [...this.map.values()]
  }
  clear(drop?: (s: S) => void) {
    for (const s of this.map.values()) drop?.(s)
    this.map.clear()
  }
}

/** a `Line[]` encoded on the page, one push per variant */
export function localSource(lines: readonly Line[], facts: StructureFacts = {}): LinesSource {
  const cache = new StreamCache<ChunkStream>(3)
  let examples: ExampleItem[] | undefined
  return {
    stream(v) {
      return cache.get(v, () => {
        const s = new ChunkStream()
        s.estimate = lines.length
        s.examples = examples ??= examplesOf(lines)
        s.feed(new StructureBuilder(v, facts).push(lines, true))
        return s
      })
    },
    problems(cb) {
      cb(problemCounts(lines))
      return () => undefined
    },
    close() {
      cache.clear()
    },
  }
}

export const isSource = (x: unknown): x is LinesSource =>
  !!x && typeof x === 'object' && typeof (x as LinesSource).stream === 'function' && typeof (x as LinesSource).close === 'function'
