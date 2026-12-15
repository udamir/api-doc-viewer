// Task 007, phase 3: the History tab and panel (T-21 to T-27): the tab beside Examples and Links, the list's states, the
// rows (D-03, D-31), the Overview and history-only columns, the keys, Load more. Document: test/unit/fixtures/history/
// pets-3.yaml (`GET /pets`, `POST /pets`); provider: test/helpers/history-provider.ts.
//
// Assumptions the design leaves open (the implementer may adjust the tests where these differ, not the behaviour):
// - `ViewerOptions.history` and `Viewer.setHistory` (Phase 3); a custom shell is `createController(session, { history })`
//   with `createExamples(host, { controller })`, which takes the History host from `implOf(ctl).historyHost`.
// - Enter / Space on a row's main button or Diff icon is handled on keydown (happy-dom does not turn a key into a
//   click), as the Links list's rows are; Tab is not simulated (happy-dom has no focus traversal): the roving
//   `tabindex` values are asserted instead.
// - The tab's badge is text inside the History tab (`30+`); the panel's header has no count (#007 UI text pass,
//   2026-12-15: no `current` / `viewing` badges, no count in the header, no "End of history", ISO dates, no tooltips).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createController, type Controller } from '../../../src/dom/controller'
import { createExamples, type ExamplesBlock } from '../../../src/dom/examples'
import { createViewer } from '../../../src/dom/viewer'
import { writeStyle } from '../../../src/lines/style'
import { createSession, type Session } from '../../../src/session/session'
import { deferred, fakeHistory, manyVersions, petsInput, until, version, type FakeHistory } from '../../helpers/history-provider'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  writeStyle({ sideTab: undefined })
})

const host = () => {
  const el = document.createElement('div')
  el.style.height = '800px'
  document.body.append(el)
  return el
}
const page = async (input: Parameters<typeof createSession>[0] = petsInput(3)): Promise<Session> => {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
type Opts = Record<string, unknown>
const viewerOn = (el: HTMLElement, o: Opts) => {
  const v = createViewer(el, { routing: 'none', examples: 'sidebar', ...o } as never)
  cleanups.push(() => v.destroy())
  const ready = new Promise<void>((r) => v.on('ready', () => r()))
  return Object.assign(v, { ready })
}
/** a custom shell: a controller with history and an examples block on it */
const blockOn = async (h: FakeHistory | undefined, o: { session?: Session; showLinks?: boolean; entry?: string } = {}) => {
  const s = o.session ?? (await page())
  const ctl: Controller = createController(s, { ...(h ? { history: h.provider } : {}) } as never)
  cleanups.push(() => ctl.destroy())
  const el = host()
  const block: ExamplesBlock = createExamples(el, { controller: ctl, ...(o.showLinks ? { showLinks: true } : {}) } as never)
  cleanups.push(() => block.destroy())
  ctl.navigate({ entry: o.entry ?? 'GET /pets' })
  return { ctl, block, el }
}
const setHist = (v: unknown, h: unknown) => (v as { setHistory(h: unknown): void }).setHistory(h)
const api = (ctl: Controller) =>
  ctl as unknown as { openHistory(r: { version?: string; from?: string }): Promise<boolean>; closeHistory(): Promise<void> }
const histOf = (ctl: Controller) => (ctl.state() as { history?: { version?: string; from?: string; mode: string } }).history

const TABLIST = '[role="tablist"][aria-label="Sidebar view"]'
const tabs = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>(`${TABLIST} [role="tab"]`)]
const tabNamed = (el: ParentNode, name: string) => tabs(el).find((t) => t.textContent!.trim().startsWith(name))
const tabNames = (el: ParentNode) => tabs(el).map((t) => /^[A-Za-z]+/.exec(t.textContent!.trim())![0])
const lis = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>('ol.av-hs-list > li.av-hs-i')]
const main = (li: Element) => li.querySelector<HTMLButtonElement>('button.av-hs-main')!
const diffBtn = (li: Element) => li.querySelector<HTMLButtonElement>('button.av-hs-diff')
const tagsOf = (li: Element) => [...li.querySelectorAll('.av-hs-tag')].map((t) => t.textContent!.trim())
const labelOf = (li: Element) => li.querySelector('.av-hs-lab')!.textContent!.trim()
const key = (k: string) => new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
const buttonNamed = (el: ParentNode, text: string) =>
  [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.trim().startsWith(text))
