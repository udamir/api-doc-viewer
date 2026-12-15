// The history bar (task 007 D-02, D-19, D-25, D-32): in history mode it takes the changes bar's slot. A History chip,
// View | Diff (a radiogroup with the changes bar's segment look), the version picker (View) or the before and after
// pickers with the swap button between them (Diff), a status line (polite live region; an error with Retry) and the
// exit (`Current version`, or `Back to changes` when the document was a comparison). In Diff the changes bar's own row
// stays under it (drawn by the shell). Every part acts on the controller's history; hidden outside history mode.
import { tabKey } from '../lines/example-view'
import { SegPop } from '../lines/seg-fit'
import type { HistoryList, HistoryRoute, HistoryTarget, HistoryVersion } from '../session/history'
import { type Controller, type ControllerImpl, type HistoryHost, type HistoryState, implOf } from './controller'
import { dayOf } from './history-panel'
import { esc } from './html'

export interface HistoryBarOptions {
  /** the controller whose history mode the bar shows and drives */
  controller: Controller
}

export interface HistoryBar {
  /** the bar's element (`.av-hb`): hidden outside history mode */
  readonly root: HTMLElement
  destroy(): void
}

/** @internal the viewer's extras: where the focus goes once the exit restored the document */
export interface HistoryBarInternal {
  afterExit?: () => void
  /**
   * the shell is narrower than 640 px (api-viewer-next#008): the pickers have a row of their own there, and a
   * picker's list takes that row's width
   */
  phone?: () => boolean
  /** the bar was drawn again (the shell's compact bar follows its subtitle) */
  drawn?: () => void
}

/** @internal what the viewer reads from its bar */
export interface HistoryBarPartApi extends HistoryBar {
  /** the compact bar's subtitle in history mode: `viewing v1.5.0`, `v1.5.0 → v2.0.0`; undefined outside it */
  subtitle(): string | undefined
}

/** @internal what a bar shows and drives: a history host (a controller's, the embed's), the theme, and redraws */
export interface HistoryBarSource {
  host: HistoryHost
  /** the theme applied (the pickers' lists take it) */
  theme(): 'light' | 'dark'
  /** called when the bar may need drawing again (the theme, the entry open); returns the unsubscribe */
  on(cb: () => void): () => void
}

const sourceOf = (ctl: ControllerImpl): HistoryBarSource => ({
  host: ctl.historyHost,
  theme: () => ctl.appliedTheme,
  on: (cb) => {
    const offs = [ctl.on('theme', cb), ctl.on('navigate', cb)]
    return () => offs.forEach((f) => f())
  },
})

const ic = (d: string, s = 14, w = 2) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const CLOCK = ic('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3 2"/>', 13)
const SWAP = ic('<path d="M7 4L3 8l4 4"/><path d="M3 8h14"/><path d="M17 20l4-4-4-4"/><path d="M21 16H7"/>')
const CHEV = ic('<path d="M6 9l6 6 6-6"/>', 10, 2.6)
const BACK = ic('<path d="M10 6l-6 6 6 6M4 12h16"/>', 12, 2.4)
const SHA = /^[0-9a-f]{7,40}$/i
const SWAP_TIP = 'Swap before and after'
const SWAP_OFF = 'Swap needs the current version in the list'

type Side = 'view' | 'before' | 'after'
const keyOf = (t: HistoryTarget) => `${t.kind}\u0000${t.file ?? ''}\u0000${t.entry?.id ?? ''}\u0000${t.address}`

class HistoryBarPart implements HistoryBarPartApi {
  readonly root: HTMLElement
  private host: HistoryHost
  private off: (() => void)[] = []
  private list: HistoryList | undefined
  private watched: { key: string; stop: () => void } | undefined
  /** the picker whose list is open */
  private side: Side | undefined
  private syncing = false
  private pop: SegPop

