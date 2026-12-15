// The right sidebar below 1200 px (api-viewer-next#008, design.md D-13, D-16, D-26; T-05, T-31): a bottom sheet on a phone
// (peek 88 px, open 82 %; a grab handle that toggles on a tap and drags with a snap), a side sheet at 640-1199 px
// (opened by the compact bar's panel button, closed by its close button or Escape), the trap that takes in the lists
// opened from the sheet, and what an overlay keeps when the width changes class. Classes on the root carry the state
// (`av-right-peek`, `av-right-open`); the dialog role is on the `div.av-dlg` wrapper inside the `aside`.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { frames } from '../../helpers/geometry'
import { activeIn } from '../../../src/lines/root'
import { keydown, narrow, sheetGeometry, tick, until } from '../../helpers/narrow'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const dlgOf = (el: Element) => el.querySelector<HTMLElement>('.av-expane > .av-dlg')
const state = (el: Element) =>
  el.classList.contains('av-right-open') ? 'open' : el.classList.contains('av-right-peek') ? 'peek' : 'closed'
const grab = (el: Element) => el.querySelector<HTMLElement>('.av-sheet-grab')!
const panelBtn = (el: Element) => el.querySelector<HTMLElement>('.av-tb-panel')!
const tab = (el: Element, name: 'examples' | 'links') => el.querySelector<HTMLElement>(`.av-expane [role="tab"][data-tab="${name}"]`)!
const pane = (el: Element) => el.querySelector<HTMLElement>('.av-expane')!
const pointer = (t: Element, type: string, y: number) =>
  t.dispatchEvent(new PointerEvent(type, { clientX: 200, clientY: y, button: 0, pointerId: 1, bubbles: true, cancelable: true }))
/** a gesture on the grab: down, moves to `to` (each a step of the way), up; then the click a browser sends after it */
async function gesture(el: Element, from: number, to: number) {
  const g = grab(el)
  pointer(g, 'pointerdown', from)
  const steps = 4
  for (let i = 1; i <= steps; i++) {
    pointer(g, 'pointermove', from + ((to - from) * i) / steps)
    await frames(1)
  }
  pointer(g, 'pointerup', to)
  await frames(2)
  g.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  await tick()
}

