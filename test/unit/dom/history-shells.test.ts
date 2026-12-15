// Task 007, phase 5: history in the stacked pane, the embed and the custom element (T-35, T-36, T-37, T-52, T-53, T-55,
// T-56). The single pane's tab, bar and route are in history-tab / history-bar / history-routing.test.ts, the Phase 4
// Lows (F-01, F-03, F-04) in history-phase4-lows.test.ts. Documents: test/unit/fixtures/history/pets-{1,2,3}.yaml
// (v1 and v2 have `GET /legacy`, v3 does not); provider: test/helpers/history-provider.ts; DOM helpers:
// test/helpers/history-viewer.ts.
//
// Assumptions the design leaves open (the implementer may adjust the tests where these differ, not the behaviour):
// - The embed's API is the design's: `EmbedOptions.history`, `Embed.setHistory`, `openHistory(route): Promise<boolean>`,
//   `closeHistory(): Promise<void>`, `readonly historyState`, and the event `history` `{ state, cause }` (the
//   controller's `HistoryState` and causes; calls on the embed are cause `api`). An embed has no router: nothing is
//   written anywhere.
// - The embed's History UI is `.av-expane` (its examples panel) with `[role=tablist]` tabs `data-tab="examples" |
//   "history"`; with examples not in a panel (`'block'`, the default) the same panel appears with a plain `History`
//   heading and no tablist (Q-06). Its bar is `.av-hb`, the previous sibling of `.av-embed-body` in the embed's root.
// - The stacked pane's columns are `.av-stk-ex[data-id=<entry id>]` (as today); with a provider each has a tablist with
//   `data-tab` `examples` and `history`; the bar is the first child of `.av-stackpane` (not in `.av-main`).
// - The embed's "missing in history mode" message is `.av-embed-msg`: "Not in this version." (View) or "Not in either
//   version." (Diff); the pickers name the versions (#007 UI text pass, 2026-12-15; D-11 said "Not in v1.4.0.").
// - The element: `el.history = provider` (a property, not an attribute) and the event `av-history` with the shell's
//   `history` event as `detail`. A shell that is made again (RECREATE attribute) on an own session is loaded from an
//   `src` url that a stubbed `fetch` answers.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createController } from '../../../src/dom/controller'
import { createEmbed, type Embed } from '../../../src/dom/embed'
import { ApiViewerElement, defineApiViewer } from '../../../src/dom/element'
import { createViewer } from '../../../src/dom/viewer'
import { fakeHistory, fixtureText, petsInput, version, type FakeHistory } from '../../helpers/history-provider'
import {
  barOf,
  barShown,
  cleanups,
  exitBtn,
  histOf,
  host,
  page,
  reset,
  rowMain,
  rowsOf,
  settle,
  tabNamed,
  tabs,
  text,
  until,
  viewerOn,
} from '../../helpers/history-viewer'

afterEach(() => {
  reset()
  vi.unstubAllGlobals()
})

type Route = { version?: string; from?: string }
type HState = { mode: string; status: string; version?: string; from?: string; absent?: boolean; error?: { kind: string; message: string } }
type HEvent = { state: HState | undefined; cause: string }
/** the shell's history API (typed loosely: the embed gets it in Phase 5) */
type HApi = {
  openHistory(r: Route): Promise<boolean>
  closeHistory(): Promise<void>
  setHistory(h: unknown): void
  readonly historyState?: HState
  on(e: 'history', cb: (x: HEvent) => void): () => void
}
const hx = (e: Embed) => e as unknown as HApi

const embedOn = (el: HTMLElement, o: Record<string, unknown>) => {
  const e = createEmbed(el, o as never)
  cleanups.push(() => e.destroy())
  return e
}
const col = (el: ParentNode, id: string) => el.querySelector<HTMLElement>(`.av-stk-ex[data-id="${id}"]`)
const tabIds = (el: ParentNode) => tabs(el).map((t) => t.dataset.tab)

// ---------------------------------------------------------------------------------------------- T-35 stacked

