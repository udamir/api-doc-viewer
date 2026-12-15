// The shells and components on a live session in a story: the layout axes of the main shell, the embed by pointer,
// the standalone sidebar and examples block. One session at a time (a story switch destroys the one before, its
// worker with it). The host carries `data-ui-ready` for the UI runner: 1 once what the story is about is drawn.
import {
  type ChangeGroup,
  type ChangePathDisplay,
  type EntryAction,
  createChangesBar,
  createController,
  createEmbed,
  createEntryView,
  createExamples,
  createSession,
  createSidebar,
  createViewer,
  type DiffType,
  type EntryViewExamples,
  type ExamplesAt,
  type LinkOptions,
  type ScrollOption,
  type Session,
  type SidebarFilter,
  type Viewer,
} from '../../src'
import type { Mode } from '../../src/session/session'
import { type ExampleFormat, writeStyle } from '../../src/lines/style'
import { component } from '../frame'
import { LIVE_EXAMPLES } from '../live'
import { type HistoryStory, storyHistory } from './history'

let current: { destroy(): void }[] = []

function reset() {
  for (const x of current.splice(0).reverse()) x.destroy()
}

/** the story's host: a live block of the page's height (or `height`) */
function hostOf(height?: string): HTMLElement {
  const host = document.createElement('div')
  host.className = 'sb-live'
  if (height) host.style.height = height
  host.dataset.uiReady = '0'
  return host
}

/** ready for the UI runner once `sel` is in the host (and the DOM settles, which the runner waits for) */
function readyWhen(host: HTMLElement, sel: string) {
  const check = () => {
    if (host.querySelector(sel)) {
      host.dataset.uiReady = '1'
      return true
    }
    return false
  }
  if (check()) return
  const mo = new MutationObserver(() => check() && mo.disconnect())
  mo.observe(host, { childList: true, subtree: true })
  current.push({ destroy: () => mo.disconnect() })
}

/** a session of a demo example: its comparison, or its after document ('multi': the workspace of several files) */
async function sessionOf(id: string, diff: boolean): Promise<Session> {
  if (id === 'multi') {
    const s = createSession()
    current.push(s)
    const m = await import('../../docs/.vitepress/examples/multi-example')
    const input = diff ? { before: m.MULTI_BEFORE(), after: m.MULTI_AFTER(), pairs: m.MULTI_PAIRS, labels: ['v1', 'v2'] as [string, string] } : { files: m.MULTI_AFTER() }
    void s.load(input).catch(() => undefined)
    return s
  }
  // a file set: the split OpenAPI files by path, content ids, a second root whose references are missing or leave the root
  if (id === 'set-split') {
    const { multiSet } = await import('../../docs/.vitepress/examples/multi-relations')
    const m = multiSet('multi-openapi-split')!
    const toSet = (files: ReturnType<typeof m.after>) => ({
      files: [
        ...files.map((f) => {
          const t = (f.source as { text: string }).text
          return { path: f.path!, text: t, content: `${f.path}:${t.length}:${t.slice(-40)}` }
        }),
        { path: 'api/broken.yaml', text: BROKEN, content: 'broken' },
        { path: 'api/README.md', text: '# Pet store API', content: 'readme' },
      ],
    })
    const s = createSession()
    current.push(s)
    const input = diff ? { before: toSet(m.before()), after: toSet(m.after()), labels: ['v1', 'v2'] as [string, string] } : { set: toSet(m.after()) }
    void s.load(input).catch(() => undefined)
    return s
  }
  if (id === 'docs-links') {
    const { DOCS_LINKS } = await import('../../docs/.vitepress/examples/links-example')
    const s = createSession()
    current.push(s)
    const input = diff ? { before: DOCS_LINKS.before(), after: DOCS_LINKS.after(), labels: ['v1', 'v2'] as [string, string] } : { files: DOCS_LINKS.after() }
    void s.load(input).catch(() => undefined)
    return s
  }
  // long values (api-viewer-next#008): the pet store's v2.0.0 and a v2.1.0 with long texts, names and patterns
  if (id === 'long-values') {
    const { longValues } = await import('./long-values')
    const s = createSession()
    current.push(s)
    const m = await longValues()
    void s.load(diff ? m : m.after).catch(() => undefined)
    return s
  }
  if (id === 'word-diff') {
    const { WORD_DIFF } = await import('../../docs/.vitepress/examples/word-diff-example')
    const s = createSession()
    current.push(s)
    const input = diff ? { before: WORD_DIFF.before(), after: WORD_DIFF.after(), labels: ['v1', 'v2'] as [string, string] } : { files: WORD_DIFF.after() }
    void s.load(input).catch(() => undefined)
    return s
  }
  if (id.startsWith('multi-')) {
    const { multiSet } = await import('../../docs/.vitepress/examples/multi-relations')
    const m = multiSet(id)
    if (!m) throw new Error(`no example ${id}`)
    const s = createSession()
    current.push(s)
    const input = diff ? { before: m.before(), after: m.after(), ...(m.pairs ? { pairs: m.pairs } : {}), labels: ['v1', 'v2'] as [string, string] } : { files: m.after() }
    void s.load(input).catch(() => undefined)
    return s
  }
  const ex = LIVE_EXAMPLES.find((e) => e.id === id)
  if (!ex) throw new Error(`no example ${id}`)
  const s = createSession()
  current.push(s)
  if (diff && ex.before) {
    const [before, after] = await Promise.all([ex.before(), ex.after()])
    void s.load({ before, after, labels: ex.labels }).catch(() => undefined)
  } else void s.load(await ex.after()).catch(() => undefined)
  return s
}

