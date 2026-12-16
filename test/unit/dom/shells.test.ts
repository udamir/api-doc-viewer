// The shells and components on a session (page mode): the main viewer's layout axes and a shared session, the embed
// by pointer per format, the standalone sidebar and examples block, and the custom element's attributes.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { JSON_SCHEMA } from '../../../docs/.vitepress/examples/jsonschema-example'
import { createEmbed, type Embed } from '../../../src/dom/embed'
import { ApiViewerElement, defineApiViewer } from '../../../src/dom/element'
import { createExamples } from '../../../src/dom/examples'
import { createSidebar } from '../../../src/dom/sidebar'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import type { ExampleItem } from '../../../src/lines/examples'
import { writeStyle } from '../../../src/lines/style'
import { createSession, type Session } from '../../../src/session/session'
import { compared } from '../../helpers/word-diff-session'

const ex = (id: string) => [...EXAMPLES, ...JSON_SCHEMA].find((e) => e.id === id)!
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const host = () => {
  const el = document.createElement('div')
  el.style.height = '600px'
  document.body.append(el)
  return el
}
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const page = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const viewerOn = (el: HTMLElement, o: Parameters<typeof createViewer>[1]) => {
  const v = createViewer(el, { routing: 'none', ...o })
  cleanups.push(() => v.destroy())
  const ready = new Promise<void>((r) => v.on('ready', () => r()))
  return Object.assign(v, { ready })
}
const embedOn = (el: HTMLElement, o: Parameters<typeof createEmbed>[1]) => {
  const e = createEmbed(el, o)
  cleanups.push(() => e.destroy())
  return e
}

describe('main shell: layout axes', () => {
  const axes: [boolean, 'single' | 'stacked', 'style' | 'panel'][] = []
  for (const sidebar of [true, false])
    for (const pane of ['single', 'stacked'] as const) for (const x of ['style', 'panel'] as const) axes.push([sidebar, pane, x])

  it.each(axes)('sidebar %s, pane %s, examples %s', async (sidebar, pane, examples) => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const v = viewerOn(el, { session: s, hideSidebar: !sidebar, pane, examples })
    await v.ready
    expect(el.classList.contains('av-stacked')).toBe(pane === 'stacked')
    expect(el.classList.contains('av-sidebar-off')).toBe(pane === 'single' && !sidebar)
    expect(el.classList.contains('av-sidebar-on')).toBe(pane === 'stacked' && sidebar)
    // the column beside the entry: single pane only (stacked: a column in each open entry, the stack's); a sidebar is
    // the viewer's default where the style says nothing
    expect(el.classList.contains('av-ex-panel')).toBe(pane === 'single')
    expect(!!el.querySelector('.av-expane')).toBe(pane === 'single')
    // the outline is always in the DOM (hidden by the axis), once
    expect(el.querySelectorAll('aside.av-outline').length).toBe(1)
    if (pane === 'stacked') await until(() => !!el.querySelector('.av-stack-list .av-stk-h'))
    else expect(el.querySelector('.av-ov h1')?.textContent).toContain('Pet')
  })

  it('the examples sidebar is hidden on the overview and shown with an entry', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const v = viewerOn(el, { session: s, examples: 'sidebar' })
    await v.ready
    const pane = () => el.querySelector<HTMLElement>('.av-expane')!
    expect(pane().hidden).toBe(true)
    v.navigate({ entry: 'POST /pets' })
    await until(() => !!el.querySelector('.av-expane .lb-ex-i'))
    expect(pane().hidden).toBe(false)
    v.navigate({ entry: undefined })
    await until(() => pane().hidden === true)
  })

  it('switches the axes in place', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const v = viewerOn(el, { session: s })
    await until(() => !!v.stats().format)
    v.setPane('stacked')
    await until(() => !!el.querySelector('.av-stk-h'))
    v.setSidebar(true)
    expect(el.classList.contains('av-sidebar-on')).toBe(true)
    v.setExamples('panel')
    expect(el.querySelector('.av-expane')).toBeNull()
    v.setPane('single')
    v.navigate({ entry: 'POST /pets' })
    await until(() => !!el.querySelector('.av-expane .lb-ex-i'))
    v.setExamples('block')
    expect(el.querySelector('.av-expane')).toBeNull()
    // an earlier 'inline' is read as 'block'
    v.setExamples('inline' as never)
    expect(el.querySelector('.av-expane')).toBeNull()
  })

  it('the examples column in documentation and in a comparison (both sides paired); block and tab are in the lines', async () => {
    const e = ex('openapi')
    const s = await page({ before: await e.before!(), after: await e.after() })
    const el = host()
    const v = viewerOn(el, { session: s, examples: 'panel' })
    await until(() => !!v.stats().format)
    v.navigate({ entry: 'POST /pets' })
    await until(() => !!el.querySelector('.av-lines .lb-pane > [data-k]'))
    // a comparison: the column, its examples paired; none in the lines
    await until(() => !!el.querySelector('.av-expane .lb-ex-i'))
    expect(el.classList.contains('av-ex-panel')).toBe(true)
    expect(el.querySelector('.av-lines .lb-pane .lb-rex')).toBeNull()
    // the after version's documentation: the column beside the entry
    v.navigate({ mode: 'after' })
    await until(() => !!el.querySelector('.av-expane .lb-ex-i'))
    expect(el.classList.contains('av-ex-panel')).toBe(true)
    // a block beside each section: no column
    v.setExamples('block')
    expect(el.querySelector('.av-expane')).toBeNull()
    await until(() => !!el.querySelector('.av-lines .lb-xcol, .av-lines .lb-xb'))
  })

  it('the stacked pane: a column in each open entry with examples, none beside the stack (axis or style)', async () => {
    const s = await page(await ex('docs-openapi').after())
    const el = host()
    const v = viewerOn(el, { session: s, pane: 'stacked', examples: 'panel' })
    await v.ready
    await until(() => !!el.querySelector('.av-stk-h'))
    expect(el.querySelector('.av-expane')).toBeNull()
    v.navigate({ entry: 'POST /pets' })
    await until(() => !!el.querySelector('.av-stk-b .lb-pane > [data-k]'))
    // documentation: the examples are in the entry's column, not in its lines
    await until(() => !!el.querySelector('[data-id="POST /pets"] .av-stk-ex .lb-ex-i'), 3000)
    expect(el.querySelector('.av-stk-b .lb-pane .lb-ex, .av-stk-b .lb-pane [data-k].rex')).toBeNull()
    // the sidebar's look: its Examples heading, the section at the reading line marked
    expect(el.querySelector('[data-id="POST /pets"] .av-stk-ex .lb-xs-hd > span')!.textContent).toBe('Examples')
    expect(el.querySelector('[data-id="POST /pets"] .lb-ex-i.lb-ex-on .lb-xs-t')!.textContent).toBe('Request')
    expect(el.querySelector('.av-stk-w:has([data-id="POST /pets"])')!.classList.contains('av-stk-x')).toBe(true)
    // the style's examples panel with the axis 'style': the same columns in the stacked pane
    const { writeStyle } = await import('../../../src/lines/style')
    // the axis 'style': the style's examples, a sidebar where it says nothing (the viewer's default)
    writeStyle({ examples: 'block' })
    v.setExamples('style')
    expect(el.querySelector('.av-stk-ex')).toBeNull()
    writeStyle({ examples: 'panel' as never })
    await until(() => !!el.querySelector('.av-stk-ex .lb-ex-i'), 3000)
    writeStyle({ examples: 'tab' })
    expect(el.querySelector('.av-stk-ex')).toBeNull()
    writeStyle({ examples: undefined })
    await until(() => !!el.querySelector('.av-stk-ex .lb-ex-i'), 3000)
  })

  it("the stacked pane's column: the lines show one response at a time, the column follows them (no switch of its own)", async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const v = viewerOn(el, { session: s, pane: 'stacked', examples: 'panel' })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    const entry = () => el.querySelector('.av-stk-w:has([data-id="GET /pets"])')
    await until(() => !!entry()?.querySelector('.av-stk-ex .lb-ex-i'), 3000)
    // two responses with examples, the lines' switch (200 | Any other status): the column has none
    const stack = (
      el.querySelector('.av-stk') as unknown as { __stack: { views: Map<string, { responses(): { list: boolean } | undefined }> } }
    ).__stack
    expect(stack.views.get('GET /pets')!.responses()!.list).toBe(false)
    expect(entry()!.querySelector('.av-stk-ex [data-act="ex-resp"]')).toBeNull()
    expect(entry()!.querySelector('.av-stk-ex .lb-xs-hd > span')!.textContent).toBe('Examples')
    v.destroy()
  })

  it('two viewers share one session; a shared session outlives them', async () => {
    const s = await page(await ex('openapi').after())
    const a = viewerOn(host(), { session: s })
    const b = viewerOn(host(), { session: s, pane: 'stacked' })
    await Promise.all([a.ready, b.ready])
    expect(a.session).toBe(b.session)
    a.destroy()
    b.destroy()
    expect(s.state).toBe('ready')
  })

  it('its own session goes with it', async () => {
    const el = host()
    const v: Viewer = createViewer(el, { routing: 'none', worker: false, source: await ex('openapi').after() })
    await until(() => !!v.stats().format)
    const s = v.session
    v.destroy()
    expect(s.state).toBe('destroyed')
  })

  it('setSource on a shared session reloads every shell on it', async () => {
    const s = await page(await ex('openapi').after())
    const a = viewerOn(host(), { session: s })
    const eh = host()
    embedOn(eh, { session: s, pointer: '' })
    await until(() => a.stats().format === 'openapi')
    await a.setSource(await ex('graphql').after())
    await until(() => a.stats().format === 'graphapi')
    await until(() => !!eh.querySelector('.av-stk-h') && /books/.test(eh.textContent ?? ''))
  })
})

