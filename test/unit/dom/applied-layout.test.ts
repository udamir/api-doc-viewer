// The compare layout drawn by width (api-viewer-next#008, D-18): the controller keeps the chosen `layout` and draws
// `appliedLayout`. Phone: inline whatever is chosen. 640-899: inline until the reader (the changes bar or a host's
// `setLayout`) picks Side by side there. 900 and wider: the chosen layout.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { type Controller, type Layout, createController } from '../../../src/dom/controller'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { compared } from '../../helpers/word-diff-session'
import { host } from '../../helpers/geometry'
import { widths } from '../../helpers/widths'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const settle = () => new Promise((r) => setTimeout(r, 30))
const makeSession = async () => {
  const s: Session = createSession(compared(), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}

type Limit = 'inline' | 'inline-default' | 'none'
/** what Phase 2 adds to the controller */
type Adaptive = Controller & {
  setWidthLimit(limit: Limit): void
  readonly appliedLayout: Layout
  readonly layout: Layout
  readonly view: string
}
const adaptive = (c: Controller) => c as Adaptive

describe('T-03 the applied compare layout: the controller', () => {
  const diff = async (layout?: Layout) => {
    const ctl = adaptive(createController(await makeSession(), { mode: 'diff', ...(layout ? { layout } : {}) }))
    cleanups.push(() => ctl.destroy())
    ctl.navigate({ entry: 'GET /pets', mode: 'diff' })
    return ctl
  }

  it('t03 a phone (limit inline): inline whatever is chosen, the choice is kept', async () => {
    const ctl = await diff('side-by-side')
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
    adaptive(ctl).setWidthLimit('inline')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    expect(ctl.layout).toBe('side-by-side')
    expect(ctl.view).toBe('inline')
    ctl.setLayout('side-by-side')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    expect(ctl.layout).toBe('side-by-side')
    ctl.setLayout('inline')
    adaptive(ctl).setWidthLimit('none')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    expect(ctl.view).toBe('inline')
  })

  it('t03 a tablet (inline-default): inline at the start, the option is no pick; a pick draws side by side; inline again', async () => {
    const ctl = await diff('side-by-side')
    adaptive(ctl).setWidthLimit('inline-default')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    expect(ctl.layout).toBe('side-by-side')
    expect(ctl.view).toBe('inline')
    ctl.setLayout('side-by-side')
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
    expect(ctl.view).toBe('side-by-side')
    ctl.setLayout('inline')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    expect(ctl.layout).toBe('inline')
    // picked again: drawn again
    ctl.setLayout('side-by-side')
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
  })

  it('t03 a pick made at 900 or wider needs no flag: back on a tablet it is inline again', async () => {
    const ctl = await diff('inline')
    adaptive(ctl).setWidthLimit('none')
    ctl.setLayout('side-by-side')
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
    adaptive(ctl).setWidthLimit('inline-default')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    expect(ctl.layout).toBe('side-by-side')
  })

  it('t03 a pick made on a tablet stays when the shell widens, and a pick on a phone is kept for later', async () => {
    const ctl = await diff('inline')
    adaptive(ctl).setWidthLimit('inline-default')
    ctl.setLayout('side-by-side')
    adaptive(ctl).setWidthLimit('none')
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
    adaptive(ctl).setWidthLimit('inline')
    expect(adaptive(ctl).appliedLayout).toBe('inline')
    adaptive(ctl).setWidthLimit('none')
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
  })

  it('t03 a layout event on every change of the applied layout, none when it stays', async () => {
    const ctl = await diff('side-by-side')
    const seen: Layout[] = []
    ctl.on('layout', (e) => seen.push(e.layout))
    adaptive(ctl).setWidthLimit('inline') // side -> inline
    expect(seen.length).toBe(1)
    adaptive(ctl).setWidthLimit('inline-default') // inline -> inline
    expect(seen.length).toBe(1)
    adaptive(ctl).setWidthLimit('none') // inline -> side
    expect(seen.length).toBe(2)
    expect(adaptive(ctl).appliedLayout).toBe('side-by-side')
    adaptive(ctl).setWidthLimit('inline-default') // side -> inline
    expect(seen.length).toBe(3)
    ctl.setLayout('side-by-side') // inline -> side (the pick)
    expect(seen.length).toBe(4)
  })

  it('t03 documentation is drawn as docs whatever the limit', async () => {
    const ctl = await diff('side-by-side')
    adaptive(ctl).setWidthLimit('inline')
    ctl.navigate({ entry: 'GET /pets', mode: 'after' })
    expect(ctl.view).toBe('docs')
  })
})

describe('T-03 the applied compare layout: the viewer', () => {
  const open = async (o: { layout?: Layout }) => {
    const el = host()
    el.style.height = '600px'
    const v: Viewer = createViewer(el, { routing: 'none', session: await makeSession(), ...o })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    v.navigate({ entry: 'GET /pets', mode: 'diff' })
    // a phone's changes bar has no layout switch (its compact row, D-22): its menu button says the bar is drawn
    await until(() => !!el.querySelector('.av-cb-lay, .av-cb-more'))
    await settle()
    return { el, v }
  }
  const applied = (v: Viewer) => (v.state() as unknown as { appliedLayout: Layout }).appliedLayout
  const pressed = (el: HTMLElement) => el.querySelector<HTMLElement>('.av-cb-lay[aria-pressed="true"]')?.dataset.layout
  const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

  it('t03 a viewer created with layout side-by-side at 768 starts inline; the changes bar and a host pick side by side; inline again', async () => {
    widths(768, cleanups)
    const { el, v } = await open({ layout: 'side-by-side' })
    expect(v.state().layout).toBe('side-by-side')
    expect(applied(v)).toBe('inline')
    expect(el.classList.contains('av-inline')).toBe(true)
    expect(v.controller.state().view).toBe('inline')
    expect(pressed(el)).toBe('inline')

    // the changes bar's button
    click(el.querySelector('.av-cb-lay[data-layout="side-by-side"]')!)
    await settle()
    expect(v.state().layout).toBe('side-by-side')
    expect(applied(v)).toBe('side-by-side')
    expect(el.classList.contains('av-inline')).toBe(false)
    expect(v.controller.state().view).toBe('side-by-side')
    expect(pressed(el)).toBe('side-by-side')

    // a host's call
    v.setLayout('inline')
    await settle()
    expect(applied(v)).toBe('inline')
    expect(pressed(el)).toBe('inline')
    v.setLayout('side-by-side')
    await settle()
    expect(applied(v)).toBe('side-by-side')
    expect(el.classList.contains('av-inline')).toBe(false)
  })

  it('t03 a phone is inline whatever is chosen; the state event says the applied layout; 1024 draws the choice', async () => {
    const w = widths(390, cleanups)
    const { el, v } = await open({ layout: 'side-by-side' })
    const events: Layout[] = []
    v.on('state', (s) => events.push((s as unknown as { appliedLayout: Layout }).appliedLayout))
    expect(applied(v)).toBe('inline')
    v.setLayout('side-by-side')
    await settle()
    expect(v.state().layout).toBe('side-by-side')
    expect(applied(v)).toBe('inline')
    expect(el.classList.contains('av-inline')).toBe(true)
    w.resize(1024, el)
    await settle()
    expect(applied(v)).toBe('side-by-side')
    expect(el.classList.contains('av-inline')).toBe(false)
    expect(events).toContain('side-by-side')
  })

  it('t03 at 1300 the choice is drawn, and narrowing and widening again keeps it', async () => {
    const w = widths(1300, cleanups)
    const { el, v } = await open({ layout: 'side-by-side' })
    expect(applied(v)).toBe('side-by-side')
    w.resize(768, el)
    await settle()
    expect(applied(v)).toBe('inline')
    w.resize(1300, el)
    await settle()
    expect(applied(v)).toBe('side-by-side')
    expect(v.state().layout).toBe('side-by-side')
  })
})
