// The portal's demo page (docs/demo.md, ViewerDemo.vue): any example, or your own files (one document, or two versions
// to compare), in a full-size viewer between the demo's bars (toolbar.ts, statusbar.ts).
// One bar: the example picker (or your files, before and after) and the layout first, then the viewer's
// toolbar; the other settings are in its Style popup. Built on the package's public API only.
//
// URL parameters (the perf and scroll harnesses in test/perf/ use them): ?layout=stacked|embedded (the bar's Layout:
// default sidebar, the outline beside one entry; stacked, every entry stacked with no outline; embedded, one entry with
// no outline, picked in the bar), with the earlier ?pane=stacked and ?sidebar=0 read as stacked and embedded;
// ?examples=block|tab|sidebar puts examples with each section, behind a tab or in a column ('panel', the earlier name
// of 'sidebar', is read as it), until the Style popup's Examples picks another; ?showSchemas=1 lists the schemas,
// types and messages too (?showSchemas=0 hides them; without it, the format's default); ?links=0 removes the Links tab
// beside the examples (the schemas an operation uses, what uses a schema); ?worker=0 runs conversion, comparison and the lines on the page (time-sliced); ?scroll=standard|preview
// the viewer's own scrollbar (default: the page-wide style's, the Style popup's Scrollbar); ?stackMaxWidth=960 centres
// the stacks within a width (px or a CSS length); ?wordDiff=0 shows a changed description whole instead of only its
// changed words marked (the changes bar's By words off); ?changeMarks=added-removed colours a replaced value as removed
// and added instead of the changed colour (the Style popup's Changes); ?history=0 takes away the demo's history
// provider (history.ts: the History tab and history mode on each example's own versions), answering after
// ?historyDelay= ms (default 300), until the Style popup's History turns it off. The hash
// holds the example (#example=<id>) beside the viewer's own entry and mode.
// Hooks for the harnesses: `window.viewer` (the viewer), `#status` ("… loaded in N ms" once a document is ready, in
// the status bar).
// the viewer's stylesheet, imported as a host does (`import 'api-doc-viewer/style.css'`)
import '../../../../src/dom/styles.css'
import '../../../../src/lines/lines.css'
import {
  type ChangeMarks,
  createSession,
  createViewer,
  type ExamplesAt,
  type Group,
  type Mode,
  type Theme,
  type Viewer,
} from '../../../../src'
import type { ApiFile } from '../../../../src/core/files'
import type { ApiInput } from '../../../../src/core/types'
import { DOCS_LINK_RULES } from '../../examples/links-example'
import { examples, type PortalExample } from '../examples'
import { demoHistory } from './history'
import { mountStatusBar } from './statusbar'
import { mountToolbar } from './toolbar'

export interface DemoOptions {
  /** the viewer's theme (the portal's appearance); default the system setting */
  theme?: Theme
}

