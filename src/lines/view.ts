/**
 * LinesView: the root component. Draws an entry's lines from a source (src/lines/source.ts): the structure arrives as
 * an EntryStore per variant (built in the worker, or encoded here from `Line[]`), a Projection applies the reader's
 * state (open lines, chosen options, folds), and LineViews are built only for the lines a window draws. Holds the
 * state, renders panes with the line components, handles every click with one listener, fits switches and opens their
 * lists in a layer above the page.
 *
 * It scrolls itself: a Scroller of its own with a minimap, filling its host ('fill',
 * the default) or as tall as its lines up to a maximum ('auto'), or drawn by a stack's scroller (framed). It draws the
 * lines around the position in the frame that shows it, placed by a transform (never every line); the line at the top
 * of the view stays in place while heights become known.
 */
import { ClickGuard } from './click-guard'
import { type ExampleItem, ExamplesPanel } from './examples'
import {
  emptyMarks,
  MARK_TYPES,
  type MarkType,
  type MinimapSource,
  sameBar,
  type ScrollMode,
  type ScrollOption,
  scrollOptions,
} from './minimap'
import type { PreviewLine, PreviewRows } from './preview'
import type { Line, LineView, ViewMode } from './model'
import { Legend, Line as LineHtml, Pane, type RenderContext, setExampleOpen } from './render'
import { AUTO_MAX, type ScrollHeight, Scroller, StaticScroller } from './scroller'
import { isSource, type LinesSource, type LinesStream, localSource, type Variant } from './source'
import { LINE_KIND_IX } from './store/columns'
import { ALL_TYPES, EST, Projection } from './store/projection'
import { DEFAULT_STYLE, onStyle, readStyle, styleClasses, type ViewerStyle } from './style'

export interface LinesViewOptions {
  view: ViewMode
  /** column labels of side by side */
  labels?: [string, string]
  /** a fixed style (stories, tests); default: the page-wide viewer style */
  style?: Partial<ViewerStyle>
  theme?: 'light' | 'dark' | 'system'
  /** show the changes legend above the pane */
  legend?: boolean
  /**
   * 'fill' (default): the view fills its host (which must give it a height: a view of 0 px logs one warning) and
   * scrolls its lines itself, with a minimap. 'auto': the view is as tall as its lines up to `maxHeight`, then scrolls
   * (a snippet in a page, an auto-height parent); while lines stream in it grows as they arrive. Either way only the
   * lines in view are drawn; the height of the others is known from measures and estimates.
   */
  height?: ScrollHeight
  /** 'auto': the largest height, px or a CSS length ('80vh', '30rem'; 'none': no limit); default '80vh' */
  maxHeight?: number | string
  /**
   * The scrollbar beside the lines: 'preview' a miniature of the lines with the changes highlighted and a box over the
   * part in view (no ticks); 'standard' a thin scrollbar with ticks for the changes and problems; 'none' no bar (the
   * view still scrolls by wheel, keys and touch). `{ mode, width, markers }`: its width (px) and the change types
   * marked (false: none). 'style' (the default, also a missing `mode`): as the page-wide viewer style's `scroll` says,
   * else 'preview'.
   */
  scroll?: ScrollOption
  /** @internal the scrollbar when neither `scroll` nor the viewer style sets one (default 'preview'; the embed's 'standard') */
  scrollDefault?: ScrollMode
  /** a wheel gesture that starts at an edge scrolls the page (default true) */
  chain?: boolean
  /** @internal a stack draws the view in its own scroller */
  frame?: LinesFrame
  /**
   * Opening a cycle line (a type that contains itself). With a source that opens parts itself (the viewer's), the
   * view asks it; otherwise the host lays the reference out one level further and calls `showCycle` with the new
   * lines. Without either, cycle lines do not open.
   */
  onCycle?: (rowId: string, lineKey: string) => void
  /** changes: show the unchanged lines behind every fold (default false: each fold opens on click) */
  showUnchanged?: boolean
  /**
   * changes: the change types whose lines are shown (default every type). A changed line of another type is hidden
   * with its lines, unless one of them has a change of a type shown; unchanged lines stay. Previous / next change
   * (`changeStops`, `nextChange`) and the scrollbar follow.
   */
  changeTypes?: readonly MarkType[]
  /** the entry's error and warning counts on its title line (default true; a stack shows the counts on its bar) */
  problemSummary?: boolean
  /** lines arrived from the source and were drawn (the view's height may have changed: a host's layout follows) */
  onLines?: () => void
  /**
   * Examples of bodies, responses and messages: 'style' (default) as the page-wide viewer style says; 'inline' in the
   * lines; 'panel' in the view's own panel beside them (documentation only); 'external' out of the lines in
   * documentation, with no panel (a host shows them: the main shell's examples column).
   */
  examples?: 'style' | 'inline' | 'panel' | 'external'
}

/** @internal the scroller a framed view is drawn in (a stack) */
export interface LinesFrame {
  /** the view's lines or height changed: drawn again (`now`: in this frame, after a reader's action) */
  changed(now: boolean): void
  /** bring the view's range [top, bottom) (px from the view's top) into view */
  reveal(top: number, bottom: number, align: 'nearest' | 'center' | 'start', smooth: boolean): void
}

/**
 * The responses of an entry as its lines show them: listed (the options list: every response under its own line) or
 * one at a time (a switch: segments or a dropdown), each response's status and title, the chosen one (a switch).
 */
export interface ResponsesState {
  list: boolean
  responses: { status: string; title: string }[]
  /** the status of the response shown (a switch); undefined when listed */
  selected?: string
}

/** where to scroll: a visible line's position, a line's key, or a position in px */
export type ScrollTarget = number | string | { px: number }

/** px drawn beyond the view above and below; the window is drawn again when the view leaves its inner half */
const MARGIN = 400
/** the change types shown as the projection's bits (1 << severity code; none given: every type) */
const typesMask = (types: readonly MarkType[] | undefined): number =>
  types ? types.reduce((m, t) => m | (1 << (MARK_TYPES.indexOf(t) + 1)), 0) : ALL_TYPES
/** how long a revealed line is highlighted, ms (lines.css `.lb-flash` fades over as long) */
const FLASH_MS = 1200

/** the lines a view draws: lines, or a source of streams */
export type LinesInput = Line[] | LinesSource

/** the views made so far: each view's ids (its example values') are unique on the page */
let viewUid = 0

export class LinesView {
  readonly root: HTMLDivElement
  /** the prefix of this view's element ids */
  private readonly uid = 'lb' + (++viewUid).toString(36)
  private source: LinesSource
  private ownSource: boolean
  private opts: LinesViewOptions
  private more = new Set<string>()
  private popFrom: HTMLElement | null = null
  private offStyle: () => void
  private ro: ResizeObserver | undefined
  /** the stream drawn, its projection, and a stream asked for that has not arrived yet */
  private stream: LinesStream | undefined
  private proj: Projection | undefined
  private wanted: LinesStream | undefined
  private unlisten: (() => void) | undefined
  private unlistenWanted: (() => void) | undefined
  /** picks and open state kept by key across structures (a variant switch, a part opened) */
  private picks = new Map<string, number>()
  private ctx: RenderContext | undefined
  /** how the view scrolls: its own scroller, or a stack's */
  private readonly guard: ClickGuard
  private readonly mode: 'own' | 'framed'
  private sc: Scroller | undefined
  /** the element the lines are drawn in: the scroller's layer, or the root (framed) */
  private block: HTMLElement
  private main: HTMLElement | undefined
  /** the scrollbar drawn (resolved: option, style, default) */
  private bar: ReturnType<typeof scrollOptions> | undefined
  /** the examples panel's column and its scroller ('fill') */
  private exCol: HTMLElement | undefined
  private exSc: StaticScroller | undefined
  /** the visible positions drawn */
  private win: { from: number; to: number } | undefined
  /** px of the drawn block above its first line (padding, legend, pane border, column labels) and below its last */
  private chromeTop = 0
  private chromeBottom = 0
  /** the content px above the drawn block (`sums[from]`) and the top last drawn at */
  private skip = 0
  private drawnTop = 0
  /** the line kept in place across a change of the lines (a toggle, a chunk, a new projection) */
  private anchorKey: { key: string; off: number; at: number } | undefined
  /** the drawn elements of each visible position in the window (a heading with a break draws two) */
  private drawnEls = new Map<number, Element[]>()
  /** views built for the current projection and version */
  private views = new Map<number, LineView>()
  private viewsProj: Projection | undefined
  private viewsVersion = -1
  /** the next draw draws the whole window again (after a projection change or a style change) */
  private full = true
  /** visible position of the line the last change navigation stopped at */
  private cursor = -1
  /** the line flashed (revealed, stepped to) and when its flash started: a line drawn again keeps flashing */
  private flashing: { key: string; at: number; timer: ReturnType<typeof setTimeout> } | undefined
  /** the examples panel's items, when the style puts examples in a panel */
  private exItems: ExampleItem[] | undefined
  /** the panel's response picked by the reader while the responses are listed (a switch: the lines' chosen one) */
  private exResponse: string | undefined
  /** listeners of the responses state, and its last signature */
  private respListeners = new Set<(r: ResponsesState | undefined) => void>()
  private respSig = ''
  /** bumped whenever the minimap's marks may have moved */
  private marksV = 0
  private width = 0
  private destroyed = false

