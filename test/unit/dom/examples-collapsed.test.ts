// Examples start collapsed: one line (the value as written, cut with an ellipsis) with a Show pretty button that draws
// it indented and coloured, and Collapse to go back. The same in the lines (documentation and comparisons, side by side
// and inline), the examples panel of a view, the standalone examples block and the columns that use it. The reader's
// choice is kept per example (across draws, scrolling and style changes); the style's examplesExpanded starts them
// pretty; Copy always copies the pretty value; the example's line stays in place when its height changes.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import type { ExampleItem } from '../../../src/lines/examples'
import { layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'
import type { Projection } from '../../../src/lines/store/projection'
import { exampleOpen, jsonHtml, Pane, setExampleOpen } from '../../../src/lines/render'
import { DEFAULT_STYLE, type ViewerStyle } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { frames, host, LINE, lineHeights } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
  lineHeights.clear()
})

const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
const btns = (h: ParentNode) => [...h.querySelectorAll<HTMLElement>('.lb-jbtn')]
const target = (b: HTMLElement) => document.getElementById(b.getAttribute('aria-controls')!)

/** a body with an example, then many fields (the view scrolls) */
const DOC = (fields = 0) =>
  parseLines(
    [
      'S Request | body',
      '=_0 n:id | t:string',
      '=_0 z:example | h:Example | c:{"id":"x-1","tags":["a","b"],"ok":true,"n":12}',
      ...Array.from({ length: fields }, (_, i) => `=_0 n:f${i} | t:string`),
    ].join('\n'),
  )

describe('examples in the lines (documentation)', () => {
  it('start collapsed: one line, a Show pretty button with aria-expanded and aria-controls', () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', style: { examples: 'inline' } })
    const [b] = btns(h)
    expect(b).toBeTruthy()
    expect(b!.tagName).toBe('BUTTON')
    expect(b!.textContent).toBe('Show pretty')
    expect(b!.getAttribute('aria-expanded')).toBe('false')
    const v = target(b!)!
    expect(v.classList.contains('lb-tk-json1')).toBe(true)
    expect(v.textContent).toBe('{"id":"x-1","tags":["a","b"],"ok":true,"n":12}')
    view.destroy()
  })

  it('Show pretty draws it indented and coloured; Collapse goes back', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', style: { examples: 'inline' } })
    click(btns(h)[0]!)
    await frames()
    let b = btns(h)[0]!
    expect(b.textContent).toBe('Collapse')
    expect(b.getAttribute('aria-expanded')).toBe('true')
    const v = target(b)!
    expect(v.classList.contains('lb-tk-json')).toBe(true)
    expect(v.textContent).toBe(JSON.stringify({ id: 'x-1', tags: ['a', 'b'], ok: true, n: 12 }, null, 2))
    expect(v.querySelector('.lb-j-k')!.textContent).toBe('"id"')
    expect(v.querySelector('.lb-j-s')!.textContent).toBe('"x-1"')
    expect(v.querySelector('.lb-j-l')!.textContent).toBe('true')
    expect(v.querySelector('.lb-j-n')!.textContent).toBe('12')
    click(b)
    await frames()
    b = btns(h)[0]!
    expect(b.textContent).toBe('Show pretty')
    expect(target(b)!.classList.contains('lb-tk-json1')).toBe(true)
    view.destroy()
  })

  it('by the keyboard: Enter toggles it and the focus stays on the action', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', style: { examples: 'inline' } })
    const b = btns(h)[0]!
    b.focus()
    b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await frames()
    const now = btns(h)[0]!
    expect(now.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(now)
    view.destroy()
  })

  it("the style's examplesExpanded starts them pretty; the reader's choice is kept when the style changes", async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', style: { examples: 'inline', examplesExpanded: true } })
    expect(btns(h)[0]!.getAttribute('aria-expanded')).toBe('true')
    click(btns(h)[0]!)
    await frames()
    expect(btns(h)[0]!.getAttribute('aria-expanded')).toBe('false')
    view.update({ style: { examples: 'inline', examplesExpanded: false } })
    expect(btns(h)[0]!.getAttribute('aria-expanded')).toBe('false')
    view.update({ style: { examples: 'inline', examplesExpanded: true, blocks: 'frame' } })
    expect(btns(h)[0]!.getAttribute('aria-expanded')).toBe('false')
    view.destroy()
  })

  it('the state is kept when the line leaves the drawn window and comes back', async () => {
    const h = host()
    const view = new LinesView(h, DOC(3000), { view: 'docs', style: { examples: 'inline' } })
    click(btns(h)[0]!)
    await frames()
    view.scrollTo({ px: 2000 * LINE })
    expect(h.querySelector('[data-k="L2"]')).toBeNull()
    view.scrollTo({ px: 0 })
    expect(h.querySelector('[data-k="L2"] .lb-jbtn')!.getAttribute('aria-expanded')).toBe('true')
    view.destroy()
  })

  it('a multi-line text example collapses to one line too; a short scalar has no action', () => {
    const lines = parseLines(['S Request | body', '=_0 z:example | h:Example | c:TEXT', '=_0 z:example | h:Sent as | c:?a=1'].join('\n'))
    ;(lines[1]!.tokens[1] as { text: string }).text = '<pet>\n  <name>Rex</name>\n</pet>'
    const h = host()
    const view = new LinesView(h, lines, { view: 'docs', style: { examples: 'inline' } })
    const b = btns(h)
    expect(b.length).toBe(1)
    expect(b[0]!.closest('.lb-jx')!.classList.contains('lb-jx-txt')).toBe(true)
    expect(target(b[0]!)!.textContent).toBe('<pet>\n  <name>Rex</name>\n</pet>')
    expect(target(b[0]!)!.classList.contains('lb-tk-json1')).toBe(true)
    view.destroy()
  })

  it("a schema's long example (a detail) collapses like a body's; a short one stays as it is", () => {
    const long = 'x'.repeat(120)
    const lines = parseLines(
      ['=_0 n:name | t:string', `=_1 h:Example | c:${long}`, '=_0 n:kind | t:string', '=_1 h:Example | c:dog'].join('\n'),
    )
    const h = host()
    const view = new LinesView(h, lines, { view: 'docs' })
    expect(btns(h).length).toBe(1)
    expect(target(btns(h)[0]!)!.textContent).toBe(long)
    view.destroy()
  })

  it('"Expand all" opens lines, not example bodies', () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', style: { examples: 'inline' } })
    view.expandAll()
    expect(btns(h)[0]!.getAttribute('aria-expanded')).toBe('false')
    view.destroy()
  })
})

