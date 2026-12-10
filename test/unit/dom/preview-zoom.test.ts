// The preview's zoom (`scroll: { mode: 'preview', zoom, width, zoomControls }`): the auto scale for short and long
// entries and on a resize, a fixed scale, fit, aggregation by severity below a device px per row, the miniature
// scrolling itself and the box dragged as a thumb, the zoom controls (buttons, Ctrl + wheel, keys), the precedence of
// the option over the page-wide style over the default, side-by-side columns and a stack's rows.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { EntryStack, type StackItem } from '../../../src/dom/stack'
import { type Minimap, sameBar, scrollOptions } from '../../../src/lines/minimap'
import {
  BG,
  fitScale,
  geometry,
  GUTTER,
  K,
  MAX_SCALE,
  MIN_BOX,
  paintRows,
  type PreviewRows,
  rowOf,
  scaleFor,
  scaleText,
  TILE,
  yOfBox,
  zoomOf,
} from '../../../src/lines/preview'
import { writeStyle, readStyle } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { frames, host, LINE, VIEWPORT } from '../../helpers/geometry'
import { palette, recorder } from '../../helpers/preview'

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

/** an entry of `n` fields (and its root) */
const fields = (n: number) => ['=_0 n:root | t:object', ...Array.from({ length: n }, (_, k) => `=_1 n:f${k} | t:string`)].join('\n')
const mm = (v: LinesView): Minimap => v.scroller!.minimap!
const settle = async (v: LinesView) => {
  await frames()
  v.scroller!.flush()
}

/** rows: line r changed with severity `sev(r)` (0 unchanged) */
function rows(n: number, sev: (r: number) => number, split = false): PreviewRows {
  return {
    version: 1,
    count: n,
    split,
    top: (r) => Math.max(0, Math.min(r, n)) * 20,
    at: (y) => Math.max(0, Math.min(n - 1, Math.floor(y / 20))),
    line: (r, out) => {
      const s = sev(r)
      out.kind = K.line
      out.indent = 2
      out.bg0 = s ? (split ? BG.missing : BG.add) : BG.none
      out.bg1 = s && split ? BG.add : BG.none
      out.sev = s
      out.inh = 0
      out.n = 0
    },
  }
}

describe('scale', () => {
  it('auto and fit: a short entry zoomed in up to MAX_SCALE, a long one fitted whole', () => {
    expect(fitScale(10, 600)).toBe(MAX_SCALE)
    expect(fitScale(1_000, 600)).toBeCloseTo(0.6)
    expect(scaleFor('auto', 10, 600)).toBe(MAX_SCALE)
    expect(scaleFor('auto', 300, 600)).toBe(2)
    expect(scaleFor('fit', 85_700, 700)).toBeCloseTo(700 / 85_700)
    expect(scaleFor(undefined, 50, 600)).toBe(MAX_SCALE)
  })

  it('a fixed zoom: that scale, never below the fit scale nor above MAX_SCALE', () => {
    expect(scaleFor(2, 1_000, 600)).toBe(2)
    expect(scaleFor(0.25, 1_000, 600)).toBeCloseTo(0.6)
    expect(scaleFor(12, 1_000, 600)).toBe(MAX_SCALE)
    // a short entry: the fit scale is MAX_SCALE already
    expect(scaleFor(2, 20, 600)).toBe(MAX_SCALE)
  })

  it('zoom values from options and attributes; the label', () => {
    expect(zoomOf('auto')).toBe('auto')
    expect(zoomOf('fit')).toBe('fit')
    expect(zoomOf('2')).toBe(2)
    expect(zoomOf('2.5px')).toBe(2.5)
    expect(zoomOf(4)).toBe(4)
    for (const bad of ['', 'big', '-1', 0, -2, null, undefined, Number.NaN]) expect(zoomOf(bad)).toBeUndefined()
    expect(scaleText(4.62)).toBe('4.6px')
    expect(scaleText(1 / 123)).toBe('1:123')
  })
})

