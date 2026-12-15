// Task 007, phase 4: history mode in the viewer's route and state (T-33, T-34, T-49, T-50, T-54): the route's history
// fields, the `history` event and `navigate.history`, `ready` skipped for history loads, a reload or Back reopening a
// version, a host load ending history, the absent state, and the reader's position, folders and offsets across enter
// and exit (D-12, D-14, D-15, D-16, D-29). Documents: test/unit/fixtures/history/pets-{1,2,3}.yaml and `bigDoc`.
//
// Assumptions the design leaves open (the implementer may adjust the tests where these differ, not the behaviour):
// - The viewer gets `openHistory(route)`, `closeHistory()` (Phase 4, 4.3), `ViewerEvents.history` and `navigate.history`;
//   the reader's state is read from `controller.state().history`.
// - The absent message is text in `.av-lines`: "Not in this version." (D-15; #007 UI text pass: the sidebar names the
//   entry and the picker the version).
// - Scroll positions are checked on the component scrollers' viewports (`.av-lines .lb-vp`, `.av-outline-scroll .lb-vp`,
//   `.av-ovt .lb-vp`, `.av-stackpane .lb-vp`) with the geometry helper's fixed 28 px lines: after exit the viewport's
//   `scrollTop` is the saved one (the same line first in view, D-14). Folders are `.av-o-group` rows with `aria-expanded`.
// - A host load in hash mode is `viewer.setSource(...)`.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { RouteAdapter, ViewerRoute } from '../../../src/dom/viewer/routing'
import { writeRoute } from '../../../src/dom/viewer/routing'
import { fakeHistory, petsInput, type FakeHistory } from '../../helpers/history-provider'
import { frames } from '../../helpers/geometry'
import {
  api,
  barShown,
  bigDoc,
  histOf,
  host,
  page,
  posOf,
  reset,
  scrollTo,
  settle,
  text,
  until,
  viewerOn,
  type HViewer,
} from '../../helpers/history-viewer'

afterEach(reset)