describe('the line keeps its place when an example changes height', () => {
  const at = (view: LinesView, key: string) => {
    const v = view as unknown as { proj: Projection; chromeTop: number }
    return v.chromeTop + v.proj.sums[v.proj.posOf(v.proj.itemOf(key))]! - view.scroller!.y
  }
  const lines = () =>
    parseLines(
      [
        '=_0 n:root | t:object',
        ...Array.from({ length: 400 }, (_, i) =>
          i === 200 ? '=_1 z:example | h:Example | c:{"a":1,"b":[1,2,3]}' : `=_1 n:f${i} | t:string`,
        ),
      ].join('\n'),
    )

  it('Show pretty: the example line stays where it is, the lines below it move', async () => {
    const h = host()
    const view = new LinesView(h, lines(), { view: 'docs' })
    const v = view as unknown as { proj: Projection; chromeTop: number }
    // the example 100 px below the top of the view
    view.scrollTo({ px: v.chromeTop + v.proj.sums[v.proj.posOf(v.proj.itemOf('L201'))]! - 100 })
    await frames()
    const off = at(view, 'L201')
    expect(off).toBeGreaterThan(0)
    const y = view.scroller!.y
    lineHeights.set('L201', LINE + 240)
    click(h.querySelector('[data-k="L201"] .lb-jbtn')!)
    await frames()
    expect(h.querySelector('[data-k="L201"] .lb-jbtn')!.getAttribute('aria-expanded')).toBe('true')
    expect(at(view, 'L201')).toBeCloseTo(off, 5)
    expect(view.scroller!.y).toBeCloseTo(y, 5)
    view.destroy()
  })

  it('Collapse of an example that starts above the view: its line comes to the top of the view', async () => {
    const h = host()
    const view = new LinesView(h, lines(), { view: 'docs' })
    lineHeights.set('L201', LINE + 240)
    view.scrollTo('L201')
    await frames()
    click(h.querySelector('[data-k="L201"] .lb-jbtn')!)
    await frames()
    expect(h.querySelector('[data-k="L201"] .lb-jbtn')!.getAttribute('aria-expanded')).toBe('true')
    // scrolled 40 px into the open example
    view.scrollBy(at(view, 'L201') + 40)
    await frames()
    expect(at(view, 'L201')).toBeCloseTo(-40, 0)
    lineHeights.delete('L201')
    click(h.querySelector('[data-k="L201"] .lb-jbtn')!)
    await frames()
    expect(h.querySelector('[data-k="L201"] .lb-jbtn')!.getAttribute('aria-expanded')).toBe('false')
    expect(at(view, 'L201')).toBeCloseTo(0, 0)
    view.destroy()
  })
})