describe('T-35 stacked (D-06)', () => {
  async function stacked(h: FakeHistory, o: Record<string, unknown> = {}) {
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, pane: 'stacked', examples: 'sidebar', expand: 'all', ...o })
    await v.ready
    await until(() => !!col(el, 'GET /pets') && !!col(el, 'POST /pets'))
    return { s, el, v }
  }

  it('T-35 every open entry has Examples | History; a version picked in one column puts the whole stack on it, the bar first in .av-stackpane, no changes row', async () => {
    const h = fakeHistory()
    const { s, el, v } = await stacked(h)
    const original = s.input
    for (const id of ['GET /pets', 'POST /pets']) {
      await until(() => !!tabNamed(col(el, id)!, 'History'))
      expect(tabIds(col(el, id)!)).toEqual(['examples', 'history'])
    }
    // a stacked column asks for its list once the History tab is chosen (verify-phase5 F-06; the tab is page-wide,
    // so every column then lists its own entry's history)
    await settle(100)
    expect(h.calls.list.some((c) => c.target.kind === 'entry')).toBe(false)
    tabNamed(col(el, 'GET /pets')!, 'History')!.click()
    await until(() => h.calls.list.some((c) => c.target.kind === 'entry' && c.target.entry?.id === 'POST /pets'))
    expect(h.calls.list.some((c) => c.target.kind === 'entry' && c.target.entry?.id === 'GET /pets')).toBe(true)
    await until(() => rowsOf(col(el, 'GET /pets')!).length === 3)
    const row = rowsOf(col(el, 'GET /pets')!).find((li) => text(li).includes('v1.0.0'))!
    rowMain(row).click()

    await until(() => histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'view', version: 'v1' })
    // the whole stack is on v1: it has the operation v3 lacks
    await until(() => !!el.querySelector('.av-stack-list [data-id="GET /legacy"]'))
    expect(s.input).not.toBe(original)
    // the bar sits above the stack, shown, with its exit
    const pane = el.querySelector<HTMLElement>('.av-stackpane')!
    expect(pane.firstElementChild).toBe(barOf(el))
    expect(barOf(el)!.closest('.av-main')).toBeNull()
    expect(barShown(el)).toBe(true)
    expect(exitBtn(el)).not.toBeNull()
    expect(pane.querySelector('.av-cb-row')).toBeNull()
    // the columns keep their tab and mark the version shown
    await until(
      () =>
        !!rowsOf(col(el, 'GET /pets')!)
          .find((li) => text(li).includes('v1.0.0'))
          ?.classList.contains('av-hs-on'),
    )

    // Diff: the same bar, still no changes row in the stack
    expect(await v.openHistory({ from: 'v1' })).toBe(true)
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v1' })
    expect(s.info?.diff).toBe(true)
    expect(pane.firstElementChild).toBe(barOf(el))
    expect(pane.querySelector('.av-cb-row')).toBeNull()

    // the exit restores the original and takes the bar away
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && s.input === original)
    expect(barShown(el)).toBe(false)
    expect(el.querySelector('.av-stackpane .av-hb')).toBeNull()
    await until(() => !el.querySelector('.av-stack-list [data-id="GET /legacy"]'))
  })
})

// ---------------------------------------------------------------------------------------------- T-36 embed