/** a root of the `set-split` story: references to a file not in the set and above the repository's root */
const BROKEN = `openapi: 3.1.0
info: { title: Broken references, version: '1' }
paths:
  /missing:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: 'schemas/nothing.yaml' }
  /outside:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '../../outside.yaml#/Thing' }
`

const themeOf = (g: Record<string, string>) => (g.theme === 'dark' ? 'dark' : 'light')

export interface LayoutStory {
  example: string
  diff: boolean
  sidebar: boolean
  pane: 'single' | 'stacked'
  examples: ExamplesAt
  /** how examples show a JSON value (default: the style's, else a JSON | YAML toggle that starts on JSON) */
  exampleFormat?: ExampleFormat
  /** the change types shown (default: every type): the lines, the changes bar and the sidebar follow */
  filters?: DiffType[]
  /** the entry opened (single) or revealed (stacked) once loaded */
  entry?: string
  /** a workspace: the file whose overview is opened once loaded (no `entry`) */
  file?: string
  /** the panes' scrollbar (default: the viewer's, 'preview'): a mode, or a mode with its zoom and width */
  scroll?: ScrollOption
  /** a layout or theme of its own instead of the toolbar's */
  layout?: 'side-by-side' | 'inline'
  theme?: 'light' | 'dark'
  /** the shell's width (default: the page's) */
  width?: string
  /** the sidebar's width (px) */
  sidebarWidth?: number
  /** the changes bar above the open entry's lines (default: the viewer's, shown) */
  changesBar?: boolean
  /** a stack's largest content width, centred */
  stackMaxWidth?: number | string
  /** the sections of the revealed entry's column whose examples must be drawn (stacked, examples 'sidebar'; default 1) */
  examplesDrawn?: number
  /** custom properties set on the shell's root (a host's tokens) */
  tokens?: Record<string, string>
  /** where each change of the change lists is */
  changePath?: ChangePathDisplay
  /** a host's buttons on each entry */
  actions?: EntryAction[]
  /** links in descriptions: rules, schema links */
  links?: LinkOptions
  /** a comparison's changed descriptions whole instead of by words (the changes bar's By words toggle off) */
  disableWordDiff?: boolean
  /** how a replaced value is coloured (default 'changed') */
  changeMarks?: 'changed' | 'added-removed'
  /** the Links tab beside the examples (design 002); the tab it starts on (page-wide style, default Examples) */
  showLinks?: boolean
  sideTab?: 'examples' | 'links'
  /** no compact bar below 1200 px (a host with its own header, api-viewer-next#008) */
  hideCompactToolbar?: boolean
  /** the shell's height (default: the page's) */
  height?: string
  /** the viewer once made (a host's own header wires its buttons to it) */
  onViewer?: (v: Viewer) => void
  /** a history provider (task 007, the stories' fake one) and what the story does with it */
  history?: HistoryStory
}

