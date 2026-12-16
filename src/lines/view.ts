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
import { activeIn } from './root'
import { ClickGuard } from './click-guard'
import { fitAll, SegPop } from './seg-fit'
import { ExampleHost, type ExampleSection, type ExamplesPlace, type ExampleTab, SHARE, stickTo } from './example-host'
import { copied, type ExFormat, type MiniRow, tabKey } from './example-view'
import { type ExampleItem, exampleSides } from './examples'
import {
  emptyMarks,
  MARK_TYPES,
  type MarkType,
  type MinimapSource,
  noPreview,
  sameBar,
  type ScrollMode,
  type ScrollOption,
  scrollOptions,
} from './minimap'
import { C, K, type PreviewLine, type PreviewRows, pushToken, resetLine } from './preview'
import type { ChangeMarks, Line, TitleAction, LineView, Severity, ViewMode, ViewToken } from './model'
import { esc, hashKey, Legend, Line as LineHtml, Pane, type RenderContext } from './render'
import { AUTO_MAX, type ScrollHeight, Scroller, StaticScroller } from './scroller'
import { isSource, type LinesSource, type LinesStream, localSource, type Variant } from './source'
import { LINE_KIND_IX } from './store/columns'
import { ALL_TYPES, EST, Projection } from './store/projection'
import { bindEdgeResize, clampTo } from './edge-resize'
import {
  DEFAULT_STYLE,
  EX_SIDEBAR,
  type ExampleFormat,
  examplesPlaceOf,
  exampleShown,
  onStyle,
  readStyle,
  shareOf,
  styleClasses,
  type ViewerStyle,
  writeStyle,
} from './style'
import { pageDiffer, type ValueDiffer } from './value-diffs'
import { type WordDiff, wordDiffHtml } from '../core/word-diff'

/** the period of the placeholder hatch down a column: 12px stripes at -45° (lines.css `.lb-hatch`) */
const HATCH_PERIOD = 12 * Math.SQRT2

