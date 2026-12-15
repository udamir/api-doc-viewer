/**
 * History (task 007): a host's versions of an entry or of the whole document, and the headless core that lists,
 * reads, pairs, caches and loads them into a session (history mode), then restores the document it replaced.
 * The shells (controller, embed) wrap `HistoryMode`; the types are public.
 */
import { messageOf } from '../core/errors'
import type { ApiFile, FilePairing } from '../core/files'
import { parseEntryKey } from '../core/files'
import { type FileSetInput, isEntryInput, isSetCompare, isSetInput } from '../core/sets'
import type { ApiInput, EntryRef } from '../core/types'
import { isCompare, type Mode, type Session, SessionError, type SessionInfo, type SessionInput } from './session'
import { isFilesCompare, isFilesInput } from './workspace'

/** what a history is asked for: an entry, or the whole document (a workspace: a file's overview) */
export interface HistoryTarget {
  kind: 'entry' | 'overview'
  /** kind 'entry': its id in its file, its kind (operation, schema, message, rpc, type…), its title, its pointer */
  entry?: { id: string; kind: string; title: string; pointer: string }
  /** a workspace: the file's id (a file set: its repository path) */
  file?: string
  /** `#/paths/~1pets/get`, `specs/pets.yaml#/components/schemas/Pet`; the overview: `#` or `file#` */
  address: string
}

/** one version of a target, as the host lists it */
export interface HistoryVersion {
  /** the host's id (a commit sha, a tag): what the route and `read` carry */
  id: string
  /** what the rows, the pickers and the lines show (a tag, a short sha) */
  label: string
  /** ISO 8601 */
  date: string
  author?: string
  message?: string
  /** the version the viewer shows (one document), or a comparison's after */
  current?: boolean
  /** a comparison's before */
  before?: boolean
}

/** a page of versions, newest first; `next`: the cursor of the next page */
export interface HistoryPage {
  versions: HistoryVersion[]
  next?: string
}
export interface HistoryListContext {
  target: HistoryTarget
  cursor?: string
  limit: number
  signal: AbortSignal
}
export interface HistoryReadContext {
  target: HistoryTarget
  version: string
  signal: AbortSignal
}
/** a version's whole document, file list or file set */
export type HistoryContent = ApiInput | ApiFile[] | FileSetInput

/** the host's history: what the `history` option takes */
export interface HistoryProvider {
  /** the versions of a target, newest first, a page at a time; null: no history for it */
  list(ctx: HistoryListContext): Promise<HistoryPage | null>
  /** the whole document (or file set) at a version */
  read(ctx: HistoryReadContext): Promise<HistoryContent>
  /** versions per page (default 30) */
  pageSize?: number
}

/** view: `version`; diff: `from` (before) → `version` (after; no `version`: the current one) */
export interface HistoryRoute {
  version?: string
  from?: string
}

/** a target's list as a watcher sees it */
export type HistoryList = {
  status: 'loading' | 'ready' | 'error' | 'none'
  versions: HistoryVersion[]
  next?: string
  /** the next page is on its way */
  more?: 'loading'
  /** status 'error': why the first page failed; status 'ready': why the last `more` failed */
  error?: string
}

/** a change of the core's state; `state` undefined: history ended */
export interface HistoryChange {
  state?: HistoryRoute & { mode: 'view' | 'diff'; status: 'loading' | 'ready' | 'error'; error?: { kind: string; message: string } }
  /** 'api': a call on the core; 'load': a host load ended history */
  cause: 'api' | 'load'
}

const PAGE = 30
const CONTENTS = 5
const TARGETS = 20

type Kind = 'api' | 'files' | 'set'
const kindOf = (c: HistoryContent): Kind => (Array.isArray(c) ? 'files' : isSetInput(c) ? 'set' : 'api')

