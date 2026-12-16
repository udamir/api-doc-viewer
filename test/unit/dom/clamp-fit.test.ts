// Show more only where a description (or a long code value) is cut: fitClamps measures the text against its clamp
// (happy-dom has no layout: the sizes are given here; test/ui/clamp-check.mjs measures them in a browser).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { fitClamps, LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { host } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

/** a clamp as render.ts draws it, its text `h` px tall in a `box` px clamp (an open one: as tall as its text) */
function clamp(height: number | (() => number), box: number, o: { open?: boolean; key?: string; width?: number } = {}) {
  const c = document.createElement('span')
  c.className = `lb-clamp lb-mdc${o.open ? ' lb-open' : ''}`
  c.setAttribute('role', 'button')
  c.tabIndex = 0
  c.setAttribute('aria-expanded', String(!!o.open))
  c.dataset.act = 'more'
  c.dataset.key = o.key ?? 'L1:q'
  c.innerHTML = '<div class="lb-md">text</div><span class="lb-more">Show more</span>'
  const body = c.firstElementChild as HTMLElement
  const h = () => (typeof height === 'number' ? height : height())
  Object.defineProperty(body, 'scrollHeight', { get: h })
  // closed: the clamp's height; open: the text's own
  Object.defineProperty(body, 'clientHeight', { get: () => (c.classList.contains('lb-open') ? h() : Math.min(h(), box)) })
  Object.defineProperty(body, 'clientWidth', { get: () => o.width ?? 300 })
  return c
}
const cell = (...cs: HTMLElement[]) => {
  const d = document.createElement('div')
  d.className = 'lb-c'
  d.append(...cs)
  document.body.append(d)
  return cs
}

describe('Show more where the text is cut', () => {
  it('a text that fits: no button, not a button; a longer one keeps it', () => {
    const [short] = cell(clamp(40, 48))
    const [long] = cell(clamp(120, 48, { key: 'L2:q' }))
    fitClamps([short!, long!])
    expect(short!.hasAttribute('data-fit')).toBe(true)
    expect(short!.getAttribute('role')).toBeNull()
    expect(short!.hasAttribute('tabindex')).toBe(false)
    expect(short!.hasAttribute('aria-expanded')).toBe(false)
    expect(long!.hasAttribute('data-fit')).toBe(false)
    expect(long!.getAttribute('role')).toBe('button')
    expect(long!.getAttribute('aria-expanded')).toBe('false')
  })

  it('open: Show less only while it would be cut closed; measured closed, left open', () => {
    const [wide] = cell(clamp(40, 48, { open: true }))
    const [narrow] = cell(clamp(120, 48, { open: true, key: 'L2:q' }))
    fitClamps([wide!, narrow!])
    expect(wide!.hasAttribute('data-fit')).toBe(true)
    expect(narrow!.hasAttribute('data-fit')).toBe(false)
    expect(narrow!.getAttribute('aria-expanded')).toBe('true')
    expect(wide!.classList.contains('lb-open') && narrow!.classList.contains('lb-open')).toBe(true)
  })

  it('a resize: a text cut before fits now, and the other way round', () => {
    let h = 120
    const [c] = cell(clamp(() => h, 48))
    fitClamps([c!])
    expect(c!.hasAttribute('data-fit')).toBe(false)
    h = 40
    fitClamps([c!])
    expect(c!.hasAttribute('data-fit')).toBe(true)
    h = 120
    fitClamps([c!])
    expect(c!.getAttribute('role')).toBe('button')
  })

  it('inline: an old and a new value in one cell share the button, cut when either is', () => {
    const [old, now] = cell(clamp(40, 48), clamp(120, 48))
    fitClamps([old!, now!])
    expect(old!.hasAttribute('data-fit')).toBe(false)
    expect(now!.hasAttribute('data-fit')).toBe(false)
    const [a, b] = cell(clamp(40, 48, { key: 'L3:q' }), clamp(30, 48, { key: 'L3:q' }))
    fitClamps([a!, b!])
    expect(a!.hasAttribute('data-fit') && b!.hasAttribute('data-fit')).toBe(true)
  })

  it('a clamp not laid out (hidden, no width) is left as it is', () => {
    const [c] = cell(clamp(40, 48, { width: 0 }))
    fitClamps([c!])
    expect(c!.hasAttribute('data-fit')).toBe(false)
    expect(c!.getAttribute('role')).toBe('button')
  })
})

