import type { HeightIndex } from '../core/heights'
import type { ScrollOption } from '../lines/minimap'
import { Scroller } from '../lines/scroller'

interface VirtualListOptions {
  /** the box the list fills (it gives the list its height); the list scrolls itself */
  host: HTMLElement
  heights: () => HeightIndex
  count: () => number
  keyOf: (i: number) => string
  /** patch the element for row i (called when the row enters the window or after refresh()) */
  render: (el: HTMLElement, i: number) => void
  /** rows whose height depends on content are measured after render */
  isVariable?: (i: number) => boolean
  onMeasured?: (i: number, h: number) => void
  /** called after each window update (minimap frame, sticky header) */
  onWindow?: (first: number, last: number) => void
  overscanPx?: number
  className?: string
  /** the scrollbar shows only while the pointer is over the list (a sidebar) */
  barOnHover?: boolean
  /** aria-label of the list's viewport */
  label?: string
  /** the scrollbar (default: a thin 'standard' bar without ticks) */
  scroll?: ScrollOption
  /** the scroller's keys (arrows, pages, Home / End) while the focus is in its viewport (default true) */
  keys?: boolean
}

/**
 * The editor-style viewport (docs/architecture/04 option C) on the component's own scroller: the rows of the visible
 * window (plus overscan) in the scroller's layer, placed at the first row's offset in the frame that shows the
 * position. Row elements are recycled by key; positions come from the Fenwick height index, never from the DOM.
 */
export class VirtualList {
  readonly sc: Scroller
  /** the element holding the rows */
  readonly stack: HTMLDivElement
  private byKey = new Map<string, HTMLElement>()
  private pool: HTMLElement[] = []
  private gen = 0
  private first = 0
  private last = -1

  constructor(private o: VirtualListOptions) {
    this.sc = new Scroller(
      o.host,
      { height: () => o.heights().total, draw: (top, view) => this.draw(top, view) },
      {
        scroll: o.scroll ?? { mode: 'standard', markers: false },
        label: o.label,
        className: o.barOnHover ? 'lb-sc-list lb-sc-hover' : 'lb-sc-list',
        disableKeys: o.keys === false,
      },
    )
    this.stack = this.sc.layer
    this.stack.classList.add('av-stack')
    if (o.className) this.stack.classList.add(...o.className.split(/\s+/).filter(Boolean))
  }

  /** rows changed: re-patch every row in the window */
  refresh(): void {
    this.gen++
    this.sc.flush()
  }

  get window(): [number, number] {
    return [this.first, this.last]
  }

  /** the rows count or heights changed: drawn in this frame */
  update(): void {
    this.sc.flush()
  }

  private draw(top: number, view: number): number {
    const h = this.o.heights()
    const n = this.o.count()
    const over = this.o.overscanPx ?? Math.max(400, view)
    if (!n) {
      for (const el of this.byKey.values()) el.remove()
      this.byKey.clear()
      this.first = 0
      this.last = -1
      this.o.onWindow?.(0, -1)
      return top
    }
    const first = h.indexAt(Math.max(0, top - over))
    let last = h.indexAt(top + view + over)
    if (last < first) last = first
    this.first = first
    this.last = last

    const keep = new Map<string, HTMLElement>()
    let prev: HTMLElement | null = null
    for (let i = first; i <= last; i++) {
      const key = this.o.keyOf(i)
      let el = this.byKey.get(key)
      if (el) this.byKey.delete(key)
      else el = this.pool.pop() ?? document.createElement('div')
      if (el.dataset.key !== key || (el as unknown as { __gen: number }).__gen !== this.gen || el.dataset.i !== String(i)) {
        el.dataset.key = key
        el.dataset.i = String(i)
        ;(el as unknown as { __gen: number }).__gen = this.gen
        this.o.render(el, i)
      }
      const next: ChildNode | null = prev ? prev.nextSibling : this.stack.firstChild
      if (next !== el) this.stack.insertBefore(el, next)
      keep.set(key, el)
      prev = el
    }
    for (const el of this.byKey.values()) {
      el.remove()
      if (this.pool.length < 200) this.pool.push(el)
    }
    this.byKey = keep

    // measure content-sized rows; the row at the top stays in place when a row above it changes height
    if (this.o.isVariable && this.o.onMeasured) {
      let shift = 0
      for (let i = first; i <= last; i++) {
        if (!this.o.isVariable(i)) continue
        const el = this.byKey.get(this.o.keyOf(i))
        if (!el) continue
        const mh = el.offsetHeight
        const old = h.heightOf(i)
        if (mh && Math.abs(mh - old) > 0.5) {
          if (h.offsetOf(i) + old <= top) shift += mh - old
          this.o.onMeasured(i, mh)
        }
      }
      top += shift
    }
    this.stack.style.transform = `translateY(${h.offsetOf(first) - top}px)`
    this.o.onWindow?.(first, last)
    return top
  }

  elementOf(i: number): HTMLElement | undefined {
    return this.byKey.get(this.o.keyOf(i))
  }

  scrollToIndex(i: number, align: 'center' | 'start' | 'nearest' = 'center', smooth = false): void {
    const h = this.o.heights()
    const y = h.offsetOf(i)
    const rh = h.heightOf(i)
    if (align === 'start') this.sc.scrollTo(y - 40, { smooth })
    else if (align === 'center') this.sc.reveal(y, y + rh, 'center', { smooth })
    else this.sc.reveal(y - 40, y + rh, 'nearest', { smooth })
    this.sc.flush()
  }

  domCount(): number {
    return this.stack.getElementsByTagName('*').length
  }

  destroy(): void {
    this.sc.destroy()
  }
}