  constructor(
    parent: HTMLElement | undefined,
    private src: HistoryBarSource,
    private o: HistoryBarInternal = {},
  ) {
    this.host = src.host
    this.root = document.createElement('div')
    this.root.className = 'av-hb'
    this.root.setAttribute('role', 'region')
    this.root.setAttribute('aria-label', 'History')
    this.root.hidden = true
    parent?.appendChild(this.root)
    this.pop = new SegPop({
      theme: () => this.root.querySelector<HTMLElement>('.av-hb-th') ?? this.root,
      pick: (opt) => this.pick(opt),
      matchWidth: () => (this.o.phone?.() ? this.root.querySelector('.av-hb-picks') : undefined),
    })
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('keydown', this.onKey)
    this.off.push(
      this.host.on(() => this.sync()),
      src.on(() => this.sync()),
    )
    this.sync()
  }

  // ---------------------------------------------------------------- state

  private get state(): HistoryState | undefined {
    return this.host.state()
  }
  private label(id: string): string {
    return this.host.version(id)?.label ?? id
  }
  /** the row the open target's list marks current */
  private get currentRow(): HistoryVersion | undefined {
    return this.list?.versions.find((v) => v.current)
  }
  /** the after side's id (none: the current version, as the list names it) */
  private afterId(h: HistoryState): string | undefined {
    return h.version ?? this.currentRow?.id
  }
  private afterLabel(h: HistoryState): string {
    return h.version !== undefined ? this.label(h.version) : (this.currentRow?.label ?? 'current')
  }

  /** watch the open target's list while in history (labels, the picker's versions, the current row) */
  private sync(): void {
    if (this.syncing) return
    this.syncing = true
    try {
      const h = this.state
      const t = h ? this.host.target() : undefined
      const key = t ? keyOf(t) : undefined
      if (key !== this.watched?.key) {
        this.watched?.stop()
        this.watched = undefined
        this.list = undefined
        if (t && key) {
          const w: { key: string; stop: () => void } = { key, stop: () => undefined }
          this.watched = w
          w.stop = this.host.watch(t, (l) => {
            if (this.watched !== w) return
            this.list = l
            if (!this.syncing) this.render()
          })
        }
      }
    } finally {
      this.syncing = false
    }
    this.render()
  }

  subtitle(): string | undefined {
    const h = this.state
    if (!h) return undefined
    return h.mode === 'view' ? `viewing ${this.label(h.version ?? '')}` : `${this.label(h.from ?? '')} → ${this.afterLabel(h)}`
  }

  // ---------------------------------------------------------------- drawing

  private render(): void {
    const h = this.state
    if (this.pop.button && this.root.contains(this.pop.button)) this.pop.close()
    this.root.hidden = !h
    if (!h) {
      this.root.innerHTML = ''
      this.o.drawn?.()
      return
    }
    const active = document.activeElement
    const focusKey = active && this.root.contains(active) ? (active as HTMLElement).dataset.k : undefined
    const diff = h.mode === 'diff'
    const radio = (m: 'view' | 'diff', name: string) =>
      `<button type="button" role="radio" class="av-cb-lay" data-k="${m}" data-mode="${m}" aria-checked="${h.mode === m}" tabindex="${h.mode === m ? 0 : -1}">${name}</button>`
    const seg = `<div class="av-cb-seg av-hb-seg" role="radiogroup" aria-label="History mode">${radio('view', 'View')}${radio('diff', 'Diff')}</div>`
    const picks = diff
      ? `${this.picker('before', h.from)}${this.swapHtml(h)}${this.picker('after', h.version)}`
      : this.picker('view', h.version)
    const exitLabel = h.changes ? 'Back to changes' : 'Current version'
    const exitTip = h.changes ? 'Leave history mode and return to the changes' : 'Leave history mode and return to the current version'
    const theme = this.src.theme()
    this.root.innerHTML =
      `<span class="lb-theme lb-root av-hb-th" data-theme="${theme}" hidden></span>` +
      `<span class="av-hb-chip">${CLOCK}History</span>${seg}` +
      `<div class="av-hb-picks">${picks}<div class="lb-swpop" role="listbox" hidden></div></div>` +
      `<span class="av-hb-status" role="status" aria-live="polite" data-status="${h.status}">${this.statusHtml(h)}</span>` +
      (h.status === 'error' ? `<button type="button" class="av-hb-retry" data-k="retry">Retry</button>` : '') +
      `<button type="button" class="av-hb-exit" data-k="exit" aria-label="${exitLabel}" title="${exitTip}">${BACK}<span class="av-hb-exit-l">${exitLabel}</span></button>`
    if (focusKey) this.root.querySelector<HTMLElement>(`[data-k="${focusKey}"]`)?.focus({ preventScroll: true })
    this.o.drawn?.()
  }