const colOf = (el: ParentNode) => el.querySelector<HTMLElement>('.av-expane')
const settle = (ms = 40) => new Promise((r) => setTimeout(r, ms))
/** the viewer's History tab selected, its list drawn */
const openTab = async (el: HTMLElement, n?: number) => {
  await until(() => !!tabNamed(el, 'History'))
  tabNamed(el, 'History')!.click()
  await until(() => (n === undefined ? true : lis(el).length === n))
}

describe('T-21 tab presence (AC-1, D-20)', () => {
  it('T-21 Examples | Links | History with showLinks, Examples | History without', async () => {
    const h = fakeHistory()
    for (const showLinks of [true, false]) {
      const s = await page()
      const el = host()
      const v = viewerOn(el, { session: s, history: h.provider, showLinks })
      await v.ready
      v.navigate({ entry: 'GET /pets' })
      await until(() => tabs(el).length === (showLinks ? 3 : 2))
      expect(tabNames(el)).toEqual(showLinks ? ['Examples', 'Links', 'History'] : ['Examples', 'History'])
      v.destroy()
      el.remove()
    }
  })

  it('T-21 no provider: today’s heading and no tabs; setHistory sets and unsets it in place', async () => {
    const h = fakeHistory()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!colOf(el))
    expect(el.querySelector(TABLIST)).toBeNull()
    expect(el.querySelector('.av-expane .lb-xs-hd > span')!.textContent).toBe('Examples')
    const col = colOf(el)
    setHist(v, h.provider)
    await until(() => tabs(el).length === 2)
    expect(colOf(el)).toBe(col)
    setHist(v, undefined)
    await until(() => !el.querySelector(TABLIST))
    expect(colOf(el)).toBe(col)
    expect(el.querySelector('.av-expane .lb-xs-hd > span')!.textContent).toBe('Examples')
  })

  it('T-21 a stored sideTab "history" falls back to Examples without a provider and selects History with one', async () => {
    writeStyle({ sideTab: 'history' } as never)
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!colOf(el))
    expect(el.querySelector(TABLIST)).toBeNull()
    expect(el.querySelector('.av-expane .lb-xs-hd > span')!.textContent).toBe('Examples')
    setHist(v, fakeHistory().provider)
    await until(() => tabs(el).length === 2)
    expect(tabNamed(el, 'History')!.getAttribute('aria-selected')).toBe('true')
    expect(tabNamed(el, 'Examples')!.getAttribute('aria-selected')).toBe('false')
  })
})

