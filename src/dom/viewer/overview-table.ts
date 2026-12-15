// The overview's endpoints table: the document's head, then every entry of the sidebar's tree as a row of a tree grid
// (name, method, path, description; a comparison: its changes), grouped as the sidebar groups,
// under the sidebar's change filters. An entry opens to its whole description and its changes (asked for when it
// opens); a click on a change shows it at its line. A virtual list on the component's own scroller: a document of
// thousands of operations draws only the rows in view.
import { activeIn } from '../../lines/root'
import { ClickGuard } from '../../lines/click-guard'
import { DIFF_LABEL, DIFF_TYPES } from '../../core/diff-types'
import { HeightIndex } from '../../core/heights'
import type { ChangeGroup, DiffType } from '../../core/types'
import type { Mode, Session } from '../../session/session'
import type { EntryFacts } from '../../worker/facts'
import { esc } from '../html'
import { changeAddress, type ChangePathDisplay, pathText } from '../changes-bar'
import type { Filtered } from '../sidebar-tree'
import { distinctOf } from './filters'
import { VirtualList } from '../virtual-list'
import { cssPx, shownPath, watchMedia } from '../adaptive'
import { pathHtml, SHORT_DESCRIPTION, type SortColumn, type TableRow, tableRows, type TableSort } from './overview'

interface OverviewTableHost {
  session: Session
  mode(): Mode
  /** the sidebar's tree under its change filters (no search) */
  filtered(): Filtered | undefined
  /** the change types listed */
  types(): ReadonlySet<DiffType>
  /** the head's HTML (title, stats, a comparison's totals) */
  headHtml(): string
  /** open an entry */
  open(entry: string): void
  /** a workspace: open a file's overview (a row of the files table) */
  openFile?(file: string): void
  /** open an entry at one of its changes */
  revealChange(entry: string, change: ChangeGroup): void
  /** where a change is: not shown, in the tooltip, or after its description */
  changePath?(): ChangePathDisplay
}

/** the rows' heights without the tokens (D-19); `head` and `desc` are first guesses (measured) */
const H: Record<TableRow['k'], number> = { head: 240, cols: 32, group: 32, entry: 34, desc: 48, change: 28, note: 28 }
/** the rows' heights from the tokens on the root (44 px rows on a coarse pointer), else `H` */
const heightsOf = (el: Element): Record<TableRow['k'], number> => {
  const change = cssPx(el, '--av-ovt-change-h', H.change)
  return {
    ...H,
    cols: cssPx(el, '--av-ovt-cols-h', H.cols),
    group: cssPx(el, '--av-ovt-group-h', H.group),
    entry: cssPx(el, '--av-ovt-entry-h', H.entry),
    change,
    note: change,
  }
}
/** an entry's card before it is measured (a phone, api-viewer-next#008 D-23) */
const CARD = 88
const STATUS_LABEL: Record<string, string> = { added: 'Added', removed: 'Removed', changed: 'Changed' }
const CHEVRON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
const FOLDER =
  '<svg class="av-sb-fi" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/></svg>'

/** a workspace's file (its group row) */
const FILE =
  '<svg class="av-sb-fi" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3h7.5l4.5 4.5v12a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-15a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3v5h5"/></svg>'

let uid = 0

/** the column headers: their sort column (none: not sortable), label and class */
const COLUMNS: { col?: SortColumn; label: string; cls?: string; diff?: boolean }[] = [
  { label: 'Open', cls: 'av-ovt-x0' },
  { col: 'name', label: 'Name' },
  { col: 'method', label: 'Method' },
  { col: 'path', label: 'Path' },
  { label: 'Description', cls: 'av-ovt-hd' },
  { col: 'changes', label: 'Changes', diff: true },
]
const SORT_ICON =
  '<svg class="av-ovt-si" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path class="av-ovt-su" d="M5 1l3 3.5H2z"/><path class="av-ovt-sd" d="M5 9L2 5.5h6z"/></svg>'