// ---- word diff (api-viewer-next#004): the clamp holds the merged text; Show more counts the marks behind it ----------
const HEAD = 'Lorem ipsum dolor sit amet, consectetur. '.repeat(14)
/** 600 characters, two edits after character 400 */
const OLD600 = HEAD + 'The red car and the blue boat stay here.'
const NEW600 = HEAD + 'The green car and the blue ship stay here.'
const LINKED = (tail: string) => HEAD + tail
const wdoc = (o: string, n: string) => parseLines(['=_0 n:Event', `~a1 -q:${o} | +q:${n}`, '=_1 n:id | t:string'].join('\n'))
const wpane = (view: ViewMode, o: string, n: string, more = new Set<string>()) =>
  Pane(
    layout(wdoc(o, n), view),
    { view, style: DEFAULT_STYLE, more, words: (b: string, a: string) => wordDiffHtml(b, a) } as RenderContext,
    ['v1', 'v2'],
  )
const html = (s: string) => {
  const d = document.createElement('div')
  d.innerHTML = s
  return d
}

describe('T-18 the clamp on the merged text', () => {
  it('t18 inline: one clamp with the line key, no :old, the merged text inside', () => {
    expect(OLD600.length).toBeGreaterThan(550)
    const d = html(wpane('inline', OLD600, NEW600))
    expect(d.querySelector('.lb-qrep')).toBeNull()
    const clamps = d.querySelectorAll('.lb-clamp.lb-mdc')
    expect(clamps).toHaveLength(1)
    const key = d.querySelector('.lb-r[data-k]:has(.lb-clamp)')!.getAttribute('data-k')! + ':q'
    expect(clamps[0]!.getAttribute('data-key')).toBe(key)
    expect(clamps[0]!.getAttribute('data-key')).not.toContain(':old')
    expect(clamps[0]!.querySelector('.lb-md.lb-wd ins.lb-wda')?.textContent).toBe('green')
    expect(clamps[0]!.querySelector('.lb-md.lb-wd del.lb-wdr')?.textContent).toBe('red')
    expect(clamps[0]!.querySelector('.lb-more')?.textContent).toBe('Show more')
    expect(clamps[0]!.getAttribute('role')).toBe('button')
  })
  it('t18 side by side: both clamps share the key and one more action opens both', () => {
    const closed = html(wpane('side-by-side', OLD600, NEW600))
    const keys = [...closed.querySelectorAll('.lb-clamp.lb-mdc')].map((c) => c.getAttribute('data-key'))
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
    expect(closed.querySelector('.lb-cb .lb-clamp .lb-wd del')).not.toBeNull()
    expect(closed.querySelector('.lb-ca .lb-clamp .lb-wd ins')).not.toBeNull()
    const open = html(wpane('side-by-side', OLD600, NEW600, new Set([keys[0]!])))
    expect([...open.querySelectorAll('.lb-clamp')].map((c) => c.classList.contains('lb-open'))).toEqual([true, true])
    expect([...open.querySelectorAll('.lb-more')].map((c) => c.textContent)).toEqual(['Show less', 'Show less'])
  })
  it('t18 side by side in a LinesView: a click on one Show more opens both columns, and again closes both', () => {
    const h = host()
    const v = new LinesView(h, wdoc(OLD600, NEW600), { view: 'side-by-side' })
    const open = () => [...h.querySelectorAll('.lb-clamp.lb-mdc')].map((c) => c.classList.contains('lb-open'))
    expect(open()).toEqual([false, false])
    h.querySelector<HTMLElement>('.lb-cb .lb-clamp')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(open()).toEqual([true, true])
    h.querySelector<HTMLElement>('.lb-ca .lb-clamp')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(open()).toEqual([false, false])
    v.destroy()
  })
  it('a pointer click on the clamped text does nothing; one on Show more opens and closes it', () => {
    const h = host()
    const v = new LinesView(h, wdoc(OLD600, NEW600), { view: 'side-by-side' })
    const open = () => [...h.querySelectorAll('.lb-clamp.lb-mdc')].map((c) => c.classList.contains('lb-open'))
    const press = (el: Element) => {
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, detail: 1 }))
    }
    press(h.querySelector('.lb-cb .lb-clamp > :not(.lb-more)')!)
    expect(open()).toEqual([false, false])
    press(h.querySelector('.lb-cb .lb-clamp > .lb-more')!)
    expect(open()).toEqual([true, true])
    press(h.querySelector('.lb-ca .lb-clamp > :not(.lb-more)')!)
    expect(open()).toEqual([true, true])
    press(h.querySelector('.lb-ca .lb-clamp > .lb-more')!)
    expect(open()).toEqual([false, false])
    v.destroy()
  })
  it('t18 fitClamps keeps the button when the merged text is cut and drops it when it fits', () => {
    const [cut] = cell(clamp(120, 48))
    const [fits] = cell(clamp(40, 48, { key: 'L9:q' }))
    cut!.firstElementChild!.classList.add('lb-wd')
    fits!.firstElementChild!.classList.add('lb-wd')
    fitClamps([cut!, fits!])
    expect(cut!.hasAttribute('data-fit')).toBe(false)
    expect(cut!.getAttribute('role')).toBe('button')
    expect(fits!.hasAttribute('data-fit')).toBe(true)
    expect(fits!.getAttribute('role')).toBeNull()
  })
  for (const view of ['inline', 'side-by-side'] as const)
    it(`t18 ${view} with a link in the merged text: role, tabindex and aria-expanded move to .lb-more`, () => {
      const o = LINKED('See [the guide](https://a.example.com/g) for the red boat.')
      const n = LINKED('See [the guide](https://a.example.com/g) for the green boat.')
      const d = html(wpane(view, o, n))
      const clamps = [...d.querySelectorAll('.lb-clamp.lb-mdc')]
      expect(clamps).toHaveLength(view === 'inline' ? 1 : 2)
      for (const c of clamps) {
        expect(c.querySelector('.lb-wd a[data-av-link]')).not.toBeNull()
        expect(c.getAttribute('role')).toBeNull()
        expect(c.hasAttribute('tabindex')).toBe(false)
        expect(c.hasAttribute('aria-expanded')).toBe(false)
        expect(c.getAttribute('data-act')).toBe('more')
        const more = c.querySelector(':scope > .lb-more')!
        expect(more.getAttribute('role')).toBe('button')
        expect(more.getAttribute('tabindex')).toBe('0')
        expect(more.getAttribute('aria-expanded')).toBe('false')
      }
    })
  it('t18 a click on a link inside the merged text does not toggle Show more; one on Show more or the text does', () => {
    const o = LINKED('See [the guide](https://a.example.com/g) for the red boat.')
    const n = LINKED('See [the guide](https://b.example.com/g) for the red boat.')
    const h = host()
    const v = new LinesView(h, wdoc(o, n), { view: 'inline' })
    const link = h.querySelector<HTMLElement>('.lb-clamp .lb-wd ins a[data-av-link], .lb-clamp .lb-wd a[data-av-link]')!
    expect(link).not.toBeNull()
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(h.querySelector('.lb-clamp')!.classList.contains('lb-open')).toBe(false)
    h.querySelector<HTMLElement>('.lb-clamp > .lb-more')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(h.querySelector('.lb-clamp')!.classList.contains('lb-open')).toBe(true)
    v.destroy()
  })
})