describe('T-36 embed (D-06, D-20, D-30, Q-06)', () => {
  it("T-36 examples 'sidebar': Examples | History; View, Diff and the exit redraw, the bar is above .av-embed-body, events and historyState", async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const e = embedOn(el, { session: s, pointer: '#/paths/~1pets/get', examples: 'sidebar', history: h.provider })
    const events: HEvent[] = []
    hx(e).on('history', (x) => events.push(x))
    await until(() => !!e.resolution && !!tabNamed(el, 'History'))
    expect(tabIds(el)).toEqual(['examples', 'history'])
    expect(barShown(el)).toBe(false)
    expect(hx(e).historyState).toBeUndefined()

    expect(await hx(e).openHistory({ version: 'v1' })).toBe(true)
    expect(hx(e).historyState).toMatchObject({ mode: 'view', version: 'v1', status: 'ready' })
    expect(s.input).not.toBe(original)
    await until(() => barShown(el))
    expect(barOf(el)!.parentElement).toBe(el)
    expect(barOf(el)!.nextElementSibling?.classList.contains('av-embed-body')).toBe(true)
    expect(el.classList.contains('av-diff')).toBe(false)

    expect(await hx(e).openHistory({ from: 'v1' })).toBe(true)
    expect(hx(e).historyState).toMatchObject({ mode: 'diff', from: 'v1' })
    await until(() => el.classList.contains('av-diff'))

    await hx(e).closeHistory()
    expect(hx(e).historyState).toBeUndefined()
    expect(s.input).toBe(original)
    await until(() => !barShown(el) && !el.classList.contains('av-diff'))

    expect(events.every((x) => x.cause === 'api')).toBe(true)
    expect(events.some((x) => x.state?.status === 'ready' && x.state.mode === 'view' && x.state.version === 'v1')).toBe(true)
    expect(events.some((x) => x.state?.status === 'ready' && x.state.mode === 'diff' && x.state.from === 'v1')).toBe(true)
    expect(events.at(-1)!.state).toBeUndefined()
  })

  it("T-36 examples 'block' (the default): a History-only panel with a plain heading and no tablist", async () => {
    const h = fakeHistory()
    const s = await page()
    const el = host()
    embedOn(el, { session: s, pointer: '#/paths/~1pets/get', history: h.provider })
    await until(() => !!el.querySelector('.av-expane'))
    const pane = el.querySelector<HTMLElement>('.av-expane')!
    expect(tabs(el)).toHaveLength(0)
    expect(text(pane)).toContain('History')
    await until(() => rowsOf(pane).length === 3)
    // without a provider the embed has no such panel
    const plain = host()
    embedOn(plain, { session: s, pointer: '#/paths/~1pets/get' })
    await until(() => !!plain.querySelector('.av-embed-in .lb-pane > [data-k]'))
    expect(plain.querySelector('.av-expane')).toBeNull()
  })

  it('T-36 a pointer the version lacks reads "Not in this version." in place of "Nothing at"; the bar and the exit stay', async () => {
    // the list marks `v4` current, so `v3` (no GET /legacy) is a version to read
    const versions = [
      version('v4', { label: 'v4.0.0', current: true }),
      version('v3', { label: 'v3.0.0' }),
      version('v1', { label: 'v1.0.0' }),
    ]
    const h = fakeHistory({ versions, contents: { v1: petsInput(1), v3: petsInput(3) } })
    const s = await page()
    const original = s.input
    const el = host()
    const e = embedOn(el, { session: s, pointer: '#/paths/~1legacy/get', examples: 'sidebar', history: h.provider })
    await until(() => /Nothing at/.test(text(el.querySelector('.av-embed-msg'))))

    expect(await hx(e).openHistory({ version: 'v1' })).toBe(true)
    await until(() => text(el.querySelector('.av-embed-in')).includes('Legacy listing'))

    expect(await hx(e).openHistory({ version: 'v3' })).toBe(true)
    await until(() => /Not in this version\./.test(text(el.querySelector('.av-embed-msg'))))
    expect(text(el.querySelector('.av-embed-msg'))).not.toContain('Nothing at')
    expect(barShown(el)).toBe(true)
    expect(exitBtn(el)).not.toBeNull()

    exitBtn(el)!.click()
    await until(() => hx(e).historyState === undefined && s.input === original)
    await until(() => /Nothing at/.test(text(el.querySelector('.av-embed-msg'))))
  })

  it('T-36 setHistory(undefined) in history mode restores the original, drops the bar and the tab; setHistory(provider) adds the tab in place', async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const e = embedOn(el, { session: s, pointer: '#/paths/~1pets/get', examples: 'sidebar', history: h.provider })
    await until(() => !!tabNamed(el, 'History'))
    await hx(e).openHistory({ version: 'v1' })
    hx(e).setHistory(undefined)
    await until(() => s.input === original && hx(e).historyState === undefined)
    expect(barShown(el)).toBe(false)
    await until(() => !tabNamed(el, 'History'))
    hx(e).setHistory(h.provider)
    await until(() => !!tabNamed(el, 'History'))
  })
})

// ---------------------------------------------------------------------------------------------- T-37 element