describe("main shell: state for a host's bars", () => {
  const diffSession = async () => {
    const e = ex('openapi')
    return page({ before: await e.before!(), after: await e.after(), labels: ['v1', 'v2'] })
  }

  it('the changes bar above an open entry: counters filter, the layout switch, previous / next; hidden with changesBar false', async () => {
    const el = host()
    const v = viewerOn(el, { session: await diffSession() })
    await v.ready
    v.navigate({ entry: 'POST /pets' })
    await until(() => !!el.querySelector('.av-entry-head .av-cb .av-cb-cnt') && !!el.querySelector('.av-lines .lb-pane > [data-k]'))
    const bar = el.querySelector<HTMLElement>('.av-entry-head .av-cb')!
    // a counter: that type only (the viewer's filters), again: every type
    const first = bar.querySelector<HTMLElement>('.av-cb-cnt')!
    const type = first.dataset.type!
    first.click()
    expect(v.state().filters).toEqual([type])
    bar.querySelector<HTMLElement>(`.av-cb-cnt[data-type="${type}"]`)!.click()
    expect(v.state().filters.length).toBe(6)
    // the layout switch
    bar.querySelector<HTMLElement>('.av-cb-lay[data-layout="inline"]')!.click()
    expect(v.state().layout).toBe('inline')
    expect(el.querySelector('.av-cb-lay[data-layout="inline"]')!.getAttribute('aria-pressed')).toBe('true')
    // next change: the position
    await until(() => (el.querySelector('.av-cb-pos')?.textContent ?? '').startsWith('– / '))
    el.querySelector<HTMLElement>('.av-cb-step[data-dir="1"]')!.click()
    expect(v.stats().change?.position).toBe(1)
    expect(el.querySelector('.av-cb-pos')!.textContent).toBe(`1 / ${v.stats().change!.total}`)
    // hidden: no bar, the lines start under the title; shown again
    expect(v.state().changesBar).toBe(true)
    v.setChangesBar(false)
    expect(v.state().changesBar).toBe(false)
    expect(el.querySelector('.av-entry-head')!.innerHTML).toBe('')
    v.setChangesBar(true)
    expect(el.querySelector('.av-entry-head .av-cb-cnt')).not.toBeNull()
    const off = viewerOn(host(), { session: v.session, hideChangesBar: true })
    await off.ready
    off.navigate({ entry: 'POST /pets', mode: 'diff' })
    await until(() => !!off.session && off.state().entry === 'POST /pets')
    expect(document.querySelectorAll('.av-entry-head .av-cb').length).toBe(1)
  })

  it('draws no toolbar and no status bar', async () => {
    const el = host()
    const v = viewerOn(el, { session: await diffSession() })
    await v.ready
    for (const sel of ['.av-toolbar', '.av-statusbar', '.av-stats', '.av-keys', '.av-style', '.avsb', '.av-chip'])
      expect(el.querySelector(sel)).toBeNull()
    expect(el.firstElementChild?.classList.contains('av-body')).toBe(true)
  })

  it('info: title, version, format, modes with the version labels, counts per change type', async () => {
    const el = host()
    const v = viewerOn(el, { session: await diffSession() })
    expect(v.info()).toBeUndefined()
    await v.ready
    const i = v.info()!
    expect(i.format).toBe('openapi')
    expect(i.title).toMatch(/Pet/)
    expect(i.diff).toBe(true)
    expect(i.labels).toEqual(['v1', 'v2'])
    expect(i.modes).toEqual([
      { mode: 'diff', label: 'Changes' },
      { mode: 'before', label: 'v1' },
      { mode: 'after', label: 'v2' },
    ])
    const t = v.session.info!.summary!.totalsDeduped
    expect(Object.keys(i.counts!)).toEqual(['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'])
    expect(Object.values(i.counts!)).toEqual([...t])
    const doc = viewerOn(host(), { session: await page(await ex('openapi').after()) })
    await doc.ready
    expect(doc.info()).toMatchObject({ diff: false, modes: [{ mode: 'after' }] })
    expect(doc.info()!.counts).toBeUndefined()
  })

  it("version labels come with the source (the host's labels, else before / after), never the document's version", async () => {
    const e = ex('openapi')
    const text = (x: Element | null | undefined) => (x?.textContent ?? '').replace(/\s+/g, ' ').trim()
    // the document versions are 1.4.0 and 2.0.0: they are no label
    const side = (el: HTMLElement) => text(el.querySelector('.av-outline .av-o-ovw'))
    const head = (el: HTMLElement) => text(el.querySelector('.av-ovt-head .av-ov-sub'))
    const el = host()
    const v = viewerOn(el, { session: await page({ before: await e.before!(), after: await e.after() }) })
    await v.ready
    expect(v.info()!.labels).toEqual(['before', 'after'])
    expect(v.info()!.modes.map((m) => m.label)).toEqual(['Changes', 'before', 'after'])
    await until(() => head(el) !== '')
    expect(head(el)).toBe('before → after')
    expect(side(el)).toBe('Overview') // the sidebar shows no version
    for (const t of [side(el), text(el.querySelector('.av-ovt-head h1'))]) expect(t).not.toMatch(/1\.4\.0|2\.0\.0/)
    v.navigate({ mode: 'before' })
    await until(() => head(el) === 'before')
    expect(side(el)).toBe('Overview')
    // labels given by the host (a commit, a branch)
    const el2 = host()
    const v2 = viewerOn(el2, { session: await page({ before: await e.before!(), after: await e.after(), labels: ['abc1234', 'main'] }) })
    await v2.ready
    expect(v2.info()!.modes.map((m) => m.label)).toEqual(['Changes', 'abc1234', 'main'])
    await until(() => head(el2) !== '')
    expect(head(el2)).toBe('abc1234 → main')
    expect(side(el2)).not.toMatch(/abc1234|main/)
    // the document entry's stack: its title with the label
    v2.navigate({ entry: 'document' })
    await until(() => !!el2.querySelector('.av-stk-title'))
    expect(text(el2.querySelector('.av-stk-title .av-stk-ver'))).toBe('abc1234 → main')
    // stacked: no document bar; its first part (Info) reads the label
    v2.setPane('stacked')
    await until(() => !!el2.querySelector('.av-stackpane .av-stk-i[data-id^="document#"]'))
    expect(el2.querySelector('.av-stackpane .av-stk-i[data-id="document"]')).toBeNull()
    expect(text(el2.querySelector('.av-stackpane .av-stk-i[data-id^="document#"] .av-stk-sub'))).toBe('abc1234 → main')
    // one document: no version label at all
    const el3 = host()
    const v3 = viewerOn(el3, { session: await page(await e.after()) })
    await v3.ready
    await until(() => !!el3.querySelector('.av-ovt-head h1'))
    expect(el3.querySelector('.av-ovt-head .av-ov-sub')).toBeNull()
    expect(side(el3)).not.toMatch(/2\.0\.0/)
    v3.navigate({ entry: 'document' })
    await until(() => !!el3.querySelector('.av-stk-title'))
    expect(el3.querySelector('.av-stk-title .av-stk-ver')).toBeNull()
  })

  it('stackMaxWidth: the stacked pane and a document stack centred within it; setStackMaxWidth', async () => {
    const el = host()
    const v = viewerOn(el, { session: await page(await ex('openapi').after()), pane: 'stacked', stackMaxWidth: 960 })
    await v.ready
    const max = (sel: string) => el.querySelector<HTMLElement>(`${sel} .av-stk`)?.style.getPropertyValue('--av-stack-max')
    await until(() => max('.av-stackpane') === '960px')
    v.setStackMaxWidth('72rem')
    expect(max('.av-stackpane')).toBe('72rem')
    // a stack made again (another mode, the single pane's document entry) keeps it
    v.setPane('single')
    v.navigate({ entry: 'document' })
    await until(() => max('.av-lines') === '72rem')
    v.setStackMaxWidth(undefined)
    expect(max('.av-lines')).toBe('')
  })

  it('state and the state event follow navigation and every setter', async () => {
    const el = host()
    const v = viewerOn(el, { session: await diffSession(), theme: 'light' })
    const seen: ReturnType<Viewer['state']>[] = []
    v.on('state', (st) => seen.push(st))
    await v.ready
    expect(v.state()).toMatchObject({
      mode: 'diff',
      entry: undefined,
      pane: 'single',
      layout: 'side-by-side',
      showUnchanged: false,
      theme: 'light',
      appliedTheme: 'light',
    })
    expect(seen.length).toBeGreaterThan(0)
    v.navigate({ mode: 'before' })
    expect(seen.at(-1)!.mode).toBe('before')
    v.navigate({ mode: 'diff', entry: 'GET /pets' })
    expect(seen.at(-1)).toMatchObject({ mode: 'diff', entry: 'GET /pets' })
    v.setLayout('inline')
    expect(seen.at(-1)!.layout).toBe('inline')
    expect(el.classList.contains('av-inline')).toBe(true)
    v.setFilters(['risky', 'breaking'])
    expect(seen.at(-1)!.filters).toEqual(['breaking', 'risky'])
    v.setShowUnchanged(true)
    expect(seen.at(-1)!.showUnchanged).toBe(true)
    v.setTheme('dark')
    expect(seen.at(-1)).toMatchObject({ theme: 'dark', appliedTheme: 'dark' })
    v.setPane('stacked')
    expect(seen.at(-1)!.pane).toBe('stacked')
    v.setSidebar(false)
    expect(seen.at(-1)!.sidebar).toBe(false)
    v.setExamples('panel')
    expect(seen.at(-1)!.examples).toBe('panel')
    // a copy: changing it changes nothing
    const st = v.state()
    st.filters.push('deprecated')
    expect(v.state().filters).toEqual(['breaking', 'risky'])
  })

  it('stats: the change n / p stopped at, in the stats event', async () => {
    const el = host()
    const v = viewerOn(el, { session: await diffSession() })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => v.stats().rows > 0)
    const got: ReturnType<Viewer['stats']>[] = []
    v.on('stats', (s) => got.push(s))
    v.nextChange(1)
    expect(got.at(-1)!.change).toMatchObject({ position: expect.any(Number), total: expect.any(Number) })
    expect(v.stats().change).toEqual(got.at(-1)!.change)
  })

  it('keys: e / n in the entry pane, none with disableKeys', async () => {
    for (const keys of [true, false]) {
      const el = host()
      const v = viewerOn(el, { session: await diffSession(), disableKeys: !keys })
      await v.ready
      v.navigate({ entry: 'GET /pets' })
      await until(() => v.stats().rows > 0)
      const lines = el.querySelector<HTMLElement>('.av-lines')!
      lines.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', bubbles: true }))
      expect(v.stats().change !== undefined).toBe(keys)
      const ev = new KeyboardEvent('keydown', { key: '/', bubbles: true, cancelable: true })
      lines.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(keys)
    }
  })
})