/** a merged-text clamp whose marks lie at the given tops (px from the clamp's top); the clamp is 48 px tall closed */
function marked(tops: { ins?: number[]; del?: number[]; s?: number[] }, o: { open?: boolean } = {}) {
  const c = clamp(300, 48, { open: o.open })
  const body = c.firstElementChild as HTMLElement
  body.className = 'lb-tk-q lb-md lb-wd'
  c.querySelector('.lb-more')!.textContent = o.open ? 'Show less' : 'Show more'
  const mk = (tag: string, cls: string, tops: number[] = []) =>
    tops.map((t) => `<${tag}${cls ? ` class="${cls}"` : ''} data-top="${t}">x${t}</${tag}>`).join(' ')
  body.innerHTML = `<p>${mk('ins', 'lb-wda', tops.ins)} ${mk('del', 'lb-wdr', tops.del)} ${mk('s', '', tops.s)}</p>`
  const rect = (top: number) => ({ top, bottom: top + 18, height: 18, left: 0, right: 100, width: 100, x: 0, y: top }) as DOMRect
  body.getBoundingClientRect = () => rect(0)
  for (const m of body.querySelectorAll<HTMLElement>('[data-top]')) m.getBoundingClientRect = () => rect(Number(m.dataset.top))
  return c
}

