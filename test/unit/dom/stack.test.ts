// EntryStack: one scroller for bars and open entries; only the bars and lines in view are in the DOM, closed entries
// keep no lines, views far away are released, the minimap marks entries and changes.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { EntryStack, type StackItem } from '../../../src/dom/stack'
import { parseLines } from '../../helpers/dsl'
import { BAR, frames, host } from '../../helpers/geometry'
import { createViewer } from '../../../src/dom/viewer'
import { createSession } from '../../../src/session/session'
import { compared } from '../../helpers/word-diff-session'

const entry = (i: number): EntryRef => ({
  id: 'op' + i,
  kind: 'operation',
  title: 'Operation ' + i,
  subtitle: '/things/' + i,
  pointer: '/paths/~1things~1' + i,
})
const lines = (i: number) =>
  parseLines(['=_0 m:GET | n:/things/' + i, ...Array.from({ length: 30 }, (_, k) => `=_1 n:f${k} | t:string`)].join('\n'))
const items = (n: number): StackItem[] => Array.from({ length: n }, (_, i) => ({ e: entry(i) }))

/** live listeners on the document by type (each LinesView adds a click and a scroll listener on document / window) */
function listenerCount(target: EventTarget, type: string) {
  let live = 0
  const add = target.addEventListener.bind(target),
    rem = target.removeEventListener.bind(target)
  target.addEventListener = ((t: string, ...a: any[]) => {
    if (t === type) live++
    return (add as any)(t, ...a)
  }) as any
  target.removeEventListener = ((t: string, ...a: any[]) => {
    if (t === type) live--
    return (rem as any)(t, ...a)
  }) as any
  return () => live
}

afterEach(() => {
  document.body.innerHTML = ''
})

const make = (n: number, sc: HTMLElement) =>
  new EntryStack(sc, { items: items(n), load: async (e) => lines(Number(e.id.slice(2))), lines: () => ({ view: 'docs' }) })
const bars = (sc: HTMLElement) => sc.querySelectorAll('.av-stk-h').length
const drawn = (sc: HTMLElement) => sc.querySelectorAll('.lb-pane > [data-k]').length

