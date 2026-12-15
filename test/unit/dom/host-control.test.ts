// A host's control of the compact bar and the overlays (api-viewer-next#008, design.md D-32; T-33): `hideCompactToolbar`
// (option, `setCompactToolbar`, the `hide-compact-toolbar` attribute) keeps the viewer's bar from being built, and
// `openNav`, `openPanel`, `closeOverlays` with `state().overlay` let the host's own header drive the drawer and the
// sheets. Each call is resolved against the current width and returns whether it opened or closed something.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createEmbed } from '../../../src/dom/embed'
import { defineApiViewer, type ApiViewerElement } from '../../../src/dom/element'
import type { ViewerState } from '../../../src/dom/viewer'
import { activeIn } from '../../../src/lines/root'
import { host } from '../../helpers/geometry'
import { narrow, overlayOf, petSession, tick, until } from '../../helpers/narrow'
import { widths } from '../../helpers/widths'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const hidden = { extra: { hideCompactToolbar: true } }
const bar = (el: Element) => el.querySelector<HTMLElement>('.av-tb')
const barShown = (el: Element) => !!bar(el) && !bar(el)!.hidden
const classesOf = (el: Element, re: RegExp) => [...el.classList].filter((c) => re.test(c))
const noOverlay = (el: Element) => classesOf(el, /^av-(left|right)-(open|search|peek)$/).filter((c) => c !== 'av-right-peek')

describe('T-33 hideCompactToolbar', () => {
  it.each([390, 768, 1100, 1300])('t33 %i: no compact bar is built while it is hidden', async (w) => {
    const { el } = await narrow(w, cleanups, hidden)
    expect(barShown(el)).toBe(false)
    expect(el.querySelector('.av-tb-menu, .av-tb-search, .av-tb-panel')).toBeNull()
  })

  it('t33 setCompactToolbar(true) builds the bar below 1200; (false) hides it again; none at 1300', async () => {
    const { el, v, resize } = await narrow(768, cleanups, hidden)
    expect(barShown(el)).toBe(false)
    v.setCompactToolbar(true)
    await tick()
    expect(barShown(el)).toBe(true)
    expect(el.querySelector('.av-tb-menu')).not.toBeNull()
    v.setCompactToolbar(false)
    await tick()
    expect(barShown(el)).toBe(false)
    v.setCompactToolbar(true)
    await tick()
    expect(barShown(el)).toBe(true)
    await resize(1300)
    expect(barShown(el)).toBe(false)
  })

  it('t33 the hide-compact-toolbar attribute toggles it in place on <api-viewer>', async () => {
    defineApiViewer()
    const shared = widths(390, cleanups)
    const s = await petSession(cleanups)
    const el = document.createElement('api-viewer') as ApiViewerElement & { session?: unknown; viewer?: { navigate(t: object): void } }
    el.style.height = '600px'
    el.setAttribute('hide-compact-toolbar', '')
    el.setAttribute('examples', 'sidebar')
    el.setAttribute('show-links', '')
    el.session = s
    host() // the geometry stubs
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.querySelector('.av-lines'))
    await tick()
    const v = el.viewer
    expect(v).toBeTruthy()
    expect(barShown(el)).toBe(false)
    el.removeAttribute('hide-compact-toolbar')
    await tick()
    shared.resize(390, el)
    await tick()
    expect(el.viewer).toBe(v)
    expect(barShown(el)).toBe(true)
    el.setAttribute('hide-compact-toolbar', '')
    await tick()
    expect(el.viewer).toBe(v)
    expect(barShown(el)).toBe(false)
  })
})

