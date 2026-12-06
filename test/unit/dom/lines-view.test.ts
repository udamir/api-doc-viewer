// LinesView scrolls itself: it draws only the lines in view, at any length (past the browser's height limit), keeps
// the line at the top in place while heights change, scrolls to lines, and opens / closes lines in place.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parseLines } from '../../helpers/dsl'
import type { Projection } from '../../../src/lines/store/projection'
import { readStyle, writeStyle } from '../../../src/lines/style'
import { LinesView, type LinesViewOptions } from '../../../src/lines/view'
import { frames, host, LINE, lineHeights } from '../../helpers/geometry'

/** an object of n fields, each with a nested field */
const big = (n: number) =>
  parseLines(
    ['=_0 n:root | t:object', ...Array.from({ length: n }, (_, i) => `=_1 n:f${i} | t:object\n=_2 n:inner${i} | t:string`)].join('\n'),
  )
const drawn = (host: HTMLElement) => host.querySelectorAll('.lb-pane > [data-k]').length

afterEach(() => {
  document.body.innerHTML = ''
})

describe('LinesView windowing', () => {
  it.each([1_000, 20_000])('keeps the DOM bounded for %i fields', async (n) => {
    const h = host()
    const view = new LinesView(h, big(n), { view: 'docs' })
    const first = drawn(h)
    expect(first).toBeGreaterThan(10)
    expect(first).toBeLessThan(120)
    // scroll to the middle: the lines there are drawn, still a bounded number
    view.scrollTo({ px: n * LINE })
    expect(drawn(h)).toBeLessThan(120)
    const keys = [...h.querySelectorAll<HTMLElement>('.lb-pane > [data-k]')].map((e) => Number(e.dataset.k!.slice(1)))
    expect(Math.min(...keys)).toBeGreaterThan(n / 4)
    view.destroy()
  })

  it('has no spacer: the drawn block is placed by a transform, the first line at the top at position 0', () => {
    const h = host()
    const view = new LinesView(h, big(5_000), { view: 'docs' })
    const layer = h.querySelector<HTMLElement>('.lb-ly')!
    expect(h.querySelector('.lb-sp')).toBeNull()
    view.scrollTo({ px: 60_000 })
    expect(layer.style.transform).toMatch(/translateY\(-?\d/)
    view.scrollTo({ px: 0 })
    expect(layer.style.transform).toBe('translateY(0px)')
    expect(h.querySelector<HTMLElement>('.lb-pane > [data-k]')!.dataset.k).toBe('L0')
    view.destroy()
  })

  it('a line million-line entry scrolls past the browser height limit (no element is as tall as the content)', () => {
    const h = host()
    const view = new LinesView(h, big(600_000), { view: 'docs' })
    const sc = view.scroller!
    // 1.2 million lines at 34 px estimated: over 33 million px
    expect(sc.max).toBeGreaterThan(33_000_000)
    view.scrollTo({ px: sc.max })
    expect(sc.y).toBeGreaterThan(33_000_000)
    const keys = [...h.querySelectorAll<HTMLElement>('.lb-pane > [data-k]')].map((e) => Number(e.dataset.k!.slice(1)))
    expect(Math.max(...keys)).toBe(2 * 600_000)
    view.destroy()
  }, 30_000) // heavy: a million lines; slow on a loaded machine

  it('keeps the line at the top in place when the lines above it change height', () => {
    const h = host()
    const view = new LinesView(h, big(2_000), { view: 'docs' })
    view.scrollTo({ px: 20_000 })
    const sc = view.scroller!
    const y = sc.y
    // the line at the top of the view, and how far below the view's top its top is
    const v = view as unknown as { proj: Projection; chromeTop: number }
    const at = (key: string) => v.chromeTop + v.proj.sums[v.proj.posOf(v.proj.itemOf(key))]! - sc.y
    const k = v.proj.lineAt(sc.y - v.chromeTop)
    const top = v.proj.keyOf(v.proj.visible[k]!)
    const off = at(top)
    // a line drawn above the view grows by 72 px (a Show more, a rewrap); the lines are drawn again
    const above = [...h.querySelectorAll<HTMLElement>('.lb-pane > [data-k]')][2]!.dataset.k!
    lineHeights.set(above, LINE + 72)
    view.update({})
    expect(at(top)).toBeCloseTo(off, 5)
    expect(sc.y).toBeGreaterThan(y + 40)
    lineHeights.clear()
    view.destroy()
  })

  it('scrolls to a line by key, by position, reveals it, and steps through the changes', () => {
    const h = host()
    const lines = parseLines(
      ['=_0 n:root | t:object', ...Array.from({ length: 400 }, (_, i) => (i === 300 ? '+n1' : '=_1') + ` n:f${i} | t:string`)].join('\n'),
    )
    const view = new LinesView(h, lines, { view: 'inline' })
    view.scrollTo('L200')
    expect(view.scrollTop).toBeGreaterThan(150 * LINE)
    view.scrollTo(0)
    expect(view.scrollTop).toBe(0)
    view.reveal('L350')
    expect(h.querySelector('[data-k="L350"]')).not.toBeNull()
    view.scrollTo(0)
    const r = view.nextChange(1)
    expect(r.total).toBe(1)
    expect(h.querySelector('[data-k="L301"]')).not.toBeNull()
    view.destroy()
  })

  it('opens and closes a line', async () => {
    const h = host()
    const view = new LinesView(h, big(5), { view: 'docs' })
    const line = () => h.querySelector<HTMLElement>('[data-k="L1"]')!
    expect(line().getAttribute('aria-expanded')).toBe('true')
    const before = drawn(h)
    line().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await frames()
    expect(line().getAttribute('aria-expanded')).toBe('false')
    expect(drawn(h)).toBe(before - 1)
    line().dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await frames()
    expect(drawn(h)).toBe(before)
    view.destroy()
  })

  it("height 'auto': as tall as its lines while they fit, every line drawn, nothing to scroll", () => {
    const h = host()
    const view = new LinesView(h, big(10), { view: 'docs', height: 'auto' })
    const sc = h.querySelector<HTMLElement>('.lb-sc')!
    expect(sc.classList.contains('lb-sc-auto')).toBe(true)
    expect(sc.style.maxHeight).toBe('80vh')
    expect(drawn(h)).toBe(21)
    expect(parseFloat(sc.style.height)).toBe(Math.ceil(view.contentHeight))
    expect(view.scroller!.max).toBe(0)
    expect(h.querySelector('.lb-root')!.classList.contains('lb-auto')).toBe(true)
    view.destroy()
  })

  it("height 'auto' past maxHeight: capped there, it scrolls and draws only the lines in view", () => {
    const h = host()
    const view = new LinesView(h, big(5_000), { view: 'docs', height: 'auto', maxHeight: 300 })
    const sc = h.querySelector<HTMLElement>('.lb-sc')!
    expect(sc.style.maxHeight).toBe('300px')
    expect(view.scroller!.view).toBe(300)
    expect(drawn(h)).toBeLessThan(60)
    expect(view.scroller!.max).toBeGreaterThan(5_000 * LINE)
    view.scrollTo({ px: 100_000 })
    expect(Number(h.querySelector<HTMLElement>('.lb-pane > [data-k]')!.dataset.k!.slice(1))).toBeGreaterThan(2_500)
    view.destroy()
  })

  it("height 'auto' grows and shrinks with its lines (a line opened or closed)", async () => {
    const h = host()
    const view = new LinesView(h, big(5), { view: 'docs', height: 'auto' })
    const sc = h.querySelector<HTMLElement>('.lb-sc')!
    const open = parseFloat(sc.style.height)
    h.querySelector<HTMLElement>('[data-k="L1"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await frames()
    expect(parseFloat(sc.style.height)).toBe(open - LINE)
    view.update({ lines: big(8) })
    await frames()
    expect(parseFloat(sc.style.height)).toBeGreaterThan(open)
    view.destroy()
  })

  it("a 'fill' view whose host gives it no height says so once", async () => {
    const warn = console.warn
    const said: string[] = []
    console.warn = (m: string) => said.push(m)
    try {
      const h = host()
      const view = new LinesView(h, big(5), { view: 'docs' })
      const sc = view.scroller! as unknown as { warnEmpty(): void }
      sc.warnEmpty()
      sc.warnEmpty()
      expect(said).toHaveLength(1)
      expect(said[0]).toMatch(/0 px high viewport.*height: 'auto'/)
      view.destroy()
    } finally {
      console.warn = warn
    }
  })

  it('a new source draws no line view of the old one (views cached per projection)', () => {
    const h = host()
    const view = new LinesView(h, big(5), { view: 'docs' })
    view.update({ lines: parseLines('=_0 n:other | t:string') })
    expect(h.querySelector('.lb-pane')!.textContent).toContain('other')
    expect(h.querySelector('.lb-pane')!.textContent).not.toContain('inner0')
    view.destroy()
  })

  it('removes its listeners on destroy', () => {
    const h = host()
    const added: string[] = []
    const removed: string[] = []
    const add = document.addEventListener.bind(document),
      rem = document.removeEventListener.bind(document)
    document.addEventListener = ((t: string, ...a: any[]) => {
      added.push(t)
      return (add as any)(t, ...a)
    }) as any
    document.removeEventListener = ((t: string, ...a: any[]) => {
      removed.push(t)
      return (rem as any)(t, ...a)
    }) as any
    const view = new LinesView(h, big(5), { view: 'docs' })
    view.destroy()
    document.addEventListener = add
    document.removeEventListener = rem
    expect(removed.sort()).toEqual(added.sort())
    expect(h.querySelector('.lb-pane')).toBeNull()
  })
})

describe('LinesView examples option', () => {
  const lines = () => parseLines(['S Request | body', '=_0 n:id | t:string', '=_0 z:example | h:Example | c:{"id":"x"}'].join('\n'))
  const exampleRows = (host: HTMLElement) => host.querySelectorAll('.lb-pane .lb-tk-c').length
  it.each([
    ['sidebar', true],
    // the earlier name of 'sidebar'
    ['panel', true],
    ['block', false],
    ['tab', false],
    ['external', false],
    // an earlier 'inline' (no longer offered) is read as 'block'
    ['inline', false],
  ] as const)('%s: no example lines in the lines, own sidebar %s', (examples, panel) => {
    const host = document.createElement('div')
    document.body.append(host)
    new LinesView(host, lines(), { view: 'docs', examples: examples as LinesViewOptions['examples'], style: { examples: 'tab' } })
    expect(exampleRows(host)).toBe(0)
    expect(!!host.querySelector('.lb-xs')).toBe(panel)
  })
  it("changes: never in the lines; the default without a style is 'block', an earlier stored 'inline' too", () => {
    const at = (examples?: 'sidebar' | 'external') => {
      const host = document.createElement('div')
      document.body.append(host)
      const v = new LinesView(host, lines(), { view: 'side-by-side', ...(examples ? { examples } : {}) })
      return { rows: exampleRows(host), block: !!host.querySelector('[data-k$=":ex"]'), v }
    }
    expect(at()).toMatchObject({ rows: 0, block: true })
    expect(at('sidebar').rows).toBe(0)
    expect(at('external')).toMatchObject({ rows: 0, block: false })
    writeStyle({ examples: 'inline' as never })
    expect(readStyle().examples).toBe('block')
    expect(at()).toMatchObject({ rows: 0, block: true })
    writeStyle({ examples: undefined })
  })
})