describe('embed by pointer', () => {
  const cases: [string, string, string][] = [
    ['openapi', '#/paths/~1pets/get', 'entry'],
    ['openapi', '#/components/schemas/Pet/properties/category', 'node'],
    ['asyncapi', '#/components/messages/UserSignedUp', 'entry'],
    ['graphql', '#/components/objects/Book/methods/author', 'node'],
    ['proto', '#/services/shop.v1.Shop/methods/GetOrder', 'entry'],
    ['proto', '#/components/messages/shop.v1.Order/properties/items', 'node'],
    [JSON_SCHEMA[0]!.id, '#/$defs/Order', 'entry'],
  ]
  it.each(cases)('%s %s: lines only (%s)', async (id, pointer, kind) => {
    const s = await page(await ex(id).after())
    const el = host()
    const e = embedOn(el, { session: s, pointer })
    await until(() => !!el.querySelector('.av-embed-in .lb-pane > [data-k]'))
    expect(e.resolution?.kind).toBe(kind)
    expect(el.classList.contains('av-embed')).toBe(true)
    // no chrome
    for (const sel of ['.av-toolbar', '.av-outline', '.av-entry-head', '.av-statusbar']) expect(el.querySelector(sel)).toBeNull()
  })

  it('the whole document stacked, a missing pointer, setPointer', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const e: Embed = embedOn(el, { session: s, pointer: '#' })
    await until(() => !!el.querySelector('.av-stk-h'))
    expect(e.resolution?.kind).toBe('document')
    const errors: string[] = []
    e.on('error', (x) => errors.push(x.kind))
    await e.setPointer('#/nothing/here')
    expect(el.querySelector('.av-embed-msg')?.textContent).toContain('/nothing/here')
    expect(errors).toEqual(['missing'])
    await e.setPointer('#/components/schemas/Pet')
    await until(() => !!el.querySelector('.lb-pane > [data-k]'))
  })

  it('examples panel: the whole document’s columns fixed in their entries; one operation’s panel follows its response switch', async () => {
    const s = await page(await ex('docs-openapi').after())
    const el = host()
    embedOn(el, { session: s, pointer: '#', examples: 'panel', expand: 'all' })
    await until(() => !!el.querySelector('.av-stk-h'))
    const stack = (el.querySelector('.av-stk') as unknown as { __stack: { opts: { stickyExamples?: boolean } } }).__stack
    expect(stack.opts.stickyExamples).toBe(false)
    // the viewer's stacked pane keeps its sticky columns
    const vh = host()
    const v = viewerOn(vh, { session: s, pane: 'stacked', examples: 'panel' })
    await v.ready
    await until(() => !!vh.querySelector('.av-stk'))
    expect(
      (vh.querySelector('.av-stk') as unknown as { __stack: { opts: { stickyExamples?: boolean } } }).__stack.opts.stickyExamples,
    ).toBeUndefined()
    // one operation: the panel beside it shows the response its lines show
    const oh = host()
    embedOn(oh, { session: s, pointer: '#/paths/~1pets/post', examples: 'panel' })
    await until(() => !!oh.querySelector('.av-expane .lb-ex-i') && !!oh.querySelector('.lb-pane [data-act="pick"]'))
    const picks = [...oh.querySelectorAll<HTMLElement>('.lb-pane [data-act="pick"]')]
    const shown = () => oh.querySelector('.av-expane [data-act="ex-resp"][aria-selected="true"]')?.textContent
    const sel = picks.find((b) => b.getAttribute('aria-selected') === 'true')!
    expect(shown() ?? sel.textContent).toBe(sel.textContent)
  })

  it("the scrollbar: the page-wide style, else each shell's default (viewer preview, embed standard); an option wins", async () => {
    const s = await page(await ex('openapi').after())
    const vh = host()
    const v = viewerOn(vh, { session: s })
    await v.ready
    v.navigate({ entry: s.outline('after')!.groups[s.outline('after')!.groupings[0]!]![0]!.entries[0]! })
    const eh = host()
    embedOn(eh, { session: s, pointer: '#/paths/~1pets/get' })
    const fixed = host()
    embedOn(fixed, { session: s, pointer: '#/paths/~1pets/get', scroll: 'preview' })
    await until(
      () => !!eh.querySelector('.lb-mm') && !!fixed.querySelector('.lb-mm') && !!vh.querySelector('.av-lines-in .lb-mm, .av-stk .lb-mm'),
    )
    const mode = (el: HTMLElement) =>
      el.querySelector('.av-lines-in .lb-mm, .av-stk .lb-mm, .av-embed-in .lb-mm')!.classList.contains('lb-mm-preview')
        ? 'preview'
        : 'standard'
    expect([mode(vh), mode(eh), mode(fixed)]).toEqual(['preview', 'standard', 'preview'])
    expect(v.state().scroll).toBe('preview')
    const states: string[] = []
    v.on('state', (st) => states.push(st.scroll))
    writeStyle({ scroll: 'standard' })
    expect([mode(vh), mode(eh), mode(fixed)]).toEqual(['standard', 'standard', 'preview'])
    expect(states.at(-1)).toBe('standard')
    writeStyle({ scroll: 'preview' })
    expect([mode(vh), mode(eh), mode(fixed)]).toEqual(['preview', 'preview', 'preview'])
    writeStyle({ scroll: undefined })
    expect([mode(vh), mode(eh), mode(fixed)]).toEqual(['preview', 'standard', 'preview'])
    localStorage.clear()
  })

  it("height: 'auto' by default (as tall as its lines up to maxHeight), 'fill' on request", async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    el.style.height = ''
    embedOn(el, { session: s, pointer: '#/paths/~1pets/get', maxHeight: 400 })
    await until(() => !!el.querySelector('.av-embed-in .lb-pane > [data-k]'))
    expect(el.classList.contains('av-embed-auto')).toBe(true)
    const sc = el.querySelector<HTMLElement>('.av-embed-in .lb-sc')!
    expect(sc.classList.contains('lb-sc-auto')).toBe(true)
    expect(sc.style.maxHeight).toBe('400px')
    const doc = host()
    embedOn(doc, { session: s, pointer: '#', maxHeight: '50vh' })
    await until(() => !!doc.querySelector('.av-stk-h'))
    expect(doc.querySelector<HTMLElement>('.av-stk > .lb-sc')!.style.maxHeight).toBe('50vh')
    const fill = host()
    embedOn(fill, { session: s, pointer: '#/paths/~1pets/get', height: 'fill' })
    await until(() => !!fill.querySelector('.av-embed-in .lb-pane > [data-k]'))
    expect(fill.classList.contains('av-embed-auto')).toBe(false)
    expect(fill.querySelector('.av-embed-in .lb-sc')!.classList.contains('lb-sc-auto')).toBe(false)
  })

  it('setSize: the height changes in place; the lines stay and the session is not asked again', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    el.style.height = ''
    const e = embedOn(el, { session: s, pointer: '#/paths/~1pets/get', maxHeight: 400 })
    await until(() => !!el.querySelector('.av-embed-in .lb-pane > [data-k]'))
    const sc = el.querySelector<HTMLElement>('.av-embed-in .lb-sc')!
    const pane = el.querySelector('.av-embed-in .lb-pane')!
    let asked = 0
    const lines = s.lines.bind(s)
    s.lines = ((...a: Parameters<typeof s.lines>) => {
      asked++
      return lines(...a)
    }) as typeof s.lines
    e.setSize({ maxHeight: '20rem' })
    expect(sc.style.maxHeight).toBe('20rem')
    e.setSize({ height: 'fill' })
    expect(el.classList.contains('av-embed-auto')).toBe(false)
    expect(sc.classList.contains('lb-sc-auto')).toBe(false)
    expect(sc.style.maxHeight).toBe('')
    e.setSize({ height: 'auto' })
    expect(el.classList.contains('av-embed-auto')).toBe(true)
    expect(sc.style.maxHeight).toBe('20rem')
    // the same lines view: nothing drawn again from the session
    expect(el.querySelector('.av-embed-in .lb-sc')).toBe(sc)
    expect(el.querySelector('.av-embed-in .lb-pane')).toBe(pane)
    expect(asked).toBe(0)
    // the whole document's stack follows too
    const doc = host()
    const d = embedOn(doc, { session: s, pointer: '#', maxHeight: '50vh' })
    await until(() => !!doc.querySelector('.av-stk-h'))
    d.setSize({ maxHeight: 300 })
    expect(doc.querySelector<HTMLElement>('.av-stk > .lb-sc')!.style.maxHeight).toBe('300px')
    d.setSize({ height: 'fill' })
    expect(doc.querySelector('.av-stk')!.classList.contains('av-stk-auto')).toBe(false)
  })

  it('diff mode: a removed operation resolves in the before version', async () => {
    const e = ex('openapi')
    const s = await page({ before: await e.before!(), after: await e.after() })
    const removed = [...s.outline('before')!.entries.values()].find((x) => !s.outline('after')!.entries.has(x.id))
    expect(removed).toBeTruthy()
    const el = host()
    const em = embedOn(el, { session: s, pointer: `#${removed!.pointer}` })
    await until(() => !!em.resolution)
    expect(em.resolution).toMatchObject({ kind: 'entry', side: 'before' })
    expect(el.classList.contains('av-diff')).toBe(true)
  })

  it('a type name that is an entry is a link', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const e = embedOn(el, { session: s, pointer: '#/components/schemas/Pet' })
    await until(() => !!el.querySelector('.lb-pane > [data-k]'))
    const links: string[] = []
    e.on('link', (l) => links.push(l.pointer))
    const label = [...el.querySelectorAll<HTMLElement>('.lb-tk-l')].find((x) => x.textContent === 'Category')
    expect(label).toBeTruthy()
    label!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    expect(label!.classList.contains('av-link')).toBe(true)
    label!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(links).toEqual(['#/components/schemas/Category'])
    // the entry drawn is no link to itself
    const own = [...el.querySelectorAll<HTMLElement>('.lb-tk-l')].find((x) => x.textContent === 'Pet')
    if (own) {
      own.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(links.length).toBe(1)
    }
  })
})

