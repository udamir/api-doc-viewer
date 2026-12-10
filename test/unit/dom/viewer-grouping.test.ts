// The viewer's grouping without the sidebar (`grouping`, `setGrouping`, `outline()`, `state().grouping`) and the stacked
// pane's scroll-spy (`entryInView`): the stack, the overview and the outline a host draws follow one grouping; the
// entry at the top of the stack is told as the reader scrolls.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createViewer, type ViewerEvents } from '../../../src/dom/viewer'
import { createSession } from '../../../src/session/session'
import { BAR, host } from '../../helpers/geometry'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const op = (summary: string, tag: string) => ({ summary, tags: [tag], responses: { '200': { description: 'ok' } } })
/** tags in one order, paths in the other: the two groupings order the operations differently */
const doc = (n = 2) => ({
  openapi: '3.1.0',
  info: { title: 'Shop', version: '1' },
  tags: [{ name: 'alpha' }, { name: 'beta' }],
  paths: Object.fromEntries(
    Array.from({ length: n }, (_, i) => [`/p${String(i).padStart(2, '0')}`, { get: op(`Op ${i}`, i % 2 ? 'alpha' : 'beta') }]),
  ),
})

async function stacked(o: Parameters<typeof createViewer>[1] = {}, n = 2) {
  const session = createSession(undefined, { worker: false })
  cleanups.push(() => session.destroy())
  const el = host()
  el.style.height = '600px'
  const v = createViewer(el, { session, hideSidebar: true, pane: 'stacked', routing: 'none', ...o })
  cleanups.push(() => v.destroy())
  await session.load({ document: doc(n) })
  return { v, el, session }
}
/** the entries of the stack's bars, in order (the document's parts left out) */
const bars = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.av-stack-list .av-stk-i')].map((x) => x.dataset.id!).filter((id) => id.startsWith('GET'))
/** the entries of the viewer's outline, in its groups' order */
const outlined = (v: Awaited<ReturnType<typeof stacked>>['v']) => {
  const out: string[] = []
  const walk = (gs: readonly { entries: string[]; children: any[] }[]) => {
    for (const g of gs) {
      out.push(...g.entries.filter((id) => id.startsWith('GET')))
      walk(g.children)
    }
  }
  walk(v.outline()!.groups)
  return out
}

describe('grouping without the sidebar', () => {
  it("the stack follows the `grouping` option, and outline() gives the groups in the stack's order", async () => {
    // by paths by default
    const byDefault = await stacked()
    await until(() => bars(byDefault.el).length === 2)
    expect(bars(byDefault.el)).toEqual(['GET /p00', 'GET /p01'])
    expect(byDefault.v.state().grouping).toBe('path')
    const byTag = await stacked({ grouping: 'tag' })
    await until(() => bars(byTag.el).length === 2)
    expect(bars(byTag.el)).toEqual(['GET /p01', 'GET /p00'])
    expect(byTag.v.state().grouping).toBe('tag')
    const byPath = await stacked({ grouping: 'path' })
    await until(() => bars(byPath.el).length === 2)
    expect(bars(byPath.el)).toEqual(['GET /p00', 'GET /p01'])
    expect(byPath.v.state().grouping).toBe('path')
    expect(byPath.v.outline()).toMatchObject({ mode: 'after', grouping: 'path' })
    expect(outlined(byPath.v)).toEqual(bars(byPath.el))
    expect(outlined(byTag.v)).toEqual(bars(byTag.el))
  })

  it('setGrouping draws the stack again in the new order; the grouping is kept across loads', async () => {
    const { v, el, session } = await stacked()
    await until(() => bars(el).length === 2)
    v.setGrouping('path')
    await until(() => bars(el)[0] === 'GET /p00')
    expect(v.state().grouping).toBe('path')
    expect(outlined(v)).toEqual(bars(el))
    await session.load({ document: doc(3) })
    await until(() => bars(el).length === 3)
    expect(bars(el)).toEqual(['GET /p00', 'GET /p01', 'GET /p02'])
    expect(v.state().grouping).toBe('path')
  })

  it("'flat' (no folders) stacks in the outline's first grouping, as outline() says", async () => {
    const { v, el } = await stacked({ grouping: 'flat' })
    await until(() => bars(el).length === 2)
    expect(v.outline()!.grouping).toBe('tag')
    expect(outlined(v)).toEqual(bars(el))
  })
})

describe('scroll-spy', () => {
  it('entryInView tells the entry at the top of the stack as it scrolls (Info: the document entry), not a navigation', async () => {
    const { v, el } = await stacked({ grouping: 'path' }, 40)
    const seen: ViewerEvents['entryInView'][] = []
    const navs: ViewerEvents['navigate'][] = []
    v.on('entryInView', (e) => seen.push(e))
    v.on('navigate', (e) => navs.push(e))
    await until(() => bars(el).length > 0)
    const stack = (el.querySelector('.av-stk') as unknown as { __stack: { scroller: { scrollTo(y: number): void; flush(): void } } })
      .__stack
    const ids = [...el.querySelectorAll<HTMLElement>('.av-stack-list .av-stk-i')].map((x) => x.dataset.id!)
    // each bar is BAR px (a title or heading slot may come first): ten bars down, an operation near the 10th is at the top
    stack.scroller.scrollTo(BAR * 10 + 5)
    stack.scroller.flush()
    await until(() => seen.some((e) => e.entry?.startsWith('GET ')))
    const first = seen.at(-1)!
    expect(first.entry).toMatch(/^GET \/p0[89]$/)
    expect(first).toEqual({ entry: first.entry, mode: 'after' })
    // further down: a later entry, told once
    stack.scroller.scrollTo(BAR * 20 + 5)
    stack.scroller.flush()
    await until(() => seen.at(-1) !== first)
    expect(seen.at(-1)!.entry! > first.entry!).toBe(true)
    // back at the top: the document's first part (Info) stands for the document entry
    stack.scroller.scrollTo(0)
    stack.scroller.flush()
    await until(() => !seen.at(-1)!.entry?.startsWith('GET '))
    expect(ids[0]).toBe(`${seen.at(-1)!.entry}#0`)
    expect(v.session.outline('after')!.entries.get(seen.at(-1)!.entry!)?.kind).toBe('document')
    expect(navs.filter((n) => n.cause === 'user')).toEqual([])
    expect(v.state().entry).toBeUndefined()
  })
})
