// History mode's routes (task 007 D-08, D-11, D-12, D-16, D-17): what the controller and the embed share around the
// headless core. An open waits for a host load in flight and for the target's first page (labels, the version marked
// current), makes a Diff with the current version canonical, treats View of the current version as the exit and the
// route already shown as a no-op; a newer open, close, host load or provider stops an older one. The state and the
// `history` event have the controller's shapes. The shell says where an open happens (its entry and file, or an `at`),
// what the target of a place is, and what history mode replaced (the hooks).
import { type HistoryChange, HistoryMode, type HistoryProvider, type HistoryRoute, type HistoryTarget, sidesOf } from '../session/history'
import type { Session } from '../session/session'
import type { HistoryAt, HistoryState } from './controller'

export type HistoryCause = 'user' | 'api' | 'load'

/** where an open happens: an entry (by key) and a file, as the shell names them */
export interface HistoryPlace {
  entry: string | undefined
  file: string | undefined
}

export interface HistoryRoutesHooks {
  /** the place of an open: the one `at` names, else the shell's own */
  place(at: HistoryAt | undefined): HistoryPlace
  /** the history target of a place */
  targetFor(place: HistoryPlace): HistoryTarget
  /** the shell is still at the place history mode was opened for (its target is kept: the version may lack it) */
  isCurrent(place: HistoryPlace): boolean
  /** the open entry is in neither version shown (the state's `absent`) */
  absent(): boolean
  /** a history load is about to start at `at` (an `at` that names an entry or a file; undefined: the shell's place) */
  opening?(at: HistoryPlace | undefined): void
  /** history mode starts: the core reports its first state, the original still loaded */
  entered?(): void
  /** history mode ended (restored, or a host load) */
  ended?(): void
  /** the state changed (undefined: ended) */
  emit(e: { state: HistoryState | undefined; cause: HistoryCause }): void
}

const keyOf = (t: HistoryTarget) => `${t.kind}\u0000${t.file ?? ''}\u0000${t.entry?.id ?? ''}\u0000${t.address}`

export class HistoryRoutes {
  readonly core: HistoryMode
  /** history mode's state (undefined: the document loaded); the shell may update `absent` */
  state: HistoryState | undefined
  /** what moved history last: the cause of its loads */
  cause: HistoryCause = 'api'
  /** bumped by every open, close and provider change: an older open stops */
  private seq = 0
  /** stops an open waiting for its target's first page */
  private cancelWait: (() => void) | undefined
  /** the target history mode was opened for, and the watch on its list kept while in history (labels, current) */
  private watched: { key: string; place: HistoryPlace; target: HistoryTarget; stop: () => void } | undefined
  private disposed = false
  private readonly offCore: () => void

  constructor(
    private readonly session: Session,
    provider: HistoryProvider | undefined,
    private readonly hooks: HistoryRoutesHooks,
  ) {
    this.core = new HistoryMode(session, provider)
    this.offCore = this.core.on((c) => this.onCore(c))
  }

  /** the target of the open place; in history mode the one opened while the shell stays on it */
  target(): HistoryTarget {
    const w = this.watched
    if (this.state && w && this.hooks.isCurrent(w.place)) return w.target
    return this.hooks.targetFor(this.hooks.place(undefined))
  }

  setProvider(p: HistoryProvider | undefined): void {
    this.seq++
    this.cancelWait?.()
    this.cause = 'api'
    this.unwatch()
    // history mode ends: the core restores the original (or stops an open still reading)
    this.core.setProvider(p)
  }

  /** open a route; the list watched for it is let go when the call ends outside history mode */
  async open(route: HistoryRoute, at: HistoryAt | undefined, cause: HistoryCause): Promise<boolean> {
    const seq = ++this.seq
    try {
      return await this.openRoute(seq, route, at, cause)
    } finally {
      if (seq === this.seq && !this.state && this.core.original === undefined) this.unwatch()
    }
  }

