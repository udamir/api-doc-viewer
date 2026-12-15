/**
 * The controller: the state the parts of a viewer share, without any DOM. The open entry and the mode, the comparison's
 * layout, the change-type filters, hide unchanged, the theme, previous / next change and where it stopped, a change
 * revealed at its line, the response the lines show. Components connect to it (`createSidebar`, `createChangesBar`,
 * `createExamples`, `createEntryView` with `{ controller }`) and work together on one document or comparison, in a shell
 * a host lays out itself; the built-in viewer runs on one too (`viewer.controller`).
 */
import { DIFF_TYPES } from '../core/diff-types'
import type { SearchQuery } from '../core/search'
import type { ChangeGroup, DiffType } from '../core/types'
import type { DocHit } from '../worker/search'
import type { ChangeMarks, ViewMode } from '../lines/model'
import type { LinesView, ResponsesState } from '../lines/view'
import {
  type HistoryChange,
  type HistoryList,
  HistoryMode,
  type HistoryProvider,
  type HistoryRoute,
  type HistoryTarget,
  type HistoryVersion,
  sidesOf,
  targetOf as historyTargetOf,
} from '../session/history'
import type { Mode, Session, SessionInfo } from '../session/session'

/** the layout of a comparison's lines */
export type Layout = 'side-by-side' | 'inline'
export type { ChangeMarks }
export type Theme = 'light' | 'dark' | 'system'

export type { ResponsesState }

/** history mode: what the viewer shows instead of the document loaded (a past version, or two compared) */
export interface HistoryState extends HistoryRoute {
  /** 'view': the version `version`; 'diff': `from` (before) → `version` (after; none: the current one) */
  mode: 'view' | 'diff'
  status: 'loading' | 'ready' | 'error'
  /** status 'error': why the versions could not be read, compared or shown */
  error?: { kind: string; message: string }
  /** the document before history mode was a comparison: the exit reads "Back to changes" */
  changes: boolean
  /** the open entry is in neither version shown */
  absent?: boolean
}

/** @internal where a history route opens (the viewer's route on its first load: its entry and file, D-29) */
export interface HistoryAt {
  entry?: string
  file?: string
  cause?: 'user' | 'api' | 'load'
}

/** @internal what the history panel and bar use: the controller's history core and the target of what is open */
export interface HistoryHost {
  watch(target: HistoryTarget, cb: (l: HistoryList) => void): () => void
  more(target: HistoryTarget): void
  retry(target: HistoryTarget): void
  /** any version a list returned (labels for the bar) */
  version(id: string): HistoryVersion | undefined
  /** the history target of the open entry, else of the overview shown */
  target(): HistoryTarget
  /** open a route as the reader (events with cause 'user') */
  open(route: HistoryRoute): Promise<boolean>
  close(): Promise<void>
  /** a provider is set */
  provided(): boolean
  /** history mode's state (undefined: the document loaded) */
  state(): HistoryState | undefined
  /**
   * called when what the panel shows may change: the provider set or unset, history mode changed, a load (a host load
   * drops the lists and their watchers: watch again)
   */
  on(cb: () => void): () => void
}

export interface ControllerOptions {
  /** the comparison's layout (default 'side-by-side') */
  layout?: Layout
  /**
   * a comparison's replaced descriptions show the whole old and new text (default false: only their changed words
   * marked; a description whose texts share too little keeps the whole texts); `setWordDiff`
   */
  disableWordDiff?: boolean
  /**
   * how a comparison colours a replaced value and a replaced run of words: 'changed' (default) a colour of its own on
   * both sides, 'added-removed' the old one removed and the new one added; `setChangeMarks`
   */
  changeMarks?: ChangeMarks
  /** the change types kept (default every type) */
  filters?: DiffType[]
  /** unchanged fields shown (default false: folded) */
  showUnchanged?: boolean
  theme?: Theme
  /** the entry open at the first load (default none: no entry) */
  entry?: string
  /** a workspace of several files: the file whose overview is shown at the first load (no `entry`) */
  file?: string
  /** the mode of the first load (default: 'diff' for a comparison, else 'after') */
  mode?: Mode
  /**
   * where each load starts: its mode and open entry (default: the options' `mode` and `entry` at the first load, then
   * the mode and entry open before when the new document has them). An entry the document does not have is none.
   */
  start?(info: SessionInfo): { mode?: Mode; entry?: string; file?: string }
  /** the host's versions of an entry or of the document: the History tab and history mode (default none) */
  history?: HistoryProvider
}

