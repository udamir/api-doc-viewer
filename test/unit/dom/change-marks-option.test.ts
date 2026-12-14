// The change marks option (api-viewer-next#006): T-11 the controller, the viewer and the embed (default, setter, state,
// event, the root class), T-12 the element's change-marks attribute, T-13 a LinesView's option.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { type ControllerEvents, createController } from '../../../src/dom/controller'
import { createEmbed } from '../../../src/dom/embed'
import { type ApiViewerElement, defineApiViewer } from '../../../src/dom/element'
import { createViewer } from '../../../src/dom/viewer'
import { LinesView } from '../../../src/lines/view'
import { createSession } from '../../../src/session/session'
import { parseLines } from '../../helpers/dsl'
import { host } from '../../helpers/geometry'
import { compared } from '../../helpers/word-diff-session'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const page = async () => {
  const s = createSession(compared(), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const box = () => {
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.append(el)
  return el
}
const AR = 'lb-marks-ar'

describe('T-11 controller, viewer, embed', () => {
  it("t11 the controller: 'changed' by default; setChangeMarks emits changeMarks then state; the same value emits nothing", async () => {
    const s = await page()
    const ctl = createController(s)
    cleanups.push(() => ctl.destroy())
    expect(ctl.state().changeMarks).toBe('changed')
    const seen: [string, unknown][] = []
    for (const n of ['changeMarks', 'state'] as const) ctl.on(n as keyof ControllerEvents, ((e: unknown) => seen.push([n, e])) as never)
    ctl.setChangeMarks('added-removed')
    expect(seen.map(([n]) => n)).toEqual(['changeMarks', 'state'])
    expect(seen[0]![1]).toEqual({ marks: 'added-removed' })
    expect(ctl.state().changeMarks).toBe('added-removed')
    seen.length = 0
    ctl.setChangeMarks('added-removed')
    expect(seen).toEqual([])
    const started = createController(s, { changeMarks: 'added-removed' })
    cleanups.push(() => started.destroy())
    expect(started.state().changeMarks).toBe('added-removed')
  })
  it('t11 the viewer: the root class follows the option and the setter', async () => {
    const s = await page()
    const el = box()
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true })
    cleanups.push(() => v.destroy())
    expect(v.state().changeMarks).toBe('changed')
    expect(el.querySelector(`.${AR}`)).toBeNull()
    v.setChangeMarks('added-removed')
    expect(v.state().changeMarks).toBe('added-removed')
    expect(el.classList.contains(AR) || !!el.querySelector(`.av-root.${AR}`)).toBe(true)
    v.setChangeMarks('changed')
    expect(el.classList.contains(AR) || !!el.querySelector(`.${AR}`)).toBe(false)
    const el2 = box()
    const v2 = createViewer(el2, { session: s, routing: 'none', changeMarks: 'added-removed' })
    cleanups.push(() => v2.destroy())
    expect(v2.state().changeMarks).toBe('added-removed')
    expect(el2.classList.contains(AR) || !!el2.querySelector(`.av-root.${AR}`)).toBe(true)
  })
  it('t11 the embed: option and setter', async () => {
    const s = await page()
    const el = box()
    const e = createEmbed(el, { session: s, pointer: '#/paths/~1pets/get', changeMarks: 'added-removed' })
    cleanups.push(() => e.destroy())
    await until(() => !!el.querySelector('.lb-wd'))
    expect(el.classList.contains(AR) || !!el.querySelector(`.${AR}`)).toBe(true)
    e.setChangeMarks('changed')
    expect(el.classList.contains(AR) || !!el.querySelector(`.${AR}`)).toBe(false)
  })
})

describe('T-12 <api-viewer change-marks>', () => {
  defineApiViewer()
  it('t12 observed and live: the same viewer follows it; removed: changed', async () => {
    const { ApiViewerElement: E } = await import('../../../src/dom/element')
    expect(E.observedAttributes).toContain('change-marks')
    const s = await page()
    const el = document.createElement('api-viewer') as ApiViewerElement
    el.setAttribute('change-marks', 'added-removed')
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer)
    const v = el.viewer!
    expect(v.state().changeMarks).toBe('added-removed')
    el.setAttribute('change-marks', 'changed')
    await until(() => v.state().changeMarks === 'changed')
    el.setAttribute('change-marks', 'added-removed')
    await until(() => v.state().changeMarks === 'added-removed')
    el.removeAttribute('change-marks')
    await until(() => v.state().changeMarks === 'changed')
    expect(el.viewer).toBe(v)
  })
})

describe('T-13 a LinesView', () => {
  const DOC = parseLines('=_0 n:Pet\n~b1 n:id | -t:integer | +t:string')
  it('t13 the option sets the root class; update switches it without new tokens', () => {
    const h = host()
    const v = new LinesView(h, DOC, { view: 'side-by-side' })
    cleanups.push(() => v.destroy())
    const root = h.querySelector('.lb-root')!
    expect(root.classList.contains(AR)).toBe(false)
    expect(h.querySelector('.lb-was')?.textContent).toBe('integer')
    v.update({ changeMarks: 'added-removed' })
    expect(h.querySelector('.lb-root')!.classList.contains(AR)).toBe(true)
    expect(h.querySelector('.lb-was')?.textContent).toBe('integer')
    v.update({ changeMarks: 'changed' })
    expect(h.querySelector('.lb-root')!.classList.contains(AR)).toBe(false)
    const h2 = host()
    const v2 = new LinesView(h2, DOC, { view: 'inline', changeMarks: 'added-removed' })
    cleanups.push(() => v2.destroy())
    expect(h2.querySelector('.lb-root')!.classList.contains(AR)).toBe(true)
  })
})
