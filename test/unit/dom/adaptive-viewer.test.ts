// The viewer across widths (api-viewer-next#008): a desktop viewer keeps the desktop DOM, also after it has been narrow.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { compared } from '../../helpers/word-diff-session'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** a ResizeObserver whose elements all have the width the test sets: observe reports it, `resize` reports a new one */
function widths(initial: number) {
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

const mount = () => {
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.append(el)
  return el
}
const makeSession = async () => {
  const s: Session = createSession(compared(), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const open = async (session: Session, o: { pane?: 'single' | 'stacked' }) => {
  const el = mount()
  const v: Viewer = createViewer(el, { routing: 'none', session, ...o })
  cleanups.push(() => v.destroy())
  await new Promise<void>((r) => v.on('ready', () => r()))
  if (o.pane === 'stacked') await until(() => !!el.querySelector('.av-stack-list .av-stk-h'))
  else {
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!el.querySelector('.av-lines .lb-pane > [data-k], .av-lines [data-k]'))
  }
  return { el, v }
}

const NARROW_ONLY = '.av-tb, .av-scrim, .av-sb-rail, .av-sheet-grab, .av-sheet-top, .av-cb-more'
const ADAPTIVE_CLASS = /^av-(left|right)-/
const classes = (el: Element) => [...el.classList].sort()
const paneAttrs = (el: Element) =>
  [...el.querySelectorAll('.av-body > *')].map((c) => [
    c.className,
    c.getAttribute('role'),
    c.getAttribute('aria-modal'),
    c.hasAttribute('inert'),
  ])

describe('T-13 the desktop DOM is unchanged', () => {
  it.each(['single', 'stacked'] as const)('t13 %s at 1300: none of the narrow parts', async (pane) => {
    widths(1300)
    const { el } = await open(await makeSession(), { pane })
    await new Promise((r) => setTimeout(r, 30))
    expect(el.querySelector(NARROW_ONLY)).toBeNull()
    // the dialog wrapper is built below 1200 only
    expect(el.querySelector('.av-dlg')).toBeNull()
    expect(classes(el).filter((c) => ADAPTIVE_CLASS.test(c))).toEqual([])
    expect(el.querySelector('[inert]')).toBeNull()
    expect(el.querySelector('.av-dlg, [aria-modal]')).toBeNull()
  })

  it('t13 the changes bar of a comparison is the non-compact markup at 1300', async () => {
    widths(1300)
    const { el } = await open(await makeSession(), { pane: 'single' })
    await until(() => !!el.querySelector('.av-cb'))
    expect(el.querySelector('.av-cb-more, .av-cb-opts')).toBeNull()
    expect(el.querySelector('.av-cb-seg [data-layout]')).not.toBeNull()
  })

  it('t13 after being narrow (drawer and sheet opened and closed) at 1300 again it equals a viewer that never was', async () => {
    const w = widths(1300)
    const s = await makeSession()
    const first = await open(s, { pane: 'single' })
    const second = await open(s, { pane: 'single' })
    await new Promise((r) => setTimeout(r, 30))
    w.resize(390, second.el)
    await new Promise((r) => setTimeout(r, 30))
    // the host's own header drives the overlays (the public API of D-32), where the build has it
    const api = second.v as unknown as Record<string, ((...a: unknown[]) => unknown) | undefined>
    api.openNav?.()
    api.closeOverlays?.()
    api.openPanel?.('examples')
    api.closeOverlays?.()
    w.resize(1100, second.el)
    await new Promise((r) => setTimeout(r, 30))
    w.resize(1300, second.el)
    await new Promise((r) => setTimeout(r, 30))

    expect(classes(second.el)).toEqual(classes(first.el))
    expect(paneAttrs(second.el)).toEqual(paneAttrs(first.el))
    expect(second.el.querySelector('[inert]')).toBeNull()
    for (const d of second.el.querySelectorAll('.av-dlg')) {
      expect(d.hasAttribute('role')).toBe(false)
      expect(d.hasAttribute('aria-modal')).toBe(false)
      expect(d.hasAttribute('inert')).toBe(false)
    }
    // the resize handles stay direct children of their aside
    for (const sel of ['.av-sb-resize', '.av-ex-resize']) {
      for (const h of second.el.querySelectorAll(sel)) expect(h.parentElement?.tagName).toBe('ASIDE')
      expect(second.el.querySelectorAll(sel).length).toBe(first.el.querySelectorAll(sel).length)
    }
    expect(classes(second.el).filter((c) => ADAPTIVE_CLASS.test(c))).toEqual([])
    // nothing modal is left behind
    expect(second.el.querySelector('[aria-modal]')).toBeNull()
  })
})
