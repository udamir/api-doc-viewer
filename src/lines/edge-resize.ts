/**
 * A resize handle on an edge (a focusable `separator`): the examples sidebar's inner edge (its width), an example
 * block's bottom edge (its height). Dragged with the pointer (one write per frame), moved with the arrow keys (Shift:
 * four times as far), Home / End to the least / most, a double click back to the default. The host writes the size
 * (`apply`, while dragging too) and keeps the reader's (`commit`, once per gesture or key).
 */
export interface EdgeResizeOptions {
  /**
   * 'left' / 'right': a width, the handle on that edge (left: dragging left widens); 'bottom': a height, dragging
   * down makes it taller
   */
  edge: 'left' | 'right' | 'bottom'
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
}

/** a size within [min, max] */
export const clampTo = (v: number, min: number, max: number): number => Math.round(Math.min(Math.max(min, max), Math.max(min, v)))

/** the pointer and key handling of a handle element (its markup is the host's); returns the unbind */
export function bindEdgeResize(el: HTMLElement, o: EdgeResizeOptions): () => void {
  let drag: { at: number; from: number; max: number } | undefined
  let raf = 0
  let next = 0
  const pos = (e: PointerEvent) => (o.edge === 'bottom' ? e.clientY : e.clientX)
  const sign = o.edge === 'left' ? -1 : 1
  const vertical = o.edge !== 'bottom'
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    drag = { at: pos(e), from: o.size(), max: o.max() }
    next = drag.from
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* a synthetic event: the moves still come to the handle */
    }
    el.classList.add('lb-drag')
    document.documentElement.classList.add(vertical ? 'lb-resizing-x' : 'lb-resizing-y')
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }
  const move = (e: PointerEvent) => {
    if (!drag) return
    next = clampTo(drag.from + sign * (pos(e) - drag.at), o.min, drag.max)
    el.setAttribute('aria-valuenow', String(next))
    if (raf) return
    raf = requestAnimationFrame(() => {
      raf = 0
      o.apply(next)
    })
  }
  const up = () => {
    if (!drag) return
    const moved = next !== drag.from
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
  }
  const key = (e: KeyboardEvent) => {
    const step = (o.step ?? 16) * (e.shiftKey ? 4 : 1)
    const cur = o.size()
    let v: number
    if (o.edge === 'bottom' ? e.key === 'ArrowDown' : e.key === (o.edge === 'left' ? 'ArrowLeft' : 'ArrowRight')) v = cur + step
    else if (o.edge === 'bottom' ? e.key === 'ArrowUp' : e.key === (o.edge === 'left' ? 'ArrowRight' : 'ArrowLeft')) v = cur - step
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
  el.addEventListener('keydown', key)
  el.addEventListener('dblclick', reset)
  return () => {
    up()
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('keydown', key)
    el.removeEventListener('dblclick', reset)
  }
}
