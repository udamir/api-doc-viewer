/**
 * Stack: entries one under another, each a bar (method or kind badge, path, summary, its changes) that opens in place
 * to the entry's lines, the way a Swagger page lists operations. An entry's lines are built when it is first opened
 * (`load`), then kept while it is closed again. Used by the viewer's stacked display (a whole document, or the entries
 * an embedding names) and under a Protobuf file entry (its rpcs, after the file's own lines: `lead`).
 *
 * The stack scrolls itself: one scroller for the bars and the open entries, with one
 * scrollbar over the whole stack (a preview of its bars and open entries, or a thin bar with ticks). Only the items in view are in the DOM, each placed by a transform at its position;
 * an open entry's lines view is framed: the stack asks it to draw the part of it that shows. With the lines' examples
 * set to 'panel', an open entry with examples has its examples column beside its lines, placed with them in each frame.
 */
import { ClickGuard } from '../lines/click-guard'
import { badgeHtml, esc } from './html'
import type { EntryRef, EntrySummary } from '../core/types'
import { usageDirection } from '../core/usage-kinds'
import type { Mode, Session } from '../session/session'
import type { UsageLink } from '../worker/protocol'
import type { HistoryHost } from './controller'
import {
  emptyMarks,
  bucket,
  MARK_TYPES,
  type MarkType,
  type MinimapMarks,
  noPreview,
  sameBar,
  type ScrollMode,
  type ScrollOption,
  scrollOptions,
} from '../lines/minimap'
import { K, type PreviewLine, type PreviewRows, pushToken, resetLine, C as PC } from '../lines/preview'
import type { Line, TitleAction } from '../lines/model'
import { ActionsHtml } from '../lines/render'
import { documentTitle as titleOfParts, problemCounts, type ProblemCounts, sectionParts } from '../lines/parts'
import { AUTO_MAX, type ScrollHeight, Scroller } from '../lines/scroller'
import { isSource, type LinesSource } from '../lines/source'
import { LinesView, type LinesFrame, type LinesViewOptions } from '../lines/view'
import { DEFAULT_STYLE, examplesPlaceOf, onStyle, readStyle } from '../lines/style'
import { EntryColumn, EX_MIN_WIDTH, placeFor, STICK, stickTop } from './stack-examples'

export { problemCounts } from '../lines/parts'

/** a file's band in a workspace's stack: drawn above the file's first item */
export interface StackBand {
  file: string
  title: string
  /** the format's short name (OAS, ASYNC, GQL, PROTO, JSON; LIB a library file) */
  badge: string
  /** the spec version (the badge's tooltip) */
  badgeTitle?: string
  /** the document's own version (a comparison: `1.4.0 → 1.5.0` when it changed) */
  version?: string
  /** a comparison: the file added, removed, renamed or changed */
  status?: string
  /** a renamed file: its earlier name */
  was?: string
  /** entries listed */
  count: number
}

export interface StackItem {
  e: EntryRef
  /** a workspace: the band of the file this item starts */
  band?: StackBand
  /** changes of the entry (a comparison) */
  s?: EntrySummary
  /** a heading before this item (the group it starts) */
  heading?: string
  /** the entry's errors and warnings, shown on its bar (counted from its lines once it opens, when not given) */
  problems?: ProblemCounts
  /** a part of an entry (Info, Security): its lines, drawn without `load` */
  lines?: Line[]
  /** a part of an entry whose lines come from a source (the viewer's worker), drawn without `load` */
  source?: LinesSource
  /** open at the start */
  open?: boolean
}

/**
 * A document's title and version, taken out of its first part: the title line of OpenAPI's Info (`Name 1.0.0`,
 * its other lines move one level up) or the subtitle of AsyncAPI's Info bar (`Name · 1.0.0`).
 */
export function documentTitle(parts: StackItem[]): { text: string; version?: string } | undefined {
  const first = parts[0]
  if (!first?.lines?.length) return undefined
  const ps = [{ n: 0, title: first.e.title, ...(first.e.subtitle ? { subtitle: first.e.subtitle } : {}), lines: first.lines }]
  const t = titleOfParts(ps)
  if (t) {
    first.lines = ps[0]!.lines
    if (!ps[0]!.subtitle && first.e.subtitle) first.e = { ...first.e, subtitle: undefined }
  }
  return t
}

/**
 * The parts of an entry's lines, one per top-level bar (Info, Security, Servers): a stack item each, the bar's title
 * and subtitle on the stack bar, its lines inside. Lines before the first bar are their own untitled part.
 */
export function sectionItems(lines: readonly Line[], idPrefix: string): StackItem[] {
  return sectionParts(lines).map((p) => ({
    e: { id: `${idPrefix}#${p.n}`, kind: 'section', title: p.title, subtitle: p.subtitle || undefined, pointer: '' },
    lines: p.lines,
  }))
}

export interface StackOptions {
  items: StackItem[]
  /**
   * the Links tab in the columns (design 002 D-19): the session, what a chosen item does, the mode the links are of
   * (unset: the session's default); every open operation or schema entry then has a column, examples or not
   */
  usage?: {
    session: Session
    onUsage(entry: string, file?: string, section?: UsageLink): void
    mode?: () => Mode
    href?: (entry: string) => string | undefined
  }
  /**
   * the History tab in the columns (task 007 D-06, D-20), set while a history provider is: every open entry then has a
   * column, examples or not. `hostFor`: the history host of an entry's column (its list, a version picked there).
   */
  history?: { session: Session; hostFor(entry: string): HistoryHost }
  /** a heading above the stack (a document's title and version) */
  title?: { text: string; version?: string }
  /** lines drawn first, without a bar (a Protobuf file's own lines, above what it declares) */
  lead?: LinesSource
  /** the entry whose lines `lead` is (its descriptions are rendered for its file) */
  leadEntry?: EntryRef
  /** the description renderer for an entry's lines (the shell's cached one, for the entry's file) */
  describe?(e: EntryRef): ((markdown: string) => string) | undefined
  /** the entry's lines, or a source of them (the viewer's worker); undefined when it cannot be drawn here */
  load: (e: EntryRef) => Promise<Line[] | LinesSource | undefined>
  /**
   * Lines loaded as `Line[]`: a closed part of an entry (a cycle, a repeat, a deeper level) opened, the entry's lines
   * with that row laid out (a source opens its parts itself)
   */
  openPart?: (e: EntryRef, rowId: string) => Promise<Line[] | undefined>
  /** options of each entry's lines view */
  lines: () => Omit<LinesViewOptions, 'frame' | 'height' | 'maxHeight'>
  /**
   * the scrollbar beside the stack: 'preview' a miniature of the open entries' lines and of each closed entry as a bar
   * in its most severe change's colour (no ticks); 'standard' a thin bar with ticks (entry boundaries, the changes of
   * open entries and of closed ones); 'none'. 'style' (the default): as the page-wide viewer style's `scroll` says,
   * else 'preview'.
   */
  scroll?: ScrollOption
  /** @internal the scrollbar when neither `scroll` nor the viewer style sets one (default 'preview'; the embed's 'standard') */
  scrollDefault?: ScrollMode
  /** a wheel gesture that starts at an edge scrolls the page (default true) */
  chain?: boolean
  /**
   * 'fill' (default): the stack fills its host (which must give it a height) and scrolls itself. 'auto': as tall as
   * its items up to `maxHeight`, then it scrolls. Either way only the items in view are drawn.
   */
  height?: ScrollHeight
  /** 'auto': the largest height, px or a CSS length ('80vh'; 'none': no limit); default '80vh' */
  maxHeight?: number | string
  /** open every entry at the start (default: none) */
  expand?: 'none' | 'all' | 'first'
  /**
   * the widest the stack's content is (its title, bars, open entries with their examples columns), centred in the
   * stack: px or a CSS length ('960px', '70rem', '90%'); default: the stack's whole width
   */
  maxWidth?: number | string
  /**
   * an open entry's examples column (examples 'panel'): true (default) follows the reading line, kept at the top of
   * the view while the entry spans it; false stays at the top of the entry, beside its first lines, and scrolls away
   * with it (the embed's)
   */
  stickyExamples?: boolean
  /** an entry that could not be drawn in the stack offers to open on its own */
  openElsewhere?: (e: EntryRef) => void
  /** an entry's lines failed to load or build: the bar says so, and this hears why */
  onError?: (e: EntryRef, error: unknown) => void
  /**
   * the entry at the top of the view changed (scrolled to, revealed, or moved by heights that became known): the item
   * whose slot holds the view's top line; undefined above the first item (the stack's title or lead lines)
   */
  onTop?: (e: EntryRef | undefined) => void
  /** the reader opened an entry (its bar clicked, or `reveal`) */
  onOpen?: (e: EntryRef) => void
  /** a host's buttons at the right end of each bar */
  actions?: (e: EntryRef) => readonly TitleAction[]
  /** one of an entry's buttons was pressed */
  onAction?: (e: EntryRef, id: string, anchor: HTMLElement) => void
}