describe('T-05 the bottom sheet at 390', () => {
  it('t05 it starts at peek: not modal, its tabs in the tab order, the grab collapsed; no panel button', async () => {
    const { el } = await narrow(390, cleanups)
    expect(state(el)).toBe('peek')
    expect(el.classList.contains('av-right-peek')).toBe(true)
    expect(dlgOf(el)!.hasAttribute('role')).toBe(false)
    expect(el.querySelector('[inert]')).toBeNull()
    expect(grab(el).tagName).toBe('BUTTON')
    expect(grab(el).getAttribute('aria-expanded')).toBe('false')
    expect(dlgOf(el)!.contains(grab(el))).toBe(true)
    // the tab row is in the tab order (a roving tab stop: the selected tab), nothing inert
    expect(el.querySelector('.av-expane [role="tab"][aria-selected="true"]')!.getAttribute('tabindex')).not.toBe('-1')
    expect(tab(el, 'links').closest('[inert]')).toBeNull()
    // (the panel button is for 640 px and wider)
    const b = panelBtn(el)
    expect(!b || b.hidden).toBe(true)
  })

  it('t05 a tab tap in the peek opens the sheet on that tab; the open sheet is a modal dialog', async () => {
    const { el } = await narrow(390, cleanups)
    tab(el, 'links').click()
    await tick()
    expect(state(el)).toBe('open')
    expect(tab(el, 'links').getAttribute('aria-selected')).toBe('true')
    expect(dlgOf(el)!.getAttribute('role')).toBe('dialog')
    expect(dlgOf(el)!.getAttribute('aria-modal')).toBe('true')
    expect(el.querySelector('.av-main')!.hasAttribute('inert')).toBe(true)
    expect(el.querySelector('.av-tb')!.hasAttribute('inert')).toBe(false)
    expect(grab(el).getAttribute('aria-expanded')).toBe('true')
    expect(pane(el).contains(activeIn(el))).toBe(true)
  })

  it('t05 a tap on the grab toggles; Escape goes back to the peek, not to closed', async () => {
    const { el } = await narrow(390, cleanups)
    grab(el).click()
    await tick()
    expect(state(el)).toBe('open')
    grab(el).click()
    await tick()
    expect(state(el)).toBe('peek')
    grab(el).click()
    await tick()
    keydown(activeIn(el) as Element, 'Escape')
    await tick()
    expect(state(el)).toBe('peek')
    expect(dlgOf(el)!.hasAttribute('role')).toBe(false)
    expect(el.querySelector('[inert]')).toBeNull()
  })

  it('t05 the grab is a button, not a separator: no aria-valuenow, no arrow keys, a double click does nothing', async () => {
    const { el } = await narrow(390, cleanups)
    const g = grab(el)
    expect(g.hasAttribute('aria-valuenow')).toBe(false)
    keydown(g, 'ArrowUp')
    g.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    await tick()
    expect(state(el)).toBe('peek')
    await gesture(el, 500, 300)
    expect(g.hasAttribute('aria-valuenow')).toBe(false)
  })

  it('t05 a 6 px move is a tap: it toggles', async () => {
    const { el } = await narrow(390, cleanups)
    await gesture(el, 500, 494)
    expect(state(el)).toBe('open')
    await gesture(el, 300, 306)
    expect(state(el)).toBe('peek')
  })

  it('t05 a drag released above the midpoint opens, below it peeks, and the click after it does not toggle again', async () => {
    const { el } = await narrow(390, cleanups)
    const geo = sheetGeometry(cleanups, 400)
    expect(geo.mid).toBe(208)
    // up 200 px from the peek: 88 + 200 is past the midpoint (the most is the open height, 328)
    await gesture(el, 500, 300)
    expect(state(el)).toBe('open')
    // down 60 px from open: 328 - 60 = 268, still above the midpoint
    await gesture(el, 300, 360)
    expect(state(el)).toBe('open')
    // down 200 px: 128, below it
    await gesture(el, 300, 500)
    expect(state(el)).toBe('peek')
    // up 60 px from the peek: 148, below the midpoint
    await gesture(el, 500, 440)
    expect(state(el)).toBe('peek')
    // a tap after all that still toggles (the swallowed click was one-shot)
    grab(el).click()
    await tick()
    expect(state(el)).toBe('open')
  })

  it('t05 the peek is 88 px on a coarse pointer too: the drag stops at it and snaps at the midpoint of 88 and the open height', async () => {
    // a coarse pointer (D-06, owner 2026-12-15): the token stays 88 px, as the stylesheet sets it (adaptive-css.test.ts)
    vi.stubGlobal('matchMedia', (q: string) => ({
      media: q,
      matches: /coarse|hover: none/.test(q),
      addEventListener() {},
      removeEventListener() {},
    }))
    const { el } = await narrow(390, cleanups)
    el.style.setProperty('--av-peek-h', '88px')
    const geo = sheetGeometry(cleanups, 400)
    expect(geo).toEqual({ open: 328, peek: 88, mid: 208 })
    // a drag down from the peek stays at the peek (the minimum): the height applied during it is never under 88
    const g = grab(el)
    pointer(g, 'pointerdown', 500)
    pointer(g, 'pointermove', 560)
    await frames(1)
    expect(parseFloat(pane(el).style.height)).toBe(88)
    pointer(g, 'pointerup', 560)
    await frames(2)
    g.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    await tick()
    expect(state(el)).toBe('peek')
    // up 119 px: 207, one under the midpoint (208), peeks; up 121 px: 209, opens
    await gesture(el, 500, 381)
    expect(state(el)).toBe('peek')
    await gesture(el, 500, 379)
    expect(state(el)).toBe('open')
  })

  it('t05 a touch drag that starts on a peek tab moves the sheet; its tap still picks the tab; a mouse drag there does not (N2)', async () => {
    const { el } = await narrow(390, cleanups)
    sheetGeometry(cleanups, 400)
    const touch = (t: Element, type: string, y: number, pointerType = 'touch') =>
      t.dispatchEvent(
        new PointerEvent(type, { clientX: 200, clientY: y, button: 0, pointerId: 2, pointerType, bubbles: true, cancelable: true }),
      )
    const drag = async (t: Element, from: number, to: number, pointerType = 'touch') => {
      touch(t, 'pointerdown', from, pointerType)
      for (let i = 1; i <= 4; i++) {
        touch(t, 'pointermove', from + ((to - from) * i) / 4, pointerType)
        await frames(1)
      }
      touch(t, 'pointerup', to, pointerType)
      await frames(2)
      t.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
      await tick()
    }
    const links = tab(el, 'links')
    expect(links.getAttribute('aria-selected')).not.toBe('true')
    // a mouse drag from a tab: not a sheet drag (desktop unchanged); its click is the tab's
    await drag(links, 500, 300, 'mouse')
    expect(tab(el, 'links').getAttribute('aria-selected')).toBe('true')
    expect(state(el)).toBe('open')
    grab(el).click()
    await tick()
    expect(state(el)).toBe('peek')
    // a touch drag up 200 px from the Examples tab: opens, and the click after it neither picks the tab nor toggles
    await drag(tab(el, 'examples'), 500, 300)
    expect(state(el)).toBe('open')
    expect(tab(el, 'links').getAttribute('aria-selected')).toBe('true')
    grab(el).click()
    await tick()
    expect(state(el)).toBe('peek')
    // a touch drag of 60 px from a tab: below the midpoint, the peek stays; a 6 px move is a tap: it picks the tab
    await drag(tab(el, 'examples'), 500, 440)
    expect(state(el)).toBe('peek')
    await drag(tab(el, 'examples'), 500, 494)
    expect(tab(el, 'examples').getAttribute('aria-selected')).toBe('true')
    expect(state(el)).toBe('open')
  })

  it('t05 a Links item opens its entry and closes the sheet', async () => {
    const { el, v } = await narrow(390, cleanups)
    const was = v.state().entry
    tab(el, 'links').click()
    await tick()
    await until(() => !!el.querySelector('.av-expane a.av-lk-i'))
    el.querySelector<HTMLElement>('.av-expane a.av-lk-i')!.click()
    await until(() => v.state().entry !== was)
    await tick()
    expect(state(el)).toBe('peek')
    expect(el.querySelector('[inert]')).toBeNull()
  })

  it('t05 the Overview without content has no peek and no button', async () => {
    const { el } = await narrow(390, cleanups, { entry: false })
    await until(() => !!el.querySelector('.av-overview'))
    expect(state(el)).toBe('closed')
    const b = panelBtn(el)
    expect(!b || b.hidden).toBe(true)
  })
})

