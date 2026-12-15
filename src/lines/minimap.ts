/**
 * Minimap: the scroller's vertical bar beside the viewport, in place of a native scrollbar.
 * Two renderings of the same bar (`scroll`):
 *
 * - 'standard': a thin scrollbar. A thumb shows the part in view (dragged, or a click on the bar centres the view
 *   there; the wheel over the bar scrolls); ticks on the track show where the changes are, coloured by change type, the
 *   problems (errors, warnings), the entries of a stack, and later search hits. Ticks are counted per pixel row of the
 *   bar (`bucket`), from the column store and the projection, without building a line view: a 179k-line entry costs
 *   one pass over typed arrays. Drawn on a canvas.
 * - 'preview': a miniature of the lines (./preview.ts) at a zoom (`zoom`: 'auto' by default, 'fit', or px per line)
 *   with a box over the part in view, and a severity gutter. No ticks: the miniature itself shows the changes (added,
 *   removed and changed lines coloured as in the lines, every change marked in its severity's colour in the gutter).
 *   With `zoomControls: true` (default off) the reader zooms it: buttons over the bar's foot on hover (Auto, Fit, 2px, −,
 *   +), Ctrl, Alt or ⌘ with the wheel over the bar, and the keys + − 0 on the focused bar; the choice is kept by the bar
 *   (in memory) until its options change.
 *
 * Either way the bar is `role="scrollbar"` with the same keys, values and input.
 */
import { activeIn } from './root'
import {
  fitScale,
  geometry,
  MAX_SCALE,
  PreviewLayer,
  type PreviewGeometry,
  type PreviewRows,
  scaleFor,
  scaleText,
  yAtBar,
  yOfBox,
  type Zoom,
} from './preview'

export type { Zoom } from './preview'

/** severity codes of the marks: 1 breaking … 6 unclassified (api-smart-diff's order, most severe first), 0 none */
export const MARK_TYPES = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'] as const
export type MarkType = (typeof MARK_TYPES)[number]

/**
 * How a pane's scrollbar looks: 'preview' a miniature of the lines with the changes highlighted, 'standard' a thin
 * scrollbar with ticks for the changes and problems, 'none' no bar (the pane still scrolls by wheel, keys and touch)
 */
export type ScrollMode = 'preview' | 'standard' | 'none'

/** the scroll modes the page-wide viewer style can set (its `scroll`) */
type StyleScroll = 'preview' | 'standard'

/** the page-wide viewer style's scrollbar parameters (src/lines/style.ts) */
interface ScrollStyle {
  /** the mode of every pane that does not set its own */
  scroll?: StyleScroll
  /** the preview's zoom */
  scrollZoom?: Zoom
  /** the preview's width (px) */
  scrollWidth?: number
}

export interface ScrollOptions {
  /** the bar's mode; absent or 'style': as the page-wide viewer style says, else the component's default */
  mode?: ScrollMode | 'style'
  /** the bar's width (px; default 10 for 'standard', 80 for 'preview') */
  width?: number
  /** ticks of the standard bar: true (default) every change type; a list of the change types marked; false none */
  markers?: boolean | readonly MarkType[]
  /**
   * the preview's scale: 'auto' (default) and 'fit' `min(6, track ÷ lines)` px per line (a short entry zoomed in to
   * fill the track, a long one fitted whole; 'auto' waits for the position to rest before it follows rows that come
   * and go); a number that many px per line (2: VS Code's minimap), between the fit scale and 6
   */
  zoom?: Zoom
  /** the preview's zoom controls: buttons on hover, Ctrl / Alt / ⌘ + wheel, the keys + − 0 (default false: none) */
  zoomControls?: boolean
}

/**
 * The `scroll` option: a mode, or a mode with its width and ticks. 'style' (and no option at all): as the page-wide
 * viewer style says (its `scroll`), else the component's default. Precedence: the option > the viewer style > the
 * component's default.
 */
export type ScrollOption = ScrollMode | 'style' | ScrollOptions

/**
 * The `scroll` option as options with a mode: an explicit mode as given; 'style' or none: the viewer style's `scroll`
 * (when it sets one), else `dflt` (the component's default). A preview's zoom and width: the option's, else the
 * viewer style's (`scrollZoom`, `scrollWidth`), else the defaults ('auto', 80 px). A style given as a mode alone is
 * its `scroll`.
 */