describe('a lines view zooms its preview', () => {
  it('auto: a short entry fills up to 6 px per line, a long one is fitted whole (nothing to scroll in the bar)', async () => {
    const short = new LinesView(host(), parseLines(fields(20)), { view: 'docs' })
    const long = new LinesView(host(), parseLines(fields(2_000)), { view: 'docs' })
    await settle(short)
    await settle(long)
    expect(mm(short).zoom).toBe('auto')
    expect(mm(short).scale).toBe(MAX_SCALE)
    expect(mm(short).geometry!.content).toBe(21 * MAX_SCALE)
    expect(mm(long).scale).toBeCloseTo(VIEWPORT / 2_001)
    const g = mm(long).geometry!
    expect(g.content).toBeCloseTo(VIEWPORT)
    expect(g.scroll).toBe(0)
    // the box over the lines in view, at their scale
    expect(g.boxH).toBeCloseTo(Math.max(MIN_BOX, (VIEWPORT / LINE) * g.scale), 0)
    short.destroy()
    long.destroy()
  })

  it('auto follows a resized track at once, and lines that come and go once the position rests', async () => {
    const v = new LinesView(host(), parseLines(fields(299)), { view: 'docs' })
    await settle(v)
    const m = mm(v) as unknown as { trackH: number; position(y: number, view: number, total: number): void }
    expect(mm(v).scale).toBeCloseTo(2)
    // a track of 450 px
    m.trackH = 450
    m.position(v.scrollTop, VIEWPORT, v.scroller!.max + VIEWPORT)
    expect(mm(v).scale).toBeCloseTo(1.5)
    m.trackH = VIEWPORT
    m.position(v.scrollTop, VIEWPORT, v.scroller!.max + VIEWPORT)
    expect(mm(v).scale).toBeCloseTo(2)
    // the root closed: one line, zoomed in (the position has rested)
    v.collapseAll()
    await new Promise((r) => setTimeout(r, 300))
    await settle(v)
    expect(mm(v).scale).toBe(MAX_SCALE)
    v.destroy()
  })

  it('a fixed zoom: the miniature at its scale scrolls itself; the box drags like a thumb', async () => {
    const v = new LinesView(host(), parseLines(fields(999)), { view: 'docs', scroll: { mode: 'preview', zoom: 2, zoomControls: true } })
    await settle(v)
    expect(mm(v).zoom).toBe(2)
    expect(mm(v).scale).toBe(2)
    const g0 = mm(v).geometry!
    expect(g0.content).toBe(1_000 * 2)
    expect(g0.boxTop).toBe(0)
    const max = v.scroller!.max
    v.scrollTo({ px: max / 2 })
    v.scroller!.flush()
    const g = mm(v).geometry!
    // the box where a thumb would be, the miniature scrolled so the box covers the lines in view
    // (within a few px: the lines keep the one in view in place while they are drawn)
    expect(Math.abs(g.boxTop - (v.scrollTop / max) * (VIEWPORT - g.boxH))).toBeLessThan(3)
    expect(Math.abs(g.scroll + g.boxTop - rowOf(v.previewRows()!, v.scrollTop) * 2)).toBeLessThan(3)
    // a drag of the box by 60 px: as a scrollbar's thumb over the free track
    const bar = v.root.querySelector<HTMLElement>('.lb-mm')!
    const th = bar.querySelector<HTMLElement>('.lb-mm-th')!
    const at = g.boxTop + 2
    th.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: at, pointerId: 1, bubbles: true }))
    bar.dispatchEvent(new PointerEvent('pointermove', { clientY: at + 60, pointerId: 1, bubbles: true }))
    bar.dispatchEvent(new PointerEvent('pointerup', { clientY: at + 60, pointerId: 1, bubbles: true }))
    v.scroller!.flush()
    // the box follows the pointer; the position is the thumb's (within a few px: the scroll range follows the heights
    // measured while the lines are drawn)
    expect(Math.abs(mm(v).geometry!.boxTop - (g.boxTop + 60))).toBeLessThan(3)
    const now = v.scroller!.max
    expect(Math.abs(v.scrollTop - yOfBox(v.previewRows()!, g, g.boxTop + 60, now, VIEWPORT)) / now).toBeLessThan(0.01)
    v.destroy()
  })

  it('fit: the whole entry; its tiles span the content', async () => {
    const v = new LinesView(host(), parseLines(fields(5_000)), { view: 'docs', scroll: { mode: 'preview', zoom: 'fit' } })
    await settle(v)
    expect(mm(v).zoom).toBe('fit')
    expect(mm(v).scale).toBeCloseTo(VIEWPORT / 5_001)
    v.scrollTo({ px: v.scroller!.max })
    v.scroller!.flush()
    expect(mm(v).geometry!.scroll).toBe(0)
    expect(mm(v).geometry!.boxTop + mm(v).geometry!.boxH).toBeLessThanOrEqual(VIEWPORT + 0.01)
    const tiles = v.root.querySelectorAll<HTMLCanvasElement>('.lb-mm-pc')
    expect(tiles.length).toBe(Math.ceil(VIEWPORT / TILE))
    v.destroy()
  })
})