describe('T-37 element (D-06, design § Element)', () => {
  defineApiViewer()
  const make = (attrs: Record<string, string>) => {
    const el = document.createElement('api-viewer') as ApiViewerElement & { history?: unknown }
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    return el
  }
  const attach = (el: HTMLElement) => {
    document.body.append(el)
    cleanups.push(() => el.remove())
  }

  it('T-37 history is a property, not an attribute', () => {
    expect(ApiViewerElement.observedAttributes).not.toContain('history')
  })

  it("T-37 a provider set before connect: the tab, and av-history mirrors the shell's history events", async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = make({ examples: 'sidebar', routing: 'none' })
    el.session = s
    el.history = h.provider
    attach(el)
    await until(() => !!el.viewer)
    const v = el.viewer!
    const fromShell: HEvent[] = []
    ;(v as unknown as HApi).on('history', (x) => fromShell.push(x))
    const fromElement: HEvent[] = []
    el.addEventListener('av-history' as never, ((ev: CustomEvent<HEvent>) => fromElement.push(ev.detail)) as never)
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!tabNamed(el, 'History'))

    expect(await (v as unknown as HApi).openHistory({ version: 'v1' })).toBe(true)
    await (v as unknown as HApi).closeHistory()
    await until(() => s.input === original)
    expect(fromShell.length).toBeGreaterThan(1)
    expect(fromElement).toEqual(fromShell)
    expect(fromElement.at(-1)!.state).toBeUndefined()
  })

  it('T-37 a provider set after connect appears in place (the same viewer) and goes with undefined', async () => {
    const h = fakeHistory()
    const s = await page()
    const el = make({ examples: 'sidebar', routing: 'none' })
    el.session = s
    attach(el)
    await until(() => !!el.viewer)
    const v = el.viewer!
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!el.querySelector('.av-expane'))
    expect(tabNamed(el, 'History')).toBeUndefined()

    el.history = h.provider
    await until(() => !!tabNamed(el, 'History'))
    expect(el.viewer).toBe(v)

    el.history = undefined
    await until(() => !tabNamed(el, 'History'))
    expect(el.viewer).toBe(v)
  })

  it('T-37 the embed (pointer attribute): the property reaches the embed, av-history carries its events', async () => {
    const h = fakeHistory()
    const s = await page()
    const el = make({ pointer: '#/paths/~1pets/get', examples: 'sidebar' })
    el.session = s
    el.history = h.provider
    attach(el)
    await until(() => !!el.embed && !!tabNamed(el, 'History'))
    const seen: HEvent[] = []
    el.addEventListener('av-history' as never, ((ev: CustomEvent<HEvent>) => seen.push(ev.detail)) as never)
    expect(await hx(el.embed!).openHistory({ version: 'v1' })).toBe(true)
    expect(seen.some((x) => x.state?.status === 'ready' && x.state.version === 'v1')).toBe(true)
    await hx(el.embed!).closeHistory()
    expect(seen.at(-1)!.state).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------- T-52 destroy

describe('T-52 destroy in history mode (D-28)', () => {
  const URL = 'http://example.test/pets.yaml'
  const stubFetch = () =>
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(fixtureText(3), { status: 200 })),
    )
  const make = (attrs: Record<string, string>, h: FakeHistory) => {
    defineApiViewer()
    const el = document.createElement('api-viewer') as ApiViewerElement & { history?: unknown }
    for (const [k, v] of Object.entries({ src: URL, worker: 'false', ...attrs })) el.setAttribute(k, v)
    el.history = h.provider
    document.body.append(el)
    cleanups.push(() => el.remove())
    return el
  }
  const ready = async (el: ApiViewerElement) => {
    await until(() => !!el.viewer && el.session?.state === 'ready' && !!el.session.info)
    return { s: el.session!, v: el.viewer! }
  }
  type Nav = { entry?: string; how: string; cause: string; history?: Route }
  const hashOf = () => new URLSearchParams(location.hash.replace(/^#/, ''))

  it('T-52 element, routing none: a rebuilt shell leaves the own session on the original, no bar', async () => {
    stubFetch()
    const h = fakeHistory()
    const el = make({ routing: 'none', examples: 'sidebar' }, h)
    const { s, v: v0 } = await ready(el)
    const original = s.input
    v0.navigate({ entry: 'GET /pets' })
    expect(await (v0 as unknown as HApi).openHistory({ version: 'v1' })).toBe(true)
    expect(s.input).not.toBe(original)

    el.setAttribute('expand', 'all')
    await until(() => el.viewer !== v0 && s.input === original)
    await until(() => s.state === 'ready' && !!s.info)
    expect(el.session).toBe(s)
    expect(barShown(el)).toBe(false)
    expect(histOf(el.viewer!)).toBeUndefined()
    // the new shell has the same provider
    expect(el.history).toBe(h.provider)
  })

  it('T-52 element, hash routing: destroy leaves the hash; the new viewer reopens v1 at GET /legacy (cause load, replace), and closeHistory restores the same original', async () => {
    stubFetch()
    const h = fakeHistory()
    const el = make({ routing: 'hash', examples: 'sidebar' }, h)
    const navs: Nav[] = []
    const evs: HEvent[] = []
    el.addEventListener('av-navigate' as never, ((ev: CustomEvent<Nav>) => navs.push(ev.detail)) as never)
    el.addEventListener('av-history' as never, ((ev: CustomEvent<HEvent>) => evs.push(ev.detail)) as never)
    const { s, v: v0 } = await ready(el)
    const original = s.input
    v0.navigate({ entry: 'GET /pets' })
    expect(await (v0 as unknown as HApi).openHistory({ version: 'v1' })).toBe(true)
    v0.navigate({ entry: 'GET /legacy' })
    await until(() => hashOf().get('history') === 'v1' && hashOf().get('entry') === 'GET /legacy')
    const hash = location.hash
    const m = { navs: navs.length, evs: evs.length }

    el.setAttribute('expand', 'all')
    await until(() => el.viewer !== v0 && histOf(el.viewer!)?.status === 'ready')
    // destroy() did not rewrite the route
    expect(location.hash).toBe(hash)
    expect(el.viewer!.controller.state().entry).toBe('GET /legacy')
    expect(histOf(el.viewer!)).toMatchObject({ mode: 'view', version: 'v1' })
    expect(evs.slice(m.evs).some((x) => x.cause === 'load' && x.state?.version === 'v1')).toBe(true)
    expect(navs.slice(m.navs).some((n) => n.how === 'replace' && n.history?.version === 'v1' && n.entry === 'GET /legacy')).toBe(true)
    await until(() => barShown(el))

    await el.viewer!.closeHistory()
    await until(() => s.input === original)
    expect(el.session).toBe(s)
    expect(barShown(el)).toBe(false)
  })

  it('T-52 a viewer on a shared session: destroy() reloads the original into it', async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    expect(await v.openHistory({ version: 'v1' })).toBe(true)
    expect(s.input).not.toBe(original)
    v.destroy()
    await until(() => s.input === original)
    await until(() => s.state === 'ready' && !!s.info)
    expect(s.state).not.toBe('destroyed')
  })

  it('T-52 a viewer with its own session: destroy() destroys the session and loads nothing', async () => {
    const h = fakeHistory()
    const el = host()
    const v = createViewer(el, { source: petsInput(3), worker: false, routing: 'none', history: h.provider } as never)
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    const s = v.session
    expect(await v.openHistory({ version: 'v1' })).toBe(true)
    let loads = 0
    s.on('loading', () => loads++)
    v.destroy()
    await settle(100)
    expect(loads).toBe(0)
    expect(s.state).toBe('destroyed')
  })

  it('T-52 an embed on a shared session and a controller on a shared session restore the original on destroy()', async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const e = createEmbed(el, { session: s, pointer: '#/paths/~1pets/get', history: h.provider } as never)
    await until(() => !!e.resolution)
    expect(await hx(e).openHistory({ version: 'v1' })).toBe(true)
    expect(s.input).not.toBe(original)
    e.destroy()
    await until(() => s.input === original)
    expect(s.state).not.toBe('destroyed')

    const ctl = createController(s, { history: h.provider, entry: 'GET /pets' } as never)
    const api = ctl as unknown as { openHistory(r: Route): Promise<boolean> }
    expect(await api.openHistory({ version: 'v1' })).toBe(true)
    expect(s.input).not.toBe(original)
    ctl.destroy()
    await until(() => s.input === original)
    expect(s.state).not.toBe('destroyed')
  })

  it('T-52 an embed with its own session: destroy() loads nothing', async () => {
    const h = fakeHistory()
    const el = host()
    const e = createEmbed(el, { source: petsInput(3), worker: false, pointer: '#/paths/~1pets/get', history: h.provider } as never)
    await until(() => !!e.resolution)
    expect(await hx(e).openHistory({ version: 'v1' })).toBe(true)
    let loads = 0
    e.session.on('loading', () => loads++)
    e.destroy()
    await settle(100)
    expect(loads).toBe(0)
    expect(e.session.state).toBe('destroyed')
  })
})

