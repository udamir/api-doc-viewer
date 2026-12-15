// The left sidebar below 1200 px (api-viewer-next#008, design.md D-13, D-17, D-28; T-04, T-30, T-32): the drawer below 900
// px (a modal dialog inside the component, `inert` on the rest, a scrim, Escape, focus back), the rail at 900-1199 px,
// and the keys that open the drawer in search mode. Classes on the root carry the state (`av-left-*`), the dialog role
// is on a `div.av-dlg` wrapper inside the `aside`. Nothing of this exists at 1200 px and wider.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { activeIn } from '../../../src/lines/root'
import { keydown, narrow, tick, until } from '../../helpers/narrow'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const dlgOf = (el: Element) => el.querySelector<HTMLElement>('.av-outline > .av-dlg')
const open = (el: Element) => el.classList.contains('av-left-open') || el.classList.contains('av-left-search')
const tree = (el: Element) => el.querySelector<HTMLElement>('.av-outline [role="tree"]')!
const search = (el: Element) => el.querySelector<HTMLInputElement>('.av-outline .av-search')!
const menuBtn = (el: Element) => el.querySelector<HTMLElement>('.av-tb-menu')!
const typeQuery = (el: Element, text: string) => {
  const input = search(el)
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
/** nothing of the drawer is left on the viewer: no role, no inert, no class */
const expectClosed = (el: Element) => {
  expect(open(el)).toBe(false)
  expect(dlgOf(el)?.hasAttribute('role') ?? false).toBe(false)
  expect(dlgOf(el)?.hasAttribute('aria-modal') ?? false).toBe(false)
  expect(el.querySelector('[inert]')).toBeNull()
  expect(menuBtn(el).getAttribute('aria-expanded')).toBe('false')
}

describe('T-04 the drawer', () => {
  it('t04 the menu button opens it: a dialog on the wrapper, inert on the rest, focus on the tree, aria-expanded', async () => {
    const { el } = await narrow(768, cleanups)
    expect(menuBtn(el)).toBeTruthy()
    expectClosed(el)
    menuBtn(el).click()
    await tick()
    expect(el.classList.contains('av-left-open')).toBe(true)
    // the dialog role is on the wrapper: the aside keeps its own semantics
    const dlg = dlgOf(el)!
    expect(dlg.tagName).toBe('DIV')
    expect(dlg.getAttribute('role')).toBe('dialog')
    expect(dlg.getAttribute('aria-modal')).toBe('true')
    expect(dlg.getAttribute('aria-label')).toBeTruthy()
    expect(el.querySelector('.av-outline')!.hasAttribute('role')).toBe(false)
    // the opener names the dialog
    expect(menuBtn(el).getAttribute('aria-expanded')).toBe('true')
    expect(dlg.id).not.toBe('')
    expect(menuBtn(el).getAttribute('aria-controls')).toBe(dlg.id)
    // the rest of the viewer is inert, the compact bar is not; the scrim is decoration
    expect(el.querySelector('.av-main')!.hasAttribute('inert')).toBe(true)
    expect(el.querySelector('.av-expane')!.hasAttribute('inert')).toBe(true)
    expect(el.querySelector('.av-tb')!.hasAttribute('inert')).toBe(false)
    expect(dlg.hasAttribute('inert')).toBe(false)
    expect(el.querySelector('.av-scrim')!.getAttribute('aria-hidden')).toBe('true')
    // focus: the tree, at the current row
    expect(activeIn(el)).toBe(tree(el))
    expect(dlg.contains(tree(el))).toBe(true)
    expect(dlg.querySelector('.av-sb-cur')).not.toBeNull()
  })

  it('t04 an entry pick closes it and the focus goes to the lines', async () => {
    const { el, v } = await narrow(768, cleanups)
    const was = v.state().entry
    menuBtn(el).click()
    await tick()
    el.querySelector<HTMLElement>('.av-outline .av-o-entry:not(.av-o-sel)')!.click()
    await until(() => v.state().entry !== was)
    await tick()
    expectClosed(el)
    expect(el.querySelector('.av-lines')!.contains(activeIn(el))).toBe(true)
  })

  it('t04 Escape on a tree row without a query closes it; the focus is back on the menu button', async () => {
    const { el } = await narrow(768, cleanups)
    menuBtn(el).click()
    await tick()
    keydown(tree(el), 'Escape')
    await tick()
    expectClosed(el)
    expect(activeIn(el)).toBe(menuBtn(el))
  })

  it('t04 Escape in the empty search field closes it', async () => {
    const { el } = await narrow(768, cleanups)
    menuBtn(el).click()
    await tick()
    search(el).focus()
    expect(search(el).value).toBe('')
    keydown(search(el), 'Escape')
    await tick()
    expectClosed(el)
    expect(activeIn(el)).toBe(menuBtn(el))
  })

  it('t04 Escape with search text clears the search first and keeps the drawer open; the next Escape closes it', async () => {
    const { el } = await narrow(768, cleanups)
    menuBtn(el).click()
    await tick()
    typeQuery(el, 'pets')
    const first = keydown(search(el), 'Escape')
    expect(search(el).value).toBe('')
    expect(first.defaultPrevented).toBe(true)
    expect(open(el)).toBe(true)
    expect(dlgOf(el)!.getAttribute('role')).toBe('dialog')
    keydown(search(el), 'Escape')
    await tick()
    expectClosed(el)
    // the tree's Escape with a query does the same: clears it, focuses the search, the drawer stays
    menuBtn(el).click()
    await tick()
    typeQuery(el, 'pets')
    tree(el).focus()
    const second = keydown(tree(el), 'Escape')
    expect(second.defaultPrevented).toBe(true)
    expect(search(el).value).toBe('')
    expect(open(el)).toBe(true)
    expect(activeIn(el)).toBe(search(el))
  })

  it('t04 the scrim closes it; the focus is back on the menu button', async () => {
    const { el } = await narrow(768, cleanups)
    menuBtn(el).click()
    await tick()
    el.querySelector<HTMLElement>('.av-scrim')!.click()
    await tick()
    expectClosed(el)
    expect(activeIn(el)).toBe(menuBtn(el))
  })

  it('t04 the menu button closes it too', async () => {
    const { el } = await narrow(768, cleanups)
    menuBtn(el).click()
    await tick()
    menuBtn(el).click()
    await tick()
    expectClosed(el)
  })

  it('t04 search mode: the search button and "/" focus the input in the open drawer', async () => {
    const { el } = await narrow(768, cleanups)
    el.querySelector<HTMLElement>('.av-tb-search')!.click()
    await tick()
    expect(el.classList.contains('av-left-search')).toBe(true)
    expect(dlgOf(el)!.getAttribute('role')).toBe('dialog')
    expect(activeIn(el)).toBe(search(el))
    keydown(search(el), 'Escape')
    await tick()
    expectClosed(el)
    // "/" from the lines
    const vp = el.querySelector<HTMLElement>('.av-lines .lb-vp')!
    vp.focus()
    const e = keydown(vp, '/')
    await tick()
    expect(e.defaultPrevented).toBe(true)
    expect(el.classList.contains('av-left-search')).toBe(true)
    expect(activeIn(el)).toBe(search(el))
  })

  it('t04 a fit of 1300 ends the overlay (no role, no inert, no class) and keeps the focus where it is', async () => {
    const { el, resize } = await narrow(768, cleanups)
    menuBtn(el).click()
    await tick()
    const focused = activeIn(el)
    expect(focused).toBe(tree(el))
    await resize(1300)
    expect(open(el)).toBe(false)
    expect([...el.classList].filter((c) => /^av-left-/.test(c))).toEqual([])
    expect(dlgOf(el)?.hasAttribute('role') ?? false).toBe(false)
    expect(dlgOf(el)?.hasAttribute('aria-modal') ?? false).toBe(false)
    expect(el.querySelector('[inert]')).toBeNull()
    expect(activeIn(el)).toBe(focused)
  })

  it("t04 at 1300 the tree's and the search's Escape behave as today", async () => {
    const { el } = await narrow(1300, cleanups)
    // the tree: Escape focuses the search field
    tree(el).focus()
    keydown(tree(el), 'Escape')
    expect(activeIn(el)).toBe(search(el))
    // the search with a query: clears it and stops there
    typeQuery(el, 'pets')
    const e = keydown(search(el), 'Escape')
    expect(search(el).value).toBe('')
    expect(e.defaultPrevented).toBe(true)
    expect(activeIn(el)).toBe(search(el))
    // the search without a query: leaves the field
    keydown(search(el), 'Escape')
    expect(activeIn(el)).not.toBe(search(el))
    expect(el.querySelector('.av-tb, .av-scrim')).toBeNull()
  })
})

describe('T-30 the rail at 900-1199 px', () => {
  const rail = (el: Element) => el.querySelector<HTMLElement>('.av-sb-rail')
  const cur = (el: Element) => el.querySelector<HTMLElement>('.av-outline .av-sb-cur')?.dataset.i

  it('t30 the button is created on the first 1100 fit, at the end of the search row; not offered at 1300', async () => {
    const wide = await narrow(1300, cleanups)
    expect(rail(wide.el)).toBeNull()
    await wide.resize(1100)
    expect(rail(wide.el)).not.toBeNull()
    expect(rail(wide.el)!.closest('.av-sb-bar')).not.toBeNull()
    expect(rail(wide.el)!.getAttribute('aria-label')).toBeTruthy()
    // the column folds
    expect(wide.el.classList.contains('av-left-rail')).toBe(false)
    rail(wide.el)!.click()
    await tick()
    expect(wide.el.classList.contains('av-left-rail')).toBe(true)
    // wide again: the rail is not offered, the class is gone
    await wide.resize(1300)
    expect(wide.el.classList.contains('av-left-rail')).toBe(false)
  })

  it('t30 a rail row by click expands the column, opens no entry and takes the focus', async () => {
    const { el, v } = await narrow(1100, cleanups)
    const entry = v.state().entry
    rail(el)!.click()
    await tick()
    expect(el.classList.contains('av-left-rail')).toBe(true)
    const row = el.querySelector<HTMLElement>('.av-outline .av-o-entry:not(.av-o-sel)')!
    const i = row.dataset.i
    row.click()
    await tick()
    expect(el.classList.contains('av-left-rail')).toBe(false)
    expect(v.state().entry).toBe(entry)
    expect(activeIn(el)).toBe(tree(el))
    expect(cur(el)).toBe(i)
  })

  it('t30 a rail row by Enter does the same', async () => {
    const { el, v } = await narrow(1100, cleanups)
    const entry = v.state().entry
    rail(el)!.click()
    await tick()
    tree(el).focus()
    keydown(tree(el), 'ArrowDown')
    const i = cur(el)
    expect(i).toBeDefined()
    keydown(tree(el), 'Enter')
    await tick()
    expect(el.classList.contains('av-left-rail')).toBe(false)
    expect(v.state().entry).toBe(entry)
    expect(activeIn(el)).toBe(tree(el))
    expect(cur(el)).toBe(i)
  })

  it('t30 the rail state survives a second load', async () => {
    const { el, reload } = await narrow(1100, cleanups)
    rail(el)!.click()
    await tick()
    expect(el.classList.contains('av-left-rail')).toBe(true)
    await reload()
    await tick(6)
    expect(el.classList.contains('av-left-rail')).toBe(true)
  })

  it('t30 wide and narrow again: the button is still there (created once)', async () => {
    const { el, resize } = await narrow(1100, cleanups)
    const first = rail(el)
    expect(first).not.toBeNull()
    await resize(1300)
    await resize(1100)
    expect(rail(el)).toBe(first)
  })
})

describe('T-32 Ctrl / Cmd + F opens the drawer in search mode', () => {
  const press = (el: Element, init: KeyboardEventInit) => {
    const vp = el.querySelector<HTMLElement>('.av-lines .lb-vp')!
    vp.focus()
    return keydown(vp, 'f', init)
  }

  it('t32 at 768: Ctrl + F and Meta + F open the drawer with the input focused and the default prevented', async () => {
    const { el } = await narrow(768, cleanups)
    for (const init of [{ ctrlKey: true }, { metaKey: true }]) {
      const e = press(el, init)
      await tick()
      expect(e.defaultPrevented).toBe(true)
      expect(el.classList.contains('av-left-search')).toBe(true)
      expect(dlgOf(el)!.getAttribute('role')).toBe('dialog')
      expect(activeIn(el)).toBe(search(el))
      keydown(search(el), 'Escape')
      await tick()
      expectClosed(el)
    }
  })

  it('t32 at 1300 the docked search is focused as today and no overlay opens', async () => {
    const { el } = await narrow(1300, cleanups)
    press(el, { ctrlKey: true })
    await tick()
    expect(activeIn(el)).toBe(search(el))
    expect([...el.classList].filter((c) => /^av-left-/.test(c))).toEqual([])
  })
})
