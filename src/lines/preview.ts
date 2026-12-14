/**
 * The preview: the `scroll: 'preview'` rendering of a scroller's bar. A miniature of the lines, as an editor's minimap
 * draws one, at any scale (a zoom): every visible line a row of `scale` px, its tokens as small blocks coloured by kind,
 * its indentation, a full-width background for an added, removed or changed line, headings and sections as bands, a
 * stack's closed entries as bars, and a severity gutter on the left (each change in its severity's colour). A box shows
 * the part in view.
 *
 * Scale (`zoom`). 'auto' (the default) and 'fit': `min(MAX_SCALE, track ÷ rows)` px per row: a short entry is zoomed
 * in to fill the track (at most `MAX_SCALE` px per row), a long one fitted whole. A number: that many px per row (2 is
 * VS Code's minimap), from the fit scale up to `MAX_SCALE`. Below one device px per row the rows are aggregated: each
 * device pixel row shows the most severe change of its lines (a background in the severity's colour, strong for the
 * rare severe ones, faint for the frequent mild ones), the bands of headings, and the density of the lines' tokens.
 *
 * Geometry, as VS Code's minimap: rows from the top of the bar. Rows that fit the track stay at its top (a fixed zoom
 * on a short entry leaves the rest empty); rows taller than the track scroll the miniature itself: the box sits where a
 * scrollbar's thumb would (its top is `y / max` of the free track) and the miniature is moved so that the box covers
 * the rows in view.
 *
 * Cost. A row is read from the column store and the projection (`PreviewRows.line`: token kinds, text lengths, the
 * line's action and severity), never from a line view. The miniature is drawn in tiles of `TILE` CSS px on canvases of
 * their own, cached (at most `CACHED`), outside the scroll frames (a timer, at most `SLICE` ms at a time); a frame only
 * moves the strip of tiles and the box (transforms). A change of the lines (a toggle, a chunk while streaming) or of the
 * scale marks the tiles stale: they stay shown until drawn again, at most every 120 ms.
 */

/** CSS px per character of a token */
const CHAR = 1
/** the largest scale, CSS px per row: auto and fit zoom a short entry in up to it; a fixed zoom is at most it */
export const MAX_SCALE = 6
/** CSS px of a tile canvas */
export const TILE = 256
/** tile canvases kept */
const CACHED = 16
/** tiles drawn ahead of the view, above and below */
const AHEAD = 2
/** ms a scroll frame may spend drawing tiles that come into view never drawn (so none shows blank) */
const FRAME_BUDGET = 3
/** ms of drawing at a time */
const SLICE = 6
/** px between the before and after columns */
export const GAP = 3
/** CSS px of the severity gutter on the left (the rows start 1 px right of it) */
export const GUTTER = 3
/** CSS px of the box at least (it always shows the position) */
export const MIN_BOX = 6
/** an aggregated row's background strength per severity (breaking … unclassified): rare severe changes stand out */
const SEV_ALPHA = [0.95, 0.85, 0.3, 0.7, 0.25, 0.4]

/** token colour codes */
export const C = {
  text: 1,
  name: 2,
  type: 3,
  value: 4,
  key: 5,
  error: 6,
  warning: 7,
  head: 8,
  add: 9,
  remove: 10,
  was: 11,
  now: 12,
} as const

/** background codes of a side */
export const BG = { none: 0, add: 1, remove: 2, change: 3, missing: 4 } as const

/** row kinds */
export const K = { line: 0, head: 1, bar: 2, title: 3, fold: 4 } as const

/**
 * The preview's scale: 'auto' (the default) and 'fit' the whole entry in the track (at most `MAX_SCALE` px per row),
 * a number that many px per row (at least the fit scale, at most `MAX_SCALE`)
 */
export type Zoom = 'auto' | 'fit' | number

/** a zoom from an option or an attribute ('auto', 'fit', a positive number, '2' or '2px'); undefined: not a zoom */
export function zoomOf(v: unknown): Zoom | undefined {
  if (v === 'auto' || v === 'fit') return v
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d*\.?\d+\s*(px)?\s*$/.test(v) ? parseFloat(v) : NaN
  return n > 0 && Number.isFinite(n) ? n : undefined
}