  constructor(host: HTMLElement, lines: LinesInput, opts: LinesViewOptions) {
    this.opts = opts
    this.ownSource = !isSource(lines)
    this.source = isSource(lines) ? lines : localSource(lines)
    this.mode = opts.frame ? 'framed' : 'own'
    this.root = document.createElement('div')
    host.appendChild(this.root)
    this.block = this.root
    if (this.mode === 'own') {
      this.main = document.createElement('div')
      this.main.className = 'lb-main'
      this.root.appendChild(this.main)
      this.sc = new Scroller(
        this.main,
        {
          height: () => this.contentHeight,
          fit: () => this.contentHeight - this.tailPx(),
          draw: (top, view) => {
            const t = this.drawWindow(top, view)
            this.sc!.layer.style.transform = `translateY(${this.skip - t}px)`
            return t
          },
        },
        {
          scroll: (this.bar = this.scrollNow()),
          markers: this.markSource,
          chain: opts.chain,
          label: 'Lines',
          height: opts.height === 'auto' ? 'auto' : 'fill',
          maxHeight: opts.maxHeight ?? AUTO_MAX,
        },
      )
      this.block = this.sc.layer
    }
    this.guard = new ClickGuard(this.root)
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('keydown', this.onKey)
    // the page-wide style changed: the lines (and a scrollbar that follows the style) follow it
    this.offStyle = onStyle(() => {
      this.applyScroll()
      this.render()
    })
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((e) => {
        const nw = Math.round(e[0]!.contentRect.width)
        if (nw !== this.width) {
          const first = !this.width
          this.width = nw
          fitSwitches(this.root)
          // lines rewrap at another width: heights measured at the old one are estimates again
          if (!first && this.proj) {
            this.captureAnchor()
            this.proj.hgt.fill(0)
            this.proj.resum()
            this.full = true
            this.redraw(true)
          }
        }
      })
      this.ro.observe(this.root)
    }
    document.addEventListener('click', this.onOutside, true)
    window.addEventListener('scroll', this.closePop, { passive: true, capture: true })
    // a dropdown's list is placed under its switch: it closes when the lines move
    this.root.addEventListener('wheel', this.onWheelPop, { passive: true })
    this.render()
    try {
      // the fonts in: switches fit again, and the lines they changed are measured again (their places follow)
      void document.fonts?.ready.then(() => {
        if (this.destroyed) return
        fitSwitches(this.root)
        this.remeasure()
      })
    } catch {
      /* no font loading API */
    }
  }

  get style(): ViewerStyle {
    return { ...DEFAULT_STYLE, ...readStyle(), ...this.opts.style }
  }

  /** the view's own scroller (undefined for a view framed in a stack) */
  get scroller(): Scroller | undefined {
    return this.sc
  }

  /** the scrollbar the options and the style give now: the option, else the style's, else the default */
  private scrollNow() {
    return scrollOptions(this.opts.scroll, this.opts.scrollDefault ?? 'preview', this.style)
  }

  /**
   * The scrollbar: another mode ('preview', 'standard', 'none'; 'style' to follow the page-wide viewer style again)
   * or, with the same mode, other ticks (the change types marked). The position and the lines stay as they are.
   */
  setScroll(o: ScrollOption): void {
    this.opts = { ...this.opts, scroll: o }
    this.applyScroll()
  }

  /** the bar drawn follows the options and the style: replaced when its mode or width changed, else its ticks */
  private applyScroll() {
    const sc = this.sc
    if (!sc) return
    const next = this.scrollNow()
    const cur = this.bar
    this.bar = next
    if (cur && sameBar(next, cur)) sc.minimap?.setTypes(Array.isArray(next.markers) ? (next.markers as MarkType[]) : undefined)
    else sc.setScroll(next)
  }

  /** @internal the scrollbar mode drawn ('preview', 'standard', 'none'), as the option, the style and the default give it */
  get scrollMode(): ScrollMode {
    return this.bar?.mode ?? this.scrollNow().mode
  }

  update(patch: Partial<LinesViewOptions> & { lines?: LinesInput }) {
    if (patch.lines !== undefined) {
      this.setSource(patch.lines)
      this.picks.clear()
      this.more.clear()
    }
    // hide unchanged turned on or off: every fold follows it (folds shown one by one fold again)
    if (patch.showUnchanged !== undefined && patch.showUnchanged !== this.opts.showUnchanged && this.proj) {
      const p = this.proj
      for (let i = 0; i < p.s.n; i++) if (p.isFold(i)) p.open[i] = 0
    }
    // other change types shown: previous / next starts again from the top
    if ('changeTypes' in patch && typesMask(patch.changeTypes) !== typesMask(this.opts.changeTypes)) this.cursor = -1
    if (patch.scroll !== undefined) this.setScroll(patch.scroll)
    const { lines: _l, frame: _f, height: _h, maxHeight: _m, ...rest } = patch
    this.opts = { ...this.opts, ...rest }
    this.render()
  }

  private setSource(lines: LinesInput) {
    if (this.ownSource) this.source.close()
    this.ownSource = !isSource(lines)
    this.source = isSource(lines) ? lines : localSource(lines)
    this.unlisten?.()
    this.unlistenWanted?.()
    this.unlisten = this.unlistenWanted = undefined
    this.stream = this.wanted = undefined
    this.captureAnchor()
    this.proj = undefined
  }

  /** the variant of the structure for the current view and style */
  private variant(style: ViewerStyle): Variant {
    return {
      docs: this.opts.view === 'docs',
      annotations: style.annotations,
      // examples in a panel: documentation only (changes keep them in the lines, where their changes show); an entry
      // without examples has no example lines to drop
      examples: !this.examplesOut(style),
      optionsList: style.options === 'list',
    }
  }

  /** where examples go: the view's option, else the style's; a framed view has no panel (they stay in the lines) */
  private examplesAt(style: ViewerStyle): 'inline' | 'panel' | 'external' {
    const o = this.opts.examples
    const at = o && o !== 'style' ? o : style.examples
    return at === 'panel' && this.mode === 'framed' ? 'inline' : at
  }

  private wantPanel(style: ViewerStyle) {
    return this.examplesAt(style) === 'panel' && this.opts.view === 'docs' && style.annotations
  }

  /** example lines leave the lines: into the view's panel, or to a host */
  private examplesOut(style: ViewerStyle) {
    return this.examplesAt(style) !== 'inline' && this.opts.view === 'docs' && style.annotations
  }

  render() {
    if (this.destroyed) return
    this.closePop()
    const ctx: RenderContext = { view: this.opts.view, style: this.style, more: this.more, uid: this.uid }
    this.ctx = ctx
    const st = this.source.stream(this.variant(ctx.style))
    if (st !== this.stream) {
      if (st.ready || st.error || !this.stream) this.use(st)
      else this.await(st)
    }
    const p = this.proj
    if (!p) return
    p.setOptions({
      view: this.opts.view,
      chevron: ctx.style.chevron,
      cycles: !!this.opts.onCycle || !!this.source.openPart,
      unchanged: !!this.opts.showUnchanged,
      problemSummary: this.opts.problemSummary !== false,
      types: typesMask(this.opts.changeTypes),
    })
    const items = this.wantPanel(ctx.style) ? this.stream!.examples : []
    const panel = items.length > 0
    this.exItems = panel ? items : undefined
    ctx.examples = { has: (key: string) => p.isExample(p.itemOf(key)) } as ReadonlySet<string>
    const own = this.mode === 'own' ? (this.opts.height === 'auto' ? ' lb-auto' : ' lb-fill') : ''
    this.root.className = styleClasses(ctx.style) + ' lb-root' + own + (panel ? ' lb-withex' : '')
    if (this.opts.theme && this.opts.theme !== 'system') this.root.setAttribute('data-theme', this.opts.theme)
    else this.root.removeAttribute('data-theme')
    this.responsesChanged()
    if (this.mode === 'own') this.panelColumn()
    this.full = true
    this.marksV++
    this.redraw(true)
  }

  /** the response the view's own panel shows: the lines' chosen one (a switch), else the reader's pick in the panel */
  private panelResponse(): string | undefined {
    const r = this.responses()
    return r && !r.list ? r.selected : this.exResponse
  }

  /** the examples panel in a column of its own beside the lines, scrolled by its own scroller */
  private panelColumn() {
    if (!this.exItems) {
      this.exSc?.destroy()
      this.exCol?.remove()
      this.exSc = this.exCol = undefined
      return
    }
    if (!this.exCol) {
      this.exCol = document.createElement('div')
      this.exCol.className = 'lb-exs'
      this.root.appendChild(this.exCol)
      this.exSc = new StaticScroller(this.exCol, { label: 'Examples' })
    }
    this.exSc!.el.innerHTML = ExamplesPanel(
      this.exItems,
      {
        more: this.more,
        expanded: (this.ctx?.style ?? this.style).examplesExpanded,
        uid: this.uid,
        act: 'pretty-ex',
      },
      this.panelResponse(),
    )
    this.exSc!.changed()
  }

  /** draw again: now (a reader's action, a style change) or in the next frame */
  private redraw(now: boolean) {
    if (this.mode === 'own') {
      this.sc?.minimap?.invalidate()
      if (now) this.sc!.flush()
      else this.sc!.invalidate()
      return
    }
    this.opts.frame!.changed(now)
  }

  /** a stream asked for: drawn once its first chunk arrives (the lines drawn stay until then) */
  private await(st: LinesStream) {
    if (this.wanted === st) return
    this.unlistenWanted?.()
    this.wanted = st
    this.unlistenWanted = st.listen((ev) => {
      if (this.wanted !== st || this.destroyed) return
      if (ev.type === 'chunk' || ev.type === 'error' || ev.type === 'done') {
        this.unlistenWanted?.()
        this.unlistenWanted = undefined
        this.wanted = undefined
        this.use(st)
        this.render()
        this.opts.onLines?.()
      }
    })
  }

  /** draw from a stream: a new projection, the state carried over by key */
  private use(st: LinesStream) {
    this.unlistenWanted?.()
    this.unlistenWanted = undefined
    this.wanted = undefined
    const old = this.proj
    const open = new Map<string, number>()
    const heights = new Map<string, number>()
    let newOpen = 0
    if (old) {
      this.captureAnchor()
      for (let i = 0; i < old.s.n; i++) {
        if (old.open[i]) open.set(old.keyOf(i), old.open[i]!)
        if (old.hgt[i]) heights.set(old.keyOf(i), old.hgt[i]!)
      }
      newOpen = old.newOpen
    }
    this.unlisten?.()
    this.stream = st
    const p = new Projection(st.store, {
      view: this.opts.view,
      chevron: this.style.chevron,
      cycles: !!this.opts.onCycle || !!this.source.openPart,
      unchanged: !!this.opts.showUnchanged,
      problemSummary: this.opts.problemSummary !== false,
      types: typesMask(this.opts.changeTypes),
    })
    for (const [k, v] of this.picks) p.picks.set(k, v)
    for (const [k, v] of open) {
      const i = p.itemOf(k)
      if (i >= 0) p.open[i] = v
    }
    for (const [k, h] of heights) {
      const i = p.itemOf(k)
      if (i >= 0) p.hgt[i] = h
    }
    p.newOpen = newOpen
    p.refresh()
    this.proj = p
    this.full = true
    this.unlisten = st.listen((ev) => this.onStream(st, ev))
  }

  /** a chunk arrived, or the stream ended */
  private onStream(st: LinesStream, ev: Parameters<Parameters<LinesStream['listen']>[0]>[0]) {
    const p = this.proj
    if (st !== this.stream || !p || this.destroyed) return
    if (ev.type === 'error') return
    if (ev.type === 'done') {
      // the examples panel shows once there are examples
      if (this.wantPanel(this.ctx?.style ?? this.style) && st.examples.length && !this.exItems) this.render()
      else this.redraw(false)
      return
    }
    const old = p.count
    this.captureAnchor()
    p.storeChanged({ ...ev.change, ...(ev.at ? { at: ev.at } : {}) })
    // a chunk may patch lines received before without a new version: no view built before it is drawn again (V5)
    this.views.clear()
    this.marksV++
    // the lines in the window changed: drawn whole again; lines added past it: the window extends when it reaches them
    if (!this.win || p.lowerBound(ev.change.first) < Math.min(this.win.to, old)) this.full = true
    this.redraw(false)
    // responses that arrived with the chunk: the listeners and the panel follow
    if (this.responsesChanged() && this.exItems && this.mode === 'own') this.panelColumn()
    this.opts.onLines?.()
  }

  /** remember the line at the top of the view and how far it is scrolled into it (kept in place by the next draw) */
  private captureAnchor() {
    const p = this.proj
    if (!p || !this.win || !p.count || this.anchorKey) return
    const y = this.drawnTop - this.chromeTop
    if (this.drawnTop <= 0) return
    const k = Math.min(p.count - 1, p.lineAt(Math.max(0, y)))
    this.anchorKey = { key: p.keyOf(p.visible[k]!), off: this.chromeTop + p.sums[k]! - this.drawnTop, at: this.drawnTop }
  }

  /**
   * Keep a line where it is in the view across the next draw (an example shown pretty or collapsed: its height
   * changes). A line that starts above the view and collapses is brought to the view's top (it would leave it).
   */
  private anchorLine(lineKey: string, collapse: boolean) {
    const p = this.proj
    if (!p || !this.win || !p.count) return
    const k = p.posOf(p.itemOf(lineKey))
    if (k < 0) return
    let off = this.chromeTop + p.sums[k]! - this.drawnTop
    if (collapse && off < 0) off = 0
    this.anchorKey = { key: lineKey, off, at: this.drawnTop }
  }

  /** whether lines are still coming */
  get streaming(): boolean {
    return !!this.stream && !this.stream.store.complete && !this.stream.error
  }

  /** the height of the lines not received yet: at the share of received lines this view shows, at the typical height */
  private tailPx(): number {
    const st = this.stream
    const p = this.proj
    if (!st || !p || st.store.complete) return 0
    const received = st.store.lines
    if (!received || !p.count) return 0
    const rest = Math.max(0, st.estimate - received) * (p.count / received)
    return rest * this.typicalHeight()
  }

  /** the average height of the visible lines, each counted at most 4 estimates (one tall example skews no estimate) */
  private typicalHeight(): number {
    const p = this.proj!
    if (this.typical?.proj === p && this.typical.version === p.version) return this.typical.h
    let sum = 0
    const n = Math.min(p.count, 4000)
    for (let k = 0; k < n; k++) sum += Math.min(p.sums[k + 1]! - p.sums[k]!, 4 * EST)
    const h = n ? sum / n : EST
    this.typical = { proj: p, version: p.version, h }
    return h
  }
  private typical: { proj: Projection; version: number; h: number } | undefined

  /** the content's height (px): the lines (measured or estimated), the lines still to come, the pane around them */
  get contentHeight(): number {
    const p = this.proj
    if (!p || !p.count) return this.chromeTop + this.chromeBottom
    return this.chromeTop + p.sums[p.count]! + this.tailPx() + this.chromeBottom
  }

  /** the entry's examples (bodies, responses, messages; generated ones when the document has none), for a host's own panel */
  examples(): ExampleItem[] {
    return this.stream?.examples ?? []
  }

  /** the entry's responses as its lines show them (listed or a switch, the chosen one); undefined: none */
  responses(): ResponsesState | undefined {
    const r = this.proj?.responseRun()
    if (!r) return undefined
    const sel = r.groups[r.selected]
    return { list: r.list, responses: r.groups, ...(sel ? { selected: sel.status } : {}) }
  }

  /** show a response (a switch: its option picked, as a click on it does); false when the entry has none of that status */
  pickResponse(status: string): boolean {
    const p = this.proj
    const r = p?.responseRun()
    const i = r ? r.groups.findIndex((g) => g.status === status) : -1
    if (!p || !r || i < 0) return false
    if (r.list) return true
    if (r.selected !== i) {
      this.picks.set(r.key, i)
      p.pick(r.key, i)
      this.render()
    }
    return true
  }

  /** follow the responses state (the chosen response, responses that arrived); returns the unsubscribe */
  onResponses(cb: (r: ResponsesState | undefined) => void): () => void {
    this.respListeners.add(cb)
    return () => this.respListeners.delete(cb)
  }

  /** the responses state changed since last told: the listeners and the view's own panel follow */
  private responsesChanged(): boolean {
    const r = this.responses()
    const sig = r ? `${r.list}|${r.selected ?? ''}|${r.responses.map((x) => x.status).join(',')}` : ''
    if (sig === this.respSig) return false
    this.respSig = sig
    for (const cb of [...this.respListeners]) cb(r)
    return true
  }

  /** the entry's error and warning counts (a stack bar shows them) */
  get problems(): { errors: number; warnings: number } {
    return this.proj?.problems ?? { errors: 0, warnings: 0 }
  }

  /** the lines as laid out now (the current view, open lines, chosen options) */
  get lineViews(): readonly LineView[] {
    return this.proj?.all() ?? []
  }

  /** the view of visible position k (built once per projection and version: a new source draws no old view, V3) */
  private at(k: number): LineView {
    const p = this.proj!
    if (this.viewsProj !== p || this.viewsVersion !== p.version) {
      this.views.clear()
      this.viewsProj = p
      this.viewsVersion = p.version
    }
    let v = this.views.get(k)
    if (!v) {
      if (this.views.size > 4000) this.views.clear()
      v = p.viewAt(k)
      this.views.set(k, v)
    }
    return v
  }

  /** the minimap's marks: the visible lines' change types and problems, bucketed per row */
  private markSource: MinimapSource = {
    version: () => this.marksV,
    marks: (rows, total, types) => {
      const p = this.proj
      if (!p) return undefined
      const m = emptyMarks(rows, this.opts.view === 'side-by-side')
      p.marks(m, total, this.chromeTop, types)
      return m
    },
    rows: () => this.previewRows(),
  }

  /** the preview's rows: the visible lines, read from the projection (cached per projection and version) */
  private rowsOf: { p: Projection; pv: number; sv: number; mv: number; view: string; rows: PreviewRows } | undefined
  private rowsV = 0

  /** @internal the preview's rows of the view (px from the view's top), undefined before its lines arrive */
  previewRows(): PreviewRows | undefined {
    const p = this.proj
    if (!p) return undefined
    const c = this.rowsOf
    const view = this.opts.view
    if (c && c.p === p && c.pv === p.version && c.sv === p.s.version && c.mv === this.marksV && c.view === view) return c.rows
    const split = view === 'side-by-side'
    const version = ++this.rowsV
    const rows: PreviewRows = {
      version,
      count: p.count,
      split,
      top: (r) => this.chromeTop + p.sums[Math.max(0, Math.min(r, p.count))]!,
      at: (y) => Math.max(0, Math.min(p.count - 1, p.lineAt(y - this.chromeTop))),
      line: (r: number, out: PreviewLine, tokens: boolean) => p.previewLine(r, out, tokens),
    }
    this.rowsOf = { p, pv: p.version, sv: p.s.version, mv: this.marksV, view, rows }
    return rows
  }

  /** @internal bumped whenever the minimap's marks of the view may have moved */
  get marksVersion(): number {
    return this.marksV
  }

  /** @internal a framed view's marks at `offset` px in its stack's content */
  marksInto(m: Parameters<Projection['marks']>[0], total: number, offset: number, types: ReadonlySet<number>): void {
    this.proj?.marks(m, total, offset + this.chromeTop, types)
  }

  /**
   * Draw the lines that show between `top` and `top + view` (px from the view's top) plus a margin; returns the top
   * that keeps the line at the top of the view where it was (heights measured in this frame, lines changed).
   */
  private drawWindow(top: number, view: number, anchored = true): number {
    const p = this.proj
    if (!p || !this.ctx) return top
    let anchor = -1
    let off = 0
    const kept = this.anchorKey
    this.anchorKey = undefined
    if (kept) {
      const k = p.posOf(p.itemOf(kept.key))
      if (k >= 0) {
        // the line kept in place, moved by as much as the reader scrolled since
        anchor = k
        off = kept.off - (top - kept.at)
        top = this.chromeTop + p.sums[k]! - off
      }
    }
    if (anchored && anchor < 0 && top > 0 && p.count) {
      const k = p.lineAt(top - this.chromeTop)
      if (k < p.count) {
        anchor = k
        off = this.chromeTop + p.sums[k]! - top
      }
    }
    for (let pass = 0; pass < 4; pass++) {
      const n = p.count
      const y = top - this.chromeTop
      const w = this.win
      const a = Math.min(n, p.lineAt(Math.max(0, y - MARGIN / 2)))
      const b = Math.min(n, p.lineAt(y + view + MARGIN / 2) + 1)
      if (!this.full && w && w.from <= a && w.to >= b) break
      const from = Math.min(n, p.lineAt(Math.max(0, y - MARGIN)))
      const to = Math.min(n, Math.max(from, p.lineAt(y + view + MARGIN) + 1))
      this.paintWindow(from, to)
      if (anchor >= 0 && anchor < p.count) top = this.chromeTop + p.sums[anchor]! - off
    }
    this.drawnTop = top
    this.skip = this.win && p.count ? p.sums[this.win.from]! : 0
    this.tail(top - this.chromeTop, view)
    return top
  }

  /**
   * While lines are coming, the content's height holds an estimate of the lines not received: where the view reaches
   * into it, a placeholder covers the view (after the last line received, or alone at the view when the view is past
   * every line received).
   */
  private tail(y: number, view: number) {
    const p = this.proj!
    const pane = this.block.querySelector<HTMLElement>(':scope > .lb-pane')
    const w = this.win
    if (!pane || !w) return
    let ph = pane.querySelector<HTMLElement>(':scope > .lb-ph')
    const end = p.sums[p.count]!
    const rest = this.tailPx()
    if (!this.streaming || w.to < p.count || rest <= 0) {
      ph?.remove()
      return
    }
    const empty = w.from >= w.to
    if (empty) this.skip = Math.max(end, Math.min(end + rest, y - MARGIN))
    const at = empty ? this.skip : end
    const h = Math.max(0, Math.min(end + rest - at, y + view + MARGIN - at))
    if (!ph) {
      ph = document.createElement('div')
      ph.className = 'lb-ph'
      ph.setAttribute('aria-hidden', 'true')
      pane.appendChild(ph)
    }
    if (ph.style.height !== h + 'px') ph.style.height = h + 'px'
  }

  /**
   * @internal a framed view: draw its part [top, top + view) (px from its top); returns the top drawn at. Only the
   * view that holds the stack's anchor (`anchored`) keeps its line in place; the others draw where they are asked to.
   */
  drawFramed(top: number, view: number, anchored: boolean): number {
    if (!anchored) this.anchorKey = undefined
    return this.drawWindow(top, view, anchored)
  }

  /** @internal a framed view: the content px above its drawn block (its block is placed this far down) */
  get skipped(): number {
    return this.skip
  }

  /** draw the window [from, to): whole, or the lines that came in added at either end and the ones that left removed */
  private paintWindow(from: number, to: number) {
    const ctx = this.ctx!
    const old = this.win
    const pane = this.block.querySelector<HTMLElement>(':scope > .lb-pane')
    let fresh: Element[]
    if (this.full || !old || !pane || from >= old.to || to <= old.from) {
      this.full = false
      const legend = this.opts.legend && this.opts.view !== 'docs' ? Legend() : ''
      const vs: LineView[] = []
      for (let i = from; i < to; i++) vs.push(this.at(i))
      this.block.innerHTML = legend + Pane(vs, ctx, this.opts.labels)
      this.drawnEls.clear()
      this.win = { from, to }
      fresh = this.collect(this.block.querySelectorAll(':scope > .lb-pane > [data-k]'))
      fitSwitches(this.block)
    } else {
      for (let i = old.from; i < old.to; i++)
        if (i < from || i >= to) {
          for (const el of this.drawnEls.get(i) ?? []) el.remove()
          this.drawnEls.delete(i)
        }
      fresh = []
      const nodes = (a: number, b: number) => {
        let out = ''
        for (let i = a; i < b; i++) out += LineHtml(this.at(i), ctx)
        const t = document.createElement('template')
        t.innerHTML = out
        return [...t.content.children]
      }
      // above: after the column labels, in order; below: before the placeholder, or at the end
      if (from < old.from) {
        const ns = nodes(from, Math.min(to, old.from))
        const head = pane.querySelector(':scope > .lb-cols')
        if (head) head.after(...ns)
        else pane.prepend(...ns)
        fresh.push(...ns)
      }
      if (to > old.to) {
        const ns = nodes(Math.max(from, old.to), to)
        const ph = pane.querySelector(':scope > .lb-ph')
        if (ph) ph.before(...ns)
        else pane.append(...ns)
        fresh.push(...ns)
      }
      this.win = { from, to }
      fresh = this.collect(fresh)
      if (fresh.length) fitSwitches(fresh)
    }
    // where the window does not reach the first or the last line, the pane says so: rules for the entry's first and
    // last line (no border under the last, no gap above a stacked entry's first section) keep to those lines
    const pn = this.block.querySelector<HTMLElement>(':scope > .lb-pane')
    if (pn) {
      pn.classList.toggle('lb-win-mid', from > 0)
      pn.classList.toggle('lb-win-more', to < this.proj!.count)
    }
    // a line drawn again while it flashes goes on flashing
    if (this.flashing) for (const el of fresh) if ((el as HTMLElement).dataset.k === this.flashing.key) this.flashOn(el as HTMLElement)
    // heights measured: the markers move by as much, drawn again when the scrolling stops (the content's height)
    this.measure(fresh)
    this.measureChrome()
  }

  /** the drawn block's px above its first line and below its last (measured: padding, legend, borders, labels) */
  private measureChrome() {
    const w = this.win
    const p = this.proj
    const b = this.block.getBoundingClientRect()
    const ph = this.block.querySelector(':scope > .lb-pane > .lb-ph')
    // the first and the last drawn line that is laid out (a stack hides an entry's operation line: no box)
    let first: { k: number; r: DOMRect; mt: number } | undefined
    let last: { k: number; r: DOMRect; mb: number } | undefined
    if (w && p)
      for (let k = w.from; k < w.to && !first; k++)
        for (const el of this.drawnEls.get(k) ?? []) {
          const r = el.getBoundingClientRect()
          if (r.height > 0 || el.getClientRects().length) {
            first = { k, r, mt: margins(el)[0] }
            break
          }
        }
    if (w && p && first)
      for (let k = w.to - 1; k >= first.k && !last; k--) {
        const els = this.drawnEls.get(k) ?? []
        for (let e = els.length - 1; e >= 0; e--) {
          const r = els[e]!.getBoundingClientRect()
          if (r.height > 0 || els[e]!.getClientRects().length) {
            last = { k, r, mb: margins(els[e]!)[1] }
            break
          }
        }
      }
    if (!first || !last || !p) {
      // no line drawn: the block is its chrome (a placeholder past the lines received is not)
      if (!p?.count) {
        this.chromeTop = ph ? ph.getBoundingClientRect().top - b.top : b.height
        this.chromeBottom = 0
      }
      return
    }
    // lines before the first laid out one (hidden) measured 0 px: the chrome is what is above it (a line's height
    // holds its margins: its space starts above its border)
    this.chromeTop = first.r.top - first.mt - b.top - (p.sums[first.k]! - p.sums[w!.from]!)
    this.chromeBottom = Math.max(
      0,
      b.bottom - (last.r.bottom + last.mb) - (p.sums[w!.to]! - p.sums[last.k + 1]!) - (ph ? ph.getBoundingClientRect().height : 0),
    )
  }

  /** the drawn lines measured again (a change of their content after they were drawn): drawn again where it moved */
  private remeasure() {
    if (!this.win) return
    const els: Element[] = []
    for (const list of this.drawnEls.values()) els.push(...list)
    if (this.measure(els)) {
      this.measureChrome()
      this.redraw(false)
    }
  }

  /** remember which visible position each drawn element belongs to */
  private collect(els: Iterable<Element>): Element[] {
    const out: Element[] = []
    for (const el of els) {
      const k = (el as HTMLElement).dataset?.k
      if (k === undefined) continue
      const i = this.keyIndex(k.replace(/:sub$/, ''))
      if (i < 0) continue
      const list = this.drawnEls.get(i)
      if (list) list.push(el)
      else this.drawnEls.set(i, [el])
      out.push(el)
    }
    return out
  }

  private keyIndex(key: string): number {
    const p = this.proj
    if (!p) return -1
    const i = p.itemOf(key)
    return i < 0 ? -1 : p.posOf(i)
  }

  /** heights of the lines just drawn: the prefix sums follow from the first that changed; true when one changed */
  private measure(els: readonly Element[]): boolean {
    const p = this.proj
    if (!p) return false
    const seen = new Map<number, number>()
    for (const el of els) {
      const k = this.keyIndex((el as HTMLElement).dataset.k!.replace(/:sub$/, ''))
      if (k < 0) continue
      seen.set(k, (seen.get(k) ?? 0) + boxHeight(el))
    }
    let first = Infinity
    for (const [k, h] of seen) {
      const was = p.sums[k + 1]! - p.sums[k]!
      if (Math.abs(was - h) <= 0.5) continue
      p.setHeight(p.visible[k]!, h)
      if (k < first) first = k
    }
    if (first === Infinity) return false
    p.resumFrom(first)
    return true
  }

  // ---- scrolling ------------------------------------------------------------------------------------------------------
  /** the position of the lines (px from the top; a framed view: 0) */
  get scrollTop(): number {
    return this.sc?.y ?? 0
  }

  /** the content px of visible position k's top */
  private lineTop(k: number): number {
    const p = this.proj
    return p ? this.chromeTop + (p.sums[Math.max(0, Math.min(k, p.count))] ?? 0) : 0
  }

  private posOfTarget(t: ScrollTarget): number {
    if (typeof t === 'number') return t
    if (typeof t === 'string') return this.keyIndex(t)
    return -1
  }

  /**
   * Scroll to a visible line (its position or key: placed `align`, default at the top) or to a position in px.
   * `smooth` animates the jump unless the reader prefers reduced motion.
   */
  scrollTo(target: ScrollTarget, o: { align?: 'start' | 'center' | 'nearest'; smooth?: boolean } = {}): void {
    if (typeof target === 'object') {
      this.sc?.scrollTo(target.px, o)
      this.sc?.flush()
      return
    }
    const k = this.posOfTarget(target)
    const p = this.proj
    if (!p || k < 0 || k >= p.count) return
    const top = this.lineTop(k)
    const bottom = this.lineTop(k + 1)
    const align = o.align ?? 'start'
    if (this.mode === 'framed') this.opts.frame!.reveal(top, bottom, align, !!o.smooth)
    else if (this.sc) {
      this.sc.reveal(top, bottom, align, o)
      this.sc.flush()
    }
  }

  scrollBy(px: number, o: { smooth?: boolean } = {}): void {
    this.sc?.scrollBy(px, o)
  }

  /**
   * Show a line wherever it is: what hides it opens (closed parents and bars, a fold, an option or a response not
   * chosen), it scrolls into view (placed `align`, default the middle) and is highlighted, and the change navigation
   * (`nextChange`) goes on from it. A line that has not arrived yet is waited for while the lines stream (up to `wait`
   * ms, default 5 s). Resolves whether the line was shown.
   */
  async revealLine(key: string, o: { align?: 'nearest' | 'start' | 'center'; wait?: number } = {}): Promise<boolean> {
    const until = performance.now() + (o.wait ?? 5000)
    const itemNow = () => {
      const p = this.proj
      return p && this.stream && p.s === this.stream.store ? p.itemOf(key) : -1
    }
    let i = itemNow()
    while (i < 0 && !this.destroyed && performance.now() < until) {
      await new Promise((r) => requestAnimationFrame(r))
      i = itemNow()
    }
    const p = this.proj
    if (i < 0 || !p || this.destroyed) return false
    const picks = p.expose(i)
    if (picks) {
      for (const [k, v] of picks) this.picks.set(k, v)
      this.full = true
      this.marksV++
      this.redraw(true)
    }
    const k = p.posOf(i)
    if (k < 0) return false
    this.cursor = k
    this.scrollTo(k, { align: o.align ?? 'center' })
    this.flash(k)
    return true
  }

  /**
   * Lay out a part not laid out (a type shown above, a level deeper, a recursive type) by its row id, as a click on
   * its line does: the source builds the entry again with it, the lines keep their keys. Resolves once the structure
   * with the part is asked for (`revealLine` then waits for its lines).
   */
  async openPart(rowId: string): Promise<void> {
    const src = this.source
    if (!src.openPart) return
    await src.openPart(rowId)
    if (this.destroyed || this.source !== src) return
    this.stream = undefined
    this.render()
  }

  /** bring a line (by key) into view, as little as needed (or placed `align`), and flash it */
  reveal(key: string, align: 'nearest' | 'start' | 'center' = 'nearest'): void {
    const k = this.keyIndex(key)
    if (k < 0) return
    this.scrollTo(k, { align })
    this.flash(k)
  }

  /** the visible section lines (position, place as examples name it: title · subtitle), per projection and version */
  private sectionIndex(): { ks: number[]; wheres: string[] } {
    const p = this.proj!
    const c = this.sections
    if (c && c.proj === p && c.version === p.version && c.count === p.count) return c
    const ks: number[] = []
    const wheres: string[] = []
    const s = p.s
    const SECTION = LINE_KIND_IX.get('section')
    for (let k = 0; k < p.count; k++) {
      const i = p.visible[k]!
      if (s.kind[i] !== SECTION) continue
      ks.push(k)
      wheres.push([s.titleOf(i), s.subtitleOf(i)].filter(Boolean).join(' · '))
    }
    this.sections = { proj: p, version: p.version, count: p.count, ks, wheres }
    return this.sections
  }
  private sections: { proj: Projection; version: number; count: number; ks: number[]; wheres: string[] } | undefined

  /**
   * @internal the place (a section's title · subtitle, as examples name it) of the section line at or above `y` (px
   * from the view's top); from the projection's numbers, no layout read
   */
  sectionAt(y: number): string | undefined {
    const j = this.sectionIndexAt(y)
    return j < 0 ? undefined : this.sectionIndex().wheres[j]
  }

  /**
   * @internal which section line (its index in `sectionPlaces()`) is at or above `y` (px from the view's top); -1
   * above the first. Numbers only: the projection's prefix sums and its section index.
   */
  sectionIndexAt(y: number): number {
    const p = this.proj
    if (!p || !p.count) return -1
    const { ks } = this.sectionIndex()
    const k = p.lineAt(Math.max(0, y - this.chromeTop))
    let lo = 0
    let hi = ks.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (ks[mid]! <= k) lo = mid + 1
      else hi = mid
    }
    return lo - 1
  }

  /** @internal the places of the visible section lines, in order (as examples name them: title · subtitle) */
  sectionPlaces(): readonly string[] {
    return this.proj?.count ? this.sectionIndex().wheres : []
  }

  /**
   * @internal the line an example leads to: the `nth` example of the section named `where` (its first line, when the
   * examples are in the lines), else that section's line; undefined when no visible section has that name
   */
  exampleKey(where: string, nth = 0): string | undefined {
    const p = this.proj
    if (!p || !p.count) return undefined
    const { ks, wheres } = this.sectionIndex()
    const j = wheres.indexOf(where)
    if (j < 0) return undefined
    const from = ks[j]!
    const to = ks[j + 1] ?? p.count
    let run = -1
    for (let k = from + 1; k < to; k++) {
      const i = p.visible[k]!
      if (!p.isExample(i) || (k > from + 1 && p.isExample(p.visible[k - 1]!))) continue
      if (++run === nth) return p.keyOf(i)
    }
    return p.keyOf(p.visible[from]!)
  }

  /** scroll a line into the middle of the view and flash it */
  private center(k: number) {
    this.scrollTo(k, { align: 'center' })
    this.flash(k)
  }

  /**
   * Highlight a line for a moment: an outline and a tint drawn over the line (its `::after`, above the cells and their
   * added / removed / changed backgrounds, not taking pointer events), fading out (lines.css `.lb-flash`).
   */
  private flash(k: number) {
    const p = this.proj!
    const key = p.keyOf(p.visible[k]!)
    this.unflash()
    this.flashing = { key, at: performance.now(), timer: setTimeout(() => this.unflash(), FLASH_MS) }
    const el = this.root.querySelector<HTMLElement>(`.lb-pane > [data-k="${CSS.escape(key)}"]`)
    if (el) this.flashOn(el)
  }

  private flashOn(el: HTMLElement) {
    const f = this.flashing!
    // drawn again mid-flash: the fade goes on where it was
    const t = Math.round(performance.now() - f.at)
    if (t > 0) el.style.setProperty('--lb-flash-delay', `${-t}ms`)
    el.classList.remove('lb-flash')
    void el.offsetWidth
    el.classList.add('lb-flash')
  }

  private unflash() {
    const f = this.flashing
    if (!f) return
    clearTimeout(f.timer)
    this.flashing = undefined
    for (const el of this.root.querySelectorAll<HTMLElement>('.lb-pane > .lb-flash')) {
      el.classList.remove('lb-flash')
      el.style.removeProperty('--lb-flash-delay')
    }
  }

  /** the lines that start a change (the first of a run inside an added or removed parent) */
  get changeStops(): number[] {
    return this.proj?.changeStops() ?? []
  }

  /** go to the next (1) or previous (-1) change; returns its position among the changes, or -1 when there are none */
  nextChange(dir: 1 | -1 = 1): { pos: number; total: number } {
    const stops = this.changeStops
    if (!stops.length) return { pos: -1, total: 0 }
    let k = dir === 1 ? stops.findIndex((i) => i > this.cursor) : stops.length - 1 - [...stops].reverse().findIndex((i) => i < this.cursor)
    if (k < 0 || k >= stops.length) k = dir === 1 ? 0 : stops.length - 1
    this.cursor = stops[k]!
    this.center(this.cursor)
    return { pos: k, total: stops.length }
  }

  /** open every line that can open but cycles and folds (lines still to come arrive open) */
  expandAll() {
    this.captureAnchor()
    this.proj?.expandAll(this.streaming)
    this.render()
  }

  /** close every line that can close (lines still to come arrive closed) */
  collapseAll() {
    this.captureAnchor()
    this.proj?.collapseAll(this.streaming)
    this.render()
  }

  /**
   * The lines after a cycle was laid out further (a host with `Line[]` input): `lineKey` is the cycle's line; lines
   * after it move by the number of lines added, and their open / chosen / Show more state moves with them. The
   * cycle's line opens.
   */
  showCycle(lines: Line[], lineKey: string) {
    const p = this.proj
    const at = Number(lineKey.replace(/^L/, ''))
    const before = this.stream?.store.lines ?? 0
    const delta = lines.length - before
    const move = (k: string) => k.replace(/L(\d+)/g, (m, n) => (Number(n) > at ? 'L' + (Number(n) + delta) : m))
    const open = new Map<string, number>()
    const heights = new Map<string, number>()
    if (p)
      for (let i = 0; i < p.s.n; i++) {
        if (p.open[i]) open.set(move(p.keyOf(i)), p.open[i]!)
        if (p.hgt[i]) heights.set(move(p.keyOf(i)), p.hgt[i]!)
      }
    open.set(lineKey, 1)
    const picks = new Map([...this.picks].map(([k, v]) => [move(k), v] as const))
    const more = [...this.more].map(move)
    this.captureAnchor()
    const kept = this.anchorKey ? { ...this.anchorKey, key: move(this.anchorKey.key) } : undefined
    this.setSource(lines)
    this.anchorKey = kept
    this.picks = picks
    this.more = new Set(more)
    this.render()
    const q = this.proj
    if (!q) return
    for (const [k, v] of open) {
      const i = q.itemOf(k)
      if (i >= 0) q.open[i] = v
    }
    for (const [k, h] of heights) {
      const i = q.itemOf(k)
      if (i >= 0) q.hgt[i] = h
    }
    q.refresh()
    this.full = true
    this.marksV++
    this.redraw(true)
  }

  destroy() {
    this.unflash()
    this.respListeners.clear()
    this.destroyed = true
    this.offStyle()
    this.ro?.disconnect()
    this.sc?.destroy()
    this.exSc?.destroy()
    this.unlisten?.()
    this.unlistenWanted?.()
    if (this.ownSource) this.source.close()
    document.removeEventListener('click', this.onOutside, true)
    window.removeEventListener('scroll', this.closePop, true)
    this.closePop()
    this.root.remove()
  }

  // ---- behaviour ------------------------------------------------------------------------------------------------------
  private onClick = (e: MouseEvent) => {
    // selecting text (a drag, a double or triple click) opens or closes nothing
    if (!this.guard.allow(e)) return
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
    if (!el || !this.root.contains(el)) return
    this.act(el)
  }

  private onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement
    if ((e.key === 'Enter' || e.key === ' ') && el.matches('[data-act]')) {
      e.preventDefault()
      this.act(el)
    }
    if (e.key === 'Escape') this.closePop()
  }

  private act(el: HTMLElement) {
    if (el.dataset.act === 'copy-ex') {
      const p = this.exItems?.[Number(el.dataset.i)]?.parts[Number(el.dataset.p)]
      if (!p) return
      const done = () => {
        el.textContent = 'Copied'
        setTimeout(() => {
          el.textContent = 'Copy'
        }, 1200)
      }
      try {
        void navigator.clipboard.writeText(p.pretty ?? p.value).then(done, () => undefined)
      } catch {
        /* no clipboard */
      }
      return
    }
    const act = el.dataset.act
    const key = el.dataset.key ?? ''
    const p = this.proj
    if (act === 'pop') {
      this.togglePop(el)
      return
    }
    if (act === 'pick') {
      this.picks.set(key, Number(el.dataset.i))
      p?.pick(key, Number(el.dataset.i))
      this.render()
      return
    }
    if (act === 'cycle') {
      const rowId = el.dataset.cycle ?? ''
      if (this.source.openPart) {
        // the source opens it: the next structure has the part laid out, keys unchanged; the line opens
        const src = this.source
        void src.openPart!(rowId).then(() => {
          if (this.destroyed || this.source !== src) return
          this.stream = undefined
          this.pendingOpen = key
          this.render()
        })
        this.opts.onCycle?.(rowId, key)
        return
      }
      this.opts.onCycle?.(rowId, key)
      return
    }
    if (act === 'ex-resp') {
      // a response picked in the panel: a switch shows it in the lines (the panel follows); listed, the panel shows it
      const status = el.dataset.status ?? ''
      const r = this.responses()
      if (r && !r.list) this.pickResponse(status)
      else {
        this.exResponse = status
        this.panelColumn()
      }
      this.root.querySelector<HTMLElement>(`[data-act="ex-resp"][data-status="${CSS.escape(status)}"]`)?.focus({ preventScroll: true })
      return
    }
    if (act === 'pretty' || act === 'pretty-ex') {
      // an example's Show pretty / Collapse: the reader's choice, kept across draws, scrolling and style changes
      const open = el.getAttribute('aria-expanded') === 'true'
      const controls = el.getAttribute('aria-controls')
      const focused = typeof document !== 'undefined' && document.activeElement === el
      setExampleOpen(this.more, key, !open)
      if (act === 'pretty') {
        // the example's line stays where it is (the lines below it move)
        this.anchorLine(key.replace(/:j$/, ''), open)
        this.render()
      } else this.panelColumn()
      // the action drawn again keeps the focus
      if (focused && controls)
        this.root.querySelector<HTMLElement>(`[data-act="${act}"][aria-controls="${CSS.escape(controls)}"]`)?.focus({ preventScroll: true })
      return
    }
    if (act === 'more') {
      if (this.more.has(key)) this.more.delete(key)
      else this.more.add(key)
      this.render()
      return
    }
    if (act === 'toggle' && p) {
      const open = el.getAttribute('aria-expanded') === 'true'
      const i = p.itemOf(key)
      if (i < 0) return
      // a fold opens in place of its unchanged lines; any other line opens or closes its block; the line at the top
      // of the view stays where it is
      this.captureAnchor()
      if (!open && p.isFold(i)) p.openFold(i)
      else p.toggle(i, !open)
      this.full = true
      this.marksV++
      this.redraw(true)
    }
  }

  /** a part opened on demand: its line opens in the structure that has it */
  private set pendingOpen(key: string) {
    const st = this.source.stream(this.variant(this.style))
    const apply = () => {
      const p = this.proj
      if (!p || p.s !== st.store) return false
      const i = p.itemOf(key)
      if (i < 0) return false
      this.captureAnchor()
      p.open[i] = 1
      p.refresh()
      this.full = true
      this.marksV++
      this.redraw(true)
      return true
    }
    if (!apply()) {
      const off = st.listen(() => {
        if (apply()) off()
      })
    }
  }

  /** the list of a switch lives in one layer above the page, so no line paints over it */
  private togglePop(btn: HTMLElement) {
    if (this.popFrom === btn) {
      this.closePop()
      return
    }
    this.closePop()
    const src = btn.parentElement?.querySelector<HTMLElement>(':scope > .lb-swpop')
    if (!src) return
    const layer =
      document.getElementById('lb-layer') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'lb-layer' }))
    layer.className = this.root.className
    if (this.root.hasAttribute('data-theme')) layer.setAttribute('data-theme', this.root.getAttribute('data-theme')!)
    const pop = src.cloneNode(true) as HTMLElement
    pop.hidden = false
    pop.addEventListener('click', (e) => {
      const o = (e.target as HTMLElement).closest<HTMLElement>('[data-act="pick"]')
      if (o) {
        this.act(o)
      }
    })
    layer.appendChild(pop)
    this.popFrom = btn
    btn.setAttribute('aria-expanded', 'true')
    const r = btn.getBoundingClientRect()
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px'
    pop.style.top = (r.bottom + 4 + pop.offsetHeight > innerHeight ? Math.max(8, r.top - 4 - pop.offsetHeight) : r.bottom + 4) + 'px'
    pop.querySelector<HTMLElement>('.lb-swo:not([hidden])')?.focus({ preventScroll: true })
  }

  private onWheelPop = () => {
    if (this.popFrom) this.closePop()
  }

  private closePop = () => {
    if (this.popFrom) this.popFrom.setAttribute('aria-expanded', 'false')
    this.popFrom = null
    const l = document.getElementById('lb-layer')
    if (l) l.innerHTML = ''
  }

  private onOutside = (e: MouseEvent) => {
    const t = e.target as HTMLElement
    if (!this.popFrom || t.closest('#lb-layer') || t.closest('[data-act="pop"]')) return
    this.closePop()
  }
}

