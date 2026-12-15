// The viewer across widths (api-viewer-next#008): a desktop viewer keeps the desktop DOM, also after it has been narrow.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { compared } from '../../helpers/word-diff-session'
import { frames, host } from '../../helpers/geometry'
import { widths as sharedWidths } from '../../helpers/widths'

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

const widths = (initial: number) => sharedWidths(initial, cleanups)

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

// ---------------------------------------------------------------------------------------------------- T-09, T-10

/** a long operation: sixty properties, every third an object with two fields (rows to scroll and to open); v2 changes some */
const big = (v2: boolean) => {
  const properties: Record<string, unknown> = {}
  for (let i = 0; i < 60; i++) {
    properties[`p${String(i).padStart(2, '0')}`] =
      i % 3 === 0
        ? { type: 'object', properties: { a: { type: 'string' }, b: { type: v2 && i % 6 === 0 ? 'integer' : 'string' } } }
        : { type: v2 && i % 5 === 0 ? 'integer' : 'string', description: `field ${i}` }
  }
  return {
    openapi: '3.1.0',
    info: { title: 'Big', version: v2 ? '2' : '1' },
    paths: {
      '/pets': {
        get: {
          summary: 'List pets',
          responses: { '200': { description: 'ok', content: { 'application/json': { schema: { type: 'object', properties } } } } },
        },
      },
    },
  }
}
const bigSession = async () => {
  const s = createSession({ before: { document: big(false) }, after: { document: big(true) } }, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const tick = (n = 4) => frames(n).then(() => new Promise((r) => setTimeout(r, 20)))
const scrollerOf = (el: Element) =>
  (el.querySelector('.av-lines .lb-vp') as unknown as { __scroller: { y: number; scrollTo(y: number): void; flush(): void } } | null)
    ?.__scroller
/**
 * the line at the top of the view (the reading line): the first line drawn is not it, since the lines drawn above
 * the view (a margin) depend on how the window was painted (step by step while scrolling, or whole after a redraw)
 */
type Drawn = {
  proj?: { lineAt(y: number): number; keyOf(i: number): string; visible: ArrayLike<number> }
  drawnTop: number
  chromeTop: number
}
const topKey = (v: Viewer) => {
  const lv = v.controller.lines as unknown as Drawn | undefined
  const p = lv?.proj
  if (!lv || !p) return undefined
  return p.keyOf(p.visible[p.lineAt(Math.max(0, lv.drawnTop - lv.chromeTop))]!)
}
const openKeys = (el: Element) =>
  [...el.querySelectorAll<HTMLElement>('.av-lines [data-act="toggle"][aria-expanded="true"]')].map((e) => e.dataset.key!).sort()

/** a viewer in a host the geometry helper gives lines to (its viewport is 600 px tall) */
async function openBig(w: number) {
  const el = host()
  el.style.height = '600px'
  const shared = widths(w)
  const v: Viewer = createViewer(el, { routing: 'none', session: await bigSession(), mode: 'diff', layout: 'side-by-side' })
  cleanups.push(() => v.destroy())
  await new Promise<void>((r) => v.on('ready', () => r()))
  v.navigate({ entry: 'GET /pets', mode: 'diff' })
  await until(() => !!el.querySelector('.av-lines [data-k]') && !!scrollerOf(el))
  await tick()
  return { el, v, resize: shared.resize }
}

describe('T-09 the place across widths (AC-2)', () => {
  it('t09 1300 -> 768 -> 1024 -> 390 -> 1300: the same entry, mode, opened rows, top line and lines view; the applied layout follows', async () => {
    const { el, v, resize } = await openBig(1300)
    const applied = () => (v.state() as unknown as { appliedLayout: string }).appliedLayout
    expect(applied()).toBe('side-by-side')
    // scrolled, then two rows opened in view
    scrollerOf(el)!.scrollTo(1000)
    scrollerOf(el)!.flush()
    await tick()
    for (const t of [...el.querySelectorAll<HTMLElement>('.av-lines [data-act="toggle"][aria-expanded="false"]')].slice(0, 2)) t.click()
    await tick()
    const rows = openKeys(el)
    const top = topKey(v)
    const vp = el.querySelector('.av-lines .lb-vp')
    const scroller = scrollerOf(el)
    expect(rows.length).toBeGreaterThanOrEqual(2)
    expect(scroller!.y).toBeGreaterThan(0)

    const expected = ['inline', 'side-by-side', 'inline', 'side-by-side']
    for (const [i, width] of [768, 1024, 390, 1300].entries()) {
      resize(width, el)
      await tick()
      expect(v.state().entry).toBe('GET /pets')
      expect(v.state().mode).toBe('diff')
      expect(applied(), `applied at ${width}`).toBe(expected[i])
      expect(openKeys(el), `opened rows at ${width}`).toEqual(rows)
      expect(topKey(v), `top line at ${width}`).toBe(top)
      expect(scrollerOf(el)!.y, `scrolled at ${width}`).toBeGreaterThan(0)
      // nothing was recreated: the same view and scroller
      expect(el.querySelector('.av-lines .lb-vp')).toBe(vp)
      expect(scrollerOf(el)).toBe(scroller)
    }
    expect(v.state().layout).toBe('side-by-side')
  })
})

/** a matchMedia whose `(pointer: coarse)` the test flips (one shared list per query, as `watchMedia` keeps) */
function coarse(on: boolean) {
  const lists = new Map<string, { matches: boolean; fire(): void } & Record<string, unknown>>()
  vi.stubGlobal('matchMedia', (q: string) => {
    let l = lists.get(q)
    if (!l) {
      const cbs = new Set<(e: { matches: boolean }) => void>()
      const made = {
        media: q,
        matches: q === '(pointer: coarse)' ? on : false,
        addEventListener: (_: string, cb: (e: { matches: boolean }) => void) => cbs.add(cb),
        removeEventListener: (_: string, cb: (e: { matches: boolean }) => void) => cbs.delete(cb),
        fire() {
          for (const cb of [...cbs]) cb({ matches: made.matches })
        },
      }
      l = made
      lists.set(q, l)
    }
    return l
  })
  return {
    set(next: boolean) {
      const l = lists.get('(pointer: coarse)')
      if (l) {
        l.matches = next
        l.fire()
      }
    },
  }
}

describe('T-10 the minimap is off where there is no room', () => {
  // `watchMedia` keeps one list per query for the page: a fresh module graph per case reads this case's matchMedia
  const load = async () => {
    vi.resetModules()
    return import('../../../src/dom/viewer')
  }
  const mm = (el: Element) => el.querySelector('.av-lines .lb-mm')
  const modeOf = (el: Element) =>
    mm(el)?.classList.contains('lb-mm-preview') ? 'preview' : mm(el)?.classList.contains('lb-mm-standard') ? 'standard' : 'none'

  async function make(width: number, isCoarse: boolean) {
    const media = coarse(isCoarse)
    const el = host()
    el.style.height = '600px'
    const shared = widths(width)
    const { createViewer: create } = await load()
    const v = create(el, { routing: 'none', session: await bigSession(), mode: 'diff', scroll: 'preview' })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    v.navigate({ entry: 'GET /pets', mode: 'diff' })
    await until(() => !!mm(el))
    await tick()
    return { el, v, media, resize: shared.resize }
  }

  it('t10 1300 fine: preview', async () => {
    const { el, v } = await make(1300, false)
    expect(modeOf(el)).toBe('preview')
    expect(v.state().scroll).toBe('preview')
  })

  it('t10 768: the panes draw the standard bar, the state still says preview; wide again: preview', async () => {
    const { el, v, resize } = await make(768, false)
    expect(modeOf(el)).toBe('standard')
    expect(v.state().scroll).toBe('preview')
    resize(1300, el)
    await tick()
    expect(modeOf(el)).toBe('preview')
    resize(390, el)
    await tick()
    expect(modeOf(el)).toBe('standard')
    expect(v.state().scroll).toBe('preview')
  })

  it('t10 a coarse pointer at 1300: standard; it changes to fine: preview', async () => {
    const { el, v, media } = await make(1300, true)
    expect(modeOf(el)).toBe('standard')
    expect(v.state().scroll).toBe('preview')
    media.set(false)
    await tick()
    expect(modeOf(el)).toBe('preview')
    media.set(true)
    await tick()
    expect(modeOf(el)).toBe('standard')
  })
  it('t10 the stacked pane: its stack draws the standard bar at 768, the preview at 1300', async () => {
    coarse(false)
    const el = host()
    el.style.height = '600px'
    const shared = widths(768)
    const { createViewer: create } = await load()
    const v = create(el, { routing: 'none', session: await bigSession(), mode: 'diff', scroll: 'preview', pane: 'stacked' })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    const stackMm = () => el.querySelector('.av-stackpane .lb-mm')
    await until(() => !!stackMm())
    await tick()
    const mode = () =>
      stackMm()?.classList.contains('lb-mm-preview') ? 'preview' : stackMm()?.classList.contains('lb-mm-standard') ? 'standard' : 'none'
    expect(mode()).toBe('standard')
    expect(v.state().scroll).toBe('preview')
    shared.resize(1300, el)
    await tick()
    expect(mode()).toBe('preview')
    shared.resize(390, el)
    await tick()
    expect(mode()).toBe('standard')
  })
})
