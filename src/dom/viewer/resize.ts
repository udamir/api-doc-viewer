// The sidebar's width: a handle on its right edge (a focusable `separator`) dragged with the pointer or moved with the
// arrow keys; a double click goes back to the default width. The width is the root's `--av-sidebar-w` (the body's grid
// reads it), written once per frame while dragging; the panes reflow as their hosts resize. The reader's width is kept
// page-wide (as the viewer style is), in localStorage when there is one.

/** the narrowest and widest sidebar, px */
export const SIDEBAR_MIN = 180
export const SIDEBAR_MAX = 640
/** the default width, px (the stylesheet's own default) */
export const SIDEBAR_WIDTH = 300
/** px the main pane keeps at least while dragging */
const MAIN_MIN = 320
/** px per arrow key (Shift: four times as much) */
const STEP = 16
const KEY = 'avSidebarWidth'

export const clampWidth = (w: number, max = SIDEBAR_MAX): number =>
  Math.round(Math.min(Math.max(SIDEBAR_MIN, max), Math.max(SIDEBAR_MIN, w)))

/** the width the reader gave the sidebar on this site (undefined: none, or no storage) */
export function readSidebarWidth(): number | undefined {
  try {
    const v = Number(localStorage.getItem(KEY))
    return v > 0 ? clampWidth(v) : undefined
  } catch {
    return undefined
  }
}

/** keep the reader's width (undefined: forget it) */
export function writeSidebarWidth(w: number | undefined): void {
  try {
    if (w === undefined) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, String(Math.round(w)))
  } catch {
    /* private mode: this page only */
  }
}

let uid = 0

export interface SidebarResizeOptions {
  /** the width at the start */
  width: number
  /** the width a double click goes back to */
  defaultWidth: number
  /** the reader changed the width (dragged, a key, a double click: `reset`) */
  changed(width: number, reset: boolean): void
}

export class SidebarResize {
  readonly el: HTMLElement
  private w: number
  private raf = 0
  private drag: { x: number; w: number; max: number; id: number } | undefined

  constructor(
    private root: HTMLElement,
    aside: HTMLElement,
    private o: SidebarResizeOptions,
  ) {
    const el = (this.el = document.createElement('div'))
    el.className = 'av-sb-resize'
    el.tabIndex = 0
    el.setAttribute('role', 'separator')
    el.setAttribute('aria-orientation', 'vertical')
    el.setAttribute('aria-label', 'Resize the sidebar')
    el.setAttribute('aria-valuemin', String(SIDEBAR_MIN))
    el.setAttribute('aria-valuemax', String(SIDEBAR_MAX))
    el.title = 'Drag to resize, double-click to reset'
    if (!aside.id) aside.id = `av-outline-${++uid}`
    el.setAttribute('aria-controls', aside.id)
    aside.append(el)
    this.w = clampWidth(o.width)
    this.write()
    el.addEventListener('pointerdown', this.onDown)
    el.addEventListener('dblclick', this.onReset)
    el.addEventListener('keydown', this.onKey)
  }

  get width(): number {
    return this.w
  }

  /** set the width now (a host's call: not kept as the reader's) */
  set(w: number): void {
    this.w = clampWidth(w)
    this.write()
  }

  /** the widest the sidebar can be now: SIDEBAR_MAX, leaving the main pane its room (read once per gesture) */
  private maxNow(): number {
    const total = this.root.clientWidth
    return total > 0 ? Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, total - MAIN_MIN)) : SIDEBAR_MAX
  }

  private write(): void {
    cancelAnimationFrame(this.raf)
    this.raf = 0
    this.root.style.setProperty('--av-sidebar-w', `${this.w}px`)
    this.el.setAttribute('aria-valuenow', String(this.w))
  }

  /** while dragging: one write per frame, the last width wins */
  private schedule(): void {
    this.el.setAttribute('aria-valuenow', String(this.w))
    if (this.raf) return
    this.raf = requestAnimationFrame(() => {
      this.raf = 0
      this.root.style.setProperty('--av-sidebar-w', `${this.w}px`)
    })
  }

  private onDown = (ev: PointerEvent): void => {
    if (ev.button !== 0) return
    ev.preventDefault()
    this.drag = { x: ev.clientX, w: this.w, max: this.maxNow(), id: ev.pointerId }
    try {
      this.el.setPointerCapture(ev.pointerId)
    } catch {
      /* no capture (a synthetic event): the moves still come to the handle */
    }
    this.root.classList.add('av-sb-resizing')
    this.el.addEventListener('pointermove', this.onMove)
    this.el.addEventListener('pointerup', this.onUp)
    this.el.addEventListener('pointercancel', this.onUp)
  }

  private onMove = (ev: PointerEvent): void => {
    const d = this.drag
    if (!d) return
    this.w = clampWidth(d.w + ev.clientX - d.x, d.max)
    this.schedule()
  }

  private onUp = (): void => {
    if (!this.drag) return
    const moved = this.w !== this.drag.w
    this.drag = undefined
    this.root.classList.remove('av-sb-resizing')
    this.el.removeEventListener('pointermove', this.onMove)
    this.el.removeEventListener('pointerup', this.onUp)
    this.el.removeEventListener('pointercancel', this.onUp)
    this.write()
    if (moved) this.o.changed(this.w, false)
  }

  private onReset = (): void => {
    this.w = clampWidth(this.o.defaultWidth)
    this.write()
    this.o.changed(this.w, true)
  }

  private onKey = (ev: KeyboardEvent): void => {
    const step = ev.shiftKey ? STEP * 4 : STEP
    let w: number
    if (ev.key === 'ArrowLeft') w = this.w - step
    else if (ev.key === 'ArrowRight') w = this.w + step
    else if (ev.key === 'Home') w = SIDEBAR_MIN
    else if (ev.key === 'End') w = this.maxNow()
    else return
    ev.preventDefault()
    const next = clampWidth(w, this.maxNow())
    if (next === this.w) return
    this.w = next
    this.write()
    this.o.changed(this.w, false)
  }

  destroy(): void {
    cancelAnimationFrame(this.raf)
    this.onUp()
    this.el.remove()
  }
}