export function scrollOptions(
  o: ScrollOption | undefined,
  dflt: ScrollMode,
  style?: StyleScroll | ScrollStyle,
): ScrollOptions & { mode: ScrollMode } {
  const st: ScrollStyle = typeof style === 'string' ? { scroll: style } : (style ?? {})
  const fallback = st.scroll ?? dflt
  const own: ScrollOptions = o === undefined || o === 'style' ? {} : typeof o === 'string' ? { mode: o } : o
  const mode = !own.mode || own.mode === 'style' ? fallback : own.mode
  const out: ScrollOptions & { mode: ScrollMode } = { ...own, mode }
  if (mode === 'preview') {
    const zoom = own.zoom ?? st.scrollZoom
    const width = own.width ?? st.scrollWidth
    if (zoom !== undefined) out.zoom = zoom
    if (width !== undefined) out.width = width
  }
  return out
}

/**
 * @internal a resolved 'preview' drawn as a 'standard' bar (no room for a preview, or a coarse pointer;
 * api-viewer-next#008 D-21): its ticks kept, the preview's width, zoom and controls dropped
 */
export function noPreview(o: ScrollOptions & { mode: ScrollMode }): ScrollOptions & { mode: ScrollMode } {
  if (o.mode !== 'preview') return o
  return { mode: 'standard', ...(o.markers !== undefined ? { markers: o.markers } : {}) }
}

/** two resolved scroll options draw the same bar (mode, width, ticks on or off, zoom and its controls) */
export const sameBar = (a: ScrollOptions & { mode: ScrollMode }, b: ScrollOptions & { mode: ScrollMode }): boolean =>
  a.mode === b.mode &&
  a.width === b.width &&
  (a.markers === false) === (b.markers === false) &&
  (a.zoom ?? 'auto') === (b.zoom ?? 'auto') &&
  (a.zoomControls === true) === (b.zoomControls === true)

/** the scroll modes (the element's `scroll` attribute) */
export const SCROLL_MODES: readonly ScrollMode[] = ['preview', 'standard', 'none']

/** the marks of every pixel row of the bar */
export interface MinimapMarks {
  /** change type code per row, the before side (or both sides when `split` is false) */
  left: Uint8Array
  /** change type code per row, the after side */
  right: Uint8Array
  /** side by side: left and right halves show before and after */
  split: boolean
  /** 1 an error, 2 a warning (the more severe kept, as for changes) */
  problems: Uint8Array
  /** 1 an entry starts on this row (a stack); 2 a closed entry with changes */
  bounds?: Uint8Array
  /** search hits (a later search marks its matches here) */
  hits?: Uint8Array
}

/** what a minimap marks: recomputed when `version()` changes (or the bar's size) */
export interface MinimapSource {
  version(): number
  marks(rows: number, total: number, types: ReadonlySet<number>): MinimapMarks | undefined
  /** the rows of the preview (absent: the pane has no lines to preview, its bar is 'standard') */
  rows?(): PreviewRows | undefined
}

/** the more severe of two codes (0 is none) */
export const worse = (a: number, b: number): number => (a && b ? Math.min(a, b) : a || b)

/**
 * Put item k (its top and height in content px, its code) on the rows it covers: every row keeps its most severe code.
 * `rows` rows stand for `total` px.
 */
export function bucket(out: Uint8Array, total: number, top: number, height: number, code: number): void {
  if (!code || total <= 0) return
  const rows = out.length
  const r0 = Math.max(0, Math.min(rows - 1, Math.floor((top / total) * rows)))
  const r1 = Math.max(r0, Math.min(rows - 1, Math.floor(((top + Math.max(height, 0.0001)) / total) * rows - 1e-9)))
  for (let r = r0; r <= r1; r++) {
    const v = out[r]!
    out[r] = v && v < code ? v : code
  }
}

/** a marks record of `rows` rows */
export function emptyMarks(rows: number, split: boolean): MinimapMarks {
  return { left: new Uint8Array(rows), right: split ? new Uint8Array(rows) : new Uint8Array(0), split, problems: new Uint8Array(rows) }
}

/** ms the position rests before the auto zoom follows rows that came or went */
const SETTLE = 250
/** the zoom buttons' and keys' step */
const ZOOM_STEP = 1.6

const COLORS = ['--sev-b', '--sev-r', '--sev-n', '--sev-d', '--sev-a', '--sev-u']

