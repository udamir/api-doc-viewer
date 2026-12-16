// The main shell at the widths of its size classes, for the overlay tests (api-viewer-next#008 Phase 3): a viewer on the
// pet store with examples, at a width the test sets (the ResizeObserver stub of widths.ts), the host-control API typed
// loosely (it does not exist before the phase is built), and the small event helpers the overlays are driven with.
import { EXAMPLES } from '../../docs/.vitepress/examples/examples'
import { createViewer, type Viewer, type ViewerOptions, type ViewerState } from '../../src/dom/viewer'
import { createSession, type Session } from '../../src/session/session'
import { frames, host } from './geometry'
import { widths } from './widths'

export const PET = 'GET /pets/{petId}'

export const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
/** the animation frames and timers a state change schedules (the focus trap focuses in a timer) */
export const tick = (n = 3) => frames(n).then(() => new Promise((r) => setTimeout(r, 25)))

/** what a host reads and calls on the viewer in Phase 3 (D-32): absent before it is built */
export interface HostApi {
  openNav(o?: { search?: boolean }): boolean
  openPanel(tab?: 'examples' | 'links' | 'history'): boolean
  closeOverlays(): boolean
  setCompactToolbar(on: boolean): void
}
export type NarrowViewer = Viewer & HostApi
export const overlayOf = (v: Viewer) => (v.state() as ViewerState & { overlay?: string }).overlay

export const keydown = (target: Element, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...init })
  target.dispatchEvent(e)
  return e
}

/** the pet store with examples (named examples on `GET /pets/{petId}`), as the session of a viewer */
export const petInput = () => EXAMPLES.find((x) => x.id === 'openapi-examples')!.after()
export async function petSession(cleanups: (() => void)[]): Promise<Session> {
  const s = createSession(await petInput(), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}

/** `getClientRects` for the focus trap's visibility check: happy-dom has no layout, so nothing would be "shown" */
function stubClientRects(cleanups: (() => void)[]) {
  const was = Element.prototype.getClientRects
  const one = { top: 0, left: 0, right: 100, bottom: 20, width: 100, height: 20, x: 0, y: 0, toJSON() {} }
  Element.prototype.getClientRects = function () {
    return [one] as unknown as DOMRectList
  }
  cleanups.push(() => {
    Element.prototype.getClientRects = was
  })
}

export interface NarrowOptions extends Partial<ViewerOptions> {
  /** the entry opened once loaded (default the pet operation; false: the overview stays) */
  entry?: string | false
  /** the element the viewer is mounted in (default: a host in the page; a test may give one in a shadow root) */
  mount?: () => HTMLElement
  /** a session shared with an earlier viewer */
  session?: Session
  /** options the build of this phase adds (hideCompactToolbar): passed through untyped */
  extra?: Record<string, unknown>
}

/** a viewer at `width`; `resize(w)` moves the shell to another width and waits for what follows */
export async function narrow(width: number, cleanups: (() => void)[], o: NarrowOptions = {}) {
  const { entry = PET, mount, session, extra, ...rest } = o
  // the page-wide viewer style (the sheet's tab picked, kept in localStorage) starts afresh in every test
  localStorage.clear()
  cleanups.push(() => localStorage.clear())
  const shared = widths(width, cleanups)
  stubClientRects(cleanups)
  const el = mount ? mount() : host()
  el.style.height = '600px'
  const s = session ?? (await petSession(cleanups))
  const v = createViewer(el, {
    routing: 'none',
    session: s,
    examples: 'sidebar',
    showLinks: true,
    ...rest,
    ...extra,
  } as ViewerOptions) as NarrowViewer
  cleanups.push(() => v.destroy())
  // one microtask, as the untyped `await v.ready` (undefined) gave before: the viewer's first load has started
  await Promise.resolve()
  if (entry) {
    v.navigate({ entry })
    await until(() => !!el.querySelector('.av-lines .lb-pane > [data-k], .av-lines [data-k]'))
    // the column's tabs (without Links and History: its one heading, no tab list)
    const one = rest.showLinks === false && !rest.history
    if (!rest.hideSidebar && rest.examples !== 'block')
      await until(() => !!el.querySelector(one ? '.av-expane .lb-xs-hd > span' : '.av-expane [role="tablist"]'))
  }
  await tick()
  const resize = async (w: number) => {
    shared.resize(w, el)
    await tick()
  }
  return { el, v, session: s, resize, reload: async () => void (await s.load(await petInput())) }
}

/** `getBoundingClientRect` of the body and of the examples column, for a drag of the bottom sheet (no layout in happy-dom) */
export function sheetGeometry(cleanups: (() => void)[], body = 400, peek = 88) {
  const own = Element.prototype.getBoundingClientRect
  const rect = (h: number) => ({ top: 0, left: 0, right: 390, bottom: h, width: 390, height: h, x: 0, y: 0, toJSON() {} }) as DOMRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.classList?.contains('av-body')) return rect(body)
    if (this.classList?.contains('av-expane')) {
      const root = this.closest('.av-root')
      return rect(
        root?.classList.contains('av-right-open') ? Math.round(body * 0.82) : root?.classList.contains('av-right-peek') ? peek : 0,
      )
    }
    return own.call(this)
  }
  cleanups.push(() => {
    Element.prototype.getBoundingClientRect = own
  })
  return { open: Math.round(body * 0.82), peek, mid: (Math.round(body * 0.82) + peek) / 2 }
}
