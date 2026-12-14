// Word diff in the lines (api-viewer-next#004 Phase 2): T-10 a fallback draws today's display, T-15 the option off is
// today's output, T-16 inline merged text, T-17 side by side both sides marked; the per-view cache and the anchor on a
// toggle (design.md § LinesView).
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { canon } from '../../helpers/word-diff'
import { frames, host, LINE } from '../../helpers/geometry'

// counts the differ's calls (the per-view cache)
const calls = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../src/core/word-diff', async (orig) => {
  const m = await orig<typeof import('../../../src/core/word-diff')>()
  return {
    ...m,
    wordDiffHtml: (...a: Parameters<typeof m.wordDiffHtml>) => {
      calls.n++
      return m.wordDiffHtml(...a)
    },
  }
})

afterEach(() => {
  document.body.innerHTML = ''
  calls.n = 0
})

const SMALL = ["The pet's name, as the owner calls it.", "The pet's name, as the owner calls it (max 40 chars)."] as const
const BOTH = ['Returns the list of pets owned by the current user.', 'Returns the list of pets owned by the authenticated user.'] as const
const REWRITE = ['Deletes the pet from the store permanently.', 'Lists every order placed by customers this month.'] as const
const doc = (old: string, now: string) => parseLines(['=_0 n:Event', `~a1 -q:${old} | +q:${now}`, '=_1 n:id | t:string'].join('\n'))
const els = (html: string) => {
  const d = document.createElement('div')
  d.innerHTML = html
  return d
}
/** a context with the differ (as LinesView builds it) or without */
const ctx = (view: ViewMode, words: boolean, more = new Set<string>()) =>
  ({ view, style: DEFAULT_STYLE, more, ...(words ? { words: (b: string, a: string) => wordDiffHtml(b, a) } : {}) }) as RenderContext
const pane = (view: ViewMode, [o, n]: readonly [string, string], words: boolean, more?: Set<string>) =>
  Pane(layout(doc(o, n), view), ctx(view, words, more), ['v1', 'v2'])
const row = (d: Element) => [...d.querySelectorAll('.lb-r')].find((r) => r.querySelector('.lb-tk-q'))!

describe('T-16 inline: one merged text', () => {
  it('t16 one .lb-wd with the added words marked, no lb-qrep, no whole-block colour, the row keeps its tint', () => {
    const d = els(pane('inline', SMALL, true))
    expect(d.querySelector('.lb-qrep')).toBeNull()
    const q = d.querySelectorAll('.lb-tk-q')
    expect(q).toHaveLength(1)
    expect(q[0]!.matches('.lb-tk-q.lb-md.lb-wd')).toBe(true)
    expect(q[0]!.classList.contains('lb-ins') || q[0]!.classList.contains('lb-del')).toBe(false)
    // as happy-dom serialises it (`&#39;` written back as `'`)
    expect(q[0]!.innerHTML).toBe(canon('<p>The pet&#39;s name, as the owner calls it<ins class="lb-wda"> (max 40 chars)</ins>.</p>'))
    expect(row(d).classList.contains('lb-r-chg')).toBe(true)
  })
  it('t16 removed and added words in one text', () => {
    const q = els(pane('inline', BOTH, true)).querySelector('.lb-wd')!
    expect(q.querySelector('del.lb-wdr')?.textContent).toBe('current')
    expect(q.querySelector('ins.lb-wda')?.textContent).toBe('authenticated')
  })
  it("t16 a description only added or only removed keeps today's display", () => {
    const only = parseLines(['=_0 n:Event', '+a1 +q:A new description here.', '=_1 n:id | t:string'].join('\n'))
    const html = Pane(layout(only, 'inline'), ctx('inline', true), ['v1', 'v2'])
    expect(html).not.toContain('lb-wd')
  })
  it('t16 a LinesView draws it by default and with disableWordDiff false, not with disableWordDiff, not in docs', () => {
    const on = (o: Partial<ConstructorParameters<typeof LinesView>[2]>) => {
      const h = host()
      const v = new LinesView(h, doc(...SMALL), { view: 'inline', ...o })
      const wd = h.querySelectorAll('.lb-wd').length
      v.destroy()
      return wd
    }
    expect(on({})).toBe(1)
    expect(on({ disableWordDiff: false })).toBe(1)
    expect(on({ disableWordDiff: true })).toBe(0)
    const h = host()
    const v = new LinesView(h, parseLines('=_0 n:Event\n=_1 n:id | q:Some text here'), { view: 'docs' })
    expect(h.querySelectorAll('.lb-wd')).toHaveLength(0)
    v.destroy()
  })
})

