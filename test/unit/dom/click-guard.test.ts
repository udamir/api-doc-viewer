// Selecting text is not a click: a drag over a line (the pointer moved, or a selection made), a double click (it selects
// a word) or a triple click (the line) leaves every line, bar and row as it was; a plain click on the chevron and the
// keyboard still open and close. Only the chevron opens or closes: a click on the line's text does nothing.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ClickGuard, selectionIn } from '../../../src/lines/click-guard'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { host } from '../../helpers/geometry'

afterEach(() => {
  document.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

const down = (el: Element, x = 10, y = 10) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }))
const click = (el: Element, o: { x?: number; y?: number; detail?: number } = {}) =>
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, clientX: o.x ?? 10, clientY: o.y ?? 10, detail: o.detail ?? 1 }),
  )
const select = (el: Node) => {
  const r = document.createRange()
  r.selectNodeContents(el)
  const s = document.getSelection()!
  s.removeAllRanges()
  s.addRange(r)
}

describe('ClickGuard', () => {
  it('a plain click acts; the keyboard (detail 0) always acts', () => {
    const root = host()
    const g = new ClickGuard(root)
    down(root)
    expect(g.allow(new MouseEvent('click', { detail: 1, clientX: 10, clientY: 10 }))).toBe(true)
    expect(g.allow(new MouseEvent('click', { detail: 0 }))).toBe(true)
  })

  it('a drag (the pointer moved) does not act', () => {
    const root = host()
    const g = new ClickGuard(root)
    down(root, 10, 10)
    expect(g.allow(new MouseEvent('click', { detail: 1, clientX: 60, clientY: 12 }))).toBe(false)
  })

  it('a click that ends with new text selected in the component does not act; a selection elsewhere does not count', () => {
    const root = host()
    root.textContent = 'some text to select'
    const g = new ClickGuard(root)
    down(root)
    select(root.firstChild!)
    expect(selectionIn(root)).toBe('some text to select')
    expect(g.allow(new MouseEvent('click', { detail: 1, clientX: 10, clientY: 10 }))).toBe(false)
    // the same selection already there at pointerdown (a click on an unselectable bar): it acts
    down(root)
    expect(g.allow(new MouseEvent('click', { detail: 1, clientX: 10, clientY: 10 }))).toBe(true)
    // a selection outside the component
    const other = host()
    other.textContent = 'elsewhere'
    down(root)
    select(other.firstChild!)
    expect(selectionIn(root)).toBe('')
    expect(g.allow(new MouseEvent('click', { detail: 1, clientX: 10, clientY: 10 }))).toBe(true)
  })

  it('a double click acts twice (a toggle ends where it began), a triple click not a third time', () => {
    const root = host()
    const g = new ClickGuard(root)
    down(root, 0, 0)
    expect(g.allow(new MouseEvent('click', { detail: 1 }))).toBe(true)
    down(root, 0, 0)
    expect(g.allow(new MouseEvent('click', { detail: 2 }))).toBe(true)
    down(root, 0, 0)
    expect(g.allow(new MouseEvent('click', { detail: 3 }))).toBe(false)
    // a double click whose first click did not act (a drag): its second does not act either
    down(root, 0, 0)
    expect(g.allow(new MouseEvent('click', { detail: 1, clientX: 40, clientY: 0 }))).toBe(false)
    expect(g.allow(new MouseEvent('click', { detail: 2 }))).toBe(false)
  })
})

describe('in a lines view', () => {
  const DSL = ['=_0 n:pet | t:object', '=_1 n:id | t:integer', '=_1 n:name | t:string'].join('\n')
  const view = () => {
    const el = host()
    el.style.height = '400px'
    new LinesView(el, parseLines(DSL), { view: 'docs', legend: false, height: 'auto', maxHeight: 'none', scroll: 'none' })
    const row = () => el.querySelector<HTMLElement>('[data-act="toggle"]')!
    const chev = () => row().querySelector<HTMLElement>('.lb-nbc')!
    return { el, row, chev, open: () => row().getAttribute('aria-expanded') === 'true' }
  }

  it('a plain click on the chevron closes and opens the line', () => {
    const v = view()
    expect(v.open()).toBe(true)
    down(v.chev())
    click(v.chev())
    expect(v.open()).toBe(false)
    down(v.chev())
    click(v.chev())
    expect(v.open()).toBe(true)
  })

  it('a plain click on the line, not on its chevron, leaves it as it was', () => {
    const v = view()
    const name = v.row().querySelector<HTMLElement>('.lb-tk-n')!
    for (const target of [v.row(), name]) {
      down(target)
      click(target)
      expect(v.open()).toBe(true)
    }
    // closed, the same: a click on the line does not open it
    down(v.chev())
    click(v.chev())
    expect(v.open()).toBe(false)
    down(name)
    click(v.row().querySelector<HTMLElement>('.lb-tk-n')!)
    expect(v.open()).toBe(false)
  })

  it('a click from an assistive technology (detail 0) on the line toggles it', () => {
    const v = view()
    v.row().click()
    expect(v.open()).toBe(false)
  })

  it('dragging over the line to select its text leaves it open', () => {
    const v = view()
    down(v.row(), 10, 10)
    select(v.row())
    click(v.row(), { x: 120, y: 11 })
    expect(v.open()).toBe(true)
  })

  it('a selection made without moving (the click ends with text selected) leaves it open', () => {
    const v = view()
    down(v.row())
    select(v.row())
    click(v.row())
    expect(v.open()).toBe(true)
  })

  it('a double click (select a word) and a triple click (select the line) leave it open', () => {
    const v = view()
    for (const detail of [1, 2]) {
      down(v.chev())
      click(v.chev(), { detail })
    }
    expect(v.open()).toBe(true)
    for (const detail of [1, 2, 3]) {
      down(v.chev())
      click(v.chev(), { detail })
    }
    expect(v.open()).toBe(true)
  })

  it('a section bar (Request) opens and closes from its chevron only; Enter on the bar toggles it', () => {
    const el = host()
    el.style.height = '400px'
    new LinesView(el, parseLines(['S=0 Request', '=_0 n:id | t:integer'].join('\n')), {
      view: 'docs',
      legend: false,
      height: 'auto',
      maxHeight: 'none',
      scroll: 'none',
    })
    const bar = () => el.querySelector<HTMLElement>('.lb-rhline[data-act="toggle"]')!
    const open = () => bar().getAttribute('aria-expanded') === 'true'
    expect(open()).toBe(true)
    down(bar())
    click(bar())
    expect(open()).toBe(true)
    down(bar().querySelector('.lb-nbc')!)
    click(bar().querySelector('.lb-nbc')!)
    expect(open()).toBe(false)
    bar().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(open()).toBe(true)
  })

  it('Enter on the line still toggles it', () => {
    const v = view()
    v.row().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(v.open()).toBe(false)
  })
})