/** an element's vertical margins (a section's heading line keeps space above it) */
function margins(el: Element): [number, number] {
  if (typeof getComputedStyle !== 'function') return [0, 0]
  const cs = getComputedStyle(el)
  return [parseFloat(cs.marginTop) || 0, parseFloat(cs.marginBottom) || 0]
}

/** the vertical space a drawn line takes: its box and its margins (0 for a line not laid out) */
function boxHeight(el: Element): number {
  const h = el.getBoundingClientRect().height
  if (!h) return 0
  const [t, b] = margins(el)
  return h + t + b
}

/** segments: keep what fits after the field's words on its line; the rest goes behind "+N more" */
/**
 * Fit the switches and the value lists of `scope` (an element, or the elements just drawn): every measurement first,
 * then the writes, so a whole window costs one layout; only a switch that does not fit runs the hide-one-by-one fitting.
 */
export function fitSwitches(scope: HTMLElement | readonly Element[]) {
  const roots: readonly Element[] = Array.isArray(scope) ? scope : [scope as HTMLElement]
  const all = (sel: string): HTMLElement[] =>
    roots.flatMap((r) => [...(r.matches(sel) ? [r as HTMLElement] : []), ...r.querySelectorAll<HTMLElement>(sel)])
  // fresh markup (every segment shown, no "+N more") is measured as it is; a switch fitted before starts over
  const tight = all('.lb-swseg').filter((sw) => {
    const m = switchSpace(sw)
    return !!m && !m.fits()
  })
  for (const sw of tight) fitOne(sw)
  fitValues(all('.lb-vc'))
}