describe('T-05 the side sheet at 768 and 1100', () => {
  it.each([768, 1100])('t05 %i: the panel button opens a side sheet; the close button closes it and the focus returns', async (w) => {
    const { el } = await narrow(w, cleanups)
    expect(state(el)).toBe('closed')
    expect(el.classList.contains('av-right-peek')).toBe(false)
    expect(panelBtn(el)).toBeTruthy()
    expect(panelBtn(el).getAttribute('aria-expanded')).toBe('false')
    panelBtn(el).click()
    await tick()
    expect(state(el)).toBe('open')
    expect(panelBtn(el).getAttribute('aria-expanded')).toBe('true')
    expect(panelBtn(el).getAttribute('aria-controls')).toBe(dlgOf(el)!.id)
    expect(dlgOf(el)!.getAttribute('role')).toBe('dialog')
    expect(dlgOf(el)!.getAttribute('aria-modal')).toBe('true')
    expect(el.querySelector('.av-main')!.hasAttribute('inert')).toBe(true)
    expect(pane(el).contains(activeIn(el))).toBe(true)
    // the header: title and a close button, inside the dialog
    const top = el.querySelector<HTMLElement>('.av-sheet-top')!
    expect(dlgOf(el)!.contains(top)).toBe(true)
    top.querySelector<HTMLElement>('button')!.click()
    await tick()
    expect(state(el)).toBe('closed')
    expect(dlgOf(el)!.hasAttribute('role')).toBe(false)
    expect(el.querySelector('[inert]')).toBeNull()
    expect(activeIn(el)).toBe(panelBtn(el))
  })

  it.each([768, 1100])('t05 %i: Escape closes it and the focus returns', async (w) => {
    const { el } = await narrow(w, cleanups)
    panelBtn(el).click()
    await tick()
    keydown(activeIn(el) as Element, 'Escape')
    await tick()
    expect(state(el)).toBe('closed')
    expect(activeIn(el)).toBe(panelBtn(el))
    expect(el.querySelector('[inert]')).toBeNull()
  })

  it('t05 768: a Links item opens its entry and closes the sheet', async () => {
    const { el, v } = await narrow(768, cleanups)
    const was = v.state().entry
    panelBtn(el).click()
    await tick()
    tab(el, 'links').click()
    await until(() => !!el.querySelector('.av-expane a.av-lk-i'))
    el.querySelector<HTMLElement>('.av-expane a.av-lk-i')!.click()
    await until(() => v.state().entry !== was)
    await tick()
    expect(state(el)).toBe('closed')
  })

  it('t05 768: a list opened in the layer from the sheet (the examples dropdown) joins the trap: arrows move in it, Enter picks', async () => {
    const { el } = await narrow(768, cleanups)
    panelBtn(el).click()
    await tick()
    const btn = el.querySelector<HTMLElement>('.av-expane .lb-xpick .lb-swdd-b')!
    expect(btn).toBeTruthy()
    const label = () => el.querySelector('.av-expane .lb-xpick .lb-label')!.textContent
    const was = label()
    btn.focus()
    btn.click()
    await tick()
    const layer = () => document.getElementById('lb-layer')
    expect(layer()).not.toBeNull()
    // the trap did not pull the focus back into the sheet
    expect(layer()!.contains(activeIn(el))).toBe(true)
    const first = activeIn(el)
    keydown(first as Element, 'ArrowDown')
    await tick()
    expect(layer()!.contains(activeIn(el))).toBe(true)
    expect(activeIn(el)).not.toBe(first)
    keydown(activeIn(el) as Element, 'Enter')
    await tick()
    expect(label()).not.toBe(was)
    expect(layer()?.querySelector('.lb-swpop:not([hidden])') ?? null).toBeNull()
    // the sheet is still open and the focus is back inside it
    expect(state(el)).toBe('open')
    expect(pane(el).contains(activeIn(el))).toBe(true)
  })

  it('t05 the Overview without content has no panel button at 768', async () => {
    const { el } = await narrow(768, cleanups, { entry: false })
    await until(() => !!el.querySelector('.av-overview'))
    const b = panelBtn(el)
    expect(!b || b.hidden).toBe(true)
    expect(state(el)).toBe('closed')
  })
})

