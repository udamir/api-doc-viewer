// The embed below 900 px (api-viewer-next#008 Phase 6, T-11; R-03, R-04; D-18). The embed has no compact bar, drawer or
// sheet: it adapts by its own width (watchFit on its host). Below 900 px the examples panel goes under the lines as a
// scroller of its own ('auto', 60vh at most) and the changes are drawn inline; side by side is drawn again from 900 px,
// or at 640-899 once `setLayout('side-by-side')` picked it. At 900 and wider the panel is as before ('fill').
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createEmbed, type Embed } from '../../../src/dom/embed'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { host } from '../../helpers/geometry'
import { tick, until } from '../../helpers/narrow'
import { widths } from '../../helpers/widths'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const POINTER = '#/paths/~1pets~1{petId}/get'

/** an embed of a comparison with its examples in a panel beside the lines, `layout: 'side-by-side'`, at `width` */
async function embedAt(width: number, extra: { layout?: 'inline' | 'side-by-side' } = {}) {
  const shared = widths(width, cleanups)
  const ex = EXAMPLES.find((x) => x.id === 'openapi-examples')!
  const [before, after] = [await ex.before!(), await ex.after()]
  const el = host()
  el.style.height = '600px'
  const e: Embed = createEmbed(el, {
    compare: { before, after, labels: ex.labels },
    worker: false,
    pointer: POINTER,
    mode: 'diff',
    examples: 'sidebar',
    layout: extra.layout ?? 'side-by-side',
  })
  cleanups.push(() => e.destroy())
  await until(() => !!el.querySelector('.av-embed-in .lb-pane > [data-k]') && !!el.querySelector('.av-expane > .lb-sc'))
  await tick()
  const resize = async (w: number) => {
    shared.resize(w, el)
    await tick()
  }
  return { el, e, resize }
}

/** the examples panel's scroller: 'auto' is the class `lb-sc-auto` and a max height on its root; 'fill' neither */
const panel = (el: HTMLElement) => {
  const sc = el.querySelector<HTMLElement>('.av-expane > .lb-sc')!
  return { auto: sc.classList.contains('lb-sc-auto'), max: sc.style.maxHeight }
}
const inline = (el: HTMLElement) => el.classList.contains('av-inline')

describe('T-11 the embed below 900 px', () => {
  for (const w of [768, 390]) {
    it(`t11 ${w}: the panel scroller is 'auto' with max 60vh, the lines inline`, async () => {
      const { el } = await embedAt(w)
      expect(panel(el)).toEqual({ auto: true, max: '60vh' })
      expect(inline(el)).toBe(true)
    })
  }

  for (const w of [1100, 1300]) {
    it(`t11 ${w}: the panel scroller fills, the lines side by side`, async () => {
      const { el } = await embedAt(w)
      expect(panel(el)).toEqual({ auto: false, max: '' })
      expect(inline(el)).toBe(false)
    })
  }

  it('t11 setLayout side-by-side at 768 counts as the pick (D-18): side by side at 768, inline again at 390', async () => {
    const { el, e, resize } = await embedAt(768)
    expect(inline(el)).toBe(true)
    e.setLayout('side-by-side')
    await tick()
    expect(inline(el)).toBe(false)
    expect(panel(el).auto).toBe(true)
    await resize(390)
    expect(inline(el)).toBe(true)
    await resize(1100)
    expect(inline(el)).toBe(false)
  })

  it("t11 setLayout('inline') at 768 is inline again; at 1300 the chosen layout is drawn", async () => {
    const { el, e, resize } = await embedAt(768)
    expect(inline(el)).toBe(true)
    e.setLayout('side-by-side')
    await tick()
    e.setLayout('inline')
    await tick()
    expect(inline(el)).toBe(true)
    await resize(1300)
    expect(inline(el)).toBe(true)
    e.setLayout('side-by-side')
    await tick()
    expect(inline(el)).toBe(false)
  })

  it('t11 a resize moves the panel in place: 1300 -> 768 -> 390 -> 1300 keep the entry, the panel and its scroller object', async () => {
    const { el, resize } = await embedAt(1300)
    const sc = el.querySelector('.av-expane > .lb-sc')
    // the lines view (its root); the pane's markup is redrawn when the layout drawn changes (D-26)
    const lines = el.querySelector('.av-embed-in .lb-root')
    for (const [w, auto] of [
      [768, true],
      [390, true],
      [1300, false],
    ] as const) {
      await resize(w)
      expect(panel(el).auto).toBe(auto)
      expect(inline(el)).toBe(w < 900)
      expect(el.querySelector('.av-expane > .lb-sc')).toBe(sc)
      expect(el.querySelector('.av-embed-in .lb-root')).toBe(lines)
    }
    expect(panel(el)).toEqual({ auto: false, max: '' })
  })

  it('t11 no bar, no overlay classes, no host-control methods at any width', async () => {
    for (const w of [1300, 768, 390]) {
      const { el, e } = await embedAt(w)
      expect(el.querySelector('.av-tb, .av-scrim, .av-dlg, .av-sheet-grab, .av-sheet-top, .av-sb-rail, [inert]')).toBeNull()
      expect([...el.classList].filter((c) => /^av-(left|right)-/.test(c))).toEqual([])
      for (const name of ['openNav', 'openPanel', 'closeOverlays', 'setCompactToolbar'])
        expect((e as unknown as Record<string, unknown>)[name]).toBeUndefined()
      cleanups.pop()?.()
    }
  })
})