  private labHtml(id: string | undefined, label: string): string {
    return `<span class="av-hb-lab${id !== undefined && SHA.test(label) ? ' av-hb-sha' : ''}">${esc(label)}</span>`
  }

  private picker(side: Side, id: string | undefined): string {
    const h = this.state!
    const label = side === 'after' ? this.afterLabel(h) : id !== undefined ? this.label(id) : ''
    const v =
      side === 'after' ? (id !== undefined ? this.host.version(id) : this.currentRow) : id !== undefined ? this.host.version(id) : undefined
    // the name holds the visible text (the side's badge, the label): `Before v2.0.0`, `After v3.0.0 current`
    const name = side === 'view' ? 'Version:' : side === 'before' ? 'Before' : 'After'
    const tag = side === 'view' ? '' : `<span class="av-hs-tag av-hs-tag-${side}">${side}</span>`
    const cur = v?.current ? '<span class="av-hs-tag av-hs-tag-current">current</span>' : ''
    const subText = side === 'view' && v ? `${dayOf(v.date)}${v.author ? ` · ${v.author}` : ''}` : ''
    const sub = subText ? `<span class="av-hb-sub">${esc(subText)}</span>` : ''
    const aria = `${name} ${label}${v?.current ? ' current' : ''}${subText ? ` ${subText}` : ''}`
    return `<button type="button" class="av-hb-pick" data-k="pick-${side}" data-side="${side}" data-act="pop" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(aria)}">${[tag, this.labHtml(id, label), cur, sub].filter(Boolean).join(' ')}${CHEV}</button>`
  }

  private swapHtml(h: HistoryState): string {
    const off = h.version === undefined && !this.currentRow
    const tip = off ? SWAP_OFF : SWAP_TIP
    return `<button type="button" class="av-hb-swap" data-k="swap" aria-label="${SWAP_TIP}" title="${tip}"${off ? ' aria-disabled="true"' : ''}>${SWAP}</button>`
  }

  private statusHtml(h: HistoryState): string {
    const what = h.mode === 'view' ? this.label(h.version ?? '') : `${this.label(h.from ?? '')} and ${this.afterLabel(h)}`
    if (h.status === 'loading') return esc(`Loading ${what}…`)
    if (h.status === 'error') {
      const name = h.mode === 'view' ? this.label(h.version ?? '') : `${this.label(h.from ?? '')} → ${this.afterLabel(h)}`
      return `<span class="av-hb-err">${esc(`${name} could not be loaded: ${h.error?.message ?? 'unknown error'}`)}</span>`
    }
    return esc(h.mode === 'view' ? `Showing ${what}` : `Comparing ${this.label(h.from ?? '')} with ${this.afterLabel(h)}`)
  }

  /** the open picker's options: the versions the open target's list has loaded, the other side disabled */
  private optionsHtml(side: Side): string {
    const h = this.state!
    const sel = side === 'view' ? h.version : side === 'before' ? h.from : this.afterId(h)
    const other = side === 'before' ? this.afterId(h) : side === 'after' ? h.from : undefined
    const vs = this.list?.versions ?? []
    const opts = vs
      .map((v) => {
        const on = v.id === sel
        const dis = v.id === other
        const meta = [dayOf(v.date), v.author].filter(Boolean).join(' · ')
        return `<div role="option" tabindex="-1" class="lb-swo av-hb-opt${on ? ' lb-on' : ''}" aria-selected="${on}"${dis ? ' aria-disabled="true"' : ''} data-act="hb-pick" data-id="${esc(v.id)}" title="${esc(v.message ?? v.label)}"><span class="lb-ck">${on ? '✓' : ''}</span><span class="lb-label">${esc(v.label)}${v.current ? ' <span class="av-hs-tag av-hs-tag-current">current</span>' : ''}</span><span class="av-hb-om">${esc(meta)}</span></div>`
      })
      .join('')
    const foot = this.list?.next !== undefined ? '<div class="av-hb-pf">Older versions: the History tab</div>' : ''
    return opts + foot
  }