describe('T-05 at 1300 the column is docked', () => {
  it('t05 no sheet chrome, no classes, nothing inert', async () => {
    const { el } = await narrow(1300, cleanups)
    expect(el.querySelector('.av-sheet-grab, .av-sheet-top, .av-tb-panel')).toBeNull()
    expect([...el.classList].filter((c) => /^av-right-/.test(c))).toEqual([])
    expect(el.querySelector('[inert]')).toBeNull()
    expect(el.querySelector('.av-dlg')).toBeNull()
  })
})

describe('T-31 an overlay keeps its state when the width changes class (D-26)', () => {
  it('t31 an open bottom sheet at 390 becomes an open side sheet at 768, the trap kept and the focus inside', async () => {
    const { el, resize } = await narrow(390, cleanups)
    tab(el, 'links').click()
    await tick()
    expect(state(el)).toBe('open')
    await resize(768)
    expect(state(el)).toBe('open')
    expect(el.classList.contains('av-right-peek')).toBe(false)
    expect(dlgOf(el)!.getAttribute('role')).toBe('dialog')
    expect(el.querySelector('.av-main')!.hasAttribute('inert')).toBe(true)
    expect(pane(el).contains(activeIn(el))).toBe(true)
    // it is closed the side sheet's way
    keydown(activeIn(el) as Element, 'Escape')
    await tick()
    expect(state(el)).toBe('closed')
  })

  it('t31 a peek at 390 is closed at 768', async () => {
    const { el, resize } = await narrow(390, cleanups)
    expect(state(el)).toBe('peek')
    await resize(768)
    expect(state(el)).toBe('closed')
    expect(dlgOf(el)!.hasAttribute('role')).toBe(false)
    expect(el.querySelector('[inert]')).toBeNull()
  })

  it('t31 the drawer open at 768 stays open at 390', async () => {
    const { el, resize } = await narrow(768, cleanups)
    el.querySelector<HTMLElement>('.av-tb-menu')!.click()
    await tick()
    expect(el.classList.contains('av-left-open')).toBe(true)
    await resize(390)
    expect(el.classList.contains('av-left-open')).toBe(true)
    const dlg = el.querySelector('.av-outline > .av-dlg')!
    expect(dlg.getAttribute('role')).toBe('dialog')
    expect(dlg.contains(activeIn(el))).toBe(true)
    expect(el.querySelector('.av-main')!.hasAttribute('inert')).toBe(true)
  })
})