/** a detail's badges past two rows: Show more appears only when they do not fit; an open list keeps Show less */
export function fitValues(lists: readonly HTMLElement[] | HTMLElement) {
  const vs: readonly HTMLElement[] = Array.isArray(lists) ? lists : [...(lists as HTMLElement).querySelectorAll<HTMLElement>('.lb-vc')]
  // reads
  const seen = vs.map((v) => {
    const btn = v.nextElementSibling as HTMLElement | null
    if (!btn) return undefined
    const open = v.classList.contains('lb-open')
    const over = v.scrollHeight > v.clientHeight + 1
    // changes behind Show more: say how many were added and removed, in their colours
    const limit = v.getBoundingClientRect().top + v.clientHeight
    const hidden =
      open || !over
        ? []
        : [...v.querySelectorAll<HTMLElement>('.lb-ins, .lb-del')].filter((x) => x.getBoundingClientRect().top >= limit - 1)
    return {
      btn,
      open,
      over,
      add: hidden.filter((x) => x.classList.contains('lb-ins')).length,
      rem: hidden.filter((x) => x.classList.contains('lb-del')).length,
    }
  })
  // writes
  for (const m of seen) {
    if (!m) continue
    const { btn, open, over, add, rem } = m
    btn.hidden = !open && !over
    btn.classList.toggle('lb-mchg', add + rem > 0)
    btn.innerHTML = open
      ? 'Show less'
      : 'Show more' + (add ? ` <span class="lb-mk-add">+${add}</span>` : '') + (rem ? ` <span class="lb-mk-rem">−${rem}</span>` : '')
    btn.title = add + rem ? `${add ? add + ' added' : ''}${add && rem ? ', ' : ''}${rem ? rem + ' removed' : ''} below` : ''
  }
}