describe('embed type links across a set', () => {
  it("a definition of another file, named after that file's stem where it is used, links to its entry in that file", async () => {
    const pet = { type: 'object', properties: { owner: { $ref: '#/components/schemas/Owner' } } }
    const a = {
      openapi: '3.0.3',
      info: { title: 'A', version: '1' },
      paths: {
        '/p': {
          get: {
            responses: {
              200: {
                description: 'ok',
                content: { 'application/json': { schema: { $ref: 'models/pet.store.yaml#/components/schemas/Pet' } } },
              },
            },
          },
        },
      },
    }
    const b = {
      openapi: '3.0.3',
      info: { title: 'B', version: '1' },
      paths: {},
      components: { schemas: { Pet: pet, Owner: { type: 'string' } } },
    }
    const files = [
      { path: 'specs/a.yaml', text: JSON.stringify(a), content: 'a1' },
      { path: 'specs/models/pet.store.yaml', text: JSON.stringify(b), content: 'b1' },
    ]
    const s = await page({ set: { files, roots: ['specs/a.yaml', 'specs/models/pet.store.yaml'] } })
    const el = host()
    const e = embedOn(el, { session: s, pointer: 'specs/a.yaml#/paths/~1p/get' })
    await until(() => !!el.querySelector('.lb-pane > [data-k]'))
    const links: string[] = []
    e.on('link', (l) => links.push(l.pointer))
    const label = [...el.querySelectorAll<HTMLElement>('.lb-tk-l, .lb-tk-t')].find((x) => x.textContent?.includes('pet.store.Pet'))
    expect(label).toBeTruthy()
    label!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(links).toEqual(['specs/models/pet.store.yaml#/components/schemas/Pet'])
  })
})