describe('EntryStack', () => {
  it('draws only the bars in view out of 5,000', async () => {
    const sc = host()
    const stack = make(5_000, sc)
    await frames()
    expect(bars(sc)).toBeGreaterThan(5)
    expect(bars(sc)).toBeLessThan(60)
    stack.scroller!.scrollTo(100_000)
    await frames()
    expect(bars(sc)).toBeLessThan(60)
    expect(sc.querySelector('.av-stk-h')!.textContent).not.toContain('Operation 0')
    stack.destroy()
  })

  it("height 'auto': as tall as its bars and open entries up to maxHeight, only what is in view drawn", async () => {
    const sc = host()
    const few = new EntryStack(sc, {
      items: items(3),
      load: async (e) => lines(Number(e.id.slice(2))),
      lines: () => ({ view: 'docs' }),
      height: 'auto',
    })
    await frames()
    const root = sc.querySelector<HTMLElement>('.av-stk > .lb-sc')!
    expect(root.classList.contains('lb-sc-auto')).toBe(true)
    expect(bars(sc)).toBe(3)
    const closed = parseFloat(root.style.height)
    expect(few.scroller.max).toBe(0)
    await few.open('op1')
    await frames()
    expect(parseFloat(root.style.height)).toBeGreaterThan(closed + 20 * 28)
    few.destroy()
    const many = new EntryStack(host(), {
      items: items(5_000),
      load: async () => lines(0),
      lines: () => ({ view: 'docs' }),
      height: 'auto',
      maxHeight: 500,
    })
    await frames()
    expect(many.scroller.view).toBe(500)
    expect(bars(many.root)).toBeLessThan(60)
    expect(many.scroller.max).toBeGreaterThan(100_000)
    many.destroy()
  })

  it('opens and closes an entry; a closed entry keeps no lines in the DOM', async () => {
    const sc = host()
    const stack = make(20, sc)
    await stack.open('op1')
    await frames()
    expect(drawn(sc)).toBeGreaterThan(5)
    stack.close('op1')
    await frames()
    expect(drawn(sc)).toBe(0)
    await stack.open('op1')
    await frames()
    expect(drawn(sc)).toBeGreaterThan(5)
    stack.destroy()
  })

  it('goes quiet once an open entry is drawn (no redraw on every frame)', async () => {
    const sc = host()
    const stack = make(20, sc)
    await stack.open('op1')
    await frames(4)
    const raf = window.requestAnimationFrame
    let scheduled = 0
    window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      scheduled++
      return raf(cb)
    }) as typeof window.requestAnimationFrame
    try {
      // let anything pending run, then count what is scheduled with nothing changing
      await new Promise((r) => setTimeout(r, 50))
      scheduled = 0
      await new Promise((r) => setTimeout(r, 200))
      expect(scheduled).toBe(0)
    } finally {
      window.requestAnimationFrame = raf
    }
    stack.destroy()
  })

  it('releases the views of entries far from the window', async () => {
    const live = listenerCount(document, 'click')
    const sc = host()
    const stack = make(200, sc)
    stack.expandAll()
    await frames()
    // pass every entry: each opens as it comes into view
    for (let y = 0; y < 200 * 1000; y += 400) {
      stack.scroller!.scrollTo(y)
      await frames(2)
    }
    expect(live()).toBeLessThan(20)
    stack.destroy()
    expect(live()).toBe(0)
  }, 30_000) // heavy: opens and releases many entries; slow on a loaded machine

  it('one scroller for the stack: the lines of an open entry are drawn by it, at their place', async () => {
    const sc = host()
    const stack = make(50, sc)
    await stack.open('op3')
    await frames()
    expect(sc.querySelectorAll('.lb-vp').length).toBe(1)
    expect(drawn(sc)).toBeGreaterThan(5)
    // the lines of the open entry below the view: scrolled to them, they are drawn
    stack.reveal('op3')
    expect(sc.querySelector('.av-stk-i[data-id="op3"] .lb-pane > [data-k]')).not.toBeNull()
    stack.destroy()
  })

  it('the minimap marks where entries start, and a closed entry with changes by its most severe change', () => {
    const sc = host()
    const its = items(20)
    its[5]!.s = { status: 'changed', counts: [0, 0, 2, 0, 0, 1], changes: [] }
    const stack = new EntryStack(sc, { items: its, load: async () => lines(0), lines: () => ({ view: 'inline' }) })
    const m = (
      stack as unknown as { marks(r: number, t: number, ty: ReadonlySet<number>): { left: Uint8Array; bounds?: Uint8Array } }
    ).marks(200, stack.scroller!.max + 600, new Set([1, 2, 3, 4, 5, 6]))
    expect(m.bounds!.some((x) => x === 1)).toBe(true)
    // non-breaking (3) is its most severe change type
    expect([...m.left].filter((x) => x === 3).length).toBeGreaterThan(0)
    expect([...m.left].some((x) => x === 6)).toBe(false)
    stack.destroy()
  })
})