/** the current side (one document, a comparison's after) and a comparison's before side of an input; none for an embed's entry input */
export function sidesOf(input: SessionInput): { current?: HistoryContent; before?: HistoryContent } {
  if (isEntryInput(input)) return {}
  if (isSetCompare(input)) {
    const side = (set: FileSetInput['set'], read: FileSetInput['read']): FileSetInput => ({
      set,
      ...(read ? { read } : {}),
      ...(input.limits ? { limits: input.limits } : {}),
    })
    return { current: side(input.after, input.read?.after), before: side(input.before, input.read?.before) }
  }
  if (isSetInput(input)) return { current: input }
  if (isFilesCompare(input)) return { current: input.after, before: input.before }
  if (isFilesInput(input)) return { current: input.files }
  if (isCompare(input)) return { current: input.after, before: input.before }
  return { current: input }
}

/** what View loads: a document or a set as given, a file list as `{ files }` */
export const viewInput = (c: HistoryContent): SessionInput => (Array.isArray(c) ? { files: c } : c)

/** a comparison of two versions of one kind; `pairs`: the original comparison's file pairing (kept for file lists and sets) */
export function pairInputs(from: HistoryContent, to: HistoryContent, labels: [string, string], pairs?: FilePairing): SessionInput {
  const k = kindOf(from)
  if (k !== kindOf(to)) throw new SessionError('input', 'versions of different kinds cannot be compared')
  const p = pairs !== undefined ? { pairs } : {}
  if (k === 'files') return { before: from as ApiFile[], after: to as ApiFile[], labels, ...p }
  if (k === 'set') {
    const f = from as FileSetInput
    const t = to as FileSetInput
    const read = f.read || t.read ? { read: { ...(f.read ? { before: f.read } : {}), ...(t.read ? { after: t.read } : {}) } } : {}
    return { before: f.set, after: t.set, labels, ...read, ...(t.limits ? { limits: t.limits } : {}), ...p }
  }
  return { before: from as ApiInput, after: to as ApiInput, labels }
}

/** the file pairing of an original comparison, when it names one */
const pairsOf = (input: SessionInput): FilePairing | undefined =>
  (isFilesCompare(input) || isSetCompare(input)) && input.pairs !== undefined ? input.pairs : undefined

/** the history target of an entry (by its key) or, without one, of the document (a workspace: `file`'s overview) */
export function targetOf(session: Session, key: string | undefined, file: string | undefined, mode: Mode): HistoryTarget {
  const e =
    key !== undefined
      ? mode === 'before'
        ? session.entry(key, 'before')
        : (session.entry(key, 'after') ?? session.entry(key, 'before'))
      : undefined
  if (!e) {
    // a workspace of one file: its overview is that file's
    const files = session.info?.files
    const f = file ?? (files?.length === 1 ? files[0]!.id : undefined)
    return { kind: 'overview', ...(f !== undefined ? { file: f } : {}), address: `${f ?? ''}#` }
  }
  return entryTargetOf(e)
}

/** @internal the history target of an entry as an outline lists it (its id local to its file) */
export function entryTargetOf(e: EntryRef): HistoryTarget {
  const id = e.file !== undefined ? parseEntryKey(e.id).entry : e.id
  return {
    kind: 'entry',
    entry: { id, kind: e.kind, title: e.title, pointer: e.pointer },
    ...(e.file !== undefined ? { file: e.file } : {}),
    address: `${e.file ?? ''}#${e.pointer}`,
  }
}

/** sessions about to be destroyed by their owner: history restores nothing into them */
const ending = new WeakSet<Session>()
/** @internal the owner destroys this session next (an element's own session): shells disposed now restore nothing (D-28) */
export function sessionEnding(session: Session): void {
  ending.add(session)
}

const abortError = () => new SessionError('cancelled', 'the read was cancelled')

interface Flight {
  ac: AbortController
  users: number
  p?: Promise<HistoryContent>
}

/** version contents by id: an LRU of `max`, reads in flight shared, an aborted read never kept */
export class ContentCache {
  private readonly done = new Map<string, HistoryContent>()
  private readonly flight = new Map<string, Flight>()
  constructor(private readonly max = CONTENTS) {}