const STATUS: Record<string, string> = { added: 'added', removed: 'removed', changed: 'changed', unchanged: '' }

/** a width option as CSS: a number is px, a string is used as it is ('960px', '70rem', '90%'); none, 'none' or '': none */
function cssLength(w: number | string | undefined): string | undefined {
  if (typeof w === 'number') return Number.isFinite(w) && w > 0 ? `${w}px` : undefined
  const s = w?.trim()
  if (!s || s === 'none') return undefined
  return /^\d+(\.\d+)?$/.test(s) ? `${s}px` : s
}

const FILE_ICON =
  '<svg class="av-stk-band-i" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3h7.5l4.5 4.5v12a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-15a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3v5h5"/></svg>'

/** a file's band: its icon, name, format, version, entries and status */
function bandHtml(b: StackBand): string {
  const st = b.status && b.status !== 'changed' ? `<span class="av-status av-s-${esc(b.status)}">${esc(b.status)}</span>` : ''
  return `<div class="av-stk-band" data-file="${esc(b.file)}">${FILE_ICON}<span class="av-stk-band-t">${esc(b.title)}</span>${b.was ? `<span class="av-stk-band-was">← ${esc(b.was)}</span>` : ''}<span class="av-stk-band-f"${b.badgeTitle ? ` title="${esc(b.badgeTitle)}"` : ''}>${esc(b.badge)}</span>${b.version ? `<span class="av-stk-band-v">${esc(b.version)}</span>` : ''}<span class="av-stk-band-n">${b.count} ${b.count === 1 ? 'entry' : 'entries'}</span>${st}</div>`
}

/** px drawn above and below the visible part */
const MARGIN = 500
/** a closed bar's height until it is measured (with its group heading, more) */
const BAR = 50
/** open entries out of view whose lines view (and its state) is kept; the others are released and load again */
const KEEP = 6
/** change type index (0 breaking … 5 unclassified) to the minimap's codes */
const TYPE_CODE = [1, 2, 3, 4, 5, 6]

/** @internal a stack's place (`EntryStack.viewPlace`): the slot at the top, px into it, the line at the top in it */
export interface StackPlace {
  slot: number
  off: number
  line?: { key: string; offset: number }
}

export class EntryStack {
  readonly root: HTMLDivElement
  /** the stack's scroller */
  readonly scroller: Scroller
  private list: HTMLDivElement
  private views = new Map<string, LinesView>()
  /** the sources `load` gave (closed when their view is released): work in flight stops */
  private sources = new Map<string, LinesSource>()
  private loading = new Set<string>()
  private offStyle: () => void
  /** the scrollbar drawn (resolved: option, style, default) */
  private bar: ReturnType<typeof scrollOptions> | undefined
  /**
   * Slots: the title (when there is one), the lead lines (when there are), then the items; `off` slots before item 0.
   * The elements of the slots in view, and of the few out of view that keep a lines view.
   */
  private off: number
  private els = new Map<number, HTMLElement>()
  /** measured heights (BAR until measured), and their prefix sums: `sums[s]` is the height of slots 0..s-1 */
  private heights: Float64Array
  private sums: Float64Array
  /** an open entry with its lines view drawn: px of its slot above the view's root and below it */
  private geom = new Map<number, { head: number; tail: number }>()
  private index = new Map<string, number>()
  /** ids of open entries with a lines view out of view, the one that left first first */
  private away: string[] = []
  private openIds = new Set<string>()
  /** the lines of a closed entry, out of the DOM, with their state, until it opens again */
  private parked = new Map<string, Node[]>()
  private drawn: [number, number] = [0, 0]
  /** slots whose element changed since it was measured */
  private dirty = new Set<number>()
  private lead: LinesView | undefined
  private pad = { top: 0, bottom: 0, read: false }
  private drawing = false
  private again = false
  private marksV = 0
  private destroyed = false
  /** the examples columns of the open entries that have examples, by id */
  private cols = new Map<string, EntryColumn>()
  private guard: ClickGuard
  /** where the examples go: a column in each open entry, and the lines views' option */
  private ex: { column: boolean; lines: LinesViewOptions['examples'] } = { column: false, lines: undefined }
  /** narrower than EX_MIN_WIDTH: no examples column (the lines' blocks show them) */
  private narrow = false
  private ro: ResizeObserver | undefined
  /** the list's width as last observed (0: hidden, or not observed yet) */
  private width = -1