type VExt = HViewer & {
  openHistory(r: { version?: string; from?: string }): Promise<boolean>
  closeHistory(): Promise<void>
}
/** the viewer's own methods (Phase 4, 4.3) */
const vx = (v: HViewer) => v as VExt
/** history from the controller: the same entry point, so a test of the route or position is not blocked by a missing viewer method */
const ext = (v: HViewer) => api(v)
type Nav = { entry?: string; cause: string; how: string; history?: { version?: string; from?: string } }
type Hist = { state?: { mode: string; version?: string; from?: string; status: string }; cause: string }
const watch = (v: HViewer) => {
  const navs: Nav[] = []
  const hists: Hist[] = []
  const readies: unknown[] = []
  v.on('navigate', ((e: Nav) => navs.push(e)) as never)
  ;(v as unknown as { on(e: string, cb: (x: never) => void): void }).on('history', ((e: Hist) => hists.push(e)) as never)
  v.on('ready', (() => readies.push(1)) as never)
  return { navs, hists, readies }
}
const hashOf = () => new URLSearchParams(location.hash.replace(/^#/, ''))
const recorder = (start: ViewerRoute) => {
  const writes: [ViewerRoute, string][] = []
  let listener: ((r: ViewerRoute) => void) | undefined
  let current = start
  const adapter: RouteAdapter = {
    read: () => current,
    write: (r, how) => {
      writes.push([r, how])
      current = r
    },
    listen: (cb) => {
      listener = cb
      return () => (listener = undefined)
    },
  }
  return { adapter, writes, back: (r: ViewerRoute) => listener!(r) }
}

async function hashViewer(h: FakeHistory | undefined, hash: string, o: Record<string, unknown> = {}) {
  location.hash = hash
  const s = await page()
  const el = host()
  const v = viewerOn(el, { session: s, ...(h ? { history: h.provider } : {}), routing: 'hash', ...o })
  const w = watch(v)
  await v.ready
  return { s, el, v, ...w }
}

describe('T-33 route (AC-3, D-12, D-16)', () => {
  it('T-33 enter, switch and exit write history fields with push; navigate.history is set; history loads emit no ready', async () => {
    const h = fakeHistory()
    const { v, navs, hists, readies } = await hashViewer(h, '#entry=GET%20%2Fpets')
    await until(() => v.state().entry === 'GET /pets')
    const ready0 = readies.length
    navs.length = 0

    expect(await vx(v).openHistory({ version: 'v1' })).toBe(true)
    expect(hashOf().get('history')).toBe('v1')
    expect(hashOf().get('historyFrom')).toBeNull()
    expect(hashOf().get('entry')).toBe('GET /pets')
    expect(navs.at(-1)).toMatchObject({ how: 'push', history: { version: 'v1' } })

    expect(await vx(v).openHistory({ from: 'v1' })).toBe(true)
    expect(hashOf().get('historyFrom')).toBe('v1')
    expect(navs.at(-1)).toMatchObject({ how: 'push', history: { from: 'v1' } })
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v1' })

    await vx(v).closeHistory()
    expect(hashOf().get('history')).toBeNull()
    expect(hashOf().get('historyFrom')).toBeNull()
    expect(hashOf().get('entry')).toBe('GET /pets')
    expect(navs.at(-1)!.history).toBeUndefined()

    expect(readies.length).toBe(ready0) // no `ready` for history loads
    expect(hists.length).toBeGreaterThan(0)
    expect(hists.some((e) => e.state?.status === 'ready' && e.state.version === 'v1')).toBe(true)
    expect(hists.at(-1)!.state).toBeUndefined()
  })

  it('T-33 an adapter reads and writes route.history; Back and forward switch and exit without writing again', async () => {
    const h = fakeHistory()
    const rec = recorder({ entry: 'GET /pets' })
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: rec.adapter })
    await v.ready
    await until(() => v.state().entry === 'GET /pets')
    await vx(v).openHistory({ version: 'v1' })
    expect(rec.writes.at(-1)![0].history).toEqual({ version: 'v1' })
    expect(rec.writes.at(-1)![1]).toBe('push')
    await vx(v).openHistory({ from: 'v2', version: 'v1' })
    expect(rec.writes.at(-1)![0].history).toEqual({ from: 'v2', version: 'v1' })

    const writes = rec.writes.length
    rec.back({ entry: 'GET /pets', history: { version: 'v1' } }) // Back to View
    await until(() => histOf(v)?.mode === 'view' && histOf(v)?.status === 'ready')
    rec.back({ entry: 'GET /pets' }) // Back to the document: exits
    await until(() => histOf(v) === undefined && !barShown(el))
    expect(s.input).toEqual(petsInput(3))
    expect(rec.writes).toHaveLength(writes) // a history move is not written back
  })

  it('T-33 a reload at #entry=…&history=v1 opens v1 after the original (cause load, replace); the route has history', async () => {
    const h = fakeHistory()
    const { v, el, navs, hists } = await hashViewer(h, writeRoute('', { entry: 'GET /pets', history: { version: 'v1' } }))
    await until(() => histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'view', version: 'v1' })
    expect(barShown(el)).toBe(true)
    expect(hists.find((e) => e.state?.version === 'v1')!.cause).toBe('load')
    const n = navs.find((e) => e.history?.version === 'v1')!
    expect(n).toMatchObject({ how: 'replace', cause: 'load' })
    expect(hashOf().get('history')).toBe('v1')
  })

  it('T-33 without a provider the history route is dropped and the hash rewritten', async () => {
    const { v, s, navs } = await hashViewer(undefined, writeRoute('', { entry: 'GET /pets', history: { version: 'v1' } }))
    await until(() => v.state().entry === 'GET /pets')
    await settle()
    expect(histOf(v)).toBeUndefined()
    expect(s.input).toEqual(petsInput(3))
    expect(hashOf().get('history')).toBeNull()
    expect(navs.every((n) => !n.history)).toBe(true)
  })

  it('T-33 a later load never takes a pending history route (only the first load and Back do)', async () => {
    const h = fakeHistory()
    const { v } = await hashViewer(h, '#entry=GET%20%2Fpets')
    await until(() => v.state().entry === 'GET /pets')
    location.hash = writeRoute(location.hash, { entry: 'GET /pets', history: { version: 'v1' } })
    await v.setSource(petsInput(2))
    await settle(100)
    expect(histOf(v)).toBeUndefined()
    expect(h.calls.read).toHaveLength(0)
  })
})

