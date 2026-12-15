/**
 * The changes bar: an entry's changes at a glance above its lines. Its status with the number of changes listed (one
 * badge that opens and closes the change list), a counter per change type that is
 * also a quick filter (a click shows that type only, again all; Shift / Ctrl / Cmd + click adds or removes one), the
 * side-by-side / inline switch, previous / next change with where the reader is (`k / N`), and the entry's change
 * list. The open list is a virtual list whose height the reader sets with a
 * handle under it (drag, arrow keys, Home / End; a double click resets it), kept page-wide as the sidebar's width is.
 * A row of the list: the change's severity dot, its description and ×N when it is seen at several usages; a click (or
 * Enter) asks for its line (each click the next usage). Data in, events out: the host decides what they do.
 */
import { DIFF_LABEL, DIFF_TYPES } from '../core/diff-types'
import { HeightIndex } from '../core/heights'
import type { ChangeGroup, DiffType } from '../core/types'
import { type Controller, type ControllerImpl, implOf } from './controller'
import { activeIn, inPath } from '../lines/root'
import { esc } from './html'
import { distinctOf } from './viewer/filters'
import { VirtualList } from './virtual-list'
import { cssPx, shownPath, watchMedia } from './adaptive'

export type ChangesLayout = 'side-by-side' | 'inline'

/** a row of the change list, px, without the token `--av-change-row-h` (D-19) */
export const CHANGE_ROW = 26
/** the change list's height: the fewest and the most rows it shows, and the default */
export const LIST_MIN_ROWS = 2
export const LIST_MAX_ROWS = 24
export const LIST_ROWS = 8
/** px per arrow key on the handle (Shift: four times as much) */
const STEP = CHANGE_ROW
const KEY = 'avChangesListHeight'

/** the list's height in px, within its bounds (whole rows not required: a reader may drag anywhere in between) */
export const clampListHeight = (h: number): number =>
  Math.round(Math.min(LIST_MAX_ROWS * CHANGE_ROW, Math.max(LIST_MIN_ROWS * CHANGE_ROW, h)))

/** the list height the reader chose on this site (undefined: none, or no storage) */
export function readListHeight(): number | undefined {
  try {
    const v = Number(localStorage.getItem(KEY))
    return v > 0 ? clampListHeight(v) : undefined
  } catch {
    return undefined
  }
}

/** keep the reader's list height (undefined: forget it) */
export function writeListHeight(h: number | undefined): void {
  try {
    if (h === undefined) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(Math.round(h)))
  } catch {
    /* private mode: this page only */
  }
}

export interface ChangesBarData {
  /** the entry's status (added, removed, changed); none or 'unchanged': not shown */
  status?: string
  /** distinct changes per change type, in `DIFF_TYPES` order (a change seen at several usages counts once) */
  counts?: readonly number[]
  /** the entry's change list, every type (the bar lists the ones `filters` keeps) */
  groups: readonly ChangeGroup[]
  /** the change types kept (default every type) */
  filters?: readonly DiffType[]
  /** the comparison's layout: the switch shows it; undefined: no switch */
  layout?: ChangesLayout
  /** replaced descriptions by words: the By words toggle shows it; undefined: no toggle */
  wordDiff?: boolean
  /** where previous / next stopped: `position` of `total` (0: none yet); undefined: no navigation */
  position?: { position: number; total: number }
  /** the entry's pointer: an inline change path is shown from there */
  base?: string
}

/** where a change is: not shown, in the row's tooltip (default), or on a second line of the row */
export type ChangePathDisplay = 'none' | 'tooltip' | 'inline'

