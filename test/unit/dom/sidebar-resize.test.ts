// The main viewer's sidebar width: the handle on the sidebar's right edge (a focusable separator) dragged or moved
// with the keys, a double click back to the default, the width kept page-wide, the option and the API.
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import { SIDEBAR_MAX, SIDEBAR_MIN } from '../../../src/dom/viewer/resize'
import { createSession, type Session } from '../../../src/session/session'
import { frames } from '../../helpers/geometry'

const doc = { openapi: '3.1.0', info: { title: 'Shop', version: '1' }, paths: { '/a': { get: { summary: 'A' } } } }
const cleanups: (() => void)[] = []
beforeEach(() => localStorage.clear())
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  localStorage.clear()
})

async function viewerOn(o: Parameters<typeof createViewer>[1] = {}): Promise<{ el: HTMLElement; v: Viewer; s: Session }> {
  const s = createSession({ document: doc }, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.append(el)
  const v = createViewer(el, { session: s, routing: 'none', ...o })
  cleanups.push(() => v.destroy())
  return { el, v, s }
}
const handle = (el: HTMLElement) => el.querySelector<HTMLElement>('.av-outline > .av-sb-resize')!
const widthOf = (el: HTMLElement) => el.style.getPropertyValue('--av-sidebar-w')
const key = (t: Element, k: string, shift = false) =>
  t.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true }))
const pointer = (t: Element, type: string, x: number) =>
  t.dispatchEvent(new PointerEvent(type, { clientX: x, button: 0, pointerId: 1, bubbles: true, cancelable: true }))

describe('the sidebar is resizable', () => {
  it('a separator on its right edge: focusable, with its value, min and max', async () => {
    const { el, v } = await viewerOn()
    const h = handle(el)
    expect(h.getAttribute('role')).toBe('separator')
    expect(h.getAttribute('aria-orientation')).toBe('vertical')
    expect(h.tabIndex).toBe(0)
    expect(h.getAttribute('aria-valuenow')).toBe('300')
    expect(h.getAttribute('aria-valuemin')).toBe(String(SIDEBAR_MIN))
    expect(h.getAttribute('aria-valuemax')).toBe(String(SIDEBAR_MAX))
    expect(h.getAttribute('aria-controls')).toBe(el.querySelector('.av-outline')!.id)
    expect(widthOf(el)).toBe('300px')
    expect(v.state().sidebarWidth).toBe(300)
  })

  it('the keys: arrows move it (Shift: more), Home and End go to the ends; kept page-wide', async () => {
    const { el, v } = await viewerOn()
    const states: number[] = []
    v.on('state', (s) => states.push(s.sidebarWidth))
    const h = handle(el)
    key(h, 'ArrowRight')
    expect(h.getAttribute('aria-valuenow')).toBe('316')
    expect(widthOf(el)).toBe('316px')
    expect(states.at(-1)).toBe(316)
    key(h, 'ArrowLeft', true)
    expect(v.state().sidebarWidth).toBe(252)
    key(h, 'Home')
    expect(v.state().sidebarWidth).toBe(SIDEBAR_MIN)
    key(h, 'ArrowLeft')
    expect(v.state().sidebarWidth).toBe(SIDEBAR_MIN)
    key(h, 'End')
    expect(v.state().sidebarWidth).toBe(SIDEBAR_MAX)
    key(h, 'ArrowLeft')
    expect(localStorage.getItem('avSidebarWidth')).toBe(String(SIDEBAR_MAX - 16))
    // another viewer on the page (or the next load) starts at the reader's width
    const other = await viewerOn()
    expect(other.v.state().sidebarWidth).toBe(SIDEBAR_MAX - 16)
    expect(handle(other.el).getAttribute('aria-valuenow')).toBe(String(SIDEBAR_MAX - 16))
  })

  it('a drag: one write per frame, the width kept when it ends; a double click goes back to the default', async () => {
    const { el, v } = await viewerOn()
    const h = handle(el)
    pointer(h, 'pointerdown', 300)
    expect(el.classList.contains('av-sb-resizing')).toBe(true)
    pointer(h, 'pointermove', 330)
    pointer(h, 'pointermove', 360)
    // in the frame: the last width
    expect(h.getAttribute('aria-valuenow')).toBe('360')
    expect(widthOf(el)).toBe('300px')
    await frames()
    expect(widthOf(el)).toBe('360px')
    expect(localStorage.getItem('avSidebarWidth')).toBeNull()
    pointer(h, 'pointerup', 360)
    expect(el.classList.contains('av-sb-resizing')).toBe(false)
    expect(v.state().sidebarWidth).toBe(360)
    expect(localStorage.getItem('avSidebarWidth')).toBe('360')
    // past the minimum: clamped
    pointer(h, 'pointerdown', 360)
    pointer(h, 'pointermove', -500)
    pointer(h, 'pointerup', -500)
    expect(v.state().sidebarWidth).toBe(SIDEBAR_MIN)
    h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(v.state().sidebarWidth).toBe(300)
    expect(widthOf(el)).toBe('300px')
    expect(localStorage.getItem('avSidebarWidth')).toBeNull()
  })

  it('the option is the default width (and the double click target); the API sets it, clamped, not kept', async () => {
    const { el, v } = await viewerOn({ sidebarWidth: 240 })
    expect(v.state().sidebarWidth).toBe(240)
    expect(widthOf(el)).toBe('240px')
    v.setSidebarWidth(420)
    expect(v.state().sidebarWidth).toBe(420)
    expect(widthOf(el)).toBe('420px')
    expect(localStorage.getItem('avSidebarWidth')).toBeNull()
    v.setSidebarWidth(5000)
    expect(v.state().sidebarWidth).toBe(SIDEBAR_MAX)
    handle(el).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(v.state().sidebarWidth).toBe(240)
    // the reader's width wins over the option on the next load
    localStorage.setItem('avSidebarWidth', '350')
    const next = await viewerOn({ sidebarWidth: 240 })
    expect(next.v.state().sidebarWidth).toBe(350)
  })

  it('no storage: the width still works on the page', async () => {
    const get = Storage.prototype.getItem
    const set = Storage.prototype.setItem
    Storage.prototype.getItem = () => {
      throw new Error('denied')
    }
    Storage.prototype.setItem = () => {
      throw new Error('denied')
    }
    try {
      const { el, v } = await viewerOn()
      expect(v.state().sidebarWidth).toBe(300)
      key(handle(el), 'ArrowRight')
      expect(v.state().sidebarWidth).toBe(316)
    } finally {
      Storage.prototype.getItem = get
      Storage.prototype.setItem = set
    }
  })
})
