// Task 007, phase 4: the history bar (src/dom/history-bar.ts, D-19, D-25, D-32) on the viewer and on a custom shell
// (T-28 to T-32, T-47, T-58, T-60). The panel is in history-tab.test.ts, the route and save / restore in
// history-routing.test.ts. Documents: test/unit/fixtures/history/pets-{1,2,3}.yaml; provider: test/helpers/history-provider.ts.
//
// Assumptions the design leaves open (the implementer may adjust the tests where these differ, not the behaviour):
// - The viewer enters history through the controller's `openHistory` (Phase 2); `Viewer.openHistory` / `closeHistory` are
//   exercised in history-routing.test.ts. The state is read from `controller.state().history`.
// - View | Diff are `button[role=radio]` named `View` / `Diff` in a `[role=radiogroup]` inside `.av-hb`; a picker is
//   `.av-hb-picks button[aria-haspopup=listbox]` whose `aria-label` is "Version: …" (View) or "Before …" /
//   "After …" (Diff; the badge and the label, changed 2026-12-15); its options are `[role=option]` in `#lb-layer`, the side on the other picker has
//   `aria-disabled="true"`; the `before` / `after` badges are text inside the picker button.
// - The exit is `.av-hb-exit` named `Close` (#007 UI text pass, 2026-12-15: it returns to the current version or to the
//   changes as before); Retry is a button named `Retry` in the bar; the status is `.av-hb-status[aria-live=polite]`,
//   empty once shown (`data-status`), a spinner named `Loading` while loading; the bar is `hidden` (or absent) outside
//   history mode. No `title` tooltips in the bar.
// - The versions' labels come from the list (`v1.0.0`, …); the current side's label is the `current` row's (`v3.0.0`).
// - T-58 (changed from the spec, see below): `openHistory` waits for the target's first page (Phase 2 deviation), so a
//   route reloaded before any list opens only after the page arrived and never reads an id the list marks `current`.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createController, type Controller } from '../../../src/dom/controller'
import { createExamples } from '../../../src/dom/examples'
import { writeRoute, type RouteAdapter, type ViewerRoute } from '../../../src/dom/viewer/routing'
import { deferred, fakeHistory, petsInput, THREE, version, type FakeHistory } from '../../helpers/history-provider'
import {
  api,
  barOf,
  barShown,
  cleanups,
  exitBtn,
  histOf,
  host,
  options,
  optionNamed,
  page,
  picks,
  reset,
  rowMain,
  rowsOf,
  segBtn,
  settle,
  statusOf,
  swapBtn,
  tabNamed,
  tabs,
  text,
  until,
  viewerOn,
} from '../../helpers/history-viewer'

afterEach(reset)

const orig3 = () => petsInput(3)
const comparison = () => ({ before: petsInput(2), after: petsInput(3) })

/** a viewer on `input` (default pets-3) with the fake provider, an entry open and its first list page in */
async function setup(h: FakeHistory, o: { input?: unknown; entry?: string; routing?: 'none' | RouteAdapter | 'hash' } = {}) {
  const s = await page((o.input ?? orig3()) as never)
  const el = host()
  const v = viewerOn(el, { session: s, history: h.provider, routing: o.routing ?? 'none' })
  await v.ready
  v.navigate({ entry: o.entry ?? 'GET /pets' })
  await until(() => !!tabNamed(el, 'History'))
  return { s, el, v }
}
const enter = async (v: { controller: Controller }, route: { version?: string; from?: string }) => {
  expect(await api(v).openHistory(route)).toBe(true)
}