export class OverviewTable {
  readonly el: HTMLElement
  private list: VirtualList
  private vp: HTMLElement
  private heights = new HeightIndex()
  private rows: TableRow[] = []
  private open = new Set<string>()
  private changes = new Map<string, ChangeGroup[]>()
  private facts: ReadonlyMap<string, EntryFacts> | undefined
  /** the load and mode the facts are for */
  private factsFor = ''
  /** the keyboard cursor (a row index) */
  private cur = -1
  private diff = false
  private uid = `av-ovt-${++uid}`
  /** the column the entries are sorted by (undefined: the sidebar's order) */
  private sort: TableSort | undefined
  /** the column of the header row the keyboard is on (← → on the header row) */
  private sortCur = 1
  /** the column headers kept at the top of the view while the table scrolls under them */
  private sticky: HTMLElement
  /** a phone: the entries are cards (measured), no column headers */
  private cards = false
  /** the cards' measured heights by row key (kept across rebuilds while cards show) */
  private cardH = new Map<string, number>()
  /** the rows' heights now (the tokens, read at each build) */
  private hs = H
  /** the pointer and hover of the device: the rows' heights and how a tooltip path is drawn (D-19, D-20) */
  private coarse = watchMedia('(pointer: coarse)', () => this.build())
  private hoverNone = watchMedia('(hover: none)', () => this.build())