/** the reader's state (a copy) */
export interface ControllerState {
  /** 'diff' (the changes), 'before' or 'after' (the documentation of one version); 'after' for one document */
  mode: Mode
  /** the open entry; undefined: none. A workspace of several files: an entry key (`petstore:GET /pets`) */
  entry: string | undefined
  /** a workspace: the open entry's file; no entry open: the file whose overview is shown (undefined: the workspace's) */
  file?: string
  layout: Layout
  /** a comparison's replaced descriptions show their changed words marked */
  wordDiff: boolean
  /** how a replaced value is coloured: 'changed' or 'added-removed' */
  changeMarks: ChangeMarks
  /** how the lines are drawn: 'docs' (documentation), or the comparison's layout in diff mode */
  view: ViewMode
  /** the change types kept, in severity order */
  filters: DiffType[]
  /** unchanged fields shown, not folded */
  showUnchanged: boolean
  theme: Theme
  /** the theme drawn: `theme`, with 'system' resolved */
  appliedTheme: 'light' | 'dark'
  /** where previous / next stopped in the open entry: `position` (1-based, 0: none yet) of `total`; undefined: no lines */
  change: { position: number; total: number } | undefined
  /** the open entry's responses as its lines show them (listed or a switch, the chosen one); undefined: none */
  responses: ResponsesState | undefined
  /** history mode: the version shown or compared; undefined: the document loaded */
  history?: HistoryState
}

export interface ControllerEvents {
  /** a document (or a comparison) was loaded: the state starts again (`start`) */
  load: SessionInfo
  /** the session was destroyed: nothing to show */
  unload: Record<string, never>
  /**
   * an entry was opened and / or the mode switched (`previous`: before it); `file`: no entry open, the workspace's file
   * whose overview is shown
   */
  navigate: {
    entry: string | undefined
    mode: Mode
    file?: string
    previous: { entry: string | undefined; mode: Mode; file?: string }
  }
  filters: { types: DiffType[] }
  layout: { layout: Layout }
  /** replaced descriptions by words turned on or off */
  wordDiff: { on: boolean }
  /** the colouring of replaced values switched */
  changeMarks: { marks: ChangeMarks }
  /** unchanged fields shown or folded */
  showUnchanged: { show: boolean }
  /** the theme set, or the system's changed under 'system' (`system`: true) */
  theme: { theme: Theme; applied: 'light' | 'dark'; system: boolean }
  /** the open entry's change list (in a comparison it comes with the entry's lines) */
  changes: { entry: string; groups: readonly ChangeGroup[] }
  /** where previous / next stopped (or how many changes it steps through: the open entry's list, of the types kept) */
  position: { position: number; total: number } | undefined
  /** the open entry's lines were drawn (or closed: undefined) */
  lines: { view: LinesView | undefined }
  /** the responses the lines show changed (another one chosen, responses arrived) */
  response: ResponsesState | undefined
  /** the text marked in the lines drawn (a search's query; undefined: none) */
  highlight: SearchQuery | undefined
  /**
   * history mode started, changed or ended (`state` undefined). `cause`: 'user' the reader (the panel, the bar), 'api'
   * a call (`openHistory`, `closeHistory`, `setHistory`), 'load' a host load ended it or a route opened it
   */
  history: { state: HistoryState | undefined; cause: 'user' | 'api' | 'load' }
  /** after any of the above */
  state: ControllerState
}

export interface Controller {
  readonly session: Session
  /** the load drawn (undefined before the first, after the session was destroyed) */
  readonly info: SessionInfo | undefined
  state(): ControllerState
  /**
   * open an entry (`entry: undefined`: none) and / or switch the mode; what is not given stays. A workspace of several
   * files: `file` without an entry shows that file's overview (an entry opened, or `entry: undefined` alone, leaves it)
   */
  navigate(target: { entry?: string; mode?: Mode; file?: string }): void
  setLayout(layout: Layout): void
  /** a comparison's replaced descriptions show their changed words marked (true) or the whole texts */
  setWordDiff(on: boolean): void
  /** how a replaced value is coloured: 'changed' (a colour of its own) or 'added-removed' */
  setChangeMarks(marks: ChangeMarks): void
  /** the change types kept: the lines, their scrollbar, previous / next, the bar's list and the sidebar's marks */
  setFilters(types: DiffType[]): void
  /** unchanged fields shown (true) or folded */
  setShowUnchanged(show: boolean): void
  setTheme(theme: Theme): void
  /**
   * move to the next (1) or previous (-1) change of the open entry's change list (of the types kept), in the list's
   * order: its line is revealed as a click on the list reveals it; returns where it stopped
   */
  nextChange(dir?: 1 | -1): { position: number; total: number } | undefined
  /**
   * A comparison: open an entry at one of its changes (a change of its list, `usage`: which of its usages, or a merged
   * document pointer); its line is scrolled into view and highlighted, what hides it opens first. Needs an entry view
   * on the controller. Resolves whether a line was shown.
   */
  revealChange(entry: string, change: ChangeGroup | string, o?: { usage?: number }): Promise<boolean>
  /**
   * Open an entry at a document pointer (a search's hit, any value inside the entry), in the mode shown: its line
   * scrolls into view and is highlighted, what hides it opens first. Resolves whether a line was shown.
   */
  reveal(entry: string, pointer: string | string[]): Promise<boolean>
  /**
   * Open a search's hit (`session.search`): its entry, at the line of its value (a comparison: the changes, or the
   * version the text is only in when a version is shown); the query is marked in the lines (`setHighlight`)
   */
  revealHit(hit: DocHit, query?: SearchQuery | string): Promise<boolean>
  /** mark a text in the lines drawn (every pane of the viewer; undefined: none) */
  setHighlight(query: SearchQuery | string | undefined): void
  /** show a response in the open entry's lines (a switch: its option picked); false when they have none of that status */
  pickResponse(status: string): boolean
  /** set or unset the history provider; in history mode the document loaded is restored first */
  setHistory(history: HistoryProvider | undefined): void
  /**
   * Show a past version (`{ version }`), or compare two (`{ from, version }`; no `version`: with the current one).
   * Resolves true once shown: the route already shown is a no-op, one that failed is tried again, View of the version
   * marked current is `closeHistory`. Waits for a host load in flight; false on a session with no document, or when
   * the versions could not be read or compared (`state().history.status` 'error').
   */
  openHistory(route: HistoryRoute): Promise<boolean>
  /** leave history mode: the document loaded before comes back with the mode, entry and opened rows it had */
  closeHistory(): Promise<void>
  /** the open entry's lines view (an entry view on the controller draws it), undefined when none */
  readonly lines: LinesView | undefined
  on<E extends keyof ControllerEvents>(event: E, cb: (e: ControllerEvents[E]) => void): () => void
  /** stop following the session; the components connected stop following it */
  destroy(): void
}