/** the fit scale: every row in the track, at most `MAX_SCALE` px per row */
export const fitScale = (count: number, height: number): number =>
  count > 0 && height > 0 ? Math.min(MAX_SCALE, height / count) : MAX_SCALE

/** px per row for a zoom: 'auto' and 'fit' the fit scale; a number clamped to [fit scale, MAX_SCALE] */
export function scaleFor(zoom: Zoom | undefined, count: number, height: number): number {
  const fit = fitScale(count, height)
  if (typeof zoom !== 'number' || !(zoom > 0)) return fit
  return Math.max(fit, Math.min(MAX_SCALE, zoom))
}

/** a scale as the bar's label says it: '4.6px', or '1:123' below 1 px per row */
export const scaleText = (s: number): string => (s >= 1 ? `${+s.toFixed(1)}px` : `1:${Math.round(1 / s)}`)

/** one row of the miniature (filled in place: no allocation per row) */
export interface PreviewLine {
  kind: number
  /** indentation in characters */
  indent: number
  /** background code of the before (or only) side and of the after side */
  bg0: number
  bg1: number
  /** a changed line's or a bar's most severe change type code (1 breaking … 6 unclassified), 0 none */
  sev: number
  /** 1: a changed line without a severity of its own, inside a changed parent (it takes the parent's) */
  inh: number
  /** tokens: side (0 before or only, 1 after), column, length (characters), colour code */
  n: number
  side: Uint8Array
  col: Uint16Array
  len: Uint16Array
  color: Uint8Array
}

export function previewLine(cap = 32): PreviewLine {
  return {
    kind: 0,
    indent: 0,
    bg0: 0,
    bg1: 0,
    sev: 0,
    inh: 0,
    n: 0,
    side: new Uint8Array(cap),
    col: new Uint16Array(cap),
    len: new Uint16Array(cap),
    color: new Uint8Array(cap),
  }
}

/** clear a row before it is filled */
export function resetLine(o: PreviewLine): void {
  o.kind = o.indent = o.bg0 = o.bg1 = o.sev = o.inh = o.n = 0
}

/** add a token to a row */
export function pushToken(o: PreviewLine, side: number, col: number, len: number, color: number): void {
  if (len <= 0) return
  if (o.n === o.side.length) {
    const g = <T extends Uint8Array | Uint16Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(a.length * 2)
      b.set(a)
      return b
    }
    o.side = g(o.side)
    o.col = g(o.col)
    o.len = g(o.len)
    o.color = g(o.color)
  }
  const k = o.n++
  o.side[k] = side
  o.col[k] = Math.min(65535, col)
  o.len[k] = Math.min(65535, len)
  o.color[k] = color
}

/** what a preview draws: the rows of a pane (the visible lines; a stack's bars and its open entries' lines) */
export interface PreviewRows {
  /** changes whenever a row's content changes (not when heights are measured) */
  readonly version: number
  readonly count: number
  /** side by side: two columns, before and after */
  readonly split: boolean
  /** the content px where row r starts, r in [0, count] (`top(count)`: where the rows end) */
  top(r: number): number
  /** the row that holds content px y (clamped to [0, count − 1]) */
  at(y: number): number
  /** describe row r; `tokens` false: kind, backgrounds and severity only (an aggregated row's lines) */
  line(r: number, out: PreviewLine, tokens: boolean): void
}

/** the miniature's row (fractional) at content px y */
export function rowOf(src: PreviewRows, y: number): number {
  const n = src.count
  if (!n) return 0
  if (y >= src.top(n)) return n
  const r = src.at(y)
  const t0 = src.top(r)
  const t1 = src.top(r + 1)
  const f = t1 > t0 ? Math.min(1, Math.max(0, (y - t0) / (t1 - t0))) : 0
  return r + f
}

/** the content px at the miniature's row (fractional) */
export function yOf(src: PreviewRows, row: number): number {
  const n = src.count
  if (!n) return 0
  const s = Math.max(0, Math.min(n, row))
  const r = Math.min(n - 1, Math.floor(s))
  const t0 = src.top(r)
  return t0 + (s - r) * (src.top(r + 1) - t0)
}