export interface ChangesBarOptions {
  /** the list open at the start (default: closed; the status badge opens it) */
  expanded?: boolean
  /** the list's height in px at the start (default: the reader's, kept page-wide; else 8 rows) */
  listHeight?: number
  /** do not keep the reader's list height page-wide (default false: it is kept) */
  forgetHeight?: boolean
  /**
   * where each change is (its JSON path; a workspace: its address in the file that declares it): in the row's tooltip
   * ('tooltip', default), also on a second line under the description, from the entry ('inline'), or not at all
   */
  changePath?: ChangePathDisplay
  /**
   * a controller the bar works with (`createController`): it shows the open entry's changes in a comparison (hidden
   * otherwise), and its counters, layout switch, previous / next and change list act on the controller
   */
  controller?: Controller
}

export interface ChangesBarEvents {
  /** a counter was clicked: the change types to keep */
  filters: { types: DiffType[] }
  /** the layout switch */
  layout: { layout: ChangesLayout }
  /** the By words toggle: replaced descriptions by words on or off */
  wordDiff: { on: boolean }
  /** previous (-1) or next (1) change */
  step: { dir: 1 | -1 }
  /** a change of the list was clicked: its line, at that usage */
  reveal: { group: ChangeGroup; usage: number }
  /** the list was opened or closed */
  expand: { expanded: boolean }
  /** the reader resized the list (px) */
  resize: { height: number }
  /** `c` on a change of the list: its path (a workspace: its address), also written to the clipboard where allowed */
  copyPath: { group: ChangeGroup; path: string }
}

export interface ChangesBar {
  readonly root: HTMLElement
  /** draw the entry's changes (a new entry: its usage positions start again) */
  update(data: ChangesBarData): void
  /** where previous / next stopped (undefined: no navigation) */
  setPosition(position: { position: number; total: number } | undefined): void
  readonly expanded: boolean
  setExpanded(on: boolean): void
  /** the list's height in px (not kept as the reader's) */
  readonly listHeight: number
  setListHeight(px: number): void
  /** where each change is: 'none', 'tooltip' or 'inline' */
  setChangePath(display: ChangePathDisplay): void
  on<E extends keyof ChangesBarEvents>(event: E, cb: (e: ChangesBarEvents[E]) => void): () => void
  destroy(): void
}

let uid = 0

class ChangesBarPart implements ChangesBar {
  readonly root: HTMLElement
  private data: ChangesBarData = { groups: [] }
  /** the groups listed (the filters kept) */
  private groups: ChangeGroup[] = []
  private list: VirtualList | undefined
  /** the usage each change was last shown at */
  private usage = new Map<string, number>()
  private open: boolean
  /** the By words toggle had the focus when it was clicked: it gets it back after the redraw it causes */
  private refocusWords = false
  /** the list's height the reader or the host chose (undefined: the default, LIST_ROWS rows) */
  private chosenH: number | undefined
  /** the list's height, px: the one chosen, else LIST_ROWS rows (rows of the row drawn where there is no hover) */
  private get h(): number {
    return this.chosenH ?? clampListHeight(LIST_ROWS * (this.hoverNone.on ? this.rowH : this.base))
  }
  private set h(v: number) {
    this.chosenH = v
  }
  /** a one-line row, px: the token on the root (44 px on a coarse pointer), read at each draw */
  private base = CHANGE_ROW
  /** the pointer and hover of the device: the rows' height and how a tooltip path is drawn (D-19, D-20) */
  private coarse = watchMedia('(pointer: coarse)', () => this.redraw())
  private hoverNone = watchMedia('(hover: none)', () => this.redraw())
  /** drawn at least once (a media change draws again only then) */
  private drawn = false
  private listeners = new Map<string, Set<(e: any) => void>>()
  private readonly id = `av-cb-${++uid}`
  private drag: { y: number; h: number; id: number } | undefined
  private raf = 0
  private sig = ''
  /** where the host wants the change paths */
  private pathChosen: ChangePathDisplay
  /** where they are drawn: a tooltip is inline where there is no hover (D-20) */
  private get pathAt(): ChangePathDisplay {
    return shownPath(this.pathChosen, this.hoverNone.on)
  }
  /** the compact row of a phone (D-22): its menu holds the counts and By words */
  private compact = false
  /** the compact row's menu is open (kept across redraws) */
  private menu = false
  /** a change's row: one line, two with the path inline */
  private get rowH(): number {
    return this.pathAt === 'inline' ? Math.max(CHANGE_ROW * 2, this.base) : this.base
  }

