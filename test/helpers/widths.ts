// A ResizeObserver whose elements all have the width the test sets (api-viewer-next#008): observe reports it, `resize`
// reports a new one. `clientWidth` follows it. Undone by the functions pushed to `cleanups`.
import { vi } from 'vite-plus/test'

export function widths(initial: number, cleanups: (() => void)[]) {
  const live = new Set<{ cb: ResizeObserverCallback; el: Element }>()
  let w = initial
  const report = (cb: ResizeObserverCallback, el: Element) => {
    const box = { inlineSize: w, blockSize: 600 }
    cb(
      [
        {
          target: el,
          contentRect: { width: w, height: 600 } as DOMRectReadOnly,
          contentBoxSize: [box],
          borderBoxSize: [box],
          devicePixelContentBoxSize: [],
        } as unknown as ResizeObserverEntry,
      ],
      {} as ResizeObserver,
    )
  }
  class RO {
    private mine: { cb: ResizeObserverCallback; el: Element }[] = []
    constructor(private cb: ResizeObserverCallback) {}
    observe(el: Element) {
      const o = { cb: this.cb, el }
      this.mine.push(o)
      live.add(o)
      queueMicrotask(() => report(o.cb, el))
    }
    unobserve() {}
    disconnect() {
      for (const o of this.mine) live.delete(o)
    }
  }
  vi.stubGlobal('ResizeObserver', RO)
  const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => w })
  cleanups.push(() => {
    if (clientWidth) Object.defineProperty(HTMLElement.prototype, 'clientWidth', clientWidth)
    else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth
  })
  return {
    resize(next: number, only?: Element) {
      w = next
      for (const o of [...live]) if (!only || o.el === only) report(o.cb, o.el)
    },
  }
}