/** what the minimap moves */
interface Scrollable {
  readonly viewport: HTMLElement
  y: number
  /** where the position is going (an animated jump's end) */
  readonly goal: number
  readonly view: number
  readonly max: number
  scrollTo(y: number, o?: { smooth?: boolean }): void
  scrollBy(dy: number, o?: { smooth?: boolean }): void
  flush(): void
}

export class Minimap {
  readonly el: HTMLDivElement
  /** how the bar is drawn */
  readonly mode: 'standard' | 'preview'
  private canvas: HTMLCanvasElement
  private thumb: HTMLDivElement
  private preview: PreviewLayer | undefined
  /** the preview's geometry at the last position */
  private g: PreviewGeometry | undefined
  private types: Set<number>
  private markersOn: boolean
  private drawn = { version: -1, rows: 0, total: 0, key: '' }
  private drag: { id: number; from: number; y: number; ratio: number; top: number; g?: PreviewGeometry } | undefined
  private ro: ResizeObserver | undefined
  private trackH = 0
  private trackW = 0
  private total = 0
  private view = 0
  private frame = 0
  private theme = ''
  /** the preview's zoom (the option's, then the reader's) and the scale drawn (px per row), with when it was set */
  private zoomNow: Zoom
  private scaleNow = 0
  private scaleH = 0
  private scaleAt = -1e9
  private settle = 0
  /** the zoom controls (absent: off, or the standard bar) */
  private zc: HTMLDivElement | undefined
  private zl: HTMLSpanElement | undefined
  private zkey = ''