  constructor(
    host: HTMLElement,
    private o: ChangesBarOptions = {},
  ) {
    this.root = document.createElement('div')
    this.root.className = 'av-cb'
    this.root.setAttribute('role', 'region')
    this.root.setAttribute('aria-label', 'Changes')
    host.appendChild(this.root)
    this.open = o.expanded ?? false
    this.pathChosen = o.changePath ?? 'tooltip'
    const chosen = o.listHeight ?? (!o.forgetHeight ? readListHeight() : undefined)
    this.chosenH = chosen === undefined ? undefined : clampListHeight(chosen)
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('keydown', this.onKey)
    this.root.addEventListener('pointerdown', this.onDown)
    this.root.addEventListener('dblclick', this.onDbl)
    if (o.controller) this.connect(implOf(o.controller), host)
  }

  private offCtl: (() => void)[] = []
  private standalone: HTMLElement | undefined

  /** connected: drawn from the controller's state, hidden while it has no entry's changes to show */
  private connect(ctl: ControllerImpl, host: HTMLElement) {
    if (!host.closest('.av-root')) {
      this.standalone = host
      host.classList.add('av-root', 'av-changes-root')
      host.dataset.theme = ctl.appliedTheme
    }
    const draw = () => {
      const d = barData(ctl)
      this.root.hidden = !d
      if (d) this.update(d)
    }
    this.offCtl.push(
      wireBar(this, ctl),
      ctl.on('load', draw),
      ctl.on('unload', draw),
      ctl.on('navigate', draw),
      ctl.on('filters', draw),
      ctl.on('layout', draw),
      ctl.on('wordDiff', draw),
      ctl.on('changes', draw),
      ctl.on('position', (p) => {
        if (!this.root.hidden) this.setPosition(p ?? { position: 0, total: 0 })
      }),
      ctl.on('theme', (t) => {
        if (this.standalone) this.standalone.dataset.theme = t.applied
      }),
    )
    draw()
  }

  private emit<E extends keyof ChangesBarEvents>(e: E, v: ChangesBarEvents[E]) {
    for (const cb of [...(this.listeners.get(e) ?? [])]) cb(v)
  }