describe('T-33 openNav, openPanel, closeOverlays', () => {
  it('t33 390: openNav opens the drawer, with search in search mode; closeOverlays closes it; state().overlay follows and the state event fires', async () => {
    const { el, v } = await narrow(390, cleanups, hidden)
    const seen: (string | undefined)[] = []
    v.on('state', (s) => seen.push((s as ViewerState & { overlay?: string }).overlay))
    expect(overlayOf(v)).toBe('none')
    expect(v.openNav()).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('nav')
    expect(el.classList.contains('av-left-open')).toBe(true)
    expect(el.querySelector('.av-outline > .av-dlg')!.getAttribute('role')).toBe('dialog')
    expect(v.closeOverlays()).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('none')
    expect(el.classList.contains('av-left-open')).toBe(false)
    expect(v.closeOverlays()).toBe(false)
    expect(v.openNav({ search: true })).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('search')
    expect(el.classList.contains('av-left-search')).toBe(true)
    expect(activeIn(el)).toBe(el.querySelector('.av-outline .av-search'))
    v.closeOverlays()
    await tick()
    expect(seen).toEqual(expect.arrayContaining(['nav', 'search', 'none']))
  })

  it('t33 390: openPanel opens the bottom sheet on the tab; closeOverlays puts it back to the peek', async () => {
    const { el, v } = await narrow(390, cleanups, hidden)
    expect(el.classList.contains('av-right-peek')).toBe(true)
    expect(v.openPanel('links')).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('panel')
    expect(el.classList.contains('av-right-open')).toBe(true)
    expect(el.querySelector('.av-expane [role="tab"][data-tab="links"]')!.getAttribute('aria-selected')).toBe('true')
    expect(v.closeOverlays()).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('none')
    expect(el.classList.contains('av-right-open')).toBe(false)
    expect(el.classList.contains('av-right-peek')).toBe(true)
    expect(v.openPanel()).toBe(true)
    await tick()
    expect(el.classList.contains('av-right-open')).toBe(true)
  })

  it('t33 768: openPanel opens the side sheet on the tab; closeOverlays closes it', async () => {
    const { el, v } = await narrow(768, cleanups, hidden)
    expect(v.openPanel('examples')).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('panel')
    expect(el.classList.contains('av-right-open')).toBe(true)
    expect(v.closeOverlays()).toBe(true)
    await tick()
    expect(el.classList.contains('av-right-open')).toBe(false)
    expect(overlayOf(v)).toBe('none')
  })

  it('t33 1100: openNav expands a folded rail (overlay stays none); an expanded column returns false; openPanel opens the side sheet', async () => {
    const { el, v } = await narrow(1100, cleanups, hidden)
    expect(v.openNav()).toBe(false)
    el.querySelector<HTMLElement>('.av-sb-rail')!.click()
    await tick()
    expect(el.classList.contains('av-left-rail')).toBe(true)
    expect(v.openNav()).toBe(true)
    await tick()
    expect(el.classList.contains('av-left-rail')).toBe(false)
    expect(overlayOf(v)).toBe('none')
    expect(v.openNav()).toBe(false)
    // with search: the docked field is focused
    expect(v.openNav({ search: true })).toBe(true)
    await tick()
    expect(activeIn(el)).toBe(el.querySelector('.av-outline .av-search'))
    expect(v.openPanel('links')).toBe(true)
    await tick()
    expect(overlayOf(v)).toBe('panel')
    expect(el.classList.contains('av-right-open')).toBe(true)
  })

  it('t33 1300: openNav() is false; openNav({ search: true }) focuses the docked search and is true; nothing is an overlay', async () => {
    const { el, v } = await narrow(1300, cleanups, hidden)
    expect(v.openNav()).toBe(false)
    expect(v.openNav({ search: true })).toBe(true)
    await tick()
    expect(activeIn(el)).toBe(el.querySelector('.av-outline .av-search'))
    expect(overlayOf(v)).toBe('none')
    expect(noOverlay(el)).toEqual([])
    // the docked column only selects the tab
    v.openPanel('links')
    await tick()
    expect(el.querySelector('.av-expane [role="tab"][data-tab="links"]')!.getAttribute('aria-selected')).toBe('true')
    expect(overlayOf(v)).toBe('none')
    expect(v.closeOverlays()).toBe(false)
  })

  it.each([390, 768, 1100, 1300])('t33 %i: with hideSidebar every nav call is false and nothing changes', async (w) => {
    const { el, v } = await narrow(w, cleanups, { ...hidden, hideSidebar: true })
    const before = JSON.stringify({ s: v.state(), c: [...el.classList] })
    expect(v.openNav()).toBe(false)
    expect(v.openNav({ search: true })).toBe(false)
    await tick()
    expect(JSON.stringify({ s: v.state(), c: [...el.classList] })).toBe(before)
    expect(overlayOf(v)).toBe('none')
    expect(el.classList.contains('av-left-open')).toBe(false)
  })

  it.each([390, 768])('t33 %i: openPanel on the Overview without content is false', async (w) => {
    const { el, v } = await narrow(w, cleanups, { ...hidden, entry: false })
    await until(() => !!el.querySelector('.av-overview'))
    expect(v.openPanel()).toBe(false)
    expect(v.openPanel('links')).toBe(false)
    expect(overlayOf(v)).toBe('none')
  })

  it('t33 the focus returns to the element focused before the call, else to the shell root', async () => {
    const { el, v } = await narrow(768, cleanups, hidden)
    const btn = document.createElement('button')
    btn.textContent = 'Entries'
    document.body.append(btn)
    btn.focus()
    expect(v.openNav()).toBe(true)
    await tick()
    expect(el.querySelector('.av-outline')!.contains(activeIn(el))).toBe(true)
    v.closeOverlays()
    await tick()
    expect(document.activeElement).toBe(btn)
    // nothing focused before: the shell's root
    btn.blur()
    expect(v.openPanel('examples')).toBe(true)
    await tick()
    v.closeOverlays()
    await tick()
    expect(document.activeElement).toBe(el)
  })

  it('t33 the bar is built when shown again and its buttons drive the same overlays', async () => {
    const { el, v } = await narrow(390, cleanups, hidden)
    expect(barShown(el)).toBe(false)
    v.setCompactToolbar(true)
    await tick()
    el.querySelector<HTMLElement>('.av-tb-menu')!.click()
    await tick()
    expect(overlayOf(v)).toBe('nav')
    expect(v.closeOverlays()).toBe(true)
  })

  it('t33 the embed exposes no such method', async () => {
    const s = await petSession(cleanups)
    const el = host()
    el.style.height = '400px'
    const e = createEmbed(el, { session: s, pointer: '#/paths/~1pets/get' }) as unknown as Record<string, unknown>
    cleanups.push(() => (e as unknown as { destroy(): void }).destroy())
    for (const name of ['openNav', 'openPanel', 'closeOverlays', 'setCompactToolbar']) expect(e[name]).toBeUndefined()
    await tick()
    expect(el.querySelector('.av-tb')).toBeNull()
  })
})
