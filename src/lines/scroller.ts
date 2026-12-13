/**
 * Scroller: the component's own vertical scrolling. A viewport of `overflow: hidden`
 * shows its content at a virtual offset `y`: the content draws, in the frame that paints a position, the part of it
 * that shows there and places it with a transform. No native vertical scroll is involved, so a frame never shows a
 * position whose lines are not drawn, and the content's height is not an element's height (no browser height limit).
 *
 * Input: wheel (pixel, line and page deltas; trackpad inertia arrives as wheel events), touch drag with momentum,
 * keys (arrows, Page Up / Down, Home / End, Space / Shift + Space) when the focus is in the viewport and not in a field,
 * the bar ('standard' or 'preview': its thumb or box dragged, a click, the wheel over it, its keys), focus moving into a line out of view, text
 * selection dragged past an edge, and the programmatic API. Horizontal scrolling stays native (the viewport scrolls
 * sideways when its content is wider). At an edge, a wheel gesture that starts there scrolls the page instead
 * (`chain`).
 */
import { Minimap, type MinimapSource, type ScrollOption, scrollOptions } from './minimap'

/** what a scroller shows */
export interface ScrollContent {
  /** the content's height (px) as known now */
  height(): number
  /**
   * Draw the part of the content between `top` and `top + view` (content px) and place it. Returns the top it drew
   * at: a different value moves the position by as much (the line in view kept in place while heights above it
   * became known).
   */
  draw(top: number, view: number): number
  /**
   * 'auto': the height the pane grows to (default `height()`): a view whose lines are still streaming grows with the
   * lines received, while its scroll range already holds the estimate of the rest
   */
  fit?(): number
}

export interface ScrollerOptions {
  /** @internal the host gives it a height once its content is measured (a stacked pane's column): no 0 px warning */
  sizedLater?: boolean
  /**
   * the bar beside the viewport (default 'standard'): 'preview' a miniature of the lines (with a `markers` source that
   * gives rows), 'standard' a thin scrollbar with ticks, 'none' no bar
   */
  scroll?: ScrollOption
  /** what the bar marks (change ticks, problems, entry boundaries) and previews (rows) */
  markers?: MinimapSource
  /** a wheel gesture that starts at an edge stays here (default false: it scrolls the page) */
  isolateScroll?: boolean
  /** no keys scroll while the focus is in the viewport (default false: they do) */
  disableKeys?: boolean
  /** the viewport does not take the focus with Tab (default false: it does) */
  unfocusable?: boolean
  /** aria-label of the viewport */
  label?: string
  className?: string
  /** after every frame that moved the position */
  onScroll?: (y: number) => void
  /**
   * 'fill' (default): the scroller fills its host, which gives it a height (a 0 px high viewport logs one warning).
   * 'auto': the scroller is as tall as its content up to `maxHeight`, then scrolls.
   */
  height?: ScrollHeight
  /** 'auto': the largest height, px or a CSS length ('80vh', '30rem'; 'none': no limit); default '80vh' */
  maxHeight?: number | string
}

/** how a scrolling pane gets its height: from its host ('fill') or from its content, up to a maximum ('auto') */
export type ScrollHeight = 'fill' | 'auto'

/** the default largest height of an 'auto' pane */
export const AUTO_MAX = '80vh'

/** a max height as CSS: a number is px */
const cssLength = (v: number | string | undefined, dflt = AUTO_MAX): string =>
  v === undefined || v === '' ? dflt : typeof v === 'number' ? (Number.isFinite(v) ? v + 'px' : 'none') : v

/** px per line of a line-mode wheel delta and per arrow key */
const LINE = 40
/** an animated jump lasts about this long (ms) */
const EASE = 90
let uid = 0