/** the sidebar tab a Links story starts on (page-wide: set before the shell draws, every Links story sets it) */
const sideTabOf = (o: { showLinks?: boolean; sideTab?: 'examples' | 'links' }) => {
  if (o.showLinks) writeStyle({ sideTab: o.sideTab ?? 'examples' })
}
/** what a Links story waits for: the tab's count, and on the Links tab its rows (or its empty text) */
const linksReady = (o: { showLinks?: boolean; sideTab?: 'examples' | 'links' }, scope: string): string[] =>
  o.showLinks ? [`${scope} .av-lk-n`, ...(o.sideTab === 'links' ? [`${scope} .av-lk-i, ${scope} .av-lk-none`] : [])] : []

/** the main shell in one combination of its layout axes */
export function layoutStory(o: LayoutStory, g: Record<string, string>): HTMLElement {
  reset()
  const host = hostOf(o.height)
  if (o.width) host.style.width = o.width
  for (const [k, v] of Object.entries(o.tokens ?? {})) host.style.setProperty(k, v)
  sideTabOf(o)
  const hist = o.history && storyHistory(o.example, o.diff, o.history)
  if (o.history) writeStyle({ sideTab: o.history.tab ?? 'history' })
  void (async () => {
    const session = await sessionOf(o.example, o.diff)
    const v = createViewer(host, {
      session,
      routing: 'none',
      hideSidebar: !o.sidebar,
      pane: o.pane,
      examples: o.examples,
      theme: o.theme ?? themeOf(g),
      layout: o.layout ?? (g.layout === 'inline' ? 'inline' : 'side-by-side'),
      ...(o.scroll ? { scroll: o.scroll } : {}),
      ...(o.sidebarWidth ? { sidebarWidth: o.sidebarWidth } : {}),
      ...(o.stackMaxWidth !== undefined ? { stackMaxWidth: o.stackMaxWidth } : {}),
      ...(o.changesBar !== undefined ? { hideChangesBar: !o.changesBar } : {}),
      ...(o.changePath ? { changePath: o.changePath } : {}),
      ...(o.actions ? { actions: o.actions } : {}),
      ...(o.exampleFormat ? { exampleFormat: o.exampleFormat } : {}),
      ...(o.filters ? { filters: o.filters } : {}),
      ...(o.links ? { links: o.links } : {}),
      ...(o.disableWordDiff ? { disableWordDiff: true } : {}),
      ...(o.changeMarks ? { changeMarks: o.changeMarks } : {}),
      ...(o.showLinks ? { showLinks: true } : {}),
      ...(o.hideCompactToolbar ? { hideCompactToolbar: true } : {}),
      ...(hist ? { history: hist.provider } : {}),
    })
    current.push(v)
    o.onViewer?.(v)
    let first = true
    v.on('ready', () => {
      if (o.entry) v.navigate({ entry: o.entry })
      else if (o.file) v.navigate({ file: o.file })
      if (first && o.history?.open) void v.openHistory(o.history.open)
      first = false
    })
    const sels = [
      o.pane === 'stacked'
        ? o.entry
          ? '.av-stk-b .lb-pane > [data-k]'
          : '.av-stk-h'
        : o.entry
          ? '.av-lines .lb-pane > [data-k]'
          : o.file
            ? '.av-ovt[data-facts="1"] .av-ov .av-ov-file'
            : '.av-ovt[data-facts="1"] .av-ov h1',
    ]
    // examples in a sidebar: the column beside the entry, or in the stacked pane the revealed entry's own column (none
    // below the minimum width)
    // (on the Links tab the examples are not drawn: its rows are waited for instead)
    const side = o.examples === 'sidebar' && !(o.showLinks && o.sideTab === 'links') && !(o.history && (o.history.tab ?? 'history') !== 'examples')
    if (side && o.pane === 'single') sels.push('.av-expane .lb-ex-i, .av-expane .lb-ex-none')
    // (a comparison's lines carry no generated examples: a stacked entry without examples of its own has no column)
    if (side && o.pane === 'stacked' && o.entry && !o.width && !o.diff)
      // the n-th example (siblings: the control row comes before the first)
      sels.push('.av-stk-ex .lb-ex-i' + ' ~ .lb-ex-i'.repeat(Math.max(0, (o.examplesDrawn ?? 1) - 1)))
    // a block or a tab: the entry's first example placed
    if ((o.examples === 'block' || o.examples === 'tab') && o.entry) sels.push('.lb-xcol .lb-xcode, .lb-xb .lb-xcode')
    sels.push(...linksReady(o, o.pane === 'stacked' ? '.av-stk-ex' : '.av-expane'))
    if (hist) historyReady(host, sels, o.history!, o.pane === 'stacked' ? '.av-stk-ex' : '.av-expane', hist.answered, () => v.state().history)
    else readyAll(host, sels)
  })()
  return component(host, 'Viewer')
}