describe('T-28 bar slot (AC-3, D-19)', () => {
  it('T-28 View: .av-hb is the first child of .av-main and no changes row; Diff: the bar, then the changes bar; Inline sets the layout', async () => {
    const h = fakeHistory()
    const { el, v } = await setup(h, { input: comparison(), entry: 'schema Pet' })
    expect(barShown(el)).toBe(false)

    await enter(v, { version: 'v1' })
    await until(() => barShown(el))
    const main = el.querySelector<HTMLElement>('.av-main')!
    expect(main.firstElementChild).toBe(barOf(el))
    expect(main.querySelector('.av-cb-row')).toBeNull()

    await enter(v, { from: 'v1' })
    await until(() => !!main.querySelector('.av-cb-row'))
    const kids = [...main.children]
    expect(kids[0]).toBe(barOf(el))
    expect(kids.indexOf(barOf(el)!)).toBeLessThan(kids.indexOf(main.querySelector('.av-entry-head')!))
    expect(main.querySelector('.av-entry-head .av-cb-cnt')).not.toBeNull() // counts
    expect(main.querySelector('.av-entry-head .av-cb-wd')).not.toBeNull() // By words
    expect(main.querySelector('.av-entry-head .av-cb-lay')).not.toBeNull() // layout
    expect(main.querySelector('.av-entry-head .av-cb-step')).not.toBeNull() // previous / next
    main.querySelector<HTMLElement>('.av-cb-lay[data-layout="inline"]')!.click()
    expect(v.controller.state().layout).toBe('inline')
  })

  it('T-28 the bar is on the Overview too, and goes with history mode', async () => {
    const h = fakeHistory()
    const { el, v } = await setup(h)
    await enter(v, { version: 'v1' })
    v.navigate({ entry: undefined })
    await until(() => !!el.querySelector('.av-overview .av-ov'))
    expect(barShown(el)).toBe(true)
    expect(el.querySelector('.av-main')!.firstElementChild).toBe(barOf(el))
    await api(v).closeHistory()
    await until(() => !barShown(el))
  })
})

describe('T-29 pickers and the View | Diff switch (AC-1, D-25, D-32)', () => {
  it('T-29 Diff {from: v1}: before and after pickers with badges; the list; picking v2; View shows v2; Diff makes {from: v2}', async () => {
    const h = fakeHistory()
    const { el, v } = await setup(h)
    await enter(v, { from: 'v1' })
    await until(() => picks(el).length === 2)
    const [before, after] = picks(el)
    expect(before!.getAttribute('aria-label')).toMatch(/^Before v1/)
    expect(after!.getAttribute('aria-label')).toMatch(/^After v3\.0\.0/)
    expect(text(before).toLowerCase()).toContain('before')
    expect(text(after).toLowerCase()).toContain('after')
    expect(before!.getAttribute('aria-haspopup')).toBe('listbox')
    expect(before!.getAttribute('aria-expanded')).toBe('false')
    expect(segBtn(el, 'Diff')!.getAttribute('aria-checked')).toBe('true')
    expect(barOf(el)!.getAttribute('role')).toBe('region')
    expect(barOf(el)!.getAttribute('aria-label')).toBe('History')

    // the before picker lists the loaded versions; the after side (v3) is disabled
    before!.click()
    await until(() => options().length === 3)
    expect(before!.getAttribute('aria-expanded')).toBe('true')
    expect(optionNamed('v3.0.0')!.getAttribute('aria-disabled')).toBe('true')
    expect(optionNamed('v2.0.0')!.getAttribute('aria-disabled')).not.toBe('true')
    optionNamed('v2.0.0')!.click()
    await until(() => histOf(v)?.from === 'v2' && histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v2' })
    expect(histOf(v)!.version).toBeUndefined()
    expect(picks(el)[0]!.getAttribute('aria-label')).toMatch(/^Before v2/)

    // View shows the before side
    segBtn(el, 'View')!.click()
    await until(() => histOf(v)?.mode === 'view' && histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ version: 'v2' })
    expect(picks(el)).toHaveLength(1)
    expect(picks(el)[0]!.getAttribute('aria-label')).toMatch(/^Version: v2/)
    expect(segBtn(el, 'View')!.getAttribute('aria-checked')).toBe('true')
    // Diff makes the viewed version the before side and the current one the after side
    segBtn(el, 'Diff')!.click()
    await until(() => histOf(v)?.mode === 'diff' && histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ from: 'v2' })
    expect(histOf(v)!.version).toBeUndefined()
  })

  it('T-29 the radiogroup moves with the arrow keys', async () => {
    const { el, v } = await setup(fakeHistory())
    await enter(v, { version: 'v1' })
    await until(() => !!segBtn(el, 'View'))
    const view = segBtn(el, 'View')!
    view.focus()
    view.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    await until(() => histOf(v)?.mode === 'diff')
    expect(segBtn(el, 'Diff')!.getAttribute('aria-checked')).toBe('true')
  })
})

