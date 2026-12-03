/**
 * The preview: the `scroll: 'preview'` rendering of a scroller's bar. A miniature
 * of the lines, as an editor's minimap draws one: every visible line a row of `ROW` px, its tokens as small blocks
 * coloured by kind, its indentation, a full-width background for an added, removed or changed line, headings and
 * sections as bands, a stack's closed entries as bars. A box shows the part in view.
 *
 * Geometry, as an editor's minimap (VS Code's): rows at a fixed `ROW` px from the top of the bar, about 1 px per
 * character. A short entry draws its rows at the top and leaves the rest of the bar empty; the box covers the rows in
 * view at the same scale. Rows taller than the bar scroll the miniature itself: the box sits where a scrollbar's thumb
 * would (its top is `y / max` of the free track) and the miniature is moved so that the box covers the rows in view.
 * More than `MAX_ROWS` lines are sampled: each row then stands for `k` lines (the first one's tokens, the strongest
 * background of all of them), so the miniature of a 179k-line entry is at most `MAX_ROWS` rows.
 *
 * Cost. A row is read from the column store and the projection (`PreviewRows.line`: token kinds, text lengths, the
 * line's action), never from a line view. Rows are drawn in chunks of `CHUNK` rows on canvases of their own, cached
 * (at most `CACHED`), outside the scroll frames (a timer, at most `SLICE` ms at a time); a frame only moves the strip of
 * chunks and the box (transforms). A change of the lines (a toggle, a chunk while streaming) marks the chunks stale:
 * they stay shown until drawn again, at most every 120 ms.
 */

/** CSS px per row of the miniature */
export const ROW = 2
/** CSS px per character of a token */
export const CHAR = 1
/** rows of the miniature at most: more lines are sampled */
export const MAX_ROWS = 16384
/** rows per chunk canvas */
export const CHUNK = 128
/** chunk canvases kept */
export const CACHED = 16
/** chunks drawn ahead of the view, above and below */
const AHEAD = 2
/** ms a scroll frame may spend drawing chunks that come into view never drawn (so none shows blank) */
const FRAME_BUDGET = 3
/** ms of drawing at a time */
const SLICE = 6
/** px between the before and after columns */
export const GAP = 3

/** token colour codes */
export const C = { text: 1, name: 2, type: 3, value: 4, key: 5, error: 6, warning: 7, head: 8, add: 9, remove: 10 } as const

/** background codes of a side */
export const BG = { none: 0, add: 1, remove: 2, change: 3, missing: 4 } as const
/** which background wins when sampled lines share a row */
const BG_RANK = [0, 2, 2, 3, 1]

/** row kinds */
export const K = { line: 0, head: 1, bar: 2, title: 3, fold: 4 } as const

/** one row of the miniature (filled in place: no allocation per row) */
export interface PreviewLine {
  kind: number
  /** indentation in characters */
  indent: number
  /** background code of the before (or only) side and of the after side */
  bg0: number
  bg1: number
  /** a bar's most severe change type code (1 breaking … 6 unclassified), 0 none */
  sev: number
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
    n: 0,
    side: new Uint8Array(cap),
    col: new Uint16Array(cap),
    len: new Uint16Array(cap),
    color: new Uint8Array(cap),
  }
}

/** clear a row before it is filled */
export function resetLine(o: PreviewLine): void {
  o.kind = o.indent = o.bg0 = o.bg1 = o.sev = o.n = 0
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
  /** describe row r; `tokens` false: kind and backgrounds only (a sampled row's other lines) */
  line(r: number, out: PreviewLine, tokens: boolean): void
}

/** lines per row: 1 up to MAX_ROWS lines, then sampled */
export const stride = (count: number): number => Math.max(1, Math.ceil(count / MAX_ROWS))

/** the miniature's row (fractional) at content px y */
export function rowOf(src: PreviewRows, k: number, y: number): number {
  const n = src.count
  if (!n) return 0
  if (y >= src.top(n)) return n / k
  const r = src.at(y)
  const t0 = src.top(r)
  const t1 = src.top(r + 1)
  const f = t1 > t0 ? Math.min(1, Math.max(0, (y - t0) / (t1 - t0))) : 0
  return (r + f) / k
}