describe('painting', () => {
  it('below a device px per row: every pixel row the most severe change of its lines, the gutter marks it', () => {
    // 1,000 lines over 100 px: 10 per pixel row; non-breaking (3) everywhere at r % 5 === 1, breaking (1) at line 503
    const src = rows(1_000, (r) => (r === 503 ? 1 : r % 5 === 1 ? 3 : 0))
    const ctx = recorder()
    paintRows(ctx, src, 0, 1_000, 80, 1, palette(), 0.1)
    const at = (y: number, style: string) => ctx.rects.find((r) => r.y === y && r.style === style)
    // pixel row 50 holds lines 500–509: breaking wins over the non-breaking ones
    expect(at(50, 'sevbg1')).toBeDefined()
    expect(at(50, 'sevbg3')).toBeUndefined()
    expect(at(50, 'sev1')!.w).toBe(GUTTER)
    // its neighbours: non-breaking
    expect(at(49, 'sevbg3')).toBeDefined()
    expect(at(51, 'sev3')).toBeDefined()
    // 100 pixel rows, no more
    expect(Math.max(...ctx.rects.map((r) => r.y))).toBe(99)
  })

  it('aggregated side by side: the before and after columns keep their own sides', () => {
    const src = rows(400, (r) => (r < 200 ? 2 : 0), true)
    const ctx = recorder()
    paintRows(ctx, src, 0, 400, 81, 1, palette(), 0.25)
    const bgs = ctx.rects.filter((r) => r.y === 10 && r.style === 'sevbg2')
    // an added line: the after column only (the before side is missing)
    expect(bgs.length).toBe(1)
    expect(bgs[0]!.x).toBeGreaterThan(81 / 2)
    expect(ctx.rects.some((r) => r.y === 70 && r.style.startsWith('sevbg'))).toBe(false)
  })

  it('a device px per row or more: rows one by one at their scale, a lone change still 2 px in the gutter', () => {
    const src = rows(100, (r) => (r === 40 ? 4 : 0))
    const ctx = recorder()
    paintRows(ctx, src, 0, 100, 80, 2, palette(), 1)
    const g = ctx.rects.find((r) => r.style === 'sev4')!
    expect(g.y).toBe(80)
    expect(g.h).toBe(4)
    expect(ctx.rects.find((r) => r.style === 'add')!.h).toBe(2)
    // a fractional scale: rows on whole device px, one under another
    const c2 = recorder()
    paintRows(
      c2,
      rows(10, () => 6),
      0,
      10,
      80,
      1,
      palette(),
      4.6,
    )
    const ys = c2.rects.filter((r) => r.style === 'add').map((r) => [r.y, r.h])
    expect(ys[0]).toEqual([0, 5])
    for (let i = 1; i < ys.length; i++) expect(ys[i]![0]).toBe(ys[i - 1]![0]! + ys[i - 1]![1]!)
  })

  it('a tile starting inside an added subtree gives its inherited lines the parent severity', () => {
    const src: PreviewRows = {
      ...rows(50, () => 0),
      line: (r, out) => {
        out.kind = K.line
        out.indent = 0
        out.n = 0
        out.bg1 = 0
        out.bg0 = r >= 10 && r < 40 ? BG.add : 0
        out.sev = r === 10 ? 2 : 0
        out.inh = r > 10 && r < 40 ? 1 : 0
      },
    }
    const ctx = recorder()
    paintRows(ctx, src, 20, 30, 80, 1, palette(), 2)
    const gut = ctx.rects.filter((r) => r.x === 0 && r.w === GUTTER)
    expect(gut.length).toBe(10)
    expect(new Set(gut.map((r) => r.style))).toEqual(new Set(['sev2']))
  })
})