export interface Demo {
  setTheme(theme: Theme): void
  destroy(): void
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const FILES = '.json,.yaml,.yml,.graphql,.gql,.proto'

const CUSTOM = 'custom'

const BAR = `
  <div id="toolbar"></div>
  <div id="viewer" class="viewer-demo-host"></div>
  <div id="statusbar"></div>
`

/** the demo's layouts: the outline beside one entry, every entry stacked, or one entry picked in the bar */
type DemoLayout = 'sidebar' | 'stacked' | 'embedded'
const LAYOUTS: [DemoLayout, string, string][] = [
  ['sidebar', 'Sidebar', 'The outline beside one entry at a time'],
  ['stacked', 'Stacked', 'Every entry one under another, no outline'],
  ['embedded', 'Embedded', 'One entry, no outline: pick it in the bar'],
]
/** a layout as the viewer's axes */
const AXES: Record<DemoLayout, { pane: 'single' | 'stacked'; hideSidebar: boolean }> = {
  sidebar: { pane: 'single', hideSidebar: false },
  stacked: { pane: 'stacked', hideSidebar: true },
  embedded: { pane: 'single', hideSidebar: true },
}
/** the entries that stay with show schemas off: what a client calls, and the document and its files */
const CALLABLE = new Set(['operation', 'webhook', 'async-operation', 'rpc', 'graphql-field', 'document', 'file'])

/** the demo's controls at the start of the bar: the example, or your files; embedded, the entry */
const LEAD = `
  <select id="example" aria-label="Example"></select>
  <span class="dtb-files" hidden>
    <label class="dtb-btn dtb-file" title="The earlier version (leave empty to show one document)"><input id="before-file" type="file" multiple accept="${FILES}" /><span class="dtb-file-k">Before</span><span class="dtb-file-n">choose a file</span></label>
    <label class="dtb-btn dtb-file" title="The later version, or the only document"><input id="after-file" type="file" multiple accept="${FILES}" /><span class="dtb-file-k">After</span><span class="dtb-file-n">choose a file</span></label>
  </span>
  <select id="entry" class="dtb-entry" aria-label="Entry" hidden></select>`

/** the layout switch, after the lead (in the bar's More menu on a phone) */
const LAYOUT = `<span class="dtb-seg dtb-layout" role="group" aria-label="Layout">${LAYOUTS.map(([v, t, title]) => `<button type="button" data-layout="${v}" title="${esc(title)}">${esc(t)}</button>`).join('')}</span>`

/** the demo's settings in the Style popup's Viewer section */
const SETTINGS = `
  <button type="button" id="show-schemas" class="avsb-tg" title="List the schemas, types and messages too, not only what a client calls"><span class="kn" aria-hidden="true"></span>Show schemas</button>
  <button type="button" id="show-links" class="avsb-tg" title="A Links tab beside the examples: the schemas an operation uses, what uses a schema"><span class="kn" aria-hidden="true"></span>Links tab</button>
  <button type="button" id="show-history" class="avsb-tg" title="A History tab with the example's versions (a sample history): view one, or compare two"><span class="kn" aria-hidden="true"></span>History</button>
  <span class="avsb-f" title="How a replaced value is coloured in the changes"><span class="avsb-n" aria-hidden="true">Changes</span><span class="avsb-seg" id="change-marks" role="group" aria-label="Changes"><button type="button" data-marks="changed" title="A replaced value in a colour of its own on both sides">Changed</button><button type="button" data-marks="added-removed" title="A replaced value as removed (old) and added (new)">Added / removed</button></span></span>`

/** mount the demo into `root` (the page's element); it reads and keeps its settings in the URL */
export async function mountDemo(root: HTMLElement, opts: DemoOptions = {}): Promise<Demo> {
  root.innerHTML = BAR
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T
  // the demo's own controls: made once, placed in the bar and its popup each time the viewer is made
  const lead = document.createElement('span')
  lead.className = 'dtb-lead-demo'
  lead.style.display = 'contents'
  lead.innerHTML = LEAD
  const layoutBox = document.createElement('span')
  layoutBox.style.display = 'contents'
  layoutBox.innerHTML = LAYOUT
  const settings = document.createElement('span')
  settings.style.display = 'contents'
  settings.innerHTML = SETTINGS
  const status = document.createElement('span')
  status.id = 'status'
  status.className = 'dsb-load'
  const select = lead.querySelector<HTMLSelectElement>('#example')!
  const filesEl = lead.querySelector<HTMLElement>('.dtb-files')!
  const beforeFile = lead.querySelector<HTMLInputElement>('#before-file')!
  const afterFile = lead.querySelector<HTMLInputElement>('#after-file')!
  const showSchemasEl = settings.querySelector<HTMLButtonElement>('#show-schemas')!
  const showLinksEl = settings.querySelector<HTMLButtonElement>('#show-links')!
  const showHistoryEl = settings.querySelector<HTMLButtonElement>('#show-history')!
  const changeMarksEl = settings.querySelector<HTMLElement>('#change-marks')!
  const host = $('#viewer')
  let theme: Theme = opts.theme ?? 'system'

  const list: PortalExample[] = await examples()
  const groups = [...new Set(list.map((e) => e.group))]
  select.innerHTML =
    groups
      .map(
        (g) =>
          `<optgroup label="${esc(g)}">${list
            .filter((e) => e.group === g)
            .map((e) => `<option value="${esc(e.id)}">${esc(e.label)}</option>`)
            .join('')}</optgroup>`,
      )
      .join('') + `<option value="${CUSTOM}">Your files…</option>`

  const q = new URLSearchParams(location.search)
  const setQuery = (k: string, v: string | undefined) => {
    const u = new URL(location.href)
    if (v === undefined) u.searchParams.delete(k)
    else u.searchParams.set(k, v)
    history.replaceState(history.state, '', u)
  }
  // one session for the viewer: one worker, the document parsed once
  const session = createSession(undefined, { worker: q.get('worker') !== '0' })
  const examplesAt = (v: string | null): ExamplesAt =>
    v === 'panel' ? 'sidebar' : v === 'block' || v === 'tab' || v === 'sidebar' ? v : 'style'
  const scroll = q.get('scroll')
  const stackMaxWidth = q.get('stackMaxWidth')
  // ?wordDiff=0: changed descriptions whole, not by words (the changes bar's By words keeps it in the URL)
  let wordDiff = q.get('wordDiff') !== '0'
  // ?changeMarks=added-removed: a replaced value as removed and added (the Style popup's Changes keeps it in the URL)
  let changeMarks: ChangeMarks = q.get('changeMarks') === 'added-removed' ? 'added-removed' : 'changed'
  const showMarks = () =>
    changeMarksEl
      .querySelectorAll<HTMLElement>('[data-marks]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.marks === changeMarks)))
  // the viewer's settings from the URL (afterwards the viewer keeps them; made again, it starts from them). The layout:
  // ?layout=sidebar|stacked|embedded; the earlier ?pane=stacked and ?sidebar=0 (the perf and scroll harnesses use them)
  // are read as stacked and embedded
  const qLayout = q.get('layout')
  let layout: DemoLayout =
    qLayout === 'stacked' || qLayout === 'embedded' || qLayout === 'sidebar'
      ? qLayout
      : q.get('pane') === 'stacked'
        ? 'stacked'
        : q.get('sidebar') === '0'
          ? 'embedded'
          : 'sidebar'
  setQuery('pane', undefined)
  setQuery('sidebar', undefined)
  setQuery('layout', layout === 'sidebar' ? undefined : layout)
  const layoutEl = layoutBox.querySelector<HTMLElement>('.dtb-layout')!
  const entryEl = lead.querySelector<HTMLSelectElement>('#entry')!
  /** the layout the viewer's axes show (a stack is the stacked layout whatever the outline) */
  const layoutOf = (st: { pane: string; sidebar: boolean }): DemoLayout =>
    st.pane === 'stacked' ? 'stacked' : st.sidebar ? 'sidebar' : 'embedded'
  const examplesOpt = examplesAt(q.get('examples'))
  // ?showSchemas=1|0 (without it, the format's default)
  const sq = q.get('showSchemas')
  let showSchemas: boolean | undefined = sq === '1' ? true : sq === '0' ? false : undefined
  /** whether schemas are hidden now, as the viewer says (its sidebar's Show schemas changes it too) */
  const schemasHidden = () => !(viewer.outline()?.showSchemas ?? showSchemas)
  const showHidden = () => showSchemasEl.setAttribute('aria-pressed', String(!schemasHidden()))
  // on by default; ?links=0 turns it off
  let showLinks = q.get('links') !== '0'
  showLinksEl.setAttribute('aria-pressed', String(showLinks))
  // on by default (?history=0 turns it off): the demo's provider, on the example shown now; ?historyDelay= ms before each answer
  let shown: PortalExample | undefined
  const historyDelay = Number(q.get('historyDelay') ?? 300)
  const historyProvider = demoHistory(() => shown, Number.isFinite(historyDelay) ? historyDelay : 300)
  let historyOn = q.get('history') !== '0'
  showHistoryEl.setAttribute('aria-pressed', String(historyOn))

  let viewer!: Viewer
  let bars: { destroy(): void }[] = []
  let started = 0
  /** the viewer and its bars */
  function mount(): void {
    for (const b of bars.splice(0)) b.destroy()
    viewer?.destroy()
    viewer = createViewer(host, {
      session,
      routing: 'hash',
      // ticket ids AV-<n> in descriptions open that issue (the docs-links example)
      links: { rules: DOCS_LINK_RULES },
      ...AXES[layout],
      examples: examplesOpt,
      ...(showSchemas !== undefined ? { showSchemas } : {}),
      ...(showLinks ? { showLinks } : {}),
      ...(historyOn ? { history: historyProvider } : {}),
      theme,
      // ?scroll=standard|preview: the viewer's own scrollbar; without it the viewer follows the page-wide style (the toolbar's Scrollbar)
      ...(scroll === 'standard' || scroll === 'preview' ? { scroll } : {}),
      // ?stackMaxWidth=960 (px or a CSS length): the stacks' content centred within it
      ...(stackMaxWidth ? { stackMaxWidth: /^\d+$/.test(stackMaxWidth) ? Number(stackMaxWidth) : stackMaxWidth } : {}),
      ...(wordDiff ? {} : { disableWordDiff: true }),
      ...(changeMarks === 'changed' ? {} : { changeMarks }),
    })
    // the viewer's bars, the demo's own on the viewer's API: the one bar (the example, title, modes, expand /
    // collapse, the Style popup with every setting; no theme button: the theme follows the portal's) and the status bar (stats, load time, keys)
    bars = [
      mountToolbar($('#toolbar'), viewer, { lead, extra: layoutBox, settings, theme: false }),
      mountStatusBar($('#statusbar'), viewer, { extra: status }),
    ]
    // the layout and the settings changed in the popup are kept in the URL; the entry picker follows the navigation
    let entriesOf = ''
    viewer.on('state', (st) => {
      const l = layoutOf(st)
      if (l !== layout) setQuery('layout', (layout = l) === 'sidebar' ? undefined : l)
      showLayout()
      // the mode or Show schemas changed: the picker's entries again
      const of = `${st.mode}:${schemasHidden()}`
      if (entriesOf !== of) entriesOf = fillEntries(st.mode) ? of : ''
      entryEl.value = st.entry ?? ''
      showHidden()
      if (st.wordDiff !== wordDiff) setQuery('wordDiff', (wordDiff = st.wordDiff) ? undefined : '0')
      if (st.changeMarks !== changeMarks) setQuery('changeMarks', (changeMarks = st.changeMarks) === 'changed' ? undefined : changeMarks)
      showMarks()
      // the Style popup's Examples handed the placement back to the style: ?examples no longer applies
      if (st.examples === 'style' && new URL(location.href).searchParams.has('examples')) setQuery('examples', undefined)
    })
    viewer.on('error', (e) => (status.textContent = `${e.kind}: ${e.message}`))
    viewer.on('ready', (e) => {
      status.textContent = `${e.format} loaded in ${(performance.now() - started).toFixed(0)} ms (round trip incl. worker)`
      // another document: its entries
      const st = viewer.state()
      entriesOf = fillEntries(st.mode) ? `${st.mode}:${schemasHidden()}` : ''
      entryEl.value = st.entry ?? ''
      showHidden()
    })
    ;(window as unknown as { viewer?: Viewer }).viewer = viewer
  }
  mount()

  // ---- the layout, and the entry picker of the embedded layout
  function showLayout(): void {
    layoutEl.querySelectorAll<HTMLElement>('[data-layout]').forEach((b) => b.classList.toggle('dtb-on', b.dataset.layout === layout))
    entryEl.hidden = layout !== 'embedded'
  }
  layoutEl.addEventListener('click', (e) => {
    const l = ((e.target as HTMLElement).closest('[data-layout]') as HTMLElement | null)?.dataset.layout as DemoLayout | undefined
    if (!l || l === layout) return
    viewer.setPane(AXES[l].pane)
    viewer.setSidebar(!AXES[l].hideSidebar)
  })
  /**
   * The entry picker: the overview, then the document's entries as the outline groups them (its first grouping, one
   * option group per group, nested groups named by their path), the entries of no group last; schemas left out with
   * hide schemas on. Returns whether the outline was there to read.
   */
  function fillEntries(mode: Mode): boolean {
    const o = session.outline(mode)
    if (!o) return false
    // the document's own entry is the overview (as the sidebar's Overview row)
    const keep = (id: string) => {
      const e = o.entries.get(id)
      const overview = e?.kind === 'document' || (o.format === 'jsonschema' && id === 'root')
      return !!e && !overview && (!schemasHidden() || CALLABLE.has(e.kind))
    }
    const seen = new Set<string>()
    const opt = (id: string) => {
      seen.add(id)
      return `<option value="${esc(id)}">${esc(o.entries.get(id)!.title)}</option>`
    }
    let html = '<option value="">Overview</option>'
    const walk = (gs: Group[], path: string[]) => {
      for (const g of gs) {
        const ids = g.entries.filter(keep)
        if (ids.length) html += `<optgroup label="${esc([...path, g.label].join(' / '))}">${ids.map(opt).join('')}</optgroup>`
        walk(g.children, [...path, g.label])
      }
    }
    walk(o.groups[o.groupings[0] ?? ''] ?? [], [])
    const rest = [...o.entries.keys()].filter((id) => !seen.has(id) && keep(id))
    if (rest.length) html += `<optgroup label="Other">${rest.map(opt).join('')}</optgroup>`
    entryEl.innerHTML = html
    return true
  }
  entryEl.addEventListener('change', () => viewer.navigate({ entry: entryEl.value || undefined }))
  showLayout()

  // ---- show schemas, from the popup's Viewer section
  showSchemasEl.addEventListener('click', () => {
    showSchemas = schemasHidden()
    setQuery('showSchemas', showSchemas ? '1' : '0')
    viewer.setShowSchemas(showSchemas)
    showHidden()
  })

  // ---- the Links tab, from the popup's Viewer section
  showLinksEl.addEventListener('click', () => {
    showLinks = !showLinks
    setQuery('links', showLinks ? undefined : '0')
    viewer.setShowLinks(showLinks)
    showLinksEl.setAttribute('aria-pressed', String(showLinks))
  })

  // ---- the History tab (the demo's provider), from the popup's Viewer section
  showHistoryEl.addEventListener('click', () => {
    historyOn = !historyOn
    setQuery('history', historyOn ? undefined : '0')
    viewer.setHistory(historyOn ? historyProvider : undefined)
    showHistoryEl.setAttribute('aria-pressed', String(historyOn))
  })

  // ---- how a replaced value is coloured, from the popup's Viewer section
  changeMarksEl.addEventListener('click', (e) => {
    const m = ((e.target as HTMLElement).closest('[data-marks]') as HTMLElement | null)?.dataset.marks
    if (m === 'changed' || m === 'added-removed') viewer.setChangeMarks(m)
  })
  showMarks()

  // ---- an example, or the files given
  async function load(id: string): Promise<void> {
    const ex = list.find((e) => e.id === id) ?? list[0]!
    shown = ex
    status.textContent = 'loading…'
    started = performance.now()
    const params = new URLSearchParams(location.hash.slice(1))
    if (params.get('example') !== ex.id) {
      params.delete('entry')
      params.delete('mode')
      params.set('example', ex.id)
      history.replaceState(history.state, '', `#${params}`)
    }
    if (ex.before) {
      const [before, after] = await Promise.all([ex.before(), ex.after()])
      await viewer.setCompare(before, after, ex.labels, ex.pairs ? { pairs: ex.pairs } : undefined)
    } else await viewer.setSource(await ex.after())
  }
  // an example, or your files: their inputs show and load once a file is chosen
  select.addEventListener('change', () => {
    filesEl.hidden = select.value !== CUSTOM
    if (select.value === CUSTOM) void loadFiles()
    else void load(select.value)
  })

  /**
   * The files chosen: one document, the .proto files of one package together, or several documents (one workspace,
   * each file a group; `$ref`s between them resolve by their names)
   */
  async function filesInput(files: FileList): Promise<ApiInput | ApiFile[]> {
    const all = [...files]
    const protos = all.filter((f) => f.name.endsWith('.proto'))
    const others = all.filter((f) => !f.name.endsWith('.proto'))
    const one = async (f: File): Promise<ApiInput> =>
      /\.(graphql|gql)$/.test(f.name) ? { graphql: await f.text() } : { text: await f.text(), name: f.name }
    const proto = async (): Promise<ApiInput> => ({
      proto: Object.fromEntries(await Promise.all(protos.map(async (f) => [f.name, await f.text()]))),
    })
    if (!others.length) return proto()
    if (others.length === 1 && !protos.length) return one(others[0]!)
    const list: ApiFile[] = await Promise.all(others.map(async (f) => ({ path: f.name, source: await one(f) })))
    if (protos.length) list.push({ path: protos.length === 1 ? protos[0]!.name : 'proto', source: await proto() })
    return list
  }
  /** what a file button shows: the name, or the first name and how many more */
  const label = (files: FileList) => (files.length > 1 ? `${files.length} files` : files[0]!.name)
  async function loadFiles(): Promise<void> {
    if (!afterFile.files?.length) return
    status.textContent = 'loading files…'
    // your files have no history
    shown = undefined
    started = performance.now()
    const after = await filesInput(afterFile.files)
    if (beforeFile.files?.length)
      await viewer.setCompare(await filesInput(beforeFile.files), after, [label(beforeFile.files), label(afterFile.files)])
    else await viewer.setSource(after)
  }
  // a file button shows the files chosen
  const named = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])]
    input.parentElement!.querySelector('.dtb-file-n')!.textContent = files.length
      ? files.length > 1
        ? `${files[0]!.name} +${files.length - 1}`
        : files[0]!.name
      : 'choose a file'
  }
  beforeFile.addEventListener('change', () => {
    named(beforeFile)
    void loadFiles()
  })
  afterFile.addEventListener('change', () => {
    named(afterFile)
    void loadFiles()
  })

  const initial = new URLSearchParams(location.hash.slice(1)).get('example')
  select.value = initial && list.some((e) => e.id === initial) ? initial : list[0]!.id
  void load(select.value)

  return {
    setTheme(t) {
      theme = t
      viewer.setTheme(t)
    },
    destroy() {
      for (const b of bars.splice(0)) b.destroy()
      viewer.destroy()
      session.destroy()
      if ((window as unknown as { viewer?: Viewer }).viewer === viewer) delete (window as unknown as { viewer?: Viewer }).viewer
      root.innerHTML = ''
    },
  }
}
