// Components mounted inside an open shadow root (src/lines/root.ts): pop-up lists open in the shadow root (where the
// component's stylesheet applies) or in a `portal`, outside clicks are read from the event's composed path (the target
// is retargeted to the host), and focus is read from the shadow root (document.activeElement is the host).
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import { createViewer } from '../../../src/dom/viewer'
import type { ExampleItem } from '../../../src/lines/examples'
import { activeIn, inPath, portalOf, rootOf, setPortal } from '../../../src/lines/root'
import { createSession } from '../../../src/session/session'
import { host, key } from '../../helpers/geometry'
import { keydown, narrow, tick } from '../../helpers/narrow'

afterEach(() => {
  document.body.innerHTML = ''
})

const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** an element inside an open shadow root of a host on the page */
function shadowMount(): { hostEl: HTMLElement; shadow: ShadowRoot; el: HTMLElement } {
  const hostEl = document.createElement('div')
  document.body.append(hostEl)
  const shadow = hostEl.attachShadow({ mode: 'open' })
  const el = document.createElement('div')
  el.style.height = '600px'
  shadow.append(el)
  return { hostEl, shadow, el }
}

const item = (i: number): ExampleItem => ({
  where: 'Request',
  title: `example-${i}`,
  generated: false,
  parts: [{ label: '', value: JSON.stringify({ i }) }],
})

describe('in a shadow root', () => {
  it('root helpers: the root node, the focus seen from it, the composed path, portals across hosts', () => {
    const { hostEl, shadow, el } = shadowMount()
    expect(rootOf(el)).toBe(shadow)
    expect(rootOf(hostEl)).toBe(document)
    const input = document.createElement('input')
    el.append(input)
    input.focus()
    expect(activeIn(el)).toBe(input)
    const ev = new MouseEvent('mousedown', { bubbles: true, composed: true })
    let seen = false
    document.addEventListener('mousedown', (e) => (seen = inPath(e, el)), { once: true, capture: true })
    input.dispatchEvent(ev)
    expect(seen).toBe(true)
    const portal = document.createElement('div')
    setPortal(hostEl, portal)
    expect(portalOf(input)).toBe(portal)
    setPortal(hostEl, undefined)
    expect(portalOf(input)).toBeUndefined()
  })

  it('a dropdown list opens in the shadow root, closes on an outside click, stays on a click inside it', () => {
    const { shadow, el } = shadowMount()
    const b = createExamples(el, { items: [item(0), item(1), item(2), item(3), item(4), item(5)] })
    const btn = el.querySelector<HTMLElement>('.lb-xpick > .lb-swdd-b')!
    btn.click()
    const layer = shadow.querySelector<HTMLElement>('#lb-layer')!
    expect(layer).toBeTruthy()
    expect(document.getElementById('lb-layer')).toBeNull()
    const opts = [...layer.querySelectorAll<HTMLElement>('.lb-swo:not([hidden])')]
    expect(opts.length).toBe(6)
    // the focus is on the first option, as seen from the shadow root
    expect(activeIn(el)).toBe(opts[0])
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))
    opts[0]!.dispatchEvent(key('ArrowDown'))
    expect(activeIn(el)).toBe(opts[1])
    // a click inside the list (on its padding) keeps it open
    layer.querySelector<HTMLElement>('.lb-swpop')!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(layer.querySelector('.lb-swpop')).toBeTruthy()
    // a click on the page closes it
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(layer.querySelector('.lb-swpop')).toBeNull()
    // the layer goes with its last list
    expect(shadow.querySelector('#lb-layer')).toBeNull()
    b.destroy()
  })

  it('a portal: the list opens there', () => {
    const { hostEl, el } = shadowMount()
    const portal = document.createElement('div')
    document.body.append(portal)
    setPortal(hostEl, portal)
    const b = createExamples(el, { items: [item(0), item(1), item(2), item(3), item(4), item(5)] })
    el.querySelector<HTMLElement>('.lb-xpick > .lb-swdd-b')!.click()
    expect(portal.querySelector('#lb-layer .lb-swpop')).toBeTruthy()
    // a component without a portal opens its list in the page's own layer, not in the portal's
    const plain = document.createElement('div')
    document.body.append(plain)
    const c = createExamples(plain, { items: [item(0), item(1), item(2), item(3), item(4), item(5)] })
    plain.querySelector<HTMLElement>('.lb-xpick > .lb-swdd-b')!.click()
    expect([...document.body.children].some((x) => x.id === 'lb-layer' && x.querySelector('.lb-swpop'))).toBe(true)
    c.destroy()
    b.destroy()
    setPortal(hostEl, undefined)
  })

  it("the sidebar's filter pop-up stays open on a click inside it, closes on one outside; `/` focuses the search", async () => {
    const op = (summary: string) => ({ summary, responses: { '200': { description: 'ok' } } })
    const v1 = { openapi: '3.1.0', info: { title: 'P', version: '1' }, paths: { '/a': { get: op('A') }, '/b': { get: op('B') } } }
    const v2 = { openapi: '3.1.0', info: { title: 'P', version: '2' }, paths: { '/a': { get: op('A2') }, '/c': { get: op('C') } } }
    const session = createSession({ before: { document: v1 }, after: { document: v2 } }, { worker: false })
    const { shadow, el } = shadowMount()
    const v = createViewer(el, { session, routing: 'none' })
    await until(() => !!el.querySelector('.av-outline .av-o-entry'))
    const btn = el.querySelector<HTMLButtonElement>('.av-sb-filter')!
    btn.click()
    const pop = el.querySelector<HTMLElement>('.av-sb-pop')!
    expect(pop.hidden).toBe(false)
    expect(activeIn(el)).toBe(pop.querySelector('input'))
    // inside: the event's target outside the shadow root is the host, its path has the pop-up
    pop.querySelector('label')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }))
    expect(pop.hidden).toBe(false)
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }))
    expect(pop.hidden).toBe(true)
    // `/` from inside the viewer focuses the outline's search
    const entry = el.querySelector<HTMLElement>('.av-outline .av-o-entry')!
    entry.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true, composed: true }))
    expect(activeIn(el)).toBe(el.querySelector('.av-search'))
    expect(shadow.activeElement).toBe(el.querySelector('.av-search'))
    v.destroy()
    session.destroy()
  })
})