/**
 * @internal what shows an entry's lines for the controller: an entry view, or the main shell's stack. `current()`:
 * false once the reader moved on.
 */
export interface LinesTarget {
  readonly view: LinesView | undefined
  openPart(entry: string, rowId: string, current: () => boolean): Promise<boolean>
  revealLine(entry: string, key: string, part: number | undefined, current: () => boolean): Promise<boolean>
}

/** wait (a few frames, up to 3 s) until `ok()` */
export async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
  for (const t0 = performance.now(); !ok();) {
    if (performance.now() - t0 > ms) return false
    await new Promise((r) => requestAnimationFrame(r))
  }
  return true
}

/** @internal the controller; its fields are what the components connected read */
export class ControllerImpl implements Controller {
  loaded: SessionInfo | undefined
  mode: Mode
  entry: string | undefined
  /** a workspace: the file whose overview is shown (no entry open) */
  file: string | undefined
  layout: Layout
  wordDiff: boolean
  changeMarks: ChangeMarks
  filters: Set<DiffType>
  hideUnchanged: boolean
  theme: Theme
  /** where previous / next stopped (undefined: not stepped since the lines or the filters changed) */
  stopped: { position: number; total: number } | undefined
  /** the change list of `groupsFor` */
  groups: readonly ChangeGroup[] = []
  groupsFor: string | undefined
  /** a change revealed before its entry's list arrived: previous / next starts from it once it does */
  private pendingStep: string | undefined
  /** bumped by every reveal: an older one stops */
  private revealSeq = 0
  /** the lines whose responses are followed (an entry view's, once drawn) */
  followed: LinesView | undefined
  responses: ResponsesState | undefined
  /** the text marked in the lines (a search's query) */
  highlight: SearchQuery | undefined
  /** what shows the open entry's lines (an entry view connected, or a shell's own) */
  targetOf: () => LinesTarget | undefined = () => this.targets[0]
  readonly targets: LinesTarget[] = []
  /** the last navigation asked for */
  lastNav: { entry?: string; mode?: Mode; file?: string } = {}
  /** bumped by every navigation and every entry opened: work for an older one stops */
  seq = 0
  private first = true
  private cycle = new Map<string, Set<string>>()
  private listeners = new Map<string, Set<(e: any) => void>>()
  private off: (() => void)[] = []
  private offResponses: (() => void) | undefined
  private media: MediaQueryList | undefined
  /** the history core (lists, reads, its loads) */
  readonly hist: HistoryMode
  /** history mode's state (undefined: the document loaded) */
  history: HistoryState | undefined
  /** what history mode replaced: restored by the restore load */
  private savedView: { mode: Mode; entry: string | undefined; file: string | undefined; cycle: Map<string, Set<string>> } | undefined
  /** the open entry is in neither version shown (set by a history load) */
  private absent = false
  /** the cause of the core's changes: the last call's */
  private histCause: 'user' | 'api' | 'load' = 'api'
  /** bumped by every history open and close: an older one stops */
  private histSeq = 0
  private destroyed = false
  /** stops an open waiting for its target's first page */
  private cancelWait: (() => void) | undefined
  /** where the next history load opens (a route's entry and file) */
  private histAt: HistoryAt | undefined
  /** the target history mode was opened for, and the watch on its list kept while in history (labels, current) */
  private histTarget: { entry: string | undefined; file: string | undefined; target: HistoryTarget; stop: () => void } | undefined

