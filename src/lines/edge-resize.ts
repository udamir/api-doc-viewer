/**
 * A resize handle on an edge (a focusable `separator`): the examples sidebar's inner edge (its width), an example
 * block's bottom edge (its height). Dragged with the pointer (one write per frame), moved with the arrow keys (Shift:
 * four times as far), Home / End to the least / most, a double click back to the default. The host writes the size
 * (`apply`, while dragging too) and keeps the reader's (`commit`, once per gesture or key).
 */
export interface EdgeResizeOptions {
  /**
   * 'left' / 'right': a width, the handle on that edge (left: dragging left widens); 'bottom' / 'top': a height,
   * dragging away from the box makes it taller (down for 'bottom', up for 'top')
   */
  edge: 'left' | 'right' | 'bottom' | 'top'
  /** the size now (px) */
  size: () => number
  min: number
  /** the most now (px; read once per gesture) */
  max: () => number
  /** write a size (while dragging: once per frame) */
  apply: (px: number) => void
  /** the reader's size, at the end of a gesture or a key; undefined: back to the default (a double click) */
  commit: (px: number | undefined) => void
  /** px per arrow key (default 16) */
  step?: number
  /**
   * a handle that is a button (a bottom sheet's grab, api-viewer-next#008 D-16; default false): no arrow keys (Enter and
   * Space are the button's own), no `aria-valuenow`, no double-click reset; a gesture is a drag only past 10 px of
   * movement (no `apply` / `commit` before), and the `click` that follows a drag is swallowed, so a tap toggles and a
   * drag does not
   */
  toggle?: boolean
  /**
   * a handle bound on a container that takes only some of its presses (the phone peek's tab row, api-viewer-next#008
   * N2): the presses this returns false for are left alone; the pointer is captured only once the gesture is a drag, so
   * a tap's click still reaches what was pressed
   */
  accept?: (e: PointerEvent) => boolean
}

/** how far a pointer moves before a gesture on a toggle handle is a drag (px) */
const DRAG_FROM = 10

/** a size within [min, max] */
export const clampTo = (v: number, min: number, max: number): number => Math.round(Math.min(Math.max(min, max), Math.max(min, v)))

/** the pointer and key handling of a handle element (its markup is the host's); returns the unbind */
export function bindEdgeResize(el: HTMLElement, o: EdgeResizeOptions): () => void {
  let drag: { at: number; from: number; max: number; moved: boolean } | undefined
  let raf = 0
  let next = 0
  const toggle = !!o.toggle
  const ys = o.edge === 'bottom' || o.edge === 'top'
  const pos = (e: PointerEvent) => (ys ? e.clientY : e.clientX)
  const sign = o.edge === 'left' || o.edge === 'top' ? -1 : 1
  const vertical = !ys
  /** a toggle handle: the click after a drag, swallowed once (a new gesture drops one that never came) */
  const swallow = (e: MouseEvent) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    el.removeEventListener('click', swallow, true)
  }
  const capture = (e: PointerEvent) => {
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* a synthetic event: the moves still come to the handle */
    }
  }
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    el.removeEventListener('click', swallow, true)
    if (o.accept && !o.accept(e)) return
    // a button's own press stays (its focus, its click): only a plain handle takes the gesture over
    if (!toggle) e.preventDefault()
    // (a container's press is its child's too: left to propagate)
    if (!o.accept) e.stopPropagation()
    drag = { at: pos(e), from: o.size(), max: o.max(), moved: !toggle }
    next = drag.from
    if (!o.accept) capture(e)
    el.classList.add('lb-drag')
    document.documentElement.classList.add(vertical ? 'lb-resizing-x' : 'lb-resizing-y')
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const move = (e: PointerEvent) => {
    if (!drag) return
    if (!drag.moved) {
      if (Math.abs(pos(e) - drag.at) < DRAG_FROM) return
      drag.moved = true
      if (o.accept) capture(e)
    }
    next = clampTo(drag.from + sign * (pos(e) - drag.at), o.min, drag.max)
    if (!toggle) el.setAttribute('aria-valuenow', String(next))
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      o.apply(next)
    })
  }
  const up = () => {
    if (!drag) return
    const dragged = drag.moved
    const moved = toggle ? dragged : next !== drag.from
    drag = undefined
    cancelAnimationFrame(raf)
    raf = 0
    el.classList.remove('lb-drag')
    document.documentElement.classList.remove('lb-resizing-x', 'lb-resizing-y')
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    if (moved) {
      o.apply(next)
      o.commit(next)
    }
    if (toggle && dragged) el.addEventListener('click', swallow, true)
  }
  const key = (e: KeyboardEvent) => {
    const step = (o.step ?? 16) * (e.shiftKey ? 4 : 1)
    const cur = o.size()
    let v: number
    // the key that moves the handle away from the box makes it larger
    const grow = { left: 'ArrowLeft', right: 'ArrowRight', bottom: 'ArrowDown', top: 'ArrowUp' }[o.edge]
    const shrink = { left: 'ArrowRight', right: 'ArrowLeft', bottom: 'ArrowUp', top: 'ArrowDown' }[o.edge]
    if (e.key === grow) v = cur + step
    else if (e.key === shrink) v = cur - step
    else if (e.key === 'Home') v = o.min
    else if (e.key === 'End') v = o.max()
    else return
    e.preventDefault()
    e.stopPropagation()
    const n = clampTo(v, o.min, o.max())
    if (n === cur) return
    el.setAttribute('aria-valuenow', String(n))
    o.apply(n)
    o.commit(n)
  }
  const reset = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    o.commit(undefined)
  }
  el.addEventListener('pointerdown', down)
  if (!toggle) {
    el.addEventListener('keydown', key)
    el.addEventListener('dblclick', reset)
  }
  return () => {
    up()
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('keydown', key)
    el.removeEventListener('dblclick', reset)
    el.removeEventListener('click', swallow, true)
  }
}
