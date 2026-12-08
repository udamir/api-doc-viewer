/**
 * The headless session: one document or a comparison, parsed, normalized and
 * compared in a worker (or on the page), its outlines and diff summary on the page, and per entry a lines source
 * streamed from the worker. Both shells use one; several shells on a page can share one (one worker, parsed once), and
 * a host can drive the renderers with it directly.
 */
import { hydrateSummary } from '../core/diff-index'
import { entryKey, type FileInfo, inputOf, type NamedFile, nameFiles, pairFiles, parseAddress } from '../core/files'
import type { ApiInput, ChangeGroup, DiffSummary, EntryRef, FormatId, Outline } from '../core/types'
import { WorkerLinesSource, type LinesSourceHooks } from '../dom/lines-source'
import type { ValueDiff, ValueDiffOptions, ValueDiffPair } from '../core/value-diff'
import { type ExampleItem, type ExamplePair, pairExamples } from '../lines/examples'
import type { LinesSource } from '../lines/source'
import { WorkerClient } from '../worker/client'
import type { WorkerFactory } from '../worker/factory'
import type { EntryFacts } from '../worker/facts'
import type { DocKey, EntryInfoResponse, LocatedResponse, Resolution, WorkerFile } from '../worker/protocol'
import type { DocHit } from '../worker/search'
import type { SearchField, SearchQuery } from '../core/search'
import {
  buildWorkspace,
  combineSummaries,
  type FilesCompareInput,
  type FilesInput,
  formatsOf,
  isFilesCompare,
  isFilesInput,
  routeKey,
  type Workspace,
} from './workspace'

export type { LinesSourceHooks } from '../dom/lines-source'
export type { WorkerFactory } from '../worker/factory'
export type { Resolution } from '../worker/protocol'
export type { EntryFacts } from '../worker/facts'
export type { FilesCompareInput, FilesInput } from './workspace'
export type { DocHit } from '../worker/search'
export type { SearchField, SearchQuery } from '../core/search'

/** what `session.search` looks in and how much it gives */
export interface DocSearchOptions {
  /** 'diff': both versions (each hit says its side and its change); 'before' / 'after': that version (default: the session's default mode) */
  mode?: Mode
  /** at most this many hits (default 2,000); the totals stay exact */
  limit?: number
  /** at most this many hits per entry (default 50) */
  perEntry?: number
}

/** a search's answer: the hits (entries in outline order; a workspace: files in order), how many matches and entries in all */
export interface DocSearchResult {
  hits: DocHit[]
  total: number
  entries: number
  truncated: boolean
  /** the matches per kind of text (exact, as `total`): what a tab of the results counts (`tabOfField`) */
  byField: Partial<Record<SearchField, number>>
  /** the entries whose hits were cut (`perEntry`, `limit`): how many hits were left out, per kind of text */
  more: [entry: string, left: Partial<Record<SearchField, number>>][]
  /** ms: building the index (the first search of a document), running the query */
  ms: { index: number; query: number }
}

/** a search in flight: a promise of its result, and `cancel()` (the promise then rejects with a SessionError 'cancelled') */
export interface DocSearch extends Promise<DocSearchResult> {
  cancel(): void
}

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

/**
 * What a session loads: one document; two versions of one (a comparison); several documents (a workspace of files,
 * formats mixed); or two sets of documents compared file by file
 */
export type SessionInput = ApiInput | { before: ApiInput; after: ApiInput; labels?: [string, string] } | FilesInput | FilesCompareInput

export type SessionState = 'empty' | 'loading' | 'ready' | 'error' | 'destroyed'

export interface SessionOptions {
  /**
   * Where conversion, comparison and the lines run. true (default): a Web Worker (the factory of `setWorkerFactory`,
   * else the package's worker file); false: on the page, time-sliced; a function: the worker it makes (a Blob worker
   * in a sandboxed frame); 'auto': a worker as with true, and the page when it cannot start (a `notice` event says so)
   */
  worker?: boolean | 'auto' | WorkerFactory
}

export interface SessionInfo {
  /** the format (a workspace: its first file's) */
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
  /** a workspace of several files (`files`, or two lists compared): its files in order (a comparison: its pairs) */
  files?: FileInfo[]
  /** a workspace: the formats of its files, each once */
  formats?: FormatId[]
}

/** something the host may want to tell the reader, never an error: 'worker-fallback' the worker could not start */
export interface SessionNotice {
  kind: 'worker-fallback'
  message: string
}