describe('T-22 states and badge (AC-3, D-18)', () => {
  it('T-22 loading: a skeleton with role status and aria-busy', async () => {
    const h = fakeHistory()
    h.gate.list = deferred()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!tabNamed(el, 'History'))
    tabNamed(el, 'History')!.click()
    await until(() => !!el.querySelector('[role="status"][aria-busy="true"]'))
    expect(lis(el).length).toBe(0)
    h.gate.list.resolve()
    await until(() => lis(el).length === 3)
    expect(el.querySelector('[role="status"][aria-busy="true"]')).toBeNull()
  })

  it('T-22 empty: "No history for this entry."', async () => {
    const h = fakeHistory({ versions: [] })
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await openTab(el)
    await until(() => el.textContent!.includes('No history for this entry.'))
    expect(lis(el).length).toBe(0)
  })

  it('T-22 failing: role alert with the message; Retry calls list again', async () => {
    const h = fakeHistory()
    h.impl.list = () => {
      throw new Error('503')
    }
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await openTab(el)
    await until(() => !!el.querySelector('[role="alert"]'))
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('503')
    const calls = h.calls.list.length
    const retry = buttonNamed(el.querySelector('[role="alert"]')!.parentElement!, 'Retry')!
    expect(retry).toBeTruthy()
    h.impl.list = (ctx) => ({ versions: [version('v1')].slice(0, ctx.limit) })
    retry.click()
    await until(() => h.calls.list.length === calls + 1 && lis(el).length === 1)
    expect(el.querySelector('[role="alert"]')).toBeNull()
  })

  it('T-22 the tab’s badge counts the versions loaded (30+, 60+, 70); the header has no count', async () => {
    const h = fakeHistory({ versions: manyVersions(70) })
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => tabNamed(el, 'History')?.textContent!.includes('30+') === true)
    await openTab(el, 30)
    expect(el.textContent).not.toMatch(/\d+\+? versions/)
    buttonNamed(el, 'Load more')!.click()
    await until(() => tabNamed(el, 'History')!.textContent!.includes('60+'))
    buttonNamed(el, 'Load more')!.click()
    await until(() => lis(el).length === 70)
    const t = tabNamed(el, 'History')!.textContent!
    expect(t).toContain('70')
    expect(t).not.toContain('+')
    expect(el.textContent).not.toContain('70 versions')
  })
})