  on<E extends keyof ChangesBarEvents>(event: E, cb: (e: ChangesBarEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  get expanded(): boolean {
    return this.open
  }

  get listHeight(): number {
    return this.h
  }

  private filters(): DiffType[] {
    return [...(this.data.filters ?? DIFF_TYPES)]
  }

  update(data: ChangesBarData): void {
    // another entry (another change list): the usages start again
    const sig = data.groups.map((g) => g.key).join('\n')
    if (sig !== this.sig) this.usage.clear()
    this.sig = sig
    this.data = data
    const keep = new Set(this.filters())
    this.groups = data.groups.filter((g) => keep.has(g.type))
    this.render()
  }

  setPosition(position: { position: number; total: number } | undefined): void {
    this.data = { ...this.data, ...(position ? { position } : {}) }
    if (!position) delete this.data.position
    const pos = this.root.querySelector('.av-cb-pos')
    if (pos && position) pos.textContent = posText(position)
    else this.render()
  }

  setExpanded(on: boolean): void {
    if (on === this.open) return
    this.open = on
    this.render()
  }

  setListHeight(px: number): void {
    this.h = clampListHeight(px)
    this.writeHeight()
  }

  setChangePath(display: ChangePathDisplay): void {
    if (display === this.pathChosen) return
    this.pathChosen = display
    this.render()
  }

  /**
   * @internal the compact row below 640 px (api-viewer-next#008 D-22): the status chip, summary dots, previous / next
   * and a "Filters and view options" button whose menu holds the type counts, By words and a note in place of the
   * layout switch. Off: the bar's own row, unchanged.
   */
  setCompact(on: boolean): void {
    if (on === this.compact) return
    this.compact = on
    this.root.classList.toggle('av-cb-compact', on)
    if (!on) this.showMenu(false)
    this.render()
  }

  /** the compact row's menu shown or hidden in place (no redraw: the focus stays where it is) */
  private showMenu(on: boolean, focusButton = false) {
    if (on !== this.menu) {
      this.menu = on
      const doc = this.root.ownerDocument
      if (on) doc.addEventListener('click', this.onOutside, true)
      else doc.removeEventListener('click', this.onOutside, true)
    }
    const more = this.root.querySelector<HTMLElement>('.av-cb-more')
    more?.setAttribute('aria-expanded', String(on))
    const m = this.root.querySelector<HTMLElement>('.av-cb-opts')
    if (m) m.hidden = !on
    if (focusButton) more?.focus()
  }

  /** a click outside the bar closes the menu; the focus goes back to its button */
  private onOutside = (ev: MouseEvent) => {
    if (!this.menu || inPath(ev, this.root)) return
    this.showMenu(false, true)
  }

  /** a pointer or hover change: drawn again with the rows it brings */
  private redraw() {
    if (this.drawn) this.render()
  }

  private render() {
    this.drawn = true
    this.base = cssPx(this.root, '--av-change-row-h', CHANGE_ROW)
    const d = this.data
    const filters = this.filters()
    const st = d.status && d.status !== 'unchanged' ? d.status : ''
    const counts = d.counts
      ? DIFF_TYPES.map((t, i) => {
          const n = d.counts![i] ?? 0
          if (!n) return ''
          const on = filters.includes(t)
          const only = on && filters.length === 1
          const tip = only ? `${DIFF_LABEL[t]}: show every type` : `${DIFF_LABEL[t]}: show only these (Shift+click: add or remove)`
          return `<button type="button" class="av-cnt av-cb-cnt${on ? '' : ' av-off'}" data-type="${t}" aria-pressed="${on}" title="${esc(tip)}" aria-label="${esc(`${n} ${DIFF_LABEL[t]}`)}"><span class="av-dot av-t-${t}"></span>${n.toLocaleString()}</button>`
        }).join('')
      : ''
    const layout = d.layout
      ? `<div class="av-cb-seg" role="group" aria-label="Layout">${(['side-by-side', 'inline'] as const)
          .map(
            (l) =>
              `<button type="button" class="av-cb-lay" data-layout="${l}" aria-pressed="${d.layout === l}">${l === 'inline' ? 'Inline' : 'Side by side'}</button>`,
          )
          .join('')}</div>`
      : ''
    const words =
      d.wordDiff !== undefined
        ? `<div class="av-cb-seg" role="group" aria-label="Description changes"><button type="button" class="av-cb-wd" aria-pressed="${d.wordDiff}" title="Mark the changed words inside changed descriptions">By words</button></div>`
        : ''
    const nav = d.position
      ? `<div class="av-cb-nav" role="group" aria-label="Changes in the lines"><button type="button" class="av-cb-step" data-dir="-1" title="Previous change (p)" aria-label="Previous change">↑</button><span class="av-cb-pos" aria-live="polite">${posText(d.position)}</span><button type="button" class="av-cb-step" data-dir="1" title="Next change (n)" aria-label="Next change">↓</button></div>`
      : ''
    const n = this.groups.length
    const open = this.expanded && n > 0
    // the status and the number of changes listed are one badge, which opens and closes the list
    const status = n
      ? `<button type="button" class="av-cb-exp av-status${st ? ` av-s-${esc(st)}` : ''}" aria-expanded="${open}" aria-controls="${this.id}" title="${open ? 'Hide' : 'Show'} the change list">${st ? `<span class="av-cb-st">${esc(st)}</span><span class="av-hidden">: </span>` : ''}<span class="av-cb-n">${n.toLocaleString()}</span><span class="av-hidden"> change${n === 1 ? '' : 's'}</span><span class="av-cb-chev" aria-hidden="true">${open ? '▾' : '▸'}</span></button>`
      : st
        ? `<span class="av-status av-s-${esc(st)}">${esc(st)}</span>`
        : ''
    const countsHtml = counts ? `<span class="av-cb-counts" role="group" aria-label="Filter by change type">${counts}</span>` : ''
    let row: string
    if (this.compact) {
      // the phone's row (D-22): the chip, the dots, previous / next, the menu with the filters and By words
      const dots = d.counts ? DIFF_TYPES.map((t, i) => (d.counts![i] ? `<i class="av-dot av-t-${t}"></i>` : '')).join('') : ''
      const note = d.layout ? '<p class="av-cb-note">Side by side needs a wider screen; changes are shown inline here.</p>' : ''
      const opts = countsHtml || words || note
      const mid = `${this.id}-opts`
      const more = opts
        ? `<button type="button" class="av-cb-more" aria-expanded="${this.menu}" aria-controls="${mid}" aria-label="Filters and view options" title="Filters and view options">${MORE_ICON}</button><div class="av-cb-opts" id="${mid}" role="group" aria-label="Filters and view options"${this.menu ? '' : ' hidden'}>${countsHtml ? `<span class="av-cb-oh" aria-hidden="true">Show only</span>${countsHtml}` : ''}${words}${note}</div>`
        : ''
      row =
        status || dots || nav || more
          ? `<div class="av-cb-row">${status}${dots ? `<span class="av-cb-sumdots" aria-hidden="true">${dots}</span>` : ''}${nav}${more}</div>`
          : ''
    } else {
      const tools = words || layout || nav ? `<span class="av-cb-tools">${words}${layout}${nav}</span>` : ''
      row = status || counts || tools ? `<div class="av-cb-row">${status}${countsHtml}${tools}</div>` : ''
    }
    const h = Math.min(this.h, n * this.rowH + 2)
    const list = open
      ? `<div class="av-cb-list" id="${this.id}"><div class="av-glist" style="height:${h}px"></div><div class="av-cb-grip" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Resize the change list" aria-valuemin="${LIST_MIN_ROWS * CHANGE_ROW}" aria-valuemax="${LIST_MAX_ROWS * CHANGE_ROW}" aria-valuenow="${this.h}" aria-valuetext="${rowsText(this.h)}" title="Drag to resize, double-click to reset"></div></div>`
      : ''
    this.list?.destroy()
    this.list = undefined
    const refocus =
      this.refocusWords ||
      (!!document.activeElement && document.activeElement.matches('.av-cb-wd') && this.root.contains(document.activeElement))
    this.refocusWords = false
    // the compact row: a control of the menu keeps the focus across the redraw a filter causes
    const act = activeIn(this.root)
    const back = this.compact && act && this.root.contains(act) ? controlOf(act) : undefined
    this.root.innerHTML = row + list
    if (refocus) this.root.querySelector<HTMLElement>('.av-cb-wd')?.focus()
    else if (back) this.root.querySelector<HTMLElement>(back)?.focus()
    if (this.menu && !this.root.querySelector('.av-cb-opts')) this.showMenu(false)
    this.root.hidden = !row
    const box = this.root.querySelector<HTMLElement>('.av-glist')
    if (box) {
      const gh = new HeightIndex()
      gh.build(this.groups.map(() => this.rowH))
      this.list = new VirtualList({
        host: box,
        label: 'Changes',
        heights: () => gh,
        count: () => this.groups.length,
        keyOf: (i) => this.groups[i]!.key,
        render: (el, i) => this.renderGroup(el, this.groups[i]!),
        overscanPx: 200,
      })
      // drawn once the list has its size
      requestAnimationFrame(() => this.list?.refresh())
    }
  }

  private renderGroup(el: HTMLElement, g: ChangeGroup): void {
    const pos = this.usage.get(g.key)
    const inline = this.pathAt === 'inline'
    el.className = `av-group${inline ? ' av-group-path' : ''}${g.unresolved && !g.pointers.length ? ' av-unres' : ''}`
    el.tabIndex = 0
    el.setAttribute('role', 'button')
    // where a shared definition declares it: a tooltip only (the list reads as the lines do, without "via")
    const at = g.origin ? ` · declared at ${g.origin}` : ''
    const where = this.pathAt === 'none' ? '' : `\n${changeAddress(g)}`
    el.title = (g.pointers.length ? 'Show this change' : 'Not located in the document') + at + where
    const desc = `<span class="av-cdesc">${esc(g.description)}</span>`
    const main = inline
      ? `<span class="av-cmain">${desc}<span class="av-cpath">${esc(pathText(g.pointers[pos ?? 0] ?? g.path, this.data.base))}</span></span>`
      : desc
    el.innerHTML = `<span class="av-dot av-t-${g.type}"></span>${main}${g.count > 1 ? `<span class="av-times" title="the same change at ${g.count} usages">×${g.count.toLocaleString()}${pos !== undefined ? ` · ${pos + 1}/${g.pointers.length}` : ''}</span>` : ''}`
  }

  /** the list's height on its element and the handle (one write per frame while dragging) */
  private writeHeight() {
    const box = this.root.querySelector<HTMLElement>('.av-glist')
    const grip = this.root.querySelector<HTMLElement>('.av-cb-grip')
    grip?.setAttribute('aria-valuenow', String(this.h))
    grip?.setAttribute('aria-valuetext', rowsText(this.h))
    if (!box) return
    box.style.height = `${Math.min(this.h, this.groups.length * this.rowH + 2)}px`
    this.list?.refresh()
  }

  private resized(h: number) {
    const next = clampListHeight(h)
    if (next === this.h) return
    this.h = next
    this.writeHeight()
    if (!this.o.forgetHeight) writeListHeight(this.h)
    this.emit('resize', { height: this.h })
  }

  private pick(el: HTMLElement) {
    const i = Number(el.dataset.i)
    const g = this.groups[i]
    if (!g) return
    // the next usage of a change seen at several places
    const pos = g.pointers.length > 1 ? ((this.usage.get(g.key) ?? -1) + 1) % g.pointers.length : 0
    if (g.pointers.length > 1) this.usage.set(g.key, pos)
    this.list?.refresh()
    this.emit('reveal', { group: g, usage: pos })
  }

  private onClick = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement
    if (t.closest('.av-cb-more')) {
      this.showMenu(!this.menu)
      return
    }
    const cnt = t.closest<HTMLElement>('.av-cb-cnt')
    if (cnt) {
      const type = cnt.dataset.type as DiffType
      const now = this.filters()
      let next: DiffType[]
      if (ev.shiftKey || ev.ctrlKey || ev.metaKey) next = now.includes(type) ? now.filter((x) => x !== type) : [...now, type]
      else next = now.length === 1 && now[0] === type ? [...DIFF_TYPES] : [type]
      if (!next.length) next = [...DIFF_TYPES]
      this.emit('filters', { types: DIFF_TYPES.filter((x) => next.includes(x)) })
      return
    }
    const wd = t.closest<HTMLElement>('.av-cb-wd')
    if (wd) {
      // the bar redraws for the new state: the focus stays on the toggle
      this.refocusWords = document.activeElement === wd
      this.emit('wordDiff', { on: wd.getAttribute('aria-pressed') !== 'true' })
      this.refocusWords = false
      return
    }
    const lay = t.closest<HTMLElement>('.av-cb-lay')
    if (lay) {
      if (lay.getAttribute('aria-pressed') !== 'true') this.emit('layout', { layout: lay.dataset.layout as ChangesLayout })
      return
    }
    const step = t.closest<HTMLElement>('.av-cb-step')
    if (step) {
      this.emit('step', { dir: Number(step.dataset.dir) === -1 ? -1 : 1 })
      return
    }
    if (t.closest('.av-cb-exp')) {
      this.open = !this.expanded
      this.render()
      this.root.querySelector<HTMLElement>('.av-cb-exp')?.focus()
      this.emit('expand', { expanded: this.open })
      return
    }
    const g = t.closest<HTMLElement>('.av-group[data-i]')
    if (g) this.pick(g)
  }

  private onKey = (ev: KeyboardEvent) => {
    const t = ev.target as HTMLElement
    // Escape closes the compact row's menu (consumed: an overlay around the bar stays open)
    if (ev.key === 'Escape' && this.menu) {
      ev.preventDefault()
      this.showMenu(false, true)
      return
    }
    if (t.classList.contains('av-cb-grip')) {
      const step = ev.shiftKey ? STEP * 4 : STEP
      let h: number
      if (ev.key === 'ArrowUp') h = this.h - step
      else if (ev.key === 'ArrowDown') h = this.h + step
      else if (ev.key === 'Home') h = LIST_MIN_ROWS * CHANGE_ROW
      else if (ev.key === 'End') h = LIST_MAX_ROWS * CHANGE_ROW
      else return
      ev.preventDefault()
      this.resized(h)
      return
    }
    const g = t.closest<HTMLElement>('.av-group[data-i]')
    if (g && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault()
      this.pick(g)
    } else if (g && ev.key === 'c' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      const group = this.groups[Number(g.dataset.i)]
      if (!group) return
      ev.preventDefault()
      const path = changeAddress(group)
      // a frame without clipboard access: the host has the event
      void navigator.clipboard?.writeText(path).catch(() => undefined)
      this.emit('copyPath', { group, path })
    }
  }

  private onDown = (ev: PointerEvent) => {
    const grip = (ev.target as HTMLElement).closest<HTMLElement>('.av-cb-grip')
    if (!grip || ev.button !== 0) return
    ev.preventDefault()
    this.drag = { y: ev.clientY, h: this.h, id: ev.pointerId }
    try {
      grip.setPointerCapture(ev.pointerId)
    } catch {
      /* a synthetic event: the moves still come to the handle */
    }
    this.root.classList.add('av-cb-resizing')
    grip.addEventListener('pointermove', this.onMove)
    grip.addEventListener('pointerup', this.onUp)
    grip.addEventListener('pointercancel', this.onUp)
  }

  private onMove = (ev: PointerEvent) => {
    const d = this.drag
    if (!d) return
    this.h = clampListHeight(d.h + ev.clientY - d.y)
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.writeHeight()
    })
  }

  private onUp = (ev: Event) => {
    const d = this.drag
    if (!d) return
    this.drag = undefined
    this.root.classList.remove('av-cb-resizing')
    const grip = ev.currentTarget as HTMLElement
    grip.removeEventListener('pointermove', this.onMove)
    grip.removeEventListener('pointerup', this.onUp)
    grip.removeEventListener('pointercancel', this.onUp)
    cancelAnimationFrame(this.raf)
    this.raf = 0
    const h = this.h
    this.h = d.h
    this.resized(h)
    this.writeHeight()
  }

  private onDbl = (ev: MouseEvent) => {
    if (!(ev.target as HTMLElement).closest('.av-cb-grip')) return
    this.resized(LIST_ROWS * CHANGE_ROW)
  }

  destroy(): void {
    this.coarse.off()
    this.hoverNone.off()
    this.showMenu(false)
    cancelAnimationFrame(this.raf)
    this.list?.destroy()
    this.list = undefined
    this.listeners.clear()
    for (const f of this.offCtl) f()
    this.offCtl = []
    if (this.standalone) {
      this.standalone.classList.remove('av-root', 'av-changes-root')
      delete this.standalone.dataset.theme
    }
    this.root.removeEventListener('click', this.onClick)
    this.root.removeEventListener('keydown', this.onKey)
    this.root.removeEventListener('pointerdown', this.onDown)
    this.root.removeEventListener('dblclick', this.onDbl)
    this.root.remove()
  }
}