describe('standalone components', () => {
  it('a sidebar: folders and entries, search, select and filter events, reload', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const sb = createSidebar(el, { session: s })
    cleanups.push(() => sb.destroy())
    expect(el.classList.contains('av-root')).toBe(true)
    // documentation: the first level of folders starts open
    await until(() => el.querySelectorAll('.av-o-group').length > 0)
    expect(el.querySelector('.av-o-group')!.getAttribute('aria-expanded')).toBe('true')
    expect(el.querySelectorAll('.av-o-entry').length).toBeGreaterThan(0)
    const picked: (string | undefined)[] = []
    const filters: string[] = []
    sb.on('select', (e) => picked.push(e.entry))
    sb.on('filter', (f) => filters.push(f.query))
    el.querySelector<HTMLElement>('.av-o-entry')!.click()
    expect(picked.length).toBe(1)
    const search = el.querySelector<HTMLInputElement>('.av-search')!
    search.value = 'owners'
    search.dispatchEvent(new Event('input'))
    expect(filters).toEqual(['owners'])
    await until(() => [...el.querySelectorAll('.av-o-entry')].every((x) => /owner/i.test(`${x.textContent} ${(x as HTMLElement).title}`)))
    await s.load(await ex('graphql').after())
    search.value = 'books'
    search.dispatchEvent(new Event('input'))
    await until(() => [...el.querySelectorAll('.av-o-title')].some((x) => x.textContent === 'books'))
  })

  const item = (where: string, value: string): ExampleItem => ({ where, generated: false, parts: [{ label: '', value }] })
  it('an examples block: every response, or one (`picker` false: the one a host names); diff statuses', () => {
    const el = host()
    const b = createExamples(el, { items: [item('Request', '{"a":1}'), item('200 OK', '{"b":2}'), item('404 Not Found', '{"e":1}')] })
    cleanups.push(() => b.destroy())
    const titles = () => [...el.querySelectorAll('.lb-ex-i .lb-xs-t')].map((x) => x.textContent)
    // no selector of responses: every response's examples, each titled by its response
    expect(titles()).toEqual(['Request', '200 OK', '404 Not Found'])
    expect(el.querySelector('[data-act="ex-resp"]')).toBeNull()
    // one response at a time: the first, else the host's (the lines' chosen one); one without examples is named
    b.setOneResponse(true)
    expect(titles()).toEqual(['Request', '200 OK'])
    b.setResponse('404')
    expect(titles()).toEqual(['Request', '404 Not Found'])
    expect(b.response).toBe('404')
    b.setResponse('500')
    expect(el.querySelector('.lb-ex-none')!.textContent).toBe('500: no examples.')
    expect(el.querySelectorAll('.lb-ex-i').length).toBe(1)
    b.setResponse(undefined)
    b.setItems({ before: [item('Request', '{"a":1}'), item('404', '{}')], after: [item('Request', '{"a":2}'), item('201', '{}')] })
    const st = () =>
      [...el.querySelectorAll('.lb-ex-i')].map((x) => [...x.classList].find((c) => /^lb-ex-(changed|added|removed|unchanged)$/.test(c)))
    // in the order of the pairs: the removed 404 first
    expect(st()).toEqual(['lb-ex-changed', 'lb-ex-removed'])
    b.setResponse('201')
    expect(st()).toEqual(['lb-ex-changed', 'lb-ex-added'])
    b.setOneResponse(false)
    expect(st()).toEqual(['lb-ex-changed', 'lb-ex-removed', 'lb-ex-added'])
    // the changed example: the one Before | After | Diff of the control row (none of its own)
    expect(el.querySelectorAll('.lb-xbar .lb-xside [role="radio"]').length).toBe(3)
    expect(el.querySelectorAll('.lb-ex-changed [data-act="ex-side"]').length).toBe(0)
  })

  it('an examples block fed by a session', async () => {
    const s = await page(await ex('openapi').after())
    const el = host()
    const b = createExamples(el, { session: s })
    cleanups.push(() => b.destroy())
    await b.show('POST /pets')
    expect(el.querySelectorAll('.lb-ex-i').length).toBeGreaterThan(0)
    await b.show(undefined)
    expect(el.querySelector('.lb-ex-none')?.textContent).toContain('Open an entry')
  })
})