export interface LinesViewOptions {
  view: ViewMode
  /** @internal renders a description's Markdown (the shell's cached renderer) */
  describe?: (markdown: string) => string
  /** column labels of side by side */
  labels?: [string, string]
  /** no column labels above the lines (history mode: its bar names the versions compared); default false */
  hideColumnLabels?: boolean
  /** a fixed style (stories, tests); default: the page-wide viewer style */
  style?: Partial<ViewerStyle>
  theme?: 'light' | 'dark' | 'system'
  /** show the changes legend above the pane */
  legend?: boolean
  /**
   * a comparison's replaced descriptions show the whole old and new text (default false: only their changed words are
   * marked, inline one merged text (removed words struck, added words underlined), side by side each column its own
   * text with its own marks; a description whose two texts share too little keeps the whole texts). No effect in
   * documentation.
   */
  disableWordDiff?: boolean
  /**
   * how a comparison colours a replaced value and a replaced run of words (api-viewer-next#006): 'changed' (default) a
   * colour of its own on both sides, the old one struck; 'added-removed' the old one as removed and the new one as added.
   * A class on the view's root (`lb-marks-ar`): switching it redraws nothing.
   */
  changeMarks?: ChangeMarks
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
  /**
   * @internal a resolved 'preview' scrollbar is drawn as 'standard' (default false): the shells set it where there is
   * no room for a preview (below 900 px) or on a coarse pointer (api-viewer-next#008, D-21)
   */
  disablePreview?: boolean
  /** a wheel gesture that starts at an edge stays in the view (default false: it scrolls the page) */
  isolateScroll?: boolean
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
  /** no error and warning counts on the entry's title line (default false: they are there; a stack shows them on its bar) */
  hideProblemSummary?: boolean
  /** a host's buttons at the right end of the entry's title line (icons; Tab reaches them, Enter or Space presses) */
  titleActions?: readonly TitleAction[]
  /** one of `titleActions` was pressed: its id, and the button (a host places a popover or a toast by it) */
  onAction?: (id: string, anchor: HTMLElement) => void
  /** lines arrived from the source and were drawn (the view's height may have changed: a host's layout follows) */
  onLines?: () => void
  /** the lines shown changed without new lines (an option picked, a block opened or closed): the change stops may differ */
  onShown?: () => void
  /**
   * Examples of bodies, responses and messages (documentation and comparisons alike), never in the lines:
   * - 'style' (default): as the page-wide viewer style says, else 'block';
   * - 'block': beside each section, in a column with a draggable width and sticky while the section scrolls by (taller
   *   than the view: it scrolls with the lines until its end is in view)
   *   (documentation, inline changes; under 900 px: a block after the section), or a block after the section's last
   *   line, its before | after halves under the lines' columns (side by side);
   * - 'tab': a Schema | Example tab on each section's Body / Payload line; Example shows the same block in place of
   *   the section's lines;
   * - 'sidebar': in the view's own panel beside the lines (a comparison: Before | After | Diff per example); a view
   *   drawn in a stack shows them as 'block' (the stack has its own column);
   * - 'panel': the earlier name of 'sidebar' (deprecated); an earlier 'inline' (in the lines, no longer offered) is
   *   read as 'block';
   * - 'external': out of the lines, with no panel (a host shows them: the main shell's examples column).
   *
   * A comparison's example diff follows the lines' layout: inline lines, the inline body; side by side, the side by
   * side body (the sidebar's Diff is always inline). It is display detail: never counted, filtered or stepped through.
   */
  examples?: 'style' | 'block' | 'tab' | 'sidebar' | 'panel' | 'external'
  /**
   * examples 'tab': the tab a section opens on until the reader picks one for its kind (default 'example'; a
   * comparison's section with only examples made from the schema: 'schema')
   */
  examplesTab?: ExampleTab
  /**
   * examples 'block': the column's share of the lines' width, 0.25–0.6. Default: the page-wide viewer style's
   * `examplesColumn`, else 0.4. The reader drags it (or moves it with ← / →): kept page-wide in the style.
   */
  examplesColumn?: number
  /**
   * how every example (in the lines and out of them) shows a JSON value: 'json' or 'yaml' always (no toggle),
   * 'json-yaml' / 'yaml-json' a JSON | YAML toggle that starts on JSON / on YAML. Default: the page-wide viewer
   * style's `exampleFormat`, else 'json-yaml'. The reader's pick on a toggle is kept page-wide (the style's
   * `exampleFormatPick`) and wins over the starting value.
   */
  exampleFormat?: ExampleFormat
  /**
   * A comparison's example value diffs: a differ (the viewer passes its session's, which compares in the worker), or
   * false (no value diff: an example that changed is drawn as its after value). Default: compared on the page, the
   * comparison's module imported the first time a changed example is drawn.
   */
  valueDiff?: ValueDiffer | false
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

/** a section whose example the lines place (examples 'block' and 'tab'): its anchor line and visible run */
interface ExGroup {
  s: ExampleSection
  /** the section's Body / Payload line (the tabs' line, the column's top), its key */
  anchor: number
  key: string
  /** visible positions of the anchor and of the section's last line, and that line's key */
  a: number
  b: number
  lastKey: string
  /** a part (its Example tab can replace its lines); a section that is no part keeps its example under it, as a block */
  part: boolean
  /** the Example tab shows: the section's lines are replaced */
  replaced: boolean
}

/** below this width (px) the column beside a section folds into a block after it */
const FOLD_AT = 900
/** a value differ that compares nothing (`valueDiff: false`): a changed example is drawn as its after value */
const NO_DIFFER: ValueDiffer = async (pairs) => pairs.map(() => ({ kind: 'same' as const, formatting: false }))

/** where to scroll: a visible line's position, a line's key, or a position in px */
export type ScrollTarget = number | string | { px: number }

/** px drawn beyond the view above and below; the window is drawn again when the view leaves its inner half */
const MARGIN = 400
/** an example block's estimated px before it is drawn: its margins and padding, a heading or title row, a code row */
const BLOCK_EST = { chrome: 48, head: 30, row: 18.6 }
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
  /** word diffs of the drawn replaced descriptions, by their two rendered texts; cleared with the lines */
  private words = new Map<string, WordDiff>()
  private wordsWarned = false
  /** the list of a switch or a picker, open in one layer above the page (no line paints over it) */
  private pop = new SegPop({ theme: () => this.root, pick: (o) => this.act(o) })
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
  /** how the examples show a JSON value, and whether their JSON | YAML toggle shows */
  private exFormat: { format: ExFormat; toggle: boolean } | undefined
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
  /** the examples sidebar is drawn (examples 'sidebar', a view of its own) */
  private exItems: ExampleItem[] | undefined
  /** examples out of the lines (block, tab, sidebar): their sections and the reader's choices */
  private ex: ExampleHost | undefined
  /** where they are now, and the sections placed in the lines (cached per projection version and choices) */
  private exPlace: ExamplesPlace | undefined
  private exV = 0
  private exGroupsOf: { p: Projection; v: number; ex: number; count: number; groups: ExGroup[] } | undefined
  /** the column's spacer under each section (by its anchor line's key): px it adds so the section is as tall as its example */
  private exSpacer = new Map<string, number>()
  /** the px of the example block each line holds as last measured (by item), for the preview's rows */
  private exPx = new Map<number, number>()
  /** the columns drawn (by anchor key): their HTML and where their example sits (px down) */
  private exCols = new Map<string, { el: HTMLElement; html: string; div: HTMLElement; y?: number }>()
  private exLayer: HTMLElement | undefined
  /** the column's divider is being dragged (its share is the reader's until the gesture ends) */
  private exDragging = false
  /** the examples sidebar's resize handle (unbind) */
  private exSideRz: (() => void) | undefined
  /** the response last chosen on the lines' switch: the sidebar's while the lines list every response */
  private exResponse: string | undefined
  /** listeners of the responses state, and its last signature */
  private respListeners = new Set<(r: ResponsesState | undefined) => void>()
  private respSig = ''
  /** listeners of the examples the lines pick, the last picks and the examples they were applied to */
  private pickListeners = new Set<(picks: Readonly<Record<string, string>>) => void>()
  private pickSig = ''
  private pickSrc: unknown
  /** bumped whenever the minimap's marks may have moved */
  private marksV = 0
  private width = 0
  /** a view that scrolls itself: its viewport's width (narrower by its bar while the bar shows) */
  private vpWidth = 0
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
          isolateScroll: !!opts.isolateScroll,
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
    // the examples' tab lists and the column's divider keep their keys from the scroller's
    this.root.addEventListener('keydown', this.onExKey, true)
    this.root.addEventListener('pointerdown', this.onDivider, true)
    // a wheel over an example block's code scrolls the code first, then (a new gesture at its edge) the lines
    // the page-wide style changed: the lines (and a scrollbar that follows the style) follow it
    this.offStyle = onStyle(() => {
      // an example size this view just kept page-wide: already laid out (a full draw would replace its handle)
      if (this.exWriting) return
      this.applyScroll()
      this.render()
    })
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((es) => {
        const vp = this.sc?.viewport
        const e = es.filter((x) => x.target !== vp)
        // the viewport alone narrowed or widened (its standard bar shown or hidden as the content outgrew or fitted
        // the view): the lines drawn rewrap in this frame
        const v = es.find((x) => x.target === vp)
        if (v) {
          const was = this.vpWidth
          this.vpWidth = Math.round(v.contentRect.width)
          if (!e.length && was && was !== this.vpWidth && this.proj && this.width) this.rewrap()
        }
        if (!e.length) return
        const nw = Math.round(e[0]!.contentRect.width)
        if (nw !== this.width) {
          const first = !this.width
          const fold = this.exBlock()
          this.width = nw
          fitSwitches(this.root)
          // the examples' columns fold into blocks after their sections (or back): drawn again, the line at the top kept
          if (!first && this.proj && this.exBlock() !== fold) {
            this.captureAnchor()
            this.render()
            return
          }
          // lines rewrap at another width. A view that scrolls itself: the lines drawn measured again in this frame
          // (a ResizeObserver runs before the paint), the others keep their heights until they are drawn. A stack's
          // entry: its heights are estimates again (its stack lays its entries out again)
          if (first || !this.proj) return
          if (this.mode === 'own') this.rewrap()
          else {
            this.captureAnchor()
            this.proj.hgt.fill(0)
            this.proj.resum()
            this.estimateBlocks()
            this.full = true
            this.redraw(true)
          }
        }
      })
      // the lines' own width: a sidebar beside them takes its width from them (its handle resizes the lines)
      this.ro.observe(this.main ?? this.root)
      if (this.sc) this.ro.observe(this.sc.viewport)
    }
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
    const o = scrollOptions(this.opts.scroll, this.opts.scrollDefault ?? 'preview', this.style)
    return this.opts.disablePreview && o.mode === 'preview' ? noPreview(o) : o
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
    // the change marks' colours: a class on the root (and the scrollbar's preview drawn again), nothing else redrawn
    if ('changeMarks' in patch) {
      this.opts = { ...this.opts, changeMarks: patch.changeMarks }
      this.root.classList.toggle('lb-marks-ar', patch.changeMarks === 'added-removed')
      this.sc?.minimap?.invalidate()
      if (Object.keys(patch).length === 1) return
    }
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
    // a preview drawn as a standard bar or back: only the bar changes (the lines and the position stay)
    if ('disablePreview' in patch && !!patch.disablePreview !== !!this.opts.disablePreview) {
      this.opts = { ...this.opts, disablePreview: !!patch.disablePreview }
      if (patch.scroll === undefined) this.applyScroll()
      if (Object.keys(patch).length === 1) return
    }
    if (patch.scroll !== undefined) this.setScroll(patch.scroll)
    if ('valueDiff' in patch && this.ex) this.ex.setDiffer(this.differOf(patch.valueDiff))
    // the descriptions rewrap: the line at the top stays (the lines drawn are measured again by this render's draw)
    if ('disableWordDiff' in patch && !!patch.disableWordDiff !== !!this.opts.disableWordDiff && this.proj) this.captureAnchor()
    // side by side and inline switched (the shell's width, a reader's pick): the line at the top stays
    if (patch.view !== undefined && patch.view !== this.opts.view && this.proj) this.captureAnchor()
    const { lines: _l, frame: _f, height: _h, maxHeight: _m, ...rest } = patch
    this.opts = { ...this.opts, ...rest }
    this.render()
  }

  /** a view that scrolls itself: 'auto' (as tall as its lines up to `maxHeight`) or 'fill' (as its host); the lines stay */
  setSize(height: ScrollHeight, maxHeight?: number | string): void {
    this.opts = { ...this.opts, height, ...(maxHeight !== undefined ? { maxHeight } : {}) }
    this.sc?.setHeight(height, maxHeight)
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
    this.words.clear()
  }

  /** the cached word diff of two rendered descriptions; a failure draws today's display, said once */
  private wordDiff = (before: string, after: string): WordDiff => {
    const key = before + '\0' + after
    let d = this.words.get(key)
    if (!d) {
      try {
        d = wordDiffHtml(before, after)
      } catch (e) {
        if (!this.wordsWarned) console.warn('[api-doc-viewer] A description word diff failed; the whole texts are shown.', e)
        this.wordsWarned = true
        throw e
      }
      this.words.set(key, d)
    }
    return d
  }

  /** the variant of the structure for the current view and style */
  private variant(style: ViewerStyle): Variant {
    return {
      docs: this.opts.view === 'docs',
      annotations: style.annotations,
      optionsList: style.options === 'list',
    }
  }

  /**
   * Where examples go: the view's option, else the style's, else 'block' ('panel' is 'sidebar', an earlier 'inline'
   * is 'block'); a framed view has no sidebar: 'block' (a stack has its own column and says 'external' when it shows it)
   */
  private examplesAt(style: ViewerStyle): 'external' | ExamplesPlace {
    const o = this.opts.examples
    if (o === 'external') return o
    const v = (o && o !== 'style' ? examplesPlaceOf(o) : undefined) ?? style.examples ?? 'block'
    return v === 'sidebar' && this.mode === 'framed' ? 'block' : v
  }

  private wantPanel(style: ViewerStyle) {
    return this.examplesAt(style) === 'sidebar' && style.annotations
  }

  render() {
    if (this.destroyed) return
    this.closePop()
    const style = this.style
    const exFormat = (this.exFormat = exampleShown(this.opts.exampleFormat ?? style.exampleFormat, style.exampleFormatPick))
    const ctx: RenderContext = {
      view: this.opts.view,
      style,
      more: this.more,
      exFormat,
      ...(this.opts.describe ? { md: this.opts.describe } : {}),
      ...(!this.opts.disableWordDiff && this.opts.view !== 'docs' ? { words: this.wordDiff } : {}),
    }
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
      problemSummary: !this.opts.hideProblemSummary,
      types: typesMask(this.opts.changeTypes),
      actions: this.opts.titleActions ?? [],
    })
    const at = this.examplesAt(ctx.style)
    const place = ctx.style.annotations && (at === 'block' || at === 'tab' || at === 'sidebar') ? at : undefined
    this.exPlace = place
    if (place) {
      if (!this.ex) {
        this.ex = new ExampleHost(this.differOf(this.opts.valueDiff), () => this.exReady())
      }
      // the option, else the page-wide style, else the default (examples-host SHARE, 'json', 'auto')
      const share = clampShare(this.opts.examplesColumn ?? ctx.style.examplesColumn ?? SHARE.dflt)
      if (share !== this.ex.share && !this.exDragging) {
        this.ex.share = share
        // the lines rewrap at the column's new width: the line at the top stays; the lines drawn are measured again
        // by this render's draw, the others keep their heights (and their sections' spacers) until they are drawn
        if (this.exBlock() === 'column' && this.proj) this.captureAnchor()
      }
      this.ex.format = exFormat.format
      this.ex.toggle = exFormat.toggle
      this.ex.setItems(this.stream!.examples, this.opts.view === 'docs')
    }
    const items = place === 'sidebar' && this.wantPanel(ctx.style) && this.mode === 'own' ? this.stream!.examples : []
    const panel = items.length > 0
    this.exItems = panel ? items : undefined
    this.applyReplaced()
    this.views.clear()
    this.exV++
    const own = this.mode === 'own' ? (this.opts.height === 'auto' ? ' lb-auto' : ' lb-fill') : ''
    this.root.className =
      styleClasses(ctx.style) +
      ' lb-root' +
      own +
      (panel ? ' lb-withex lb-xside' : '') +
      (this.exBlock() === 'column' ? ' lb-xcols' : '') +
      (this.opts.changeMarks === 'added-removed' ? ' lb-marks-ar' : '')
    if (this.ex && this.exBlock() === 'column') this.root.style.setProperty('--lb-xshare', String(this.ex.share))
    else this.root.style.removeProperty('--lb-xshare')
    if (panel && ctx.style.examplesSidebar !== undefined) this.root.style.setProperty('--lb-exs-w', `${ctx.style.examplesSidebar}px`)
    else this.root.style.removeProperty('--lb-exs-w')
    if (this.opts.theme && this.opts.theme !== 'system') this.root.setAttribute('data-theme', this.opts.theme)
    else this.root.removeAttribute('data-theme')
    this.responsesChanged()
    this.picksChanged()
    if (this.mode === 'own') this.panelColumn()
    this.estimateBlocks()
    this.full = true
    this.marksV++
    this.redraw(true)
  }

  /** the response the view's own sidebar shows: the lines' chosen one (a switch), else the one last chosen there */
  private panelResponse(): string | undefined {
    const r = this.responses()
    return r && !r.list ? r.selected : this.exResponse
  }

  /** the examples panel in a column of its own beside the lines, scrolled by its own scroller */
  private panelColumn() {
    if (!this.exItems) {
      this.exSideRz?.()
      this.exSc?.destroy()
      this.exCol?.remove()
      this.exSc = this.exCol = this.exSideRz = undefined
      return
    }
    if (!this.exCol) {
      this.exCol = document.createElement('div')
      this.exCol.className = 'lb-exs'
      this.root.appendChild(this.exCol)
      this.exSc = new StaticScroller(this.exCol, { label: 'Examples', className: 'lb-sc-hover' })
      // its width: a handle on its inner (left) edge, kept page-wide
      const rz = document.createElement('div')
      rz.className = 'lb-exs-rz'
      rz.tabIndex = 0
      rz.setAttribute('role', 'separator')
      rz.setAttribute('aria-orientation', 'vertical')
      rz.setAttribute('aria-label', 'Width of the examples sidebar')
      rz.setAttribute('aria-valuemin', String(EX_SIDEBAR.min))
      rz.setAttribute('aria-valuemax', String(EX_SIDEBAR.max))
      rz.title = 'Drag to resize, double-click to reset'
      this.exCol.appendChild(rz)
      const col = this.exCol
      this.exSideRz = bindEdgeResize(rz, {
        edge: 'left',
        size: () => Math.round(col.getBoundingClientRect().width) || this.style.examplesSidebar || EX_SIDEBAR.dflt,
        min: EX_SIDEBAR.min,
        // the lines keep 320 px at least
        max: () => clampTo(this.root.clientWidth - 320, EX_SIDEBAR.min, EX_SIDEBAR.max),
        apply: (w) => this.root.style.setProperty('--lb-exs-w', `${w}px`),
        commit: (w) => {
          if (w === undefined) this.root.style.removeProperty('--lb-exs-w')
          this.keepStyle({ examplesSidebar: w })
        },
      })
    }
    const rz = this.exCol.querySelector<HTMLElement>(':scope > .lb-exs-rz')
    rz?.setAttribute('aria-valuenow', String(this.style.examplesSidebar ?? EX_SIDEBAR.dflt))
    this.exSc!.el.innerHTML = this.ex!.sidebarHtml(this.panelResponse(), !!this.opts.showUnchanged, this.uid)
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
    this.exPx.clear()
    this.stream = st
    const p = new Projection(st.store, {
      view: this.opts.view,
      chevron: this.style.chevron,
      cycles: !!this.opts.onCycle || !!this.source.openPart,
      unchanged: !!this.opts.showUnchanged,
      problemSummary: !this.opts.hideProblemSummary,
      types: typesMask(this.opts.changeTypes),
      actions: this.opts.titleActions ?? [],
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
      // the examples (their sidebar, sections) show once they arrived
      if (this.exPlace && this.ex && this.ex.sections.size === 0 && st.examples.length) this.render()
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
    // examples that arrived with it: placed (the examples the lines pick among them too)
    if (this.exPlace && this.ex && st.examples.length && this.ex.setItems(st.examples, this.opts.view === 'docs')) this.render()
    else this.picksChanged()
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

  /** Keep a line where it is in the view across the next draw (a section's Schema | Example tab: its height changes) */
  private anchorLine(lineKey: string) {
    const p = this.proj
    if (!p || !this.win || !p.count) return
    const k = p.posOf(p.itemOf(lineKey))
    if (k < 0) return
    this.anchorKey = { key: lineKey, off: this.chromeTop + p.sums[k]! - this.drawnTop, at: this.drawnTop }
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
    return exampleSides(this.stream?.examples ?? []).after
  }

  /** @internal the examples as collected (a comparison's: both sides, tagged), the same array until they change */
  get collectedExamples(): ExampleItem[] {
    return this.stream?.examples ?? []
  }

  /** the entry's examples on each side (a comparison; documentation: the same items on both), for a host's own panel */
  exampleSides(): { before: ExampleItem[]; after: ExampleItem[]; diff: boolean } {
    return exampleSides(this.stream?.examples ?? [])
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
      this.opts.onShown?.()
    }
    return true
  }

  /** follow the responses state (the chosen response, responses that arrived); returns the unsubscribe */
  onResponses(cb: (r: ResponsesState | undefined) => void): () => void {
    this.respListeners.add(cb)
    return () => this.respListeners.delete(cb)
  }

  /**
   * The example each place shows as the lines choose it: where a choice has an example per member (the oneof of an
   * rpc's message), the chosen member's (place → the example's title). Places not named: none chosen in the lines.
   */
  examplePicks(): Record<string, string> {
    const p = this.proj
    const out: Record<string, string> = {}
    if (!p) return out
    for (const x of this.stream?.examples ?? []) {
      if (!x.choice || x.title === undefined || Object.hasOwn(out, x.where)) continue
      if (p.chosen(x.choice[0]) === x.choice[1]) out[x.where] = x.title
    }
    return out
  }

  /** follow the examples the lines pick (another member chosen, examples that arrived); returns the unsubscribe */
  onExamplePicks(cb: (picks: Readonly<Record<string, string>>) => void): () => void {
    this.pickListeners.add(cb)
    return () => this.pickListeners.delete(cb)
  }

  /** the examples the lines pick changed since last told (or arrived anew): the view's own places and the listeners follow */
  private picksChanged(): boolean {
    const picks = this.examplePicks()
    const sig = JSON.stringify(picks)
    const src = this.stream?.examples
    if (sig === this.pickSig && src === this.pickSrc) return false
    const told = sig !== this.pickSig
    this.pickSig = sig
    this.pickSrc = src
    if (this.ex) for (const [w, t] of Object.entries(picks)) this.ex.pickTitle(w, t)
    if (told) for (const cb of [...this.pickListeners]) cb(picks)
    return true
  }

  /** the responses state changed since last told: the listeners and the view's own panel follow */
  private responsesChanged(): boolean {
    const r = this.responses()
    const sig = r ? `${r.list}|${r.selected ?? ''}|${r.responses.map((x) => x.status).join(',')}` : ''
    if (sig === this.respSig) return false
    if (r && !r.list && r.selected !== undefined) this.exResponse = r.selected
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
      if (this.exPlace === 'block' || this.exPlace === 'tab') v = this.exDecorate(k, v)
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
    const blocks = this.blockRows()
    const rows: PreviewRows = blocks
      ? this.withBlocks(p, version, split, blocks)
      : {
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

  /**
   * The example blocks in the lines (examples 'block' after a section, an Example tab's panel), for the preview: the
   * visible position of the line that holds each and the rows it shows; undefined when there are none
   */
  private blockRows(only?: (k: number) => boolean): Map<number, MiniRow[]> | undefined {
    const ex = this.ex
    const row = this.exPlace === 'tab' || this.exBlock() === 'row'
    if (!ex || !row || !this.proj) return undefined
    const body = this.opts.view === 'side-by-side' ? 'sbs' : 'inline'
    const out = new Map<number, MiniRow[]>()
    for (const g of this.exGroups()) {
      const p = this.proj
      // a tab's panel while its part is open (as exExtra draws it)
      const tab = this.exPlace === 'tab' && g.part
      if (tab && (!g.replaced || (p.expandable(g.anchor) && !p.openOf(g.anchor)))) continue
      const k = tab ? g.a : g.b
      if (only && !only(k)) continue
      out.set(k, ex.blockRows(g.s, body, !!this.opts.showUnchanged, !tab))
    }
    return out.size ? out : undefined
  }

  /**
   * The lines that hold an example block and are not measured yet: their height estimated with the block's rows (its
   * code's rows and its title rows), so the scrollbar, the preview, previous / next and a reveal are close before the
   * block is drawn (and measured)
   */
  private estimateBlocks() {
    const p = this.proj
    const blocks = p && this.blockRows((k) => !p.hgt[p.visible[k]!])
    if (!p || !blocks) return
    let first = Infinity
    for (const [k, rs] of blocks) {
      const item = p.visible[k]!
      if (p.hgt[item]) continue
      const heads = rs.findIndex((r) => r.depth > 0 || r.key > 0)
      p.setHeight(item, EST + BLOCK_EST.chrome + Math.max(1, heads) * BLOCK_EST.head + Math.max(0, rs.length - heads) * BLOCK_EST.row)
      first = Math.min(first, k)
    }
    if (first !== Infinity) p.resumFrom(first)
  }

  /**
   * The preview's rows with the example blocks drawn in them: a line that holds a block is its own row, then a row per
   * row of the block (as code rows), the line's height shared between them as drawn (its own part, then the block's:
   * measured, else estimated at the block's share)
   */
  private withBlocks(p: Projection, version: number, split: boolean, blocks: Map<number, MiniRow[]>): PreviewRows {
    const n = p.count
    let extra = 0
    for (const rs of blocks.values()) extra += rs.length
    const count = n + extra
    // the first row of each line, and each row's line and its row in the block (0: the line itself)
    const first = new Int32Array(n + 1)
    const lineOf = new Int32Array(count)
    const subOf = new Int32Array(count)
    let r = 0
    for (let k = 0; k < n; k++) {
      first[k] = r
      lineOf[r] = k
      subOf[r++] = 0
      const rs = blocks.get(k)
      if (rs)
        for (let j = 1; j <= rs.length; j++) {
          lineOf[r] = k
          subOf[r++] = j
        }
    }
    first[n] = count
    const docs = this.opts.view === 'docs'
    const base = () => this.chromeTop
    // a line's own px (the rest is its block's) and the px of one of its block's rows
    const split2 = (k: number, m: number): [own: number, step: number] => {
      const h = p.sums[k + 1]! - p.sums[k]!
      const bx = Math.min(h, this.exPx.get(p.visible[k]!) ?? h - Math.min(h, EST))
      return [h - bx, m ? bx / m : 0]
    }
    const top = (q: number): number => {
      if (q >= count) return base() + p.sums[n]!
      const i = Math.max(0, q)
      const k = lineOf[i]!
      const sub = subOf[i]!
      if (!sub) return base() + p.sums[k]!
      const [own, step] = split2(k, blocks.get(k)!.length)
      return base() + p.sums[k]! + own + (sub - 1) * step
    }
    return {
      version,
      count,
      split,
      top,
      at: (y) => {
        const k = Math.max(0, Math.min(n - 1, p.lineAt(y - base())))
        const rs = blocks.get(k)
        if (!rs) return first[k]!
        const [own, step] = split2(k, rs.length)
        const d = y - base() - p.sums[k]! - own
        if (d < 0 || !step) return first[k]!
        return first[k]! + Math.min(rs.length, 1 + Math.floor(d / step))
      },
      line: (q: number, out: PreviewLine, tokens: boolean) => {
        const k = lineOf[q]!
        const sub = subOf[q]!
        if (!sub) {
          p.previewLine(k, out, tokens)
          return
        }
        resetLine(out)
        const m = blocks.get(k)![sub - 1]!
        out.kind = K.line
        out.indent = 2 + 2 * m.depth
        // an example's rows are code rows: no change background, no severity (a value diff is never counted); its
        // added and removed values in the add / remove colour (none for an example made from the schema)
        if (!tokens) return
        const mark = docs ? undefined : m.mark
        const color = mark === 'add' ? C.add : mark === 'remove' ? C.remove : C.value
        const sides = split ? (m.side === 'before' ? [0] : m.side === 'after' ? [1] : [0, 1]) : [0]
        for (const sd of sides) {
          if (m.key) pushToken(out, sd, 0, m.key, mark ? color : C.key)
          pushToken(out, sd, m.key ? m.key + 1 : 0, m.text, color)
        }
      },
    }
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
    for (let round = 0; round < 3; round++) {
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
      this.skip = this.win && p.count ? p.sums[this.win.from]! : 0
      // the columns beside their sections, placed in this frame; a section that grew to its example moves the lines
      // under it, the line at the top of the view stays where it was
      if (this.exBlock() !== 'column' || !this.placeColumns(top, view)) break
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
      this.block.innerHTML =
        legend + Pane(vs, ctx, this.opts.hideColumnLabels ? false : this.opts.labels, (l, j) => this.exExtra(l, from + j))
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
        for (let i = a; i < b; i++) {
          const v = this.at(i)
          out += LineHtml(v, ctx) + this.exExtra(v, i)
        }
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
      // the line that was drawn last now has its next line after it: measured again (a line's height can follow the
      // line after it, e.g. a field's padding above its details), else it keeps the height it had at the window's end
      if (to > old.to && old.to > from) for (const el of this.drawnEls.get(old.to - 1) ?? []) fresh.push(el)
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
      const i = this.keyIndex(k.replace(/:(sub|ex)$/, ''))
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
    this.hatchPhase()
    const seen = new Map<number, number>()
    for (const el of els) {
      const key = (el as HTMLElement).dataset.k!
      const k = this.keyIndex(key.replace(/:(sub|ex)$/, ''))
      if (k < 0) continue
      const h = boxHeight(el)
      seen.set(k, (seen.get(k) ?? 0) + h)
      if (key.endsWith(':ex')) this.exPx.set(p.visible[k]!, h)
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

  /** the placeholder stripes continue from row to row: each row holding one gets its top in the stripes' period
   *  (`--hy`, 12√2 px down the -45° hatch), which shifts its gradient to one origin for the whole layer */
  private hatchPhase(): void {
    const layer = this.sc?.layer
    if (!layer) return
    const cells = layer.querySelectorAll<HTMLElement>('.lb-c.lb-hatch')
    if (!cells.length) return
    const top = layer.getBoundingClientRect().top
    for (const c of cells) {
      const row = c.parentElement
      if (!row) continue
      const y = row.getBoundingClientRect().top - top
      const hy = (((y % HATCH_PERIOD) + HATCH_PERIOD) % HATCH_PERIOD).toFixed(2)
      const was = row.style.getPropertyValue('--hy')
      // phase 0 is the stylesheet's default: no property (and no style written where there is no layout)
      if (hy === '0.00' || hy === HATCH_PERIOD.toFixed(2)) {
        if (was) row.style.removeProperty('--hy')
      } else if (was !== hy) row.style.setProperty('--hy', hy)
    }
  }

  // ---- scrolling ------------------------------------------------------------------------------------------------------
  /** the position of the lines (px from the top; a framed view: 0) */
  get scrollTop(): number {
    return this.sc?.y ?? 0
  }

  /**
   * The first line in view: its key and how far (px) the view starts below its top; undefined before lines are drawn.
   * `scrollTo(key, { align: 'start' })` and then that offset put the view back where it was (history mode's restore).
   */
  topLine(): { key: string; offset: number } | undefined {
    const p = this.proj
    if (!p || !p.count) return undefined
    const top = this.scrollTop
    const k = Math.min(p.count - 1, p.lineAt(Math.max(0, top - this.chromeTop)))
    return { key: p.keyOf(p.visible[k]!), offset: Math.max(0, top - this.lineTop(k)) }
  }

  /** @internal a framed view: the line at px `y` of it, its key and px into it (the stack's place, D-14) */
  lineAtPx(y: number): { key: string; offset: number } | undefined {
    const p = this.proj
    if (!p || !p.count) return undefined
    const k = Math.min(p.count - 1, p.lineAt(Math.max(0, y - this.chromeTop)))
    return { key: p.keyOf(p.visible[k]!), offset: y - this.lineTop(k) }
  }

  /** @internal a framed view: px of a visible line's top in it (by key); undefined when it is not shown */
  pxOfLine(key: string): number | undefined {
    const k = this.keyIndex(key)
    return k < 0 ? undefined : this.lineTop(k)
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
    // a line under a section whose Example tab shows: its section shows its schema again
    if (this.exPlace === 'tab' && this.ex)
      for (let q = p.parent[i]!; q >= 0; q = p.parent[q]!)
        if (p.isReplaced(q)) {
          const g = this.exAnchors(p).find((a) => a.anchor === q)
          const sec = g && this.ex.sections.get(g.where)
          if (sec) {
            this.ex.tabs.set(sec.kind, 'schema')
            this.render()
          }
          break
        }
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
   * @internal the line an example leads to: the line of the section named `where` (examples are not in the lines);
   * undefined when no visible section has that name
   */
  exampleKey(where: string): string | undefined {
    const p = this.proj
    if (!p || !p.count) return undefined
    const { ks, wheres } = this.sectionIndex()
    const j = wheres.indexOf(where)
    return j < 0 ? undefined : p.keyOf(p.visible[ks[j]!]!)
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
    const base = this.proj?.changeStops() ?? []
    const ex = this.exampleStops()
    return ex.length ? [...new Set([...base, ...ex])].sort((a, b) => a - b) : base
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
    this.opts.onShown?.()
  }

  /** close every line that can close (lines still to come arrive closed) */
  collapseAll() {
    this.captureAnchor()
    this.proj?.collapseAll(this.streaming)
    this.render()
    this.opts.onShown?.()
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
    this.unDrag?.()
    this.unflash()
    this.respListeners.clear()
    this.destroyed = true
    this.offStyle()
    this.ro?.disconnect()
    this.sc?.destroy()
    this.exSideRz?.()
    this.exSc?.destroy()
    this.ex?.destroy()
    this.unlisten?.()
    this.unlistenWanted?.()
    if (this.ownSource) this.source.close()
    this.pop.destroy()
    this.root.remove()
  }

  // ---- examples out of the lines (block, tab, sidebar) ------------------------------------------------------------
  private differOf(o: LinesViewOptions['valueDiff']): ValueDiffer {
    return o === false ? NO_DIFFER : (o ?? pageDiffer)
  }

  /** value diffs arrived: what shows them is drawn again (the line at the top of the view stays) */
  private exReady() {
    if (this.destroyed) return
    this.captureAnchor()
    this.views.clear()
    this.exV++
    this.full = true
    this.marksV++
    this.redraw(false)
    if (this.exItems && this.mode === 'own') this.panelColumn()
  }

  /**
   * How a section's example is placed with examples 'block': a column beside it (documentation, inline changes) or a
   * block after it (side by side, or lines narrower than FOLD_AT); undefined with another place
   */
  private exBlock(): 'column' | 'row' | undefined {
    if (this.exPlace !== 'block') return undefined
    return this.opts.view === 'side-by-side' || (this.width > 0 && this.width < FOLD_AT) ? 'row' : 'column'
  }

  /** the anchors of the sections (a store scan per projection version): their Body / Payload line (else the section's) and end */
  private exAnchorsOf: { p: Projection; v: number; list: { anchor: number; end: number; where: string; part: boolean }[] } | undefined
  private exAnchors(p: Projection) {
    const c = this.exAnchorsOf
    if (c && c.p === p && c.v === p.version) return c.list
    const s = p.s
    const SECTION = LINE_KIND_IX.get('section')
    const list: { anchor: number; end: number; where: string; part: boolean }[] = []
    let cur: (typeof list)[number] | undefined
    const body = (i: number) => {
      const t = p.tokens(i)[0]
      // an operation's Body part, a message's Payload line (a field drawn as a block)
      const r = p.role(i)
      return (r === 'part' || r === 'field') && (t?.kind === 'heading' || t?.kind === 'type') && /^(body|payload)$/i.test(t.text)
    }
    for (let i = 0; i < s.n; i++) {
      const r = s.kind[i] === SECTION || body(i) ? p.responseOf(i) : undefined
      if (r) {
        // a response of a run: its Body line, its place the response's
        if (body(i))
          list.push({
            anchor: i,
            end: p.end[i]! > i ? p.end[i]! : i + 1,
            where: [r.title, r.subtitle].filter(Boolean).join(' · '),
            part: true,
          })
        continue
      }
      if (s.kind[i] === SECTION) {
        if (cur) cur.end = Math.min(cur.end, i)
        cur = undefined
        // the heading of a run of responses (its switch): each response is placed by its own Body line
        if (p.tokens(i).some((t) => t.kind === 'switch')) continue
        const part = p.role(i) === 'part'
        cur = {
          anchor: i,
          end: part && p.end[i]! > i ? p.end[i]! : s.n,
          where: [s.titleOf(i), s.subtitleOf(i)].filter(Boolean).join(' · '),
          part,
        }
        list.push(cur)
        continue
      }
      if (cur && !cur.part && body(i)) {
        cur.anchor = i
        cur.part = true
        if (p.end[i]! > i) cur.end = Math.min(cur.end, p.end[i]!)
      }
    }
    // a section ends where the next one starts
    for (let j = 0; j + 1 < list.length; j++) list[j]!.end = Math.min(list[j]!.end, list[j + 1]!.anchor)
    this.exAnchorsOf = { p, v: p.version, list }
    return list
  }

  /** the sections with examples the lines show now (examples 'block' and 'tab'), in order */
  private exGroups(): ExGroup[] {
    const p = this.proj
    const ex = this.ex
    if (!p || !ex || (this.exPlace !== 'block' && this.exPlace !== 'tab')) return []
    const c = this.exGroupsOf
    if (c && c.p === p && c.v === p.version && c.ex === this.exV && c.count === p.count) return c.groups
    const groups: ExGroup[] = []
    for (const g of this.exAnchors(p)) {
      const s = ex.sections.get(g.where)
      if (!s) continue
      const a = p.posOf(g.anchor)
      if (a < 0) continue
      const replaced = p.isReplaced(g.anchor)
      // a closed part hides its example with its lines (a tab: its line keeps the Schema | Example tabs, see exExtra)
      if (this.exPlace !== 'tab' && !replaced && g.part && p.expandable(g.anchor) && !p.openOf(g.anchor)) continue
      const b = Math.max(a, p.lowerBound(g.end) - 1)
      groups.push({ s, anchor: g.anchor, key: p.keyOf(g.anchor), a, b, lastKey: p.keyOf(p.visible[b]!), replaced, part: g.part })
    }
    this.exGroupsOf = { p, v: p.version, ex: this.exV, count: p.count, groups }
    return groups
  }

  private exGroupAt(k: number): ExGroup | undefined {
    for (const g of this.exGroups()) if (k >= g.a && k <= g.b) return g
    return undefined
  }

  /** examples 'tab': the parts whose lines the Example tab replaces */
  private applyReplaced() {
    const p = this.proj
    if (!p) return
    const set = new Set<number>()
    const ex = this.ex
    if (this.exPlace === 'tab' && ex)
      for (const g of this.exAnchors(p)) {
        const s = ex.sections.get(g.where)
        if (s && g.part && ex.tabOf(s, this.opts.examplesTab) === 'example') set.add(g.anchor)
      }
    p.setReplaced(set)
  }

  /** a line of a section with examples: in the column's group (it leaves the column's room), or with the section's tabs */
  private exDecorate(k: number, v: LineView): LineView {
    const g = this.exGroupAt(k)
    if (!g) return v
    if (this.exBlock() === 'column' && v.role !== 'section') v = { ...v, exCol: true }
    if (this.exPlace === 'tab' && k === g.a && (g.replaced || this.proj!.isParent(g.anchor))) {
      const ex = this.ex!
      const on = ex.tabOf(g.s, this.opts.examplesTab)
      const dot = ex.sectionChange(g.s)
      const tok: ViewToken = {
        kind: 'exampleTabs',
        text: '',
        tabs: {
          kind: g.s.kind,
          label: g.s.label,
          on,
          id: `${this.uid}-xt${hashKey(g.s.where)}`,
          ...(dot ? { dot, dotTitle: ex.sectionChangeTitle(g.s) } : {}),
        },
      }
      // on the after side's line (side by side), the side that has the line otherwise
      let c = v.cells.length - 1
      while (c > 0 && v.cells[c]!.missing) c--
      v = { ...v, cells: v.cells.map((cell, j) => (j === c ? { ...cell, tokens: [...cell.tokens, tok] } : cell)) }
    }
    return v
  }

  /** what a line draws after it: its section's example block, the Example tab's panel, the column's spacer */
  private exExtra(v: LineView, k: number): string {
    if (this.exPlace !== 'block' && this.exPlace !== 'tab') return ''
    const g = this.exGroupAt(k)
    const ex = this.ex
    if (!g || !ex) return ''
    const body = this.opts.view === 'side-by-side' ? 'sbs' : 'inline'
    const unch = !!this.opts.showUnchanged
    const mode = this.exBlock()
    // a section that is no part (an rpc's request): its example under it, as a block
    if (this.exPlace === 'tab' && g.part) {
      // the Example tab's panel, while its part is open (closed: hidden as its schema lines are)
      const p = this.proj!
      if (!g.replaced || k !== g.a || (p.expandable(g.anchor) && !p.openOf(g.anchor))) return ''
      const id = `${this.uid}-xt${hashKey(g.s.where)}`
      return `<div class="lb-xr" role="treeitem" aria-level="${v.depth + 1}" data-k="${esc(v.key)}:ex">${ex.gutterHtml(g.s, this.keepsType)}<div class="lb-xb lb-xtp" role="tabpanel" id="${id}-p" aria-labelledby="${id}-e">${ex.cardHtml(g.s, body, unch, false)}</div></div>`
    }
    if (k !== g.b) return ''
    if (mode === 'column') {
      const h = this.exSpacer.get(g.key) ?? 0
      return `<div class="lb-xr lb-xsp" data-k="${esc(v.key)}:ex" style="height: ${h}px" aria-hidden="true"></div>`
    }
    return `<div class="lb-xr" role="treeitem" aria-level="${v.depth + 1}" data-k="${esc(v.key)}:ex">${ex.gutterHtml(g.s, this.keepsType)}<div class="lb-xb" role="group" aria-label="Example · ${esc(g.s.label)}">${ex.cardHtml(g.s, body, unch, true)}</div></div>`
  }

  /**
   * The columns beside their sections (examples 'block', documentation and inline changes), in this frame: each over
   * its section from the Body line to its last line, its example sticky (at the view's top while the section passes
   * under it, pushed up by its end; one taller than the view moves with the lines until its far end is in view, see
   * stickTo); a section shorter than its example grows by a spacer after its last line (a
   * measured row). Returns whether a spacer changed (the heights after it moved).
   */
  private placeColumns(top: number, view: number): boolean {
    const p = this.proj
    const w = this.win
    const ex = this.ex
    const pane = this.block.querySelector<HTMLElement>(':scope > .lb-pane')
    if (!p || !w || !ex || !pane) return false
    let layer = pane.querySelector<HTMLElement>(':scope > .lb-xcl')
    if (!layer || layer !== this.exLayer) {
      layer = document.createElement('div')
      layer.className = 'lb-xcl'
      // in the lines' tree: an item of its own (a tree owns only items and groups of items)
      layer.setAttribute('role', 'treeitem')
      layer.setAttribute('aria-level', '1')
      pane.prepend(layer)
      this.exLayer = layer
      this.exCols.clear()
    }
    // the layer's top: the pane's padding box (inside its border)
    const paneTop = pane.getBoundingClientRect().top + pane.clientTop - this.block.getBoundingClientRect().top
    const base = this.chromeTop - this.skip - paneTop
    const viewTop = top - this.skip - paneTop
    const seen = new Set<string>()
    const unch = !!this.opts.showUnchanged
    let changed = false
    for (const g of this.exGroups()) {
      if (g.b < w.from || g.a >= w.to) continue
      seen.add(g.key)
      let c = this.exCols.get(g.key)
      if (!c) {
        const div = document.createElement('div')
        div.className = 'lb-xdiv'
        div.tabIndex = 0
        div.setAttribute('role', 'separator')
        div.setAttribute('aria-orientation', 'vertical')
        div.setAttribute('aria-label', 'Width of the example column')
        div.setAttribute('aria-valuemin', String(SHARE.min * 100))
        div.setAttribute('aria-valuemax', String(SHARE.max * 100))
        div.title = 'Drag to resize the example column'
        const el = document.createElement('div')
        el.className = 'lb-xcol'
        el.setAttribute('role', 'group')
        el.setAttribute('aria-label', `Example · ${g.s.label}`)
        layer.append(div, el)
        c = { el, html: '', div }
        this.exCols.set(g.key, c)
      }
      const mark = ex.gutterHtml(g.s, this.keepsType)
      const card = ex.cardHtml(g.s, 'inline', unch, true)
      const html = mark
        ? `<div class="lb-xcin lb-xcg">${mark}<div class="lb-xcc">${card}</div></div>`
        : `<div class="lb-xcin">${card}</div>`
      if (c.html !== html) {
        const active = activeIn(c.el)
        const focus = c.el.contains(active) ? focusKey(active as HTMLElement) : undefined
        c.el.innerHTML = html
        c.html = html
        if (focus) c.el.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
      }
      c.div.setAttribute('aria-valuenow', String(Math.round(ex.share * 100)))
      const inner = c.el.firstElementChild as HTMLElement
      const colH = inner.offsetHeight
      const spacer = this.exSpacer.get(g.key) ?? 0
      const lines = p.sums[g.b + 1]! - p.sums[g.a]! - spacer
      const need = Math.max(0, Math.ceil(colH - lines))
      if (Math.abs(need - spacer) > 1) {
        this.exSpacer.set(g.key, need)
        const sp = g.b < w.to ? pane.querySelector<HTMLElement>(`:scope > [data-k="${CSS.escape(g.lastKey)}:ex"]`) : null
        if (sp) {
          sp.style.height = `${need}px`
          if (this.measure(this.drawnEls.get(g.b) ?? [])) changed = true
        }
      }
      const gTop = base + p.sums[g.a]!
      const h = p.sums[g.b + 1]! - p.sums[g.a]!
      c.el.style.top = c.div.style.top = `${gTop}px`
      c.el.style.height = c.div.style.height = `${h}px`
      // a column taller than the view keeps its place while it covers the view (where it was is the start)
      c.y = stickTo(viewTop, gTop, h, colH, view, c.y)
      inner.style.transform = `translateY(${c.y}px)`
    }
    for (const [k, c] of this.exCols)
      if (!seen.has(k)) {
        c.el.remove()
        c.div.remove()
        this.exCols.delete(k)
      }
    // no column in the window: an empty item, hidden from assistive technology
    if (this.exCols.size) layer.removeAttribute('aria-hidden')
    else layer.setAttribute('aria-hidden', 'true')
    return changed
  }

  /** the sections whose examples changed, as stops of previous / next change (one per section; of a change type kept) */
  private exampleStops(): number[] {
    const ex = this.ex
    if (!ex || this.opts.view === 'docs' || (this.exPlace !== 'block' && this.exPlace !== 'tab')) return []
    return this.exGroups()
      .filter((g) => ex.sectionKept(g.s, this.keepsType))
      .map((g) => g.a)
  }

  /** whether the change-type filters keep a change type (an example's marker and stops follow them as the lines do) */
  private readonly keepsType = (sev: Severity): boolean => (typesMask(this.opts.changeTypes) & (1 << (MARK_TYPES.indexOf(sev) + 1))) !== 0

  /** the column's width changed (its divider, ← / →): the lines and the columns laid out again in this frame */
  private exRelayout() {
    if (!this.proj || !this.ex) return
    this.root.style.setProperty('--lb-xshare', String(this.ex.share))
    this.rewrap()
  }

  /**
   * The lines' width changed (the page, a sidebar's handle, the column's divider): in this frame the lines drawn are
   * measured at the new width (their rows rewrap), the columns placed and their spacers grown or shrunk to their
   * examples, the line at the top of the view kept where it is. The rows stay (a full draw would replace a handle
   * being dragged); the lines not drawn keep their heights and their sections' spacers until they are drawn: closer
   * than estimates, so the scrollbar's size and the minimap's marks do not jump.
   */
  private rewrap() {
    const p = this.proj
    if (!p || !this.win) return
    this.captureAnchor()
    const els: Element[] = []
    for (const list of this.drawnEls.values()) els.push(...list)
    this.measure(els)
    this.measureChrome()
    this.marksV++
    this.redraw(true)
  }

  /** the reader moved the column's divider: the share kept page-wide (and as this view's option, when it has one) */
  private commitShare() {
    if (!this.ex) return
    if (this.opts.examplesColumn !== undefined) this.opts = { ...this.opts, examplesColumn: this.ex.share }
    this.keepStyle({ examplesColumn: this.ex.share })
  }

  /**
   * An example size this view already laid out, kept page-wide: the other views follow it, this one is not drawn
   * again (a full draw would replace the handle in use, and with it the focus of a handle moved with the keys)
   */
  private keepStyle(patch: Parameters<typeof writeStyle>[0]) {
    this.exWriting = true
    try {
      writeStyle(patch)
    } finally {
      this.exWriting = false
    }
  }
  private exWriting = false

  /**
   * JSON | YAML picked on a toggle: the reader's pick, kept page-wide in the
   * style (every view on the page follows it and draws again); the toggle keeps the focus
   */
  private pickFormat(el: HTMLElement) {
    const f: ExFormat = el.dataset.fmt === 'yaml' ? 'yaml' : 'json'
    if (this.exFormat?.format === f) return
    const sel = `[data-act="ex-fmt"][data-ex="${CSS.escape(el.dataset.ex ?? '')}"][data-fmt="${f}"]`
    const focused = activeIn(el) === el
    writeStyle({ exampleFormatPick: f })
    // the style's event drew this view again; its sidebar's column too
    if (this.exItems && this.mode === 'own') this.panelColumn()
    if (focused) this.root.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true })
  }

  /** an example's action: a fold, a named example, a tab, the sidebar's tab, Copy; true when handled */
  private exAct(el: HTMLElement, act: string, key: string): boolean {
    const ex = this.ex
    if (!ex) return false
    const refocus = (sel: string) => this.root.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true })
    if (act === 'ex-copy') {
      const text = ex.copyText(el.dataset.ex ?? '', el.dataset.side === 'before' ? 'before' : 'after')
      if (text === undefined) return true
      try {
        void navigator.clipboard.writeText(text).then(
          () => copied(el),
          () => undefined,
        )
      } catch {
        /* no clipboard */
      }
      return true
    }
    if (act === 'ex-fold') {
      if (ex.open.has(key)) ex.open.delete(key)
      else ex.open.add(key)
    } else if (act === 'ex-pick') ex.picked.set(key, el.dataset.ex ?? '')
    else if (act === 'ex-tab') {
      const t = el.dataset.tab === 'schema' ? 'schema' : 'example'
      const kind = key as ExampleSection['kind']
      if (ex.tabs.get(kind) === t) return true
      ex.tabs.set(kind, t)
      // the section's line stays where it is
      const line = el.closest<HTMLElement>('.lb-pane > [data-k]')?.dataset.k
      if (line) this.anchorLine(line)
    } else if (act === 'ex-side') {
      const tab = (el.dataset.tab as 'before' | 'after' | 'diff') ?? 'diff'
      if (ex.side === tab) return true
      ex.side = tab
      this.panelColumn()
      refocus(`.lb-xbar [data-act="ex-side"][data-tab="${tab}"]`)
      return true
    } else return false
    const id = el.id
    // a named example picked: the focus back on its dropdown
    const sel = id ? `#${CSS.escape(id)}` : act === 'ex-pick' ? `.lb-xpick[data-key="${CSS.escape(key)}"] > [data-act="pop"]` : ''
    this.render()
    if (this.exItems && this.mode === 'own') this.panelColumn()
    if (sel) refocus(sel)
    return true
  }

  /** ← / → / Home / End in a tab list (the section's tabs, the sidebar's Before | After | Diff); ← / → on the divider */
  private onExKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    if (t.classList?.contains('lb-xdiv') && this.ex && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault()
      e.stopPropagation()
      this.ex.share = clampShare(this.ex.share + (e.key === 'ArrowLeft' ? 0.02 : -0.02))
      this.exRelayout()
      this.commitShare()
      return
    }
    // a named examples' dropdown: ↓ opens its list too (Enter and Space: as every control)
    if (e.key === 'ArrowDown' && t.dataset?.act === 'pop' && t.closest('.lb-xpick')) {
      e.preventDefault()
      e.stopPropagation()
      this.pop.toggle(t)
      return
    }
    const radio = t.getAttribute?.('role') === 'radio' && !!t.closest('.lb-xfmt, .lb-xside')
    if (!radio && (t.getAttribute?.('role') !== 'tab' || !t.closest('.lb-xtabs, .lb-xseg'))) return
    const to = tabKey(e, t)
    if (!to) return
    e.preventDefault()
    e.stopPropagation()
    to.focus({ preventScroll: true })
    this.act(to)
  }

  /**
   * The column's divider dragged: its share of the lines' width follows the pointer, laid out once per frame. The
   * pointer is followed on the window (a divider can be drawn again under it while it moves).
   */
  private onDivider = (e: PointerEvent) => {
    const d = (e.target as HTMLElement).closest?.<HTMLElement>('.lb-xdiv')
    const pane = d?.closest<HTMLElement>('.lb-pane')
    if (!d || !pane || !this.ex || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const id = e.pointerId
    d.classList.add('lb-drag')
    this.root.classList.add('lb-xdrag')
    document.documentElement.classList.add('lb-resizing-x')
    this.exDragging = true
    const r = pane.getBoundingClientRect()
    let raf = 0
    let next = this.ex.share
    const apply = () => {
      raf = 0
      if (!this.ex || next === this.ex.share) return
      this.ex.share = next
      this.exRelayout()
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id || !r.width) return
      ev.preventDefault()
      next = clampShare((r.right - ev.clientX) / r.width)
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      cancelAnimationFrame(raf)
      apply()
      for (const el of this.root.querySelectorAll('.lb-xdiv.lb-drag')) el.classList.remove('lb-drag')
      this.root.classList.remove('lb-xdrag')
      document.documentElement.classList.remove('lb-resizing-x')
      this.exDragging = false
      this.commitShare()
      this.sc?.minimap?.paint()
      removeEventListener('pointermove', move, true)
      removeEventListener('pointerup', up, true)
      removeEventListener('pointercancel', up, true)
      this.unDrag = undefined
    }
    this.unDrag?.()
    this.unDrag = () => up({ pointerId: id } as PointerEvent)
    addEventListener('pointermove', move, true)
    addEventListener('pointerup', up, true)
    addEventListener('pointercancel', up, true)
  }
  /** ends a divider's drag (the view destroyed while it is dragged) */
  private unDrag: (() => void) | undefined

  // ---- behaviour ------------------------------------------------------------------------------------------------------
  private onClick = (e: MouseEvent) => {
    // selecting text (a drag, a double or triple click) opens or closes nothing
    if (!this.guard.allow(e)) return
    // a description's link is the shell's (followLinks): it never toggles the description it is in (design.md D-15)
    if ((e.target as HTMLElement).closest?.('a[data-av-link]')) return
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
    if (!el || !this.root.contains(el)) return
    // a line or a section bar opens or closes from its chevron only (a fold's Show button is a button of its own)
    if ((el.dataset.act === 'toggle' || el.dataset.act === 'cycle') && el.matches('.lb-r, .lb-sec') && !onChevron(e, el)) return
    // a clamped text opens and closes from its Show more / Show less only; its text stays selectable (the keyboard and
    // an assistive technology, detail 0, still act on the whole clamp)
    if (el.dataset.act === 'more' && el.matches('.lb-clamp') && e.detail && !(e.target as HTMLElement).closest('.lb-more')) return
    this.act(el)
  }

  private onKey = (e: KeyboardEvent) => {
    const el = e.target as HTMLElement
    if ((e.key === 'Enter' || e.key === ' ') && el.matches('[data-act]')) {
      e.preventDefault()
      this.act(el)
    }
    // consumed when a list was open: a sheet or drawer around the lines stays open (api-viewer-next#008)
    if (e.key === 'Escape' && this.pop.button) {
      e.preventDefault()
      this.closePop()
    }
  }

  private act(el: HTMLElement) {
    const act = el.dataset.act
    const key = el.dataset.key ?? ''
    const p = this.proj
    if (act === 'ex-fmt') {
      this.pickFormat(el)
      return
    }
    if (act?.startsWith('ex-') && this.exAct(el, act, key)) return
    if (act === 'pop') {
      this.pop.toggle(el)
      return
    }
    if (act === 'action') {
      this.opts.onAction?.(el.dataset.id ?? '', el)
      return
    }
    if (act === 'pick') {
      this.picks.set(key, Number(el.dataset.i))
      p?.pick(key, Number(el.dataset.i))
      this.render()
      this.opts.onShown?.()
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
    if (act === 'more') {
      // a description with links has its toggle on Show more: the clamp says whether it fits
      const clamp = el.classList.contains('lb-more') && el.parentElement?.classList.contains('lb-clamp') ? el.parentElement : el
      // a description that fits has nothing more to show
      if (clamp.hasAttribute('data-fit')) return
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
      this.opts.onShown?.()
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

  private onWheelPop = () => {
    if (this.pop.button) this.closePop()
  }

  private closePop = () => {
    this.pop.close()
  }
}

/** a share within its bounds, to 0.1 % (as the style keeps it: the view laid out at the share it keeps) */
const clampShare = (f: number) => shareOf(f) ?? SHARE.dflt

/** a touch screen's target for a chevron: 44 px square around it (the line's touch height) */
const TOUCH_HALF = 22

/**
 * whether a click on a line or a section bar that opens or closes is on its chevron: only the chevron opens or closes
 * it, a click on the rest (its text, which stays selectable) does nothing. A click from the keyboard or an assistive
 * technology (`detail` 0) acts; a line without a chevron opens from anywhere on it. On a coarse pointer the chevron's
 * target is 44 px square around it.
 */
function onChevron(e: MouseEvent, el: HTMLElement): boolean {
  if (!e.detail) return true
  const t = e.target as HTMLElement
  if (t.closest('.lb-nbc')) return true
  const shown = (from: Element) => [...from.querySelectorAll('.lb-nbc:not(.lb-space)')].find((c) => c.getClientRects().length > 0)
  const chev = shown((t.closest('.lb-c, .lb-sec') as HTMLElement | null) ?? el)
  if (!chev) return !shown(el)
  if (typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse)').matches) return false
  const r = chev.getBoundingClientRect()
  return Math.abs(e.clientX - (r.left + r.width / 2)) <= TOUCH_HALF && Math.abs(e.clientY - (r.top + r.height / 2)) <= TOUCH_HALF
}

/** a selector that finds a focused control again after its markup was drawn again */
function focusKey(el: HTMLElement): string | undefined {
  if (el.id) return `#${CSS.escape(el.id)}`
  const act = el.dataset.act
  if (!act) return undefined
  return `[data-act="${act}"]${el.dataset.ex ? `[data-ex="${CSS.escape(el.dataset.ex)}"]` : ''}${el.dataset.key ? `[data-key="${CSS.escape(el.dataset.key)}"]` : ''}`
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

/**
 * Fit the switches (and an example section's picker) and the value lists of `scope` (an element, or the elements just
 * drawn): every measurement first, then the writes, so a whole window costs one layout; only a switch that does not
 * fit runs the hide-one-by-one fitting (src/lines/seg-fit.ts).
 */
export function fitSwitches(scope: HTMLElement | readonly Element[]) {
  const roots: readonly Element[] = Array.isArray(scope) ? scope : [scope as HTMLElement]
  fitAll(roots)
  fitValues(roots.flatMap((r) => [...(r.matches('.lb-vc') ? [r as HTMLElement] : []), ...r.querySelectorAll<HTMLElement>('.lb-vc')]))
  fitClamps(roots.flatMap((r) => [...(r.matches(CLAMP) ? [r as HTMLElement] : []), ...r.querySelectorAll<HTMLElement>(CLAMP)]))
}

/** a clamped description or long code (not a JSON value's Show pretty, which is always there) */
const CLAMP = '.lb-clamp:not(.lb-jc)'

/**
 * Show more only where the text is cut: a description or a long code value whose text fits in its lines has no
 * button (and is not a button); an open one keeps Show less only while it would be cut closed. Measured, not guessed:
 * the text's height against its clamp, at the width it is drawn at (again on a resize, the fonts in, every draw).
 * The open ones are closed for the reads and opened again after them, so the whole set costs two layouts. In the
 * inline view an old and a new value of one line share one button: they fit only when both do.
 */
export function fitClamps(clamps: readonly HTMLElement[]) {
  // writes: the open ones closed to be measured
  const open = clamps.filter((c) => c.classList.contains('lb-open'))
  for (const c of open) c.classList.remove('lb-open')
  // reads (one layout); a clamp not laid out (hidden, no width) is left as it is
  const over = new Map<HTMLElement, boolean>()
  // a word diff's marks behind a closed clamp (design.md D-12): counted like a value list's changes
  const hidden = new Map<HTMLElement, { add: number; rem: number }>()
  for (const c of clamps) {
    const body = c.firstElementChild as HTMLElement | null
    if (!body || !c.isConnected || body.clientWidth === 0) continue
    over.set(c, body.scrollHeight > body.clientHeight + 1)
    if (!body.classList.contains('lb-wd')) continue
    const limit = body.getBoundingClientRect().top + body.clientHeight
    const below = (sel: string) =>
      open.includes(c) ? 0 : [...body.querySelectorAll<HTMLElement>(sel)].filter((m) => m.getBoundingClientRect().top >= limit - 1).length
    hidden.set(c, { add: below('ins.lb-wda'), rem: below('del.lb-wdr') })
  }
  for (const c of open) c.classList.add('lb-open')
  // one line's old and new value in one cell (inline): cut when either is
  const group = (c: HTMLElement) => (c.parentElement && !c.parentElement.classList.contains('lb-qrep') ? c.parentElement : c)
  const cut = new Map<Element, Map<string, boolean>>()
  for (const [c, o] of over) {
    const g = group(c)
    const k = c.dataset.key ?? ''
    let m = cut.get(g)
    if (!m) cut.set(g, (m = new Map()))
    m.set(k, (m.get(k) ?? false) || o)
  }
  // writes
  for (const c of over.keys()) {
    const isCut = cut.get(group(c))!.get(c.dataset.key ?? '')!
    // a description with links: the button is its Show more (design.md D-15)
    const b = c.classList.contains('lb-lk') ? c.querySelector<HTMLElement>(':scope > .lb-more') : c
    if (isCut) c.removeAttribute('data-fit')
    else c.setAttribute('data-fit', '')
    const h = hidden.get(c)
    const more = h && c.querySelector<HTMLElement>(':scope > .lb-more')
    if (h && more) moreLabel(more, c.classList.contains('lb-open'), h.add, h.rem)
    if (!b) continue
    if (isCut) {
      b.setAttribute('role', 'button')
      b.tabIndex = 0
      b.setAttribute('aria-expanded', String(c.classList.contains('lb-open')))
    } else {
      b.removeAttribute('role')
      b.removeAttribute('tabindex')
      b.removeAttribute('aria-expanded')
    }
  }
}

/** a detail's badges past two rows: Show more appears only when they do not fit; an open list keeps Show less */
function fitValues(lists: readonly HTMLElement[] | HTMLElement) {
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
    moreLabel(btn, open, add, rem)
  }
}

/** Show more / Show less, with the changes behind it in their colours ("Show more +2 −1", "2 added, 1 removed below") */
function moreLabel(btn: HTMLElement, open: boolean, add: number, rem: number) {
  btn.classList.toggle('lb-mchg', add + rem > 0)
  btn.innerHTML = open
    ? 'Show less'
    : 'Show more' + (add ? ` <span class="lb-mk-add">+${add}</span>` : '') + (rem ? ` <span class="lb-mk-rem">−${rem}</span>` : '')
  btn.title = add + rem ? `${add ? add + ' added' : ''}${add && rem ? ', ' : ''}${rem ? rem + ' removed' : ''} below` : ''
}

/** mount lines into an element */
export const mountLines = (host: HTMLElement, lines: LinesInput, opts: LinesViewOptions) => new LinesView(host, lines, opts)
