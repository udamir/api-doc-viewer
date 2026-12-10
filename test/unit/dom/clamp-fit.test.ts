// Show more only where a description (or a long code value) is cut: fitClamps measures the text against its clamp
// (happy-dom has no layout: the sizes are given here; test/ui/clamp-check.mjs measures them in a browser).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { fitClamps } from '../../../src/lines/view'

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