export interface SessionEvents {
  loading: { generation: number }
  notice: SessionNotice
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
  /**
   * the outline of a mode's document (diff: the merged document); a workspace: every file's entries by entry key
   * (`file:entry`), each file a group at the top (one file: its own outline), or `file`'s alone
   */
  outline(mode?: Mode, file?: string): Outline | undefined
  /** an entry (a workspace: by entry key) */
  entry(id: string, mode?: Mode): EntryRef | undefined
  /** a workspace's file (a comparison: a pair, by its id) */
  file(id: string): FileInfo | undefined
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
  /**
   * Search the whole document (a workspace: every file) in the worker: names, types, descriptions, values and examples
   * of each entry's own definition (a `$ref` names its target, which is searched in its own entry). The first search of
   * a document builds its index; a search can be cancelled (a newer one should cancel the one before).
   */
  search(query: SearchQuery | string, options?: DocSearchOptions): DocSearch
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
  const listeners = new Map<string, Set<(e: any) => void>>()
  const emit = <E extends keyof SessionEvents>(e: E, v: SessionEvents[E]) => {
    for (const cb of [...(listeners.get(e) ?? [])]) cb(v)
  }
  const w = options.worker
  const client = new WorkerClient(w === false ? 'page' : w === 'auto' ? 'auto' : 'worker', {
    ...(typeof w === 'function' ? { factory: w } : {}),
    onFallback: (message) => emit('notice', { kind: 'worker-fallback', message }),
  })
  let state: SessionState = 'empty'
  let info: SessionInfo | undefined
  let outlines: Partial<Record<DocKey, Outline>> = {}
  /** a workspace of several files (undefined: one document or one comparison) */
  let ws: Workspace | undefined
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