/** the room a switch has on its line, measured without changing anything; undefined when it is not laid out */
function switchSpace(sw: HTMLElement) {
  const more = sw.querySelector<HTMLElement>(':scope > .lb-swmore')
  const cell = sw.parentElement
  if (!more || !cell) return undefined
  // fitted before (segments hidden or "+N more" shown): measured again from scratch by fitOne
  if (!more.hidden || sw.querySelector(':scope > .lb-swi[hidden]')) return { fits: () => false }
  const box = cell.getBoundingClientRect()
  if (!box.width) return undefined
  const cs = getComputedStyle(cell)
  const right = box.right - parseFloat(cs.paddingRight)
  const gap = parseFloat(cs.columnGap) || 7
  let left = box.left + parseFloat(cs.paddingLeft)
  for (let p = sw.previousElementSibling; p; p = p.previousElementSibling) {
    const b = p.getBoundingClientRect()
    if (b.width) {
      left = Math.max(left, b.right + gap)
      break
    }
  }
  let after = 0
  // what follows the switch on its line; the hover line to required / optional stretches, so it counts at its minimum
  for (let n = sw.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.classList.contains('lb-brk')) break
    if (n.classList.contains('lb-lead')) {
      after += 16 + gap
      continue
    }
    const w = n.getBoundingClientRect().width
    if (w) after += w + gap
  }
  const avail = right - left - after
  const prev = sw.previousElementSibling
  const wrapped = () => !!prev && sw.getBoundingClientRect().top > prev.getBoundingClientRect().bottom - 4
  return { fits: () => sw.scrollWidth + 4 <= avail && !wrapped() }
}

