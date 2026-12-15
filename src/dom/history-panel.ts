// The History panel of the examples block (task 007 D-03, D-18, D-20, D-25, D-31): one target's versions (an entry's,
// or the document's on the Overview), newest first, in rows of one fixed height. A click (Enter, Space) on a row views
// that version; the row's Diff icon (shown on hover and focus, always without hover) compares it with the current one.
// Badges: `current`, `viewing` (history View), `before` / `after` (history Diff, or a comparison's sides outside
// history mode). Load more pages; loading, empty and error states. A roving list: the active row's main button and its
// Diff icon are the list's Tab stops, ↑ / ↓ move between rows.
import type { HistoryList, HistoryRoute, HistoryTarget, HistoryVersion } from '../session/history'
import type { HistoryHost } from './controller'
import { esc } from './html'

/** what the panel's header shows of its target */
export interface HistoryHeadInfo {
  /** the entry's name (the Overview: the document's title) */
  title: string
  /** its badge, as the sidebar draws it */
  badge?: { text: string; tone: string }
}

export interface HistoryPanelOptions {
  host: HistoryHost
  /** the header of a target (undefined: no header) */
  describe(target: HistoryTarget): HistoryHeadInfo | undefined
  /** a comparison is shown (outside history mode its sides are badged before and after) */
  comparison(): boolean
}

export interface HistoryPanelEvents {
  /** a row's main button (View: `{ version }`) or its Diff icon (`{ from }`) was chosen */
  open: HistoryRoute
  /** the list changed (its count, its state) */
  change: HistoryList | undefined
}

const DIFF_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="M6 8.4v3.1a3 3 0 0 0 3 3h6.6"/><path d="M18 15.6V12"/></svg>'

const DAY = (() => {
  try {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
  } catch {
    return undefined
  }
})()
/** a version's date, medium style (an unreadable date as given) */
export const dayOf = (iso: string): string => {
  const d = new Date(iso)
  return DAY && !Number.isNaN(d.getTime()) ? DAY.format(d) : iso
}
/** a label that looks like a commit sha: monospace, muted */
const SHA = /^[0-9a-f]{7,40}$/i

const keyOf = (t: HistoryTarget) => `${t.kind}\u0000${t.file ?? ''}\u0000${t.entry?.id ?? ''}\u0000${t.address}`

/** the list's count: `30+` while more pages exist, else the number (undefined: no page yet) */
export function historyCount(l: HistoryList | undefined): string | undefined {
  if (!l || l.status !== 'ready') return undefined
  return `${l.versions.length}${l.next !== undefined ? '+' : ''}`
}

export class HistoryPanel {
  readonly root: HTMLElement
  /** the target's list as last reported (undefined: none watched) */
  list: HistoryList | undefined
  private target: HistoryTarget | undefined
  private stop: (() => void) | undefined
  /** the active row (the roving Tab stop), by version id */
  private active: string | undefined
  /** a key just handled a button: the click a browser may send after it is not a second press */
  private keyAt = 0
  /** Load more was pressed with the focus on it: the first row it adds takes the focus */
  private moreFrom: number | undefined
  private listeners = new Map<string, Set<(e: any) => void>>()

  constructor(
    host: HTMLElement,
    private o: HistoryPanelOptions,
  ) {
    this.root = host.ownerDocument.createElement('div')
    this.root.className = 'av-hs'
    host.appendChild(this.root)
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('keydown', this.onKey)
    this.root.addEventListener('focusin', this.onFocus)
  }