describe('zoom controls', () => {
  it('off by default; on with zoomControls: Auto, Fit, 2px, − and + over the bar; none on the standard bar', async () => {
    const v = new LinesView(host(), parseLines(fields(999)), { view: 'docs' })
    await settle(v)
    expect(v.root.querySelector('.lb-mm-preview')).not.toBeNull()
    expect(v.root.querySelector('.lb-mm-zc')).toBeNull()
    v.setScroll({ mode: 'preview', zoomControls: true })
    const zc = v.root.querySelector('.lb-mm-preview .lb-mm-zc')!
    expect(zc.getAttribute('aria-hidden')).toBe('true')
    expect([...zc.querySelectorAll<HTMLElement>('[data-z]')].map((b) => b.dataset.z)).toEqual(['auto', 'fit', '2', 'out', 'in'])
    expect(zc.querySelector('.lb-mm-zl')!.textContent).toBe(scaleText(VIEWPORT / 1_000))
    expect(zc.querySelector('[data-z="auto"]')!.classList.contains('lb-mm-zon')).toBe(true)
    v.setScroll({ mode: 'preview', zoomControls: false })
    expect(v.root.querySelector('.lb-mm-zc')).toBeNull()
    v.setScroll({ mode: 'standard', zoomControls: true })
    expect(v.root.querySelector('.lb-mm-zc')).toBeNull()
    v.destroy()
  })

  it('buttons zoom; the position and the ARIA values stay; the bar does not jump under a button', async () => {
    const v = new LinesView(host(), parseLines(fields(999)), { view: 'docs', scroll: { mode: 'preview', zoomControls: true } })
    await settle(v)
    v.scrollTo({ px: 4_000 })
    v.scroller!.flush()
    const bar = v.root.querySelector<HTMLElement>('.lb-mm')!
    const now = bar.getAttribute('aria-valuenow')
    const y = v.scrollTop
    const click = (z: string) => {
      const b = bar.querySelector<HTMLElement>(`[data-z="${z}"]`)!
      b.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: 590, bubbles: true, cancelable: true }))
      b.click()
      v.scroller!.flush()
    }
    click('2')
    expect(mm(v).zoom).toBe(2)
    expect(mm(v).scale).toBe(2)
    expect(bar.querySelector('[data-z="2"]')!.classList.contains('lb-mm-zon')).toBe(true)
    click('in')
    expect(mm(v).scale).toBeCloseTo(3.2)
    click('out')
    click('out')
    expect(mm(v).scale).toBeCloseTo(1.25)
    click('fit')
    expect(mm(v).zoom).toBe('fit')
    expect(mm(v).scale).toBeCloseTo(0.6)
    // zooming out below the fit scale is fit
    click('2')
    click('out')
    click('out')
    click('out')
    expect(mm(v).zoom).toBe('fit')
    click('auto')
    expect(mm(v).zoom).toBe('auto')
    expect(v.scrollTop).toBe(y)
    expect(bar.getAttribute('aria-valuenow')).toBe(now)
    v.destroy()
  })

  it('Ctrl, Alt or ⌘ with the wheel zooms; the plain wheel scrolls; the keys + − 0 zoom', async () => {
    const v = new LinesView(host(), parseLines(fields(999)), { view: 'docs', scroll: { mode: 'preview', zoom: 2, zoomControls: true } })
    await settle(v)
    const bar = v.root.querySelector<HTMLElement>('.lb-mm')!
    const wheel = (deltaY: number, mod: Partial<Record<'ctrlKey' | 'altKey' | 'metaKey', boolean>> = {}) => {
      const e = new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })
      for (const [k, val] of Object.entries(mod)) Object.defineProperty(e, k, { value: val })
      bar.dispatchEvent(e)
      v.scroller!.flush()
      return e
    }
    const e = wheel(-100, { ctrlKey: true })
    expect(e.defaultPrevented).toBe(true)
    expect(mm(v).scale).toBeCloseTo(2 * Math.pow(1.0025, 100))
    wheel(200, { altKey: true })
    expect(mm(v).scale).toBeCloseTo(2 * Math.pow(1.0025, -100))
    wheel(100, { metaKey: true })
    expect(mm(v).scale).toBeLessThan(2 * Math.pow(1.0025, -100))
    expect(v.scrollTop).toBe(0)
    wheel(300)
    await frames(30)
    expect(v.scrollTop).toBeGreaterThan(0)
    const key = (k: string) => bar.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    key('0')
    expect(mm(v).zoom).toBe('auto')
    key('+')
    expect(mm(v).scale).toBeCloseTo(0.6 * 1.6)
    key('-')
    expect(mm(v).zoom).toBe('fit')
    v.destroy()
  })

  it('without controls (the default), Ctrl + wheel is left to the browser and the keys only scroll', async () => {
    const v = new LinesView(host(), parseLines(fields(999)), { view: 'docs', scroll: 'preview' })
    await settle(v)
    const bar = v.root.querySelector<HTMLElement>('.lb-mm')!
    const e = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
    Object.defineProperty(e, 'ctrlKey', { value: true })
    bar.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(false)
    bar.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true, cancelable: true }))
    expect(mm(v).zoom).toBe('auto')
    v.destroy()
  })
})