// ---------------------------------------------------------------------------------------------- T-53 entry + read

describe('T-53 an embed with `entry` + `read` (D-11, F5)', () => {
  const PATH = 'specs/pets.yaml'
  const setOf = (n: 1 | 2 | 3) => ({ set: { files: [{ path: PATH, text: fixtureText(n), content: `blob-${n}` }] } })
  const contents = { v1: setOf(1), v2: setOf(2), v3: setOf(3) }
  const read = async (path: string) => (path === PATH ? fixtureText(3) : null)
  async function embed(h: FakeHistory) {
    const el = host()
    const e = embedOn(el, { entry: PATH, read, worker: false, pointer: '#/paths/~1pets/get', examples: 'sidebar', history: h.provider })
    await until(() => !!e.resolution && !!tabNamed(el, 'History'))
    return { el, e }
  }
  const noCurrent = [version('v3', { label: 'v3.0.0' }), version('v2', { label: 'v2.0.0' }), version('v1', { label: 'v1.0.0' })]

  it('T-53 View resolves specs/pets.yaml#/paths/~1pets/get in the version', async () => {
    const h = fakeHistory({ contents: contents as never })
    const { el, e } = await embed(h)
    expect(await hx(e).openHistory({ version: 'v1' })).toBe(true)
    expect(hx(e).historyState).toMatchObject({ mode: 'view', version: 'v1', status: 'ready' })
    expect(e.resolution).toMatchObject({ kind: 'entry', file: PATH })
    await until(() => text(el.querySelector('.av-embed-in')).includes('List pets'))
    expect(h.calls.read.map((c) => c.version)).toEqual(['v1'])
  })

  it('T-53 Diff with current reads the id of the row marked current and compares', async () => {
    const h = fakeHistory({ contents: contents as never })
    const { el, e } = await embed(h)
    expect(await hx(e).openHistory({ from: 'v1' })).toBe(true)
    expect(hx(e).historyState).toMatchObject({ mode: 'diff', from: 'v1', status: 'ready' })
    expect(h.calls.read.map((c) => c.version).sort()).toEqual(['v1', 'v3'])
    await until(() => el.classList.contains('av-diff'))
    expect(e.session.info?.diff).toBe(true)
  })

  it('T-53 without a current row, Diff with current is an error of kind input; the exit stays', async () => {
    const h = fakeHistory({ versions: noCurrent, contents: contents as never })
    const { el, e } = await embed(h)
    await hx(e).openHistory({ from: 'v1' })
    expect(hx(e).historyState).toMatchObject({ mode: 'diff', status: 'error' })
    expect(hx(e).historyState!.error).toMatchObject({ kind: 'input' })
    expect(hx(e).historyState!.error!.message).toMatch(/current version/)
    expect(exitBtn(el)).not.toBeNull()
  })

  it('T-53 Diff of two past versions works without a current row', async () => {
    const h = fakeHistory({ versions: noCurrent, contents: contents as never })
    const { el, e } = await embed(h)
    expect(await hx(e).openHistory({ from: 'v1', version: 'v2' })).toBe(true)
    expect(hx(e).historyState).toMatchObject({ mode: 'diff', from: 'v1', version: 'v2', status: 'ready' })
    await until(() => el.classList.contains('av-diff'))
  })
})