describe('T-17 side by side: each column marks its own side', () => {
  it('t17 left: only removed words; right: only added words; each column is its own text', () => {
    const d = els(pane('side-by-side', BOTH, true))
    const [l, r] = [d.querySelector('.lb-cb .lb-wd')!, d.querySelector('.lb-ca .lb-wd')!]
    expect(l.querySelector('ins')).toBeNull()
    expect(l.querySelector('del.lb-wdr')?.textContent).toBe('current')
    expect(r.querySelector('del')).toBeNull()
    expect(r.querySelector('ins.lb-wda')?.textContent).toBe('authenticated')
    expect(l.textContent).toBe(BOTH[0])
    expect(r.textContent).toBe(BOTH[1])
    for (const c of [l, r]) expect(c.classList.contains('lb-ins') || c.classList.contains('lb-del')).toBe(false)
    expect(d.querySelector('.lb-qrep')).toBeNull()
  })
  it('t17 the small edit: the left column has no marks at all, the right one the added words', () => {
    const d = els(pane('side-by-side', SMALL, true))
    expect(d.querySelector('.lb-cb .lb-wd')!.innerHTML).toBe(canon('<p>The pet&#39;s name, as the owner calls it.</p>'))
    expect(d.querySelector('.lb-ca .lb-wd')!.innerHTML).toBe(
      canon('<p>The pet&#39;s name, as the owner calls it<ins class="lb-wda"> (max 40 chars)</ins>.</p>'),
    )
  })
  it('t17 several descriptions on one line pair k-th with k-th', () => {
    const two = parseLines(
      ['=_0 n:Event', `~a1 -q:${BOTH[0]} | +q:${BOTH[1]} | -q:${SMALL[0]} | +q:${SMALL[1]}`, '=_1 n:id | t:string'].join('\n'),
    )
    const d = els(Pane(layout(two, 'side-by-side'), ctx('side-by-side', true), ['v1', 'v2']))
    expect(d.querySelectorAll('.lb-cb .lb-wd')).toHaveLength(2)
    expect(d.querySelectorAll('.lb-ca .lb-wd')).toHaveLength(2)
    const after = [...d.querySelectorAll('.lb-ca .lb-wd')].map((x) => x.textContent)
    expect(after).toEqual([BOTH[1], SMALL[1]])
  })
})

describe("T-10 a fallback draws today's display", () => {
  for (const view of ['inline', 'side-by-side'] as const) {
    it(`t10 ${view}: a rewrite is drawn exactly as with the option off, and the differ was asked`, () => {
      const asked = vi.fn((b: string, a: string) => wordDiffHtml(b, a))
      const on = Pane(layout(doc(...REWRITE), view), { ...ctx(view, false), words: asked } as RenderContext, ['v1', 'v2'])
      expect(asked).toHaveBeenCalled()
      expect(asked.mock.results[0]!.value.fallback).toBe(true)
      expect(on).toBe(pane(view, REWRITE, false))
      expect(on).not.toContain('lb-wd')
      expect(on).toContain(view === 'inline' ? 'lb-qrep' : 'lb-ca')
    })
  }
  it('t10 a line mixing a rewrite and a small edit draws each its own way', () => {
    const two = parseLines(['=_0 n:Event', `~a1 -q:${REWRITE[0]} | +q:${REWRITE[1]}`, `~a1 -q:${BOTH[0]} | +q:${BOTH[1]}`].join('\n'))
    const d = els(Pane(layout(two, 'inline'), ctx('inline', true), ['v1', 'v2']))
    expect(d.querySelectorAll('.lb-qrep')).toHaveLength(1)
    expect(d.querySelectorAll('.lb-wd')).toHaveLength(1)
  })
})

