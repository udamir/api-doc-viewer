// Size classes of the shells (api-viewer-next#008): `fitOf` by the fixed widths 640 / 900 / 1200 and `watchFit`, one
// ResizeObserver per shell that reports changes of class, not of width.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { BREAKPOINTS, fitOf, watchFit, type Fit } from '../../../src/dom/adaptive'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

/** a ResizeObserver that reports what the test fires */
function stubObserver() {
  const live = new Set<{ cb: ResizeObserverCallback; el: Element }>()
  const state = { disconnects: 0 }
  class RO {
    private mine: { cb: ResizeObserverCallback; el: Element }[] = []
    constructor(private cb: ResizeObserverCallback) {}
    observe(el: Element) {
      const o = { cb: this.cb, el }
      this.mine.push(o)
      live.add(o)
    }
    unobserve(el: Element) {
      for (const o of this.mine.filter((m) => m.el === el)) live.delete(o)
    }
    disconnect() {
      state.disconnects++
      for (const o of this.mine) live.delete(o)
      this.mine = []
    }
  }
  vi.stubGlobal('ResizeObserver', RO)
  const fire = (el: HTMLElement, width: number) => {
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: width })
    el.getBoundingClientRect = () =>
      ({ width, height: 100, top: 0, left: 0, right: width, bottom: 100, x: 0, y: 0, toJSON() {} }) as DOMRect
    for (const o of [...live].filter((l) => l.el === el)) {
      const box = { inlineSize: width, blockSize: 100 }
      o.cb(
        [
          {
            target: el,
            contentRect: { width, height: 100 } as DOMRectReadOnly,
            contentBoxSize: [box],
            borderBoxSize: [box],
            devicePixelContentBoxSize: [],
          } as unknown as ResizeObserverEntry,
        ],
        {} as ResizeObserver,
      )
    }
  }
  return { fire, state, live }
}

describe('T-01 fitOf', () => {
  it('t01 the breakpoints are 640, 900 and 1200', () => {
    expect(BREAKPOINTS).toEqual({ phone: 640, overlayLeft: 900, overlayRight: 1200 })
  })

  it.each([
    [0, true, true, true],
    [319, true, true, true],
    [320, true, true, true],
    [639, true, true, true],
    [640, false, true, true],
    [899, false, true, true],
    [900, false, false, true],
    [1199, false, false, true],
    [1200, false, false, false],
    [1440, false, false, false],
  ])('t01 width %i: phone %s, overlayLeft %s, overlayRight %s', (width, phone, overlayLeft, overlayRight) => {
    expect(fitOf(width)).toEqual({ width, phone, overlayLeft, overlayRight })
  })
})

describe('T-01 watchFit', () => {
  it('t01 reports the first size and every change of class, not of width; a width of 0 is ignored', () => {
    const ro = stubObserver()
    const el = document.createElement('div')
    document.body.append(el)
    const seen: Fit[] = []
    watchFit(el, (f) => seen.push(f))
    for (const w of [1300, 1250, 1100, 0, 700]) ro.fire(el, w)
    expect(seen.map((f) => f.width)).toEqual([1300, 1100, 700])
    expect(seen.map((f) => [f.phone, f.overlayLeft, f.overlayRight])).toEqual([
      [false, false, false],
      [false, false, true],
      [false, true, true],
    ])
  })

  it('t01 a width of 0 first is no size at all', () => {
    const ro = stubObserver()
    const el = document.createElement('div')
    const seen: Fit[] = []
    watchFit(el, (f) => seen.push(f))
    ro.fire(el, 0)
    expect(seen).toEqual([])
    ro.fire(el, 390)
    expect(seen.map((f) => f.width)).toEqual([390])
  })

  it('t01 without a ResizeObserver there is one desktop fit', async () => {
    vi.stubGlobal('ResizeObserver', undefined)
    const el = document.createElement('div')
    const seen: Fit[] = []
    watchFit(el, (f) => seen.push(f))
    await new Promise((r) => setTimeout(r, 0))
    expect(seen).toEqual([{ width: Infinity, phone: false, overlayLeft: false, overlayRight: false }])
  })

  it('t01 the unwatch disconnects and silences the callback', () => {
    const ro = stubObserver()
    const el = document.createElement('div')
    const seen: Fit[] = []
    const off = watchFit(el, (f) => seen.push(f))
    ro.fire(el, 1300)
    off()
    expect(ro.state.disconnects).toBe(1)
    expect(ro.live.size).toBe(0)
    ro.fire(el, 390)
    expect(seen.map((f) => f.width)).toEqual([1300])
  })
})