/**
 * What a history story waits for: the list in the state it shows (or the tab, on another tab), history mode shown and
 * no history load running, an open picker's options. It keeps watching, so the runner waits again while a step loads
 * a version (the interaction scenarios); the story's own steps (Load more, a picker, a row focused) run once.
 */
function historyReady(
  host: HTMLElement,
  sels: string[],
  h: HistoryStory,
  scope: string,
  answered: Promise<void>,
  state: () => { status: string } | undefined,
) {
  const tab = h.tab ?? 'history'
  const list = !h.list || h.list === 'versions' || h.list === 'long' || h.list === 'long-more-hang'
  if (h.absent) sels = [...sels.filter((s) => !s.includes('.lb-pane > [data-k]')), '.av-hb-absent']
  // no document history: no column (neither the History list nor the Links count)
  if (h.noOverview) sels = sels.filter((s) => !s.includes('av-hs') && !s.includes('av-lk'))
  else if (tab !== 'history') sels.push(`${scope} [role="tab"][data-tab="history"]`)
  else if (h.open) sels.push(`${scope} li.av-hs-i`, '.av-hb')
  else
    sels.push(
      `${scope} ${list ? 'li.av-hs-i' : h.list === 'hang' ? '.av-hs-skel' : h.list === 'error' ? '.av-hs-err' : '.av-hs-none'}`,
    )
  let isAnswered = false
  const steps = { more: !h.more, picker: !h.picker, focus: !h.focus }
  let settled = false
  const check = () => {
    const st = state()
    // once drawn, only a history load in flight makes the story busy (a scenario's steps change everything else)
    if (settled) return void (host.dataset.uiReady = st?.status === 'loading' ? '0' : '1')
    const shown = h.open ? st?.status === 'ready' : st?.status !== 'loading'
    let ok = sels.every((s) => host.querySelector(s)) && shown && (!h.noOverview || isAnswered)
    if (ok && !steps.more) {
      steps.more = true
      host.querySelector<HTMLButtonElement>(`${scope} button.av-hs-more`)?.click()
    }
    if (ok && h.more) ok = !!host.querySelector(`${scope} button.av-hs-more[aria-busy="true"]`)
    if (ok && !steps.picker) {
      steps.picker = true
      host.querySelector<HTMLButtonElement>(`.av-hb-pick[data-side="${h.picker}"]`)?.click()
    }
    if (ok && h.picker) ok = !!document.querySelector('#lb-layer .av-hb-opt')
    if (ok && !steps.focus) {
      steps.focus = true
      host.querySelector<HTMLButtonElement>(`${scope} li.av-hs-i[data-v="${h.focus}"] .av-hs-main`)?.focus()
    }
    settled = ok
    host.dataset.uiReady = ok ? '1' : '0'
  }
  void answered.then(() => {
    isAnswered = true
    setTimeout(check, 50)
  })
  const mo = new MutationObserver(check)
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy', 'class'] })
  current.push({ destroy: () => mo.disconnect() })
  check()
}

/** ready once every selector is in the host */
function readyAll(host: HTMLElement, sels: string[]) {
  const check = () => {
    const ok = sels.every((s) => host.querySelector(s))
    host.dataset.uiReady = ok ? '1' : '0'
    return ok
  }
  if (check()) return
  const mo = new MutationObserver(() => check() && mo.disconnect())
  mo.observe(host, { childList: true, subtree: true })
  current.push({ destroy: () => mo.disconnect() })
}

export interface EmbedStory {
  example: string
  diff: boolean
  pointer: string
  mode?: Mode
  examples?: ExamplesAt
  /** 'auto' (the embed's default): in the page's flow, as tall as its lines up to `maxHeight`; 'fill': a 640 px host */
  height?: 'auto' | 'fill'
  maxHeight?: number | string
  /** the scrollbar (default: the embed's, 'standard'): a mode, or a mode with its zoom and width */
  scroll?: ScrollOption
  /** links in descriptions: rules, schema links */
  links?: LinkOptions
  theme?: 'light' | 'dark'
  /** the Links tab beside the examples column (design 002), the tab it starts on */
  showLinks?: boolean
  sideTab?: 'examples' | 'links'
  /** the host's width, a CSS length (default: the page's) */
  width?: string
  /** a history provider (task 007, the stories' fake one) and what the story does with it */
  history?: HistoryStory
}

