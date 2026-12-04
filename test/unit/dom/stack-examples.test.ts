// Examples inside the stack: a column in each open entry with examples, placed at
// the top of the view within its entry in the frame that places the lines; the examples of the section at the reading
// line; a click reveals the example's line; a comparison's pairs; in the lines below the minimum width.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { EntryStack, type StackItem, type StackOptions } from '../../../src/dom/stack'
import { placeFor, shortPlace, STICK, stickTop } from '../../../src/dom/stack-examples'
import { parseLines } from '../../helpers/dsl'
import type { LinesView } from '../../../src/lines/view'
import { frames, host, LINE, VIEWPORT, wheel } from '../../helpers/geometry'

const entry = (i: number): EntryRef => ({
  id: 'op' + i,
  kind: 'operation',
  title: 'Operation ' + i,
  subtitle: '/things/' + i,
  badge: { text: 'POST', tone: 'method' },
  pointer: '/paths/~1things~1' + i,
})
const N = 30
/** an operation: its line, a request body and a response, each with N fields and an example (`ex`: with examples) */
const dsl = (i: number, ex = true) =>
  [
    '=_0 m:POST | n:/things/' + i,
    'S_0 Request body :: application/json',
    ...Array.from({ length: N }, (_, k) => `=_0 n:in${k} | t:string`),
    ...(ex ? [`=_0 z:example | h:Example | c:{"in":${i}}`] : []),
    'S_0 201 Created',
    ...Array.from({ length: N }, (_, k) => `=_0 n:out${k} | t:string`),
    ...(ex ? [`=_0 z:example | h:Example | c:{"out":${i}}`] : []),
  ].join('\n')
const items = (n: number): StackItem[] => Array.from({ length: n }, (_, i) => ({ e: entry(i) }))

/** the content's height of a column (happy-dom has no layout) */
let COL = 300
const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('lb-ly') && this.closest('.av-stk-ex')) return COL
      return own?.get?.call(this) ?? 0
    },
  })
})
afterAll(() => {
  if (own) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', own)
})
afterEach(() => {
  document.body.innerHTML = ''
  COL = 300
})

const make = (o: Partial<StackOptions> = {}, withEx = (_i: number) => true) => {
  const h = host()
  const stack = new EntryStack(h, {
    items: items(6),
    load: async (e) => {
      const i = Number(e.id.slice(2))
      return parseLines(dsl(i, withEx(i)))
    },
    lines: () => ({ view: 'docs', examples: 'panel' }),
    expand: 'all',
    ...o,
  })
  return { h, stack }
}
const col = (h: HTMLElement, id: string) => h.querySelector<HTMLElement>(`.av-stk-ex[data-id="${id}"]`)
const viewOf = (stack: EntryStack, id: string) => (stack as unknown as { views: Map<string, LinesView> }).views.get(id)!
/** a column's top in the stack's content: its offset from its entry's body, plus where the body is */
const colTop = (stack: EntryStack, h: HTMLElement, id: string, base: number) => {
  const ty = Number(/translateY\((-?[\d.]+)px\)/.exec(col(h, id)!.style.transform)![1])
  return ty + base + viewOf(stack, id).skipped
}
/** the top of slot i's lines: the slots above (no title, no lead), measured; the stub puts a bar's 40 px below */
const baseOf = (stack: EntryStack, i: number) => (stack as unknown as { sums: Float64Array }).sums[i]!

describe('the sticky placement', () => {
  it('at the top of the view while the entry spans it, clamped to its top and bottom', () => {
    // the entry's lines span [100, 1100): a 300 px column
    expect(stickTop(50, 100, 1100, 300)).toBe(100)
    expect(stickTop(400, 100, 1100, 300)).toBe(400)
    expect(stickTop(900, 100, 1100, 300)).toBe(800)
    // taller than the room: at the top
    expect(stickTop(400, 100, 300, 300)).toBe(100)
  })

  it('the place shown: the section read, else the closest above with examples, else the first below', () => {
    const places = ['Parameters', 'Request body', 'Headers', '200 OK', '404']
    const has = new Set(['Request body', '200 OK'])
    expect(placeFor(places, 1, has)).toBe('Request body')
    expect(placeFor(places, 2, has)).toBe('Request body')
    expect(placeFor(places, 4, has)).toBe('200 OK')
    expect(placeFor(places, 0, has)).toBe('Request body')
    expect(placeFor(places, -1, has)).toBe('Request body')
    expect(placeFor(places, 2, new Set(['elsewhere']))).toBeUndefined()
  })
})