/** where the miniature is: its scale, its rows, its own scroll, the box over the rows in view (bar px) */
export interface PreviewGeometry {
  /** CSS px per row */
  scale: number
  rows: number
  /** px of all rows */
  content: number
  /** px of the miniature scrolled away (0 when its rows fit the bar) */
  scroll: number
  boxTop: number
  boxH: number
}

/**
 * The miniature at position y, at `scale` px per row: the box over the rows in view. Rows that fit the bar (`height`)
 * stay at its top; rows that do not scroll so the box sits where a scrollbar's thumb would (`y / max` of the free
 * track) and covers its rows (VS Code's minimap).
 */
export function geometry(src: PreviewRows, y: number, view: number, max: number, height: number, scale: number): PreviewGeometry {
  const rows = src.count
  const content = rows * scale
  const a = rowOf(src, y) * scale
  const b = rowOf(src, y + view) * scale
  const boxH = Math.max(MIN_BOX, Math.min(height, b - a))
  if (content <= height) return { scale, rows, content, scroll: 0, boxTop: Math.max(0, Math.min(a, content - boxH)), boxH }
  const boxTop = max > 0 ? Math.min(1, Math.max(0, y / max)) * Math.max(0, height - boxH) : 0
  const scroll = Math.min(Math.max(0, a - boxTop), content - height)
  return { scale, rows, content, scroll, boxTop: a - scroll, boxH }
}

/** the position that puts the box's top at `top` (bar px), for a box `g` of the current geometry */
export function yOfBox(src: PreviewRows, g: PreviewGeometry, top: number, max: number, height: number): number {
  // rows that fit: the box's row is the line at the view's top
  if (g.content <= height) return Math.min(max, Math.max(0, yOf(src, top / g.scale)))
  // the miniature scrolls itself: the box is a thumb over the free track (VS Code's slider)
  const free = Math.max(1, height - g.boxH)
  return Math.min(1, Math.max(0, top / free)) * max
}

/** the content px of the row under bar px `at` (a click; below the last row: the end, as VS Code's last line) */
export const yAtBar = (src: PreviewRows, g: PreviewGeometry, at: number): number => yOf(src, (at + g.scroll) / g.scale)

/** a colour and its opacity */
type Paint = [string, number]

/** the colours of a miniature, read from the theme */
export interface Palette {
  tokens: Paint[]
  bg: Paint[]
  band: Paint
  bar: Paint
  /** the gutter's colour per severity (1 breaking … 6 unclassified, at index code − 1) */
  sev: Paint[]
  /** an aggregated row's background per severity */
  sevBg: Paint[]
}

/** what a tile is drawn on (a canvas 2D context; tests pass a recorder) */
interface Painter {
  fillStyle: string | CanvasGradient | CanvasPattern
  globalAlpha: number
  fillRect(x: number, y: number, w: number, h: number): void
  clearRect(x: number, y: number, w: number, h: number): void
}

const changedBg = (bg: number) => bg === BG.add || bg === BG.remove || bg === BG.change

/**
 * The severity a row before `r` leaves to an inherited one (a tile starts inside an added subtree): the nearest changed
 * row above with a severity of its own, through inherited rows only
 */
function seedSeverity(src: PreviewRows, r: number, tmp: PreviewLine): number {
  for (let k = r - 1; k >= 0 && k >= r - 512; k--) {
    src.line(k, tmp, false)
    if (tmp.kind === K.bar) return 0
    if (!changedBg(tmp.bg0) && !changedBg(tmp.bg1)) return 0
    if (tmp.sev) return tmp.sev
    if (!tmp.inh) return 6
  }
  return 0
}

/**
 * Draw the rows [r0, r1) (fractional) of the miniature at `scale` CSS px per row, row r0 at y = 0 of `ctx` (device px:
 * `dpr` per CSS px, `width` CSS px wide). A row of a device px or more is drawn as it is (bands, backgrounds, tokens);
 * thinner rows are aggregated per device pixel row (the most severe change, bands, token density). Either way the
 * severity gutter marks every change, at least 2 CSS px tall, so a lone change in a huge entry still shows.
 */