  /** the content of `id`: kept, shared with a read in flight, or read; rejects when `signal` aborts */
  get(id: string, read: (signal: AbortSignal) => Promise<HistoryContent>, signal?: AbortSignal): Promise<HistoryContent> {
    const hit = this.done.get(id)
    if (hit !== undefined) {
      this.done.delete(id)
      this.done.set(id, hit)
      return Promise.resolve(hit)
    }
    if (signal?.aborted) return Promise.reject(abortError())
    let f = this.flight.get(id)
    if (!f) {
      const fl: Flight = { ac: new AbortController(), users: 0 }
      const leave = () => {
        if (this.flight.get(id) === fl) this.flight.delete(id)
      }
      // a reader that throws before returning a promise is a rejection
      fl.p = new Promise<HistoryContent>((res) => res(read(fl.ac.signal))).then(
        (c) => {
          leave()
          if (fl.ac.signal.aborted) throw abortError()
          this.put(id, c)
          return c
        },
        (e: unknown) => {
          leave()
          throw e
        },
      )
      this.flight.set(id, fl)
      f = fl
    }
    const fl = f
    fl.users++
    return new Promise<HistoryContent>((resolve, reject) => {
      let settled = false
      const onAbort = () => {
        if (settled) return
        settled = true
        reject(abortError())
        if (--fl.users === 0) {
          fl.ac.abort()
          if (this.flight.get(id) === fl) this.flight.delete(id)
        }
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      fl.p!.then(
        (c) => {
          if (settled) return
          settled = true
          fl.users--
          signal?.removeEventListener('abort', onAbort)
          resolve(c)
        },
        (e: unknown) => {
          if (settled) return
          settled = true
          fl.users--
          signal?.removeEventListener('abort', onAbort)
          reject(e)
        },
      )
    })
  }
  has(id: string): boolean {
    return this.done.has(id)
  }
  drop(id: string): void {
    this.done.delete(id)
  }
  /** forget everything and stop the reads in flight */
  clear(): void {
    for (const f of this.flight.values()) f.ac.abort()
    this.flight.clear()
    this.done.clear()
  }
  private put(id: string, c: HistoryContent) {
    this.done.delete(id)
    this.done.set(id, c)
    while (this.done.size > this.max) this.done.delete(this.done.keys().next().value!)
  }
}

interface ListEntry {
  target: HistoryTarget
  status: HistoryList['status']
  versions: HistoryVersion[]
  next?: string
  more?: 'loading'
  error?: string
  watchers: Set<(l: HistoryList) => void>
  ac?: AbortController
}

const keyOf = (t: HistoryTarget) => JSON.stringify([t.kind, t.file ?? '', t.entry?.id ?? '', t.address])
const routeIds = (r: HistoryRoute) => [r.from, r.version].filter((x): x is string => x !== undefined)
const sameRoute = (a: HistoryRoute, b: HistoryRoute) => a.from === b.from && a.version === b.version
type HistoryStateCore = NonNullable<HistoryChange['state']>

/**
 * The headless history core (internal): the provider, list paging and cancellation, the content cache, input pairing
 * and its own loads into the session (by generation). A `loading` it did not start is a host load: it ends history.
 * Lists and their watchers are dropped by a host load and by `setProvider`: watchers watch again.
 */
export class HistoryMode {
  private provider: HistoryProvider | undefined
  private readonly lists = new Map<string, ListEntry>()
  private readonly known = new Map<string, HistoryVersion>()
  private readonly contents = new ContentCache()
  private readonly listeners = new Set<(c: HistoryChange) => void>()
  private readonly own = new Set<number>()
  /** the generations of the restore loads (`close`) among `own` */
  private readonly restoring = new Set<number>()
  private saved: SessionInput | undefined
  private state: HistoryStateCore | undefined
  /** bumped by every open, close, host load, provider change and dispose: an older open stops */
  private seq = 0
  private openAc: AbortController | undefined
  /** set while the core calls `session.load`: its `loading` is the core's own */
  private starting = false
  /** set while `close` calls `session.load`: its `loading` is a restore */
  private closing = false
  /** a version was loaded since the original was saved: ending history needs a restore */
  private shown = false
  private disposed = false
  private readonly offLoading: () => void