describe('T-23 rows (D-03, D-31)', () => {
  const DATE = '2026-03-05T12:00:00Z'
  const iso = '2026-03-05'
  const versions = () => [
    version('v3', { label: 'v3.0.0', current: true, date: DATE, author: 'Ann', message: 'Make Pet.id a uuid' }),
    version('v2', { label: 'v2.0.0', date: DATE, author: 'Bob', message: 'Add POST /pets' }),
    version('v1', { label: 'v1.0.0', date: DATE }),
  ]

  it('T-23 a row: label, ISO date, author and message; a bare version drops the missing parts; no dots or counts', async () => {
    const h = fakeHistory({ versions: versions() })
    const { el } = await blockOn(h)
    await until(() => lis(el).length === 3)
    const [r3, r2, r1] = lis(el) as [HTMLElement, HTMLElement, HTMLElement]
    expect(labelOf(r2)).toBe('v2.0.0')
    const meta2 = r2.querySelector('.av-hs-meta')!.textContent!
    expect(meta2).toContain(iso)
    expect(meta2).toContain('Bob')
    expect(meta2).toContain('Add POST /pets')
    const meta1 = r1.querySelector('.av-hs-meta')!.textContent!
    expect(meta1).toContain(iso)
    expect(meta1).not.toMatch(/Bob|Ann|Add POST/)
    expect(r1.querySelector('.av-hs-meta')).not.toBeNull()
    expect(labelOf(r3)).toBe('v3.0.0')
    expect(el.querySelector('.av-dot, .av-hs-dots, .av-hs-n')).toBeNull()
    // the row's name carries the full text; no tooltips
    expect(main(r2).getAttribute('aria-label') ?? main(r2).textContent).toContain('Add POST /pets')
    expect(el.querySelectorAll('.av-hs [title]').length).toBe(0)
    expect(el.querySelector('ol.av-hs-list')!.getAttribute('aria-label')).toBe('Versions of GET /pets')
  })

  it('T-23 every row has the reserved .av-hs-acts slot; every row but the current one has one Diff icon, in the DOM without hover', async () => {
    const h = fakeHistory({ versions: versions() })
    const { el } = await blockOn(h)
    await until(() => lis(el).length === 3)
    for (const li of lis(el)) expect(li.querySelectorAll('.av-hs-acts').length).toBe(1)
    const [r3, r2, r1] = lis(el) as [HTMLElement, HTMLElement, HTMLElement]
    expect(r3.querySelector('.av-hs-acts')!.children.length).toBe(0)
    expect(diffBtn(r3)).toBeNull()
    for (const [li, lab] of [
      [r2, 'v2.0.0'],
      [r1, 'v1.0.0'],
    ] as const) {
      expect(li.querySelectorAll('button.av-hs-diff').length).toBe(1)
      expect(diffBtn(li)!.getAttribute('aria-label')).toBe(`Compare ${lab} with the current version`)
      expect(diffBtn(li)!.hasAttribute('title')).toBe(false)
      expect(diffBtn(li)!.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
      expect(li.querySelector('.av-hs-acts')!.contains(diffBtn(li))).toBe(true)
    }
    // no From here / To here, no aria-pressed
    expect(el.querySelector('[aria-pressed]')).toBeNull()
    expect(el.textContent).not.toMatch(/From here|To here/)
    // no `current` badge (the row without a Diff icon is the current one)
    expect(tagsOf(r3)).toEqual([])
  })

  it('T-23 the Diff icon is hidden by opacity (not display or the hidden attribute) and a hover-none rule shows it', async () => {
    const h = fakeHistory({ versions: versions() })
    const { el } = await blockOn(h)
    await until(() => lis(el).length === 3)
    const btn = diffBtn(lis(el)[1]!)!
    expect(btn.hidden).toBe(false)
    expect(btn.getAttribute('style') ?? '').not.toMatch(/display\s*:\s*none/)
    // read from disk (as css-scope.test.ts does): a `?raw` CSS import is empty under the test runner's CSS handling
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/dom/styles.css', 'utf8')
    const rule = (sel: RegExp) => css.split('}').filter((r) => sel.test(r))
    expect(rule(/\.av-hs-acts[^{]*\{[^}]*$/s).some((r) => /opacity\s*:\s*0/.test(r))).toBe(true)
    expect(css).toMatch(/\.av-hs-i:hover[^{]*\{[^}]*opacity\s*:\s*1/s)
    expect(css).toMatch(/\.av-hs-i:focus-within[^{]*\{[^}]*opacity\s*:\s*1/s)
    expect(css).toMatch(/@media\s*\(hover:\s*none\)\s*\{[^@]*\.av-hs-[^{]*\{[^}]*opacity\s*:\s*1/s)
    expect(css).toMatch(/--av-hs-row-h\s*:/)
    expect(css).toMatch(/\.av-hs-i[^{]*\{[^}]*height\s*:\s*var\(--av-hs-row-h/s)
  })

  it('T-23 normal mode, a comparison: before and after badges on its sides', async () => {
    const vs = [
      version('v3', { label: 'v3.0.0', current: true }),
      version('v2', { label: 'v2.0.0', before: true }),
      version('v1', { label: 'v1.0.0' }),
    ]
    const h = fakeHistory({ versions: vs })
    const s = await page({ before: petsInput(2), after: petsInput(3), labels: ['v2.0.0', 'v3.0.0'] } as never)
    const { el } = await blockOn(h, { session: s })
    await until(() => lis(el).length === 3)
    const [r3, r2, r1] = lis(el)
    expect(tagsOf(r3!)).toEqual(['after'])
    expect(tagsOf(r2!)).toEqual(['before'])
    expect(tagsOf(r1!)).toEqual([])
  })

  it('T-23 history View: the viewed row is highlighted with aria-current on its main button; no badges', async () => {
    const h = fakeHistory({ versions: versions() })
    const { el, ctl } = await blockOn(h)
    await until(() => lis(el).length === 3)
    expect(await api(ctl).openHistory({ version: 'v2' })).toBe(true)
    await until(() => lis(el)[1]!.classList.contains('av-hs-on'))
    expect(tagsOf(lis(el)[1]!)).toEqual([])
    expect(main(lis(el)[1]!).getAttribute('aria-current')).toBe('true')
    expect(tagsOf(lis(el)[0]!)).toEqual([])
    expect(lis(el)[0]!.classList.contains('av-hs-on')).toBe(false)
    expect(el.querySelector('[aria-pressed]')).toBeNull()
  })

  it('T-23 history Diff: before on from, after on version (the current row for {from}), rows between get .av-hs-range', async () => {
    const h = fakeHistory({ versions: versions() })
    const { el, ctl } = await blockOn(h)
    await until(() => lis(el).length === 3)
    await api(ctl).openHistory({ from: 'v1', version: 'v3' })
    await until(() => tagsOf(lis(el)[2]!).includes('before'))
    let [r3, r2, r1] = lis(el) as [HTMLElement, HTMLElement, HTMLElement]
    expect(tagsOf(r1)).toEqual(['before'])
    expect(tagsOf(r3)).toEqual(expect.arrayContaining(['after']))
    expect(r2.classList.contains('av-hs-range')).toBe(true)
    expect(r1.classList.contains('av-hs-range')).toBe(false)
    expect(r3.classList.contains('av-hs-range')).toBe(false)
    await api(ctl).openHistory({ from: 'v2' })
    await until(() => tagsOf(lis(el)[1]!).includes('before') && !tagsOf(lis(el)[2]!).includes('before'))
    ;[r3, r2, r1] = lis(el) as [HTMLElement, HTMLElement, HTMLElement]
    expect(tagsOf(r2)).toEqual(['before'])
    expect(tagsOf(r3)).toEqual(['after'])
    expect(el.querySelectorAll('.av-hs-range').length).toBe(0)
  })

  it('T-23 in Diff of a comparison the comparison’s own before / after badges are not shown', async () => {
    const vs = [
      version('v3', { label: 'v3.0.0', current: true }),
      version('v2', { label: 'v2.0.0', before: true }),
      version('v1', { label: 'v1.0.0' }),
    ]
    const h = fakeHistory({ versions: vs })
    const s = await page({ before: petsInput(2), after: petsInput(3), labels: ['v2.0.0', 'v3.0.0'] } as never)
    const { el, ctl } = await blockOn(h, { session: s })
    await until(() => lis(el).length === 3)
    await api(ctl).openHistory({ from: 'v1' })
    await until(() => tagsOf(lis(el)[2]!).includes('before'))
    expect(tagsOf(lis(el)[1]!)).toEqual([])
  })

  it('T-23 a click on a row’s main button is View {version} in normal, View and Diff modes; its Diff icon is Diff {from} in all three', async () => {
    const h = fakeHistory({ versions: versions() })
    const { el, ctl } = await blockOn(h)
    await until(() => lis(el).length === 3)
    // normal mode
    main(lis(el)[2]!).click()
    await until(() => histOf(ctl)?.version === 'v1' && histOf(ctl)!.mode === 'view')
    expect(histOf(ctl)!.from).toBeUndefined()
    // View
    main(lis(el)[1]!).click()
    await until(() => histOf(ctl)?.version === 'v2' && histOf(ctl)!.mode === 'view')
    // the icon from View
    diffBtn(lis(el)[2]!)!.click()
    await until(() => histOf(ctl)?.from === 'v1' && histOf(ctl)!.mode === 'diff')
    expect(histOf(ctl)!.version).toBeUndefined()
    // Diff: a row click leaves Diff for View
    main(lis(el)[1]!).click()
    await until(() => histOf(ctl)?.version === 'v2' && histOf(ctl)!.mode === 'view')
    // Diff: the icon replaces the pair
    await api(ctl).openHistory({ from: 'v1', version: 'v2' })
    await until(() => histOf(ctl)?.mode === 'diff' && histOf(ctl)!.version === 'v2')
    diffBtn(lis(el)[1]!)!.click()
    await until(() => histOf(ctl)?.from === 'v2' && histOf(ctl)!.version === undefined)
    // normal mode again
    await api(ctl).closeHistory()
    await until(() => histOf(ctl) === undefined)
    diffBtn(lis(el)[2]!)!.click()
    await until(() => histOf(ctl)?.from === 'v1')
    expect(histOf(ctl)!.mode).toBe('diff')
  })
})

describe('T-24 Overview column (AC-4, D-05)', () => {
  const overview = async (h: FakeHistory, o: Opts = {}) => {
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, ...o })
    await v.ready
    v.navigate({ entry: undefined })
    return { v, el, s }
  }

  it('T-24 a page for the overview shows the column with a plain History header and no tablist', async () => {
    const h = fakeHistory()
    const { el } = await overview(h)
    await until(() => !!colOf(el) && lis(el).length === 3)
    expect(el.querySelector(TABLIST)).toBeNull()
    expect(el.querySelector('.av-expane .lb-xs-hd')!.textContent!.trim()).toMatch(/^History/)
    expect(h.calls.list.at(-1)!.target.kind).toBe('overview')
  })

  it('T-24 hidden while the first page loads (no flash) and when the provider returns null', async () => {
    const slow = fakeHistory()
    slow.gate.list = deferred()
    const a = await overview(slow)
    await until(() => slow.calls.list.length > 0)
    await settle()
    expect(colOf(a.el)?.querySelector('[role="status"]')).toBeFalsy()
    expect(colOf(a.el) === null || colOf(a.el)!.hidden || getComputedStyle(colOf(a.el)!).display === 'none').toBe(true)
    slow.gate.list.resolve()
    await until(() => lis(a.el).length === 3)

    const none = fakeHistory()
    none.impl.list = () => null
    const b = await overview(none)
    await until(() => none.calls.list.length > 0)
    await settle()
    expect(colOf(b.el) === null || colOf(b.el)!.hidden || getComputedStyle(colOf(b.el)!).display === 'none').toBe(true)
    expect(lis(b.el).length).toBe(0)
  })

  it('T-24 a workspace file’s overview asks for the file’s history (target.file)', async () => {
    const h = fakeHistory()
    const s = await page({ files: [{ path: 'pets.yaml', source: petsInput(3) }] } as never)
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    // the target names the file by its id (D-10: as `EntryActionContext.address` does; here the base name `pets`)
    const id = s.info!.files![0]!.id
    v.navigate({ file: id })
    await until(() => h.calls.list.some((c) => c.target.kind === 'overview' && c.target.file === id))
  })
})

describe('T-25 history-only column (D-20, Q-06)', () => {
  it('T-25 examples "block" with an entry open: the column shows History with a plain header; the examples stay in the lines', async () => {
    const h = fakeHistory()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, examples: 'block' })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!colOf(el) && lis(el).length === 3)
    expect(el.querySelector(TABLIST)).toBeNull()
    expect(el.querySelector('.av-expane .lb-xs-hd')!.textContent!.trim()).toMatch(/^History/)
    expect(colOf(el)!.querySelector('.lb-ex-i')).toBeNull()
    // the lines draw their examples in their own example column (`lb-xcol`), not as the block's items
    expect(el.querySelector('.av-lines .lb-xcol')).not.toBeNull()
  })
})

describe('T-26 keys and actions (D-25)', () => {
  it('T-26 → from Links selects History; ↓ moves between main buttons (roving); Enter is View; the Diff icon is the next stop; Enter on it is Diff; ↓ on it goes to the next row', async () => {
    const h = fakeHistory()
    const { el, ctl } = await blockOn(h, { showLinks: true })
    await until(() => tabs(el).length === 3)
    const links = tabNamed(el, 'Links')!
    links.click()
    links.focus()
    links.dispatchEvent(key('ArrowRight'))
    const hist = tabNamed(el, 'History')!
    expect(document.activeElement).toBe(hist)
    expect(hist.getAttribute('aria-selected')).toBe('true')
    await until(() => lis(el).length === 3)

    // the list's one Tab stop is the first row's main button
    const stops = () => [...el.querySelectorAll<HTMLElement>('ol.av-hs-list button')].filter((b) => b.tabIndex === 0)
    expect(stops()).toEqual([main(lis(el)[0]!)])
    main(lis(el)[0]!).focus()
    main(lis(el)[0]!).dispatchEvent(key('ArrowDown'))
    expect(document.activeElement).toBe(main(lis(el)[1]!))
    // roving: the row's main button and its Diff icon are the stops, the others are -1
    expect(stops()).toEqual([main(lis(el)[1]!), diffBtn(lis(el)[1]!)])
    main(lis(el)[1]!).dispatchEvent(key('Enter'))
    await until(() => histOf(ctl)?.version === 'v2' && histOf(ctl)!.mode === 'view')

    // back to that row; the next Tab stop is its Diff icon; Enter opens {from}
    const row = () => lis(el)[1]!
    main(row()).focus()
    expect(stops().map((b) => b.className.includes('av-hs-diff'))).toEqual([false, true])
    const icon = diffBtn(row())!
    icon.focus()
    icon.dispatchEvent(key('Enter'))
    await until(() => histOf(ctl)?.from === 'v2' && histOf(ctl)!.mode === 'diff')
    // the Tab after the icon leaves the list: no other button in it is a stop but this row's
    expect(stops().every((b) => row().contains(b))).toBe(true)
    expect(buttonNamed(el, 'Load more')).toBeUndefined()

    // ↓ on the icon focuses the next row's main button
    diffBtn(row())!.focus()
    diffBtn(row())!.dispatchEvent(key('ArrowDown'))
    expect(document.activeElement).toBe(main(lis(el)[2]!))
    // ↑ on a main button goes back
    main(lis(el)[2]!).dispatchEvent(key('ArrowUp'))
    expect(document.activeElement).toBe(main(lis(el)[1]!))
  })

  it('T-26 Space on the main button is View too', async () => {
    const h = fakeHistory()
    const { el, ctl } = await blockOn(h)
    await until(() => lis(el).length === 3)
    main(lis(el)[2]!).focus()
    main(lis(el)[2]!).dispatchEvent(key(' '))
    await until(() => histOf(ctl)?.version === 'v1')
  })
})

describe('T-27 load more', () => {
  it('T-27 a click while slow: aria-busy and "Loading…"; rows appended; no Load more (and no footer text) at the end', async () => {
    const h = fakeHistory({ versions: manyVersions(70) })
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await openTab(el, 30)
    h.gate.list = deferred()
    buttonNamed(el, 'Load more')!.click()
    await until(() => el.querySelector('button[aria-busy="true"]') !== null)
    expect(el.querySelector('button[aria-busy="true"]')!.textContent).toContain('Loading…')
    expect(lis(el).length).toBe(30)
    h.gate.list.resolve()
    h.gate.list = undefined
    await until(() => lis(el).length === 60)
    expect(labelOf(lis(el)[59]!)).toBe('v11.0.0')
    buttonNamed(el, 'Load more')!.click()
    await until(() => lis(el).length === 70)
    expect(buttonNamed(el, 'Load more')).toBeUndefined()
    expect(el.textContent).not.toContain('End of history')
    expect(el.querySelector('ol.av-hs-list')!.nextElementSibling).toBeNull()
  })
})

describe('verify F-01: History updates leave the Examples tab alone', () => {
  it('F-01 a focused control in the Examples tab keeps its focus (and stays in the DOM) when the history list arrives', async () => {
    const h = fakeHistory({ versions: manyVersions(40) })
    h.gate.list = deferred()
    const { el } = await blockOn(h)
    await until(() => !!el.querySelector('.lb-xbar button') && !!tabNamed(el, 'History'))
    expect(tabNamed(el, 'Examples')!.getAttribute('aria-selected')).toBe('true')
    const btn = el.querySelector<HTMLButtonElement>('.lb-xbar button')!
    btn.focus()
    expect(document.activeElement).toBe(btn)
    h.gate.list.resolve()
    await until(() => tabNamed(el, 'History')!.textContent!.includes('30+'))
    expect(btn.isConnected).toBe(true)
    expect(document.activeElement).toBe(btn)
    // a page appended: still in place
    h.gate.list = undefined
    ;(el.querySelector('button.av-hs-more') as HTMLButtonElement).click()
    await until(() => tabNamed(el, 'History')!.textContent!.includes('40'))
    expect(btn.isConnected).toBe(true)
    expect(document.activeElement).toBe(btn)
  })
})