const reduced = () => {
  try {
    return matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

const editable = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  return !!el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
}

export class Scroller {
  readonly root: HTMLDivElement
  readonly viewport: HTMLDivElement
  /** the content's elements go here; the content places them (a transform) */
  readonly layer: HTMLDivElement
  /** the bar (undefined with `scroll: 'none'`) */
  minimap: Minimap | undefined
  /** the position shown (content px from the top) */
  y = 0
  private target = 0
  private animating = false
  private lastT = 0
  private frame = 0
  private h = 0
  private ro: ResizeObserver | undefined
  private destroyed = false
  /** wheel gesture latching: the gesture's events go to the page (chain) or here */
  private wheelAt = -1e9
  private wheelChains = false
  /** touch drag and its momentum */
  private touch: { id: number; y: number; t: number; v: number } | undefined
  private momentum = 0
  /** text selection dragged past an edge */
  private select: { y: number } | undefined
  private opts: ScrollerOptions
  /** 'auto': the height last written on the root (px), and what the root adds around the viewport (a scrollbar) */
  private auto: boolean
  private autoH = -1
  private autoExtra = 0
  private warned = false
  /** the position last given to `onScroll` */
  private told = 0

  constructor(
    host: HTMLElement,
    private content: ScrollContent,
    opts: ScrollerOptions = {},
  ) {
    this.opts = opts
    this.auto = opts.height === 'auto'
    this.root = document.createElement('div')
    this.root.className = 'lb-sc' + (this.auto ? ' lb-sc-auto' : '') + (opts.className ? ' ' + opts.className : '')
    if (this.auto) this.root.style.maxHeight = cssLength(opts.maxHeight)
    this.viewport = document.createElement('div')
    this.viewport.className = 'lb-vp'
    this.viewport.id = `lb-vp-${++uid}`
    if (!this.opts.unfocusable) this.viewport.tabIndex = 0
    if (opts.label) this.viewport.setAttribute('aria-label', opts.label)
    this.layer = document.createElement('div')
    this.layer.className = 'lb-ly'
    this.viewport.appendChild(this.layer)
    this.root.appendChild(this.viewport)
    this.bar(opts.scroll)
    host.appendChild(this.root)
    // a test hook and a handle for hosts that only have the element
    ;(this.viewport as unknown as { __scroller: Scroller }).__scroller = this
    const vp = this.viewport
    vp.addEventListener('wheel', this.onWheel, { passive: false })
    vp.addEventListener('keydown', this.onKey)
    vp.addEventListener('scroll', this.onNativeScroll)
    vp.addEventListener('focusin', this.onFocus)
    vp.addEventListener('pointerdown', this.onPointerDown)
    vp.addEventListener('pointermove', this.onPointerMove)
    vp.addEventListener('pointerup', this.onPointerUp)
    vp.addEventListener('pointercancel', this.onPointerUp)
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver((es) => {
        const h = this.viewport.clientHeight
        // 0 px with a width: the host gave it no height, unless a parent sizes it in the next frame (a stacked
        // column placed after its content is measured): said only when still 0 px a frame later
        if (!this.auto && !this.opts.sizedLater && !h && (es[0]?.contentRect.width ?? 0) > 0)
          requestAnimationFrame(() => {
            if (!this.auto && this.viewport.isConnected && !this.viewport.clientHeight && this.viewport.clientWidth > 0) this.warnEmpty()
          })
        if (h !== this.h) {
          this.h = h
          this.flush()
        }
      })
      this.ro.observe(vp)
    }
    this.h = vp.clientHeight
    // the content is not built yet: its first draw marks the state
    vp.dataset.top = vp.dataset.end = '1'
  }

  /** 'fill' with a viewport of 0 px (laid out, not hidden): the host gave it no height; said once */
  private warnEmpty() {
    if (this.warned) return
    this.warned = true
    console.warn(
      `[api-doc-viewer] A scrolling pane (${this.opts.label ?? 'lines'}) has a 0 px high viewport: with height 'fill' it fills its host, so the host must have a height (a CSS height, or a flex or grid parent that sizes it); or use height: 'auto' (as tall as its content, up to maxHeight).`,
    )
  }

  /**
   * 'auto': the root as tall as the content (plus what it adds around the viewport) up to its max height; returns
   * whether the viewport's height changed (the content is drawn again for it). Written only when it changes: a scroll
   * frame costs no layout.
   */
  private fit(): boolean {
    const want = Math.ceil(this.content.fit?.() ?? this.content.height()) + this.autoExtra
    if (want === this.autoH) return false
    this.autoH = want
    this.root.style.height = want + 'px'
    const vp = this.viewport
    const h = vp.clientHeight
    // a horizontal scrollbar (wide lines) takes room inside the root: the root grows by as much
    const extra = Math.max(0, this.root.clientHeight - h)
    if (extra !== this.autoExtra && this.root.clientHeight >= want) {
      this.autoExtra = extra
      this.autoH = -1
      return this.fit() || h !== this.h
    }
    if (h === this.h) return false
    this.h = h
    return true
  }

  /**
   * Another sizing in place: 'auto' (as tall as the content up to `maxHeight`) or 'fill' (the host's height). The
   * position, the content and the bar stay; the content is drawn again for the new viewport.
   */
  setHeight(height: ScrollHeight, maxHeight?: number | string): void {
    this.opts = { ...this.opts, height, ...(maxHeight !== undefined ? { maxHeight } : {}) }
    this.auto = height === 'auto'
    this.root.classList.toggle('lb-sc-auto', this.auto)
    this.root.style.maxHeight = this.auto ? cssLength(this.opts.maxHeight) : ''
    if (!this.auto) this.root.style.height = ''
    this.autoH = -1
    this.autoExtra = 0
    this.h = this.viewport.clientHeight
    this.invalidate()
  }

  /** the bar for a `scroll` option */
  private bar(o: ScrollOption | undefined) {
    const so = scrollOptions(o, 'standard')
    this.minimap = so.mode === 'none' ? undefined : new Minimap(this.root, this, so, this.opts.markers)
  }

  /**
   * Another bar ('preview', 'standard', 'none', or with its width and ticks): the old one is replaced; the position,
   * the keys and the ARIA values stay as they are.
   */
  setScroll(o: ScrollOption): void {
    this.minimap?.destroy()
    this.opts = { ...this.opts, scroll: o }
    this.bar(o)
    this.mark()
  }

  /** where the position is going: an animated jump's end, else the position */
  get goal(): number {
    return this.animating ? this.target : this.y
  }

  /** the viewport's height */
  get view(): number {
    return this.h || this.viewport.clientHeight
  }

  /** the largest position */
  get max(): number {
    return Math.max(0, this.content.height() - this.view)
  }

  private clamp(y: number) {
    return Math.min(Math.max(0, y), this.max)
  }

  /** go to a position (content px); `smooth` animates it unless the reader prefers reduced motion */
  scrollTo(y: number, o: { smooth?: boolean } = {}): void {
    this.momentum = 0
    this.target = this.clamp(y)
    this.animating = !!o.smooth && !reduced() && Math.abs(this.target - this.y) > 1
    if (!this.animating) this.y = this.target
    this.schedule()
  }

  scrollBy(dy: number, o: { smooth?: boolean } = {}): void {
    this.scrollTo((this.animating ? this.target : this.y) + dy, o)
  }

  /** show the range [top, bottom) of the content: `nearest` moves as little as it can, `center` / `start` place it */
  reveal(top: number, bottom: number, align: 'nearest' | 'center' | 'start' = 'nearest', o: { smooth?: boolean } = {}): void {
    const v = this.view
    let y = this.y
    if (align === 'center') y = (top + bottom) / 2 - v / 2
    else if (align === 'start') y = top
    else if (top < y) y = top
    else if (bottom > y + v) y = Math.min(top, bottom - v)
    if (Math.abs(this.clamp(y) - this.y) > 0.5) this.scrollTo(y, o)
  }

  /** the content changed (lines arrived, a line opened): draw again in the next frame */
  invalidate = (): void => {
    this.schedule()
  }

  /** draw now (in the current frame): after a change the reader made, so the frame shows it */
  flush(): void {
    if (this.frame) {
      cancelAnimationFrame(this.frame)
      this.frame = 0
    }
    this.step(performance.now())
  }

  private schedule() {
    if (this.frame || this.destroyed) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.step(performance.now())
    })
  }

  /** one frame: the animation's step, the content drawn at the position, the minimap and the state */
  private step(t: number) {
    if (this.destroyed) return
    // a frame counts at least 4 ms (a clock that does not move between frames still ends an animation)
    const dt = Math.min(64, Math.max(4, t - (this.lastT || t)))
    this.lastT = t
    if (this.momentum) {
      this.target = this.clamp(this.y + this.momentum * dt)
      this.y = this.target
      this.momentum *= Math.pow(0.95, dt / 16)
      if (Math.abs(this.momentum) < 0.02 || this.y <= 0 || this.y >= this.max) this.momentum = 0
    } else if (this.animating) {
      const k = 1 - Math.exp(-dt / (EASE / 3))
      this.y += (this.target - this.y) * k
      if (Math.abs(this.target - this.y) < 0.5) {
        this.y = this.target
        this.animating = false
      }
    }
    if (this.select) this.autoselect(dt)
    // 'auto': the height follows the content as known before drawing (a first draw has a view to fill)
    if (this.auto) this.fit()
    this.y = this.clamp(this.y)
    // the standard bar shows only while the content is taller than the view: decided before drawing, so the content
    // draws at the width it is shown at
    this.fits()
    let drew = this.content.draw(this.y, this.view)
    // … and the content measured while it drew: drawn again for a viewport that grew or shrank
    for (let i = 0; this.auto && i < 3 && this.fit(); i++) {
      this.target += drew - this.y
      this.y = this.clamp(drew)
      drew = this.content.draw(this.y, this.view)
    }
    if (Math.abs(drew - this.y) > 0.01) {
      // the content kept its line in view in place: the position follows, and so does an animation's target
      const d = drew - this.y
      this.y = drew
      this.target += d
    }
    // the content may have grown or shrunk while it drew
    const c = this.clamp(this.y)
    if (c !== this.y) {
      this.y = c
      this.content.draw(this.y, this.view)
    }
    // … and again with the heights measured: a bar shown or hidden changed the content's width, drawn again for it
    if (this.fits()) {
      this.y = this.clamp(this.content.draw(this.y, this.view))
    }
    if (!this.animating) this.target = this.y
    this.mark()
    // a frame that shows another position than the last one told (a jump sets the position before its frame)
    if (this.y !== this.told) {
      this.told = this.y
      this.opts.onScroll?.(this.y)
    }
    if (this.animating || this.momentum || this.select) this.schedule()
  }

  /**
   * Show the standard bar while the content is taller than the view, hide it when it fits; returns whether it was
   * shown or hidden now. No jitter: the bar narrows the content, and narrower content is never shorter (lines rewrap
   * taller, a horizontal scrollbar may appear and shorten the view), so a bar shown for overflowing content keeps it
   * overflowing, and content that fits without the bar fits wider still. The state cannot flip back on its own width;
   * content between the two (it would fit only without the bar) keeps the state it has (a hysteresis of the bar's width).
   */
  private fits(): boolean {
    const mm = this.minimap
    if (!mm || mm.mode !== 'standard') return false
    const was = mm.hidden
    mm.show(this.content.height() > this.view + 0.5)
    return mm.hidden !== was
  }

  /** the state on the viewport (tests and styles) and on the minimap */
  private mark() {
    const top = this.y <= 0.5
    const end = this.y >= this.max - 0.5
    const vp = this.viewport
    if ((vp.dataset.top === '1') !== top) vp.dataset.top = top ? '1' : '0'
    if ((vp.dataset.end === '1') !== end) vp.dataset.end = end ? '1' : '0'
    this.minimap?.position(this.y, this.view, this.content.height())
  }

  // ---- input ----------------------------------------------------------------------------------------------------------
  private onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.defaultPrevented) return
    const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? Math.max(LINE, this.view - LINE) : 1
    let dx = e.deltaX * unit
    let dy = e.deltaY * unit
    // Shift + wheel: sideways (a mouse sends a vertical delta with Shift)
    if (e.shiftKey && !dx) {
      dx = dy
      dy = 0
    }
    const vp = this.viewport
    // a new gesture: it stays with the page when it starts at an edge it cannot scroll past
    if (e.timeStamp - this.wheelAt > 160) {
      const from = this.animating ? this.target : this.y
      const canY = dy !== 0 && (dy < 0 ? from > 0.5 : from < this.max - 0.5)
      const canX = dx !== 0 && (dx < 0 ? vp.scrollLeft > 0 : vp.scrollLeft < vp.scrollWidth - vp.clientWidth - 1)
      this.wheelChains = !this.opts.isolateScroll && !canY && !canX
    }
    this.wheelAt = e.timeStamp
    if (this.wheelChains) return
    e.preventDefault()
    if (dx) vp.scrollLeft += dx
    if (dy) {
      // a mouse wheel's line or page steps glide; pixel deltas (trackpads, their inertia) follow the fingers
      this.scrollBy(dy, { smooth: e.deltaMode !== 0 })
    }
  }

  private onKey = (e: KeyboardEvent) => {
    if (this.opts.disableKeys || e.defaultPrevented || e.altKey || editable(e.target)) return
    const page = Math.max(LINE, this.view - LINE)
    const mod = e.ctrlKey || e.metaKey
    let dy: number | undefined
    let to: number | undefined
    switch (e.key) {
      case 'ArrowDown':
        if (!mod) dy = LINE
        break
      case 'ArrowUp':
        if (!mod) dy = -LINE
        break
      case 'PageDown':
        dy = page
        break
      case 'PageUp':
        dy = -page
        break
      case 'Home':
        to = 0
        break
      case 'End':
        to = this.max
        break
      case ' ':
        // Space activates a button, a link, a summary: it scrolls only from the viewport or a line's text
        if (mod || (e.target as HTMLElement).closest?.('button, a, summary, [data-act], [role="button"], [role="option"]')) return
        dy = e.shiftKey ? -page : page
        break
      default:
        return
    }
    e.preventDefault()
    if (to !== undefined) this.scrollTo(to, { smooth: true })
    else this.scrollBy(dy!, { smooth: true })
  }

  /** the browser scrolled the viewport itself (focus, find in page, scrollIntoView): the position takes it over */
  private onNativeScroll = () => {
    const vp = this.viewport
    const d = vp.scrollTop
    if (!d) return
    vp.scrollTop = 0
    this.y = this.target = this.clamp(this.y + d)
    this.animating = false
    this.flush()
  }

  /** the focus moved to an element out of view (Tab): it is brought into view */
  private onFocus = (e: FocusEvent) => {
    const el = e.target as HTMLElement
    if (el === this.viewport) return
    const r = el.getBoundingClientRect()
    const v = this.viewport.getBoundingClientRect()
    if (r.top >= v.top && r.bottom <= v.bottom) return
    // an element taller than the view already across it (a column's divider, as tall as its section) stays
    if (r.height > v.height - 16 && r.top < v.bottom - 8 && r.bottom > v.top + 8) return
    const top = this.y + (r.top - v.top)
    this.reveal(top - 8, top + Math.min(r.height, this.view - 16) + 8)
    this.flush()
  }

  private onPointerDown = (e: PointerEvent) => {
    this.momentum = 0
    if (e.pointerType === 'touch') {
      this.touch = { id: e.pointerId, y: e.clientY, t: e.timeStamp, v: 0 }
      this.animating = false
      return
    }
    // a text selection may follow: dragged past an edge, the viewport scrolls
    if (e.button === 0) this.select = undefined
  }

  private onPointerMove = (e: PointerEvent) => {
    const t = this.touch
    if (t && e.pointerId === t.id) {
      const dy = t.y - e.clientY
      const dt = Math.max(1, e.timeStamp - t.t)
      t.v = 0.8 * (dy / dt) + 0.2 * t.v
      t.y = e.clientY
      t.t = e.timeStamp
      this.y = this.target = this.clamp(this.y + dy)
      this.flush()
      return
    }
    if (e.pointerType !== 'mouse' || !(e.buttons & 1)) {
      this.select = undefined
      return
    }
    const sel = document.getSelection?.()
    if (!sel || sel.isCollapsed) return
    const v = this.viewport.getBoundingClientRect()
    const past = e.clientY < v.top + 4 ? e.clientY - (v.top + 4) : e.clientY > v.bottom - 4 ? e.clientY - (v.bottom - 4) : 0
    this.select = past ? { y: past } : undefined
    if (past) this.schedule()
  }

  private onPointerUp = (e: PointerEvent) => {
    const t = this.touch
    if (t && e.pointerId === t.id) {
      this.touch = undefined
      // a flick: the content keeps moving and slows down
      if (Math.abs(t.v) > 0.1 && e.timeStamp - t.t < 80) {
        this.momentum = t.v
        this.schedule()
      }
    }
    this.select = undefined
  }

  private autoselect(dt: number) {
    const s = this.select
    if (!s) return
    this.y = this.target = this.clamp(this.y + Math.sign(s.y) * Math.min(40, Math.abs(s.y)) * (dt / 16))
  }

  destroy(): void {
    this.destroyed = true
    if (this.frame) cancelAnimationFrame(this.frame)
    this.ro?.disconnect()
    this.minimap?.destroy()
    const vp = this.viewport
    vp.removeEventListener('wheel', this.onWheel)
    vp.removeEventListener('keydown', this.onKey)
    vp.removeEventListener('scroll', this.onNativeScroll)
    vp.removeEventListener('focusin', this.onFocus)
    this.root.remove()
  }
}