describe('precedence: the option > the page-wide style > the default', () => {
  it('scrollOptions merges the zoom and width of a preview', () => {
    expect(scrollOptions(undefined, 'preview', { scrollZoom: 2, scrollWidth: 120 })).toEqual({ mode: 'preview', zoom: 2, width: 120 })
    expect(scrollOptions({ zoom: 'fit' }, 'preview', { scrollZoom: 2, scrollWidth: 120 })).toEqual({
      mode: 'preview',
      zoom: 'fit',
      width: 120,
    })
    expect(scrollOptions({ mode: 'preview', width: 90 }, 'standard', { scrollWidth: 120 })).toEqual({ mode: 'preview', width: 90 })
    // the style's preview parameters do not size a standard bar
    expect(scrollOptions('standard', 'preview', { scrollZoom: 2, scrollWidth: 120 })).toEqual({ mode: 'standard' })
    expect(scrollOptions(undefined, 'preview', { scroll: 'standard', scrollWidth: 120 })).toEqual({ mode: 'standard' })
    // a zoom or its controls changed: another bar
    expect(sameBar({ mode: 'preview' }, { mode: 'preview', zoom: 'auto' })).toBe(true)
    expect(sameBar({ mode: 'preview' }, { mode: 'preview', zoom: 2 })).toBe(false)
    expect(sameBar({ mode: 'preview' }, { mode: 'preview', zoomControls: true })).toBe(false)
    expect(sameBar({ mode: 'preview' }, { mode: 'preview', zoomControls: false })).toBe(true)
  })

  it('the style keeps a zoom other than auto and a width; undefined clears them', () => {
    writeStyle({ scrollZoom: 2, scrollWidth: 120 })
    expect(readStyle().scrollZoom).toBe(2)
    expect(readStyle().scrollWidth).toBe(120)
    writeStyle({ scrollZoom: 'auto', scrollWidth: undefined })
    const raw = JSON.parse(localStorage.getItem('avViewerStyle')!)
    expect('scrollZoom' in raw || 'scrollWidth' in raw).toBe(false)
    writeStyle({ scrollZoom: 'fit', scrollWidth: 4_000 })
    expect(readStyle().scrollZoom).toBe('fit')
    expect(readStyle().scrollWidth).toBe(400)
  })

  it('a lines view follows the style live, unless its option sets the parameter', async () => {
    const free = new LinesView(host(), parseLines(fields(999)), { view: 'docs' })
    const own = new LinesView(host(), parseLines(fields(999)), { view: 'docs', scroll: { zoom: 'fit', width: 64 } })
    await settle(free)
    await settle(own)
    expect(mm(free).zoom).toBe('auto')
    expect(mm(free).el.style.width).toBe('')
    writeStyle({ scrollZoom: 2, scrollWidth: 120 })
    await settle(free)
    expect(mm(free).zoom).toBe(2)
    expect(mm(free).el.style.width).toBe('120px')
    expect(mm(own).zoom).toBe('fit')
    expect(mm(own).el.style.width).toBe('64px')
    // a reader's zoom stays with the bar while the options and the style stay
    mm(free).setZoom(4)
    free.setScroll('style')
    expect(mm(free).zoom).toBe(4)
    writeStyle({ scrollZoom: undefined })
    await settle(free)
    expect(mm(free).zoom).toBe('auto')
    free.destroy()
    own.destroy()
  })
})