describe('T-49 a route entry the current document lacks (D-29, F1)', () => {
  it('T-49 GET /legacy at history=v1: open in v1, not absent', async () => {
    const h = fakeHistory()
    const { v, el } = await hashViewer(h, writeRoute('', { entry: 'GET /legacy', history: { version: 'v1' } }))
    await until(() => histOf(v)?.status === 'ready')
    expect(v.controller.state().entry).toBe('GET /legacy')
    expect(histOf(v)!.absent).toBeFalsy()
    await until(() => el.querySelector('.av-lines')!.textContent!.includes('Legacy listing'))
  })

  it('T-49 GET /legacy at historyFrom=v1: Diff v1 to current, shown as removed', async () => {
    const h = fakeHistory()
    const { v, el } = await hashViewer(h, writeRoute('', { entry: 'GET /legacy', history: { from: 'v1' } }))
    await until(() => histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v1' })
    expect(v.controller.state().entry).toBe('GET /legacy')
    expect(histOf(v)!.absent).toBeFalsy()
    await until(() => el.querySelector('.av-lines')!.textContent!.includes('Legacy listing'))
    expect(v.controller.info?.diff).toBe(true)
  })

  it('T-49 an entry in neither version is kept and absent, with the message in the pane', async () => {
    const h = fakeHistory()
    const { v, el } = await hashViewer(h, writeRoute('', { entry: 'GET /none', history: { version: 'v1' } }))
    await until(() => histOf(v)?.status === 'ready')
    expect(histOf(v)!.absent).toBe(true)
    expect(v.controller.state().entry).toBe('GET /none')
    await until(() => /Not in this version\./.test(text(el.querySelector('.av-lines'))))
    expect(barShown(el)).toBe(true)
  })
})

describe('T-50 a host load in hash history mode (D-16, F2)', () => {
  for (const routing of ['hash', 'none'] as const) {
    it(`T-50 routing ${routing}: setSource ends history with cause load, reads nothing more, clears the hash fields, shows the new document`, async () => {
      const h = fakeHistory()
      const { v, el, s, hists } =
        routing === 'hash'
          ? await hashViewer(h, '#entry=GET%20%2Fpets')
          : await (async () => {
              const s = await page()
              const el = host()
              const v = viewerOn(el, { session: s, history: h.provider, routing: 'none' })
              const w = watch(v)
              await v.ready
              return { s, el, v, ...w }
            })()
      v.navigate({ entry: 'GET /pets' })
      await ext(v).openHistory({ version: 'v1' })
      if (routing === 'hash') expect(hashOf().get('history')).toBe('v1')
      const reads = h.calls.read.length
      hists.length = 0
      const next = petsInput(2)
      await v.setSource(next)
      await until(() => histOf(v) === undefined)
      expect(hists.at(-1)).toMatchObject({ state: undefined, cause: 'load' })
      await settle(120)
      expect(h.calls.read.length).toBe(reads)
      expect(s.input).toBe(next)
      expect(barShown(el)).toBe(false)
      expect(histOf(v)).toBeUndefined()
      if (routing === 'hash') {
        expect(hashOf().get('history')).toBeNull()
        expect(hashOf().get('historyFrom')).toBeNull()
      }
      expect(v.state().entry).toBe('GET /pets')
    })
  }
})

// ---- T-34 and T-54: position and folders across enter and exit (D-14)
const PROPS = 400
const bigContents = () => ({
  v1: { document: bigDoc('v1', { props: PROPS }) },
  v2: { document: bigDoc('v2', { props: PROPS }) },
  v3: { document: bigDoc('v3', { props: PROPS }) },
})
const bigProvider = () => fakeHistory({ contents: bigContents() as never })
const vp = (el: ParentNode, sel: string) => el.querySelector<HTMLElement>(`${sel} .lb-vp`)!

describe('T-34 position restore (D-14)', () => {
  it('T-34 single pane: the same line stays first in view after enter and exit', async () => {
    const h = bigProvider()
    const s = await page({ document: bigDoc('v3', { props: PROPS }) } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none' })
    await v.ready
    v.navigate({ entry: 'schema Big' })
    await until(() => !!el.querySelector('.av-lines .lb-vp [data-k]'))
    await scrollTo(vp(el, '.av-lines'), 60 * 28)
    const y = posOf(el, '.av-lines .lb-vp')
    expect(y).toBeGreaterThan(20 * 28)
    // the line first in view (D-14: its key and offset): the lines' heights above it are estimated again after the
    // reload (happy-dom has no layout), so the px offset may differ while the same line is first
    const top = () => (v.controller as unknown as { lines?: { topLine(): { key: string; offset: number } | undefined } }).lines?.topLine()
    const before = top()
    expect(before).toBeDefined()

    await ext(v).openHistory({ version: 'v1' })
    await ext(v).closeHistory()
    await until(() => !!el.querySelector('.av-lines .lb-vp [data-k]'))
    await frames(6)
    expect(top()).toEqual(before)
  })

  it('T-34 the Overview table keeps its scroll offset', async () => {
    const h = bigProvider()
    const s = await page({ document: bigDoc('v3', { props: PROPS }) } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none' })
    await v.ready
    await until(() => !!el.querySelector('.av-ovt .lb-vp [data-key]'))
    await scrollTo(vp(el, '.av-ovt'), 400)
    const y = posOf(el, '.av-ovt .lb-vp')
    expect(y).toBeGreaterThan(100)
    await ext(v).openHistory({ version: 'v1' })
    await until(() => histOf(v)?.status === 'ready')
    await ext(v).closeHistory()
    await until(() => !!el.querySelector('.av-ovt .lb-vp [data-key]'))
    await frames(6)
    expect(Math.abs(posOf(el, '.av-ovt .lb-vp') - y)).toBeLessThan(28)
  })

  it('T-34 the sidebar tree keeps its scroll offset', async () => {
    const h = bigProvider()
    const s = await page({ document: bigDoc('v3', { props: PROPS }) } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none' })
    await v.ready
    v.navigate({ entry: 'schema Big' })
    await until(() => !!el.querySelector('.av-outline-scroll .lb-vp [data-key]'))
    await scrollTo(vp(el, '.av-outline-scroll'), 300)
    const y = posOf(el, '.av-outline-scroll .lb-vp')
    expect(y).toBeGreaterThan(100)
    await ext(v).openHistory({ version: 'v1' })
    await until(() => histOf(v)?.status === 'ready')
    await ext(v).closeHistory()
    await frames(6)
    await until(() => !!el.querySelector('.av-outline-scroll .lb-vp [data-key]'))
    expect(Math.abs(posOf(el, '.av-outline-scroll .lb-vp') - y)).toBeLessThan(40)
  })

  it('T-34 stacked pane: the stack keeps its scroll offset, the same entry stays in view', async () => {
    const h = bigProvider()
    const s = await page({ document: bigDoc('v3', { ops: 40, props: 5 }) } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', pane: 'stacked', grouping: 'path' })
    const seen: { entry?: string }[] = []
    v.on('entryInView', ((e: { entry?: string }) => seen.push(e)) as never)
    await v.ready
    type Stack = { scroller: { scrollTo(y: number): void; flush(): void; y: number } }
    const stack = () => (el.querySelector('.av-stk') as unknown as { __stack: Stack }).__stack
    await until(() => el.querySelectorAll('.av-stack-list .av-stk-w').length > 10)
    stack().scroller.scrollTo(40 * 20 + 5)
    stack().scroller.flush()
    await until(() => seen.some((e) => e.entry?.startsWith('GET ')))
    const inView = seen.at(-1)!.entry
    const y = stack().scroller.y
    expect(y).toBeGreaterThan(40 * 10)

    await ext(v).openHistory({ version: 'v1' })
    await until(() => histOf(v)?.status === 'ready')
    await ext(v).closeHistory()
    await until(() => histOf(v) === undefined && el.querySelectorAll('.av-stack-list .av-stk-w').length > 10)
    await frames(6)
    expect(Math.abs(stack().scroller.y - y)).toBeLessThan(80)
    expect(seen.at(-1)!.entry).toBe(inView)
  })
})

/** tags A (with the nested A/Inner, closed at first), B and a long C: the folders a reader can open and close */
const tagDoc = (title: string) => {
  // each version's operations differ (their description), so a Diff lists every folder: unchanged entries are hidden
  // there by default (the sidebar's "changed only")
  const op = (tag: string, i: number) => ({
    get: { tags: [tag], summary: `${tag} ${i}`, description: `${tag} ${i} in ${title}`, responses: { '200': { description: 'ok' } } },
  })
  const paths: Record<string, unknown> = {}
  const add = (tag: string, n: number, base: string) => {
    for (let i = 0; i < n; i++) paths[`/${base}${i}`] = op(tag, i)
  }
  add('A', 2, 'a')
  add('A/Inner', 2, 'ai')
  add('B', 2, 'b')
  add('C', 40, 'c')
  return {
    openapi: '3.1.0',
    info: { title, version: title },
    tags: [{ name: 'A' }, { name: 'A/Inner' }, { name: 'B' }, { name: 'C' }],
    paths,
  }
}

describe('T-54 sidebar folders (D-14, F6)', () => {
  const folder = (el: ParentNode, label: string) =>
    [...el.querySelectorAll<HTMLElement>('.av-outline-scroll .av-o-group')].find((r) => text(r).startsWith(label))
  const open = (el: ParentNode, label: string) => folder(el, label)?.getAttribute('aria-expanded')

  it('T-54 a folder the reader opened stays open and a default-open one the reader closed stays closed: in View, in Diff and after exit', async () => {
    const h = fakeHistory({
      contents: { v1: { document: tagDoc('v1') }, v2: { document: tagDoc('v2') }, v3: { document: tagDoc('v3') } } as never,
    })
    const s = await page({ document: tagDoc('v3') } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', grouping: 'tag' })
    await v.ready
    await until(() => !!folder(el, 'A'))
    expect(open(el, 'A')).toBe('true')
    expect(open(el, 'Inner')).toBe('false') // closed by default
    expect(open(el, 'B')).toBe('true') // open by default
    folder(el, 'Inner')!.click()
    folder(el, 'B')!.click()
    await until(() => open(el, 'Inner') === 'true' && open(el, 'B') === 'false')

    await ext(v).openHistory({ version: 'v1' })
    await until(() => histOf(v)?.status === 'ready')
    await until(() => !!folder(el, 'Inner'))
    expect(open(el, 'Inner')).toBe('true')
    expect(open(el, 'B')).toBe('false')
    await ext(v).openHistory({ from: 'v1' })
    await until(() => histOf(v)?.mode === 'diff' && histOf(v)?.status === 'ready')
    await until(() => !!folder(el, 'Inner'))
    expect(open(el, 'Inner')).toBe('true')
    expect(open(el, 'B')).toBe('false')
    await ext(v).closeHistory()
    await until(() => !!folder(el, 'Inner') && histOf(v) === undefined)
    expect(open(el, 'Inner')).toBe('true')
    expect(open(el, 'B')).toBe('false')
    expect(open(el, 'A')).toBe('true')
  })

  it('T-54 the tree keeps its offset after the folders are back', async () => {
    const h = fakeHistory({
      contents: { v1: { document: tagDoc('v1') }, v2: { document: tagDoc('v2') }, v3: { document: tagDoc('v3') } } as never,
    })
    const s = await page({ document: tagDoc('v3') } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', grouping: 'tag' })
    await v.ready
    await until(() => !!folder(el, 'A'))
    folder(el, 'B')!.click()
    await until(() => open(el, 'B') === 'false')
    await scrollTo(vp(el, '.av-outline-scroll'), 200)
    const y = posOf(el, '.av-outline-scroll .lb-vp')
    expect(y).toBeGreaterThan(100)
    await ext(v).openHistory({ version: 'v1' })
    await until(() => histOf(v)?.status === 'ready')
    await ext(v).closeHistory()
    await frames(6)
    await until(() => histOf(v) === undefined && !!el.querySelector('.av-outline-scroll .lb-vp [data-key]'))
    expect(Math.abs(posOf(el, '.av-outline-scroll .lb-vp') - y)).toBeLessThan(40)
    await scrollTo(vp(el, '.av-outline-scroll'), -5000)
    expect(open(el, 'B')).toBe('false')
  })
})