/** the list's height as a reader hears it: rows of changes */
/** a change's full path: its address in a workspace (the file that declares it), else its JSON pointer */
export const changeAddress = (g: ChangeGroup): string => g.address ?? g.path

/** a pointer as a reader reads it, from `base` when it is under it: `requestBody › content › application/json` */
export function pathText(pointer: string, base?: string): string {
  const rest = base && pointer.startsWith(base + '/') ? pointer.slice(base.length + 1) : pointer.replace(/^\//, '')
  return rest
    .split('/')
    .map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~'))
    .join(' › ')
}

/** the compact row's "Filters and view options" button: three dots */
const MORE_ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>'

/** a control of the bar as a selector that finds it again after a redraw (undefined: not one) */
function controlOf(el: Element): string | undefined {
  const c = el.closest<HTMLElement>('.av-cb-cnt, .av-cb-wd, .av-cb-more, .av-cb-step, .av-cb-exp')
  if (!c) return undefined
  if (c.classList.contains('av-cb-cnt')) return `.av-cb-cnt[data-type="${c.dataset.type}"]`
  if (c.classList.contains('av-cb-step')) return `.av-cb-step[data-dir="${c.dataset.dir}"]`
  return c.classList.contains('av-cb-wd') ? '.av-cb-wd' : c.classList.contains('av-cb-more') ? '.av-cb-more' : '.av-cb-exp'
}

const rowsText = (h: number) => `${Math.round(h / CHANGE_ROW)} rows`

const posText = (p: { position: number; total: number }) =>
  `${p.position ? p.position.toLocaleString() : '–'} / ${p.total.toLocaleString()}`

/**
 * @internal the bar's data from a controller: the open entry's changes in a comparison (undefined: no bar, not the
 * changes or no entry)
 */
export function barData(ctl: ControllerImpl): ChangesBarData | undefined {
  const id = ctl.entry
  const s = ctl.mode === 'diff' && id !== undefined ? ctl.loaded?.summary?.entries.get(id) : undefined
  if (!s) return undefined
  return {
    status: s.status,
    // each change once, as the list has it (a change seen at several usages counts once)
    counts: distinctOf(s),
    groups: ctl.groupsOf(id),
    filters: [...ctl.filters],
    // the switch shows the layout drawn (inline where the shell is too narrow)
    layout: ctl.appliedLayout,
    wordDiff: ctl.wordDiff,
    position: ctl.change ?? { position: 0, total: 0 },
    ...baseOf(ctl, id!),
  }
}

/** the open entry's pointer in the merged document (a change's inline path starts there) */
const baseOf = (ctl: ControllerImpl, id: string): { base?: string } => {
  const p = ctl.session.entry(id, ctl.mode)?.pointer
  return p ? { base: p } : {}
}

/** @internal what the reader asks for in the bar goes to the controller; returns the unwiring */
export function wireBar(bar: ChangesBar, ctl: ControllerImpl): () => void {
  const offs = [
    // a change of the list: its line (the usage the list stepped to)
    bar.on('reveal', (r) => {
      if (ctl.entry) void ctl.revealChange(ctl.entry, r.group, { usage: r.usage })
    }),
    bar.on('filters', (f) => ctl.setFilters(f.types)),
    bar.on('layout', (l) => ctl.setLayout(l.layout)),
    bar.on('wordDiff', (w) => ctl.setWordDiff(w.on)),
    bar.on('step', (st) => void ctl.nextChange(st.dir)),
  ]
  return () => {
    for (const f of offs) f()
  }
}

/**
 * A changes bar in `host`: fed with `update(data)`, its events say what the reader asked for. With a controller it is
 * fed by the controller and acts on it.
 */
export function createChangesBar(host: HTMLElement, options: ChangesBarOptions = {}): ChangesBar {
  return new ChangesBarPart(host, options)
}
