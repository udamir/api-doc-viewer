// History on the narrow shells (api-viewer-next#008 Phase 8; design.md T-29 and the three gaps found when #007 and
// #008 were merged). #007's final design is the truth (D-31 fixed 48 px rows with the Diff icon, D-32 the swap button
// `.av-hb-swap`, D-25 picker names holding their visible text); #008's text still says "View / Compare" and `av-hb-arrow`.
// Fixtures: test/unit/fixtures/history/pets-{1,2,3}.yaml through test/helpers/history-provider.ts; the narrow shell:
// test/helpers/narrow.ts. Geometry, screenshots and the real browser are the UI scenarios (T-29, task 8.3).
//
// - T-35  the examples sheet's name (`ExamplesPane.title`: the grab's name, the sheet header, the dialog's and the
//         panel button's label) names History when the column has the tab. Gap 1.
// - T-36  the sheet follows the Overview's history when its first page answers (`overlays.sync()`). Gap 2.
// - T-29  the compact bar's subtitle in history mode (`viewing v2.0.0`, `v1.0.0 → v3.0.0`), the History tab in the
//         peek, the bar in Diff with the changes bar's compact row under it, and the full-width listbox below 640.
//
// Assumptions the implementer may adjust (the behaviour matters, not the exact text or element):
// - The sheet's name is built from the tabs present, as the design says ("the label names only the tabs present"):
//   `Examples`, `Examples and links`, `Examples and history`, `Examples, links and history`, and `History` for a
//   history-only column. (An Oxford-comma-free list, as the existing "Examples and links".)
// - The subtitle is exactly `viewing <label>` (View) and `<before label> → <after label>` (Diff), the labels the list gives.
// - Below 640 the picker's list takes the width of the `.av-hb-picks` row: its element in `#lb-layer` gets an inline
//   `width` (or `min-width`) equal to that row's width (happy-dom has no layout, the test stubs the rectangles);
//   at 768 it keeps its own width (no inline width).
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { fakeHistory, petsInput, deferred, THREE, version } from '../../helpers/history-provider'
import { createSession, type Session } from '../../../src/session/session'
import { narrow, tick, until } from '../../helpers/narrow'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const PETS = 'GET /pets'
async function petsSession(): Promise<Session> {
  const s = createSession(petsInput(3), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const text = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim()
const q = <T extends HTMLElement>(el: ParentNode, sel: string) => el.querySelector<T>(sel)!
const rows = (el: ParentNode) => el.querySelectorAll('ol.av-hs-list > li.av-hs-i')
const pane = (el: Element) => q(el, '.av-expane')
const dlg = (el: Element) => q(el, '.av-expane > .av-dlg')
const state = (el: Element) =>
  el.classList.contains('av-right-open') ? 'open' : el.classList.contains('av-right-peek') ? 'peek' : 'closed'
const names = (el: Element) => ({
  grab: q(el, '.av-sheet-grab').getAttribute('aria-label'),
  top: text(q(el, '.av-sheet-t')),
  dlg: dlg(el).getAttribute('aria-label'),
  button: el.querySelector('.av-tb-panel')?.getAttribute('aria-label') ?? null,
})
/** the sheet's four places that carry its name, all equal to `name` (the panel button exists from 640 px) */
const expectName = (el: Element, name: string, open = true) => {
  const n = names(el)
  expect(n.grab).toBe(name)
  expect(n.top).toBe(name)
  if (n.button !== null) expect(n.button).toBe(name)
  if (open) expect(n.dlg).toBe(name)
}

describe('T-35 the sheet’s name says History when the column has the tab', () => {
  it('t35 Examples, Links and History: "Examples, links and history" (390 and 768)', async () => {
    const h = fakeHistory()
    for (const w of [390, 768]) {
      const { el } = await narrow(w, cleanups, { history: h.provider })
      await until(() => !!el.querySelector('.av-expane [role="tab"][data-tab="history"]'))
      if (w === 390) q(el, '.av-sheet-grab').click()
      else q(el, '.av-tb-panel').click()
      await tick()
      expectName(el, 'Examples, links and history')
    }
  })

  it('t35 without Links: "Examples and history"; without a provider the names stay "Examples and links" / "Examples"', async () => {
    const h = fakeHistory()
    const a = await narrow(768, cleanups, { history: h.provider, showLinks: false })
    await until(() => !!a.el.querySelector('.av-expane [role="tab"][data-tab="history"]'))
    expectName(a.el, 'Examples and history', false)

    const b = await narrow(768, cleanups)
    expectName(b.el, 'Examples and links', false)
    const c = await narrow(768, cleanups, { showLinks: false })
    expectName(c.el, 'Examples', false)
  })

  it('t35 a column that lists History only (examples kept in the lines) is named "History"', async () => {
    const h = fakeHistory()
    const { el } = await narrow(768, cleanups, { history: h.provider, examples: 'block', showLinks: false })
    await until(() => !!el.querySelector('.av-expane'))
    await until(() => rows(el).length > 0 || !!el.querySelector('.av-hs-pane'))
    expectName(el, 'History', false)
  })

  it('t35 setHistory adds and removes History in the name, in place', async () => {
    const h = fakeHistory()
    const { el, v } = await narrow(768, cleanups)
    expectName(el, 'Examples and links', false)
    ;(v as unknown as { setHistory(p: unknown): void }).setHistory(h.provider)
    await until(() => !!el.querySelector('.av-expane [role="tab"][data-tab="history"]'))
    expectName(el, 'Examples, links and history', false)
    ;(v as unknown as { setHistory(p: unknown): void }).setHistory(undefined)
    await until(() => !el.querySelector('.av-expane [role="tab"][data-tab="history"]'))
    expectName(el, 'Examples and links', false)
  })
})

describe('T-36 the sheet follows the Overview’s history (peek and button) when its first page answers', () => {
  it('t36 390: no peek while the page loads; the peek appears when it answers, with no other event', async () => {
    const h = fakeHistory()
    h.gate.list = deferred()
    const { el } = await narrow(390, cleanups, { history: h.provider, entry: false })
    await until(() => h.calls.list.length > 0)
    await tick()
    expect(state(el)).toBe('closed')
    expect(pane(el).hidden).toBe(true)
    h.gate.list.resolve()
    await until(() => rows(el).length === 3)
    await tick()
    expect(pane(el).hidden).toBe(false)
    expect(state(el)).toBe('peek')
    // the grab and the dialog name the column as History alone (the Overview has no examples or links)
    expect(names(el).grab).toBe('History')
  })

  it('t36 768: the panel button shows once the page answers, and opens the side sheet on History', async () => {
    const h = fakeHistory()
    h.gate.list = deferred()
    const { el } = await narrow(768, cleanups, { history: h.provider, entry: false })
    await until(() => h.calls.list.length > 0)
    await tick()
    expect(q(el, '.av-tb-panel').hidden).toBe(true)
    h.gate.list.resolve()
    await until(() => rows(el).length === 3)
    await tick()
    const b = q(el, '.av-tb-panel')
    expect(b.hidden).toBe(false)
    expect(b.getAttribute('aria-label')).toBe('History')
    b.click()
    await tick()
    expect(state(el)).toBe('open')
    expect(dlg(el).getAttribute('role')).toBe('dialog')
  })

  it('t36 a provider with no history for the Overview (null) leaves no peek and no button', async () => {
    const h = fakeHistory()
    h.impl.list = () => null
    const { el } = await narrow(390, cleanups, { history: h.provider, entry: false })
    await until(() => h.calls.list.length > 0)
    await tick()
    expect(state(el)).toBe('closed')
    const wide = await narrow(768, cleanups, { history: h.provider, entry: false })
    await tick()
    expect(q(wide.el, '.av-tb-panel').hidden).toBe(true)
  })

  it('t36 leaving the Overview for an entry and back keeps the sheet in step (no stale peek)', async () => {
    const h = fakeHistory()
    const { el, v } = await narrow(390, cleanups, { history: h.provider, entry: false })
    await until(() => rows(el).length === 3)
    await tick()
    expect(state(el)).toBe('peek')
    v.navigate({ entry: 'GET /pets/{petId}' })
    await tick()
    expect(state(el)).toBe('peek')
    v.navigate({ entry: undefined })
    await until(() => state(el) === 'peek')
  })
})

describe('T-29 the compact bar’s subtitle in history mode', () => {
  const sub = (el: Element) => text(q(el, '.av-tb-s'))
  async function inHistory(w = 390) {
    const h = fakeHistory({ versions: [...THREE, version('v0', { label: 'v0.9.0' })] })
    const s = await petsSession()
    const n = await narrow(w, cleanups, { session: s, history: h.provider, entry: PETS })
    return { ...n, h }
  }

  it('t29 View: "viewing v2.0.0"; the plain subtitle is back after the exit', async () => {
    const { el, v } = await inHistory()
    const plain = sub(el)
    expect(plain).not.toMatch(/viewing|→/)
    await v.openHistory({ version: 'v2' })
    await until(() => v.state().history?.status === 'ready')
    expect(sub(el)).toBe('viewing v2.0.0')
    await v.closeHistory()
    await until(() => sub(el) === plain)
  })

  it('t29 Diff: "v1.0.0 → v3.0.0" (the after side is the current version), "v1.0.0 → v2.0.0" for two past versions', async () => {
    const { el, v } = await inHistory()
    await v.openHistory({ from: 'v1' })
    await until(() => v.state().history?.status === 'ready')
    expect(sub(el)).toBe('v1.0.0 → v3.0.0')
    await v.openHistory({ from: 'v1', version: 'v2' })
    await until(() => sub(el) === 'v1.0.0 → v2.0.0')
  })

  it('t29 the swap and the exit are followed (Diff swapped: "v3.0.0 → v1.0.0")', async () => {
    const { el, v } = await inHistory()
    await v.openHistory({ from: 'v1' })
    await until(() => sub(el) === 'v1.0.0 → v3.0.0')
    q(el, '.av-hb-swap').click()
    await until(() => sub(el) === 'v3.0.0 → v1.0.0')
    q(el, '.av-hb-exit').click()
    await until(() => !/→|viewing/.test(sub(el)))
  })

  it('t29 at 768 too (the compact bar shows there), not at 1300 (no bar)', async () => {
    const a = await inHistory(768)
    await a.v.openHistory({ version: 'v2' })
    await until(() => a.v.state().history?.status === 'ready')
    expect(sub(a.el)).toBe('viewing v2.0.0')
    const b = await inHistory(1300)
    await b.v.openHistory({ version: 'v2' })
    await until(() => b.v.state().history?.version === 'v2')
    expect(b.el.querySelector('.av-tb')?.hasAttribute('hidden') ?? true).toBe(true)
  })
})

describe('T-29 the bar and the History tab on a phone', () => {
  async function phone(w = 390) {
    const h = fakeHistory()
    const s = await petsSession()
    const n = await narrow(w, cleanups, { session: s, history: h.provider, entry: PETS })
    await until(() => !!n.el.querySelector('.av-expane [role="tab"][data-tab="history"]'))
    return { ...n, h }
  }

  it('t29 a tap on the History tab in the peek opens the sheet on History; every row has its Diff icon in the DOM (no hover needed)', async () => {
    const { el } = await phone()
    expect(state(el)).toBe('peek')
    q(el, '.av-expane [role="tab"][data-tab="history"]').click()
    await until(() => rows(el).length === 3)
    expect(state(el)).toBe('open')
    expect(q(el, '.av-expane [role="tab"][data-tab="history"]').getAttribute('aria-selected')).toBe('true')
    const li = [...rows(el)]
    // the current row's slot is reserved and empty, the others have one Diff icon each (D-03, D-31)
    expect(li.every((r) => r.querySelector('.av-hs-acts'))).toBe(true)
    expect(li.filter((r) => r.querySelector('button.av-hs-diff')).length).toBe(2)
  })

  it('t29 Diff: the bar has the chip, View | Diff, the pickers with the swap button, and the exit with its aria-label; its compact changes row is under it', async () => {
    const { el, v } = await phone()
    await v.openHistory({ from: 'v1' })
    await until(() => v.state().history?.status === 'ready')
    await tick()
    const bar = q(el, '.av-hb')
    const kids = [...bar.children].map((c) => c.className)
    expect(kids.some((c) => c.includes('av-hb-chip'))).toBe(true)
    expect(bar.querySelector('.av-hb-seg')).not.toBeNull()
    const picks = q(bar, '.av-hb-picks')
    expect([...picks.children].filter((c) => c.tagName === 'BUTTON').map((c) => c.className.split(' ')[0])).toEqual([
      'av-hb-pick',
      'av-hb-swap',
      'av-hb-pick',
    ])
    const exit = q(bar, '.av-hb-exit')
    expect(exit.getAttribute('aria-label')).toBe('Current version')
    expect(text(exit.querySelector('.av-hb-exit-l'))).toBe('Current version')
    // the changes bar's compact row follows the history bar in the same pane (D-22), at 390 and not duplicated
    const compact = el.querySelector('.av-cb-compact')
    expect(compact, 'the compact changes bar in Diff').not.toBeNull()
    expect(bar.compareDocumentPosition(compact!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(el.querySelectorAll('.av-hb').length).toBe(1)
  })

  it('t29 the pickers keep their D-25 names (the visible text) on a phone', async () => {
    const { el, v } = await phone()
    await v.openHistory({ from: 'v1' })
    await until(() => v.state().history?.status === 'ready')
    const pk = [...el.querySelectorAll<HTMLElement>('.av-hb-picks .av-hb-pick')]
    expect(pk.map((b) => b.getAttribute('aria-label'))).toEqual(['Before v1.0.0', 'After v3.0.0 current'])
    expect(q(el, '.av-hb-swap').getAttribute('aria-label')).toBe('Swap before and after')
  })
})

describe('T-29 the picker’s list below 640 px is as wide as the pickers’ row', () => {
  /** happy-dom has no layout: the bar's rows get rectangles (the row 354 px wide at 18 px, a picker half of it) */
  function stubRects() {
    const own = Element.prototype.getBoundingClientRect
    const rect = (left: number, width: number, top = 100) =>
      ({ top, left, right: left + width, bottom: top + 36, width, height: 36, x: left, y: top, toJSON() {} }) as DOMRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.classList?.contains('av-hb-picks')) return rect(18, 354)
      if (this.classList?.contains('av-hb-pick')) return rect(18, 160)
      return own.call(this)
    }
    cleanups.push(() => {
      Element.prototype.getBoundingClientRect = own
    })
  }
  const listOf = () => document.querySelector<HTMLElement>('#lb-layer .lb-swpop')

  it('t29 390: the list gets the row’s width; 768: it keeps its own width', async () => {
    for (const [w, full] of [
      [390, true],
      [768, false],
    ] as const) {
      const h = fakeHistory()
      const s = await petsSession()
      const { el, v } = await narrow(w, cleanups, { session: s, history: h.provider, entry: PETS })
      stubRects()
      await v.openHistory({ from: 'v1' })
      await until(() => v.state().history?.status === 'ready')
      await until(() => !!el.querySelector('.av-hb-pick'))
      q(el, '.av-hb-pick[data-side="before"]').click()
      await until(() => !!listOf())
      const pop = listOf()!
      const width = parseFloat(pop.style.width || pop.style.minWidth || '0')
      if (full) expect(width).toBe(354)
      else expect(pop.style.width).toBe('')
      // an option still picks (the list is the same component)
      expect([...pop.querySelectorAll('[role="option"]')].length).toBeGreaterThan(1)
      document.body.click()
    }
  })
})
