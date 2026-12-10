// 0.3.5: every boolean option defaults to false, so the ones that defaulted to true took their opposite name. The old
// names (options, attributes, setters) still work, as the opposite value, each with one console warning; the new name
// wins when both are given.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createChangesBar } from '../../../src/dom/changes-bar'
import { createController } from '../../../src/dom/controller'
import type { ApiViewerElement } from '../../../src/dom/element'
import { defineApiViewer } from '../../../src/dom/element'
import { createExamples } from '../../../src/dom/examples'
import { createSidebar } from '../../../src/dom/sidebar'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'

const cleanups: (() => void)[] = []
let warn: { mock: { calls: unknown[][] }; mockClear(): void; mockRestore(): void }
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  warn.mockRestore()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const host = () => {
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.append(el)
  return el
}
const doc = (v2: boolean) => ({
  openapi: '3.1.0',
  info: { title: 'Pets', version: v2 ? '2' : '1' },
  paths: { '/pets': { get: { summary: 'List pets', responses: { '200': { description: v2 ? 'ok' : 'fine' } } } } },
  components: { schemas: { Pet: { type: 'object' } } },
})
async function sessionOf(): Promise<Session> {
  const s = createSession({ before: { document: doc(false) }, after: { document: doc(true) } }, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
/** the warnings that name `name`, by their text */
const warned = (name: string) => warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes(`\`${name}\``))

describe('the deprecated names still work, as the opposite value', () => {
  it('createViewer: sidebar, changesBar, hideUnchanged; setHideUnchanged; one warning each', async () => {
    const s = await sessionOf()
    const el = host()
    const v = createViewer(el, { session: s, routing: 'none', sidebar: false, changesBar: false, hideUnchanged: false })
    cleanups.push(() => v.destroy())
    expect(v.state()).toMatchObject({ sidebar: false, changesBar: false, showUnchanged: true, hideUnchanged: false })
    v.setHideUnchanged(true)
    v.setHideUnchanged(true)
    expect(v.state().showUnchanged).toBe(false)
    for (const n of ['createViewer.sidebar', 'createViewer.changesBar', 'createViewer.hideUnchanged', 'viewer.setHideUnchanged'])
      expect(warned(n)).toHaveLength(1)
    // the new names: no warning; the new name wins over the old one
    warn.mockClear()
    const w = createViewer(host(), { session: s, routing: 'none', hideSidebar: false, sidebar: false, showUnchanged: true })
    cleanups.push(() => w.destroy())
    expect(w.state()).toMatchObject({ sidebar: true, showUnchanged: true })
    expect(warned('createViewer.showUnchanged')).toEqual([])
  })

  it('createController: hideUnchanged and setHideUnchanged; both events still fire', async () => {
    const ctl = createController(await sessionOf(), { hideUnchanged: false })
    cleanups.push(() => ctl.destroy())
    expect(ctl.state().showUnchanged).toBe(true)
    const seen: string[] = []
    ctl.on('showUnchanged', (e) => seen.push(`show ${e.show}`))
    ctl.on('hideUnchanged', (e) => seen.push(`hide ${e.on}`))
    ctl.setHideUnchanged(true)
    expect(seen).toEqual(['show false', 'hide true'])
    expect(warned('createController.hideUnchanged')).toHaveLength(1)
    expect(warned('controller.setHideUnchanged')).toHaveLength(1)
  })

  it('createSidebar: hideSchemas and content; createExamples: picker; createChangesBar: remember', async () => {
    const s = await sessionOf()
    const el = host()
    const sb = createSidebar(el, { session: s, hideSchemas: false, content: false, filter: { changedOnly: false } })
    cleanups.push(() => sb.destroy())
    expect([...el.querySelectorAll('.av-o-group')].map((g) => g.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Schemas')]),
    )
    expect(warned('createSidebar.hideSchemas')).toHaveLength(1)
    expect(warned('createSidebar.content')).toHaveLength(1)
    const b = createExamples(host(), { picker: false })
    cleanups.push(() => b.destroy())
    expect(warned('createExamples.picker')).toHaveLength(1)
    const bar = createChangesBar(host(), { remember: false })
    cleanups.push(() => bar.destroy())
    expect(warned('createChangesBar.remember')).toHaveLength(1)
  })

  it('<api-viewer>: sidebar="false", changes-bar="false", hide-schemas="false" read as hide-sidebar, hide-changes-bar, show-schemas', async () => {
    defineApiViewer()
    const s = await sessionOf()
    const el = document.createElement('api-viewer') as ApiViewerElement
    el.setAttribute('sidebar', 'false')
    el.setAttribute('changes-bar', 'false')
    el.setAttribute('hide-schemas', 'false')
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer?.outline())
    expect(el.viewer!.state()).toMatchObject({ sidebar: false, changesBar: false })
    expect(el.viewer!.outline()!.showSchemas).toBe(true)
    expect(warned('<api-viewer sidebar>')).toHaveLength(1)
    expect(warned('<api-viewer changes-bar>')).toHaveLength(1)
    expect(warned('<api-viewer hide-schemas>')).toHaveLength(1)
  })
})