  constructor(
    host: HTMLElement,
    private h: OverviewTableHost,
  ) {
    this.el = document.createElement('div')
    this.el.className = 'av-ovt'
    host.append(this.el)
    this.list = new VirtualList({
      host: this.el,
      label: 'Overview',
      keys: false,
      heights: () => this.heights,
      count: () => this.rows.length,
      keyOf: (i) => this.rows[i]!.key,
      render: (el, i) => this.renderRow(el, i),
      isVariable: (i) => {
        const k = this.rows[i]?.k
        return k === 'head' || k === 'desc' || (this.cards && k === 'entry')
      },
      onMeasured: (i, hh) => {
        this.heights.set(i, hh)
        if (this.cards && this.rows[i]?.k === 'entry') this.cardH.set(this.rows[i]!.key, hh)
      },
      overscanPx: 400,
      className: 'av-ovt-rows',
      // in the frame that draws the rows: the sticky headers show once the header row is above the top
      onWindow: () => this.placeSticky(),
    })
    this.vp = this.list.sc.viewport
    this.sticky = document.createElement('div')
    this.sticky.className = 'av-ovt-sticky'
    this.sticky.setAttribute('aria-hidden', 'true')
    this.sticky.hidden = true
    this.vp.append(this.sticky)
    this.sticky.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-sort]')
      if (b) this.sortBy(b.dataset.sort as SortColumn)
    })
    this.vp.setAttribute('role', 'treegrid')
    this.vp.setAttribute('aria-label', 'Endpoints')
    // selecting text over a row opens nothing
    const guard = new ClickGuard(this.vp)
    this.vp.addEventListener('click', (ev) => guard.allow(ev) && this.onClick(ev))
    this.vp.addEventListener('keydown', (ev) => this.onKey(ev))
    this.vp.addEventListener('focus', () => {
      if (this.cur < 0) this.cur = this.rows.findIndex((r) => r.k === 'entry')
      this.markCur()
    })
    this.vp.addEventListener('blur', () => this.markCur())
  }

  // ---------------------------------------------------------------------------------------------- state

  /** @internal the table's scroll offset (px) */
  get scrollY(): number {
    return this.list.sc.y
  }

  /** @internal scroll the table to an offset (history mode's restore) */
  setScrollY(y: number): void {
    this.list.sc.scrollTo(y)
    this.list.sc.flush()
  }

  /** a new document or mode: opened rows and loaded changes go, the table scrolls to its top */
  reset(): void {
    this.open.clear()
    this.changes = new Map()
    this.facts = undefined
    this.factsFor = ''
    this.cur = -1
    this.sort = undefined
    this.list.sc.scrollTo(0)
  }

  /** the sort in use (undefined: the sidebar's order) */
  get sorting(): TableSort | undefined {
    return this.sort ? { ...this.sort } : undefined
  }

  /** sort by a column: ascending, then descending, then the sidebar's order again (undefined: that order at once) */
  sortBy(col: SortColumn | undefined): void {
    const s = this.sort
    this.sort = !col ? undefined : s?.col !== col ? { col, dir: 'asc' } : s.dir === 'asc' ? { col, dir: 'desc' } : undefined
    this.build()
  }

  /** the header cells (the header row and its sticky copy) */
  private headerHtml(sticky: boolean): string {
    return COLUMNS.filter((c) => !c.diff || this.diff)
      .map((c, k) => {
        const on = !!c.col && this.sort?.col === c.col
        const sort = on ? (this.sort!.dir === 'asc' ? 'ascending' : 'descending') : 'none'
        const cls = [c.cls, on ? 'av-ovt-sorted' : '', !sticky && k === this.sortCur ? 'av-ovt-hcur' : ''].filter(Boolean).join(' ')
        const label = c.cls === 'av-ovt-x0' ? `<span class="av-hidden">${c.label}</span>` : c.label
        const inner = c.col
          ? `<button type="button" class="av-ovt-sort" data-sort="${c.col}" tabindex="-1" title="Sort by ${c.label.toLowerCase()}">${label}${SORT_ICON}</button>`
          : label
        return sticky
          ? `<span${cls ? ` class="${cls}"` : ''}${c.col ? ` data-s="${sort}"` : ''}>${inner}</span>`
          : `<span role="columnheader"${c.col ? ` aria-sort="${sort}"` : ''}${cls ? ` class="${cls}"` : ''}>${inner}</span>`
      })
      .join('')
  }

  /** the sticky headers: shown while the header row is above the top of the view (placed in the frame that draws) */
  private placeSticky(): void {
    const at = this.rows[1]?.k === 'cols' ? this.heights.offsetOf(1) : -1
    const show = at >= 0 && this.list.sc.y > at
    if (show !== !this.sticky.hidden) this.sticky.hidden = !show
  }

  /**
   * @internal the entries as cards below 640 px (api-viewer-next#008 D-23): their rows are measured while cards show,
   * the column headers take no room; off: the table's fixed heights again. Rows, keys and order do not change.
   */
  setCards(on: boolean): void {
    if (on === this.cards) return
    this.cards = on
    this.cardH.clear()
    this.el.classList.toggle('av-ovt-cards', on)
    this.build()
  }

  /** draw again (the tree, the filters or the types changed); the position stays */
  render(): void {
    const s = this.h.session
    this.diff = this.h.mode() === 'diff' && !!s.info?.summary
    this.el.classList.toggle('av-ovt-diff', this.diff)
    // the facts of the mode drawn (one request per load and mode), drawn when they come
    const key = s.info ? `${s.info.generation}|${this.h.mode()}` : ''
    if (key && key !== this.factsFor) {
      this.factsFor = key
      this.facts = undefined
      // `data-facts`: 1 once the descriptions and parameters are drawn (a host or a test waits for it)
      this.el.dataset.facts = '0'
      const done = (f: ReadonlyMap<string, EntryFacts> | undefined) => {
        if (this.factsFor !== key) return
        this.facts = f
        this.el.dataset.facts = '1'
        this.build()
      }
      s.facts(this.h.mode()).then(done, () => done(undefined))
    }
    this.build()
  }

  /** the rows again, every row in view patched */
  private build(): void {
    const f = this.h.filtered()
    const H = (this.hs = heightsOf(this.el))
    const head = this.heights.size && this.rows[0]?.k === 'head' ? this.heights.heightOf(0) : H.head
    this.rows = f
      ? tableRows({
          filtered: f,
          diff: this.diff,
          open: this.open,
          changes: this.changes,
          facts: this.facts,
          types: this.h.types(),
          sort: this.sort && (this.sort.col !== 'changes' || this.diff) ? this.sort : undefined,
        })
      : []
    const hs = new Float64Array(this.rows.length)
    this.rows.forEach((r, i) => {
      hs[i] = r.k === 'head' ? head : !this.cards ? H[r.k] : r.k === 'entry' ? (this.cardH.get(r.key) ?? CARD) : r.k === 'cols' ? 0 : H[r.k]
    })
    this.heights.build(hs)
    this.vp.setAttribute('aria-rowcount', String(this.rows.length))
    if (this.cur >= this.rows.length) this.cur = this.rows.length - 1
    this.list.refresh()
    this.sticky.innerHTML = `<div class="av-ovt-row av-ovt-cols">${this.headerHtml(true)}</div>`
    this.placeSticky()
    this.markCur()
  }

  /** open or close an entry row; its changes are asked for the first time it opens */
  private toggle(i: number, open?: boolean): void {
    const r = this.rows[i]
    if (r?.k !== 'entry' || !r.expandable) return
    const want = open ?? !r.open
    // a card opens its entry, it does not unfold (its toggle is not shown)
    if (want === r.open || (want && this.cards)) return
    if (want) this.open.add(r.key)
    else this.open.delete(r.key)
    if (want && this.diff && r.l.status !== 'unchanged' && !this.changes.has(r.l.id)) {
      // asked once per load: an answer for an older load goes to that load's map, never drawn
      const into = this.changes
      const id = r.l.id
      const got = (g: ChangeGroup[]) => {
        into.set(id, g)
        if (into === this.changes) this.build()
      }
      void this.h.session.changes([id]).then(
        (m) => got(m.get(id) ?? []),
        () => got([]),
      )
    }
    this.build()
  }

  // ---------------------------------------------------------------------------------------------- events

  private rowOf(ev: Event): number {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-i]')
    return el && this.vp.contains(el) ? Number(el.dataset.i) : -1
  }

  private onClick(ev: MouseEvent): void {
    const i = this.rowOf(ev)
    const r = this.rows[i]
    if (!r) return
    const t = ev.target as HTMLElement
    this.cur = i
    this.markCur()
    if (r.k === 'head') {
      // a description's link is the shell's (followLinks), a schema link's `data-entry` included
      if (t.closest('a[data-av-link]')) return
      // a workspace's files table: a file opens its own overview; a document-level entry that changed: its lines
      const f = t.closest<HTMLElement>('[data-file]')
      if (f) this.h.openFile?.(f.dataset.file!)
      const d = t.closest<HTMLElement>('[data-entry]')
      if (d) {
        ev.preventDefault()
        this.h.open(d.dataset.entry!)
      }
    } else if (r.k === 'cols') {
      const b = t.closest<HTMLElement>('[data-sort]')
      if (b) this.sortBy(b.dataset.sort as SortColumn)
    } else if (r.k === 'entry') {
      if (this.cards) {
        ev.preventDefault()
        this.h.open(r.l.id)
      } else if (t.closest('.av-ovt-x')) this.toggle(i)
      else if (t.closest('.av-ovt-name')) {
        ev.preventDefault()
        this.h.open(r.l.id)
      } else if (r.expandable) this.toggle(i)
      else this.h.open(r.l.id)
    } else if (r.k === 'change') this.h.revealChange(r.l.id, r.g)
  }

  private onKey(ev: KeyboardEvent): void {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return
    // a workspace's files table: Enter or Space on a file's row opens its overview
    const file = (ev.target as HTMLElement).closest?.<HTMLElement>('[data-file]')
    if (file && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault()
      if (file.dataset.file !== undefined) this.h.openFile?.(file.dataset.file)
      return
    }
    // the head's document-level entries: Enter opens one at its lines
    const doc = (ev.target as HTMLElement).closest?.<HTMLElement>('.av-ov-docopen')
    if (doc && ev.key === 'Enter') {
      ev.preventDefault()
      this.h.open(doc.dataset.entry!)
      return
    }
    const r = this.rows[this.cur]
    const page = Math.max(1, Math.floor(this.list.sc.view / this.hs.entry) - 1)
    const parentOf = (row: TableRow | undefined) => (row && 'parent' in row ? row.parent : undefined)
    // the header row: ← → move between the columns that sort, Enter or Space sorts by the one the cursor is on
    if (r?.k === 'cols' && ['ArrowLeft', 'ArrowRight', 'Enter', ' '].includes(ev.key)) {
      const cols = COLUMNS.filter((c) => !c.diff || this.diff)
      const sortable = cols.map((c, k) => (c.col ? k : -1)).filter((k) => k >= 0)
      const at = Math.max(0, sortable.indexOf(this.sortCur))
      if (ev.key === 'ArrowLeft') this.sortCur = sortable[Math.max(0, at - 1)]!
      else if (ev.key === 'ArrowRight') this.sortCur = sortable[Math.min(sortable.length - 1, at + 1)]!
      else this.sortBy(cols[sortable[at]!]!.col)
      this.list.refresh()
      this.markCur()
      ev.preventDefault()
      return
    }
    switch (ev.key) {
      case 'ArrowDown':
        this.moveTo(this.cur + 1)
        break
      case 'ArrowUp':
        this.moveTo(this.cur - 1)
        break
      case 'PageDown':
        this.moveTo(this.cur + page)
        break
      case 'PageUp':
        this.moveTo(this.cur - page)
        break
      case 'Home':
        this.moveTo(0)
        break
      case 'End':
        this.moveTo(this.rows.length - 1)
        break
      case 'ArrowRight':
        if (r?.k === 'entry' && r.expandable && !r.open) this.toggle(this.cur, true)
        else if (r?.k === 'entry' && r.open) this.moveTo(this.cur + 1)
        break
      case 'ArrowLeft': {
        const p = parentOf(r)
        if (r?.k === 'entry' && r.open) this.toggle(this.cur, false)
        else if (p) this.moveTo(this.rows.findIndex((x) => x.key === p))
        break
      }
      case 'Enter':
        if (r?.k === 'entry') this.h.open(r.l.id)
        else if (r?.k === 'change') this.h.revealChange(r.l.id, r.g)
        break
      case ' ':
        if (r?.k === 'entry') this.toggle(this.cur)
        else if (r?.k === 'change') this.h.revealChange(r.l.id, r.g)
        break
      default:
        return
    }
    ev.preventDefault()
  }

  private moveTo(i: number): void {
    if (!this.rows.length) return
    this.cur = Math.max(0, Math.min(this.rows.length - 1, i))
    const y = this.heights.offsetOf(this.cur)
    this.list.sc.reveal(y, y + this.heights.heightOf(this.cur), 'nearest')
    this.list.sc.flush()
    this.markCur()
  }

  /** the keyboard cursor: a ring on its row while the grid has the focus (aria-activedescendant) */
  private markCur(): void {
    const focus = activeIn(this.vp) === this.vp
    for (const el of this.list.stack.children)
      el.classList.toggle('av-ovt-cur', focus && Number((el as HTMLElement).dataset.i) === this.cur)
    if (focus && this.cur >= 0) this.vp.setAttribute('aria-activedescendant', `${this.uid}-${this.cur}`)
    else this.vp.removeAttribute('aria-activedescendant')
  }

  // ---------------------------------------------------------------------------------------------- drawing

  private cols(): number {
    return this.diff ? 6 : 5
  }

  private renderRow(el: HTMLElement, i: number): void {
    const r = this.rows[i]!
    el.id = `${this.uid}-${i}`
    el.setAttribute('role', 'row')
    el.setAttribute('aria-rowindex', String(i + 1))
    el.removeAttribute('aria-expanded')
    el.removeAttribute('aria-level')
    el.removeAttribute('title')
    el.style.removeProperty('--d')
    const cur = i === this.cur && activeIn(this.vp) === this.vp ? ' av-ovt-cur' : ''
    const span = `role="gridcell" aria-colspan="${this.cols()}"`
    switch (r.k) {
      case 'head':
        el.className = 'av-ovt-head'
        el.innerHTML = `<div ${span} class="av-ov">${this.h.headHtml()}</div>`
        return
      case 'cols':
        el.className = `av-ovt-row av-ovt-cols${cur}`
        el.innerHTML = this.headerHtml(false)
        return
      case 'group': {
        const n = r.n
        el.className = `av-ovt-row av-ovt-group${cur}`
        el.setAttribute('aria-level', String(r.depth + 1))
        el.style.setProperty('--d', String(r.depth))
        if (n.f.title) el.title = n.f.title
        const dot =
          this.diff && n.top
            ? `<span class="av-dot av-t-${n.top}" title="Most severe change: ${DIFF_LABEL[n.top].toLowerCase()}"></span>`
            : ''
        el.innerHTML = `<div ${span} class="av-ovt-gc">${n.f.file ? FILE : FOLDER}<b>${esc(n.f.label)}</b><span class="av-ovt-n">${r.count}</span>${dot}</div>`
        return
      }
      case 'entry':
        return this.renderEntry(el, r, cur)
      case 'desc':
        el.className = `av-ovt-row av-ovt-sub av-ovt-descrow${cur}`
        el.setAttribute('aria-level', String(r.depth + 1))
        el.style.setProperty('--d', String(r.depth))
        el.innerHTML = `<span role="gridcell" class="av-ovt-x0"></span><div role="gridcell" aria-colspan="${this.cols() - 1}" class="av-ovt-full">${esc(r.text)}</div>`
        return
      case 'change': {
        const g = r.g
        el.className = `av-ovt-row av-ovt-sub av-ovt-change${cur}`
        el.setAttribute('aria-level', String(r.depth + 1))
        el.style.setProperty('--d', String(r.depth))
        const shown = shownPath(this.h.changePath?.() ?? 'tooltip', this.hoverNone.on)
        el.title =
          (g.pointers.length ? 'Show this change' : 'Not located in the document') + (shown === 'none' ? '' : `\n${changeAddress(g)}`)
        const base = shown === 'inline' ? this.h.session.entry(r.l.id, this.h.mode())?.pointer : undefined
        const path = shown === 'inline' ? `<span class="av-cpath av-ovt-cp">${esc(pathText(g.pointers[0] ?? g.path, base))}</span>` : ''
        el.innerHTML = `<span role="gridcell" class="av-ovt-x0"></span><div role="gridcell" aria-colspan="${this.cols() - 1}" class="av-ovt-cc"><span class="av-dot av-t-${g.type}" title="${DIFF_LABEL[g.type]}"></span><span class="av-ovt-cd">${esc(g.description)}</span>${path}</div>`
        return
      }
      case 'note':
        el.className = `av-ovt-row av-ovt-sub av-ovt-note${cur}`
        el.setAttribute('aria-level', String(r.depth + 1))
        el.style.setProperty('--d', String(r.depth))
        el.innerHTML = `<span role="gridcell" class="av-ovt-x0"></span><div role="gridcell" aria-colspan="${this.cols() - 1}">${esc(r.text)}</div>`
        return
    }
  }

  private renderEntry(el: HTMLElement, r: Extract<TableRow, { k: 'entry' }>, cur: string): void {
    const l = r.l
    const e = l.e
    el.className = `av-ovt-row av-ovt-entry${e.deprecated ? ' av-ovt-dep' : ''}${r.open ? ' av-ovt-open' : ''}${cur}`
    el.setAttribute('aria-level', String(r.depth + 1))
    el.style.setProperty('--d', String(r.depth))
    if (r.expandable) el.setAttribute('aria-expanded', String(r.open))
    const f = this.facts?.get(l.id)
    const x = r.expandable
      ? `<button type="button" class="av-ovt-x" tabindex="-1" aria-expanded="${r.open}" aria-label="${r.open ? 'Close' : 'Open'} ${esc(e.title)}: ${this.diff && l.status !== 'unchanged' ? 'changes' : 'description'}">${CHEVRON}</button>`
      : ''
    const d = f?.d ?? ''
    const short = d.length > SHORT_DESCRIPTION ? `${d.slice(0, SHORT_DESCRIPTION).replace(/\s+\S*$/, '')}…` : d
    const changes = this.diff ? `<span role="gridcell" class="av-ovt-ch">${this.changesHtml(l)}</span>` : ''
    // a path, a channel, a signature; nothing for what has none of its own (a schema, a type: its name is the path)
    const path = l.path === e.title ? '' : l.path
    el.innerHTML = `<span role="gridcell" class="av-ovt-x0">${x}</span><span role="gridcell" class="av-ovt-nc"><a class="av-ovt-name" href="#" data-entry="${esc(l.id)}" title="Open ${esc(e.title)}${e.deprecated ? ' (deprecated)' : ''}">${esc(e.title)}</a></span><span role="gridcell"><span class="av-sb-m av-tok-${esc(l.token)}" title="${esc(l.badgeTitle)}">${esc(l.badge)}</span></span><span role="gridcell" class="av-ovt-path"${path ? ` title="${esc(path)}"` : ''}>${pathHtml(path)}</span><span role="gridcell" class="av-ovt-d"${d ? ` title="${esc(f?.more ? `${d}…` : d)}"` : ''}>${esc(short)}</span>${changes}`
  }

  /** a comparison: the entry's status (added, removed) or its counts per change type listed */
  private changesHtml(l: Extract<TableRow, { k: 'entry' }>['l']): string {
    if (l.status === 'added' || l.status === 'removed') return `<span class="av-sb-st av-sb-${l.status}">${STATUS_LABEL[l.status]}</span>`
    const s = l.summary
    if (!s) return ''
    const types = this.h.types()
    // each change once, as the entry's change list has it
    const n = distinctOf(s)
    return DIFF_TYPES.map((t, i) =>
      n[i] && types.has(t) ? `<span class="av-cnt" title="${DIFF_LABEL[t]}"><span class="av-dot av-t-${t}"></span>${n[i]}</span>` : '',
    ).join('')
  }

  /** the row of an entry's first place (tests, a host) */
  rowsNow(): readonly TableRow[] {
    return this.rows
  }

  destroy(): void {
    this.coarse.off()
    this.hoverNone.off()
    this.factsFor = ''
    this.changes = new Map()
    this.list.destroy()
    this.el.remove()
  }
}