/** the embed of one pointer: lines only */
export function embedStory(o: EmbedStory, g: Record<string, string>): HTMLElement {
  reset()
  const host = hostOf(o.height === 'fill' ? '640px' : 'auto')
  if (o.width) host.style.width = o.width
  sideTabOf(o)
  const hist = o.history && storyHistory(o.example, o.diff, o.history)
  if (o.history) writeStyle({ sideTab: o.history.tab ?? 'history' })
  void (async () => {
    const session = await sessionOf(o.example, o.diff)
    const e = createEmbed(host, {
      session,
      pointer: o.pointer,
      ...(o.mode ? { mode: o.mode } : {}),
      ...(o.examples ? { examples: o.examples } : {}),
      ...(o.height ? { height: o.height } : {}),
      ...(o.maxHeight !== undefined ? { maxHeight: o.maxHeight } : {}),
      ...(o.scroll ? { scroll: o.scroll } : {}),
      ...(o.links ? { links: o.links } : {}),
      ...(o.showLinks ? { showLinks: true } : {}),
      ...(hist ? { history: hist.provider } : {}),
      theme: o.theme ?? themeOf(g),
      layout: g.layout === 'inline' ? 'inline' : 'side-by-side',
    })
    current.push(e)
    if (hist) {
      if (o.history!.open) {
        const route = o.history!.open
        const off = e.on('ready', () => {
          off()
          void e.openHistory(route)
        })
      }
      historyReady(host, ['.av-embed-in .lb-pane > [data-k]'], o.history!, '.av-expane', hist.answered, () => e.historyState)
    } else if (o.showLinks) readyAll(host, ['.av-embed-in .lb-pane > [data-k]', ...linksReady(o, '.av-expane')])
    else readyWhen(host, '.av-embed-in .lb-pane > [data-k], .av-embed-in .av-stk-h, .av-embed-msg')
  })()
  return component(host, 'Embed')
}

export interface SidebarStory {
  example: string
  diff: boolean
  /** 'tag' / 'path' / 'flat' (OpenAPI), 'kind' / 'channel' / 'flat' (AsyncAPI), 'flat' (GraphQL, Protobuf) */
  grouping?: string
  /** an entry selected (its folders open) */
  selected?: string
  filter?: Partial<SidebarFilter>
  /** the theme, whatever the toolbar says */
  theme?: 'light' | 'dark'
  /** a search typed in its field once loaded (two characters or more: the content's matches are listed too) */
  query?: string
  /** the search's tab shown ('title', 'schema', 'annotation'; default all) */
  tab?: 'title' | 'schema' | 'annotation'
}

/** the sidebar on its own (ready once its title and first rows are drawn) */
export function sidebarStory(o: SidebarStory, g: Record<string, string>): HTMLElement {
  reset()
  const host = hostOf('640px')
  host.style.width = '320px'
  void (async () => {
    const session = await sessionOf(o.example, o.diff)
    const sb = createSidebar(host, {
      session,
      theme: o.theme ?? themeOf(g),
      ...(o.grouping ? { grouping: o.grouping } : {}),
      ...(o.selected ? { selected: o.selected } : {}),
      ...(o.filter ? { filter: o.filter } : {}),
    })
    current.push(sb)
    if (o.query) {
      const q = o.query
      const typed = () => {
        const input = host.querySelector<HTMLInputElement>('.av-search')
        if (!input || !host.querySelector('.av-o-group, .av-o-entry')) return false
        input.value = q
        input.dispatchEvent(new Event('input', { bubbles: true }))
        return true
      }
      if (!typed()) {
        const mo = new MutationObserver(() => typed() && mo.disconnect())
        mo.observe(host, { childList: true, subtree: true })
        current.push({ destroy: () => mo.disconnect() })
      }
      if (o.tab) {
        // the tab picked once the content's matches are in
        const tab = o.tab
        const pick = () => {
          const b = host.querySelector<HTMLElement>(`.av-sb-tab[data-tab="${tab}"]`)
          if (!b || !host.querySelector('.av-o-hit')) return false
          b.click()
          return true
        }
        if (!pick()) {
          const mo = new MutationObserver(() => pick() && mo.disconnect())
          mo.observe(host, { childList: true, subtree: true })
          current.push({ destroy: () => mo.disconnect() })
        }
        readyWhen(host, `.av-sb-tab[data-tab="${tab}"][aria-selected="true"]`)
      } else readyWhen(host, '.av-o-hit')
    } else readyWhen(host, '.av-o-group, .av-o-entry')
  })()
  return component(host, 'Sidebar')
}