  constructor(
    host: HTMLElement,
    private sc: Scrollable,
    o: ScrollOptions,
    private source: MinimapSource | undefined,
  ) {
    this.mode = o.mode === 'preview' && source?.rows ? 'preview' : 'standard'
    this.markersOn = o.markers !== false
    this.zoomNow = o.zoom ?? 'auto'
    this.types = new Set(
      (Array.isArray(o.markers) ? o.markers : MARK_TYPES).map((t) => MARK_TYPES.indexOf(t as MarkType) + 1).filter((x) => x > 0),
    )
    this.el = document.createElement('div')
    // the lines' colour tokens (.av), in the theme of the pane around it (copied when the markers are drawn)
    this.el.className = 'lb-theme lb-mm lb-mm-' + this.mode
    if (o.width) this.el.style.width = o.width + 'px'
    this.el.setAttribute('role', 'scrollbar')
    this.el.setAttribute('aria-orientation', 'vertical')
    this.el.setAttribute('aria-controls', sc.viewport.id)
    this.el.setAttribute('aria-valuemin', '0')
    this.el.setAttribute('aria-valuemax', '0')
    this.el.setAttribute('aria-valuenow', '0')
    this.el.tabIndex = 0
    if (this.mode === 'preview') this.preview = new PreviewLayer(this.el, () => this.syncTheme())
    // the ticks' canvas: the standard bar's only (the preview has no ticks, its miniature shows the changes)
    this.canvas = document.createElement('canvas')
    this.canvas.className = 'lb-mm-c'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.thumb = document.createElement('div')
    this.thumb.className = 'lb-mm-th'
    if (this.mode === 'standard') this.el.append(this.canvas)
    this.el.append(this.thumb)
    if (this.mode === 'preview' && o.zoomControls === true) this.controls()
    host.appendChild(this.el)
    this.el.addEventListener('pointerdown', this.onDown)
    this.el.addEventListener('pointermove', this.onMove)
    this.el.addEventListener('pointerup', this.onUp)
    this.el.addEventListener('pointercancel', this.onUp)
    this.el.addEventListener('keydown', this.onKey)
    this.el.addEventListener('wheel', this.onWheel, { passive: false })
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => {
        const h = this.el.clientHeight
        const w = this.el.clientWidth
        if (h === this.trackH && w === this.trackW) return
        this.trackH = h
        this.trackW = w
        // the track follows the pane's height: the thumb (or box) is placed again for it now
        this.position(this.sc.y, this.view || this.sc.view, this.total)
        this.paintSoon()
      })
      this.ro.observe(this.el)
    }
  }

  /** the change types marked (a viewer's filters) */
  setTypes(types: readonly MarkType[] | undefined): void {
    const next = new Set((types ?? MARK_TYPES).map((t) => MARK_TYPES.indexOf(t) + 1).filter((x) => x > 0))
    if ([...next].join() === [...this.types].join()) return
    this.types = next
    this.drawn.key = ''
    this.paintSoon()
  }

  setSource(s: MinimapSource | undefined): void {
    this.source = s
    this.drawn.version = -1
    this.paintSoon()
  }

  /** the markers changed (lines arrived, a line opened): drawn again soon (not in the scroll frame) */
  invalidate(): void {
    this.paintSoon()
  }

  /** @internal the preview's geometry at the last position (tests) */
  get geometry(): PreviewGeometry | undefined {
    return this.g
  }

  /** @internal the preview's layer (tests, the perf report) */
  get layer(): PreviewLayer | undefined {
    return this.preview
  }

  /** the preview's zoom: the option's, or the reader's choice since ('auto', 'fit', px per line) */
  get zoom(): Zoom {
    return this.zoomNow
  }

  /** @internal the preview's scale drawn (px per row; 0 before its first rows) */
  get scale(): number {
    return this.scaleNow
  }

  /**
   * Zoom the preview: 'auto', 'fit', or px per line (clamped to [the fit scale, 6]; at or below the fit scale it is
   * 'fit'). The position stays; the miniature is drawn again at the new scale after the frame (the old drawing shows
   * until then).
   */
  setZoom(z: Zoom): void {
    if (typeof z === 'number') {
      const rows = this.source?.rows?.()
      const fit = fitScale(rows?.count ?? 0, this.trackH || this.el.clientHeight)
      z = !(z > 0) || z <= fit * 1.01 ? 'fit' : Math.min(MAX_SCALE, z)
    }
    this.zoomNow = z
    this.scaleNow = 0
    this.position(this.sc.y, this.view || this.sc.view, this.total)
  }

  /** zoom in (f > 1) or out from the scale drawn */
  private zoomBy(f: number): void {
    const s = this.scaleNow || fitScale(this.source?.rows?.()?.count ?? 0, this.trackH || this.el.clientHeight)
    this.setZoom(s * f)
  }

  /**
   * The scale for the rows now: the zoom's (`scaleFor`). 'auto' follows rows that come and go (a stream, a toggle, a
   * stack's entries drawn while it scrolls) once the position has rested for SETTLE ms, at most every SETTLE ms, and
   * only for a change of more than 2 % (or one that overflows the track): no jitter while scrolling. A resize applies
   * at once.
   */
  private scaleOf(count: number, h: number): number {
    const target = scaleFor(this.zoomNow, count, h)
    const cur = this.scaleNow
    if (!cur || this.zoomNow !== 'auto' || h !== this.scaleH) return this.applyScale(target, h)
    if (target === cur || (target > cur && target / cur - 1 <= 0.02)) return cur
    const now = performance.now()
    if (now - this.movedAt >= SETTLE && now - this.scaleAt >= SETTLE) return this.applyScale(target, h)
    if (!this.settle)
      this.settle = setTimeout(() => {
        this.settle = 0
        this.position(this.sc.y, this.view || this.sc.view, this.total)
      }, SETTLE) as unknown as number
    return cur
  }

  private applyScale(s: number, h: number): number {
    if (s !== this.scaleNow) this.scaleAt = performance.now()
    this.scaleNow = s
    this.scaleH = h
    return s
  }

  /** the zoom controls over the bar's foot (shown on hover): Auto, Fit, 2px; −, the scale, + */
  private controls() {
    const zc = (this.zc = document.createElement('div'))
    zc.className = 'lb-mm-zc'
    // the bar is the scrollbar for assistive technology (its keys + − 0 zoom too): the buttons are for the pointer
    zc.setAttribute('aria-hidden', 'true')
    const row = () => {
      const r = document.createElement('div')
      r.className = 'lb-mm-zr'
      zc.appendChild(r)
      return r
    }
    const button = (r: HTMLElement, z: string, text: string, title: string) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.tabIndex = -1
      b.className = 'lb-mm-zb'
      b.dataset.z = z
      b.title = title
      b.textContent = text
      r.appendChild(b)
    }
    const r1 = row()
    button(r1, 'auto', 'Auto', 'Auto: zoom in on short entries, the whole entry when long')
    button(r1, 'fit', 'Fit', 'The whole entry')
    button(r1, '2', '2px', '2 px per line')
    const r2 = row()
    button(r2, 'out', '−', 'Zoom out (Ctrl / Alt + wheel, −)')
    this.zl = document.createElement('span')
    this.zl.className = 'lb-mm-zl'
    r2.appendChild(this.zl)
    button(r2, 'in', '+', 'Zoom in (Ctrl / Alt + wheel, +)')
    // no focus taken from the page, no jump of the bar under the button
    zc.addEventListener('pointerdown', (e) => e.preventDefault())
    zc.addEventListener('click', (e) => {
      const z = (e.target as HTMLElement).closest<HTMLElement>('[data-z]')?.dataset.z
      if (!z) return
      if (z === 'in') this.zoomBy(ZOOM_STEP)
      else if (z === 'out') this.zoomBy(1 / ZOOM_STEP)
      else this.setZoom(z === 'auto' || z === 'fit' ? z : Number(z))
    })
    this.el.appendChild(zc)
  }

  /** the controls' label and pressed button follow the zoom and the scale (only when they change) */
  private label() {
    if (!this.zc || !this.zl) return
    const z = this.zoomNow
    const text = this.scaleNow ? scaleText(this.scaleNow) : ''
    const key = `${z}|${text}`
    if (key === this.zkey) return
    this.zkey = key
    this.zl.textContent = text
    for (const b of this.zc.querySelectorAll<HTMLElement>('[data-z]')) b.classList.toggle('lb-mm-zon', b.dataset.z === String(z))
  }

  /**
   * The thumb (or the preview's box) at the position: every frame of a scroll, a transform and a few attributes; the
   * preview's strip moves with a transform too.
   */
  position(y: number, view: number, total: number): void {
    const scrollable = total > view + 0.5
    this.show(scrollable)
    this.view = view
    if (y !== this.lastY) {
      this.lastY = y
      this.movedAt = performance.now()
    }
    if (total !== this.total) {
      // heights measured while scrolling move the markers by little: drawn again once the scrolling stops
      const big = Math.abs(total - this.total) > 0.02 * Math.max(total, this.total)
      this.total = total
      this.paintSoon(!big)
    }
    const max = Math.max(0, total - view)
    this.el.setAttribute('aria-valuemax', String(Math.round(max)))
    this.el.setAttribute('aria-valuenow', String(Math.round(y)))
    // a hidden standard bar: no thumb to place (placed when it shows again)
    if (this.hidden) return
    const h = this.trackH || this.el.clientHeight
    this.trackH = h
    let th: number
    let top: number
    if (this.preview) {
      const rows = this.source?.rows?.()
      const w = this.trackW || (this.trackW = this.el.clientWidth)
      this.g = rows && h ? geometry(rows, y, view, max, h, this.scaleOf(rows.count, h)) : undefined
      this.preview.update(rows, this.g, Math.max(0, w), h)
      this.label()
      // the box over the rows in view, at their scale (nothing to scroll: over every row drawn), as VS Code's slider
      th = this.g ? this.g.boxH : 0
      top = this.g ? this.g.boxTop : 0
    } else {
      th = scrollable ? Math.max(18, Math.min(h, (view / total) * h)) : h
      top = scrollable ? ((h - th) * y) / Math.max(1, max) : 0
    }
    this.thumb.style.height = th + 'px'
    this.thumb.style.transform = `translateY(${top}px)`
  }

  /** the standard bar is hidden (content that fits its view: no thumb, no track, no room taken) */
  get hidden(): boolean {
    return this.off
  }
  private off = false

  /**
   * Show the bar or hide it: the standard bar only while the content is taller than the view (the preview always
   * shows, its miniature is the entry's outline). Hidden, it takes no room (`display: none`), so it is out of the tab
   * order and the accessibility tree; a focus it held goes to the viewport. Showing it narrows the content and hiding
   * it widens it: lines that rewrap are taller when narrower, so the decision cannot flip back (see `Scroller.step`).
   */
  show(scrollable: boolean): void {
    this.el.classList.toggle('lb-mm-none', !scrollable)
    const off = !scrollable && this.mode === 'standard'
    if (off === this.off) return
    this.off = off
    if (off) {
      // its size is read again when it shows (the pane may have been resized meanwhile)
      this.trackH = this.trackW = 0
      if (activeIn(this.el) === this.el) {
        if (this.sc.viewport.tabIndex >= 0) this.sc.viewport.focus({ preventScroll: true })
        else this.el.blur()
      }
    } else this.paintSoon()
  }

  /**
   * Draw the markers after the scroll frames, at most every 120 ms: they are not part of a frame's budget. `lazy`
   * (only heights changed): once the position has not moved for 300 ms.
   */
  private paintSoon(lazy = false) {
    if (!lazy) this.eager = true
    if (this.frame) return
    const now = performance.now()
    const wait = Math.max(0, this.paintedAt + 120 - now, this.eager ? 0 : this.movedAt + 300 - now)
    this.frame = setTimeout(() => {
      this.frame = 0
      if (!this.eager && performance.now() - this.movedAt < 300) return this.paintSoon(true)
      this.eager = false
      this.paintedAt = performance.now()
      this.paint()
    }, wait) as unknown as number
  }
  private paintedAt = -1e9
  private movedAt = -1e9
  private lastY = 0
  private eager = false

  /**
   * the theme of the pane around the bar, copied on it (its colour tokens follow); the key also names the change
   * marks' mode (a replaced value's colours, api-viewer-next#006), so a switch draws the preview again
   */
  private syncTheme(): string {
    const theme = this.el.parentElement?.closest('[data-theme]')?.getAttribute('data-theme') ?? ''
    if ((this.el.getAttribute('data-theme') ?? '') !== theme) {
      if (theme) this.el.setAttribute('data-theme', theme)
      else this.el.removeAttribute('data-theme')
    }
    return this.el.closest('.lb-marks-ar') ? theme + '|ar' : theme
  }

  /** draw the markers on the canvas (bucketed per pixel row); the preview has none, its theme only is followed */
  paint(): void {
    const theme = this.syncTheme()
    if (theme !== this.theme) {
      this.theme = theme
      this.preview?.invalidate()
    }
    if (this.preview) return
    const h = this.el.clientHeight
    const w = this.canvas.clientWidth
    if (!h || !w) return
    const dpr = Math.min(2, (globalThis as { devicePixelRatio?: number }).devicePixelRatio || 1)
    const rows = Math.max(1, Math.round(h * dpr))
    const total = this.total
    const version = this.source?.version() ?? 0
    const key = [...this.types].join() + '|' + theme
    const d = this.drawn
    if (d.version === version && d.rows === rows && d.total === total && d.key === key && this.canvas.width) return
    Object.assign(d, { version, rows, total, key })
    const cv = this.canvas
    cv.width = Math.max(1, Math.round(w * dpr))
    cv.height = rows
    const ctx = cv.getContext?.('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, cv.width, cv.height)
    const m = this.markersOn && this.source ? this.source.marks(rows, total, this.types) : undefined
    if (!m) return
    const forced = (() => {
      try {
        return matchMedia('(forced-colors: active)').matches
      } catch {
        return false
      }
    })()
    const cs = getComputedStyle(this.el)
    const color = (code: number) => (forced ? 'Highlight' : cs.getPropertyValue(COLORS[code - 1]!).trim() || 'currentColor')
    const W = cv.width
    // problems: a strip on the right edge; changes: the rest (halves for before and after)
    const pw = Math.max(2, Math.round(W / 4))
    const cw = W - pw
    const runs = (codes: Uint8Array, x: number, width: number, colorOf: (c: number) => string) => {
      let r = 0
      while (r < rows) {
        const c = codes[r]!
        if (!c) {
          r++
          continue
        }
        let e = r + 1
        while (e < rows && codes[e] === c) e++
        ctx.fillStyle = colorOf(c)
        // a lone row is drawn two device px tall, so one change in a huge entry still shows
        ctx.fillRect(x, r, width, Math.max(e - r, Math.round(2 * dpr)))
        r = e
      }
    }
    if (m.bounds) {
      ctx.globalAlpha = 0.55
      runs(m.bounds, 0, cw, (c) => (forced ? 'GrayText' : c === 1 ? cs.getPropertyValue('--border2').trim() || 'gray' : color(6)))
      ctx.globalAlpha = 1
    }
    if (m.split) {
      const half = Math.floor(cw / 2)
      runs(m.left, 0, half, color)
      runs(m.right, half, cw - half, color)
    } else runs(m.left, 0, cw, color)
    runs(m.problems, cw, pw, (c) => (forced ? 'CanvasText' : c === 1 ? color(1) : color(4)))
    if (m.hits) runs(m.hits, 0, W, () => (forced ? 'Highlight' : cs.getPropertyValue('--accent').trim() || 'blue'))
  }

  // ---- input ----------------------------------------------------------------------------------------------------------
  private onDown = (e: PointerEvent) => {
    if (e.button !== 0) return
    // the zoom controls take their own clicks
    if (this.zc && (e.target as Element).closest?.('.lb-mm-zc')) return
    e.preventDefault()
    const r = this.el.getBoundingClientRect()
    const sc = this.sc
    const rows = this.preview ? this.source?.rows?.() : undefined
    if (rows && this.g) {
      // the preview: a click on a row jumps there (the row in the middle of the view, animated unless the reader
      // prefers reduced motion); a drag moves the box, from where it is going
      const h = r.height
      const max = sc.max
      let g = this.g
      if (e.target !== this.thumb) {
        sc.scrollTo(yAtBar(rows, g, e.clientY - r.top) - sc.view / 2, { smooth: true })
        g = geometry(rows, sc.goal, sc.view, max, h, g.scale)
      }
      this.el.setPointerCapture?.(e.pointerId)
      this.drag = { id: e.pointerId, from: e.clientY, y: sc.goal, ratio: 0, top: g.boxTop, g }
      this.el.classList.add('lb-mm-drag')
      return
    }
    const th = this.thumb.getBoundingClientRect()
    const total = this.total
    const track = r.height - th.height
    const ratio = track > 0 ? Math.max(0, total - sc.view) / track : 0
    if (e.target !== this.thumb) {
      // a click on the bar: the view centred there, then a drag from there
      const y = ((e.clientY - r.top) / r.height) * total - sc.view / 2
      sc.scrollTo(y)
      sc.flush()
    }
    this.el.setPointerCapture?.(e.pointerId)
    this.drag = { id: e.pointerId, from: e.clientY, y: sc.y, ratio, top: 0 }
    this.el.classList.add('lb-mm-drag')
  }

  private onMove = (e: PointerEvent) => {
    const d = this.drag
    if (!d || e.pointerId !== d.id) return
    if (d.g) {
      if (e.clientY === d.from) return
      const rows = this.source?.rows?.()
      if (!rows) return
      this.sc.scrollTo(yOfBox(rows, d.g, d.top + (e.clientY - d.from), this.sc.max, this.trackH || this.el.clientHeight))
      return
    }
    this.sc.scrollTo(d.y + (e.clientY - d.from) * d.ratio)
  }

  private onUp = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return
    this.drag = undefined
    this.el.classList.remove('lb-mm-drag')
    this.el.releasePointerCapture?.(e.pointerId)
  }

  private onWheel = (e: WheelEvent) => {
    // the preview's zoom: Ctrl, Alt or ⌘ with the wheel over the bar
    if (this.zc && (e.ctrlKey || e.altKey || e.metaKey)) {
      e.preventDefault()
      const d = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? 300 : 1)
      if (d) this.zoomBy(Math.pow(1.0025, -d))
      return
    }
    if (e.ctrlKey) return
    e.preventDefault()
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? this.sc.view : 1
    this.sc.scrollBy((e.deltaY || (e.shiftKey ? 0 : e.deltaX)) * unit, { smooth: e.deltaMode !== 0 })
  }

  private onKey = (e: KeyboardEvent) => {
    // the preview's zoom: + − 0 (the browser's own zoom keeps Ctrl / ⌘)
    if (this.zc && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
      if (e.key === '0') this.setZoom('auto')
      else this.zoomBy(e.key === '-' ? 1 / ZOOM_STEP : ZOOM_STEP)
      e.preventDefault()
      return
    }
    const page = Math.max(40, this.sc.view - 40)
    const by: Record<string, number> = { ArrowDown: 40, ArrowUp: -40, PageDown: page, PageUp: -page }
    if (e.key in by) this.sc.scrollBy(by[e.key]!, { smooth: true })
    else if (e.key === 'Home') this.sc.scrollTo(0, { smooth: true })
    else if (e.key === 'End') this.sc.scrollTo(this.sc.max, { smooth: true })
    else return
    e.preventDefault()
  }

  destroy(): void {
    if (this.frame) clearTimeout(this.frame)
    if (this.settle) clearTimeout(this.settle)
    this.ro?.disconnect()
    this.preview?.destroy()
    this.el.remove()
  }
}