export function paintRows(
  ctx: Painter,
  src: PreviewRows,
  r0: number,
  r1: number,
  width: number,
  dpr: number,
  pal: Palette,
  scale: number,
): void {
  const n = src.count
  r1 = Math.min(r1, n)
  r0 = Math.max(0, r0)
  if (r1 <= r0 || scale <= 0) return
  const line = previewLine()
  const tmp = previewLine()
  const W = width * dpr
  const gw = Math.round(GUTTER * dpr)
  const x0 = gw + Math.round(dpr)
  const split = src.split
  const gap = GAP * dpr
  const colW = Math.max(1, split ? (W - x0 - gap) / 2 : W - x0)
  const ch = CHAR * dpr
  const mark = Math.round(2 * dpr)
  let style = ''
  let alpha = -1
  const set = (p: Paint) => {
    if (p[0] !== style) ctx.fillStyle = style = p[0]
    if (p[1] !== alpha) ctx.globalAlpha = alpha = p[1]
  }
  let last = seedSeverity(src, Math.floor(r0), tmp)
  /** a changed row's severity code (an inherited one takes the last code), and the code left for the next */
  const codeOf = (o: PreviewLine): number => {
    if (o.kind === K.bar) return o.sev
    if (!changedBg(o.bg0) && !changedBg(o.bg1)) return 0
    const code = o.sev || (o.inh && last ? last : 6)
    last = code
    return code
  }
  const px = scale * dpr
  if (px >= 1) {
    for (let r = Math.floor(r0); r < Math.ceil(r1); r++) {
      src.line(r, line, true)
      const y = Math.round((r - r0) * px)
      const h = Math.round((r + 1 - r0) * px) - y
      const bh = h >= 3 ? h - Math.max(1, Math.round(h * 0.3)) : Math.max(1, h - Math.max(1, Math.round(dpr / 2)))
      if (line.kind === K.head || line.kind === K.title) {
        set(pal.band)
        ctx.fillRect(0, y, W, h)
      } else if (line.kind === K.bar) {
        set(pal.bar)
        ctx.fillRect(0, y, W, h)
      }
      for (let s = 0; s < (split ? 2 : 1); s++) {
        const bg = s ? line.bg1 : line.bg0
        if (bg) {
          set(pal.bg[bg - 1]!)
          ctx.fillRect(x0 + s * (colW + gap), y, colW, h)
        }
      }
      for (let t = 0; t < line.n; t++) {
        const xs = x0 + (split ? line.side[t]! : 0) * (colW + gap)
        const x = xs + (line.indent + line.col[t]!) * ch + (line.kind === K.bar ? 4 * dpr : 0)
        const end = xs + colW
        if (x >= end) continue
        set(pal.tokens[line.color[t]! - 1] ?? pal.tokens[0]!)
        ctx.fillRect(Math.round(x), y, Math.max(1, Math.min(end - x, line.len[t]! * ch)), bh)
      }
      const code = codeOf(line)
      if (code) {
        set(pal.sev[code - 1]!)
        ctx.fillRect(0, y, gw, Math.max(h, mark))
      }
    }
  } else {
    // aggregated: every device pixel row stands for 1 / px rows
    const rpp = 1 / px
    const P = Math.ceil((r1 - r0) * px)
    for (let p = 0; p < P; p++) {
      const ra = Math.floor(r0 + p * rpp)
      const rb = Math.min(n, Math.max(ra + 1, Math.floor(r0 + (p + 1) * rpp)))
      if (ra >= n) break
      let worst = 0
      let left = 0
      let right = 0
      let heads = 0
      let bars = 0
      for (let r = ra; r < rb; r++) {
        src.line(r, tmp, false)
        if (tmp.kind === K.head || tmp.kind === K.title) heads++
        else if (tmp.kind === K.bar) bars++
        const code = codeOf(tmp)
        if (!code) continue
        if (!worst || code < worst) worst = code
        if (changedBg(tmp.bg0)) left = 1
        if (changedBg(tmp.bg1)) right = 1
      }
      const cnt = rb - ra
      if ((heads || bars) && rpp < 6) {
        set(bars ? pal.bar : [pal.band[0], pal.band[1] * Math.min(1, (heads / cnt) * 3)])
        ctx.fillRect(0, p, W, 1)
      }
      if (worst && (left || right)) {
        set(pal.sevBg[worst - 1]!)
        if (!split) ctx.fillRect(x0, p, colW, 1)
        else {
          if (left) ctx.fillRect(x0, p, colW, 1)
          if (right) ctx.fillRect(x0 + colW + gap, p, colW, 1)
        }
      }
      // the density of the lines: the tokens of the middle one, as one faint block per side
      src.line(ra + ((rb - ra) >> 1), line, true)
      if (line.n) {
        let c0 = 0
        let c1 = 0
        for (let t = 0; t < line.n; t++) {
          const end = line.col[t]! + line.len[t]!
          if (split && line.side[t]) c1 = Math.max(c1, end)
          else c0 = Math.max(c0, end)
        }
        set([pal.tokens[0]![0], pal.tokens[0]![1] * 0.7])
        const ix = line.indent * ch
        if (c0) ctx.fillRect(x0 + ix, p, Math.max(1, Math.min(colW - ix, c0 * ch)), 1)
        if (c1) ctx.fillRect(x0 + colW + gap + ix, p, Math.max(1, Math.min(colW - ix, c1 * ch)), 1)
      }
      if (worst) {
        set(pal.sev[worst - 1]!)
        ctx.fillRect(0, p, gw, mark)
      }
    }
  }
  if (alpha !== 1) ctx.globalAlpha = 1
}

