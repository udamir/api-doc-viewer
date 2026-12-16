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
import { createViewer } from '../../../src/dom/viewer'
import { createSession } from '../../../src/session/session'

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
    expect(h.querySelector('.av-stk-b .lb-pane')!.textContent).not.toContain('"in": 0')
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
    const titles = (id: string) => [...col(h, id)!.querySelectorAll('.lb-ex-i .lb-xs-t')].map((e) => e.textContent)
    const marked = (id: string) => [...col(h, id)!.querySelectorAll('.lb-ex-i.lb-ex-on .lb-xs-t')].map((e) => e.textContent)
    // the section at the reading line: its example marked (the column's heading is the sidebar's, `Examples`)
    const where = (id: string) => marked(id)[0]
    // the request's and the response's examples both, in the order of the sections; titles without the media type
    // (one per body), "required" or "body"
    expect(col(h, 'op0')!.querySelector('.lb-xs-hd > span')!.textContent).toBe('Examples')
    expect(where('op0')).toBe('Request')
    expect(titles('op0')).toEqual(['Request', '201 Created'])
    expect(marked('op0')).toEqual(['Request'])
    const block = col(h, 'op0')!.querySelector('.lb-ex')!
    // the reading line (120 px below the top) past the second section's line: the same examples, the mark moves
    stack.scroller.scrollTo((N + 6) * LINE)
    stack.scroller.flush()
    expect(where('op0')).toBe('201 Created')
    expect(titles('op0')).toEqual(['Request', '201 Created'])
    expect(marked('op0')).toEqual(['201 Created'])
    expect(col(h, 'op0')!.querySelector('.lb-ex-i.lb-ex-on .lb-xbody')!.textContent).toContain('"out": 0')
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

  it('a comparison: the column too (its examples paired); none in the lines', async () => {
    for (const view of ['side-by-side', 'inline'] as const) {
      const { h, stack } = make({ lines: () => ({ view, examples: 'sidebar' }) })
      await frames(6)
      expect(col(h, 'op0')).toBeTruthy()
      expect(
        viewOf(stack, 'op0').lineViews.some((v) => v.cells.some((c) => c.tokens.some((t) => String(t.text ?? '').includes('"in"')))),
      ).toBe(false)
      stack.destroy()
    }
  })

  it("a comparison with examples 'block': no column, a block after each section", async () => {
    const { h, stack } = make({ lines: () => ({ view: 'side-by-side', examples: 'block' }) })
    await frames(6)
    expect(h.querySelector('.av-stk-ex')).toBeNull()
    expect((viewOf(stack, 'op0') as unknown as { exPlace?: string }).exPlace).toBe('block')
    stack.destroy()
  })

  it("narrower than the minimum: the examples are the lines' blocks", async () => {
    const { h, stack } = make()
    await frames(6)
    expect(col(h, 'op0')).toBeTruthy()
    ;(stack as unknown as { resized(w: number): void }).resized(600)
    await frames(4)
    expect(h.querySelector('.av-stk-ex')).toBeNull()
    expect(h.querySelector('.av-stk-x')).toBeNull()
    expect((viewOf(stack, 'op0') as unknown as { exPlace?: string }).exPlace).toBe('block')
    ;(stack as unknown as { resized(w: number): void }).resized(1000)
    await frames(4)
    expect(col(h, 'op0')).toBeTruthy()
    stack.destroy()
  })

  it("examples 'block' (or an earlier 'inline'): no column", async () => {
    const { h, stack } = make({ lines: () => ({ view: 'docs', examples: 'inline' as never }) })
    await frames(6)
    expect(h.querySelector('.av-stk-ex')).toBeNull()
    stack.destroy()
  })

  it('the column that followed the view beside the stack is gone', () => {
    expect(fs.existsSync(path.join(process.cwd(), 'src/dom/viewer/examples-follow.ts'))).toBe(false)
  })
})

/**
 * a document small enough that the whole stack is in view: an operation, one without a body (no examples), Money and
 * Order (which uses Money)
 */
const MINI = `openapi: 3.1.0
info: { title: Mini, version: '1' }
paths:
  /ping:
    delete:
      responses:
        '204': { description: gone }
  /prices:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Money' }
components:
  schemas:
    Money: { type: object, properties: { amount: { type: number } } }
    Order: { type: object, properties: { total: { $ref: '#/components/schemas/Money' } } }
`