describe('T-30 exit (AC-2)', () => {
  it('T-30 a single document: Close restores the original and focuses the History tab', async () => {
    const h = fakeHistory()
    const { s, el, v } = await setup(h)
    const original = s.input
    await enter(v, { version: 'v1' })
    await until(() => !!exitBtn(el))
    expect(text(exitBtn(el))).toBe('Close')
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && s.input === original && !barShown(el))
    expect(tabNamed(el, 'History')).toBeTruthy()
    expect(document.activeElement).toBe(tabNamed(el, 'History'))
  })

  it('T-30 from a comparison: Close restores the comparison', async () => {
    const h = fakeHistory()
    const input = comparison()
    const { s, el, v } = await setup(h, { input, entry: 'schema Pet' })
    await enter(v, { from: 'v1' })
    await until(() => !!exitBtn(el))
    expect(text(exitBtn(el))).toBe('Close')
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && s.input === input)
    expect(s.info?.diff).toBe(true)
    expect(barShown(el)).toBe(false)
  })

  it('T-30 the exit button is the plain label Close: no icon, no tooltip; no title anywhere in the bar', async () => {
    const { el, v } = await setup(fakeHistory())
    await enter(v, { from: 'v1' })
    await until(() => !!exitBtn(el) && histOf(v)?.status === 'ready')
    const b = exitBtn(el)!
    expect(b.textContent).toBe('Close')
    expect(b.querySelector('svg')).toBeNull()
    expect(barOf(el)!.querySelectorAll('[title]').length).toBe(0)
  })
})

describe('T-31 status (D-22, D-25)', () => {
  it('T-31 loading is announced politely; a failed read shows the error, Retry and the exit; Retry reads again', async () => {
    const h = fakeHistory()
    const { el, v } = await setup(h)
    h.gate.readFor.v1 = deferred()
    const opening = api(v).openHistory({ version: 'v1' })
    await until(() => barShown(el))
    expect(statusOf(el)!.getAttribute('aria-live')).toBe('polite')
    await until(() => statusOf(el)!.dataset.status === 'loading' && text(statusOf(el)) === 'Loading')
    h.gate.readFor.v1.resolve()
    await opening
    await until(() => statusOf(el)!.dataset.status === 'ready')
    expect(text(statusOf(el))).toBe('')

    // a failing read
    h.impl.read = (ctx) => {
      if (ctx.version === 'v2') throw new Error('gone')
      return h.contents[ctx.version]!
    }
    const failed = api(v).openHistory({ version: 'v2' })
    await failed
    await until(() => histOf(v)?.status === 'error')
    expect(text(statusOf(el))).toContain('Not loaded')
    expect(text(barOf(el))).toContain('gone')
    expect(exitBtn(el)).not.toBeNull()
    const retry = [...barOf(el)!.querySelectorAll<HTMLButtonElement>('button')].find((b) => text(b) === 'Retry')!
    expect(retry).toBeTruthy()
    const reads = h.calls.read.filter((c) => c.version === 'v2').length
    h.impl.read = (ctx) => h.contents[ctx.version]!
    retry.click()
    await until(() => histOf(v)?.status === 'ready')
    expect(h.calls.read.filter((c) => c.version === 'v2').length).toBe(reads + 1)
    expect(histOf(v)).toMatchObject({ version: 'v2' })
  })
})

describe('T-32 a custom shell (AC-3)', () => {
  it('T-32 createController with history, createHistoryBar and createExamples: hidden; a row click shows the bar; exit hides it', async () => {
    // import.meta.glob: the file does not exist yet, and a plain import would fail the whole suite
    const found = import.meta.glob<{
      createHistoryBar(host: HTMLElement, o: { controller: Controller }): { root: HTMLElement; destroy(): void }
    }>('../../../src/dom/history-bar.ts')
    const mod = await Object.values(found)[0]?.()
    expect(mod?.createHistoryBar, 'src/dom/history-bar.ts must export createHistoryBar').toBeTypeOf('function')
    const h = fakeHistory()
    const s = await page()
    const ctl = createController(s, { history: h.provider } as never)
    cleanups.push(() => ctl.destroy())
    const barHost = host()
    const exHost = host()
    const bar = mod!.createHistoryBar(barHost, { controller: ctl })
    cleanups.push(() => bar.destroy())
    const block = createExamples(exHost, { controller: ctl } as never)
    cleanups.push(() => block.destroy())
    ctl.navigate({ entry: 'GET /pets' })
    expect(bar.root.hidden || !bar.root.isConnected || !barShown(barHost)).toBe(true)
    await until(() => !!tabNamed(exHost, 'History'))
    tabNamed(exHost, 'History')!.click()
    await until(() => rowsOf(exHost).length === 3)
    rowMain(rowsOf(exHost)[2]!).click() // v1: View
    await until(() => histOf(ctl) !== undefined && histOf(ctl)!.status === 'ready')
    expect(barShown(barHost)).toBe(true)
    expect(bar.root.hidden).toBe(false)
    exitBtn(barHost)!.click()
    await until(() => histOf(ctl) === undefined)
    expect(barShown(barHost)).toBe(false)
  })
})