const forcedColors = () => {
  try {
    return matchMedia('(forced-colors: active)').matches
  } catch {
    return false
  }
}

/** the palette from the theme's tokens (overridable with `--mm-*`), or system colours in forced-colors mode */
function readPalette(el: Element): Palette {
  if (forcedColors()) {
    const t: Paint = ['CanvasText', 0.7]
    const h: Paint = ['Highlight', 0.45]
    return {
      tokens: Array.from({ length: 12 }, () => t),
      bg: [h, h, h, ['GrayText', 0.3]],
      band: ['GrayText', 0.3],
      bar: ['GrayText', 0.35],
      sev: Array.from({ length: 6 }, (): Paint => ['Highlight', 1]),
      sevBg: Array.from({ length: 6 }, () => h),
    }
  }
  const cs = getComputedStyle(el)
  const v = (...names: string[]) => {
    for (const n of names) {
      const x = cs.getPropertyValue(n).trim()
      if (x) return x
    }
    return 'gray'
  }
  // a --mm-* variable is used as it is; a theme token gets the opacity the miniature draws it with
  const p = (own: string, a: number, ...theme: string[]): Paint => {
    const x = cs.getPropertyValue(own).trim()
    return x ? [x, 1] : [v(...theme), a]
  }
  const sev = ['--sev-b', '--sev-r', '--sev-n', '--sev-d', '--sev-a', '--sev-u'].map((n) => v(n))
  return {
    tokens: [
      // the lines' own tokens in greys: only changes are coloured in the miniature
      p('--mm-text', 0.4, '--faint'),
      p('--mm-name', 0.75, '--muted'),
      p('--mm-type', 0.55, '--muted'),
      p('--mm-value', 0.55, '--muted'),
      p('--mm-keyword', 0.55, '--muted'),
      p('--mm-error', 0.75, '--muted'),
      p('--mm-warning', 0.75, '--muted'),
      p('--mm-heading', 0.8, '--text'),
      p('--mm-add-text', 1, '--add-fg'),
      p('--mm-remove-text', 1, '--rem-fg'),
      // a replaced value's old and new: the change marks' colours (amber, or removed / added with 'added-removed')
      p('--mm-was-text', 1, '--lb-was-fg', '--rem-fg'),
      p('--mm-now-text', 1, '--lb-now-fg', '--add-fg'),
    ],
    bg: [
      p('--mm-add', 0.28, '--add-fg'),
      p('--mm-remove', 0.28, '--rem-fg'),
      p('--mm-change', 0.34, '--chg-fg', '--sev-d'),
      p('--mm-missing', 0.5, '--hatch'),
    ],
    band: p('--mm-band', 1, '--sunken'),
    bar: p('--mm-bar', 0.55, '--border2'),
    sev: sev.map((c): Paint => [c, 1]),
    sevBg: sev.map((c, i): Paint => [c, SEV_ALPHA[i]!]),
  }
}

