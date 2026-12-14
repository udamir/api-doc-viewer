// The examples block's control row (#002, owner's request "move JSON | YAML to the row of Before | After | Diff"):
// the heading holds only its title or its tabs; one row at the top of the Examples content holds the one JSON | YAML
// and, in a comparison, the one Before | After | Diff, and both apply to every example of the block.
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import type { ExampleItem } from '../../../src/lines/examples'
import { readStyle } from '../../../src/lines/style'

beforeEach(() => localStorage.clear())
afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

const item = (where: string, value: unknown, title?: string): ExampleItem => ({
  where,
  ...(title ? { title } : {}),
  generated: false,
  parts: [{ label: '', value: typeof value === 'string' ? value : JSON.stringify(value) }],
})
const mount = (o: Parameters<typeof createExamples>[1]) => {
  const el = document.createElement('div')
  document.body.append(el)
  return createExamples(el, o)
}
const BAR = '.lb-xbar'
const code = (sec: Element) => [...sec.querySelectorAll('.lb-xd-code')].map((c) => c.textContent).join('\n')
const items = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.lb-ex-i')]
const side = (root: HTMLElement, tab: string) => root.querySelector<HTMLElement>(`${BAR} [data-act="ex-side"][data-tab="${tab}"]`)!
/** a comparison: two places, each changed */
const changed = () =>
  mount({
    diff: {
      before: [item('Request', { name: 'Rex' }), item('200 OK', { id: 1 })],
      after: [item('Request', { name: 'Max' }), item('200 OK', { id: 2 })],
    },
  })

describe('the control row', () => {
  it('the heading holds only its title; one row under it holds JSON | YAML and Before | After | Diff', () => {
    const b = changed()
    const hd = b.root.querySelector('.lb-xs-hd')!
    expect(hd.querySelector('.lb-xfmt, .lb-xseg')).toBeNull()
    expect(b.root.querySelectorAll(BAR).length).toBe(1)
    const bar = b.root.querySelector(BAR)!
    // right under the heading, before the first example
    expect(hd.nextElementSibling).toBe(bar)
    expect(bar.querySelectorAll('.lb-xfmt').length).toBe(1)
    expect(bar.querySelectorAll('[data-act="ex-side"]').length).toBe(3)
    // one control for the block: no example carries its own
    expect(b.root.querySelectorAll('.lb-xfmt').length).toBe(1)
    expect(b.root.querySelectorAll('[data-act="ex-side"]').length).toBe(3)
    // the per-example titles stay
    expect(items(b.root).map((s) => s.querySelector('.lb-xs-t')!.textContent)).toEqual(['Request', '200 OK'])
    b.destroy()
  })

  it('Before | After | Diff (Diff at the start) chooses what every example shows', () => {
    const b = changed()
    expect(side(b.root, 'diff').getAttribute('aria-checked')).toBe('true')
    side(b.root, 'before').click()
    expect(side(b.root, 'before').getAttribute('aria-checked')).toBe('true')
    const [req, res] = items(b.root)
    expect(code(req!)).toContain('"name": "Rex"')
    expect(code(req!)).not.toContain('Max')
    expect(code(res!)).toContain('"id": 1')
    side(b.root, 'after').click()
    const [req2, res2] = items(b.root)
    expect(code(req2!)).toContain('"name": "Max"')
    expect(code(req2!)).not.toContain('Rex')
    expect(code(res2!)).toContain('"id": 2')
    b.destroy()
  })

  it('JSON | YAML on the row switches every example and stays page-wide', () => {
    const b = changed()
    side(b.root, 'after').click()
    b.root.querySelector<HTMLElement>(`${BAR} [data-act="ex-fmt"][data-fmt="yaml"]`)!.click()
    expect(readStyle().exampleFormatPick).toBe('yaml')
    const [req, res] = items(b.root)
    expect(code(req!)).toBe('name: Max')
    expect(code(res!)).toBe('id: 2')
    // the side chosen is kept when the format changes
    expect(side(b.root, 'after').getAttribute('aria-checked')).toBe('true')
    b.destroy()
  })

  it('a document (no comparison): the row holds only JSON | YAML; no JSON value: no row', () => {
    const b = mount({ items: [item('Request', { a: 1 }), item('200 OK', { b: 2 })] })
    const bar = b.root.querySelector(BAR)!
    expect(bar.querySelector('.lb-xfmt')).not.toBeNull()
    expect(bar.querySelector('[data-act="ex-side"]')).toBeNull()
    b.destroy()
    const t = mount({ items: [item('Request', 'plain text')] })
    expect(t.root.querySelector(BAR)).toBeNull()
    t.destroy()
  })

  it('a comparison whose examples did not change: no Before | After | Diff', () => {
    const b = mount({ diff: { before: [item('Request', { a: 1 })], after: [item('Request', { a: 1 })] } })
    expect(b.root.querySelector(`${BAR} [data-act="ex-side"]`)).toBeNull()
    expect(b.root.querySelector(`${BAR} .lb-xfmt`)).not.toBeNull()
    b.destroy()
  })

  it('ARIA and keys: two labelled radio groups; ← / → move and choose, the focus stays on the row', () => {
    const b = changed()
    const groups = [...b.root.querySelectorAll(`${BAR} [role="radiogroup"]`)].map((g) => g.getAttribute('aria-label'))
    expect(groups).toEqual(['Show each example', 'Show the value as'])
    expect(b.root.querySelector(BAR)!.getAttribute('role')).toBe('group')
    expect(b.root.querySelector(BAR)!.getAttribute('aria-label')).toBe('Examples view')
    const diff = side(b.root, 'diff')
    diff.focus()
    diff.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }))
    expect(side(b.root, 'after').getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(side(b.root, 'after'))
    b.destroy()
  })

  it('the side chosen is kept for new examples (another entry)', () => {
    const b = changed()
    side(b.root, 'before').click()
    b.setItems({ before: [item('Request', { k: 1 })], after: [item('Request', { k: 2 })] })
    expect(side(b.root, 'before').getAttribute('aria-checked')).toBe('true')
    expect(code(items(b.root)[0]!)).toContain('"k": 1')
    expect(code(items(b.root)[0]!)).not.toContain('"k": 2')
    b.destroy()
  })
})