  async close(cause: 'user' | 'api'): Promise<void> {
    this.seq++
    this.cancelWait?.()
    if (!this.state && this.core.original === undefined) return
    this.cause = cause
    await this.core.close()
  }

  /** stop everything; `restore`: a version shown gives the original back to the session (D-28) */
  dispose(restore: boolean): void {
    if (this.disposed) return
    this.disposed = true
    this.seq++
    this.cancelWait?.()
    this.unwatch()
    this.offCore()
    this.core.dispose(restore)
  }

  /** a session with a document (a failed reload keeps the last one) */
  private hasDocument(): boolean {
    const st = this.session.state
    return st !== 'empty' && st !== 'destroyed' && !(st === 'error' && !this.session.info)
  }

  private async openRoute(seq: number, route: HistoryRoute, at: HistoryAt | undefined, cause: HistoryCause): Promise<boolean> {
    this.cancelWait?.()
    if (this.disposed || !this.hasDocument()) return false
    // a host load in flight (not one of history's): its document is the one history starts from
    if (!this.state && this.session.state === 'loading') {
      await this.session.whenReady().catch(() => undefined)
      if (seq !== this.seq || !this.hasDocument()) return false
    }
    const named = !!at && ('entry' in at || 'file' in at)
    const place = this.hooks.place(at)
    const target = named ? this.hooks.targetFor(place) : this.target()
    // the target's first page: which version is current, and the labels (D-11, D-12)
    if (!(await this.watchTarget(place, target)) || seq !== this.seq) return false
    const current = (id: string | undefined) => id !== undefined && !!this.core.version(id)?.current
    let r: HistoryRoute = {
      ...(route.from !== undefined ? { from: route.from } : {}),
      ...(route.version !== undefined ? { version: route.version } : {}),
    }
    // Diff with the version marked current is Diff with current (the canonical route)
    if (r.from !== undefined && current(r.version)) r = { from: r.from }
    // View of the current version: the document loaded
    if (r.from === undefined && (r.version === undefined || current(r.version))) {
      if (this.state || this.core.original !== undefined) await this.close(cause === 'load' ? 'api' : cause)
      return true
    }
    const h = this.state
    if (h && h.status === 'ready' && h.from === r.from && h.version === r.version) return true
    this.cause = cause
    this.hooks.opening?.(named ? place : undefined)
    const info = await this.core.open(r, target)
    return info !== undefined && seq === this.seq
  }

  /**
   * Watch the target's list while in history; resolves once its first page settled. False: a newer call, a host load
   * (it drops the lists) or the shell destroyed stopped the wait.
   */
  private watchTarget(place: HistoryPlace, target: HistoryTarget): Promise<boolean> {
    const old = this.watched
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
        if (!this.core.owns(generation)) cancel()
      })
      this.cancelWait?.()
      this.cancelWait = cancel
      const stop = this.core.watch(target, (l) => {
        if (l.status !== 'loading') done(true)
      })
      this.watched = { key: keyOf(target), place, target, stop }
      // the old watch goes after the new one started: the same target's list is kept
      old?.stop()
    })
  }

  private unwatch(): void {
    this.watched?.stop()
    this.watched = undefined
  }

  /** the core's state changed: the state and the `history` event */
  private onCore(c: HistoryChange): void {
    const cause = c.cause === 'load' ? 'load' : this.cause
    if (!c.state) {
      this.state = undefined
      this.unwatch()
      this.hooks.ended?.()
      this.hooks.emit({ state: undefined, cause })
      return
    }
    if (!this.state) this.hooks.entered?.()
    const original = this.core.original ?? this.session.input
    const st = c.state
    this.state = {
      ...(st.from !== undefined ? { from: st.from } : {}),
      ...(st.version !== undefined ? { version: st.version } : {}),
      mode: st.mode,
      status: st.status,
      ...(st.error ? { error: { ...st.error } } : {}),
      changes: original !== undefined && sidesOf(original).before !== undefined,
      ...(this.hooks.absent() ? { absent: true } : {}),
    }
    this.hooks.emit({ state: { ...this.state }, cause })
  }
}