// ---------------------------------------------------------------------------------------------- T-55 embed mode

describe('T-55 embed mode and events (D-30, F9)', () => {
  it("T-55 View draws after, Diff draws diff whatever `mode` says; the host's mode returns on close; no ready in history, history events for each step", async () => {
    const h = fakeHistory()
    const s = await page({ before: petsInput(2), after: petsInput(3) } as never)
    const el = host()
    // Pet.id is an integer in v2 (the before side) and a uuid in v3 (the after side)
    const e = embedOn(el, { session: s, pointer: '#/components/schemas/Pet', mode: 'before', history: h.provider })
    const readies: unknown[] = []
    const events: HEvent[] = []
    e.on('ready', () => readies.push(1))
    hx(e).on('history', (x) => events.push(x))
    await until(() => readies.length === 1 && text(el.querySelector('.av-embed-in')).includes('integer'))
    expect(el.classList.contains('av-diff')).toBe(false)

    expect(await hx(e).openHistory({ version: 'v1' })).toBe(true)
    await until(() => !!el.querySelector('.av-embed-in .lb-pane > [data-k]') && barShown(el))
    expect(el.classList.contains('av-diff')).toBe(false)
    expect(s.info?.diff).toBeFalsy()

    expect(await hx(e).openHistory({ from: 'v1' })).toBe(true)
    await until(() => el.classList.contains('av-diff'))
    expect(s.info?.diff).toBe(true)

    await hx(e).closeHistory()
    await until(() => !el.classList.contains('av-diff') && text(el.querySelector('.av-embed-in')).includes('integer'))
    expect(text(el.querySelector('.av-embed-in'))).not.toContain('uuid')
    expect(readies).toHaveLength(1)
    expect(events.filter((x) => x.state?.status === 'ready').length).toBeGreaterThanOrEqual(2)
    expect(events.at(-1)!.state).toBeUndefined()
  })
})