function fitOne(sw: HTMLElement) {
  const segs = [...sw.querySelectorAll<HTMLElement>(':scope > .lb-swi')]
  const more = sw.querySelector<HTMLElement>(':scope > .lb-swmore')
  if (!more) return
  segs.forEach((s) => {
    s.hidden = false
  })
  more.hidden = true
  const cell = sw.parentElement
  if (!cell || !cell.getBoundingClientRect().width) return
  const cs = getComputedStyle(cell)
  const right = cell.getBoundingClientRect().right - parseFloat(cs.paddingRight)
  const gap = parseFloat(cs.columnGap) || 7
  let left = cell.getBoundingClientRect().left + parseFloat(cs.paddingLeft)
  for (let p = sw.previousElementSibling; p; p = p.previousElementSibling) {
    const b = p.getBoundingClientRect()
    if (b.width) {
      left = Math.max(left, b.right + gap)
      break
    }
  }
  let after = 0
  // what follows the switch on its line; the hover line to required / optional stretches, so it counts at its minimum
  for (let n = sw.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.classList.contains('lb-brk')) break
    if (n.classList.contains('lb-lead')) {
      after += 16 + gap
      continue
    }
    const w = n.getBoundingClientRect().width
    if (w) after += w + gap
  }
  const avail = right - left - after
  const prev = sw.previousElementSibling
  const wrapped = () => !!prev && sw.getBoundingClientRect().top > prev.getBoundingClientRect().bottom - 4
  const fits = () => sw.scrollWidth + 4 <= avail && !wrapped()
  if (fits()) return
  const order = segs.filter((s) => !s.classList.contains('lb-on')).reverse()
  more.hidden = false
  // measure with the widest label "+N more" will have (and its change dot), so filling it in later cannot push it over
  more.querySelector('.lb-label')!.textContent = '+' + segs.length + ' more'
  more.querySelector<HTMLElement>('.lb-mk')!.textContent = segs.some((x) => x.querySelector('.lb-mk')?.textContent?.trim())
    ? '● ' + segs.length
    : ''
  let hidden = 0
  for (const s of order) {
    if (fits()) break
    s.hidden = true
    hidden++
  }
  if (!fits()) {
    // a narrow cell: the switch takes its own line and fits that
    const full = right - (cell.getBoundingClientRect().left + parseFloat(cs.paddingLeft)) - 2
    segs.forEach((s) => {
      s.hidden = false
    })
    hidden = 0
    for (const s of order) {
      if (sw.scrollWidth + 4 <= full) break
      s.hidden = true
      hidden++
    }
  }
  if (!hidden) {
    more.hidden = true
    return
  }
  const hid = new Set(segs.filter((s) => s.hidden).map((s) => s.dataset.i))
  const changed = segs.filter((s) => s.hidden && s.querySelector('.lb-mk')?.textContent?.trim())
  more.querySelector('.lb-label')!.textContent = '+' + hid.size + ' more'
  const mk = more.querySelector<HTMLElement>('.lb-mk')!
  mk.textContent = changed.length ? '● ' + changed.length : ''
  const worst = changed
    .map((s) =>
      s.classList.contains('lb-rem')
        ? 'lb-sev-b'
        : ((s.querySelector('.lb-mk')!.className.match(/lb-sev-\w/) ?? [])[0] ??
          (s.classList.contains('lb-add') ? 'lb-sev-n' : 'lb-sev-u')),
    )
    .sort((a, b) => 'brdnau'.indexOf(a[7]!) - 'brdnau'.indexOf(b[7]!))[0]
  mk.className = 'lb-mk ' + (worst ?? '')
  sw.querySelectorAll<HTMLElement>('.lb-swpop .lb-swo').forEach((o) => {
    o.hidden = !hid.has(o.dataset.i)
  })
  sw.querySelectorAll<HTMLElement>('.lb-swpop .lb-swg').forEach((g) => {
    let n = g.nextElementSibling as HTMLElement | null
    let any = false
    while (n && !n.classList.contains('lb-swg')) {
      if (!n.hidden) any = true
      n = n.nextElementSibling as HTMLElement | null
    }
    g.hidden = !any
  })
}

/** mount lines into an element */
export const mountLines = (host: HTMLElement, lines: LinesInput, opts: LinesViewOptions) => new LinesView(host, lines, opts)