describe('<api-viewer>', () => {
  defineApiViewer()
  const make = (attrs: Record<string, string>) => {
    const el = document.createElement('api-viewer') as ApiViewerElement
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    return el
  }

  it('observes every attribute the shells take', () => {
    for (const a of [
      'src',
      'before',
      'after',
      'pointer',
      'mode',
      'layout',
      'theme',
      'filters',
      'pane',
      'hide-sidebar',
      'examples',
      'show-schemas',
      'expand',
      'routing',
      'worker',
      'show-unchanged',
      'disable-keys',
      'scroll',
      'scroll-width',
      'scroll-zoom',
      'scroll-zoom-controls',
      'height',
      'max-height',
      'sidebar-width',
      'stack-max-width',
      'hide-changes-bar',
      'example-format',
    ])
      expect(ApiViewerElement.observedAttributes).toContain(a)
  })

  it('example-format: the mode of the JSON | YAML toggle (an unknown value is ignored), changed in place', async () => {
    const s = await page(await ex('openapi-examples').after())
    const el = make({ pointer: '#/paths/~1pets/post', 'example-format': 'yaml' })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    const body = () => el.querySelector('.av-embed-in .lb-xd')?.textContent ?? ''
    await until(() => body().includes('name: Rex'))
    expect(el.querySelector('.lb-xfmt')).toBeNull()
    el.setAttribute('example-format', 'json-yaml')
    await until(() => !!el.querySelector('.av-embed-in .lb-xfmt') && body().includes('"name": "Rex"'))
    el.setAttribute('example-format', 'yaml')
    await until(() => body().includes('name: Rex'))
    el.setAttribute('example-format', 'toml')
    await until(() => !!el.querySelector('.av-embed-in .lb-xfmt') && body().includes('"name": "Rex"'))
  })

  it('hide-changes-bar: the main shell with or without its changes bar, changed in place', async () => {
    const s = await page(await ex('openapi').after())
    const el = make({ 'hide-changes-bar': '' })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer)
    expect(el.viewer!.state().changesBar).toBe(false)
    const v = el.viewer
    el.removeAttribute('hide-changes-bar')
    await until(() => el.viewer!.state().changesBar)
    // in place: the same viewer
    expect(el.viewer).toBe(v)
  })

  it('av-copy-path: `c` on a change of the changes bar, where it is, as the viewer emits it', async () => {
    const e = ex('openapi')
    const s = await page({ before: await e.before!(), after: await e.after() })
    const el = make({})
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer?.info()?.counts)
    const fromViewer: string[] = []
    el.viewer!.on('copyPath', (c) => fromViewer.push(c.path))
    const copied: string[] = []
    el.addEventListener('av-copy-path', (ev) => copied.push(ev.detail.path))
    el.viewer!.navigate({ entry: 'POST /pets' })
    await until(() => !!el.querySelector('.av-entry-head .av-cb-exp'))
    el.querySelector<HTMLElement>('.av-entry-head .av-cb-exp')!.click()
    await until(() => !!el.querySelector('.av-entry-head .av-glist .av-group'))
    el.querySelector('.av-entry-head .av-glist .av-group')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'c', bubbles: true, cancelable: true }),
    )
    expect(copied.length).toBe(1)
    expect(copied[0]).toMatch(/^\//)
    expect(fromViewer).toEqual(copied)
  })

  it('scroll-width, scroll-zoom and scroll-zoom-controls: the preview scrollbar, changed in place', async () => {
    const s = await page(await ex('openapi').after())
    const el = make({
      pointer: '#/paths/~1pets/get',
      height: 'fill',
      scroll: 'preview',
      'scroll-width': '100',
      'scroll-zoom': '2',
      'scroll-zoom-controls': '',
    })
    el.style.height = '600px'
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    const bar = () => el.querySelector<HTMLElement>('.av-embed-in .lb-mm')
    await until(() => !!bar())
    expect(bar()!.classList.contains('lb-mm-preview')).toBe(true)
    expect(bar()!.style.width).toBe('100px')
    const minimap = () =>
      (el.querySelector('.av-embed-in .lb-vp') as unknown as { __scroller: { minimap: { zoom: unknown } } }).__scroller.minimap
    expect(minimap().zoom).toBe(2)
    expect(bar()!.querySelector('.lb-mm-zc')).not.toBeNull()
    el.setAttribute('scroll-zoom', 'fit')
    el.setAttribute('scroll-zoom-controls', 'false')
    await until(() => minimap().zoom === 'fit')
    expect(bar()!.querySelector('.lb-mm-zc')).toBeNull()
    el.removeAttribute('scroll-zoom')
    await until(() => minimap().zoom === 'auto')
    expect(bar()!.style.width).toBe('100px')
  })

  it('stack-max-width and sidebar-width: the stack centred within a width, the sidebar width', async () => {
    const s = await page(await ex('openapi').after())
    const el = make({ pane: 'stacked', 'stack-max-width': '880', 'sidebar-width': '260' })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    const max = () => el.querySelector<HTMLElement>('.av-stackpane .av-stk')?.style.getPropertyValue('--av-stack-max')
    await until(() => max() === '880px')
    expect(el.viewer!.state().sidebarWidth).toBe(260)
    el.setAttribute('stack-max-width', '60rem')
    await until(() => max() === '60rem')
    el.removeAttribute('stack-max-width')
    await until(() => max() === '')
    el.setAttribute('sidebar-width', '320')
    await until(() => el.viewer!.state().sidebarWidth === 320)
    // the embed's whole document
    const em = make({ pointer: '#', 'stack-max-width': '50%' })
    em.session = s
    document.body.append(em)
    cleanups.push(() => em.remove())
    await until(() => em.querySelector<HTMLElement>('.av-embed-in .av-stk')?.style.getPropertyValue('--av-stack-max') === '50%')
  })

  it('the embed takes height and max-height', async () => {
    const s = await page(await ex('openapi').after())
    const el = make({ pointer: '#/paths/~1pets/get', 'max-height': '320' })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.querySelector('.av-embed-in .lb-pane > [data-k]'))
    expect(el.querySelector<HTMLElement>('.av-embed-in .lb-sc')!.style.maxHeight).toBe('320px')
    el.setAttribute('max-height', '20rem')
    await until(() => el.querySelector<HTMLElement>('.av-embed-in .lb-sc')?.style.maxHeight === '20rem')
    const embed = el.embed
    el.setAttribute('height', 'fill')
    await until(() => !!el.querySelector('.av-embed-in .lb-sc') && !el.classList.contains('av-embed-auto'))
    // in place: the same embed
    expect(el.embed).toBe(embed)
  })

  it('a shared session: the main shell, then the embed with a pointer, and back; the session is not destroyed', async () => {
    const s = await page(await ex('openapi').after())
    const el = make({ pane: 'stacked', sidebar: 'false' })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer && !!el.querySelector('.av-stk-h'))
    expect(el.classList.contains('av-stacked')).toBe(true)
    el.setAttribute('sidebar', 'true')
    await Promise.resolve()
    await Promise.resolve()
    expect(el.classList.contains('av-sidebar-on')).toBe(true)
    el.setAttribute('pointer', '#/components/schemas/Pet')
    await until(() => !!el.embed && !!el.querySelector('.av-embed-in .lb-pane > [data-k]'))
    expect(el.viewer).toBeUndefined()
    el.removeAttribute('pointer')
    await until(() => !!el.viewer)
    el.remove()
    await Promise.resolve()
    expect(s.state).toBe('ready')
  })

  it('attribute changes are applied once per microtask: before and after load once', async () => {
    const el = make({ worker: 'false', routing: 'none' })
    document.body.append(el)
    cleanups.push(() => el.remove())
    const s = el.session!
    let loads = 0
    s.on('loading', () => loads++)
    const load = s.load.bind(s)
    let inputs: unknown[] = []
    ;(s as { load: Session['load'] }).load = (i) => {
      inputs.push(i)
      return load(i).catch(() => undefined as never)
    }
    el.setAttribute('before', 'a.yaml')
    el.setAttribute('after', 'b.yaml')
    await Promise.resolve()
    await Promise.resolve()
    expect(inputs.length).toBe(1)
    expect(inputs[0]).toMatchObject({ before: { url: 'a.yaml' }, after: { url: 'b.yaml' } })
    inputs = []
    el.setAttribute('layout', 'inline')
    el.setAttribute('theme', 'dark')
    await Promise.resolve()
    expect(inputs.length).toBe(0)
    expect(loads).toBe(1)
  })
})

