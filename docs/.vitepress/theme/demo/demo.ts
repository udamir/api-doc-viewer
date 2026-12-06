// The portal's demo page (docs/demo.md, ViewerDemo.vue): any example, or your own files (one document, or two versions
// to compare), in a full-size viewer between the demo's bars (toolbar.ts, statusbar.ts), with an embedded shell on the
// same session. One bar: the example picker (or your files, before and after) and the layout first, then the viewer's
// toolbar; the other settings are in its Style popup. Built on the package's public API only.
//
// URL parameters (the perf and scroll harnesses in test/perf/ use them): ?layout=stacked|embedded (the bar's Layout:
// default sidebar, the outline beside one entry; stacked, every entry stacked with no outline; embedded, one entry with
// no outline, picked in the bar), with the earlier ?pane=stacked and ?sidebar=0 read as stacked and embedded;
// ?examples=block|tab|sidebar puts examples with each section, behind a tab or in a column ('panel', the earlier name
// of 'sidebar', is read as it), until the Style popup's Examples picks another; ?hideSchemas=1 lists only what a
// client calls; ?worker=0 runs conversion, comparison and the lines on the page (time-sliced); ?scroll=standard|preview
// the viewer's own scrollbar (default: the page-wide style's, the Style popup's Scrollbar); ?stackMaxWidth=960 centres
// the stacks within a width (px or a CSS length); ?embed=<pointer> opens the embedded shell under the viewer. The hash
// holds the example (#example=<id>) beside the viewer's own entry and mode.
// Hooks for the harnesses: `window.viewer` (the viewer), `#status` ("… loaded in N ms" once a document is ready, in
// the status bar).
// the viewer's stylesheet, imported as a host does (`import 'api-doc-viewer/style.css'`)
import '../../../../src/dom/styles.css'
import '../../../../src/lines/lines.css'
import {
  createEmbed,
  createSession,
  createViewer,
  type Embed,
  type ExamplesAt,
  type Group,
  type Mode,
  type Theme,
  type Viewer,
} from '../../../../src'
import type { ApiInput } from '../../../../src/core/types'
import { examples, type PortalExample } from '../examples'
import { mountStatusBar } from './statusbar'
import { mountToolbar } from './toolbar'