interface Tile {
  cv: HTMLCanvasElement
  /** the state it was drawn for ('' not drawn) */
  drawn: string
  used: number
}

/**
 * The miniature's DOM: a strip of tile canvases moved by a transform, the tiles in view attached and drawn after the
 * frames. `update` runs in every scroll frame: a transform and, when the tiles in view change, a few attachments.
 */
export class PreviewLayer {
  readonly el: HTMLDivElement
  private strip: HTMLDivElement
  private tiles = new Map<number, Tile>()
  private src: PreviewRows | undefined
  private g: PreviewGeometry | undefined
  private width = 0
  private height = 0
  private scroll = -1
  private range: [number, number] = [0, -1]
  private timer = 0
  private drawnAt = -1e9
  private clock = 0
  private pal: Palette | undefined
  private palKey = ''
  private destroyed = false
  /** what the tiles in view were last checked against */
  private was = { v: -2, scale: 0, range: [0, -1] as [number, number] }
  /** tiles drawn (tests, the perf report) and ms spent drawing */
  stats = { chunks: 0, ms: 0, longest: 0 }

  constructor(
    host: HTMLElement,
    private themeOf: () => string,
  ) {
    this.el = document.createElement('div')
    this.el.className = 'lb-mm-pv'
    this.el.setAttribute('aria-hidden', 'true')
    this.strip = document.createElement('div')
    this.strip.className = 'lb-mm-ps'
    this.el.appendChild(this.strip)
    host.appendChild(this.el)
  }

  /** the state a tile is drawn for: rows, scale, size, theme */
  private key(): string {
    const s = this.src
    return `${s?.version ?? -1}|${this.g?.scale ?? 1}|${this.width}|${dprOf()}|${this.palKey}`
  }

  /**
   * Every scroll frame: the strip at the miniature's scroll and the tiles in view attached. A tile that comes into view
   * never drawn is drawn in this frame (within FRAME_BUDGET ms; the tiles ahead are drawn after the frames, so this is
   * rare): the miniature never shows a blank tile. A tile drawn for older lines or another scale stays shown until it
   * is drawn again.
   */
  update(src: PreviewRows | undefined, g: PreviewGeometry | undefined, width: number, height: number): void {
    // no rows for now (a new source on its way): what is shown stays
    if (!src || !g) return
    const resized = width !== this.width || height !== this.height
    this.src = src
    this.g = g
    this.width = width
    this.height = height
    const scroll = g.scroll
    if (scroll !== this.scroll) {
      this.scroll = scroll
      this.strip.style.transform = `translateY(${-scroll}px)`
    }
    // the tiles in view
    const t0 = g.rows ? Math.floor(scroll / TILE) : 0
    const t1 = g.rows ? Math.min(Math.ceil(g.content / TILE) - 1, Math.floor((scroll + height) / TILE)) : -1
    if (resized || t0 !== this.range[0] || t1 !== this.range[1]) {
      this.range = [t0, t1]
      for (const [t, tile] of this.tiles) if ((t < t0 || t > t1) && tile.cv.parentNode) tile.cv.remove()
      let start = 0
      for (let t = t0; t <= t1; t++) {
        const tile = this.tile(t)
        if (!tile.drawn && this.ready()) {
          if (!start) start = performance.now()
          if (performance.now() - start < FRAME_BUDGET) this.drawTile(tile, t, src, g)
        }
        if (!tile.cv.parentNode) this.strip.appendChild(tile.cv)
      }
      // the tiles ahead, after the frame
      this.soon()
    }
    // stale tiles in view (checked only when what they are drawn for may have changed: no string per frame)
    const w = this.was
    if (resized || w.v !== src.version || w.scale !== g.scale || w.range !== this.range || !this.palKey) {
      w.v = src.version
      w.scale = g.scale
      w.range = this.range
      if (this.stale()) this.soon()
    }
  }

  /** the lines changed (or the theme): tiles are drawn again soon; until then the old ones stay */
  invalidate(): void {
    this.palKey = ''
    this.soon()
  }

  private stale(): boolean {
    const key = this.key()
    for (let t = this.range[0]; t <= this.range[1]; t++) if (this.tiles.get(t)?.drawn !== key) return true
    return false
  }