  constructor(
    readonly session: Session,
    private o: ControllerOptions = {},
  ) {
    this.mode = o.mode ?? 'after'
    this.entry = undefined
    this.file = undefined
    this.layout = o.layout ?? 'side-by-side'
    this.wordDiff = !o.disableWordDiff
    this.changeMarks = o.changeMarks === 'added-removed' ? 'added-removed' : 'changed'
    this.filters = new Set(o.filters ?? DIFF_TYPES)
    this.hideUnchanged = !(o.showUnchanged ?? false)
    this.theme = o.theme ?? 'system'
    this.hist = new HistoryMode(session, o.history)
    this.history = undefined
    this.savedView = undefined
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.media = window.matchMedia('(prefers-color-scheme: dark)')
      this.media.addEventListener('change', this.onMedia)
    }
    this.off.push(
      this.hist.on((c) => this.onHistory(c)),
      session.on('ready', (i) => this.load(i)),
      session.on('destroy', () => {
        this.loaded = undefined
        this.follow(undefined)
        this.emit('unload', {})
        this.changed()
      }),
    )
    // a session already loaded: drawn from the start (no event: nothing listens yet)
    if (session.state === 'ready' && session.info) this.adopt(session.info)
  }

  // ------------------------------------------------------------------------------------------------ events

  emit<E extends keyof ControllerEvents>(e: E, v: ControllerEvents[E]): void {
    for (const cb of [...(this.listeners.get(e) ?? [])]) cb(v)
  }

  on<E extends keyof ControllerEvents>(event: E, cb: (e: ControllerEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  private changed(): void {
    if (this.listeners.get('state')?.size) this.emit('state', this.state())
  }

  // ------------------------------------------------------------------------------------------------ state

  get info(): SessionInfo | undefined {
    return this.loaded
  }

  /** the lines' view: the layout of a comparison in diff mode, else documentation */
  get view(): ViewMode {
    return this.mode === 'diff' && this.loaded?.summary ? this.layout : 'docs'
  }

  get appliedTheme(): 'light' | 'dark' {
    return this.theme === 'system' ? (this.media?.matches ? 'dark' : 'light') : this.theme
  }

  get lines(): LinesView | undefined {
    return this.targetOf()?.view
  }

  /** the change types kept, in severity order */
  get types(): DiffType[] {
    return DIFF_TYPES.filter((t) => this.filters.has(t))
  }

  /** where previous / next stopped, else how many changes it steps through (undefined: nothing shows the lines) */
  get change(): { position: number; total: number } | undefined {
    if (this.stopped) return this.stopped
    return this.targetOf() ? { position: 0, total: this.steps().length } : undefined
  }

  /**
   * The changes previous / next steps through: the open entry's change list, of the change types kept, in the list's
   * order. The counter counts them, so it always agrees with the list; each is revealed as a click on the list reveals
   * it (what hides its line opens). Several changes on one line are each a step that highlights that line.
   */
  steps(): readonly ChangeGroup[] {
    const id = this.entry
    if (this.mode !== 'diff' || id === undefined || id !== this.groupsFor) return []
    return this.groups.filter((g) => this.filters.has(g.type))
  }

  /** the change list of an entry, once known (else none) */
  groupsOf(entry: string | undefined): readonly ChangeGroup[] {
    return entry !== undefined && entry === this.groupsFor ? this.groups : []
  }

  state(): ControllerState {
    const file = this.entry !== undefined && this.loaded?.files ? this.session.entry(this.entry, this.mode)?.file : this.file
    return {
      mode: this.mode,
      entry: this.entry,
      ...(file !== undefined ? { file } : {}),
      layout: this.layout,
      wordDiff: this.wordDiff,
      changeMarks: this.changeMarks,
      view: this.view,
      filters: this.types,
      showUnchanged: !this.hideUnchanged,
      theme: this.theme,
      appliedTheme: this.appliedTheme,
      change: this.change,
      responses: this.responses,
      ...(this.history ? { history: { ...this.history } } : {}),
    }
  }

  /** @internal the rows opened on demand of an entry in the mode shown (kept per entry and mode while the document is loaded) */
  opened(id: string): Set<string> {
    const k = `${this.mode}|${id}`
    let s = this.cycle.get(k)
    if (!s) this.cycle.set(k, (s = new Set()))
    return s
  }

  // ------------------------------------------------------------------------------------------------ loading

  /** a load: where it starts (the `start` option, else the options at first, then what was open) */
  private adopt(info: SessionInfo): void {
    this.loaded = info
    this.cycle.clear()
    this.stopped = undefined
    this.groups = []
    this.groupsFor = undefined
    const s = this.o.start
      ? this.o.start(info)
      : this.first
        ? { mode: this.o.mode, entry: this.o.entry, file: this.o.file }
        : { mode: this.mode, entry: this.entry, file: this.file }
    this.first = false
    this.mode = info.summary ? (s.mode ?? 'diff') : 'after'
    this.entry = s.entry !== undefined && this.session.outline(this.mode)?.entries.has(s.entry) ? s.entry : undefined
    this.file = this.entry === undefined ? this.overviewFile(s.file) : undefined
    this.seq++
  }

  /** a history load: the version (View: mode 'after') or the comparison (Diff); the entry kept, `absent` when missing */
  private adoptHistory(info: SessionInfo): void {
    const at = this.histAt
    this.histAt = undefined
    this.loaded = info
    // a new map: the saved one comes back with the restore
    this.cycle = new Map()
    this.stopped = undefined
    this.groups = []
    this.groupsFor = undefined
    this.first = false
    if (at) {
      this.entry = at.entry
      this.file = at.file
    }
    this.mode = this.history?.mode === 'diff' && info.summary ? 'diff' : 'after'
    this.absent = this.entry !== undefined && !this.session.outline(this.mode)?.entries.has(this.entry)
    if (this.entry === undefined) this.file = this.overviewFile(this.file)
    this.seq++
  }

  /** in history mode: whether the open entry is in neither version shown, after a navigation (D-15) */
  private refreshAbsent(): void {
    const h = this.history
    if (!h) return
    const absent = this.entry !== undefined && !this.session.outline(this.mode)?.entries.has(this.entry)
    if (absent === this.absent) return
    this.absent = absent
    const { absent: _, ...rest } = h
    this.history = absent ? { ...rest, absent: true } : rest
  }

  /** the restore load: the mode, entry, file and opened rows history mode replaced */
  private adoptRestore(info: SessionInfo): void {
    const v = this.savedView
    if (!v) return this.adopt(info)
    this.loaded = info
    this.cycle = v.cycle
    this.stopped = undefined
    this.groups = []
    this.groupsFor = undefined
    this.first = false
    this.mode = info.summary ? v.mode : 'after'
    this.entry = v.entry !== undefined && this.session.outline(this.mode)?.entries.has(v.entry) ? v.entry : undefined
    this.file = this.entry === undefined ? this.overviewFile(v.file) : undefined
    this.absent = false
    this.seq++
  }

  private load(info: SessionInfo): void {
    if (!this.hist.owns(info.generation)) this.adopt(info)
    else if (this.hist.restores(info.generation)) this.adoptRestore(info)
    else this.adoptHistory(info)
    this.emit('load', info)
    this.changed()
  }

  // ------------------------------------------------------------------------------------------------ history

  /** the history host's listeners told of a provider change */
  private readonly providerCbs = new Set<() => void>()

  /** @internal the panel's and the bar's access to history */
  readonly historyHost: HistoryHost = {
    watch: (t, cb) => this.hist.watch(t, cb),
    more: (t) => this.hist.more(t),
    retry: (t) => this.hist.retry(t),
    version: (id) => this.hist.version(id),
    target: () => this.historyTarget(),
    open: (route) => this.openWith(route, undefined, 'user'),
    close: () => this.closeWith('user'),
    provided: () => this.hist.provided,
    state: () => (this.history ? { ...this.history } : undefined),
    on: (cb) => {
      this.providerCbs.add(cb)
      const offs = [this.on('history', () => cb()), this.on('load', () => cb())]
      return () => {
        this.providerCbs.delete(cb)
        for (const f of offs) f()
      }
    },
  }

  /** @internal what moved history last: the cause of its loads (the viewer's `navigate` event: 'load' replaces the route) */
  get historyCause(): 'user' | 'api' | 'load' {
    return this.histCause
  }

  /** the target of the open entry (or overview); in history mode the one opened while the reader stays on it */
  private historyTarget(): HistoryTarget {
    const h = this.histTarget
    if (this.history && h && h.entry === this.entry && h.file === this.file) return h.target
    return historyTargetOf(this.session, this.entry, this.file, this.mode)
  }

  /** a session with a document (a failed reload keeps the last one) */
  private hasDocument(): boolean {
    const st = this.session.state
    return st !== 'empty' && st !== 'destroyed' && !(st === 'error' && !this.session.info)
  }

  setHistory(history: HistoryProvider | undefined): void {
    this.histSeq++
    this.cancelWait?.()
    this.histCause = 'api'
    this.unwatchTarget()
    // history mode ends: the core restores the original (or stops an open still reading)
    this.hist.setProvider(history)
    for (const cb of [...this.providerCbs]) cb()
  }

  openHistory(route: HistoryRoute, at?: HistoryAt): Promise<boolean> {
    return this.openWith(route, at, at?.cause ?? 'api')
  }

  /** open a route; the list watched for it is let go when the call ends outside history mode */
  private async openWith(route: HistoryRoute, at: HistoryAt | undefined, cause: 'user' | 'api' | 'load'): Promise<boolean> {
    const seq = this.histSeq + 1
    try {
      return await this.openRoute(route, at, cause)
    } finally {
      if (seq === this.histSeq && !this.history && this.hist.original === undefined) this.unwatchTarget()
    }
  }

  closeHistory(): Promise<void> {
    return this.closeWith('api')
  }

  private async closeWith(cause: 'user' | 'api'): Promise<void> {
    this.histSeq++
    this.cancelWait?.()
    if (!this.history && this.hist.original === undefined) return
    this.histCause = cause
    await this.hist.close()
  }

  private async openRoute(route: HistoryRoute, at: HistoryAt | undefined, cause: 'user' | 'api' | 'load'): Promise<boolean> {
    const seq = ++this.histSeq
    this.cancelWait?.()
    if (this.destroyed || !this.hasDocument()) return false
    // a host load in flight (not one of history's): its document is the one history starts from
    if (!this.history && this.session.state === 'loading') {
      await this.session.whenReady().catch(() => undefined)
      if (seq !== this.histSeq || !this.hasDocument()) return false
    }
    const entry = at && 'entry' in at ? at.entry : this.entry
    const file = at && 'file' in at ? at.file : this.file
    const target = at && ('entry' in at || 'file' in at) ? historyTargetOf(this.session, entry, file, this.mode) : this.historyTarget()
    // the target's first page: which version is current, and the labels (D-11, D-12)
    if (!(await this.watchTarget(entry, file, target)) || seq !== this.histSeq) return false
    const current = (id: string | undefined) => id !== undefined && !!this.hist.version(id)?.current
    let r: HistoryRoute = {
      ...(route.from !== undefined ? { from: route.from } : {}),
      ...(route.version !== undefined ? { version: route.version } : {}),
    }
    // Diff with the version marked current is Diff with current (the canonical route)
    if (r.from !== undefined && current(r.version)) r = { from: r.from }
    // View of the current version: the document loaded
    if (r.from === undefined && (r.version === undefined || current(r.version))) {
      if (this.history || this.hist.original !== undefined) await this.closeWith(cause === 'load' ? 'api' : cause)
      return true
    }
    const h = this.history
    if (h && h.status === 'ready' && h.from === r.from && h.version === r.version) return true
    this.histCause = cause
    this.histAt = at && ('entry' in at || 'file' in at) ? { entry, file } : undefined
    const info = await this.hist.open(r, target)
    return info !== undefined && seq === this.histSeq
  }

  /**
   * Watch the target's list while in history; resolves once its first page settled. False: a newer history call, a
   * host load (it drops the lists) or the controller destroyed stopped the wait.
   */
  private watchTarget(entry: string | undefined, file: string | undefined, target: HistoryTarget): Promise<boolean> {
    const old = this.histTarget
    return new Promise<boolean>((resolve) => {
      let settled = false
      const done = (ok: boolean) => {
        if (settled) return
        settled = true
        offLoading()
        if (this.cancelWait === cancel) this.cancelWait = undefined
        resolve(ok)
      }
      const cancel = () => done(false)
      // a host load drops the lists: this list never answers
      const offLoading = this.session.on('loading', ({ generation }) => {
        if (!this.hist.owns(generation)) cancel()
      })
      this.cancelWait?.()
      this.cancelWait = cancel
      const stop = this.hist.watch(target, (l) => {
        if (l.status !== 'loading') done(true)
      })
      this.histTarget = { entry, file, target, stop }
      // the old watch goes after the new one started: the same target's list is kept
      old?.stop()
    })
  }

  private unwatchTarget(): void {
    this.histTarget?.stop()
    this.histTarget = undefined
  }

  /** the core's state changed: the controller's history state, the `history` and `state` events */
  private onHistory(c: HistoryChange): void {
    const cause = c.cause === 'load' ? 'load' : this.histCause
    if (!c.state) {
      this.history = undefined
      this.savedView = undefined
      this.histAt = undefined
      this.absent = false
      this.unwatchTarget()
      this.emit('history', { state: undefined, cause })
      this.changed()
      return
    }
    if (!this.history) {
      this.savedView = { mode: this.mode, entry: this.entry, file: this.file, cycle: this.cycle }
      this.absent = false
    }
    const original = this.hist.original ?? this.session.input
    const changes = original !== undefined && sidesOf(original).before !== undefined
    const st = c.state
    this.history = {
      ...(st.from !== undefined ? { from: st.from } : {}),
      ...(st.version !== undefined ? { version: st.version } : {}),
      mode: st.mode,
      status: st.status,
      ...(st.error ? { error: { ...st.error } } : {}),
      changes,
      ...(this.absent ? { absent: true } : {}),
    }
    this.emit('history', { state: { ...this.history }, cause })
    this.changed()
  }

  // ------------------------------------------------------------------------------------------------ navigation

  /** a file whose overview can be shown: a ready file of a workspace of several files, in the mode shown */
  private overviewFile(file: string | undefined): string | undefined {
    const files = this.loaded?.files
    if (file === undefined || !files || files.length < 2) return undefined
    const f = files.find((x) => x.id === file)
    return f?.state === 'ready' && this.session.outline(this.mode, f.id) ? f.id : undefined
  }

  navigate(t: { entry?: string; mode?: Mode; file?: string }): void {
    const l = this.loaded
    if (!l) return
    const previous = { entry: this.entry, mode: this.mode, ...(this.file !== undefined ? { file: this.file } : {}) }
    if (t.mode && (t.mode === 'after' || l.summary)) this.mode = t.mode
    if ('entry' in t) this.entry = t.entry
    // a file's overview: no entry; an entry opened, or the overview asked for without a file, leaves it
    if (t.file !== undefined && t.entry === undefined) {
      this.entry = undefined
      this.file = this.overviewFile(t.file)
    } else if ('entry' in t) this.file = undefined
    // a file the version shown does not have: the workspace's overview
    else if (this.file !== undefined) this.file = this.overviewFile(this.file)
    this.lastNav = t
    this.seq++
    this.stopped = undefined
    this.pendingStep = undefined
    this.refreshAbsent()
    this.emit('navigate', { entry: this.entry, mode: this.mode, ...(this.file !== undefined ? { file: this.file } : {}), previous })
    this.changed()
    this.fetchChanges()
  }

  /** no lines connected: the change list of the open entry from the session (with lines, it comes with them) */
  private fetchChanges(): void {
    const id = this.entry
    const l = this.loaded
    if (this.targetOf() || this.mode !== 'diff' || !id || !l?.summary?.entries.has(id) || this.groupsFor === id) return
    void this.session.changes([id]).then(
      (m) => {
        if (this.loaded === l && this.entry === id && this.mode === 'diff' && this.groupsFor !== id) this.setGroups(id, m.get(id) ?? [])
      },
      () => undefined,
    )
  }

  /** @internal the open entry's change list arrived: previous / next counts it */
  setGroups(entry: string, groups: readonly ChangeGroup[]): void {
    this.groups = groups
    this.groupsFor = entry
    this.stopped = undefined
    const pending = this.pendingStep
    this.pendingStep = undefined
    const k = pending !== undefined && entry === this.entry ? this.steps().findIndex((g) => g.key === pending) : -1
    if (k >= 0) this.stopped = { position: k + 1, total: this.steps().length }
    this.emit('changes', { entry, groups })
    if (entry === this.entry) this.emit('position', this.change)
  }

  /** @internal the lines of the open entry are being drawn again: no change list, no position yet */
  opening(): number {
    this.groups = []
    this.groupsFor = undefined
    this.stopped = undefined
    return ++this.seq
  }

  /**
   * @internal the lines drawn changed without new lines (an option picked, a block opened or closed): previous / next
   * steps through the change list, which stays, so it goes on from where it stopped (a reveal opens what it needs)
   */
  linesShown(): void {
    if (!this.stopped && this.targetOf()) this.emit('position', this.change)
  }

  /** the changes previous / next steps through changed (other change types kept): it starts again */
  private restops(): void {
    this.stopped = undefined
    this.emit('position', this.change)
    this.changed()
  }

  setLayout(layout: Layout): void {
    this.layout = layout
    this.emit('layout', { layout })
    this.changed()
  }

  setWordDiff(on: boolean): void {
    if (!!on === this.wordDiff) return
    this.wordDiff = !!on
    this.emit('wordDiff', { on: this.wordDiff })
    this.changed()
  }

  setChangeMarks(marks: ChangeMarks): void {
    const m: ChangeMarks = marks === 'added-removed' ? 'added-removed' : 'changed'
    if (m === this.changeMarks) return
    this.changeMarks = m
    this.emit('changeMarks', { marks: m })
    this.changed()
  }

  setFilters(types: DiffType[]): void {
    this.filters = new Set(types)
    this.stopped = undefined
    this.emit('filters', { types: this.types })
    this.restops()
  }

  setShowUnchanged(show: boolean): void {
    this.foldUnchanged(!show)
  }

  private foldUnchanged(on: boolean): void {
    if (on === this.hideUnchanged) return
    this.hideUnchanged = on
    this.emit('showUnchanged', { show: !on })
    this.changed()
  }

  setTheme(theme: Theme): void {
    this.theme = theme
    this.emit('theme', { theme, applied: this.appliedTheme, system: false })
    this.changed()
  }

  private onMedia = () => {
    if (this.theme !== 'system') return
    this.emit('theme', { theme: this.theme, applied: this.appliedTheme, system: true })
    this.changed()
  }

  nextChange(dir: 1 | -1 = 1): { position: number; total: number } | undefined {
    const id = this.entry
    if (!this.targetOf() || id === undefined) return undefined
    const list = this.steps()
    const n = list.length
    const at = this.stopped && this.stopped.total === n ? this.stopped.position : 0
    const k = !n ? -1 : at ? (at - 1 + dir + n) % n : dir === 1 ? 0 : n - 1
    this.stopped = { position: k + 1, total: n }
    this.emit('position', this.stopped)
    this.changed()
    if (k >= 0) void this.revealChange(id, list[k]!)
    return this.stopped
  }

  /** a change of the open entry's list revealed (a click on the list, a step): previous / next goes on from it */
  private stepTo(entry: string, change: ChangeGroup | string): void {
    if (typeof change === 'string' || entry !== this.entry) return
    // the list not here yet (the entry is opening): its position once it arrives
    if (entry !== this.groupsFor) {
      this.pendingStep = change.key
      return
    }
    const list = this.steps()
    const k = list.findIndex((g) => g.key === change.key)
    if (k < 0 || this.stopped?.position === k + 1) return
    this.stopped = { position: k + 1, total: list.length }
    this.emit('position', this.stopped)
    this.changed()
  }

  async reveal(entry: string, pointer: string | string[]): Promise<boolean> {
    const l = this.loaded
    const pointers = typeof pointer === 'string' ? [pointer] : pointer
    if (!l || !pointers.length || !this.session.outline(this.mode)?.entries.has(entry)) return false
    if (this.entry !== entry) this.navigate({ entry })
    const seq = this.seq
    const mode = this.mode
    const current = () => seq === this.seq && this.entry === entry && this.mode === mode && this.loaded === l
    return this.locateAndReveal(entry, pointers, mode, current)
  }

  async revealHit(hit: DocHit, query?: SearchQuery | string): Promise<boolean> {
    if (query !== undefined) this.setHighlight(query)
    // a text only the earlier version has, while a version is shown: that version
    if (this.loaded?.summary && this.mode !== 'diff') {
      const want = hit.side === 'before' ? 'before' : hit.side === 'after' ? 'after' : this.mode
      if (want !== this.mode) this.navigate({ mode: want, entry: hit.entry })
    }
    if (!this.session.outline(this.mode)?.entries.has(hit.entry)) return false
    return this.reveal(hit.entry, hit.pointer)
  }

  setHighlight(query: SearchQuery | string | undefined): void {
    const q = typeof query === 'string' ? (query.trim() ? { text: query.trim() } : undefined) : query?.text.trim() ? query : undefined
    if (
      q?.text === this.highlight?.text &&
      q?.caseSensitive === this.highlight?.caseSensitive &&
      q?.wholeWord === this.highlight?.wholeWord
    )
      return
    this.highlight = q
    this.emit('highlight', q)
  }

  async revealChange(entry: string, change: ChangeGroup | string, o: { usage?: number } = {}): Promise<boolean> {
    const l = this.loaded
    if (!l?.summary || !this.session.outline('diff')?.entries.has(entry)) return false
    let pointers = typeof change === 'string' ? [change] : [...change.pointers]
    // the usage asked for first, the others after it (one of them may draw nothing)
    const u = o.usage ?? 0
    if (u > 0 && u < pointers.length) pointers = [...pointers.slice(u), ...pointers.slice(0, u)]
    if (!pointers.length) return false
    if (this.entry !== entry || this.mode !== 'diff') this.navigate({ entry, mode: 'diff' })
    this.stepTo(entry, change)
    const seq = this.seq
    const current = () => seq === this.seq && this.entry === entry && this.mode === 'diff' && this.loaded === l
    return this.locateAndReveal(entry, pointers, 'diff', current)
  }

  /**
   * The line of the first pointer drawn, located in the worker and scrolled to (a part not laid out that holds it is
   * opened first, then it is asked again). False when it draws nothing, the view moved on meanwhile, or the session
   * could not answer (a reload or destroy in flight): a reveal never rejects.
   */
  private async locateAndReveal(entry: string, pointers: string[], mode: Mode, live: () => boolean): Promise<boolean> {
    // a later reveal (the next step, another click) wins: this one stops
    const rev = ++this.revealSeq
    const current = () => rev === this.revealSeq && live()
    const opened = this.opened(entry)
    try {
      for (let tries = 0; tries < 8; tries++) {
        const r = await this.session.locate(entry, pointers, { mode, opened })
        if (!current() || !r.key) return false
        const t = this.targetOf()
        if (!t) return false
        if (r.open) {
          if (!(await t.openPart(entry, r.open, current))) return false
          if (!current()) return false
          continue
        }
        return await t.revealLine(entry, r.key, r.part, current)
      }
    } catch {
      return false
    }
    return false
  }

  // ------------------------------------------------------------------------------------------------ responses

  /** @internal follow the responses of the lines drawn (undefined: none) */
  follow(view: LinesView | undefined): void {
    if (view === this.followed) return
    this.offResponses?.()
    this.offResponses = undefined
    this.followed = view
    if (view) this.offResponses = view.onResponses((r) => this.respond(r))
    this.emit('lines', { view })
    if (view) this.respond(view.responses())
  }

  private respond(r: ResponsesState | undefined): void {
    this.responses = r
    this.emit('response', r)
    this.changed()
  }

  pickResponse(status: string): boolean {
    const v = this.followed ?? this.lines
    const r = v?.responses()
    if (!v || !r) return false
    if (r.list) return r.responses.some((x) => x.status === status)
    return v.pickResponse(status)
  }

  destroy(): void {
    // work in flight (a reveal, an entry opening) stops
    this.seq++
    this.destroyed = true
    this.histSeq++
    this.cancelWait?.()
    this.unwatchTarget()
    this.hist.dispose(false)
    for (const f of this.off) f()
    this.off = []
    this.offResponses?.()
    this.offResponses = undefined
    this.media?.removeEventListener('change', this.onMedia)
    this.listeners.clear()
    this.targets.length = 0
  }
}

/**
 * A controller of a session: the state the components connected share (`{ controller }` on `createSidebar`,
 * `createChangesBar`, `createExamples`, `createEntryView`). It follows the session's loads; destroying it leaves the
 * session as it is.
 */
export function createController(session: Session, options: ControllerOptions = {}): Controller {
  return new ControllerImpl(session, options)
}

/** @internal the implementation behind a controller a host passes */
export const implOf = (c: Controller): ControllerImpl => c as ControllerImpl
