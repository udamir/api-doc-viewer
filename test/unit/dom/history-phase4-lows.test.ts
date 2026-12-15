// Task 007, phase 5: regression tests for the Phase 4 Lows (work/verify-phase4.md): F-01 the absent state's History
// column lists the open entry, F-03 a stacked pane shows the history bar (a shared history link has an exit), F-04
// focus after exiting on the Overview. The Phase 5 T-nn cases are in history-shells.test.ts.
//
// Assumptions the implementer may adjust (not the behaviour):
// - F-01: the provider answers per target (`target.kind`), so the rows' labels say which target a list is for; the
//   History column's header names the open entry's title (`Owner`), as for any entry.
// - F-04: "the shown pane" on the Overview is `.av-overview` (the element holding the Overview table); the focus may be
//   on it or on something inside it.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { writeRoute } from '../../../src/dom/viewer/routing'
import { fakeHistory, version, type FakeHistory } from '../../helpers/history-provider'
import {
  api,
  barOf,
  barShown,
  exitBtn,
  histOf,
  host,
  page,
  reset,
  rowMain,
  rowsOf,
  settle,
  tabNamed,
  text,
  until,
  viewerOn,
} from '../../helpers/history-viewer'

afterEach(reset)

/** a provider whose labels say which target a list is for: `own-*` for an entry, `doc-*` for the document */
function perTarget(): FakeHistory {
  const h = fakeHistory()
  h.impl.list = (ctx) => {
    const p = ctx.target.kind === 'entry' ? 'own' : 'doc'
    return {
      versions: [
        version('v3', { label: `${p}-v3`, current: true }),
        version('v2', { label: `${p}-v2` }),
        version('v1', { label: `${p}-v1` }),
      ],
    }
  }
  return h
}

describe("F-01 the absent state lists the open entry's history, not the document's (D-15, R-01 AC-2)", () => {
  async function setup() {
    const h = perTarget()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', examples: 'sidebar' })
    await v.ready
    return { h, s, el, v }
  }
  const own = (el: ParentNode) => rowsOf(el).length === 3 && rowsOf(el).every((li) => text(rowMain(li)).includes('own-'))
  const noDoc = (el: ParentNode) => !rowsOf(el).some((li) => text(rowMain(li)).includes('doc-'))

  // the reader opens an entry the shown version lacks (the Phase 4 screenshot: absent-dark.png)
  for (const [name, route] of [
    ['View of v1', { version: 'v1' }],
    ['Diff of two past versions', { from: 'v1', version: 'v2' }],
  ] as const)
    it(`F-01 ${name}: moving to an entry the versions lack keeps the tab and the rows on that entry`, async () => {
      const { el, v } = await setup()
      v.navigate({ entry: 'GET /pets' })
      await until(() => !!tabNamed(el, 'History') && rowsOf(el).length === 3)
      expect(await api(v).openHistory(route)).toBe(true)
      await until(() => histOf(v)?.status === 'ready')
      v.navigate({ entry: 'schema Owner' })
      await until(() => histOf(v)?.absent === true)
      await settle(200)
      expect(v.controller.state().entry).toBe('schema Owner')
      expect(tabNamed(el, 'History')).toBeTruthy()
      expect(own(el)).toBe(true)
      expect(noDoc(el)).toBe(true)
      expect(text(el.querySelector('.av-expane'))).toContain('Owner')
    })

  it('F-01 entering history on the entry that is absent in the version keeps its rows (guard)', async () => {
    const { el, v } = await setup()
    v.navigate({ entry: 'schema Owner' })
    await until(() => own(el))
    expect(await api(v).openHistory({ version: 'v1' })).toBe(true)
    await until(() => histOf(v)?.absent === true)
    await settle(200)
    expect(own(el)).toBe(true)
    expect(noDoc(el)).toBe(true)
  })

  it("F-01 a shared link to an entry absent in the version (hash route): the rows are the entry's (guard)", async () => {
    location.hash = writeRoute('', { entry: 'schema Owner', history: { version: 'v1' } })
    const h = perTarget()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'hash', examples: 'sidebar' })
    await v.ready
    await until(() => histOf(v)?.status === 'ready' && histOf(v)?.absent === true)
    await settle(200)
    expect(own(el)).toBe(true)
    expect(noDoc(el)).toBe(true)
  })
})

describe('F-03 a stacked pane shows the history bar; a shared history link has an exit (task 5.1)', () => {
  it('F-03 #history=v1 in a stacked viewer: the bar is above the stack, shown, with its exit, and the exit restores the original', async () => {
    location.hash = writeRoute('', { history: { version: 'v1' } })
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'hash', pane: 'stacked', examples: 'sidebar', expand: 'all' })
    await v.ready
    await until(() => histOf(v)?.status === 'ready')
    expect(histOf(v)).toMatchObject({ mode: 'view', version: 'v1' })

    expect(barShown(el)).toBe(true)
    expect(barOf(el)!.parentElement).toBe(el.querySelector('.av-stackpane'))
    expect(barOf(el)!.closest('.av-main')).toBeNull()
    expect(exitBtn(el)).not.toBeNull()

    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && s.input === original)
    expect(barShown(el)).toBe(false)
    expect(new URLSearchParams(location.hash.replace(/^#/, '')).get('history')).toBeNull()
  })

  it('F-03 History opened through the API in a stacked viewer without examples columns (examples block) still has the bar and the exit', async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', pane: 'stacked', examples: 'block', expand: 'all' })
    await v.ready
    expect(await api(v).openHistory({ version: 'v1' })).toBe(true)
    await until(() => barShown(el))
    expect(barOf(el)!.parentElement).toBe(el.querySelector('.av-stackpane'))
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && s.input === original)
  })
})

describe('F-04 after exiting history on the Overview, focus goes to the shown pane, not body (D-25)', () => {
  it('F-04 exit from the bar on the Overview: document.activeElement is in the Overview', async () => {
    const h = fakeHistory()
    const s = await page()
    const original = s.input
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', examples: 'sidebar' })
    await v.ready
    // the Overview: no entry open, History is the column's only content (no tab to focus)
    expect(v.controller.state().entry).toBeUndefined()
    await until(() => !!el.querySelector('.av-expane') && rowsOf(el).length === 3)
    expect(tabNamed(el, 'History')).toBeUndefined()

    expect(await api(v).openHistory({ version: 'v1' })).toBe(true)
    await until(() => barShown(el))
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && s.input === original && !barShown(el))
    await settle(50)
    expect(document.activeElement).not.toBe(document.body)
    expect(el.querySelector('.av-overview')!.contains(document.activeElement)).toBe(true)
  })

  it('F-04 with an entry open the focus still goes to the History tab', async () => {
    const h = fakeHistory()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, routing: 'none', examples: 'sidebar' })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!tabNamed(el, 'History'))
    expect(await api(v).openHistory({ version: 'v1' })).toBe(true)
    await until(() => barShown(el))
    exitBtn(el)!.click()
    await until(() => histOf(v) === undefined && !barShown(el))
    expect(document.activeElement).toBe(tabNamed(el, 'History'))
  })
})