describe('columns with links (showLinks)', () => {
  const ops = () => ({ text: MINI, name: 'mini.yaml' })
  const until = async (ok: () => boolean, ms = 4000) => {
    const t0 = Date.now()
    while (!ok()) {
      if (Date.now() - t0 > ms) throw new Error('timed out')
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  const TABLIST = '[role="tablist"][aria-label="Sidebar view"]'
  const stacked = async (showLinks: boolean) => {
    const s = createSession(ops(), { worker: false })
    await s.whenReady()
    const el = host()
    const v = createViewer(el, {
      session: s,
      routing: 'none',
      pane: 'stacked',
      examples: 'panel',
      showSchemas: true,
      expand: 'all',
      showLinks,
    })
    await new Promise<void>((r) => v.on('ready', () => r()))
    return {
      s,
      el,
      v,
      done: () => {
        v.destroy()
        s.destroy()
      },
    }
  }

  it('T-31 a schema (its generated example) with links has a column with tabs; the document entry has none', async () => {
    const { el, done } = await stacked(true)
    await until(() => !!el.querySelector('.av-stk-ex[data-id="schema Money"]'))
    const money = el.querySelector<HTMLElement>('.av-stk-ex[data-id="schema Money"]')!
    await until(() => money.querySelectorAll(`${TABLIST} [role="tab"]`).length === 2)
    expect(money.querySelector('.av-lk-n')).not.toBeNull()
    expect(el.querySelector('.av-stk-ex[data-id="document"]')).toBeNull()
    expect(el.querySelector(`[data-id="document"] ${TABLIST}`)).toBeNull()
    done()
  })

  it('T-31 without the option, an entry without examples has no column', async () => {
    const { el, done } = await stacked(false)
    await until(() => !!el.querySelector('.av-stk-i[data-id="DELETE /ping"]'))
    await frames(6)
    expect(el.querySelector('.av-stk-ex[data-id="DELETE /ping"]')).toBeNull()
    // a schema has its generated example: a column
    expect(el.querySelector('.av-stk-ex[data-id="schema Money"]')).not.toBeNull()
    done()
  })

  it('T-31 below EX_MIN_WIDTH there is no column and no tabs', async () => {
    const { el, done } = await stacked(true)
    await until(() => !!el.querySelector('.av-stk-ex[data-id="schema Money"]'))
    const stack = (el.querySelector('.av-stk') as unknown as { __stack: { resized(w: number): void } }).__stack
    stack.resized(600)
    await frames(4)
    expect(el.querySelector('.av-stk-ex')).toBeNull()
    expect(el.querySelector(TABLIST)).toBeNull()
    stack.resized(1000)
    await frames(4)
    expect(el.querySelector('.av-stk-ex[data-id="schema Money"]')).not.toBeNull()
    done()
  })
})

describe('columns with links follow the mode (phase-4 verify note)', () => {
  const until = async (ok: () => boolean, ms = 4000) => {
    const t0 = Date.now()
    while (!ok()) {
      if (Date.now() - t0 > ms) throw new Error('timed out')
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  it('a drawn stack switched from diff to before lists the before side’s users of Money', async () => {
    // after: Order's total is a number, so Order no longer uses Money
    const after = MINI.replace("total: { $ref: '#/components/schemas/Money' }", 'total: { type: number }')
    const s = createSession({ before: { text: MINI, name: 'a.yaml' }, after: { text: after, name: 'b.yaml' } }, { worker: false })
    await s.whenReady()
    const el = host()
    const v = createViewer(el, {
      session: s,
      routing: 'none',
      pane: 'stacked',
      examples: 'panel',
      showSchemas: true,
      expand: 'all',
      showLinks: true,
    })
    await new Promise<void>((r) => v.on('ready', () => r()))
    const count = () => el.querySelector('.av-stk-ex[data-id="schema Money"] .av-lk-n')?.textContent
    // diff: GET /prices, and Order removed (not counted)
    await until(() => count() === '1')
    v.navigate({ mode: 'before' })
    await until(() => count() === '2')
    v.navigate({ mode: 'after' })
    await until(() => count() === '1')
    v.destroy()
    s.destroy()
  })
})