describe('T-47 setHistory in history mode (D-17)', () => {
  it('T-47 setHistory(undefined) restores the original and removes the bar and the tab; setHistory(other) ends history and lists the other versions', async () => {
    const h = fakeHistory()
    const { s, el, v } = await setup(h)
    const original = s.input
    await enter(v, { version: 'v1' })
    await until(() => barShown(el))
    expect(s.input).not.toBe(original)
    v.setHistory(undefined)
    await until(() => s.input === original && histOf(v) === undefined)
    await until(() => !barShown(el) && tabs(el).length === 0)

    // again, with another provider while in history
    v.setHistory(h.provider)
    await until(() => !!tabNamed(el, 'History'))
    await enter(v, { version: 'v2' })
    const other = fakeHistory({
      versions: [version('w2', { label: 'w2.0.0', current: true }), version('w1', { label: 'w1.0.0' })],
      contents: { w1: petsInput(1), w2: petsInput(3) },
    })
    v.setHistory(other.provider)
    await until(() => histOf(v) === undefined && s.input === original)
    await until(() => !barShown(el))
    tabNamed(el, 'History')!.click()
    await until(() => rowsOf(el).length === 2)
    expect(rowsOf(el).map((li) => text(li.querySelector('.av-hs-lab')))).toEqual(['w2.0.0', 'w1.0.0'])
  })
})

describe('T-58 reload before any list (D-11, F12; changed to match Phase 2: openHistory waits for the first page)', () => {
  const route = (r: ViewerRoute['history']) => writeRoute('', { entry: 'GET /pets', history: r })

  it('T-58 #history=v1 with a slow list: no read and no bar before the page; then the bar shows v1.0.0 and v1 is read once', async () => {
    const h = fakeHistory()
    h.gate.list = deferred()
    location.hash = route({ version: 'v1' })
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'hash', examples: 'sidebar' })
    await v.ready
    await settle()
    expect(h.calls.read).toHaveLength(0)
    expect(barShown(el)).toBe(false)
    h.gate.list.resolve()
    await until(() => barShown(el) && histOf(v)?.status === 'ready')
    expect(text(barOf(el))).toContain('v1.0.0')
    expect(h.calls.read.map((c) => c.version)).toEqual(['v1'])
  })

  it('T-58 #history=v3 where v3 is the current version: the page marks it, so the reload opens nothing and reads nothing (View of current = exit)', async () => {
    const h = fakeHistory()
    h.gate.list = deferred()
    location.hash = route({ version: 'v3' })
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'hash', examples: 'sidebar' })
    await v.ready
    h.gate.list.resolve()
    await until(() => h.calls.list.length > 0)
    await settle(120)
    expect(histOf(v)).toBeUndefined()
    expect(barShown(el)).toBe(false)
    expect(h.calls.read).toHaveLength(0)
    // a later open of a past version still works
    await enter(v, { version: 'v2' })
    expect(barShown(el)).toBe(true)
  })
})