export interface DemoOptions {
  /** the viewer's and the embed's theme (the portal's appearance); default the system setting */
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
  <div id="embed" class="viewer-demo-embed" hidden></div>`

/** the demo's layouts: the outline beside one entry, every entry stacked, or one entry picked in the bar */
type DemoLayout = 'sidebar' | 'stacked' | 'embedded'
const LAYOUTS: [DemoLayout, string, string][] = [
  ['sidebar', 'Sidebar', 'The outline beside one entry at a time'],
  ['stacked', 'Stacked', 'Every entry one under another, no outline'],
  ['embedded', 'Embedded', 'One entry, no outline: pick it in the bar'],
]
/** a layout as the viewer's axes */
const AXES: Record<DemoLayout, { pane: 'single' | 'stacked'; sidebar: boolean }> = {
  sidebar: { pane: 'single', sidebar: true },
  stacked: { pane: 'stacked', sidebar: false },
  embedded: { pane: 'single', sidebar: false },
}
/** the entries that stay with hide schemas on: what a client calls, and the document and its files */
const CALLABLE = new Set(['operation', 'webhook', 'async-operation', 'rpc', 'graphql-field', 'document', 'file'])

/** the demo's controls at the start of the bar: the example, or your files; the layout and, embedded, the entry */
const LEAD = `
  <select id="example" aria-label="Example"></select>
  <span class="dtb-files" hidden>
    <label class="dtb-btn dtb-file" title="The earlier version (leave empty to show one document)"><input id="before-file" type="file" multiple accept="${FILES}" /><span class="dtb-file-k">Before</span><span class="dtb-file-n">choose a file</span></label>
    <label class="dtb-btn dtb-file" title="The later version, or the only document"><input id="after-file" type="file" multiple accept="${FILES}" /><span class="dtb-file-k">After</span><span class="dtb-file-n">choose a file</span></label>
  </span>
  <span class="dtb-seg dtb-layout" role="group" aria-label="Layout">${LAYOUTS.map(([v, t, title]) => `<button type="button" data-layout="${v}" title="${esc(title)}">${esc(t)}</button>`).join('')}</span>
  <select id="entry" class="dtb-entry" aria-label="Entry" hidden></select>`

/** the demo's settings in the Style popup's Viewer section */
const SETTINGS = `
  <button type="button" id="hide-schemas" class="avsb-tg" title="List only what a client calls: no entries for schemas and types"><span class="kn" aria-hidden="true"></span>Hide schemas</button>
  <span class="avsb-f" title="The embedded shell on the same session: a JSON pointer (#/paths/~1pets/get, #/components/schemas/Pet, # for the whole document)"><span class="avsb-n">Embed</span><input id="pointer" type="text" placeholder="#/components/schemas/Pet" aria-label="Embed a JSON pointer" /></span>`

/** mount the demo into `root` (the page's element); it reads and keeps its settings in the URL */
export async function mountDemo(root: HTMLElement, opts: DemoOptions = {}): Promise<Demo> {
  root.innerHTML = BAR
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T
  // the demo's own controls: made once, placed in the bar and its popup each time the viewer is made
  const lead = document.createElement('span')
  lead.className = 'dtb-lead-demo'
  lead.style.display = 'contents'
  lead.innerHTML = LEAD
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
  const hideSchemasEl = settings.querySelector<HTMLButtonElement>('#hide-schemas')!
  const pointerEl = settings.querySelector<HTMLInputElement>('#pointer')!
  const host = $('#viewer')
  const embedHost = $('#embed')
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
  // one session for the viewer and the embed: one worker, the document parsed once
  const session = createSession(undefined, { worker: q.get('worker') !== '0' })
  const examplesAt = (v: string | null): ExamplesAt =>
    v === 'panel' ? 'sidebar' : v === 'block' || v === 'tab' || v === 'sidebar' ? v : 'style'
  const scroll = q.get('scroll')
  const stackMaxWidth = q.get('stackMaxWidth')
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
  const layoutEl = lead.querySelector<HTMLElement>('.dtb-layout')!
  const entryEl = lead.querySelector<HTMLSelectElement>('#entry')!
  /** the layout the viewer's axes show (a stack is the stacked layout whatever the outline) */
  const layoutOf = (st: { pane: string; sidebar: boolean }): DemoLayout =>
    st.pane === 'stacked' ? 'stacked' : st.sidebar ? 'sidebar' : 'embedded'
  const examplesOpt = examplesAt(q.get('examples'))
  let hideSchemas = q.get('hideSchemas') === '1'
  hideSchemasEl.setAttribute('aria-pressed', String(hideSchemas))

  let viewer!: Viewer
  let bars: { destroy(): void }[] = []
  let started = 0
  /** the viewer and its bars; made again when an option that has no setter changes (hide schemas) */
  function mount(): void {
    for (const b of bars.splice(0)) b.destroy()
    viewer?.destroy()
    viewer = createViewer(host, {
      session,
      routing: 'hash',
      ...AXES[layout],
      examples: examplesOpt,
      hideSchemas,
      theme,
      // ?scroll=standard|preview: the viewer's own scrollbar; without it the viewer follows the page-wide style (the toolbar's Scrollbar)
      ...(scroll === 'standard' || scroll === 'preview' ? { scroll } : {}),
      // ?stackMaxWidth=960 (px or a CSS length): the stacks' content centred within it
      ...(stackMaxWidth ? { stackMaxWidth: /^\d+$/.test(stackMaxWidth) ? Number(stackMaxWidth) : stackMaxWidth } : {}),
    })
    // the viewer's bars, the demo's own on the viewer's API: the one bar (the example, title, modes, expand /
    // collapse, the Style popup with every setting; no theme button: the theme follows the portal's) and the status bar (stats, load time, keys)
    bars = [
      mountToolbar($('#toolbar'), viewer, { lead, settings, theme: false }),
      mountStatusBar($('#statusbar'), viewer, { extra: status }),
    ]
    // the layout and the settings changed in the popup are kept in the URL; the entry picker follows the navigation
    let entriesOf = ''
    viewer.on('state', (st) => {
      const l = layoutOf(st)
      if (l !== layout) setQuery('layout', (layout = l) === 'sidebar' ? undefined : l)
      showLayout()
      if (entriesOf !== st.mode) entriesOf = fillEntries(st.mode) ? st.mode : ''
      entryEl.value = st.entry ?? ''
      // the Style popup's Examples handed the placement back to the style: ?examples no longer applies
      if (st.examples === 'style' && new URL(location.href).searchParams.has('examples')) setQuery('examples', undefined)
    })
    viewer.on('error', (e) => (status.textContent = `${e.kind}: ${e.message}`))
    viewer.on('ready', (e) => {
      status.textContent = `${e.format} loaded in ${(performance.now() - started).toFixed(0)} ms (round trip incl. worker)`
      // another document: its entries
      const st = viewer.state()
      entriesOf = fillEntries(st.mode) ? st.mode : ''
      entryEl.value = st.entry ?? ''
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
    viewer.setSidebar(AXES[l].sidebar)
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
      return !!e && !overview && (!hideSchemas || CALLABLE.has(e.kind))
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

  // ---- hide schemas and the embed, from the popup's Viewer section
  hideSchemasEl.addEventListener('click', () => {
    hideSchemas = !hideSchemas
    hideSchemasEl.setAttribute('aria-pressed', String(hideSchemas))
    setQuery('hideSchemas', hideSchemas ? '1' : undefined)
    mount()
    void reload()
  })
  let embed: Embed | undefined
  function showEmbed(pointer: string | null): void {
    embed?.destroy()
    embed = undefined
    embedHost.hidden = pointer === null
    setQuery('embed', pointer ?? undefined)
    if (pointer === null) return
    embed = createEmbed(embedHost, { session, pointer, theme })
    // a type name in the embed is a link: the demo follows it
    embed.on('link', (e) => {
      pointerEl.value = e.pointer
      void embed?.setPointer(e.pointer)
      setQuery('embed', e.pointer)
    })
  }
  pointerEl.value = q.get('embed') ?? ''
  // an empty pointer closes the embed
  pointerEl.addEventListener('change', () => {
    const v = pointerEl.value.trim()
    showEmbed(v ? v : null)
  })
  showEmbed(q.has('embed') ? (q.get('embed') ?? '') : null)

  // ---- an example, or the files given
  /** what is loaded now: an example by id, or the files */
  let source: 'example' | 'files' = 'example'
  async function load(id: string): Promise<void> {
    source = 'example'
    const ex = list.find((e) => e.id === id) ?? list[0]!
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
      await viewer.setCompare(before, after, ex.labels)
    } else await viewer.setSource(await ex.after())
  }
  // an example, or your files: their inputs show and load once a file is chosen
  select.addEventListener('change', () => {
    filesEl.hidden = select.value !== CUSTOM
    if (select.value === CUSTOM) void loadFiles()
    else void load(select.value)
  })

  async function filesInput(files: FileList): Promise<ApiInput> {
    const all = [...files]
    if (all.some((f) => f.name.endsWith('.proto')))
      return { proto: Object.fromEntries(await Promise.all(all.map(async (f) => [f.name, await f.text()]))) }
    if (/\.(graphql|gql)$/.test(all[0]!.name)) return { graphql: await all[0]!.text() }
    return { text: await all[0]!.text(), name: all[0]!.name }
  }
  async function loadFiles(): Promise<void> {
    if (!afterFile.files?.length) return
    source = 'files'
    status.textContent = 'loading files…'
    started = performance.now()
    const after = await filesInput(afterFile.files)
    if (beforeFile.files?.length)
      await viewer.setCompare(await filesInput(beforeFile.files), after, [beforeFile.files[0]!.name, afterFile.files[0]!.name])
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
  const reload = () => (source === 'files' ? loadFiles() : load(select.value))

  const initial = new URLSearchParams(location.hash.slice(1)).get('example')
  select.value = initial && list.some((e) => e.id === initial) ? initial : list[0]!.id
  void load(select.value)

  return {
    setTheme(t) {
      theme = t
      viewer.setTheme(t)
      embed?.setTheme(t)
    },
    destroy() {
      for (const b of bars.splice(0)) b.destroy()
      embed?.destroy()
      viewer.destroy()
      session.destroy()
      if ((window as unknown as { viewer?: Viewer }).viewer === viewer) delete (window as unknown as { viewer?: Viewer }).viewer
      root.innerHTML = ''
    },
  }
}
