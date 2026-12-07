// A plain scrollbar (the lines' 'standard' bar, a sidebar's, a list's, a static pane's) shows only while the content is
// taller than its view: hidden (no thumb, no track, no room, out of the tab order) when it fits, shown again in the
// frame the content outgrows the view, hidden when it fits again. The lines' preview miniature always shows. No
// jitter: a bar that changes the content's height by its own width does not flip back.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createSidebar } from '../../../src/dom/sidebar'
import { VirtualList } from '../../../src/dom/virtual-list'
import { HeightIndex } from '../../../src/core/heights'
import type { Minimap } from '../../../src/lines/minimap'
import { Scroller, StaticScroller } from '../../../src/lines/scroller'
import { LinesView } from '../../../src/lines/view'
import { createSession } from '../../../src/session/session'
import { parseLines } from '../../helpers/dsl'
import { frames, host, LINE, VIEWPORT } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

/** the bar hidden as the CSS hides it: class and state agree */
const hidden = (mm: Minimap) => {
  expect(mm.el.classList.contains('lb-mm-none')).toBe(mm.hidden)
  return mm.hidden
}

/** a docs tree: a root with `n` children (closed: one line) */
const tree = (n: number) => ['=_0 n:root | t:object', ...Array.from({ length: n }, (_, i) => `=_1 n:p${i} | t:string`)].join('\n')

describe('a standard bar', () => {
  it('hides when the content fits, shows in the frame it outgrows the view, hides when it fits again', () => {
    let h = 300
    const sc = new Scroller(host(), { height: () => h, draw: (t) => t }, { scroll: 'standard' })
    sc.flush()
    const mm = sc.minimap!
    expect(hidden(mm)).toBe(true)
    h = VIEWPORT + 1
    sc.flush()
    expect(hidden(mm)).toBe(false)
    expect(mm.el.getAttribute('aria-valuemax')).toBe('1')
    h = VIEWPORT
    sc.flush()
    expect(hidden(mm)).toBe(true)
    sc.destroy()
  })

  it('a focused bar that hides gives the focus to its viewport', () => {
    let h = 5_000
    const sc = new Scroller(host(), { height: () => h, draw: (t) => t }, { scroll: 'standard' })
    sc.flush()
    sc.minimap!.el.focus()
    expect(document.activeElement).toBe(sc.minimap!.el)
    h = 100
    sc.flush()
    expect(sc.minimap!.hidden).toBe(true)
    expect(document.activeElement).toBe(sc.viewport)
    sc.destroy()
  })

  it('no jitter: content taller by the bar it shows keeps its state (a hysteresis of the bar width)', () => {
    let base = 590
    let toggles = 0
    const bar: { mm?: Minimap } = {}
    let was: boolean | undefined
    // as wrapped lines: 20 px taller while the bar narrows the content
    const sc = new Scroller(host(), { height: () => base + (bar.mm && !bar.mm.hidden ? 20 : 0), draw: (t) => t }, { scroll: 'standard' })
    const mm = (bar.mm = sc.minimap!)
    const count = () => {
      if (was !== undefined && was !== mm.hidden) toggles++
      was = mm.hidden
    }
    // shown (610 px > 600) keeps showing; then it fits wider (590 px): hidden and stays hidden
    for (let i = 0; i < 5; i++) {
      sc.flush()
      count()
    }
    expect(mm.hidden).toBe(false)
    expect(toggles).toBe(0)
    base = 570
    for (let i = 0; i < 5; i++) {
      sc.flush()
      count()
    }
    expect(mm.hidden).toBe(true)
    expect(toggles).toBe(1)
    // between the two (it would fit only without the bar): the state it has
    base = 590
    for (let i = 0; i < 5; i++) {
      sc.flush()
      count()
    }
    expect(mm.hidden).toBe(true)
    expect(toggles).toBe(1)
    sc.destroy()
  })

  it('a static pane (examples, overview) hides its bar while its content fits', async () => {
    const sp = new StaticScroller(host(), { label: 'Examples' })
    Object.defineProperty(sp.el, 'offsetHeight', { configurable: true, get: () => 200 })
    sp.changed()
    sp.sc.flush()
    expect(hidden(sp.sc.minimap!)).toBe(true)
    Object.defineProperty(sp.el, 'offsetHeight', { configurable: true, get: () => 2_000 })
    sp.changed()
    sp.sc.flush()
    expect(hidden(sp.sc.minimap!)).toBe(false)
    sp.destroy()
  })
})

describe('the lines', () => {
  it("'standard': hidden for a short entry, shown when it is expanded past the view, hidden when collapsed", async () => {
    const n = Math.ceil(VIEWPORT / LINE) + 5
    const v = new LinesView(host(), parseLines(tree(n)), { view: 'docs', scroll: 'standard' })
    await frames()
    v.collapseAll()
    await frames()
    const mm = v.scroller!.minimap!
    expect(mm.mode).toBe('standard')
    expect(hidden(mm)).toBe(true)
    v.expandAll()
    await frames()
    expect(hidden(mm)).toBe(false)
    v.collapseAll()
    await frames()
    expect(hidden(mm)).toBe(true)
    v.destroy()
  })

  it("'preview': the miniature shows for a short entry too (the auto zoom fills the bar)", async () => {
    const v = new LinesView(host(), parseLines(tree(2)), { view: 'docs', scroll: 'preview' })
    await frames()
    v.scroller!.flush()
    const mm = v.scroller!.minimap!
    expect(mm.mode).toBe('preview')
    expect(mm.hidden).toBe(false)
    expect(mm.scale).toBeGreaterThan(0)
    v.destroy()
  })
})

describe('lists', () => {
  it('a virtual list hides its bar while its rows fit, shows it when rows are added, hides it when they go', () => {
    let n = 5
    let heights = new HeightIndex()
    const rebuild = () => (heights = new HeightIndex()).build(new Array(n).fill(30))
    rebuild()
    const list = new VirtualList({
      host: host(),
      heights: () => heights,
      count: () => n,
      keyOf: (i) => String(i),
      render: (r, i) => {
        r.textContent = String(i)
      },
    })
    list.update()
    const mm = list.sc.minimap!
    expect(hidden(mm)).toBe(true)
    n = 50
    rebuild()
    list.update()
    expect(hidden(mm)).toBe(false)
    n = 20
    rebuild()
    list.update()
    expect(hidden(mm)).toBe(true)
    list.destroy()
  })

  it('a sidebar hides its bar while its outline fits and shows it for a long outline', async () => {
    const doc = (paths: number) => ({
      openapi: '3.1.0',
      info: { title: 'T', version: '1' },
      paths: Object.fromEntries(Array.from({ length: paths }, (_, i) => [`/p${i}`, { get: { summary: `Op ${i}` } }])),
    })
    for (const [paths, want] of [
      [2, true],
      [80, false],
    ] as const) {
      const s = createSession({ document: doc(paths) }, { worker: false })
      await s.whenReady()
      const el = host()
      el.style.height = VIEWPORT + 'px'
      const sb = createSidebar(el, { session: s })
      await frames(4)
      const vp = el.querySelector<HTMLElement>('.lb-sc-list > .lb-vp')!
      const sc = (vp as unknown as { __scroller: Scroller }).__scroller
      sc.flush()
      expect(hidden(sc.minimap!)).toBe(want)
      sb.destroy()
      s.destroy()
    }
  })
})