  constructor(
    private readonly session: Session,
    provider?: HistoryProvider,
  ) {
    this.provider = provider
    this.offLoading = session.on('loading', ({ generation }) => {
      if (this.starting) {
        this.own.add(generation)
        if (this.closing) this.restoring.add(generation)
      } else this.hostLoad()
    })
  }

  /** a provider is set */
  get provided(): boolean {
    return this.provider !== undefined
  }

  /** the input history mode replaced (saved on the first open, cleared once restored or ended) */
  get original(): SessionInput | undefined {
    return this.saved
  }

  /**
   * Replace the provider: lists, contents and reads in flight go. History mode ends: with a version shown the original
   * is restored (reported once it settles, as `close`), else (an open still reading) it ends at once.
   */
  setProvider(p: HistoryProvider | undefined): void {
    this.provider = p
    this.stop()
    this.dropAll()
    if (this.disposed) return
    if (this.shown && this.saved !== undefined) void this.close()
    else {
      this.saved = undefined
      this.end('api')
    }
  }

  watch(target: HistoryTarget, cb: (l: HistoryList) => void): () => void {
    if (this.disposed) return () => undefined
    const key = keyOf(target)
    let e = this.lists.get(key)
    if (e) {
      this.lists.delete(key)
      this.lists.set(key, e)
    } else {
      e = { target, status: 'loading', versions: [], watchers: new Set() }
      this.lists.set(key, e)
      this.trim(key)
      this.fetch(e)
    }
    const entry = e
    entry.watchers.add(cb)
    cb(this.snapshot(entry))
    return () => {
      if (!entry.watchers.delete(cb) || entry.watchers.size) return
      if (entry.status === 'loading') {
        entry.ac?.abort()
        if (this.lists.get(key) === entry) this.lists.delete(key)
      } else if (entry.more) {
        entry.ac?.abort()
        entry.ac = undefined
        delete entry.more
      }
    }
  }

  more(target: HistoryTarget): void {
    const e = this.lists.get(keyOf(target))
    if (!e || e.status !== 'ready' || e.next === undefined || e.more) return
    e.more = 'loading'
    delete e.error
    this.notify(e)
    this.fetch(e, e.next)
  }

  retry(target: HistoryTarget): void {
    const e = this.lists.get(keyOf(target))
    if (!e || e.ac) return
    if (e.status === 'error') {
      e.status = 'loading'
      delete e.error
      this.notify(e)
      this.fetch(e)
    } else if (e.status === 'ready' && e.error !== undefined) this.more(target)
  }

  version(id: string): HistoryVersion | undefined {
    return this.known.get(id)
  }

