// The viewer's back / forward (hash routing) goes through its controller: components attached to `viewer.controller`
// hear a `navigate` event and follow the entry the history restores.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createViewer } from '../../../src/dom/viewer'
import { createSession } from '../../../src/session/session'
import { host } from '../../helpers/geometry'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const op = (summary: string) => ({ summary, responses: { '200': { description: 'ok' } } })
const doc = {
  openapi: '3.1.0',
  info: { title: 'Pets', version: '1' },
  paths: { '/pets': { get: op('List pets') }, '/stores': { get: op('List stores') } },
}

describe("the viewer's history", () => {
  it('back to an earlier entry is a navigate event of its controller', async () => {
    const session = createSession({ document: doc }, { worker: false })
    cleanups.push(() => session.destroy())
    await session.whenReady()
    // the address bar, without happy-dom's own history (its entries are loaded again when its window closes)
    let hash = ''
    vi.spyOn(location, 'hash', 'get').mockImplementation(() => hash)
    vi.spyOn(history, 'pushState').mockImplementation((_s, _t, url) => {
      hash = String(url ?? '')
    })
    const el = host()
    el.style.height = '600px'
    const v = createViewer(el, { session, routing: 'hash' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-outline .av-o-entry'))
    v.navigate({ entry: 'GET /pets' })
    const first = location.hash
    v.navigate({ entry: 'GET /stores' })
    expect(location.hash).not.toBe(first)
    const seen: (string | undefined)[] = []
    cleanups.push(v.controller.on('navigate', (e) => seen.push(e.entry)))
    // the browser restores the first entry's address and tells the page
    hash = first
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(seen).toEqual(['GET /pets'])
    expect(v.controller.state().entry).toBe('GET /pets')
    expect(v.state().entry).toBe('GET /pets')
  })
})