  constructor(
    host: HTMLElement,
    private opts: StackOptions,
  ) {
    this.off = (opts.title ? 1 : 0) + (opts.lead ? 1 : 0)
    const n = this.off + opts.items.length
    this.heights = new Float64Array(n).fill(BAR)
    this.sums = new Float64Array(n + 1)
    opts.items.forEach((it, i) => this.index.set(it.e.id, i))
    this.root = document.createElement('div')
    this.root.className = 'av-stk'
    // a test hook, as the scroller's viewport has
    ;(this.root as unknown as { __stack: EntryStack }).__stack = this
    host.appendChild(this.root)
    if (opts.height === 'auto') this.root.classList.add('av-stk-auto')
    this.scroller = new Scroller(
      this.root,
      { height: () => this.total(), draw: (top, view) => this.draw(top, view) },
      {
        scroll: (this.bar = this.scrollNow()),
        markers: { version: () => this.marksVersion(), marks: (r, t, ty) => this.marks(r, t, ty), rows: () => this.previewRows() },
        isolateScroll: opts.chain === false,
        label: 'Entries',
        height: opts.height === 'auto' ? 'auto' : 'fill',
        maxHeight: opts.maxHeight ?? AUTO_MAX,
      },
    )
    this.list = document.createElement('div')
    this.list.className = 'av-stack-list'
    this.scroller.layer.appendChild(this.list)
    this.setMaxWidth(opts.maxWidth)
    // the stack's width decides whether the examples have columns (read once here, then observed: never in a frame)
    this.narrow = this.isNarrow(this.list.clientWidth)
    this.ex = this.exState()
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((es) => this.resized(es[0]?.contentRect.width ?? 0))
      this.ro.observe(this.list)
    }
    const t = opts.title
    if (t) {
      const el = document.createElement('header')
      el.className = 'av-stk-title'
      el.innerHTML = `<h2>${esc(t.text)}</h2>${t.version ? `<span class="av-stk-ver">${esc(t.version)}</span>` : ''}`
      this.els.set(0, el)
    }
    this.guard = new ClickGuard(this.root)
    this.root.addEventListener('click', this.onClick)
    // the bars' chevrons are the lines' chevrons: they follow the style's chevron look
    this.offStyle = onStyle(() => {
      this.chevronLook()
      this.syncExamples()
      // a scrollbar that follows the page-wide style
      this.applyScroll()
    })
    for (const it of opts.items) if (it.open) this.openIds.add(it.e.id)
    const first = opts.items[0]
    if (opts.expand === 'all') for (const it of opts.items) this.openIds.add(it.e.id)
    else if (opts.expand === 'first' && first) this.openIds.add(first.e.id)
    if (opts.lead) {
      const s = this.off - 1
      const el = document.createElement('div')
      el.className = 'av-stk-lead'
      this.els.set(s, el)
      const describe = opts.leadEntry ? opts.describe?.(opts.leadEntry) : undefined
      this.lead = new LinesView(el, opts.lead, {
        ...this.linesOptions(true),
        ...(describe ? { describe } : {}),
        frame: this.frameOf(() => s),
      })
    }
    this.scroller.flush()
  }

  /** the lead lines' view (a Protobuf file's own lines) */
  get leadView(): LinesView | undefined {
    return this.lead
  }

  // ---- geometry -------------------------------------------------------------------------------------------------------
  /** the lines view drawn in slot s (an open entry with its lines in place, or the lead lines) */
  private viewAt(s: number): LinesView | undefined {
    if (this.lead && s === this.off - 1) return this.lead
    const it = this.opts.items[s - this.off]
    if (!it) return undefined
    const id = it.e.id
    if (!this.openIds.has(id) || this.parked.has(id)) return undefined
    return this.views.get(id)
  }

  private heightOf(s: number): number {
    const v = this.viewAt(s)
    const g = this.geom.get(s)
    return v && g ? g.head + v.contentHeight + g.tail : this.heights[s]!
  }

  /** prefix sums of the slots' heights (an open entry's from its lines view: it changes as its lines arrive) */
  private prefix(): Float64Array {
    const s = this.sums
    const n = this.heights.length
    for (let i = 0; i < n; i++) s[i + 1] = s[i]! + this.heightOf(i)
    return s
  }

  private total(): number {
    this.readPad()
    return this.pad.top + this.prefix()[this.heights.length]! + this.pad.bottom
  }

  private readPad() {
    if (this.pad.read || !this.list.isConnected) return
    const cs = getComputedStyle(this.list)
    this.pad = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0, read: true }
  }

  /** the first slot whose bottom is below y (px of the list's content) */
  private at(y: number): number {
    const s = this.sums
    let lo = 0
    let hi = this.heights.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (s[mid + 1]! <= y) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** the top of slot s in the scroller's content */
  private topOf(s: number): number {
    return this.pad.top + this.sums[s]!
  }

  // ---- drawing --------------------------------------------------------------------------------------------------------
  /**
   * Draw the slots that show between `top` and `top + view`: elements in, out, measured, placed; an open entry draws
   * its part. The slot at the top of the view (or the line at the top, inside an open entry) stays in place: the
   * returned top follows heights that became known.
   */
  private draw(top: number, view: number): number {
    if (this.destroyed) return top
    this.drawing = true
    this.readPad()
    const n = this.heights.length
    this.prefix()
    // the anchor: the slot at the top and how far into it; inside an open entry, its own line keeps its place
    const as = Math.min(Math.max(0, n - 1), this.at(top - this.pad.top))
    const aOff = top - this.topOf(as)
    const ag = this.geom.get(as)
    const inLines = !!this.viewAt(as) && !!ag && aOff >= ag.head
    let aLocal = inLines ? aOff - ag!.head : 0
    const toOpen: string[] = []
    for (let pass = 0; pass < 8; pass++) {
      const y = top - this.pad.top
      const a = n ? Math.min(this.at(y - MARGIN), n - 1) : 0
      const b = n ? Math.min(n, Math.max(a + 1, this.at(y + view + MARGIN) + 1)) : 0
      this.window(a, b)
      const before = this.sums.slice(a, b + 1)
      let changed = false
      for (let k = a; k < b; k++) {
        const el = this.els.get(k)!
        const v = this.viewAt(k)
        const g = this.geom.get(k)
        if (v && g) {
          const local = v.drawFramed(top - (this.topOf(k) + g.head), view, k === as && inLines)
          if (k === as && inLines) aLocal = local
        }
        if (this.dirty.has(k) || (v && !g) || (!v && g)) {
          // a slot drawn while the stack is out of the page has no size yet: it stays dirty and is measured by the
          // first draw that can (otherwise it would keep BAR, and a taller bar, one with a group heading, would be
          // overlapped by the next)
          if (this.measurable(el)) this.dirty.delete(k)
          changed = this.measureSlot(k, el, v) || changed
          if (v && !g) {
            const g2 = this.geom.get(k)
            if (g2) v.drawFramed(top - (this.topOf(k) + g2.head), view, false)
            changed = true
          }
        }
        // the items opened before they came into view load now
        const it = this.opts.items[k - this.off]
        if (it && this.openIds.has(it.e.id) && !this.drawnOpen(k)) toOpen.push(it.e.id)
      }
      if (toOpen.length) {
        for (const id of toOpen.splice(0)) void this.open(id)
        changed = true
      }
      this.prefix()
      // an open entry's lines measured in this pass move the slots after it: they draw again at their place
      for (let k = a; k <= b && !changed; k++) if (Math.abs(this.sums[k]! - before[k - a]!) > 0.5) changed = true
      const next = top <= 0 && as === 0 && !inLines ? 0 : this.topOf(as) + (inLines ? this.geom.get(as)!.head + aLocal : aOff)
      // done when nothing was measured anew, the anchor stayed and the slots in view are the ones drawn
      const ny = next - this.pad.top
      const na = n ? Math.min(this.at(ny - MARGIN), n - 1) : 0
      const nb = n ? Math.min(n, Math.max(na + 1, this.at(ny + view + MARGIN) + 1)) : 0
      const stable = !changed && Math.abs(next - top) < 0.5 && na === a && nb === b
      top = next
      if (stable) break
    }
    this.place(top)
    this.drawing = false
    this.track()
    this.spy(top)
    if (this.again) {
      this.again = false
      this.scroller.invalidate()
    }
    return top
  }

  /** the elements of slots [a, b) in the DOM; the others out (an item with a lines view keeps its element) */
  private window(a: number, b: number) {
    const [pa, pb] = this.drawn
    for (let k = pa; k < pb; k++) {
      if (k >= a && k < b) continue
      this.els.get(k)?.remove()
      // an item keeps its element while it has a lines view or loads one (the view is drawn into it)
      const it = this.opts.items[k - this.off]
      if (it && !this.views.has(it.e.id) && !this.loading.has(it.e.id)) this.els.delete(k)
    }
    // in the order of the slots (the order of reading and of Tab)
    let prev: Element | null = null
    for (let k = a; k < b; k++) {
      const el = this.elOf(k)
      const next: Element | null = prev ? prev.nextElementSibling : this.list.firstElementChild
      if (el.parentNode !== this.list) this.dirty.add(k)
      if (next !== el) this.list.insertBefore(el, next)
      prev = el
    }
    this.drawn = [a, b]
  }

  /** whether an element can be measured: in the page (a hidden stack is measured again when it shows: `resized`) */
  private measurable(el: HTMLElement): boolean {
    return el.isConnected
  }

  /** a slot's height measured: its element's, or an open entry's bar and frame around its lines (true: it changed) */
  private measureSlot(k: number, el: HTMLElement, v: LinesView | undefined): boolean {
    if (!this.measurable(el) || (v && !v.root.isConnected)) return false
    const r = el.getBoundingClientRect()
    if (v) {
      const vr = v.root.getBoundingClientRect()
      const g = { head: vr.top - r.top, tail: Math.max(0, r.bottom - vr.bottom) }
      const was = this.geom.get(k)
      this.geom.set(k, g)
      return !was || Math.abs(was.head - g.head) > 0.5 || Math.abs(was.tail - g.tail) > 0.5
    }
    this.geom.delete(k)
    if (Math.abs(this.heights[k]! - r.height) <= 0.5) return false
    this.heights[k] = r.height
    return true
  }

  /** every drawn slot at its position: a transform, its lines' skipped part included */
  private place(top: number) {
    const [a, b] = this.drawn
    for (let k = a; k < b; k++) {
      const el = this.els.get(k)
      if (!el) continue
      const v = this.viewAt(k)
      const y = this.topOf(k) + (v && this.geom.has(k) ? v.skipped : 0) - top
      el.style.transform = `translateY(${y}px)`
    }
    if (this.ex.column) this.placeColumns(top)
  }

  // ---- examples columns -----------------------------------------------------------------------------------------------
  private isNarrow(w: number) {
    return w > 0 && w < EX_MIN_WIDTH
  }

  /** the stack's width changed: below the minimum the examples go back into the lines */
  private resized(w: number) {
    // shown after being hidden (no box: its slots were measured 0 high): every slot drawn is measured again
    if (w > 0 && this.width === 0) {
      const [a, b] = this.drawn
      for (let k = a; k < b; k++) this.dirty.add(k)
      this.geom.clear()
      this.shifted()
    }
    this.width = w
    const n = this.isNarrow(w)
    if (n === this.narrow) return
    this.narrow = n
    this.syncExamples()
  }

  /**
   * Where the examples go: the lines' option, or the style's with 'style'. 'sidebar' ('panel'): a column in each open
   * entry and the lines without them (a comparison: Before | After | Diff per example); below the minimum width or
   * with annotations off, the lines' 'block'. 'block' and 'tab' are the lines' own.
   */
  private exState(): { column: boolean; lines: LinesViewOptions['examples'] } {
    const o = this.opts.lines()
    const st = { ...DEFAULT_STYLE, ...readStyle(), ...o.style }
    const at = o.examples && o.examples !== 'style' ? examplesPlaceOf(o.examples) : st.examples
    if (at !== 'sidebar') return { column: false, lines: o.examples }
    if (this.narrow || !st.annotations) return { column: false, lines: 'block' }
    return { column: true, lines: 'external' }
  }

  /** the options of an entry's lines view: the stack's, with the examples where the stack puts them */
  private linesOptions(lead = false): Omit<LinesViewOptions, 'frame' | 'height' | 'maxHeight'> {
    const o = this.opts.lines()
    // the lead lines (a Protobuf file's own) have no column: their examples are the lines' blocks
    const ex = lead && this.ex.column ? 'block' : this.ex.lines
    return ex === o.examples ? o : { ...o, examples: ex }
  }

  /** the examples setting, the style or the width changed: the views and columns follow */
  private syncExamples() {
    if (this.destroyed) return
    const was = this.ex
    const next = this.exState()
    this.ex = next
    if (next.lines !== was.lines || next.column !== was.column) {
      for (const v of this.views.values()) v.update({ examples: this.linesOptions().examples })
      this.lead?.update({ examples: this.linesOptions(true).examples })
    }
    if (!next.column) for (const id of [...this.cols.keys()]) this.dropColumn(id)
    if (next.column !== was.column || next.lines !== was.lines) this.shifted()
  }

  /**
   * Each open entry in view with examples: its column, the examples of the section at the reading line, placed at the
   * top of the view within the entry's lines. Numbers only (the slots' sums and geometry, the views' projections);
   * a column's DOM changes when its section does.
   */
  private placeColumns(top: number) {
    const [a, b] = this.drawn
    const view = this.scroller.view
    const read = top + Math.min(120, view / 4)
    for (let k = a; k < b; k++) {
      const it = this.opts.items[k - this.off]
      const v = this.viewAt(k)
      const g = this.geom.get(k)
      if (!it || !v || !g) continue
      const id = it.e.id
      const src = v.collectedExamples
      let c = this.cols.get(id)
      // with the Links tab: a column for each entry that lists links, examples or not (D-19); with History, every
      // entry (task 007 D-20)
      const usage = this.opts.usage && usageDirection(it.e.kind) !== 'none' ? this.opts.usage : undefined
      const history = this.opts.history && it.e.kind !== 'section' ? this.opts.history : undefined
      if (!src.length && !usage && !history) {
        // no examples (or none known yet): no column, the lines take the width
        if (c) this.dropColumn(id)
        continue
      }
      if (!c) {
        const wrap = this.els.get(k)
        const body = wrap?.querySelector<HTMLElement>('.av-stk-b')
        if (!wrap || !body) continue
        c = new EntryColumn(
          body,
          id,
          this.opts.lines().theme ?? 'system',
          (where) => void this.revealExample(id, where),
          () => this.scroller.invalidate(),
          this.opts.lines().exampleFormat,
          usage,
          history ? { session: history.session, host: history.hostFor(id) } : undefined,
        )
        this.cols.set(id, c)
        wrap.classList.add('av-stk-x')
      }
      if (c.src !== src) {
        c.src = src
        c.stale()
      }
      // the History tab chosen: the column at least as tall as three of its rows, the entry's body grown to hold it
      const floor = c.floor > 0 ? c.floor + 2 * STICK : 0
      const body = c.el.parentElement
      const mh = floor > v.contentHeight ? `${Math.ceil(floor)}px` : ''
      if (body && body.style.minHeight !== mh) {
        body.style.minHeight = mh
        this.shifted(k)
      }
      const h0 = Math.max(v.contentHeight, floor)
      const base = this.topOf(k) + g.head
      const at = v.sectionIndexAt(Math.min(Math.max(0, read - base), Math.max(0, h0 - 1)))
      // the responses a switch shows one at a time: the column shows the chosen one's examples
      const rs = v.responses()
      const where = placeFor(v.sectionPlaces(), at, c.places())
      if (where !== c.where) c.show(where)
      if (rs && !rs.list) c.follow(rs.selected)
      // a oneof member chosen in the lines: its example
      c.pickExamples(v.examplePicks())
      // sticky: within the view (at its top while the entry spans it); fixed: at the entry's top, as tall as the entry
      const sticky = this.opts.stickyExamples !== false
      const h = Math.min(c.contentHeight, Math.max(0, (sticky ? Math.min(view, h0) : h0) - 2 * STICK))
      const y = sticky ? stickTop(top + STICK, base + STICK, base + h0 - STICK, h) : base + STICK
      // the body's top is the lines view's: the slot's element is placed `skipped` px down
      c.place(y - (base + v.skipped), h)
    }
  }

  /** the Links tab in the columns, or not: the columns are made again (D-19) */
  setUsage(usage: StackOptions['usage']): void {
    if (usage === this.opts.usage) return
    this.opts = { ...this.opts, usage }
    for (const id of [...this.cols.keys()]) this.dropColumn(id)
    this.shifted()
  }

  /** the History tab in the columns, or not (a provider set or unset): the columns are made again (task 007) */
  setHistory(history: StackOptions['history']): void {
    if (history === this.opts.history) return
    this.opts = { ...this.opts, history }
    for (const id of [...this.cols.keys()]) this.dropColumn(id)
    this.shifted()
  }

  private dropColumn(id: string) {
    const c = this.cols.get(id)
    if (!c) return
    c.el.parentElement?.style.removeProperty('min-height')
    c.destroy()
    this.cols.delete(id)
    this.els.get(this.indexOf(id) + this.off)?.classList.remove('av-stk-x')
  }

  /** which open entries are in view; the views of entries long out of view are released (they load again) */
  /** the item at the top of the view (the slot under the view's top line), told when it changed */
  private topItem: string | null = null
  private spy(top: number) {
    if (!this.opts.onTop || !this.heights.length) return
    const it = this.opts.items[this.at(top - this.pad.top + 1) - this.off]
    const id = it?.e.id ?? ''
    if (id === this.topItem) return
    this.topItem = id
    // after the frame's drawing: the host may draw (an outline's mark, its route) without nesting in this one
    queueMicrotask(() => {
      if (!this.destroyed && this.topItem === id) this.opts.onTop?.(it?.e)
    })
  }

  private track() {
    const [a, b] = this.drawn
    for (const id of this.views.keys()) {
      const s = this.indexOf(id) + this.off
      if (s >= a && s < b) this.away = this.away.filter((x) => x !== id)
      else if (!this.away.includes(id)) this.away.push(id)
    }
    while (this.away.length > KEEP) this.release(this.away.shift()!)
  }

  /** a slot changed (opened, closed, its lines arrived): measured and placed again (`now`: in this frame) */
  private shifted(s?: number, now = false) {
    if (s !== undefined) this.dirty.add(s)
    this.marksV++
    const sc = this.scroller
    sc.minimap?.invalidate()
    if (this.drawing) {
      this.again = true
      return
    }
    if (now) sc.flush()
    else sc.invalidate()
  }

  /** the frame an entry's lines view is drawn in */
  private frameOf(slot: () => number): LinesFrame {
    return {
      changed: (now) => this.shifted(slot(), now),
      reveal: (top, bottom, align, smooth) => {
        const s = slot()
        const g = this.geom.get(s)
        if (s < 0 || !g) return
        const base = this.topOf(s) + g.head
        this.scroller.reveal(base + top, base + bottom, align, { smooth })
        this.scroller.flush()
      },
    }
  }

  // ---- minimap --------------------------------------------------------------------------------------------------------
  private marksVersion(): number {
    let v = this.marksV * 1009
    for (const view of this.views.values()) v += view.marksVersion
    if (this.lead) v += this.lead.marksVersion
    return v
  }

  /** entry boundaries, the changes of open entries at their lines, a closed entry's most severe change on its bar */
  private marks(rows: number, total: number, types: ReadonlySet<number>): MinimapMarks {
    const split = this.opts.lines().view === 'side-by-side'
    const m = emptyMarks(rows, split)
    const bounds = this.opts.items.length * 3 < rows ? new Uint8Array(rows) : undefined
    if (bounds) m.bounds = bounds
    this.prefix()
    for (let s = 0; s < this.heights.length; s++) {
      const top = this.topOf(s)
      const v = this.viewAt(s)
      const g = this.geom.get(s)
      if (v && g) {
        v.marksInto(m, total, top + g.head, types)
        if (bounds && s >= this.off) bucket(bounds, total, top, 0, 1)
        continue
      }
      const it = this.opts.items[s - this.off]
      if (!it) continue
      if (bounds) bucket(bounds, total, top, 0, 1)
      const c = it.s && it.s.status !== 'unchanged' ? it.s.counts : undefined
      if (!c) continue
      let code = 0
      for (let t = 0; t < 6 && !code; t++) if (c[t] && types.has(TYPE_CODE[t]!)) code = TYPE_CODE[t]!
      if (!code) continue
      const h = this.heightOf(s)
      if (!split || it.s!.status !== 'added') bucket(m.left, total, top, h, code)
      if (split && it.s!.status !== 'removed') bucket(m.right, total, top, h, code)
    }
    return m
  }

  /** the preview's rows: per slot a bar (closed or open: its title) then an open entry's lines; built per version */
  private rowsOf: { v: string; rows: PreviewRows } | undefined
  private rowsV = 0

  private previewRows(): PreviewRows {
    // a closed entry's bar takes its most severe change of the types marked (the viewer's filters)
    const so = this.bar ?? this.scrollNow()
    const types = new Set(Array.isArray(so.markers) ? so.markers.map((t) => MARK_TYPES.indexOf(t) + 1) : [1, 2, 3, 4, 5, 6])
    // the rows change with the open entries drawn and their lines, not with heights measured: a scroll that measures
    // bars does not draw the miniature again
    let v = `${this.heights.length}|${[...types].join()}|${this.opts.lines().view}`
    for (const s of this.geom.keys()) {
      const view = this.viewAt(s)
      if (view) v += `|${s}:${view.previewRows()?.version ?? -1}`
    }
    const c = this.rowsOf
    if (c && c.v === v) return c.rows
    const n = this.heights.length
    // per slot: its first row, whether it has a bar row, its lines' rows (an open entry drawn)
    const start = new Int32Array(n + 1)
    const sub: (PreviewRows | undefined)[] = new Array(n)
    const bar = new Uint8Array(n)
    for (let s = 0; s < n; s++) {
      const view = this.viewAt(s)
      const rows = view && this.geom.get(s) ? view.previewRows() : undefined
      sub[s] = rows && rows.count ? rows : undefined
      // the lead lines have no bar; a slot without lines is one row (its bar, the title)
      bar[s] = this.lead && s === this.off - 1 && sub[s] ? 0 : 1
      start[s + 1] = start[s]! + bar[s]! + (sub[s]?.count ?? 0)
    }
    const count = start[n]!
    const slotOf = (r: number) => {
      let lo = 0
      let hi = n - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (start[mid]! <= r) lo = mid
        else hi = mid - 1
      }
      return lo
    }
    const split = this.opts.lines().view === 'side-by-side'
    const rows: PreviewRows = {
      version: ++this.rowsV,
      count,
      split,
      top: (r) => {
        if (r >= count) return this.topOf(n - 1) + this.heightOf(n - 1)
        const s = slotOf(Math.max(0, r))
        const local = r - start[s]!
        const rs = sub[s]
        if (!rs || local < bar[s]!) return this.topOf(s)
        return this.topOf(s) + (this.geom.get(s)?.head ?? 0) + rs.top(local - bar[s]!)
      },
      at: (y) => {
        // the slot at y: the last whose top is at or above it
        let lo = 0
        let hi = n - 1
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1
          if (this.topOf(mid) <= y) lo = mid
          else hi = mid - 1
        }
        const rs = sub[lo]
        if (!rs) return Math.min(count - 1, start[lo]!)
        const base = this.topOf(lo) + (this.geom.get(lo)?.head ?? 0)
        if (bar[lo] && y < base + rs.top(0)) return start[lo]!
        return Math.min(count - 1, start[lo]! + bar[lo]! + rs.at(y - base))
      },
      line: (r: number, out: PreviewLine, tokens: boolean) => {
        const s = slotOf(r)
        const local = r - start[s]!
        const rs = sub[s]
        if (rs && local >= bar[s]!) return rs.line(local - bar[s]!, out, tokens)
        resetLine(out)
        if (s < this.off) {
          out.kind = K.title
          if (tokens && this.opts.title) pushToken(out, 0, 1, this.opts.title.text.length, PC.head)
          return
        }
        const it = this.opts.items[s - this.off]
        if (!it) return
        out.kind = K.bar
        const c = it.s && it.s.status !== 'unchanged' ? it.s.counts : undefined
        if (c) for (let t = 0; t < 6 && !out.sev; t++) if (c[t] && types.has(TYPE_CODE[t]!)) out.sev = TYPE_CODE[t]!
        if (!tokens) return
        const e = it.e
        const op = e.kind === 'operation' || e.kind === 'webhook' || e.kind === 'async-operation'
        const main = op ? (e.subtitle ?? e.title) : e.title
        let col = 1
        if (e.badge) {
          pushToken(out, 0, col, 4, PC.value)
          col += 5
        }
        pushToken(out, 0, col, main.length, PC.name)
        if (split) pushToken(out, 1, 1, main.length, PC.name)
      },
    }
    this.rowsOf = { v, rows }
    return rows
  }

  // ---- items ----------------------------------------------------------------------------------------------------------
  /** drop an entry's lines view and element; it stays open and loads again when it comes into view */
  private release(id: string) {
    // its height stays what it was, so the content around it does not move
    const slot = this.indexOf(id) + this.off
    if (slot >= this.off) this.heights[slot] = this.heightOf(slot)
    this.dropColumn(id)
    this.views.get(id)?.destroy()
    this.views.delete(id)
    this.sources.get(id)?.close()
    this.sources.delete(id)
    this.parked.delete(id)
    const s = this.indexOf(id) + this.off
    this.geom.delete(s)
    const el = this.els.get(s)
    if (el && !el.isConnected) this.els.delete(s)
  }

  /** whether slot s is drawn open already (its bar expanded, its lines in place or loading): nothing to do */
  private drawnOpen(s: number): boolean {
    const id = this.opts.items[s - this.off]!.e.id
    const head = this.els.get(s)?.querySelector('.av-stk-h')
    return head?.getAttribute('aria-expanded') === 'true' && !this.parked.has(id) && (this.views.has(id) || this.loading.has(id))
  }

  private indexOf(id: string) {
    return this.index.get(id) ?? -1
  }

  /** the element of slot s: an item's group heading, then its bar and body */
  private elOf(s: number): HTMLElement {
    const hit = this.els.get(s)
    if (hit) return hit
    const i = s - this.off
    const it = this.opts.items[i]!
    const e = it.e
    const badge = e.badge ? badgeHtml(e.badge) : ''
    // an operation reads method · path · summary; any other entry its name
    const op = e.kind === 'operation' || e.kind === 'webhook' || e.kind === 'async-operation'
    const main = op ? (e.subtitle ?? e.title) : e.title
    const sub = op ? (e.subtitle && e.title !== e.subtitle ? e.title : '') : e.subtitle && e.subtitle !== e.title ? e.subtitle : ''
    const st =
      it.s && it.s.status !== 'unchanged'
        ? `<span class="av-status av-s-${esc(it.s.status)}">${esc(STATUS[it.s.status] ?? it.s.status)}</span>`
        : ''
    const acts = this.opts.actions?.(e) ?? []
    const wrap = document.createElement('div')
    wrap.className = 'av-stk-w'
    wrap.dataset.i = String(i)
    wrap.innerHTML = `${it.band ? bandHtml(it.band) : ''}${it.heading ? `<h3 class="av-stk-g">${esc(it.heading)}</h3>` : ''}<section class="av-stk-i${e.deprecated ? ' av-stk-dep' : ''}${e.kind === 'section' ? ' av-stk-sec' : ''}" data-id="${esc(e.id)}"${acts.length ? ` style="--n: ${acts.length}"` : ''}><button type="button" class="av-stk-h" aria-expanded="false" data-i="${i}"><span class="lb-theme lb-nb av-stk-tw ${this.lookClass()}"${this.themeAttr()} aria-hidden="true"><span class="lb-nbc"></span></span>${badge}<span class="av-stk-main">${esc(main)}</span>${sub ? `<span class="av-stk-sub">${esc(sub)}</span>` : ''}<span class="lb-theme av-stk-prob"${this.themeAttr()}>${this.countsHtml(it.problems)}</span>${st}</button>${this.actsHtml(acts)}<div class="av-stk-b" hidden></div></section>`
    this.els.set(s, wrap)
    return wrap
  }

  /** a host's buttons beside a bar (not in it: a button holds no buttons) */
  private actsHtml(acts: readonly TitleAction[]): string {
    return acts.length ? `<span class="lb-theme av-stk-acts"${this.themeAttr()}>${ActionsHtml(acts)}</span>` : ''
  }

  /** other buttons on every bar (the bars drawn now, and the ones drawn later) */
  setActions(actions: StackOptions['actions']): void {
    this.opts.actions = actions
    for (const wrap of this.els.values()) {
      const sec = wrap.querySelector<HTMLElement>('.av-stk-i')
      const it = this.opts.items[Number(wrap.dataset.i)]
      if (!sec || !it) continue
      const acts = actions?.(it.e) ?? []
      sec.querySelector(':scope > .av-stk-acts')?.remove()
      sec.querySelector(':scope > .av-stk-h')!.insertAdjacentHTML('afterend', this.actsHtml(acts))
      if (acts.length) sec.style.setProperty('--n', String(acts.length))
      else sec.style.removeProperty('--n')
    }
  }

  private lookClass() {
    return 'lb-nbc-' + (this.opts.lines().style?.chevron ?? readStyle().chevron)
  }

  /** the entry's problem counts as the lines' error and warning chips */
  private countsHtml(p: ProblemCounts | undefined) {
    if (!p) return ''
    const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
    return (
      (p.errors ? `<span class="lb-tk-err">${n(p.errors, 'error')}</span>` : '') +
      (p.warnings ? `<span class="lb-tk-wrn">${n(p.warnings, 'warning')}</span>` : '')
    )
  }

  /** the chevron's colours follow the lines' theme */
  private themeAttr() {
    const t = this.opts.lines().theme
    return t && t !== 'system' ? ` data-theme="${t}"` : ''
  }

  private chevronLook() {
    const look = this.lookClass()
    for (const el of this.els.values())
      for (const tw of el.querySelectorAll<HTMLElement>('.av-stk-tw')) tw.className = `lb-theme lb-nb av-stk-tw ${look}`
  }

  private onClick = (ev: MouseEvent) => {
    // a host's button beside a bar
    const act = (ev.target as HTMLElement).closest<HTMLElement>('.av-stk-acts [data-act="action"]')
    if (act && this.root.contains(act)) {
      const it = this.opts.items[Number(act.closest<HTMLElement>('.av-stk-w')?.dataset.i)]
      if (it) this.opts.onAction?.(it.e, act.dataset.id ?? '', act)
      return
    }
    // selecting text over a bar opens or closes nothing
    if (!this.guard.allow(ev)) return
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>('.av-stk-h')
    if (!b || !this.root.contains(b)) return
    const it = this.opts.items[Number(b.dataset.i)]
    if (!it) return
    if (b.getAttribute('aria-expanded') === 'true') this.close(it.e.id)
    else {
      this.opts.onOpen?.(it.e)
      void this.open(it.e.id)
    }
    // the frame of the click shows the bar opened or closed with every item below in its new place
    this.scroller.flush()
  }

  /** open an entry and scroll it to the top of the view (the sidebar beside a stack) */
  reveal(id: string): void {
    const i = this.indexOf(id)
    if (i < 0) return
    const it = this.opts.items[i]!
    this.opts.onOpen?.(it.e)
    void this.open(id)
    this.prefix()
    this.scroller.scrollTo(this.topOf(i + this.off))
    this.scroller.flush()
  }

  /**
   * Scroll to the line an example leads to (`where`: its place, the section's line): the entry opens when it is
   * closed; its lines are waited for (up to 3 s), else the entry's bar is shown.
   */
  async revealExample(id: string, where: string): Promise<void> {
    const s = this.indexOf(id) + this.off
    if (s < this.off) return
    const find = () => {
      const v = this.viewAt(s)
      const key = v && this.geom.has(s) ? v.exampleKey(where) : undefined
      return v && key ? { v, key } : undefined
    }
    let hit = find()
    if (!hit) {
      this.reveal(id)
      // its lines come from the worker: waited for up to 3 s
      for (const t0 = performance.now(); !hit && !this.destroyed && performance.now() - t0 < 3000;) {
        await new Promise((r) => requestAnimationFrame(r))
        hit = find()
      }
    }
    hit?.v.reveal(hit.key, 'start')
  }

  /**
   * Show a line of an entry (by key: `session.locate`'s): the entry opens when it is closed, its lines are waited for
   * (up to 3 s), then the line is shown as `LinesView.revealLine` does (what hides it opened, scrolled into view,
   * highlighted). Resolves whether it was shown.
   */
  async revealLine(id: string, key: string): Promise<boolean> {
    if (this.indexOf(id) < 0) return false
    let v = this.views.get(id)
    if (!v) {
      this.reveal(id)
      for (const t0 = performance.now(); !v && !this.destroyed && performance.now() - t0 < 3000;) {
        await new Promise((r) => requestAnimationFrame(r))
        v = this.views.get(id)
      }
    }
    return v ? v.revealLine(key) : false
  }

  /** the lines view of an open entry (undefined while it is closed or loading) */
  viewOf(id: string): LinesView | undefined {
    return this.views.get(id)
  }

  /** whether the stack lists an entry */
  has(id: string): boolean {
    return this.index.has(id)
  }

  /** @internal the entries open now (history mode's restore opens them again, D-14) */
  get openedIds(): string[] {
    return [...this.openIds]
  }

  /**
   * @internal where the view is: the slot at its top and px into it; inside an open entry's lines, the line at the top
   * and px into it (the lines above it may be measured or not: the line keeps its place) (history mode's restore, D-14)
   */
  get viewPlace(): StackPlace {
    this.readPad()
    this.prefix()
    const y = this.scroller.y
    const slot = Math.min(Math.max(0, this.heights.length - 1), this.at(y - this.pad.top))
    const off = y - this.topOf(slot)
    const v = this.viewAt(slot)
    const g = this.geom.get(slot)
    const line = v && g && off >= g.head ? v.lineAtPx(off - g.head) : undefined
    return line ? { slot, off, line } : { slot, off }
  }

  /** the px of a place in the stack now (its line's, when that line is drawn) */
  private placeY(place: StackPlace, slot: number): number {
    const v = place.line && this.viewAt(slot)
    const g = this.geom.get(slot)
    const at = v && g && place.line ? v.pxOfLine(place.line.key) : undefined
    return this.topOf(slot) + (at !== undefined ? g!.head + at + place.line!.offset : place.off)
  }

  /**
   * @internal Open the entries, then put the view back at `place` (from `viewPlace` of a stack with the same items): the
   * entries drawn there load first (up to 3 s), so the place is found in their lines, not by an estimate.
   */
  async restore(open: readonly string[], place: StackPlace): Promise<void> {
    await Promise.all(open.filter((id) => this.has(id)).map((id) => this.open(id)))
    const slot = Math.min(place.slot, Math.max(0, this.heights.length - 1))
    // each round draws the slots at the place; the open ones among them load, and the place is set again
    for (let round = 0; round < 6 && !this.destroyed; round++) {
      this.prefix()
      let y = this.placeY(place, slot)
      // a stack just shown may not be laid out yet (no viewport, no room to scroll): waited for, up to 30 frames
      for (let n = 0; n < 30 && !this.destroyed && this.scroller.max < y && this.root.isConnected; n++) {
        await new Promise((r) => requestAnimationFrame(r))
        this.prefix()
        y = this.placeY(place, slot)
      }
      this.scroller.scrollTo(y)
      this.scroller.flush()
      // the draw measured the slots there: the place holds unless their heights moved it or entries there still load
      this.prefix()
      if (!this.loading.size && Math.abs(this.scroller.y - this.placeY(place, slot)) < 1) return this.hold(place, slot)
      for (const t0 = performance.now(); this.loading.size && !this.destroyed && performance.now() - t0 < 3000;) {
        await new Promise((r) => requestAnimationFrame(r))
      }
    }
  }

  /**
   * Keep a restored place while the slots above it are measured (up to 30 frames, until 5 frames go by without a
   * move); the reader's own scroll ends it.
   */
  private async hold(place: StackPlace, slot: number): Promise<void> {
    let y = this.scroller.y
    for (let n = 0, still = 0; n < 30 && still < 5 && !this.destroyed; n++) {
      await new Promise((r) => requestAnimationFrame(r))
      if (this.destroyed || Math.abs(this.scroller.y - y) >= 1) return
      this.prefix()
      const want = this.placeY(place, slot)
      if (Math.abs(want - y) < 1) {
        still++
        continue
      }
      still = 0
      this.scroller.scrollTo(want)
      this.scroller.flush()
      y = this.scroller.y
    }
  }

  private parts(id: string) {
    const s = this.indexOf(id) + this.off
    const sec = s >= this.off ? this.elOf(s).querySelector<HTMLElement>('.av-stk-i') : null
    return sec
      ? { sec, head: sec.querySelector<HTMLButtonElement>('.av-stk-h')!, body: sec.querySelector<HTMLElement>('.av-stk-b')! }
      : undefined
  }

  async open(id: string): Promise<void> {
    const it = this.opts.items.find((x) => x.e.id === id)
    if (!it) return
    this.openIds.add(id)
    const s = this.indexOf(id) + this.off
    // out of view: it opens (and loads) when it comes into view
    if (s < this.drawn[0] || s >= this.drawn[1]) return this.shifted()
    const p = this.parts(id)!
    p.head.setAttribute('aria-expanded', 'true')
    p.head.querySelector('.lb-nbc')!.classList.add('lb-open')
    p.body.hidden = false
    const back = this.parked.get(id)
    if (back) {
      this.parked.delete(id)
      p.body.replaceChildren(...back)
    }
    if (this.views.has(id) || this.loading.has(id)) return this.shifted(s)
    this.loading.add(id)
    p.body.innerHTML = '<div class="av-stk-wait">Loading…</div>'
    this.shifted(s)
    let lines: Line[] | LinesSource | undefined
    try {
      lines = it.source ?? it.lines ?? (await this.opts.load(it.e))
    } catch (err) {
      lines = undefined
      this.opts.onError?.(it.e, err)
    }
    // still loading until its view is in place: a draw while the view is made does not open the entry again
    if (this.destroyed || (!this.root.isConnected && !it.lines && !it.source)) {
      this.loading.delete(id)
      if (isSource(lines) && lines !== it.source) lines.close()
      return
    }
    p.body.innerHTML = ''
    if (!lines) {
      this.loading.delete(id)
      p.body.innerHTML = `<div class="av-stk-wait">Could not be drawn here.${this.opts.openElsewhere ? ' <button type="button" class="av-btn av-stk-go">Open on its own</button>' : ''}</div>`
      p.body.querySelector('.av-stk-go')?.addEventListener('click', () => this.opts.openElsewhere?.(it.e))
      return this.shifted(s, true)
    }
    // the counts move to the bar: no Problems line inside
    if (!it.problems) {
      const show = (c: ProblemCounts) => {
        it.problems = c
        const el = this.els.get(this.indexOf(id) + this.off)?.querySelector('.av-stk-prob')
        if (el) el.innerHTML = this.countsHtml(c)
        // the bar may wrap: measured and placed before the next frame paints
        this.shifted(this.indexOf(id) + this.off, true)
      }
      if (isSource(lines)) lines.problems?.(show)
      else show(problemCounts(lines))
    }
    const openPart = isSource(lines) ? undefined : this.opts.openPart
    const describe = this.opts.describe?.(it.e)
    const view = new LinesView(p.body, lines, {
      ...this.linesOptions(),
      ...(describe ? { describe } : {}),
      hideProblemSummary: true,
      // lines that arrive later (a source streams them) change the entry's height: the stack follows
      frame: this.frameOf(() => this.indexOf(id) + this.off),
      ...(openPart
        ? {
            onCycle: (rowId: string, lineKey: string) =>
              void openPart(it.e, rowId).then((ls) => {
                if (ls && this.views.get(id) === view) view.showCycle(ls, lineKey)
              }),
          }
        : {}),
    })
    this.views.set(id, view)
    this.loading.delete(id)
    if (isSource(lines) && lines !== it.source) this.sources.set(id, lines)
    // its lines drawn before the next frame paints (the frame never shows the entry open and empty)
    this.shifted(s, true)
  }

  close(id: string): void {
    this.openIds.delete(id)
    const s = this.indexOf(id) + this.off
    if (s < this.off || !this.els.has(s)) return this.shifted()
    const p = this.parts(id)!
    p.head.setAttribute('aria-expanded', 'false')
    p.head.querySelector('.lb-nbc')!.classList.remove('lb-open')
    p.body.hidden = true
    this.dropColumn(id)
    // a closed entry keeps no lines in the DOM
    if (this.views.has(id)) {
      this.parked.set(id, [...p.body.childNodes])
      p.body.replaceChildren()
    }
    this.geom.delete(s)
    this.shifted(s)
  }

  expandAll(): void {
    for (const it of this.opts.items) void this.open(it.e.id)
  }
  collapseAll(): void {
    for (const it of this.opts.items) this.close(it.e.id)
  }

  /** the scrollbar the options and the style give now: the option, else the style's, else the default */
  private scrollNow() {
    const lines = this.opts.lines()
    const o = scrollOptions(this.opts.scroll, this.opts.scrollDefault ?? 'preview', { ...readStyle(), ...lines.style })
    // no room for a preview, or a coarse pointer (the shell says so in the lines' options): a standard bar
    return lines.disablePreview ? noPreview(o) : o
  }

  /** the scrollbar: another mode ('style': as the page-wide style says), or the same with other ticks (the change types marked) */
  setScroll(o: ScrollOption): void {
    this.opts = { ...this.opts, scroll: o }
    this.applyScroll()
  }

  /** the bar drawn follows the options and the style: replaced when its mode or width changed, else its ticks */
  private applyScroll() {
    const next = this.scrollNow()
    const cur = this.bar
    this.bar = next
    const sc = this.scroller
    if (cur && sameBar(next, cur)) sc.minimap?.setTypes(Array.isArray(next.markers) ? (next.markers as MarkType[]) : undefined)
    else sc.setScroll(next)
  }

  /** the open entries' views follow a changed option (layout, theme, hide unchanged) */
  /**
   * The widest the content is, centred (px or a CSS length; undefined: the whole width). The entries rewrap at the new
   * width (their views and the examples' switch follow the list's resize).
   */
  setMaxWidth(w: number | string | undefined): void {
    const v = cssLength(w)
    if (v) this.root.style.setProperty('--av-stack-max', v)
    else this.root.style.removeProperty('--av-stack-max')
  }

  /** 'auto' (as tall as its items up to `maxHeight`) or 'fill' (as its host); the items stay */
  setSize(height: ScrollHeight, maxHeight?: number | string): void {
    this.root.classList.toggle('av-stk-auto', height === 'auto')
    this.scroller.setHeight(height, maxHeight)
  }

  update(patch: Partial<LinesViewOptions>): void {
    // the examples go where the stack puts them (the host's lines options hold the new setting)
    const { examples: _ex, ...rest } = patch
    for (const v of this.views.values()) v.update(rest)
    this.lead?.update(rest)
    if (patch.scroll !== undefined) this.setScroll(patch.scroll)
    // a preview drawn as a standard bar or back (the host's lines options hold the new setting)
    else if ('disablePreview' in patch) this.applyScroll()
    // another mode, the examples or the style: the examples follow
    if ('examples' in patch || 'style' in patch || patch.view !== undefined) this.syncExamples()
    // another theme: the columns follow it
    if (patch.theme !== undefined) for (const c of this.cols.values()) c.setTheme(patch.theme)
    this.shifted()
  }

  destroy(): void {
    this.destroyed = true
    this.away = []
    this.ro?.disconnect()
    for (const c of this.cols.values()) c.destroy()
    this.cols.clear()
    for (const v of this.views.values()) v.destroy()
    this.views.clear()
    this.lead?.destroy()
    for (const src of this.sources.values()) src.close()
    this.sources.clear()
    for (const it of this.opts.items) it.source?.close()
    this.offStyle()
    this.scroller.destroy()
    this.root.removeEventListener('click', this.onClick)
    this.root.remove()
  }
}