describe('examples columns in a stack', () => {
  it('a column in each open entry with examples, none for a closed one or one without examples', async () => {
    const { h, stack } = make({}, (i) => i !== 1)
    await frames(6)
    stack.scroller.scrollTo(viewOf(stack, 'op0').contentHeight - 200)
    await frames(6)
    expect(col(h, 'op0')).toBeTruthy()
    expect(col(h, 'op0')!.closest('.av-stk-w')!.classList.contains('av-stk-x')).toBe(true)
    // op1 has no examples: full-width lines, no column
    expect(viewOf(stack, 'op1')).toBeTruthy()
    expect(col(h, 'op1')).toBeNull()
    expect(h.querySelector('.av-stk-w[data-i="1"]')!.classList.contains('av-stk-x')).toBe(false)
    // documentation: the examples are out of the lines
    expect(h.querySelector('.av-stk-b .lb-pane')!.textContent).not.toContain('{"in":0}')
    stack.close('op0')
    await frames()
    expect(col(h, 'op0')).toBeNull()
    expect((stack as unknown as { els: Map<number, HTMLElement> }).els.get(0)!.classList.contains('av-stk-x')).toBe(false)
    stack.destroy()
  })

  it('placed in the frame that places the lines: at the top of the view, within its entry', async () => {
    const { h, stack } = make()
    await frames(6)
    const sc = stack.scroller
    const h0 = Math.min(COL, VIEWPORT - 2 * STICK)
    const H = viewOf(stack, 'op0').contentHeight
    expect(H).toBeGreaterThan(1500)
    // at the top: the column at the entry's top
    expect(colTop(stack, h, 'op0', baseOf(stack, 0))).toBeCloseTo(baseOf(stack, 0) + STICK, 3)
    expect(col(h, 'op0')!.style.height).toBe(h0 + 'px')
    // the entry spans the top of the view: the column is at the top of the view, in the same frame
    for (const y of [300, 700, 1100]) {
      sc.scrollTo(y)
      sc.flush()
      expect(colTop(stack, h, 'op0', baseOf(stack, 0))).toBeCloseTo(y + STICK, 3)
    }
    // near the entry's end: it stops at the entry's bottom
    sc.scrollTo(H - 100)
    sc.flush()
    // (its height as measured now: lines drawn for the first time were estimates)
    const H1 = viewOf(stack, 'op0').contentHeight
    expect(sc.y + STICK + h0).toBeGreaterThan(H1 - STICK)
    expect(colTop(stack, h, 'op0', baseOf(stack, 0))).toBeCloseTo(H1 - STICK - h0, 3)
    // the next entry: its column at its top, or at the top of the view once the entry spans it
    await frames(4)
    const b1 = baseOf(stack, 1)
    const H2 = viewOf(stack, 'op1').contentHeight
    expect(colTop(stack, h, 'op1', b1)).toBeCloseTo(stickTop(sc.y + STICK, b1 + STICK, b1 + H2 - STICK, h0), 3)
    sc.scrollTo(b1 - 200)
    sc.flush()
    expect(colTop(stack, h, 'op1', baseOf(stack, 1))).toBeCloseTo(baseOf(stack, 1) + STICK, 3)
    stack.destroy()
  })

  it('stickyExamples false (the embed): the column stays at the top of its entry and scrolls away with it', async () => {
    COL = 2000
    const { h, stack } = make({ stickyExamples: false })
    await frames(6)
    const sc = stack.scroller
    const H = viewOf(stack, 'op0').contentHeight
    for (const y of [0, 300, 700, 1100]) {
      sc.scrollTo(y)
      sc.flush()
      expect(colTop(stack, h, 'op0', baseOf(stack, 0))).toBeCloseTo(baseOf(stack, 0) + STICK, 3)
    }
    // as tall as its content up to the entry's height (not the view's): taller content scrolls inside it
    expect(parseFloat(col(h, 'op0')!.style.height)).toBeGreaterThan(VIEWPORT)
    expect(parseFloat(col(h, 'op0')!.style.height)).toBeLessThanOrEqual(Math.min(COL, H - 2 * STICK) + 0.5)
    stack.destroy()
  })

  it('a column taller than the view is capped (it scrolls itself); the wheel scrolls it first, then the stack', async () => {
    COL = 2000
    const { h, stack } = make()
    await frames(6)
    const c = col(h, 'op0')!
    expect(c.style.height).toBe(VIEWPORT - 2 * STICK + 'px')
    const vp = c.querySelector<HTMLElement>('.lb-vp')!
    const inner = (vp as unknown as { __scroller: { y: number; max: number } }).__scroller
    vp.dispatchEvent(wheel(100))
    await frames()
    expect(inner.y).toBe(100)
    expect(stack.scroller.y).toBe(0)
    // at its end, a new gesture goes on to the stack
    inner.y = inner.max
    await new Promise((r) => setTimeout(r, 200))
    vp.dispatchEvent(wheel(100))
    await frames()
    expect(stack.scroller.y).toBe(100)
    stack.destroy()
  })

  it('shows every example of the entry by section, the section at the reading line marked, short titles', async () => {
    const { h, stack } = make()
    await frames(6)
    const where = (id: string) => col(h, id)!.querySelector('.av-stk-exs')!.textContent
    const titles = (id: string) => [...col(h, id)!.querySelectorAll('.lb-ex-i .lb-ex-w')].map((e) => e.textContent)
    const marked = (id: string) => [...col(h, id)!.querySelectorAll('.lb-ex-i.lb-ex-on .lb-ex-w')].map((e) => e.textContent)
    // the request's and the response's examples both, in the order of the sections; titles without the media type
    // (one per body), "required" or "body"
    expect(where('op0')).toBe('Request')
    expect(titles('op0')).toEqual(['Request', '201 Created'])
    expect([...col(h, 'op0')!.querySelectorAll('.lb-ex-sn')].map((e) => e.textContent)).toEqual(['Request', 'Responses'])
    expect(marked('op0')).toEqual(['Request'])
    const block = col(h, 'op0')!.querySelector('.lb-ex')!
    // the reading line (120 px below the top) past the second section's line: the same examples, the mark moves
    stack.scroller.scrollTo((N + 6) * LINE)
    stack.scroller.flush()
    expect(where('op0')).toBe('201 Created')
    expect(titles('op0')).toEqual(['Request', '201 Created'])
    expect(marked('op0')).toEqual(['201 Created'])
    expect(col(h, 'op0')!.querySelector('.lb-ex-i.lb-ex-on code')!.textContent).toContain('{"out":0}')
    // not drawn again: the same block
    expect(col(h, 'op0')!.querySelector('.lb-ex')).toBe(block)
    // the next entry, below the reading line: its first section
    stack.scroller.scrollTo(viewOf(stack, 'op0').contentHeight - 200)
    await frames(4)
    expect(where('op0')).toBe('201 Created')
    expect(where('op1')).toBe('Request')
    expect(titles('op1')).toEqual(['Request', '201 Created'])
    stack.destroy()
  })

  it('a place as a title: the section only (no media type, no required)', () => {
    expect(shortPlace('Request body · application/json · required')).toBe('Request')
    expect(shortPlace('Request body · application/xml · optional')).toBe('Request')
    expect(shortPlace('Request body · required')).toBe('Request')
    expect(shortPlace('201 Created · application/json')).toBe('201 Created')
    expect(shortPlace('Message · UserSignedUp · application/json')).toBe('Message · UserSignedUp')
    expect(shortPlace('')).toBe('')
  })

  it("a click on an example's place reveals its line in that entry", async () => {
    const { h, stack } = make()
    await frames(6)
    stack.scroller.scrollTo((N + 12) * LINE)
    stack.scroller.flush()
    const go = [...col(h, 'op0')!.querySelectorAll<HTMLElement>('.lb-ex-go')][1]!
    expect(go.textContent).toBe('201 Created')
    go.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await frames(4)
    // documentation: the section's line at the top of the view (the section starts there)
    const y = stack.scroller.y - baseOf(stack, 0)
    expect(y).toBeLessThan((N + 12) * LINE)
    expect(viewOf(stack, 'op0').sectionAt(y + 0.5)).toBe('201 Created')
    expect(viewOf(stack, 'op0').sectionAt(y - 0.5)).toBe('Request body · application/json')
    stack.destroy()
  })

  it('a comparison has no column: its examples stay in the lines, one block per section, side by side', async () => {
    for (const view of ['side-by-side', 'inline'] as const) {
      const { h, stack } = make({ lines: () => ({ view, examples: 'panel' }) })
      await frames(6)
      expect(h.querySelector('.av-stk-ex')).toBeNull()
      expect(h.querySelector('.av-stk-x')).toBeNull()
      // the example lines are in the entry's lines, drawn as an example block
      expect(viewOf(stack, 'op0').lineViews.filter((v) => v.ex).length).toBe(2)
      stack.destroy()
    }
  })

  it('documentation to a comparison and back: the columns go and come back', async () => {
    let view: 'docs' | 'side-by-side' = 'docs'
    const { h, stack } = make({ lines: () => ({ view, examples: 'panel' }) })
    await frames(6)
    expect(col(h, 'op0')).toBeTruthy()
    view = 'side-by-side'
    stack.update({ view })
    await frames(6)
    expect(h.querySelector('.av-stk-ex')).toBeNull()
    expect(viewOf(stack, 'op0').lineViews.some((v) => v.ex)).toBe(true)
    view = 'docs'
    stack.update({ view })
    await frames(6)
    expect(col(h, 'op0')).toBeTruthy()
    stack.destroy()
  })

  it('narrower than the minimum: the examples go back into the lines', async () => {
    const { h, stack } = make()
    await frames(6)
    expect(col(h, 'op0')).toBeTruthy()
    ;(stack as unknown as { resized(w: number): void }).resized(600)
    await frames(4)
    expect(h.querySelector('.av-stk-ex')).toBeNull()
    expect(h.querySelector('.av-stk-x')).toBeNull()
    expect(h.querySelector('.av-stk-b .lb-pane')!.textContent).toContain('{"in":0}')
    ;(stack as unknown as { resized(w: number): void }).resized(1000)
    await frames(4)
    expect(col(h, 'op0')).toBeTruthy()
    stack.destroy()
  })

  it('examples inline or as the default style: no column', async () => {
    const { h, stack } = make({ lines: () => ({ view: 'docs', examples: 'inline' }) })
    await frames(6)
    expect(h.querySelector('.av-stk-ex')).toBeNull()
    stack.destroy()
  })

  it('the column that followed the view beside the stack is gone', () => {
    expect(fs.existsSync(path.join(process.cwd(), 'src/dom/viewer/examples-follow.ts'))).toBe(false)
  })
})
