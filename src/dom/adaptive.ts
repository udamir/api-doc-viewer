/**
 * Size classes of the shells (api-viewer-next#008).
 *
 * The viewer and the embed lay themselves out from their own width: their root is the CSS size container `av`
 * (`src/dom/styles.css`), queried at the three fixed widths below. CSS does the layout; JS needs the size class only
 * for behaviour (the compare layout drawn, the overlays, compact markup), and reads it through `watchFit`, one
 * `ResizeObserver` per shell. The widths here and in the stylesheets are kept equal by a test
 * (`test/unit/dom/adaptive-css.test.ts`): custom properties cannot be used in container query conditions.
 *
 * @internal
 */

/** the three widths (px) of the size classes: a shell narrower than a width is in that class */
export const BREAKPOINTS = { phone: 640, overlayLeft: 900, overlayRight: 1200 } as const

/** the size class of a shell at a width */
export interface Fit {
  width: number
  /** < 640: the bottom sheet, the compact changes bar, overview cards */
  phone: boolean
  /** < 900: the sidebar is a drawer, comparisons inline by default */
  overlayLeft: boolean
  /** < 1200: the right sidebar is a sheet, the compact bar is shown */
  overlayRight: boolean
}

export function fitOf(width: number): Fit {
  return {
    width,
    phone: width < BREAKPOINTS.phone,
    overlayLeft: width < BREAKPOINTS.overlayLeft,
    overlayRight: width < BREAKPOINTS.overlayRight,
  }
}

const sameClass = (a: Fit, b: Fit) => a.phone === b.phone && a.overlayLeft === b.overlayLeft && a.overlayRight === b.overlayRight

/** the content-box inline size of an observed element (what a container query compares) */
function widthOf(entry: ResizeObserverEntry): number {
  const box = entry.contentBoxSize as ReadonlyArray<ResizeObserverSize> | ResizeObserverSize | undefined
  const size = Array.isArray(box) ? box[0] : (box as ResizeObserverSize | undefined)
  return size && typeof size.inlineSize === 'number' ? size.inlineSize : entry.contentRect.width
}

/**
 * Watches the size class of `el`: `cb` on the first size and on every change of class (not of width). A width of 0
 * (the element hidden) is ignored, so the last class stays. Without a `ResizeObserver` it reports one desktop fit
 * (`width: Infinity`); the CSS still adapts. Returns the unwatch.
 */
export function watchFit(el: HTMLElement, cb: (fit: Fit) => void): () => void {
  let live = true
  if (typeof ResizeObserver !== 'function') {
    queueMicrotask(() => {
      if (live) cb(fitOf(Infinity))
    })
    return () => {
      live = false
    }
  }
  let last: Fit | undefined
  const ro = new ResizeObserver((entries) => {
    if (!live) return
    const entry = entries[entries.length - 1]
    if (!entry) return
    const width = widthOf(entry)
    if (!(width > 0)) return
    const fit = fitOf(width)
    if (last && sameClass(last, fit)) return
    last = fit
    cb(fit)
  })
  ro.observe(el)
  return () => {
    live = false
    ro.disconnect()
  }
}

export type MediaName = '(pointer: coarse)' | '(hover: none)'

/**
 * A user-preference media query: whether it matches now (`on`, live) and `cb` on every change. Without `matchMedia` it
 * never matches and never reports. Each watch asks `matchMedia` (a browser hands out the same live answer; a test's
 * stub is read as it is now).
 */
export function watchMedia(query: MediaName, cb: (on: boolean) => void): { readonly on: boolean; off(): void } {
  if (typeof matchMedia !== 'function') return { on: false, off() {} }
  const list = matchMedia(query)
  const listener = (e: MediaQueryListEvent) => cb(e.matches)
  list.addEventListener?.('change', listener)
  return {
    get on() {
      return list.matches
    },
    off() {
      list.removeEventListener?.('change', listener)
    },
  }
}

/** a px custom property of `el` (its computed value, e.g. `--av-tree-row-h: 44px`), else `fallback` */
export function cssPx(el: Element, name: string, fallback: number): number {
  if (typeof getComputedStyle !== 'function') return fallback
  const raw = getComputedStyle(el).getPropertyValue(name).trim()
  const m = /^(-?\d*\.?\d+)(px)?$/.exec(raw)
  if (!m) return fallback
  const n = Number(m[1])
  return Number.isFinite(n) ? n : fallback
}

/** a change path as drawn: a tooltip needs a hover, so where there is none (`(hover: none)`) it is drawn inline (D-20) */
export const shownPath = <T extends string>(chosen: T, hoverNone: boolean): T | 'inline' =>
  chosen === 'tooltip' && hoverNone ? 'inline' : chosen