  // ---------------------------------------------------------------- actions

  private open(route: HistoryRoute): void {
    void this.host.open(route)
  }

  private pick(opt: HTMLElement): void {
    const h = this.state
    const id = opt.dataset.id
    if (!h || id === undefined || opt.getAttribute('aria-disabled') === 'true') return
    const side = this.side
    if (side === 'view') this.open({ version: id })
    else if (side === 'before') this.open({ from: id, ...(h.version !== undefined ? { version: h.version } : {}) })
    else if (side === 'after' && h.from !== undefined) this.open({ from: h.from, version: id })
    this.root.querySelector<HTMLElement>(`[data-k="pick-${side}"]`)?.focus({ preventScroll: true })
  }

  private setMode(m: 'view' | 'diff'): void {
    const h = this.state
    if (!h || h.mode === m) return
    if (m === 'diff' && h.version !== undefined) this.open({ from: h.version })
    else if (m === 'view' && h.from !== undefined) {
      // the before side, or the after side when the before side is the current version
      const cur = this.host.version(h.from)?.current
      this.open(cur && h.version !== undefined ? { version: h.version } : { version: h.from })
    }
  }

  private swap(): void {
    const h = this.state
    if (!h || h.mode !== 'diff' || h.from === undefined) return
    if (h.version !== undefined) return this.open({ from: h.version, version: h.from })
    const cur = this.currentRow
    if (cur) this.open({ from: cur.id, version: h.from })
  }

  private onClick = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement
    const b = t.closest<HTMLElement>('button')
    if (!b || !this.root.contains(b)) return
    if (b.dataset.mode) return this.setMode(b.dataset.mode as 'view' | 'diff')
    if (b.classList.contains('av-hb-pick')) {
      const side = b.dataset.side as Side
      const src = this.root.querySelector<HTMLElement>('.av-hb-picks > .lb-swpop')!
      src.setAttribute('aria-label', side === 'view' ? 'Versions' : side === 'before' ? 'Before version' : 'After version')
      src.innerHTML = this.optionsHtml(side)
      this.side = side
      this.pop.toggle(b)
      return
    }
    if (b.classList.contains('av-hb-swap')) {
      if (b.getAttribute('aria-disabled') !== 'true') this.swap()
      return
    }
    if (b.classList.contains('av-hb-retry')) {
      const h = this.state
      if (h) this.open({ ...(h.from !== undefined ? { from: h.from } : {}), ...(h.version !== undefined ? { version: h.version } : {}) })
      return
    }
    if (b.classList.contains('av-hb-exit')) {
      void this.host.close().then(() => this.o.afterExit?.())
    }
  }

  private onKey = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLElement
    if (t.getAttribute('role') !== 'radio') return
    const next = tabKey(ev, t)
    if (!next) return
    ev.preventDefault()
    next.focus()
    next.click()
  }

  destroy(): void {
    for (const f of this.off) f()
    this.off = []
    this.watched?.stop()
    this.watched = undefined
    this.pop.destroy()
    this.root.removeEventListener('click', this.onClick)
    this.root.removeEventListener('keydown', this.onKey)
    this.root.remove()
  }
}

/** @internal the viewer's bar: not placed (the shell moves `root` to the pane shown) */
export function historyBarFor(ctl: ControllerImpl | HistoryBarSource, o: HistoryBarInternal = {}): HistoryBarPartApi {
  return new HistoryBarPart(undefined, 'historyHost' in ctl ? sourceOf(ctl) : ctl, o)
}

/** the history bar of a controller, for a custom shell (as `createChangesBar`): hidden outside history mode */
export function createHistoryBar(host: HTMLElement, options: HistoryBarOptions): HistoryBar {
  return new HistoryBarPart(host, sourceOf(implOf(options.controller)))
}