// ---------------------------------------------------------------------------------------------------- T-12

describe('T-12 the drawer inside a shadow root (api-viewer-next#008)', () => {
  const cleanups: (() => void)[] = []
  afterEach(() => {
    for (const f of cleanups.splice(0).reverse()) f()
    vi.unstubAllGlobals()
  })

  /** a viewer at 768 px mounted in an open shadow root; the drawer open, the focus read from the shadow root */
  async function opened() {
    let shadow!: ShadowRoot
    const { el } = await narrow(768, cleanups, {
      mount: () => {
        host() // the geometry stubs (happy-dom has no layout)
        const hostEl = document.createElement('div')
        document.body.append(hostEl)
        shadow = hostEl.attachShadow({ mode: 'open' })
        const mounted = document.createElement('div')
        shadow.append(mounted)
        return mounted
      },
    })
    const menu = el.querySelector<HTMLElement>('.av-tb-menu')!
    menu.click()
    await tick()
    return { el, shadow, menu, dlg: el.querySelector<HTMLElement>('.av-outline > .av-dlg')! }
  }

  it('t12 Tab and Shift + Tab cycle inside the drawer (the first and last tabbable wrap), never reaching the page behind', async () => {
    const { el, shadow, dlg } = await opened()
    expect(dlg.getAttribute('role')).toBe('dialog')
    const first = el.querySelector<HTMLElement>('.av-outline .av-search')!
    expect(shadow.activeElement && dlg.contains(shadow.activeElement)).toBe(true)
    first.focus()
    expect(shadow.activeElement).toBe(first)
    // Shift + Tab on the first tabbable wraps to the last one, inside the dialog (not to the bar's menu button)
    const back = keydown(first, 'Tab', { shiftKey: true })
    await tick()
    const last = shadow.activeElement as HTMLElement
    expect(back.defaultPrevented).toBe(true)
    expect(last).not.toBe(first)
    expect(dlg.contains(last)).toBe(true)
    // Tab on the last wraps to the first
    const fwd = keydown(last, 'Tab')
    await tick()
    expect(fwd.defaultPrevented).toBe(true)
    expect(shadow.activeElement).toBe(first)
  })

  it('t12 Escape closes it and the focus returns to the menu button, read from the shadow root', async () => {
    const { el, shadow, menu, dlg } = await opened()
    keydown(shadow.activeElement as Element, 'Escape')
    await tick()
    expect(el.classList.contains('av-left-open')).toBe(false)
    expect(dlg.hasAttribute('role')).toBe(false)
    expect(el.querySelector('[inert]')).toBeNull()
    expect(shadow.activeElement).toBe(menu)
  })
})