  private tile(t: number): Tile {
    let tile = this.tiles.get(t)
    if (!tile) {
      if (this.tiles.size >= CACHED) this.evict()
      const cv = document.createElement('canvas')
      cv.className = 'lb-mm-pc'
      cv.style.top = t * TILE + 'px'
      tile = { cv, drawn: '', used: 0 }
      this.tiles.set(t, tile)
    }
    tile.used = ++this.clock
    return tile
  }

  /** drop the tile used least recently that is not in view */
  private evict() {
    let worst: number | undefined
    let used = Infinity
    for (const [t, tile] of this.tiles)
      if ((t < this.range[0] || t > this.range[1]) && tile.used < used) {
        used = tile.used
        worst = t
      }
    if (worst === undefined) return
    this.tiles.get(worst)!.cv.remove()
    this.tiles.delete(worst)
  }

  /**
   * Draw stale tiles after the frames: tiles in view that were never drawn at once (a timer of 0), stale ones (the
   * lines or the scale changed) at most every 120 ms; at most SLICE ms at a time, the tiles in view first, then AHEAD
   * above and below (never drawn ones at once too, so a scroll finds them ready).
   */
  private soon() {
    if (this.timer || this.destroyed) return
    const blank = this.wanted().some((t) => !this.tiles.get(t)?.drawn)
    const wait = blank ? 0 : Math.max(0, this.drawnAt + 120 - performance.now())
    this.timer = setTimeout(() => {
      this.timer = 0
      this.drawnAt = performance.now()
      if (this.drawSome()) this.soon()
    }, wait) as unknown as number
  }

  /** the palette read (once per theme): whether tiles can be drawn */
  private ready(): boolean {
    if (!this.palKey) {
      this.palKey = this.themeOf() + '|' + (forcedColors() ? 'f' : '')
      this.pal = readPalette(this.el)
    }
    return !this.destroyed
  }

  private drawTile(tile: Tile, t: number, src: PreviewRows, g: PreviewGeometry) {
    const s = performance.now()
    this.draw(tile, t, src, g)
    tile.drawn = this.key()
    const ms = performance.now() - s
    this.stats.chunks++
    this.stats.ms += ms
    this.stats.longest = Math.max(this.stats.longest, ms)
  }

  /** the tiles to have drawn: those in view, then AHEAD below and above */
  private wanted(): number[] {
    const [t0, t1] = this.range
    const out: number[] = []
    for (let t = t0; t <= t1; t++) out.push(t)
    const g = this.g
    if (!g) return out
    const last = Math.ceil(g.content / TILE) - 1
    for (let a = 1; a <= AHEAD; a++) {
      if (t1 + a <= last) out.push(t1 + a)
      if (t0 - a >= 0) out.push(t0 - a)
    }
    return out
  }

  /** draw stale tiles for at most SLICE ms; whether some are left */
  private drawSome(): boolean {
    const src = this.src
    const g = this.g
    if (!src || !g || !this.ready()) return false
    const key = this.key()
    const t0 = performance.now()
    for (const t of this.wanted()) {
      const tile = this.tile(t)
      if (tile.drawn === key) continue
      if (performance.now() - t0 > SLICE) return true
      this.drawTile(tile, t, src, g)
    }
    return false
  }

  private draw(tile: Tile, t: number, src: PreviewRows, g: PreviewGeometry) {
    const dpr = dprOf()
    const cv = tile.cv
    const w = Math.max(1, Math.round(this.width * dpr))
    const h = TILE * dpr
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    cv.style.width = this.width + 'px'
    cv.style.height = TILE + 'px'
    const ctx = cv.getContext?.('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, w, h)
    paintRows(ctx, src, (t * TILE) / g.scale, ((t + 1) * TILE) / g.scale, this.width, dpr, this.pal!, g.scale)
  }

  destroy(): void {
    this.destroyed = true
    if (this.timer) clearTimeout(this.timer)
    this.tiles.clear()
    this.el.remove()
  }
}

const dprOf = (): number => Math.min(2, (globalThis as { devicePixelRatio?: number }).devicePixelRatio || 1)
