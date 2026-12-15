// Task 007, Phase 5 fix cycle 1 (work/verify-phase5.md): F-01 the focus after an exit lands on a shown element (the
// Overview's table, not its hidden scroller), F-02 destroy() restores only a version that was loaded and never into an
// element's own session being destroyed, F-05 an `entry` + `read` embed maps its pointer into workspace versions only.
// F-06 (a stacked column's list asked for once its tab is chosen) is in history-shells.test.ts T-35. F-01 in the
// stacked pane and F-04 (the column's floor) need a layout: temp/phase5-shots/focus.mjs checks them in Chrome.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createController } from '../../../src/dom/controller'
import { createEmbed } from '../../../src/dom/embed'
import { type ApiViewerElement, defineApiViewer } from '../../../src/dom/element'
import { deferred, fakeHistory, fixtureText, petsInput } from '../../helpers/history-provider'
import {
  api,
  barShown,
  cleanups,
  exitBtn,
  histOf,
  host,
  page,
  reset,
  rowsOf,
  settle,
  text,
  until,
  viewerOn,
} from '../../helpers/history-viewer'

afterEach(() => {
  reset()
  vi.unstubAllGlobals()
})

/** whether an element or one of its ancestors is hidden by an inline `display: none` or `hidden` */
const hiddenIn = (el: Element | null): boolean => {
  for (let e = el; e; e = e.parentElement) if ((e as HTMLElement).hidden || (e as HTMLElement).style?.display === 'none') return true
  return false
}

describe('F-01 focus after the exit on the Overview (D-25)', () => {
  it("F-01 lands on the Overview table's viewport, not the hidden Overview scroller", async () => {
    const h = fakeHistory()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', examples: 'sidebar' })
    await v.ready
    await until(() => rowsOf(el).length === 3)
    expect(await api(v).openHistory({ version: 'v1' })).toBe(true)
    await until(() => barShown(el))
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && !barShown(el))
    await settle(50)
    const a = document.activeElement!
    expect(a.closest('.av-ovt')).not.toBeNull()
    expect(hiddenIn(a)).toBe(false)
  })
})

describe('F-02 destroy() restores only a version shown, never into a session being destroyed (D-28)', () => {
  it('F-02 a controller destroyed while a version is still read loads nothing', async () => {
    const h = fakeHistory()
    const gate = deferred()
    h.gate.read = gate
    const s = await page()
    const ctl = createController(s, { history: h.provider, entry: 'GET /pets' } as never)
    let loads = 0
    s.on('loading', () => loads++)
    void (ctl as unknown as { openHistory(r: { version: string }): Promise<boolean> }).openHistory({ version: 'v1' })
    await until(() => h.calls.read.length === 1)
    ctl.destroy()
    gate.resolve()
    await settle(100)
    expect(loads).toBe(0)
  })

  it("F-02 an element's own session in history View: remove() fetches and loads nothing more", async () => {
    const fetch = vi.fn(async () => new Response(fixtureText(3), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    defineApiViewer()
    const h = fakeHistory()
    const el = document.createElement('api-viewer') as ApiViewerElement & { history?: unknown }
    for (const [k, val] of Object.entries({ src: 'http://example.test/pets.yaml', worker: 'false', routing: 'none' }))
      el.setAttribute(k, val)
    el.history = h.provider
    document.body.append(el)
    await until(() => !!el.viewer && el.session?.state === 'ready')
    const s = el.session!
    expect(await el.viewer!.openHistory({ version: 'v1' })).toBe(true)
    const fetched = fetch.mock.calls.length
    let loads = 0
    s.on('loading', () => loads++)
    el.remove()
    await settle(100)
    expect(fetch.mock.calls.length).toBe(fetched)
    expect(loads).toBe(0)
    expect(s.state).toBe('destroyed')
  })
})

describe('F-05 an entry + read embed maps its pointer into workspace versions only (D-11)', () => {
  it('F-05 a version that is one document (ApiInput) resolves the pointer as given', async () => {
    const PATH = 'pets.yaml'
    const read = async (path: string) => (path === PATH ? fixtureText(3) : null)
    const h = fakeHistory({ contents: { v1: petsInput(1), v2: petsInput(2) } })
    const el = host()
    const e = createEmbed(el, {
      entry: PATH,
      read,
      worker: false,
      pointer: '#/paths/~1legacy/get',
      examples: 'sidebar',
      history: h.provider,
    } as never)
    cleanups.push(() => e.destroy())
    await until(() => !!e.resolution)
    const hx = e as unknown as { openHistory(r: { version: string }): Promise<boolean>; historyState?: { absent?: boolean } }
    expect(await hx.openHistory({ version: 'v1' })).toBe(true)
    await until(() => text(el.querySelector('.av-embed-in')).includes('Legacy listing'))
    expect(hx.historyState?.absent).toBeFalsy()
    expect(el.querySelector('.av-embed-msg')).toBeNull()
  })
})