describe('T-60 swap (D-32, D-12)', () => {
  /** an adapter that records writes and lets a test play Back */
  const recorder = (start: ViewerRoute) => {
    const writes: [ViewerRoute, string][] = []
    let listener: ((r: ViewerRoute) => void) | undefined
    const adapter: RouteAdapter = {
      read: () => start,
      write: (r, how) => writes.push([r, how]),
      listen: (cb) => {
        listener = cb
        return () => (listener = undefined)
      },
    }
    return { adapter, writes, back: (r: ViewerRoute) => listener!(r) }
  }

  it('T-60 two past versions: swap exchanges the sides with no new read, pushes the route and reports cause user; Back returns', async () => {
    const h = fakeHistory()
    const rec = recorder({ entry: 'GET /pets' })
    const { el, v } = await setup(h, { routing: rec.adapter })
    const events: { cause: string; state: unknown }[] = []
    ;(v.controller as unknown as { on(e: string, cb: (x: never) => void): void }).on('history', ((e: never) => events.push(e)) as never)
    await enter(v, { from: 'v1', version: 'v2' })
    await until(() => picks(el).length === 2 && histOf(v)?.status === 'ready')
    const sw = swapBtn(el)!
    expect(sw).not.toBeNull()
    expect(sw.getAttribute('aria-label')).toBe('Swap before and after')
    expect(sw.hasAttribute('title')).toBe(false)
    expect(sw.parentElement!.classList.contains('av-hb-picks')).toBe(true)
    const kids = [...sw.parentElement!.children]
    expect(kids.indexOf(sw)).toBeGreaterThan(kids.indexOf(picks(el)[0]!))
    expect(kids.indexOf(sw)).toBeLessThan(kids.indexOf(picks(el)[1]!))
    expect(el.querySelector('.av-hb-arrow')).toBeNull()
    const reads = h.calls.read.length
    const writesBefore = rec.writes.length
    events.length = 0

    sw.click()
    await until(() => histOf(v)?.from === 'v2' && histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v2', version: 'v1' })
    expect(picks(el)[0]!.getAttribute('aria-label')).toMatch(/^Before v2/)
    expect(picks(el)[1]!.getAttribute('aria-label')).toMatch(/^After v1/)
    expect(h.calls.read.length).toBe(reads)
    expect(events.at(-1)?.cause).toBe('user')
    const last = rec.writes.slice(writesBefore).at(-1)!
    expect(last[1]).toBe('push')
    expect(last[0].history).toEqual({ from: 'v2', version: 'v1' })

    // Back
    rec.back({ entry: 'GET /pets', history: { from: 'v1', version: 'v2' } })
    await until(() => histOf(v)?.from === 'v1' && histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ from: 'v1', version: 'v2' })
  })

  it('T-60 Diff with current: swap gives {from: v3, version: v1} (the original is the before side), and swapping again returns to {from: v1}', async () => {
    const h = fakeHistory()
    const original = orig3()
    const { s, el, v } = await setup(h, { input: original })
    await enter(v, { from: 'v1' })
    await until(() => picks(el).length === 2 && !swapBtn(el)!.hasAttribute('aria-disabled'))
    const reads = h.calls.read.length
    swapBtn(el)!.click()
    await until(() => histOf(v)?.from === 'v3' && histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v3', version: 'v1' })
    expect((s.input as { before?: unknown; after?: unknown }).before).toBe(original)
    expect((s.input as { before?: unknown; after?: unknown }).after).toBe(h.contents.v1)
    expect(h.calls.read.length).toBe(reads)

    swapBtn(el)!.click()
    await until(() => histOf(v)?.from === 'v1' && histOf(v)?.status === 'ready')
    expect(histOf(v)!.version).toBeUndefined() // the canonical form
    expect((s.input as { after?: unknown }).after).toBe(original)
    expect(h.calls.read.length).toBe(reads)
  })

  it('T-60 no list marks a current row: the swap is aria-disabled and does nothing; View has no swap', async () => {
    const h = fakeHistory({ versions: THREE.map((x) => version(x.id, { label: x.label })) })
    const { s, el, v } = await setup(h)
    await enter(v, { from: 'v1' })
    await until(() => picks(el).length === 2)
    const sw = swapBtn(el)!
    expect(sw.getAttribute('aria-disabled')).toBe('true')
    expect(sw.hasAttribute('title')).toBe(false)
    const loads: number[] = []
    s.on('loading', (e) => loads.push(e.generation))
    sw.click()
    await settle(100)
    expect(loads).toHaveLength(0)
    expect(histOf(v)).toMatchObject({ mode: 'diff', from: 'v1' })
    expect(histOf(v)!.version).toBeUndefined()

    segBtn(el, 'View')!.click()
    await until(() => histOf(v)?.mode === 'view' && histOf(v)?.status === 'ready')
    expect(swapBtn(el)).toBeNull()
  })
})