/**
 * The page-wide scrollbar (the viewer style's `scroll`, the toolbar's Scrollbar): a viewer and an embed on one session,
 * neither setting its own `scroll`, so both follow the style; unset, each draws its own default (the viewer a preview,
 * the embed the standard bar)
 */
export function pageScrollStory(o: { example: string; entry: string; pointer: string }, g: Record<string, string>): HTMLElement {
  reset()
  const host = document.createElement('div')
  host.className = 'sb-pagescroll'
  host.dataset.uiReady = '0'
  const vh = document.createElement('div')
  vh.className = 'sb-live sb-pagescroll-viewer'
  const eh = document.createElement('div')
  eh.className = 'sb-pagescroll-embed'
  host.append(component(vh, 'Viewer'), component(eh, 'Embed'))
  void (async () => {
    const session = await sessionOf(o.example, true)
    const v = createViewer(vh, { session, routing: 'none', hideSidebar: true, theme: themeOf(g), layout: g.layout === 'inline' ? 'inline' : 'side-by-side' })
    current.push(v)
    v.on('ready', () => v.navigate({ entry: o.entry }))
    const e = createEmbed(eh, { session, pointer: o.pointer, maxHeight: 300, theme: themeOf(g), layout: g.layout === 'inline' ? 'inline' : 'side-by-side' })
    current.push(e)
    readyAll(host, ['.sb-pagescroll-viewer .av-lines .lb-pane > [data-k]', '.sb-pagescroll-viewer .lb-mm', '.av-embed-in .lb-pane > [data-k]', '.av-embed-in .lb-mm'])
  })()
  return host
}

/**
 * The changes bar on its own, fed with data: an entry's status, counters, the layout switch, previous / next and its
 * change list (`groups` changes; open or not, at `listHeight` px). Its events change what it shows, as a host would.
 */
export function changesBarStory(
  o: { groups: number; expanded?: boolean; listHeight?: number; changePath?: ChangePathDisplay; wordDiff?: boolean },
  g: Record<string, string>,
): HTMLElement {
  reset()
  const host = hostOf()
  host.style.height = 'auto'
  host.style.maxWidth = '880px'
  host.classList.add('av-root')
  host.dataset.theme = themeOf(g)
  const TYPES: DiffType[] = ['breaking', 'non-breaking', 'non-breaking', 'annotation', 'risky', 'deprecated']
  const groups: ChangeGroup[] = Array.from({ length: o.groups }, (_, i) => ({
    key: 'c' + i,
    type: TYPES[i % TYPES.length]!,
    action: 'replace',
    description: `Change ${i + 1}: the \`field${i + 1}\` type changed`,
    scope: '',
    count: i % 4 === 1 ? 3 : 1,
    path: `/paths/~1pets/post/requestBody/content/application~1json/schema/properties/field${i + 1}`,
    pointers: [`/paths/~1pets/post/requestBody/content/application~1json/schema/properties/field${i + 1}`, ...(i % 4 === 1 ? ['/b', '/c'] : [])],
    ...(i === 1 ? { origin: '/components/schemas/Pet', address: 'common#/components/schemas/Pet/properties/field2' } : {}),
  }))
  const counts = [0, 0, 0, 0, 0, 0]
  for (const x of groups) counts[['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'].indexOf(x.type)]!++
  let filters: DiffType[] = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified']
  let layout: 'side-by-side' | 'inline' = g.layout === 'inline' ? 'inline' : 'side-by-side'
  let position = 0
  let wordDiff = o.wordDiff
  const bar = createChangesBar(host, {
    forgetHeight: true,
    ...(o.expanded !== undefined ? { expanded: o.expanded } : {}),
    ...(o.listHeight !== undefined ? { listHeight: o.listHeight } : {}),
    ...(o.changePath ? { changePath: o.changePath } : {}),
  })
  current.push(bar)
  const draw = () =>
    bar.update({
      status: 'changed',
      counts,
      groups,
      filters,
      layout,
      position: { position, total: o.groups + 2 },
      base: '/paths/~1pets/post',
      ...(wordDiff !== undefined ? { wordDiff } : {}),
    })
  bar.on('filters', (f) => {
    filters = f.types
    draw()
  })
  bar.on('layout', (l) => {
    layout = l.layout
    draw()
  })
  bar.on('wordDiff', (w) => {
    wordDiff = w.on
    draw()
  })
  bar.on('step', (s) => {
    position = ((position - 1 + s.dir + o.groups + 2) % (o.groups + 2)) + 1
    bar.setPosition({ position, total: o.groups + 2 })
  })
  draw()
  requestAnimationFrame(() => (host.dataset.uiReady = '1'))
  return component(host, 'ChangesBar')
}