/** the content px at the miniature's row (fractional) */
export function yOf(src: PreviewRows, k: number, row: number): number {
  const n = src.count
  if (!n) return 0
  const s = Math.max(0, Math.min(n, row * k))
  const r = Math.min(n - 1, Math.floor(s))
  const t0 = src.top(r)
  return t0 + (s - r) * (src.top(r + 1) - t0)
}

/** where the miniature is: its rows, its own scroll, the box over the rows in view (bar px) */
export interface PreviewGeometry {
  /** lines per row */
  k: number
  rows: number
  /** px of all rows */
  content: number
  /** px of the miniature scrolled away (0 when its rows fit the bar) */
  scroll: number
  boxTop: number
  boxH: number
}

/**
 * The miniature at position y: the box over the rows in view, at the rows' scale. Rows that fit the bar (`height`)
 * stay at its top; rows that do not scroll so the box sits where a scrollbar's thumb would (`y / max` of the free
 * track) and covers its rows (VS Code's minimap).
 */
export function geometry(src: PreviewRows, y: number, view: number, max: number, height: number): PreviewGeometry {
  const k = stride(src.count)
  const rows = Math.ceil(src.count / k)
  const content = rows * ROW
  const a = rowOf(src, k, y) * ROW
  const b = rowOf(src, k, y + view) * ROW
  const boxH = Math.max(4, Math.min(height, b - a))
  if (content <= height) return { k, rows, content, scroll: 0, boxTop: a, boxH }
  const boxTop = max > 0 ? Math.min(1, Math.max(0, y / max)) * Math.max(0, height - boxH) : 0
  const scroll = Math.min(Math.max(0, a - boxTop), content - height)
  return { k, rows, content, scroll, boxTop: a - scroll, boxH }
}

/** the position that puts the box's top at `top` (bar px), for a box `g` of the current geometry */
export function yOfBox(src: PreviewRows, g: PreviewGeometry, top: number, max: number, height: number): number {
  // rows that fit: the box's row is the line at the view's top
  if (g.content <= height) return Math.min(max, Math.max(0, yOf(src, g.k, top / ROW)))
  const free = Math.max(1, height - g.boxH)
  return Math.min(1, Math.max(0, top / free)) * max
}

/** the content px of the row under bar px `at` (a click; below the last row: the end, as VS Code's last line) */
export const yAtBar = (src: PreviewRows, g: PreviewGeometry, at: number): number => yOf(src, g.k, (at + g.scroll) / ROW)

/** sample the lines [r0, r1) into the row `out` (the first line's tokens, the strongest background, a heading's band) */
export function sample(src: PreviewRows, r0: number, r1: number, out: PreviewLine, tmp: PreviewLine): void {
  src.line(r0, out, true)
  for (let r = r0 + 1; r < r1; r++) {
    src.line(r, tmp, false)
    if (BG_RANK[tmp.bg0]! > BG_RANK[out.bg0]!) out.bg0 = tmp.bg0
    if (BG_RANK[tmp.bg1]! > BG_RANK[out.bg1]!) out.bg1 = tmp.bg1
    if (tmp.sev && (!out.sev || tmp.sev < out.sev)) out.sev = tmp.sev
    if (out.kind === K.line && tmp.kind !== K.line && tmp.kind !== K.fold) out.kind = tmp.kind
  }
}

/** a colour and its opacity */
type Paint = [string, number]

/** the colours of a miniature, read from the theme */
export interface Palette {
  tokens: Paint[]
  bg: Paint[]
  band: Paint
  bar: Paint
  sev: Paint[]
}

/** what a chunk is drawn on (a canvas 2D context; tests pass a recorder) */
export interface Painter {
  fillStyle: string | CanvasGradient | CanvasPattern
  globalAlpha: number
  fillRect(x: number, y: number, w: number, h: number): void
  clearRect(x: number, y: number, w: number, h: number): void
}