describe("T-15 the option off is today's output", () => {
  const LONG_OLD = 'Old words. '.repeat(20).trim()
  const LONG_NEW = 'New words. '.repeat(20).trim()
  const pairs: [string, string][] = [['Short old.', 'Short new.'], [LONG_OLD, LONG_NEW], ['Short old.', LONG_NEW], [...BOTH]]
  for (const view of ['inline', 'side-by-side'] as const)
    it(`t15 ${view}: no differ in the context draws the markup of every inline-description case, unchanged`, () => {
      for (const [o, n] of pairs) {
        const off = pane(view, [o, n], false)
        expect(off).not.toContain('lb-wd')
        expect(off).toBe(Pane(layout(doc(o, n), view), { view, style: DEFAULT_STYLE, more: new Set<string>() }, ['v1', 'v2']))
        // today's shape: stacked parts inline, one block per column side by side
        if (view === 'inline') expect(els(off).querySelectorAll('.lb-qrep > *')).toHaveLength(2)
      }
    })
  it('t15 a LinesView with disableWordDiff never asks the differ and draws the same HTML as the plain Pane', () => {
    const html = (o: object) => {
      const h = host()
      const v = new LinesView(h, doc(...BOTH), { view: 'inline', ...o })
      const out = h.innerHTML.replace(/lb-vp-\d+/g, 'lb-vp')
      v.destroy()
      h.remove()
      return out
    }
    const off = html({ disableWordDiff: true })
    expect(calls.n).toBe(0)
    expect(off).toContain('lb-qrep')
    expect(off).not.toContain('lb-wd')
    // and the default (on) is a different drawing
    const unset = html({})
    expect(unset).not.toBe(off)
    expect(html({ disableWordDiff: false })).toBe(unset)
    expect(calls.n).toBeGreaterThan(0)
  })
})

describe('the per-view cache and the toggle', () => {
  it('t16 the differ runs once per pair of descriptions, over redraws and view changes; new lines clear the cache', () => {
    const h = host()
    const v = new LinesView(h, doc(...BOTH), { view: 'inline' })
    expect(h.querySelectorAll('.lb-wd')).toHaveLength(1)
    expect(calls.n).toBe(1)
    v.update({ view: 'side-by-side' })
    v.update({ view: 'inline' })
    v.update({ labels: ['a', 'b'] })
    expect(calls.n).toBe(1)
    v.update({ lines: doc(...BOTH) })
    expect(h.querySelectorAll('.lb-wd')).toHaveLength(1)
    expect(calls.n).toBe(2)
    v.destroy()
  })
  it('t16 update({ disableWordDiff }) turns it off and on live', () => {
    const h = host()
    const v = new LinesView(h, doc(...BOTH), { view: 'inline' })
    expect(h.querySelector('.lb-wd')).not.toBeNull()
    v.update({ disableWordDiff: true })
    expect(h.querySelector('.lb-wd')).toBeNull()
    expect(h.querySelector('.lb-qrep')).not.toBeNull()
    v.update({ disableWordDiff: false })
    expect(h.querySelector('.lb-wd')).not.toBeNull()
    expect(h.querySelector('.lb-qrep')).toBeNull()
    v.destroy()
  })
  it('t16 a changed option keeps the line at the top: the anchor is captured before the redraw, an unchanged one does nothing', async () => {
    const lines = parseLines(
      [
        '=_0 n:Event',
        ...Array.from({ length: 300 }, (_, i) => `~a1 -q:The pet ${i} name is old here. | +q:The pet ${i} name is new here.`),
      ].join('\n'),
    )
    const h = host()
    const v = new LinesView(h, lines, { view: 'inline', disableWordDiff: true })
    v.scrollTo({ px: 150 * LINE })
    await frames()
    // the window settles first: the first redraws after a scroll move the overscan's first line as measured heights
    // replace estimates (L117, L115, L114 on no-op updates here), whatever the option
    for (let i = 0; i < 3; i++) v.update({ labels: ['v1', 'v2'] })
    await frames()
    const top = () => h.querySelector<HTMLElement>('.lb-pane > [data-k]')!.dataset.k
    const before = top()
    expect(before).not.toBe('L0')
    const order: string[] = []
    const priv = v as unknown as { captureAnchor: () => void; render: () => void }
    const [anchor, render] = [priv.captureAnchor.bind(v), priv.render.bind(v)]
    priv.captureAnchor = () => {
      order.push('anchor')
      anchor()
    }
    priv.render = () => {
      order.push('render')
      render()
    }
    v.update({ disableWordDiff: true })
    expect(order).not.toContain('anchor')
    order.length = 0
    v.update({ disableWordDiff: false })
    expect(order.slice(0, 2)).toEqual(['anchor', 'render'])
    await frames()
    expect(top()).toBe(before)
    expect(h.querySelector('.lb-wd')).not.toBeNull()
    v.destroy()
  })
})