// ---- word diff (api-viewer-next#004): T-22 the viewer, T-24 the element, T-25 the embed -----------------------------------
const wds = (el: Element) => el.querySelectorAll('.lb-wd').length
const GET_PETS = '/paths/~1pets/get'

describe('T-22 the viewer: option, setter, redraw', () => {
  it("t22 unset: .lb-wd; setWordDiff(false) redraws the entry with today's display and keeps the top line; true brings the marks back", async () => {
    const s = await page(compared())
    const el = host()
    const v = viewerOn(el, { session: s, hideSidebar: true })
    await v.ready
    expect(v.state()).toMatchObject({ wordDiff: true })
    v.navigate({ entry: 'GET /pets' })
    await until(() => wds(el) > 0)
    expect(el.querySelector('.lb-wd ins.lb-wda')?.textContent).toBe('authenticated')
    // the toggle in the changes bar is pressed
    expect(el.querySelector('.av-cb-wd')?.getAttribute('aria-pressed')).toBe('true')
    const top = () => el.querySelector<HTMLElement>('.av-lines .lb-pane > [data-k]')!.dataset.k
    const was = top()
    v.setWordDiff(false)
    await until(() => wds(el) === 0)
    expect(v.state().wordDiff).toBe(false)
    expect(top()).toBe(was)
    expect(el.querySelector('.lb-qrep, .lb-cb .lb-tk-q.lb-del')).not.toBeNull()
    expect(el.querySelector('.av-cb-wd')?.getAttribute('aria-pressed')).toBe('false')
    v.setWordDiff(true)
    await until(() => wds(el) > 0)
    expect(v.state().wordDiff).toBe(true)
    expect(el.querySelector('.av-cb-wd')?.getAttribute('aria-pressed')).toBe('true')
  })
  it("t22 disableWordDiff starts it off, in either layout (today's display); documentation never has .lb-wd", async () => {
    const s = await page(compared())
    for (const layout of ['side-by-side', 'inline'] as const) {
      const el = host()
      const v = viewerOn(el, { session: s, hideSidebar: true, layout, disableWordDiff: true })
      await v.ready
      expect(v.state().wordDiff).toBe(false)
      v.navigate({ entry: 'GET /pets' })
      await until(() => !!el.querySelector('.lb-qrep, .lb-cb .lb-tk-q.lb-del'))
      expect(wds(el)).toBe(0)
      v.setWordDiff(true)
      await until(() => wds(el) > 0)
    }
    const doc = host()
    const dv = viewerOn(doc, { session: s, hideSidebar: true })
    await dv.ready
    dv.navigate({ entry: 'GET /pets', mode: 'after' })
    await until(() => !!doc.querySelector('.av-lines .lb-md'))
    expect(wds(doc)).toBe(0)
  })
  it('t22 the toggle in the changes bar turns it off and on in the viewer', async () => {
    const s = await page(compared())
    const el = host()
    const v = viewerOn(el, { session: s, hideSidebar: true })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!el.querySelector('.av-cb-wd') && wds(el) > 0)
    el.querySelector<HTMLElement>('.av-cb-wd')!.click()
    expect(v.state().wordDiff).toBe(false)
    await until(() => wds(el) === 0)
    el.querySelector<HTMLElement>('.av-cb-wd')!.click()
    expect(v.state().wordDiff).toBe(true)
    await until(() => wds(el) > 0)
  })
})

