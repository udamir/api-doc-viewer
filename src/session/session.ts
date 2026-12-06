/**
 * The headless session: one document or a comparison, parsed, normalized and
 * compared in a worker (or on the page), its outlines and diff summary on the page, and per entry a lines source
 * streamed from the worker. Both shells use one; several shells on a page can share one (one worker, parsed once), and
 * a host can drive the renderers with it directly.
 */
import { hydrateSummary } from '../core/diff-index'
import type { ApiInput, ChangeGroup, DiffSummary, EntryRef, FormatId, Outline } from '../core/types'
import { WorkerLinesSource, type LinesSourceHooks } from '../dom/lines-source'
import type { ValueDiff, ValueDiffOptions, ValueDiffPair } from '../core/value-diff'
import { type ExampleItem, type ExamplePair, pairExamples } from '../lines/examples'
import type { LinesSource } from '../lines/source'
import { WorkerClient } from '../worker/client'
import type { EntryFacts } from '../worker/facts'
import type { DocKey, EntryInfoResponse, LocatedResponse, Resolution } from '../worker/protocol'

export type { LinesSourceHooks } from '../dom/lines-source'
export type { Resolution } from '../worker/protocol'
export type { EntryFacts } from '../worker/facts'

/**
 * Where a document pointer is in an entry's lines (`session.locate`): `key` its line (a document entry: in the stack
 * item of its part `part`); `how` the line stands for it: `exact` the pointer's own line, `container` the closest
 * container drawn, `inside` the first line drawn inside it, `reference` the line that uses the type it is in, `entry`
 * the entry's first line; `open`: the line is a part not laid out with the pointer inside, open that row first and ask
 * again. No key: the entry draws nothing for it.
 */
export type Located = Omit<LocatedResponse, 'id' | 'type'>

/** what an entry pane shows: the merged diff, or the documentation of one side */
export type Mode = 'diff' | 'before' | 'after'

export type SessionInput = ApiInput | { before: ApiInput; after: ApiInput; labels?: [string, string] }

export type SessionState = 'empty' | 'loading' | 'ready' | 'error' | 'destroyed'

export interface SessionOptions {
  /** run conversion, comparison and the lines in a Web Worker (default true); false: on the page, time-sliced */
  worker?: boolean
}

export interface SessionInfo {
  format: FormatId
  /** a comparison (before and after) */
  diff: boolean
  labels: [string, string]
  summary?: DiffSummary
  convertMs?: number
  /** ms to turn the summary the worker sent into maps */
  hydrateMs?: number
  /** bumped on every load: what was built for an older generation is stale */
  generation: number
}

export interface SessionEvents {
  loading: { generation: number }
  ready: SessionInfo
  error: { kind: string; message: string }
  destroy: Record<string, never>
}

/** what a stack needs before an entry's lines: a document's parts and title, a Protobuf file's declarations */
export type EntryInfo = Omit<EntryInfoResponse, 'id' | 'type'>

/** an entry's examples: documentation, or both sides of a comparison and their pairs */
export interface EntryExamples {
  entry: string
  mode: Mode
  /** documentation: the entry's examples; diff: the after side's */
  items: ExampleItem[]
  /** diff only: the before side's examples */
  before?: ExampleItem[]
  /** diff only: the examples of both sides paired by place and title */
  pairs?: ExamplePair[]
}

/** a failed load (or one a newer load replaced, or one on a destroyed session) */
export class SessionError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message)
    this.name = 'SessionError'
  }
}

export interface Session {
  readonly state: SessionState
  /** the last load that succeeded (kept while a reload runs, and after a reload failed) */
  readonly info: SessionInfo | undefined
  /** load (or reload) a document or a comparison; rejects with a SessionError */
  load(input: SessionInput): Promise<SessionInfo>
  /** settles with the current load (at once when ready; rejects when the session failed or was destroyed) */
  whenReady(): Promise<SessionInfo>
  /** the mode a fresh view starts in: 'diff' for a comparison, else 'after' */
  defaultMode(): Mode
  /** the outline of a mode's document (diff: the merged document) */
  outline(mode?: Mode): Outline | undefined
  entry(id: string, mode?: Mode): EntryRef | undefined
  /** an entry's lines streamed from the worker; `opened`: rows opened on demand (the caller's state, kept by it) */
  lines(entry: string, o?: { mode?: Mode; part?: number; opened?: Set<string>; hooks?: LinesSourceHooks }): LinesSource
  /** what a stack needs before an entry's lines */
  entryInfo(entry: string, mode?: Mode): Promise<EntryInfo>
  /** an entry's examples; in diff mode both sides' documentation examples and their pairs */
  examples(entry: string, mode?: Mode, opened?: Set<string>): Promise<EntryExamples>
  /**
   * Example values compared, in the worker (display detail of a comparison, never counted): the two texts of each pair
   * as the lines and the panels hold them (one-line JSON, or text) and their media types. Needs no loaded document.
   */
  valueDiffs(pairs: ValueDiffPair[], options?: ValueDiffOptions): Promise<ValueDiff[]>
  /** what a JSON pointer into the normalized document addresses */
  resolve(pointer: string, mode?: Mode): Promise<Resolution>
  /**
   * The line of a document pointer in an entry's lines (a change's merged pointers, tried in order: a change seen at
   * several usages). `opened`: the rows opened on demand, as the entry's lines source has them.
   */
  locate(entry: string, pointers: string | string[], o?: { mode?: Mode; opened?: ReadonlySet<string> }): Promise<Located>
  /** a comparison: the change lists of entries (what an entry head lists), without building their lines; kept per load */
  changes(entries: string[]): Promise<Map<string, ChangeGroup[]>>
  /** what an overview table shows of each entry: its description as text, its query parameters; kept per load and mode */
  facts(mode?: Mode): Promise<Map<string, EntryFacts>>
  on<E extends keyof SessionEvents>(event: E, cb: (e: SessionEvents[E]) => void): () => void
  /** stop the worker and every source given out; the session cannot be used again */
  destroy(): void
}