  type Loaded = { info: SessionInfo; outlines: Partial<Record<DocKey, Outline>>; ws?: Workspace }
  async function run(inp: SessionInput, gen: number): Promise<Loaded> {
    const stale = () => gen !== generation || state === 'destroyed'
    const superseded = () => new SessionError(state === 'destroyed' ? 'destroyed' : 'superseded', 'a newer load replaced this one')
    if (isFilesInput(inp) || isFilesCompare(inp)) return runFiles(inp, gen, stale, superseded)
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

  /** a workspace: its files named, read and (a comparison) paired in the worker */
  async function runFiles(
    inp: FilesInput | FilesCompareInput,
    gen: number,
    stale: () => boolean,
    superseded: () => SessionError,
  ): Promise<Loaded> {
    const named = (list: Parameters<typeof nameFiles>[0]): NamedFile[] => {
      try {
        return nameFiles(list)
      } catch (e) {
        throw new SessionError('input', String((e as Error).message))
      }
    }
    const worker = (f: NamedFile): WorkerFile => {
      try {
        return { id: f.id, title: f.title, path: f.path, input: inputOf(f), ...(f.format ? { format: f.format } : {}) }
      } catch (e) {
        throw new SessionError('input', String((e as Error).message))
      }
    }
    const meta = new Map<string, { title: string; path?: string; before?: NamedFile; after?: NamedFile }>()
    let all: NamedFile[]
    let res
    if (isFilesInput(inp)) {
      if (!inp.files.length) throw new SessionError('input', 'no files')
      all = named(inp.files)
      for (const f of all) meta.set(f.id, { title: f.title, path: f.path })
      res = await client.request({ type: 'workspace', files: all.map(worker) })
    } else {
      if (!inp.before.length && !inp.after.length) throw new SessionError('input', 'no files')
      const b = named(inp.before)
      const a = named(inp.after)
      all = [...a, ...b]
      const pairs = pairFiles(b, a, inp.pairs)
      for (const p of pairs) {
        const fb = b.find((f) => f.id === p.before)
        const fa = a.find((f) => f.id === p.after)
        const shown = (fa ?? fb)!
        meta.set(p.id, { title: shown.title, path: shown.path, ...(fb ? { before: fb } : {}), ...(fa ? { after: fa } : {}) })
      }
      res = await client.request({ type: 'workspace', before: b.map(worker), after: a.map(worker), pairs })
    }
    if (stale()) throw superseded()
    if (res.type === 'error') throw new SessionError(res.kind, res.message)
    const diff = !isFilesInput(inp)
    const h0 = performance.now()
    const w = buildWorkspace(res, all, meta, diff)
    // every file failed: the load failed (one file: as one document's failure)
    if (!w.files.some((f) => f.state === 'ready')) {
      const e = w.files[0]?.error
      throw new SessionError(
        e?.kind ?? 'parse',
        w.files.length === 1 ? (e?.message ?? 'could not be read') : w.files.map((f) => `${f.title}: ${f.error?.message}`).join('; '),
      )
    }
    const summary = diff ? combineSummaries(w.files, res) : undefined
    const hydrateMs = performance.now() - h0
    const formats = formatsOf(w.files)
    return {
      outlines: w.combined,
      ws: w,
      info: {
        format: formats[0]!,
        formats,
        diff,
        labels: (!isFilesInput(inp) && inp.labels) || ['before', 'after'],
        ...(summary ? { summary } : {}),
        convertMs: w.files.reduce((n, f) => n + (f.convertMs ?? 0), 0),
        ...(diff ? { hydrateMs } : {}),
        generation: gen,
        files: w.files,
      },
    }
  }

  /** a request's file and local entry (a workspace: the entry key's) */
  const at = (key: string): { file?: string; entry: string } => routeKey(ws, key)
  /** a workspace answer's entry id as an entry key */
  const keyed = (file: string | undefined, id: string) => (file !== undefined ? entryKey(file, id) : id)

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
          ws = r.ws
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
    outline: (mode, file) =>
      file !== undefined && ws
        ? ws.outlines.get(file)?.[docKey(mode ?? session.defaultMode())]
        : outlines[docKey(mode ?? session.defaultMode())],
    entry: (id, mode) => session.outline(mode)?.entries.get(id),
    file: (id) => ws?.byId.get(id),
    lines(key, o = {}) {
      const mode = o.mode ?? session.defaultMode()
      const { file, entry } = at(key)
      const src = new WorkerLinesSource(
        client,
        {
          doc: docKey(mode),
          entry,
          opened: o.opened ?? new Set(),
          ...(o.part !== undefined ? { part: o.part } : {}),
          ...(file !== undefined ? { file } : {}),
        },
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
    async entryInfo(key, mode) {
      ready()
      const { file, entry } = at(key)
      const res = await client.request({
        type: 'entryInfo',
        doc: docKey(mode ?? session.defaultMode()),
        entry,
        ...(file !== undefined ? { file } : {}),
      })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      const { id: _i, type: _t, ...rest } = res
      // a workspace: the declarations by entry key
      if (file !== undefined && rest.declarations) rest.declarations = rest.declarations.map((d) => ({ ...d, id: keyed(file, d.id) }))
      return rest
    },
    async examples(key, mode, opened) {
      const i = ready()
      const m = mode ?? session.defaultMode()
      const { file, entry } = at(key)
      const side = async (k: DocKey): Promise<ExampleItem[]> => {
        if (!outlines[k]?.entries.has(key) && !entry.startsWith('node:')) return []
        const res = await client.request({
          type: 'examples',
          doc: k,
          entry,
          opened: [...(opened ?? [])],
          ...(file !== undefined ? { file } : {}),
        })
        if (res.type === 'error') {
          // a node only one side has: no examples on the other
          if (entry.startsWith('node:')) return []
          throw new SessionError(res.kind, res.message)
        }
        return res.items
      }
      if (m !== 'diff' || !i.diff) return { entry: key, mode: m, items: await side(docKey(m)) }
      const [before, after] = await Promise.all([side('before'), side('after')])
      return { entry: key, mode: m, items: after, before, pairs: pairExamples(before, after) }
    },
    async valueDiffs(pairs, options) {
      if (!pairs.length) return []
      const res = await client.request({ type: 'valueDiff', pairs, ...(options ? { options } : {}) })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      return res.diffs
    },
    async resolve(address, mode) {
      ready()
      const doc = docKey(mode ?? session.defaultMode())
      if (!ws) {
        const res = await client.request({ type: 'resolve', doc, pointer: address })
        if (res.type === 'error') throw new SessionError(res.kind, res.message)
        return res.resolution
      }
      // a workspace: `file#/pointer` in that file; a pointer without a file in the first file that has a value there
      const a = parseAddress(address, ws.named)
      const ids = a.file !== undefined ? [a.file] : ws.files.filter((f) => f.state === 'ready').map((f) => f.id)
      const one = ws.files.length === 1 && a.file === undefined
      if (!one && a.file === undefined && (a.pointer === '' || a.pointer === '/')) return { kind: 'document', pointer: '' }
      for (const file of ids) {
        if (!ws.byId.has(file)) break
        const res = await client.request({ type: 'resolve', doc, pointer: a.pointer, file })
        if (res.type === 'error') throw new SessionError(res.kind, res.message)
        const r = res.resolution
        if (r.kind === 'missing') continue
        if (r.kind === 'document') return a.file !== undefined && !one ? { kind: 'document', pointer: '', file } : r
        return { ...r, entry: keyed(file, r.entry), file }
      }
      return { kind: 'missing', pointer: a.pointer }
    },
    async locate(key, pointers, o = {}) {
      ready()
      const { file, entry } = at(key)
      const res = await client.request({
        type: 'locate',
        doc: docKey(o.mode ?? session.defaultMode()),
        entry,
        opened: [...(o.opened ?? [])],
        pointers: typeof pointers === 'string' ? [pointers] : pointers,
        ...(file !== undefined ? { file } : {}),
      })
      if (res.type === 'error') throw new SessionError(res.kind, res.message)
      const { id: _i, type: _t, ...rest } = res
      return rest
    },
    search(query, o = {}) {
      const q: SearchQuery = typeof query === 'string' ? { text: query } : query
      const m = o.mode ?? session.defaultMode()
      const docs: DocKey[] = m === 'diff' && info?.diff ? ['after', 'before'] : [m === 'diff' ? 'after' : m]
      const w = ws
      // a workspace: one search per file (files in order), each stopped by cancel
      const files = w ? w.files.filter((f) => f.state === 'ready').map((f) => f.id) : [undefined]
      const calls = files.map((file) =>
        client.cancellable({
          type: 'search',
          docs,
          query: q,
          ...(o.limit ? { limit: o.limit } : {}),
          ...(o.perEntry ? { perEntry: o.perEntry } : {}),
          ...(file !== undefined ? { file } : {}),
        }),
      )
      let stopped = false
      const p = (async (): Promise<DocSearchResult> => {
        if (!info) throw new SessionError('empty', 'nothing loaded')
        const res = await Promise.all(calls.map((c) => c.done))
        if (stopped) throw new SessionError('cancelled', 'the search was cancelled')
        const out: DocSearchResult = {
          hits: [],
          total: 0,
          entries: 0,
          truncated: false,
          byField: {},
          more: [],
          ms: { index: 0, query: 0 },
        }
        const limit = o.limit ?? 2000
        res.forEach((r, i) => {
          if (r.type === 'error') throw new SessionError(r.kind, r.message)
          if (r.cancelled) throw new SessionError('cancelled', 'the search was cancelled')
          const file = files[i]
          const more = new Map(r.more)
          for (const h of r.hits) {
            if (out.hits.length >= limit) {
              out.truncated = true
              // the hits left out of an entry
              const m = more.get(h.entry) ?? {}
              m[h.field] = (m[h.field] ?? 0) + 1
              more.set(h.entry, m)
              continue
            }
            out.hits.push(file !== undefined ? { ...h, entry: keyed(file, h.entry), file } : h)
          }
          for (const [k, n] of Object.entries(r.byField) as [SearchField, number][]) out.byField[k] = (out.byField[k] ?? 0) + n
          for (const [e, m] of more) out.more.push([file !== undefined ? keyed(file, e) : e, m])
          out.total += r.total
          out.entries += r.entries
          out.truncated ||= r.truncated
          out.ms.index += r.ms.index
          out.ms.query = Math.max(out.ms.query, r.ms.query)
        })
        return out
      })()
      p.catch(() => undefined)
      return Object.assign(p, {
        cancel() {
          stopped = true
          for (const c of calls) c.cancel()
        },
      })
    },
    async changes(entries) {
      const i = ready()
      const out = new Map<string, ChangeGroup[]>()
      if (!i.diff) return out
      const missing = entries.filter((id) => !changeCache.has(id))
      if (missing.length) {
        const cache = changeCache
        // a workspace: one request per file
        const byFile = new Map<string | undefined, string[]>()
        for (const k of missing) {
          const r = at(k)
          byFile.set(r.file, [...(byFile.get(r.file) ?? []), r.entry])
        }
        await Promise.all(
          [...byFile].map(async ([file, ids]) => {
            const res = await client.request({ type: 'changes', entries: ids, ...(file !== undefined ? { file } : {}) })
            if (res.type === 'error') throw new SessionError(res.kind, res.message)
            for (const [id, g] of res.groups) cache.set(keyed(file, id), g)
          }),
        )
      }
      for (const id of entries) out.set(id, changeCache.get(id) ?? [])
      return out
    },
    facts(mode) {
      ready()
      const m = mode ?? session.defaultMode()
      let p = factsCache.get(m)
      if (!p) {
        const w = ws
        p = w
          ? Promise.all(
              w.files
                .filter((f) => f.state === 'ready' && w.outlines.get(f.id)?.[docKey(m)])
                .map((f) =>
                  client.request({ type: 'facts', doc: docKey(m), file: f.id }).then((res) => {
                    if (res.type === 'error') throw new SessionError(res.kind, res.message)
                    return res.facts.map(([id, x]) => [entryKey(f.id, id), x] as [string, EntryFacts])
                  }),
                ),
            ).then((lists) => new Map(lists.flat()))
          : client.request({ type: 'facts', doc: docKey(m) }).then((res) => {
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
      ws = undefined
      emit('destroy', {})
      listeners.clear()
    },
  }
  if (input) void session.load(input)
  return session
}