/**
 * Draw the rows [from, to) of the miniature at y = 0 of `ctx` (device px: `dpr` per CSS px, `width` CSS px wide). Each
 * row samples `k` lines; rows of `ROW` px one under another.
 */
export function paintRows(
  ctx: Painter,
  src: PreviewRows,
  k: number,
  from: number,
  to: number,
  width: number,
  dpr: number,
  pal: Palette,
): void {
  const line = previewLine()
  const tmp = previewLine()
  const rowPx = ROW * dpr
  const block = Math.max(1, rowPx - Math.max(1, Math.round(dpr / 2)))
  const W = width * dpr
  const split = src.split
  const colW = split ? (W - GAP * dpr) / 2 : W
  const ch = CHAR * dpr
  let style = ''
  let alpha = -1
  const set = (p: Paint) => {
    if (p[0] !== style) ctx.fillStyle = style = p[0]
    if (p[1] !== alpha) ctx.globalAlpha = alpha = p[1]
  }
  for (let m = from; m < to; m++) {
    const r0 = m * k
    if (r0 >= src.count) break
    resetLine(line)
    if (k > 1) sample(src, r0, Math.min(src.count, r0 + k), line, tmp)
    else src.line(r0, line, true)
    const y = (m - from) * rowPx
    const rowH = rowPx
    if (line.kind === K.head || line.kind === K.title) {
      set(pal.band)
      ctx.fillRect(0, y, W, rowH)
    } else if (line.kind === K.bar) {
      set(pal.bar)
      ctx.fillRect(0, y, W, rowH)
      if (line.sev) {
        set(pal.sev[line.sev - 1]!)
        ctx.fillRect(0, y, Math.max(2, 3 * dpr), rowH)
      }
    }
    for (let s = 0; s < (split ? 2 : 1); s++) {
      const bg = s ? line.bg1 : line.bg0
      if (bg) {
        set(pal.bg[bg - 1]!)
        ctx.fillRect(s * (colW + GAP * dpr), y, colW, rowH)
      }
    }
    const bh = block
    const indent = line.indent
    for (let t = 0; t < line.n; t++) {
      const s = split ? line.side[t]! : 0
      const x0 = s * (colW + GAP * dpr)
      const x = x0 + (indent + line.col[t]!) * ch + (line.kind === K.bar ? 4 * dpr : 0)
      const end = x0 + colW
      if (x >= end) continue
      set(pal.tokens[line.color[t]! - 1] ?? pal.tokens[0]!)
      ctx.fillRect(Math.round(x), y, Math.max(1, Math.min(end - x, line.len[t]! * ch)), bh)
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
export function readPalette(el: Element): Palette {
  if (forcedColors()) {
    const t: Paint = ['CanvasText', 0.7]
    const h: Paint = ['Highlight', 0.45]
    return {
      tokens: Array.from({ length: 10 }, () => t),
      bg: [h, h, h, ['GrayText', 0.3]],
      band: ['GrayText', 0.3],
      bar: ['GrayText', 0.35],
      sev: Array.from({ length: 6 }, () => h),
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
  return {
    tokens: [
      p('--mm-text', 0.45, '--faint'),
      p('--mm-name', 0.95, '--fl-name', '--accent'),
      p('--mm-type', 0.85, '--m-rpc', '--muted'),
      p('--mm-value', 0.85, '--m-put', '--muted'),
      p('--mm-keyword', 0.85, '--sev-a', '--muted'),
      p('--mm-error', 1, '--sev-b'),
      p('--mm-warning', 1, '--sev-d'),
      p('--mm-heading', 0.9, '--text'),
      p('--mm-add-text', 1, '--add-fg'),
      p('--mm-remove-text', 1, '--rem-fg'),
    ],
    bg: [
      p('--mm-add', 0.28, '--add-fg'),
      p('--mm-remove', 0.28, '--rem-fg'),
      p('--mm-change', 0.34, '--sev-d'),
      p('--mm-missing', 0.5, '--hatch'),
    ],
    band: p('--mm-band', 1, '--sunken'),
    bar: p('--mm-bar', 0.55, '--border2'),
    sev: ['--sev-b', '--sev-r', '--sev-n', '--sev-d', '--sev-a', '--sev-u'].map((n): Paint => [v(n), 1]),
  }
}

interface Chunk {
  cv: HTMLCanvasElement
  /** the state it was drawn for ('' not drawn) */
  drawn: string
  used: number
}

/**
 * The miniature's DOM: a strip of chunk canvases moved by a transform, the chunks in view attached and drawn after the
 * frames. `update` runs in every scroll frame: a transform and, when the chunks in view change, a few attachments.
 */
export class PreviewLayer {
  readonly el: HTMLDivElement
  private strip: HTMLDivElement
  private chunks = new Map<number, Chunk>()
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
  /** what the chunks in view were last checked against */
  private was = { v: -2, k: 0, range: [0, -1] as [number, number] }
  /** chunks drawn (tests, the perf report) and ms spent drawing */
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

  /** the state a chunk is drawn for: rows, sampling, size, theme */
  private key(): string {
    const s = this.src
    return `${s?.version ?? -1}|${this.g?.k ?? 1}|${this.width}|${dprOf()}|${this.palKey}`
  }

  /**
   * Every scroll frame: the strip at the miniature's scroll and the chunks in view attached. A chunk that comes into view
   * never drawn is drawn in this frame (within FRAME_BUDGET ms; the chunks ahead are drawn after the frames, so this is
   * rare): the miniature never shows a blank chunk. A chunk drawn for older lines stays shown until it is drawn again.
   */
  update(src: PreviewRows | undefined, g: PreviewGeometry | undefined, width: number, height: number): void {
    // no rows for now (a new source on its way): what is shown stays
    if (!src || !g) return
    const resized = width !== this.width || height !== this.height
    this.src = src
    this.g = g
    this.width = width
    this.height = height
    const scroll = g ? g.scroll : 0
    if (scroll !== this.scroll) {
      this.scroll = scroll
      this.strip.style.transform = `translateY(${-scroll}px)`
    }
    const span = CHUNK * ROW
    // the chunks in view
    const c0 = g.rows ? Math.floor(scroll / span) : 0
    const c1 = g.rows ? Math.min(Math.ceil(g.rows / CHUNK) - 1, Math.floor((scroll + height) / span)) : -1
    if (resized || c0 !== this.range[0] || c1 !== this.range[1]) {
      this.range = [c0, c1]
      for (const [c, ch] of this.chunks) if ((c < c0 || c > c1) && ch.cv.parentNode) ch.cv.remove()
      let t0 = 0
      for (let c = c0; c <= c1; c++) {
        const ch = this.chunk(c)
        if (!ch.drawn && this.ready()) {
          if (!t0) t0 = performance.now()
          if (performance.now() - t0 < FRAME_BUDGET) this.drawChunk(ch, c, src, g)
        }
        if (!ch.cv.parentNode) this.strip.appendChild(ch.cv)
      }
      // the chunks ahead, after the frame
      this.soon()
    }
    // stale chunks in view (checked only when what they are drawn for may have changed: no string per frame)
    const v = src?.version ?? -1
    const k = g?.k ?? 1
    const w = this.was
    if (resized || w.v !== v || w.k !== k || w.range !== this.range || !this.palKey) {
      w.v = v
      w.k = k
      w.range = this.range
      if (this.stale()) this.soon()
    }
  }

  /** the lines changed (or the theme): chunks are drawn again soon; until then the old ones stay */
  invalidate(): void {
    this.palKey = ''
    this.soon()
  }

  private stale(): boolean {
    const key = this.key()
    for (let c = this.range[0]; c <= this.range[1]; c++) if (this.chunks.get(c)?.drawn !== key) return true
    return false
  }

  private chunk(c: number): Chunk {
    let ch = this.chunks.get(c)
    if (!ch) {
      if (this.chunks.size >= CACHED) this.evict()
      const cv = document.createElement('canvas')
      cv.className = 'lb-mm-pc'
      cv.style.top = c * CHUNK * ROW + 'px'
      ch = { cv, drawn: '', used: 0 }
      this.chunks.set(c, ch)
    }
    ch.used = ++this.clock
    return ch
  }

  /** drop the chunk used least recently that is not in view */
  private evict() {
    let worst: number | undefined
    let used = Infinity
    for (const [c, ch] of this.chunks)
      if ((c < this.range[0] || c > this.range[1]) && ch.used < used) {
        used = ch.used
        worst = c
      }
    if (worst === undefined) return
    this.chunks.get(worst)!.cv.remove()
    this.chunks.delete(worst)
  }

  /**
   * Draw stale chunks after the frames: chunks in view that were never drawn at once (a timer of 0), stale ones (the
   * lines changed) at most every 120 ms; at most SLICE ms at a time, the chunks in view first, then AHEAD above and
   * below (never drawn ones at once too, so a scroll finds them ready).
   */
  private soon() {
    if (this.timer || this.destroyed) return
    const blank = this.wanted().some((c) => !this.chunks.get(c)?.drawn)
    const wait = blank ? 0 : Math.max(0, this.drawnAt + 120 - performance.now())
    this.timer = setTimeout(() => {
      this.timer = 0
      this.drawnAt = performance.now()
      if (this.drawSome()) this.soon()
    }, wait) as unknown as number
  }

  /** the palette read (once per theme): whether chunks can be drawn */
  private ready(): boolean {
    if (!this.palKey) {
      this.palKey = this.themeOf() + '|' + (forcedColors() ? 'f' : '')
      this.pal = readPalette(this.el)
    }
    return !this.destroyed
  }

  private drawChunk(ch: Chunk, c: number, src: PreviewRows, g: PreviewGeometry) {
    const s = performance.now()
    this.draw(ch, c, src, g)
    ch.drawn = this.key()
    const ms = performance.now() - s
    this.stats.chunks++
    this.stats.ms += ms
    this.stats.longest = Math.max(this.stats.longest, ms)
  }

  /** the chunks to have drawn: those in view, then AHEAD below and above */
  private wanted(): number[] {
    const [c0, c1] = this.range
    const out: number[] = []
    for (let c = c0; c <= c1; c++) out.push(c)
    const g = this.g
    if (!g) return out
    const last = Math.ceil(g.rows / CHUNK) - 1
    for (let a = 1; a <= AHEAD; a++) {
      if (c1 + a <= last) out.push(c1 + a)
      if (c0 - a >= 0) out.push(c0 - a)
    }
    return out
  }

  /** draw stale chunks for at most SLICE ms; whether some are left */
  private drawSome(): boolean {
    const src = this.src
    const g = this.g
    if (!src || !g || !this.ready()) return false
    const key = this.key()
    const t0 = performance.now()
    const order = this.wanted()
    for (const c of order) {
      const ch = this.chunk(c)
      if (ch.drawn === key) continue
      if (performance.now() - t0 > SLICE) return true
      this.drawChunk(ch, c, src, g)
    }
    return false
  }

  private draw(ch: Chunk, c: number, src: PreviewRows, g: PreviewGeometry) {
    const dpr = dprOf()
    const cv = ch.cv
    const w = Math.max(1, Math.round(this.width * dpr))
    const css = CHUNK * ROW
    const h = css * dpr
    if (cv.width !== w) cv.width = w
    if (cv.height !== h) cv.height = h
    cv.style.width = this.width + 'px'
    cv.style.height = css + 'px'
    const ctx = cv.getContext?.('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, w, h)
    paintRows(ctx, src, g.k, c * CHUNK, Math.min(g.rows, (c + 1) * CHUNK), this.width, dpr, this.pal!)
  }

  destroy(): void {
    this.destroyed = true
    if (this.timer) clearTimeout(this.timer)
    this.chunks.clear()
    this.el.remove()
  }
}

export const dprOf = (): number => Math.min(2, (globalThis as { devicePixelRatio?: number }).devicePixelRatio || 1)