describe('T-24 <api-viewer disable-word-diff>', () => {
  defineApiViewer()
  const mk = (attrs: Record<string, string>) => {
    const el = document.createElement('api-viewer') as ApiViewerElement
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    return el
  }
  it('t24 the attribute is observed and not a re-create attribute; word-diff is gone', () => {
    expect(ApiViewerElement.observedAttributes).toContain('disable-word-diff')
    expect(ApiViewerElement.observedAttributes).not.toContain('word-diff')
  })
  it('t24 absent: on; present: off through setWordDiff, the same viewer; removed or "false": on', async () => {
    const s = await page(compared())
    const el = mk({})
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer)
    const v = el.viewer!
    expect(v.state().wordDiff).toBe(true)
    v.navigate({ entry: 'GET /pets' })
    await until(() => wds(el) > 0)
    el.setAttribute('disable-word-diff', '')
    await until(() => !v.state().wordDiff)
    expect(el.viewer).toBe(v)
    await until(() => wds(el) === 0)
    el.removeAttribute('disable-word-diff')
    await until(() => v.state().wordDiff)
    expect(el.viewer).toBe(v)
    await until(() => wds(el) > 0)
    el.setAttribute('disable-word-diff', '')
    await until(() => !v.state().wordDiff)
    el.setAttribute('disable-word-diff', 'false')
    await until(() => v.state().wordDiff)
    expect(el.viewer).toBe(v)
  })
  it('t24 present at the start: off', async () => {
    const s = await page(compared())
    const el = mk({ 'disable-word-diff': '' })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.viewer)
    expect(el.viewer!.state().wordDiff).toBe(false)
  })
  it('t24 with pointer (an embed) it follows the same way, the embed kept', async () => {
    const s = await page(compared())
    const el = mk({ pointer: `#${GET_PETS}` })
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => wds(el) > 0)
    const emb = el.embed!
    expect(emb).toBeTruthy()
    el.setAttribute('disable-word-diff', '')
    await until(() => wds(el) === 0)
    expect(el.embed).toBe(emb)
    el.removeAttribute('disable-word-diff')
    await until(() => wds(el) > 0)
    expect(el.embed).toBe(emb)
  })
})

describe('T-25 the embed: option and setter', () => {
  it("t25 unset: .lb-wd; setWordDiff(false) brings today's display back and true the marks again", async () => {
    const s = await page(compared())
    for (const layout of ['side-by-side', 'inline'] as const) {
      const el = host()
      const e = embedOn(el, { session: s, pointer: `#${GET_PETS}`, layout })
      await until(() => wds(el) > 0)
      expect(el.querySelector('.lb-wd ins.lb-wda')?.textContent).toBe('authenticated')
      e.setWordDiff(false)
      await until(() => wds(el) === 0)
      expect(el.querySelector('.lb-tk-q.lb-del, .lb-qrep')).not.toBeNull()
      e.setWordDiff(true)
      await until(() => wds(el) > 0)
    }
  })
  it("t25 disableWordDiff: today's display; setWordDiff(true) turns it on", async () => {
    const s = await page(compared())
    const el = host()
    const e = embedOn(el, { session: s, pointer: `#${GET_PETS}`, disableWordDiff: true })
    await until(() => !!el.querySelector('.lb-md'))
    expect(wds(el)).toBe(0)
    expect(el.querySelector('.lb-tk-q.lb-del, .lb-qrep')).not.toBeNull()
    e.setWordDiff(true)
    await until(() => wds(el) > 0)
  })
})