describe('examples in a comparison', () => {
  const DSL = [
    'S_0 Request body :: application/json',
    '~u0 z:example | h:Example | -x:card | +x:card — A card payment',
    '~u1 z:example | h:Payload | -c:{"paymentId":"p-1","amount":12.5} | +c:{"paymentId":"p-2","amount":1250}',
    '+n0 z:example | h:Example | x:refund',
    '+_1 z:example | h:Value | c:{"refund":true}',
  ].join('\n')
  const pane = (view: ViewMode, more = new Set<string>(), style: ViewerStyle = DEFAULT_STYLE) => {
    const h = document.createElement('div')
    document.body.append(h)
    h.innerHTML = Pane(layout(parseLines(DSL), view), { view, style, more, uid: 't' })
    return h
  }

  it('side by side: collapsed in both columns, with the status badge; one state per line opens both sides', () => {
    let h = pane('side-by-side')
    const row = h.querySelector<HTMLElement>('.lb-rex[data-k="L2"]')!
    const [b, a] = btns(row)
    expect(b!.closest('.lb-cb')).toBeTruthy()
    expect(a!.closest('.lb-ca')).toBeTruthy()
    expect(b!.getAttribute('aria-controls')).not.toBe(a!.getAttribute('aria-controls'))
    expect(target(b!)!.textContent).toBe('{"paymentId":"p-1","amount":12.5}')
    expect(target(a!)!.textContent).toBe('{"paymentId":"p-2","amount":1250}')
    expect(h.querySelector('.lb-rex[data-k="L1"] .lb-exst-changed')).toBeTruthy()
    expect(btns(row).every((x) => x.getAttribute('aria-expanded') === 'false')).toBe(true)
    const more = new Set<string>()
    setExampleOpen(more, b!.dataset.key!, true)
    h.remove()
    h = pane('side-by-side', more)
    const open = btns(h.querySelector('.lb-rex[data-k="L2"]')!)
    expect(open.map((x) => x.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    expect(target(open[0]!)!.textContent).toContain('"amount": 12.5')
    expect(target(open[1]!)!.textContent).toContain('"amount": 1250')
  })

  it('inline: before above after, one line each, unique ids; examplesExpanded starts them pretty', () => {
    const h = pane('inline')
    const row = h.querySelector<HTMLElement>('.lb-rex[data-k="L2"]')!
    expect(row.querySelector('.lb-exside-b .lb-tk-json1')!.textContent).toBe('{"paymentId":"p-1","amount":12.5}')
    expect(row.querySelector('.lb-exside-a .lb-tk-json1')!.textContent).toBe('{"paymentId":"p-2","amount":1250}')
    const ids = [...h.querySelectorAll('[id]')].map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    const p = pane('inline', new Set(), { ...DEFAULT_STYLE, examplesExpanded: true })
    expect(btns(p).every((x) => x.getAttribute('aria-expanded') === 'true')).toBe(true)
  })

  it('in a view: Show pretty on one side opens the row on both sides', async () => {
    const h = host()
    const view = new LinesView(h, parseLines(DSL), { view: 'side-by-side' })
    click(h.querySelector('.lb-rex[data-k="L2"] .lb-ca .lb-jbtn')!)
    await frames()
    expect(btns(h.querySelector('.lb-rex[data-k="L2"]')!).map((x) => x.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    view.destroy()
  })
})

describe("a view's examples panel", () => {
  it('values start collapsed; Show pretty and Collapse; Copy copies the pretty value in both states', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'panel', style: { examples: 'inline' } })
    const tg = () => h.querySelector<HTMLElement>('.lb-ex [data-act="pretty-ex"]')!
    expect(tg().getAttribute('aria-expanded')).toBe('false')
    expect(target(tg())!.classList.contains('lb-ex-v1')).toBe(true)
    const pretty = JSON.stringify({ id: 'x-1', tags: ['a', 'b'], ok: true, n: 12 }, null, 2)
    click(h.querySelector('.lb-ex [data-act="copy-ex"]')!)
    expect(writeText).toHaveBeenLastCalledWith(pretty)
    click(tg())
    expect(tg().getAttribute('aria-expanded')).toBe('true')
    expect(tg().textContent).toBe('Collapse')
    expect(target(tg())!.textContent).toBe(pretty)
    click(h.querySelector('.lb-ex [data-act="copy-ex"]')!)
    expect(writeText).toHaveBeenLastCalledWith(pretty)
    // drawn again (a style change): the choice is kept
    view.update({ style: { examples: 'inline', blocks: 'frame' } })
    expect(tg().getAttribute('aria-expanded')).toBe('true')
    view.destroy()
  })
})

describe('the examples block (createExamples)', () => {
  const item = (where: string, value: unknown, title?: string): ExampleItem => {
    const v = JSON.stringify(value)
    return {
      where,
      ...(title ? { title } : {}),
      generated: false,
      parts: [{ label: '', value: v, pretty: JSON.stringify(value, null, 2) }],
    }
  }
  const tgs = (b: { root: HTMLElement }) => [...b.root.querySelectorAll<HTMLElement>('[data-act="pretty-ex"]')]

  it('collapsed by default, toggled, the choice kept across setItems; Copy copies the pretty value', () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const el = document.createElement('div')
    document.body.append(el)
    const items = [item('Request', { a: 1, b: [1, 2] }), item('200 OK', { ok: true })]
    const block = createExamples(el, { items })
    const copies: string[] = []
    block.on('copy', (c) => copies.push(c.part.value))
    expect(tgs(block).map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false'])
    expect(target(tgs(block)[0]!)!.textContent).toBe('{"a":1,"b":[1,2]}')
    click(block.root.querySelector('[data-act="copy-ex"]')!)
    expect(writeText).toHaveBeenLastCalledWith(JSON.stringify({ a: 1, b: [1, 2] }, null, 2))
    click(tgs(block)[1]!)
    expect(tgs(block).map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'true'])
    expect(target(tgs(block)[1]!)!.querySelector('.lb-j-l')!.textContent).toBe('true')
    // the same examples again (a stream's new array): the choice stays
    block.setItems(items.map((x) => ({ ...x })))
    expect(tgs(block).map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'true'])
    block.destroy()
  })

  it('a click on Show pretty does not go to the line (option go); `expanded: true` starts them pretty', () => {
    const el = document.createElement('div')
    document.body.append(el)
    const block = createExamples(el, { items: [item('Request', { a: 1 })], go: true, expanded: true })
    const go = vi.fn()
    block.on('go', go)
    expect(tgs(block)[0]!.getAttribute('aria-expanded')).toBe('true')
    click(tgs(block)[0]!)
    expect(go).not.toHaveBeenCalled()
    expect(tgs(block)[0]!.getAttribute('aria-expanded')).toBe('false')
    block.destroy()
  })

  it('a changed example of a comparison: before and after collapsed, one Show pretty state for both', () => {
    const el = document.createElement('div')
    document.body.append(el)
    const block = createExamples(el, { diff: { before: [item('Request', { a: 1 }, 'card')], after: [item('Request', { a: 2 }, 'card')] } })
    expect(block.root.querySelector('.lb-ex-changed .lb-ex-st-changed')).toBeTruthy()
    const [b, a] = tgs(block)
    expect(b!.closest('[data-side="before"]')).toBeTruthy()
    expect(target(b!)!.textContent).toBe('{"a":1}')
    expect(target(a!)!.textContent).toBe('{"a":2}')
    click(a!)
    expect(tgs(block).map((x) => x.getAttribute('aria-expanded'))).toEqual(['true', 'true'])
    block.destroy()
  })
})

describe('example value helpers', () => {
  it('jsonHtml escapes the document text it colours', () => {
    const html = jsonHtml(JSON.stringify({ '<b>': '<img src=x onerror=alert(1)>' }, null, 2))
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
    const d = document.createElement('div')
    d.innerHTML = html
    expect(d.textContent).toBe(JSON.stringify({ '<b>': '<img src=x onerror=alert(1)>' }, null, 2))
  })

  it("exampleOpen: the reader's choice, else the default", () => {
    const more = new Set<string>()
    expect(exampleOpen(more, 'k', false)).toBe(false)
    expect(exampleOpen(more, 'k', true)).toBe(true)
    setExampleOpen(more, 'k', true)
    expect(exampleOpen(more, 'k', false)).toBe(true)
    setExampleOpen(more, 'k', false)
    expect(exampleOpen(more, 'k', true)).toBe(false)
    expect([...more]).toEqual(['k-'])
  })
})