/** the examples block on its own, of one entry */
export function examplesStory(o: { example: string; diff: boolean; entry: string }, g: Record<string, string>): HTMLElement {
  reset()
  const host = hostOf()
  host.style.height = 'auto'
  host.style.maxWidth = '640px'
  void (async () => {
    const session = await sessionOf(o.example, o.diff)
    const b = createExamples(host, { session, theme: themeOf(g) })
    current.push(b)
    await session.whenReady().catch(() => undefined)
    await b.show(o.entry)
    host.dataset.uiReady = '1'
  })()
  return component(host, 'Examples')
}

export interface OverviewStory {
  example: string
  diff: boolean
  /** the sidebar's grouping ('tag' / 'path' / 'flat', 'kind' / 'channel' / 'flat') */
  grouping?: string
  /** entries opened to their changes (or their description), by name */
  open?: string[]
  /** the sidebar's change filters (default: changed only) */
  filter?: Partial<SidebarFilter>
  /** the table sorted by a column (its header clicked once: ascending, twice: descending) */
  sort?: { col: 'name' | 'method' | 'path' | 'query' | 'changes'; dir: 'asc' | 'desc' }
  theme?: 'light' | 'dark'
  /** links in descriptions: rules, schema links */
  links?: LinkOptions
}

/** the main shell on its overview page: the document's head and its endpoints table */
export function overviewStory(o: OverviewStory, g: Record<string, string>): HTMLElement {
  reset()
  const host = hostOf()
  void (async () => {
    const session = await sessionOf(o.example, o.diff)
    const v = createViewer(host, { session, routing: 'none', theme: o.theme ?? themeOf(g), ...(o.links ? { links: o.links } : {}) })
    current.push(v)
    const sels = ['.av-ovt[data-facts="1"] .av-ovt-entry']
    v.on('ready', () => {
      // the grouping: its item in the view options menu
      if (o.grouping) {
        host.querySelector<HTMLButtonElement>('.av-sb-more')?.click()
        host.querySelector<HTMLButtonElement>(`.av-sb-menu [data-g="${o.grouping}"]`)?.click()
      }
      if (o.filter) {
        // the filter popover: the boxes as asked (changed only is on in a comparison)
        host.querySelector<HTMLButtonElement>('.av-sb-filter')?.click()
        const box = (name: string, value: string, on: boolean) => {
          const el = host.querySelector<HTMLInputElement>(`.av-sb-pop input[name="${name}"][value="${value}"]`)
          if (el && el.checked !== on) el.click()
        }
        if (o.filter.changedOnly !== undefined) box('only', '1', o.filter.changedOnly)
        for (const s of o.filter.statuses ?? []) box('status', s, true)
        for (const t of o.filter.severities ?? []) box('severity', t, true)
        host.querySelector<HTMLButtonElement>('.av-sb-filter')?.click()
      }
      // sort once the header row is drawn
      if (o.sort) {
        const sortNow = () => {
          const b = host.querySelector<HTMLElement>(`.av-ovt-rows .av-ovt-cols [data-sort="${o.sort!.col}"]`)
          if (!b || !host.querySelector('.av-ovt[data-facts="1"]')) return false
          b.click()
          if (o.sort!.dir === 'desc') host.querySelector<HTMLElement>(`.av-ovt-rows .av-ovt-cols [data-sort="${o.sort!.col}"]`)!.click()
          return true
        }
        if (!sortNow()) {
          const mo = new MutationObserver(() => sortNow() && mo.disconnect())
          mo.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-facts'] })
          current.push({ destroy: () => mo.disconnect() })
        }
      }
      // open the entries asked for once the table has them
      const opened = new Set<string>()
      const openRows = () => {
        for (const r of host.querySelectorAll<HTMLElement>('.av-ovt-entry')) {
          const name = r.querySelector('.av-ovt-name')?.textContent ?? ''
          if (o.open?.includes(name) && !opened.has(name)) {
            opened.add(name)
            r.querySelector<HTMLButtonElement>('.av-ovt-x')?.click()
          }
        }
        return opened.size === (o.open?.length ?? 0)
      }
      if (!openRows()) {
        const mo = new MutationObserver(() => openRows() && mo.disconnect())
        mo.observe(host, { childList: true, subtree: true })
        current.push({ destroy: () => mo.disconnect() })
      }
    })
    if (o.open?.length) sels.push(o.diff ? '.av-ovt-change' : '.av-ovt-descrow')
    if (o.sort) sels.push('.av-ovt-rows .av-ovt-sorted')
    readyAll(host, sels)
  })()
  return component(host, 'Viewer')
}