describe('a stack zooms its preview', () => {
  const entry = (i: number): EntryRef => ({
    id: 'op' + i,
    kind: 'operation',
    title: 'Operation ' + i,
    subtitle: '/things/' + i,
    pointer: '',
  })
  const lines = parseLines(['=_0 m:GET | n:/things', ...Array.from({ length: 30 }, (_, k) => `=_1 n:f${k} | t:string`)].join('\n'))

  it('auto: twelve closed entries at 6 px per bar; open entries fitted; a closed entry with changes marked in the gutter', async () => {
    const its: StackItem[] = Array.from({ length: 12 }, (_, i) => ({ e: entry(i) }))
    its[4]!.s = { status: 'changed', counts: [1, 0, 0, 0, 0, 0], changes: [] }
    const stack = new EntryStack(host(), {
      items: its,
      load: async () => lines,
      lines: () => ({ view: 'side-by-side' }),
      scroll: { mode: 'preview', zoom: 'auto' },
    })
    await frames()
    stack.scroller.flush()
    const m = stack.scroller.minimap!
    expect(m.scale).toBe(MAX_SCALE)
    const pr = (stack as unknown as { previewRows(): PreviewRows }).previewRows()
    expect(pr.split).toBe(true)
    const ctx = recorder()
    paintRows(ctx, pr, 0, pr.count, 80, 1, palette(), m.scale)
    expect(ctx.rects.find((r) => r.style === 'sev1')!.y).toBe(4 * MAX_SCALE)
    stack.destroy()
  })

  it('a fixed zoom on a stack: the geometry at that scale', async () => {
    const its: StackItem[] = Array.from({ length: 400 }, (_, i) => ({ e: entry(i) }))
    const stack = new EntryStack(host(), {
      items: its,
      load: async () => lines,
      lines: () => ({ view: 'inline' }),
      scroll: { mode: 'preview', zoom: 3 },
    })
    await frames()
    stack.scroller.flush()
    const g = stack.scroller.minimap!.geometry!
    expect(g.scale).toBe(3)
    expect(g.content).toBe(400 * 3)
    stack.scroller.scrollTo(stack.scroller.max)
    stack.scroller.flush()
    const end = stack.scroller.minimap!.geometry!
    expect(end.scroll).toBeCloseTo(400 * 3 - VIEWPORT)
    expect(end.boxTop + end.boxH).toBeCloseTo(VIEWPORT)
    stack.destroy()
  })
})

describe('geometry at any scale', () => {
  it('fits: from the top, the box inside the rows drawn; longer than the track: scrolls itself', () => {
    const src = rows(1_000, () => 0)
    const fit = geometry(src, 19_400, 600, 19_400, 600, 0.6)
    expect(fit.scroll).toBe(0)
    expect(fit.boxTop + fit.boxH).toBeCloseTo(600)
    const zoomed = geometry(src, 9_700, 600, 19_400, 600, 4)
    expect(zoomed.content).toBe(4_000)
    expect(zoomed.boxTop).toBeCloseTo((600 - zoomed.boxH) / 2)
    expect(zoomed.scroll + zoomed.boxTop).toBeCloseTo((9_700 / 20) * 4)
  })
})