describe('the stack’s maxWidth', () => {
  it('a number is px, a CSS length as it is; the content centred within it (the whole width by default)', () => {
    const h = host()
    const s = new EntryStack(h, { items: items(3), load: async (e) => lines(Number(e.id.slice(2))), lines: () => ({ view: 'docs' }) })
    const max = () => s.root.style.getPropertyValue('--av-stack-max')
    expect(max()).toBe('')
    s.setMaxWidth(960)
    expect(max()).toBe('960px')
    s.setMaxWidth('70rem')
    expect(max()).toBe('70rem')
    s.setMaxWidth('840')
    expect(max()).toBe('840px')
    s.setMaxWidth(undefined)
    expect(max()).toBe('')
    s.destroy()
    const t = new EntryStack(host(), { items: items(2), load: async () => [], lines: () => ({ view: 'docs' }), maxWidth: '50%' })
    expect(t.root.style.getPropertyValue('--av-stack-max')).toBe('50%')
    t.destroy()
    // the list reads it, centred; nothing else caps it
    const css = fs.readFileSync(path.join(process.cwd(), 'src/dom/styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.includes('.av-stack-list'))
    const own = rules.find((m) => m[1]!.trim() === '.av-stack-list')![2]!
    expect(own).toMatch(/max-width:\s*var\(--av-stack-max,\s*none\)/)
    expect(own).toMatch(/margin:\s*0 auto/)
    for (const m of rules.filter((r) => r[1]!.trim() !== '.av-stack-list')) expect(m[2]).not.toMatch(/max-width/)
  })

  it('bars drawn before the stack is in the page are measured once it is: none overlaps the next (a group heading)', async () => {
    // a story (or a page) builds the stack in a detached element and inserts it afterwards: the first draw cannot
    // measure, and the bars must not keep their estimated height (50 px; these measure 40) once they can
    const detached = document.createElement('div')
    const stack = new EntryStack(detached, {
      items: items(8).map((it, i) => (i === 0 || i === 3 ? { ...it, heading: 'Group ' + i } : it)),
      load: async (e) => lines(Number(e.id.slice(2))),
      lines: () => ({ view: 'docs' }),
      height: 'auto',
      maxHeight: 'none',
    })
    host().append(detached)
    stack.scroller.invalidate()
    await frames()
    const ys = [...detached.querySelectorAll<HTMLElement>('.av-stk-w')].map((w) =>
      parseFloat(/translateY\(([-\d.]+)px\)/.exec(w.style.transform)![1]!),
    )
    expect(ys.length).toBe(8)
    // each bar starts where the one before it ends (BAR px, the helper's height of a bar)
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBe(BAR)
    stack.destroy()
  })
})

// T-26 (api-viewer-next#004): the stacked pane follows the word diff option
describe('T-26 the stacked pane follows setWordDiff', () => {
  const until = async (ok: () => boolean, ms = 4000) => {
    const t0 = Date.now()
    while (!ok()) {
      if (Date.now() - t0 > ms) throw new Error('timed out')
      await new Promise((r) => setTimeout(r, 10))
    }
  }
  it('t26 unset: every open item has .lb-wd', async () => {
    const s = createSession(compared(), { worker: false })
    await s.whenReady()
    const el = host()
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true, pane: 'stacked', expand: 'all' })
    try {
      await until(() => el.querySelectorAll('.av-stk-i .lb-wd').length >= 2)
    } finally {
      v.destroy()
      s.destroy()
    }
  })
  it('t26 disableWordDiff: none; setWordDiff(true) redraws every open item with .lb-wd, false without; documentation (mode after) never has it', async () => {
    const s = createSession(compared(), { worker: false })
    await s.whenReady()
    const el = host()
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true, pane: 'stacked', expand: 'all', disableWordDiff: true })
    try {
      await until(() => el.querySelectorAll('.av-stk-i .lb-md').length >= 2)
      expect(el.querySelectorAll('.lb-wd')).toHaveLength(0)
      v.setWordDiff(true)
      await until(() => el.querySelectorAll('.av-stk-i .lb-wd').length >= 2)
      const items = [...el.querySelectorAll('.av-stk-i')].filter((i) => i.querySelector('.lb-md'))
      expect(items.length).toBeGreaterThanOrEqual(2)
      for (const i of items) expect(i.querySelector('.lb-wd ins.lb-wda'), i.getAttribute('data-id') ?? '').not.toBeNull()
      v.setWordDiff(false)
      await until(() => el.querySelectorAll('.lb-wd').length === 0)
    } finally {
      v.destroy()
      s.destroy()
    }
    const doc = host()
    const s2 = createSession(compared(), { worker: false })
    await s2.whenReady()
    const dv = createViewer(doc, {
      session: s2,
      routing: 'none',
      hideSidebar: true,
      pane: 'stacked',
      expand: 'all',
      initial: { mode: 'after' },
    })
    try {
      await until(() => doc.querySelectorAll('.av-stk-i .lb-md').length >= 2)
      expect(doc.querySelectorAll('.lb-wd')).toHaveLength(0)
    } finally {
      dv.destroy()
      s2.destroy()
    }
  })
})