/**
 * A custom shell built from the public API only: one controller, and the sidebar (left), the changes bar (top), the
 * entry view (middle) and the examples block (right), each placed by the host in a CSS grid
 */
export function customShellStory(
  o: { example: string; diff: boolean; entry: string; filters?: DiffType[]; examples?: EntryViewExamples },
  g: Record<string, string>,
): HTMLElement {
  reset()
  const host = hostOf()
  host.classList.add('sb-cshell')
  host.innerHTML = `<aside class="sb-cs-side"></aside><header class="sb-cs-bar"></header><main class="sb-cs-lines"></main><aside class="sb-cs-ex"></aside>`
  const $ = (sel: string) => host.querySelector<HTMLElement>(sel)!
  void (async () => {
    const session = await sessionOf(o.example, o.diff)
    const controller = createController(session, {
      entry: o.entry,
      theme: themeOf(g),
      layout: g.layout === 'inline' ? 'inline' : 'side-by-side',
      ...(o.filters ? { filters: o.filters } : {}),
    })
    // the examples leave the lines for the block on the right ('external', the default here), or stay in the entry view
    // (its own placement: no block on the right)
    const external = (o.examples ?? 'external') === 'external'
    if (!external) host.classList.add('sb-cshell-noex')
    const parts = [
      createSidebar($('.sb-cs-side'), { controller }),
      createChangesBar($('.sb-cs-bar'), { controller }),
      createEntryView($('.sb-cs-lines'), { controller, examples: o.examples ?? 'external' }),
      ...(external ? [createExamples($('.sb-cs-ex'), { controller })] : []),
    ]
    current.push(controller, ...parts)
    readyAll(host, [
      '.sb-cs-side .av-o-sel',
      '.sb-cs-lines .lb-pane > [data-k]',
      ...(external ? ['.sb-cs-ex .lb-ex-i, .sb-cs-ex .lb-ex-none'] : []),
      ...(o.diff ? ['.sb-cs-bar .av-cb-pos'] : []),
    ])
  })()
  return component(host, 'Custom shell')
}

/**
 * The main shell in a shadow root: the stylesheet adopted by the root (what `api-doc-viewer/styles` does from dist; here
 * the source CSS as text), the popup layer in the root (`portal`), and the search's matches marked in the root's lines.
 */
export function shadowStory(o: { example: string; diff: boolean; entry: string }, g: Record<string, string>): HTMLElement {
  reset()
  const host = hostOf()
  const root = host.attachShadow({ mode: 'open' })
  const mount = document.createElement('div')
  mount.style.height = '100%'
  root.append(mount)
  void (async () => {
    const [{ default: a }, { default: b }] = await Promise.all([import('../../src/dom/styles.css?inline'), import('../../src/lines/lines.css?inline')])
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(a + '\n' + b)
    root.adoptedStyleSheets = [sheet]
    const session = await sessionOf(o.example, o.diff)
    const v = createViewer(mount, {
      session,
      routing: 'none',
      portal: root,
      theme: themeOf(g),
      layout: g.layout === 'inline' ? 'inline' : 'side-by-side',
    })
    current.push(v)
    v.on('ready', () => v.navigate({ entry: o.entry }))
    const check = () => {
      const ok = !!root.querySelector('.av-lines .lb-pane > [data-k]')
      host.dataset.uiReady = ok ? '1' : '0'
      return ok
    }
    if (check()) return
    const mo = new MutationObserver(() => check() && mo.disconnect())
    mo.observe(root, { childList: true, subtree: true })
    current.push({ destroy: () => mo.disconnect() })
  })()
  return component(host, 'Viewer')
}