  on(cb: (c: HistoryChange) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  owns(generation: number): boolean {
    return this.own.has(generation)
  }

  /** a ready of the core's restore load (`close`): the original is back */
  restores(generation: number): boolean {
    return this.restoring.has(generation)
  }

  /** read, pair and load a route; undefined: superseded, ended or failed (a failure is reported as `status: 'error'`) */
  async open(route: HistoryRoute, target: HistoryTarget): Promise<SessionInfo | undefined> {
    if (route.from === undefined && route.version === undefined) return this.close()
    const seq = this.begin()
    const ac = this.openAc!
    const s = this.session
    if (this.disposed || !this.hasDocument()) return undefined
    const live = () => seq === this.seq
    const mode: HistoryStateCore['mode'] = route.from === undefined ? 'view' : 'diff'
    const base = {
      ...(route.version !== undefined ? { version: route.version } : {}),
      ...(route.from !== undefined ? { from: route.from } : {}),
      mode,
    }
    // Retry: the same route after an error reads its versions again (a version that failed to parse is not reused)
    if (this.state?.status === 'error' && sameRoute(this.state, route)) for (const id of routeIds(route)) this.contents.drop(id)
    this.report({ state: { ...base, status: 'loading' }, cause: 'api' })
    try {
      // a host load in flight: wait for it, its input is the original (a failed one keeps the last document)
      if (this.saved === undefined && s.state === 'loading') {
        await s.whenReady().catch(() => undefined)
        if (!live()) return undefined
        if (!this.hasDocument()) throw new SessionError('empty', 'nothing loaded')
      }
      if (this.saved === undefined) this.saved = s.input
      const original = this.saved
      if (original === undefined) throw new SessionError('empty', 'nothing loaded')
      const sides = sidesOf(original)
      const side = async (id: string | undefined): Promise<{ content: HistoryContent; label: string }> => {
        const v = id !== undefined ? this.known.get(id) : undefined
        if (id === undefined || v?.current) {
          if (sides.current !== undefined) return { content: sides.current, label: this.currentLabel(original) }
          if (id === undefined) id = await this.currentId(target, ac.signal)
        } else if (v?.before && sides.before !== undefined) return { content: sides.before, label: v.label }
        const vid = id
        return { content: await this.read(vid, target, ac.signal), label: this.known.get(vid)?.label ?? vid }
      }
      let input: SessionInput
      if (mode === 'view') input = viewInput((await side(route.version)).content)
      else {
        const [from, to] = await Promise.all([side(route.from), side(route.version)])
        if (!live()) return undefined
        input = pairInputs(from.content, to.content, [from.label, to.label], pairsOf(original))
      }
      if (!live()) return undefined
      this.shown = true
      const info = await this.load(input)
      if (!live()) return undefined
      this.report({ state: { ...base, status: 'ready' }, cause: 'api' })
      return info
    } catch (e) {
      if (!live()) return undefined
      const kind = (e as { kind?: unknown } | null)?.kind
      this.report({
        state: { ...base, status: 'error', error: { kind: typeof kind === 'string' ? kind : 'read', message: messageOf(e) } },
        cause: 'api',
      })
      return undefined
    }
  }

  /** reload the original and end history (reported once the restore settles, shown or failed) */
  async close(): Promise<SessionInfo | undefined> {
    const seq = this.begin()
    const original = this.saved
    if (original === undefined || this.session.state === 'destroyed') {
      this.saved = undefined
      this.shown = false
      this.end('api')
      return undefined
    }
    this.closing = true
    let p: Promise<SessionInfo>
    try {
      p = this.load(original)
    } finally {
      this.closing = false
    }
    const info = await p.catch(() => undefined)
    if (seq !== this.seq) return undefined
    this.saved = undefined
    this.shown = false
    this.end('api')
    return info
  }

  /**
   * stop everything; `restore`: reload the original into the session (not awaited, nothing is reported) when a version
   * replaced it, unless the session is being destroyed (`sessionEnding`)
   */
  dispose(restore: boolean): void {
    if (this.disposed) return
    this.listeners.clear()
    if (restore && this.saved !== undefined && this.shown && !ending.has(this.session)) void this.close()
    else this.stop()
    this.disposed = true
    this.offLoading()
    this.dropAll()
  }

  private hasDocument(): boolean {
    const st = this.session.state
    return st !== 'empty' && st !== 'destroyed' && !(st === 'error' && !this.session.info)
  }

  /** a new open or close: older ones stop */
  private begin(): number {
    this.openAc?.abort()
    this.openAc = new AbortController()
    return ++this.seq
  }
  private stop() {
    this.seq++
    this.openAc?.abort()
    this.openAc = undefined
  }

  private load(input: SessionInput): Promise<SessionInfo> {
    this.starting = true
    try {
      return this.session.load(input)
    } finally {
      this.starting = false
    }
  }

  private read(id: string, target: HistoryTarget, signal: AbortSignal): Promise<HistoryContent> {
    const provider = this.provider
    if (!provider) return Promise.reject(new SessionError('input', 'no history provider'))
    return this.contents.get(id, (sig) => provider.read({ target, version: id, signal: sig }), signal)
  }

  /** the current side's label: the row marked current, else the original comparison's after label, else `current` */
  private currentLabel(original: SessionInput): string {
    for (const v of this.known.values()) if (v.current) return v.label
    const labels = (original as { labels?: [string, string] }).labels
    return !isEntryInput(original) && labels ? labels[1] : 'current'
  }

  /** an entry input's current version: the row the target's first page marks current (D-11) */
  private async currentId(target: HistoryTarget, signal: AbortSignal): Promise<string> {
    const list = await new Promise<HistoryList>((resolve, reject) => {
      let stop: (() => void) | undefined
      let done = false
      const finish = (l?: HistoryList) => {
        if (done) return
        done = true
        stop?.()
        signal.removeEventListener('abort', onAbort)
        if (l) resolve(l)
        else reject(abortError())
      }
      const onAbort = () => finish()
      signal.addEventListener('abort', onAbort, { once: true })
      stop = this.watch(target, (l) => {
        if (l.status !== 'loading') finish(l)
      })
      if (done) stop()
    })
    const cur = list.versions.find((v) => v.current)
    if (!cur) throw new SessionError('input', 'comparing with the current version needs a version marked current')
    return cur.id
  }

  private report(c: HistoryChange) {
    this.state = c.state
    for (const cb of [...this.listeners]) cb(c)
  }
  private end(cause: HistoryChange['cause']) {
    if (this.state === undefined) return
    this.report({ state: undefined, cause })
  }

  /** a load the core did not start: history ends at once, with no restore (D-16) */
  private hostLoad() {
    this.stop()
    this.dropAll()
    this.own.clear()
    this.restoring.clear()
    this.saved = undefined
    this.shown = false
    this.end('load')
  }

  private dropAll() {
    this.contents.clear()
    for (const e of this.lists.values()) e.ac?.abort()
    this.lists.clear()
    this.known.clear()
  }

  /** at most TARGETS lists: the oldest nobody watches go (never `keep`, the list being watched) */
  private trim(keep: string) {
    if (this.lists.size <= TARGETS) return
    for (const [k, e] of this.lists) {
      if (this.lists.size <= TARGETS) break
      if (!e.watchers.size && k !== keep) {
        e.ac?.abort()
        this.lists.delete(k)
      }
    }
  }

  private fetch(e: ListEntry, cursor?: string) {
    const provider = this.provider
    if (!provider) {
      e.status = 'none'
      this.notify(e)
      return
    }
    const ac = new AbortController()
    e.ac = ac
    const ctx: HistoryListContext = {
      target: e.target,
      ...(cursor !== undefined ? { cursor } : {}),
      limit: provider.pageSize ?? PAGE,
      signal: ac.signal,
    }
    new Promise<HistoryPage | null>((res) => res(provider.list(ctx))).then(
      (page) => {
        if (ac.signal.aborted || e.ac !== ac) return
        e.ac = undefined
        delete e.more
        if (page === null) {
          if (cursor === undefined) {
            e.status = 'none'
            e.versions = []
          }
          delete e.next
        } else {
          for (const v of page.versions) this.known.set(v.id, v)
          e.versions = cursor === undefined ? [...page.versions] : [...e.versions, ...page.versions]
          e.status = 'ready'
          if (page.next !== undefined) e.next = page.next
          else delete e.next
        }
        this.notify(e)
      },
      (err: unknown) => {
        if (ac.signal.aborted || e.ac !== ac) return
        e.ac = undefined
        delete e.more
        if (cursor === undefined) e.status = 'error'
        e.error = messageOf(err)
        this.notify(e)
      },
    )
  }

  private snapshot(e: ListEntry): HistoryList {
    return {
      status: e.status,
      versions: e.versions,
      ...(e.next !== undefined ? { next: e.next } : {}),
      ...(e.more ? { more: e.more } : {}),
      ...(e.error !== undefined ? { error: e.error } : {}),
    }
  }
  private notify(e: ListEntry) {
    const l = this.snapshot(e)
    for (const cb of [...e.watchers]) cb(l)
  }
}