/**
 * The version label of a mode: a comparison's labels as the host gave them (`labels`: commit ids, branch names…;
 * default `before` and `after`), `before → after` for the changes; one document has none. The document's own version
 * (`info.version`) is never a label.
 */
export function versionLabel(info: Pick<SessionInfo, 'diff' | 'labels'> | undefined, mode: Mode): string | undefined {
  if (!info?.diff) return undefined
  return mode === 'diff' ? `${info.labels[0]} → ${info.labels[1]}` : mode === 'before' ? info.labels[0] : info.labels[1]
}

/** the document of a mode (the diff is the merged document) */
export const docKey = (m: Mode): DocKey => (m === 'diff' ? 'merged' : m)

const isCompare = (x: SessionInput): x is { before: ApiInput; after: ApiInput; labels?: [string, string] } =>
  !!x && typeof x === 'object' && 'before' in x && 'after' in x

export function createSession(input?: SessionInput, options: SessionOptions = {}): Session {
  const client = new WorkerClient(options.worker === false ? 'page' : 'worker')
  const listeners = new Map<string, Set<(e: any) => void>>()
  const emit = <E extends keyof SessionEvents>(e: E, v: SessionEvents[E]) => {
    for (const cb of [...(listeners.get(e) ?? [])]) cb(v)
  }
  let state: SessionState = 'empty'
  let info: SessionInfo | undefined
  let outlines: Partial<Record<DocKey, Outline>> = {}
  let generation = 0
  let current: Promise<SessionInfo> | undefined
  /** the sources given out for the current generation (closed on a reload or destroy) */
  const sources = new Set<LinesSource>()
  /** per load: change lists and facts asked for */
  let changeCache = new Map<string, ChangeGroup[]>()
  let factsCache = new Map<Mode, Promise<Map<string, EntryFacts>>>()

  const closeSources = () => {
    for (const s of sources) s.close()
    sources.clear()
  }

  type Loaded = { info: SessionInfo; outlines: Partial<Record<DocKey, Outline>> }
  async function run(inp: SessionInput, gen: number): Promise<Loaded> {
    const stale = () => gen !== generation || state === 'destroyed'
    const superseded = () => new SessionError(state === 'destroyed' ? 'destroyed' : 'superseded', 'a newer load replaced this one')
    if (isCompare(inp)) {
      const res = await client.request({ type: 'compare', before: inp.before, after: inp.after })
      if (stale()) throw superseded()
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      const h0 = performance.now()
      const summary = hydrateSummary(res.summary)
      const hydrateMs = performance.now() - h0
      return {
        outlines: res.outlines,
        info: {
          format: res.format,
          diff: true,
          labels: inp.labels ?? ['before', 'after'],
          summary,
          convertMs: res.convertMs,
          hydrateMs,
          generation: gen,
        },
      }
    }
    const res = await client.request({ type: 'load', input: inp })
    if (stale()) throw superseded()
    if (res.type === 'error') throw new SessionError(res.kind, res.message)
    return {
      outlines: res.outlines,
      info: { format: res.format, diff: false, labels: ['before', 'after'], convertMs: res.ms, generation: gen },
    }
  }

  const ready = (): SessionInfo => {
    if (!info) throw new SessionError('empty', 'nothing loaded')
    return info
  }

  const session: Session = {
    get state() {
      return state
    },
    get info() {
      return info
    },
    load(inp) {
      if (state === 'destroyed') return Promise.reject(new SessionError('destroyed', 'the session was destroyed'))
      // what was loaded stays usable until the new load is ready (the worker keeps it until then too)
      const gen = ++generation
      state = 'loading'
      emit('loading', { generation: gen })
      const p = run(inp, gen).then(
        (r) => {
          if (gen !== generation || state === 'destroyed') throw new SessionError('superseded', 'a newer load replaced this one')
          closeSources()
          changeCache = new Map()
          factsCache = new Map()
          const i = r.info
          outlines = r.outlines
          info = i
          state = 'ready'
          emit('ready', i)
          return i
        },
        (err: unknown) => {
          const e = err instanceof SessionError ? err : new SessionError('worker', String((err as Error)?.message ?? err))
          if (gen === generation && state !== 'destroyed') {
            state = 'error'
            emit('error', { kind: e.kind, message: e.message })
          }
          throw e
        },
      )
      current = p
      // a load nobody awaits must not report an unhandled rejection: the error event carries it
      p.catch(() => undefined)
      return p
    },
    whenReady() {
      if (state === 'ready' && info) return Promise.resolve(info)
      if (state === 'destroyed') return Promise.reject(new SessionError('destroyed', 'the session was destroyed'))
      return current ?? Promise.reject(new SessionError('empty', 'nothing loaded'))
    },
    defaultMode: () => (info?.diff ? 'diff' : 'after'),
    outline: (mode) => outlines[docKey(mode ?? session.defaultMode())],
    entry: (id, mode) => session.outline(mode)?.entries.get(id),
    lines(entry, o = {}) {
      const mode = o.mode ?? session.defaultMode()
      const src = new WorkerLinesSource(
        client,
        { doc: docKey(mode), entry, opened: o.opened ?? new Set(), ...(o.part !== undefined ? { part: o.part } : {}) },
        o.hooks,
      )
      if (state === 'destroyed' || !info) {
        src.close()
        return src
      }
      sources.add(src)
      src.onClose = () => sources.delete(src)
      return src
    },
    async entryInfo(entry, mode) {
      ready()
      const res = await client.request({ type: 'entryInfo', doc: docKey(mode ?? session.defaultMode()), entry })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      const { id: _i, type: _t, ...rest } = res
      return rest
    },
    async examples(entry, mode, opened) {
      const i = ready()
      const m = mode ?? session.defaultMode()
      const side = async (k: DocKey): Promise<ExampleItem[]> => {
        if (!outlines[k]?.entries.has(entry) && !entry.startsWith('node:')) return []
        const res = await client.request({ type: 'examples', doc: k, entry, opened: [...(opened ?? [])] })
        if (res.type === 'error') {
          // a node only one side has: no examples on the other
          if (entry.startsWith('node:')) return []
          throw new SessionError(res.kind, res.message)
        }
        return res.items
      }
      if (m !== 'diff' || !i.diff) return { entry, mode: m, items: await side(docKey(m)) }
      const [before, after] = await Promise.all([side('before'), side('after')])
      return { entry, mode: m, items: after, before, pairs: pairExamples(before, after) }
    },
    async valueDiffs(pairs, options) {
      if (!pairs.length) return []
      const res = await client.request({ type: 'valueDiff', pairs, ...(options ? { options } : {}) })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      return res.diffs
    },
    async resolve(pointer, mode) {
      ready()
      const res = await client.request({ type: 'resolve', doc: docKey(mode ?? session.defaultMode()), pointer })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      return res.resolution
    },
    async locate(entry, pointers, o = {}) {
      ready()
      const res = await client.request({
        type: 'locate',
        doc: docKey(o.mode ?? session.defaultMode()),
        entry,
        opened: [...(o.opened ?? [])],
        pointers: typeof pointers === 'string' ? [pointers] : pointers,
      })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      const { id: _i, type: _t, ...rest } = res
      return rest
    },
    async changes(entries) {
      const i = ready()
      const out = new Map<string, ChangeGroup[]>()
      if (!i.diff) return out
      const missing = entries.filter((id) => !changeCache.has(id))
      if (missing.length) {
        const cache = changeCache
        const res = await client.request({ type: 'changes', entries: missing })
        if (res.type === 'error') throw new SessionError(res.kind, res.message)
        for (const [id, g] of res.groups) cache.set(id, g)
      }
      for (const id of entries) out.set(id, changeCache.get(id) ?? [])
      return out
    },
    facts(mode) {
      ready()
      const m = mode ?? session.defaultMode()
      let p = factsCache.get(m)
      if (!p) {
        p = client.request({ type: 'facts', doc: docKey(m) }).then((res) => {
          if (res.type === 'error') throw new SessionError(res.kind, res.message)
          return new Map(res.facts)
        })
        const cache = factsCache
        p.catch(() => cache.delete(m))
        cache.set(m, p)
      }
      return p
    },
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(cb)
      return () => listeners.get(event)?.delete(cb)
    },
    destroy() {
      if (state === 'destroyed') return
      generation++
      closeSources()
      client.destroy()
      state = 'destroyed'
      info = undefined
      outlines = {}
      emit('destroy', {})
      listeners.clear()
    },
  }
  if (input) void session.load(input)
  return session
}