/**
 * A scroller over plain content (the overview, an examples column or panel): the layer holds the content in flow and
 * moves as one block; its height is observed.
 */
export class StaticScroller {
  readonly sc: Scroller
  private h = 0
  private ro: ResizeObserver | undefined

  constructor(host: HTMLElement, opts: ScrollerOptions = {}) {
    this.sc = new Scroller(
      host,
      {
        height: () => this.h,
        draw: (top) => {
          this.sc.layer.style.transform = `translateY(${-top}px)`
          return top
        },
      },
      { scroll: { mode: 'standard', markers: false }, ...opts, className: 'lb-sc-static' + (opts.className ? ' ' + opts.className : '') },
    )
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.changed())
      this.ro.observe(this.sc.layer)
    }
  }

  /** the element the content goes in */
  get el(): HTMLElement {
    return this.sc.layer
  }

  /** the content's height (px), as last read */
  get contentHeight(): number {
    return this.h
  }

  /** told when the content's height read changed (a host that sizes the scroller to its content) */
  onHeight: ((h: number) => void) | undefined

  /** the content changed: its height is read again */
  changed(): void {
    const h = this.sc.layer.offsetHeight
    const was = this.h
    this.h = h
    this.sc.invalidate()
    if (h !== was) this.onHeight?.(h)
  }

  destroy(): void {
    this.ro?.disconnect()
    this.sc.destroy()
  }
}