  on<E extends keyof HistoryPanelEvents>(event: E, cb: (e: HistoryPanelEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  private emit<E extends keyof HistoryPanelEvents>(e: E, v: HistoryPanelEvents[E]) {
    for (const cb of [...(this.listeners.get(e) ?? [])]) cb(v)
  }

  /** list a target (undefined: none); the same target is kept as it is */
  show(target: HistoryTarget | undefined): void {
    if (target && this.target && keyOf(target) === keyOf(this.target) && this.stop) return
    if (!target || !this.target || keyOf(target) !== keyOf(this.target)) {
      this.active = undefined
      this.moreFrom = undefined
    }
    this.watch(target)
  }

  /** watch the target again (a load or a provider change drops the lists and their watchers), and draw */
  refresh(): void {
    this.watch(this.target)
  }

  private watch(target: HistoryTarget | undefined): void {
    const old = this.stop
    this.stop = undefined
    this.target = target
    if (target && this.o.host.provided()) {
      // the new watch first: the same target's list is kept (not aborted by the old one leaving)
      this.stop = this.o.host.watch(target, (l) => {
        this.list = l
        this.render()
        this.emit('change', l)
      })
    } else {
      this.list = undefined
      this.render()
      this.emit('change', undefined)
    }
    old?.()
  }

  destroy(): void {
    this.stop?.()
    this.stop = undefined
    this.root.removeEventListener('click', this.onClick)
    this.root.removeEventListener('keydown', this.onKey)
    this.root.removeEventListener('focusin', this.onFocus)
    this.listeners.clear()
    this.root.remove()
  }

  // ------------------------------------------------------------------------------------------------ drawing

  /** draw the list again (history mode changed: the badges) */
  render(): void {
    const l = this.list
    const t = this.target
    if (!l || !t) {
      this.root.innerHTML = ''
      return
    }
    // the focus in the list is put back on the same row's same part
    const focused = this.root.ownerDocument.activeElement as HTMLElement | null
    const inside = !!focused && this.root.contains(focused)
    const back = inside
      ? {
          v: focused!.closest<HTMLElement>('[data-v]')?.dataset.v,
          part: focused!.classList.contains('av-hs-diff') ? 'diff' : focused!.classList.contains('av-hs-more') ? 'more' : 'main',
        }
      : undefined
    const what = t.kind === 'overview' ? 'the document' : 'this entry'
    let body: string
    if (l.status === 'loading')
      body = `<div class="av-hs-skel" role="status" aria-busy="true" aria-label="Loading history">${'<div class="av-hs-sk"><i></i><i></i><i></i></div>'.repeat(4)}</div>`
    else if (l.status === 'error')
      body =
        `<div class="av-hs-state"><p class="av-hs-err" role="alert"><b>History could not be loaded</b> <span>${esc(l.error ?? '')}</span></p>` +
        `<button type="button" class="av-hs-btn" data-act="hs-retry">Retry</button></div>`
    else if (l.status === 'none' || !l.versions.length) body = `<p class="av-hs-none lb-xs-none">No history for ${what}.</p>`
    else body = this.listHtml(l, t)
    this.root.innerHTML = this.headHtml(l, t) + body
    this.tabbable()
    if (this.moreFrom !== undefined && l.more === undefined && l.status === 'ready') {
      const at = this.moreFrom
      this.moreFrom = undefined
      const row = this.root.querySelectorAll<HTMLElement>('li.av-hs-i')[at]
      const main = row?.querySelector<HTMLElement>('button.av-hs-main')
      if (main) return main.focus({ preventScroll: false })
    }
    if (!back) return
    if (back.part === 'more') {
      const more = this.root.querySelector<HTMLElement>('button.av-hs-more')
      if (more) more.focus({ preventScroll: true })
      return
    }
    const li = [...this.root.querySelectorAll<HTMLElement>('li.av-hs-i')].find((x) => x.dataset.v === back.v)
    const to =
      li?.querySelector<HTMLElement>(back.part === 'diff' ? 'button.av-hs-diff' : 'button.av-hs-main') ?? li?.querySelector('button')
    to?.focus({ preventScroll: true })
  }

  private headHtml(l: HistoryList, t: HistoryTarget): string {
    const info = this.o.describe(t)
    if (!info) return ''
    const n = l.status === 'ready' ? l.versions.length : undefined
    const count =
      n === undefined || (!n && l.next === undefined)
        ? ''
        : `${n}${l.next !== undefined ? '+' : ''} version${n === 1 && l.next === undefined ? '' : 's'}`
    const badge = info.badge
      ? `<span class="av-sb-m av-tok-${esc(info.badge.tone)}" data-b="${esc(info.badge.text)}" aria-hidden="true"></span>`
      : ''
    return (
      `<div class="av-hs-hd">${badge}<span class="av-hs-hd-t" title="${esc(info.title)}">${esc(info.title)}</span>` +
      `<span class="av-hs-hd-n">${count}</span></div>`
    )
  }

  /** the sides history mode shows: the version viewed, or Diff's before and after (current: the row marked current) */
  private sides(versions: readonly HistoryVersion[]) {
    const st = this.o.host.state()
    const current = versions.find((v) => v.current)?.id
    if (!st) {
      const cmp = this.o.comparison()
      return {
        tags: (v: HistoryVersion) => [
          ...(v.current ? ['current'] : []),
          ...(cmp && v.current ? ['after'] : []),
          ...(cmp && v.before ? ['before'] : []),
        ],
        viewing: undefined,
        before: undefined as string | undefined,
        after: undefined as string | undefined,
      }
    }
    const view = st.mode === 'view' ? st.version : undefined
    const before = st.mode === 'diff' ? st.from : undefined
    const after = st.mode === 'diff' ? (st.version ?? current) : undefined
    return {
      tags: (v: HistoryVersion) => [
        ...(v.current ? ['current'] : []),
        ...(view !== undefined && v.id === view ? ['viewing'] : []),
        ...(before !== undefined && v.id === before ? ['before'] : []),
        ...(after !== undefined && v.id === after ? ['after'] : []),
      ],
      viewing: view,
      before,
      after,
    }
  }

  private listHtml(l: HistoryList, t: HistoryTarget): string {
    const vs = l.versions
    const s = this.sides(vs)
    // the rows between Diff's two sides (newest first: between their indexes)
    const ia = s.after !== undefined ? vs.findIndex((v) => v.id === s.after) : -1
    const ib = s.before !== undefined ? vs.findIndex((v) => v.id === s.before) : -1
    const lo = Math.min(ia, ib)
    const hi = Math.max(ia, ib)
    const ranged = ia >= 0 && ib >= 0
    const name = t.kind === 'overview' ? (this.o.describe(t)?.title ?? 'the document') : (t.entry?.id ?? '')
    let rows = ''
    vs.forEach((v, i) => {
      const tags = s.tags(v)
      const on = tags.some((x) => x !== 'current')
      const cls = 'av-hs-i' + (v.current ? ' av-hs-cur' : '') + (on ? ' av-hs-on' : '') + (ranged && i > lo && i < hi ? ' av-hs-range' : '')
      const date = dayOf(v.date)
      const meta = [date, v.author, v.message].filter((x): x is string => !!x)
      // the main button's name is its text (label, badges, date · author · message: the whole message)
      const lab = `<span class="av-hs-lab${SHA.test(v.label) ? ' av-hs-sha' : ''}">${esc(v.label)}</span>`
      // spaces between the parts (not drawn in the flex lines): the name reads `v2.0.0 viewing 5 Mar 2026 · Bob · …`
      const badges = tags.map((x) => ` <span class="av-hs-tag av-hs-tag-${x}">${x}</span>`).join('')
      const metaHtml = meta.map((x) => esc(x)).join(' · ')
      const cmp = `Compare ${v.label} with the current version`
      const diff = v.current
        ? ''
        : `<button type="button" class="av-hs-diff" tabindex="-1" data-act="hs-diff" aria-label="${esc(cmp)}" title="${esc(cmp)}">${DIFF_ICON}</button>`
      rows +=
        `<li class="${cls}" data-v="${esc(v.id)}">` +
        `<button type="button" class="av-hs-main" tabindex="-1" data-act="hs-view"` +
        `${s.viewing !== undefined && v.id === s.viewing ? ' aria-current="true"' : ''}${v.message ? ` title="${esc(v.message)}"` : ''}>` +
        `<span class="av-hs-l1">${lab}${badges}</span> <span class="av-hs-meta">${metaHtml}</span></button>` +
        `<span class="av-hs-acts">${diff}</span></li>`
    })
    let foot: string
    if (l.more === 'loading')
      foot = `<button type="button" class="av-hs-more" data-act="hs-more" aria-busy="true"><span class="av-hs-spin" aria-hidden="true"></span>Loading…</button>`
    else if (l.error !== undefined)
      foot =
        `<div class="av-hs-state"><p class="av-hs-err" role="alert"><b>More versions could not be loaded</b> <span>${esc(l.error)}</span></p>` +
        `<button type="button" class="av-hs-btn" data-act="hs-retry">Retry</button></div>`
    else if (l.next !== undefined) foot = `<button type="button" class="av-hs-more" data-act="hs-more">Load more</button>`
    else foot = '<p class="av-hs-end">End of history</p>'
    return `<ol class="av-hs-list" aria-label="${esc(`Versions of ${name}`)}">${rows}</ol>${foot}`
  }

  /** a roving list: the active row's main button and its Diff icon are reached by Tab (the first row by default) */
  private tabbable(): void {
    const rows = [...this.root.querySelectorAll<HTMLElement>('li.av-hs-i')]
    if (!rows.length) return
    const on = rows.find((r) => r.dataset.v === this.active) ?? rows[0]!
    this.active = on.dataset.v
    for (const r of rows) for (const b of r.querySelectorAll<HTMLElement>('button')) b.tabIndex = r === on ? 0 : -1
  }

  // ------------------------------------------------------------------------------------------------ events

  private act(b: HTMLElement): void {
    const act = b.dataset.act
    const t = this.target
    if (act === 'hs-retry') {
      if (t) this.o.host.retry(t)
      return
    }
    if (act === 'hs-more') {
      if (!t || this.list?.more) return
      if (this.root.ownerDocument.activeElement === b) this.moreFrom = this.list?.versions.length
      this.o.host.more(t)
      return
    }
    const v = b.closest<HTMLElement>('li.av-hs-i')?.dataset.v
    if (v === undefined) return
    this.active = v
    if (act === 'hs-view') this.emit('open', { version: v })
    else if (act === 'hs-diff') this.emit('open', { from: v })
  }

  private onClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('button[data-act]')
    if (!b || !this.root.contains(b)) return
    // the click a browser sends for a key the keydown handled already
    if (e.detail === 0 && Date.now() - this.keyAt < 500) return
    this.act(b)
  }

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    const inRow = t.matches?.('button.av-hs-main, button.av-hs-diff')
    if ((e.key === 'Enter' || e.key === ' ') && t.matches?.('button[data-act]')) {
      e.preventDefault()
      this.keyAt = Date.now()
      this.act(t)
      return
    }
    if (!inRow) return
    const mains = [...this.root.querySelectorAll<HTMLElement>('li.av-hs-i > button.av-hs-main')]
    const li = t.closest('li.av-hs-i')
    const at = mains.findIndex((m) => m.parentElement === li)
    let to: HTMLElement | undefined
    if (e.key === 'ArrowDown') to = mains[at + 1]
    else if (e.key === 'ArrowUp') to = mains[at - 1]
    else if (e.key === 'Home') to = mains[0]
    else if (e.key === 'End') to = mains.at(-1)
    else return
    e.preventDefault()
    to?.focus({ preventScroll: false })
  }

  /** the row focused becomes the active one: its main button and Diff icon are the Tab stops */
  private onFocus = (e: FocusEvent) => {
    const t = e.target as HTMLElement
    if (!t.matches?.('button.av-hs-main, button.av-hs-diff')) return
    const v = t.closest<HTMLElement>('li.av-hs-i')?.dataset.v
    if (v === undefined || v === this.active) return
    this.active = v
    this.tabbable()
  }
}