// ---------------------------------------------------------------------------------------------- T-56 columns

describe('T-56 stacked columns (D-20, F10)', () => {
  /** two operations with no examples at all */
  const BARE = {
    document: {
      openapi: '3.1.0',
      info: { title: 'Bare', version: '1' },
      paths: {
        '/a': { get: { summary: 'A', responses: { '204': { description: 'none' } } } },
        '/b': { get: { summary: 'B', responses: { '204': { description: 'none' } } } },
      },
    },
  } as never
  const stack = async (o: Record<string, unknown>) => {
    const s = await page(BARE)
    const el = host()
    const v = viewerOn(el, { session: s, pane: 'stacked', expand: 'all', ...o })
    await v.ready
    await until(() => !!el.querySelector('.av-stack-list .av-stk-h'))
    return { s, el, v }
  }

  it('T-56 with a provider an entry without examples gets a column with Examples | History; without one, none', async () => {
    const h = fakeHistory()
    const withHist = await stack({ examples: 'sidebar', history: h.provider })
    await until(() => !!col(withHist.el, 'GET /a') && !!col(withHist.el, 'GET /b'))
    for (const id of ['GET /a', 'GET /b']) {
      await until(() => !!tabNamed(col(withHist.el, id)!, 'History'))
      expect(tabIds(col(withHist.el, id)!)).toEqual(['examples', 'history'])
    }
    // the same document without a provider: no column, no tab
    const plain = await stack({ examples: 'sidebar' })
    await settle(150)
    expect(col(plain.el, 'GET /a')).toBeNull()
    expect(plain.el.querySelector('.av-stk-ex')).toBeNull()
    expect(tabNamed(plain.el, 'History')).toBeUndefined()
    // setHistory gives the open entries their columns
    ;(plain.v as unknown as HApi).setHistory(h.provider)
    await until(() => !!col(plain.el, 'GET /a') && !!tabNamed(col(plain.el, 'GET /a')!, 'History'))
  })

  it("T-56 examples 'block': no column and no tab, with a provider too", async () => {
    const h = fakeHistory()
    const { el } = await stack({ examples: 'block', history: h.provider })
    await settle(150)
    expect(el.querySelector('.av-stk-ex')).toBeNull()
    expect(el.querySelector('.av-expane')).toBeNull()
    expect(tabNamed(el, 'History')).toBeUndefined()
  })

  it('T-56 a stack narrower than 720 px has no history UI (Q-06); the API still works', async () => {
    const h = fakeHistory()
    host() // installs the geometry fixes this test wraps
    const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')!
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('av-stack-list') ? 600 : (own.get?.call(this) ?? 0)
      },
    })
    try {
      const { el, v } = await stack({ examples: 'sidebar', history: h.provider })
      await settle(150)
      expect(el.querySelector('.av-stk-ex')).toBeNull()
      expect(tabNamed(el, 'History')).toBeUndefined()
      expect(await (v as unknown as HApi).openHistory({ version: 'v1' })).toBe(true)
      expect(histOf(v)).toMatchObject({ mode: 'view', version: 'v1', status: 'ready' })
    } finally {
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', own)
    }
  })
})
