// happy-dom has no layout: the component's scroller gets a viewport of a fixed height (an 'auto' scroller: the height
// written on its root, up to its max height in px, a max in other units counting VIEWPORT), lines a fixed height (or
// one set per key), stack items a fixed bar height; every box reports its top at 0 (the views measure heights, not
// places).
export const VIEWPORT = 600
export const LINE = 28
export const BAR = 40

const rect = (top: number, height: number) =>
  ({ top, height, bottom: top + height, left: 0, right: 800, width: 800, x: 0, y: top, toJSON() {} }) as DOMRect

/** heights by line key that differ from LINE (a line that grew) */
export const lineHeights = new Map<string, number>()

/** the viewport's height: fixed, or an 'auto' scroller's root height up to its max height */
function viewportHeight(vp: HTMLElement): number {
  const sc = vp.parentElement
  if (!sc?.classList.contains('lb-sc-auto')) return VIEWPORT
  const h = parseFloat(sc.style.height) || 0
  const m = sc.style.maxHeight
  const max = !m || m === 'none' ? Infinity : m.endsWith('px') ? parseFloat(m) : VIEWPORT
  return Math.min(h, max)
}

let installed = false
function install() {
  if (installed) return
  installed = true
  const own = Element.prototype.getBoundingClientRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (!(this instanceof HTMLElement)) return own.call(this)
    if (this.dataset.k !== undefined) return rect(0, lineHeights.get(this.dataset.k.replace(/:sub$/, '')) ?? LINE)
    if (this.classList.contains('lb-vp')) return rect(0, viewportHeight(this))
    if (this.classList.contains('av-stk-w')) return rect(0, BAR)
    return rect(0, 0)
  }
  const ch = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('lb-vp')) return viewportHeight(this)
      if (this.classList.contains('lb-mm')) return VIEWPORT
      if (this.classList.contains('lb-sc-auto')) return viewportHeight(this.firstElementChild as HTMLElement)
      return ch?.get?.call(this) ?? 0
    },
  })
  const cw = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('lb-mm')) return 12
      return cw?.get?.call(this) ?? 0
    },
  })
}

/** a host in the page for a component that scrolls itself (its viewport is VIEWPORT px tall) */
export function host(): HTMLElement {
  install()
  const el = document.createElement('div')
  document.body.append(el)
  return el
}

/** wait for the animation frames a scroll or a toggle schedules */
export const frames = (n = 3) =>
  new Promise<void>((r) => {
    const step = (k: number) => (k ? requestAnimationFrame(() => step(k - 1)) : r())
    step(n)
  })

/** a wheel event (pixel deltas unless `mode`) */
export const wheel = (deltaY: number, o: { deltaX?: number; mode?: number; shift?: boolean } = {}) => {
  const e = new WheelEvent('wheel', { deltaY, deltaX: o.deltaX ?? 0, deltaMode: o.mode ?? 0, bubbles: true, cancelable: true })
  // happy-dom's WheelEvent has no modifier keys
  Object.defineProperty(e, 'shiftKey', { value: !!o.shift })
  return e
}

export const key = (k: string, o: { shift?: boolean } = {}) =>
  new KeyboardEvent('keydown', { key: k, shiftKey: !!o.shift, bubbles: true, cancelable: true })