describe('T-19 Show more counts the marks behind it', () => {
  it('t19 closed: +1 −1 for the marks below the clamp, none for those above; class and title as the value lists', () => {
    const [c] = cell(marked({ ins: [10, 120], del: [30, 200] }))
    fitClamps([c!])
    const more = c!.querySelector<HTMLElement>('.lb-more')!
    expect(more.textContent).toBe('Show more +1 −1')
    expect(more.classList.contains('lb-mchg')).toBe(true)
    expect(more.querySelector('.lb-mk-add')?.textContent).toBe('+1')
    expect(more.querySelector('.lb-mk-rem')?.textContent).toBe('−1')
    expect(more.title).toBe('1 added, 1 removed below')
  })
  it('t19 only one kind: the other is left out; an author strikethrough is never counted', () => {
    const [c] = cell(marked({ ins: [100, 150], s: [120, 300] }))
    fitClamps([c!])
    const more = c!.querySelector<HTMLElement>('.lb-more')!
    expect(more.textContent).toBe('Show more +2')
    expect(more.title).toBe('2 added below')
  })
  it('t19 open: Show less and no count; no marks below: plain Show more', () => {
    const [open] = cell(marked({ ins: [100], del: [200] }, { open: true }))
    const [none] = cell(marked({ ins: [10], del: [20] }))
    const [counted] = cell(marked({ ins: [100] }))
    fitClamps([open!, none!, counted!])
    expect(counted!.querySelector('.lb-more')!.textContent).toBe('Show more +1')
    const o = open!.querySelector<HTMLElement>('.lb-more')!
    expect(o.textContent).toBe('Show less')
    expect(o.classList.contains('lb-mchg')).toBe(false)
    const n = none!.querySelector<HTMLElement>('.lb-more')!
    expect(n.textContent).toBe('Show more')
    expect(n.classList.contains('lb-mchg')).toBe(false)
  })
  it('t19 a description that is not a word diff keeps its plain Show more', () => {
    const [c] = cell(clamp(300, 48))
    fitClamps([c!])
    expect(c!.querySelector('.lb-more')!.textContent).toBe('Show more')
  })
  it('t19 a merged text with a link counts on the .lb-more beside the clamp', () => {
    const [c] = cell(marked({ ins: [100] }))
    c!.classList.add('lb-lk')
    c!.removeAttribute('role')
    fitClamps([c!])
    expect(c!.querySelector<HTMLElement>(':scope > .lb-more')!.textContent).toBe('Show more +1')
  })
})
