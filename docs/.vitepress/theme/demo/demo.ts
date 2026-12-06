// The portal's demo page (docs/demo.md, ViewerDemo.vue): any example, or your own files (one document, or two versions
// to compare), in a full-size viewer between the demo's bars (toolbar.ts, statusbar.ts), with an embedded shell on the
// same session. Built on the package's public API only.
//
// URL parameters (the perf and scroll harnesses in test/perf/ use them): ?pane=stacked draws every entry stacked;
// ?sidebar=0 hides the outline; ?examples=inline|block|tab|sidebar puts examples in the lines, with each
// section, behind a tab or in a column ('panel', the earlier name of 'sidebar', is read as it); ?hideSchemas=1 lists
// only what a client calls; ?worker=0 runs conversion, comparison and the lines on the page (time-sliced);
// ?scroll=standard|preview the viewer's own scrollbar (default: the page-wide style's, the toolbar's Preview / Bar);
// ?stackMaxWidth=960 centres the stacks within a width (px or a CSS length); ?embed=<pointer> opens the embedded shell
// under the viewer. The hash holds the example (#example=<id>) beside the viewer's own entry and mode.
// Hooks for the harnesses: `window.viewer` (the viewer), `#status` ("… loaded in N ms" once a document is ready).
// the viewer's stylesheet, imported as a host does (`import 'api-doc-viewer/style.css'`)
import '../../../../src/dom/styles.css'
import '../../../../src/lines/lines.css'
import { createEmbed, createSession, createViewer, type Embed, type ExamplesAt, type Theme, type Viewer } from '../../../../src'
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

const BAR = `
  <div class="viewer-demo-bar">
    <label>Example <select id="example"></select></label>
    <label id="show-label" title="A comparison's changes, or the documentation of its after version">Show <select id="show"><option value="changes">changes</option><option value="docs">documentation</option></select></label>
    <label title="Layout axis: one entry at a time, or every entry stacked">Pane <select id="pane"><option value="single">single</option><option value="stacked">stacked</option></select></label>
    <label class="viewer-demo-check" title="Layout axis: the outline beside the entries"><input id="sidebar" type="checkbox" checked /> sidebar</label>
    <label title="Layout axis: where examples go">Examples <select id="examples"><option value="style">as the style</option><option value="inline">inline</option><option value="block">block</option><option value="tab">tab</option><option value="sidebar">column</option></select></label>
    <label class="viewer-demo-check" title="List only what a client calls: no entries for schemas and types"><input id="hide-schemas" type="checkbox" /> hide schemas</label>
    <span class="viewer-demo-files">
      <label title="Before document (optional: leave empty for docs only)">Your files: before <input id="before-file" type="file" multiple accept="${FILES}" /></label>
      <label title="After document (or the only document)">after <input id="after-file" type="file" multiple accept="${FILES}" /></label>
    </span>
    <label title="The embedded shell on the same session: a JSON pointer (#/paths/~1pets/get, #/components/schemas/Pet, # for the whole document)">Embed <input id="pointer" type="text" placeholder="#/components/schemas/Pet" /></label>
    <button id="embed-close" type="button" title="Close the embed">×</button>
    <span id="status" class="viewer-demo-status"></span>
  </div>
  <div id="toolbar"></div>
  <div id="viewer" class="viewer-demo-host"></div>
  <div id="statusbar"></div>
  <div id="embed" class="viewer-demo-embed" hidden></div>`

/** mount the demo into `root` (the page's element); it reads and keeps its settings in the URL */
export async function mountDemo(root: HTMLElement, opts: DemoOptions = {}): Promise<Demo> {
  root.innerHTML = BAR
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T
  const select = $<HTMLSelectElement>('#example')
  const showEl = $<HTMLSelectElement>('#show')
  const showLabel = $('#show-label')
  const beforeFile = $<HTMLInputElement>('#before-file')
  const afterFile = $<HTMLInputElement>('#after-file')
  const status = $<HTMLSpanElement>('#status')
  const host = $('#viewer')
  const paneEl = $<HTMLSelectElement>('#pane')
  const sidebarEl = $<HTMLInputElement>('#sidebar')
  const examplesEl = $<HTMLSelectElement>('#examples')
  const hideSchemasEl = $<HTMLInputElement>('#hide-schemas')
  const pointerEl = $<HTMLInputElement>('#pointer')
  const embedHost = $('#embed')
  let theme: Theme = opts.theme ?? 'system'

  const list: PortalExample[] = await examples()
  const groups = [...new Set(list.map((e) => e.group))]
  select.innerHTML = groups
    .map(
      (g) =>
        `<optgroup label="${esc(g)}">${list
          .filter((e) => e.group === g)
          .map((e) => `<option value="${esc(e.id)}">${esc(e.label)}</option>`)
          .join('')}</optgroup>`,
    )
    .join('')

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
    v === 'panel' ? 'sidebar' : v === 'inline' || v === 'block' || v === 'tab' || v === 'sidebar' ? v : 'style'
  const scroll = q.get('scroll')
  const stackMaxWidth = q.get('stackMaxWidth')
  paneEl.value = q.get('pane') === 'stacked' ? 'stacked' : 'single'
  sidebarEl.checked = q.get('sidebar') !== '0'
  examplesEl.value = examplesAt(q.get('examples'))
  hideSchemasEl.checked = q.get('hideSchemas') === '1'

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
      pane: paneEl.value === 'stacked' ? 'stacked' : 'single',
      sidebar: sidebarEl.checked,
      examples: examplesAt(examplesEl.value),
      hideSchemas: hideSchemasEl.checked,
      theme,
      // ?scroll=standard|preview: the viewer's own scrollbar; without it the viewer follows the page-wide style (the toolbar's Scrollbar)
      ...(scroll === 'standard' || scroll === 'preview' ? { scroll } : {}),
      // ?stackMaxWidth=960 (px or a CSS length): the stacks' content centred within it
      ...(stackMaxWidth ? { stackMaxWidth: /^\d+$/.test(stackMaxWidth) ? Number(stackMaxWidth) : stackMaxWidth } : {}),
    })
    // the viewer's bars, the demo's own on the viewer's API: the toolbar (title, modes, panes, layouts, change types,
    // hide unchanged, expand / collapse, scrollbar, style, theme) and the status bar (stats, keys)
    bars = [mountToolbar($('#toolbar'), viewer), mountStatusBar($('#statusbar'), viewer)]
    // the bar's Single / Stacked and the Pane select stay one setting
    viewer.on('state', (st) => {
      if (paneEl.value !== st.pane) {
        paneEl.value = st.pane
        setQuery('pane', st.pane === 'stacked' ? 'stacked' : undefined)
      }
    })
    viewer.on('error', (e) => (status.textContent = `${e.kind}: ${e.message}`))
    viewer.on(
      'ready',
      (e) => (status.textContent = `${e.format} loaded in ${(performance.now() - started).toFixed(0)} ms (round trip incl. worker)`),
    )
    ;(window as unknown as { viewer?: Viewer }).viewer = viewer
  }
  mount()

  // ---- the layout axes and the embed, from the demo bar
  paneEl.addEventListener('change', () => {
    viewer.setPane(paneEl.value === 'stacked' ? 'stacked' : 'single')
    setQuery('pane', paneEl.value === 'stacked' ? 'stacked' : undefined)
  })
  sidebarEl.addEventListener('change', () => {
    viewer.setSidebar(sidebarEl.checked)
    setQuery('sidebar', sidebarEl.checked ? undefined : '0')
  })
  examplesEl.addEventListener('change', () => {
    const v = examplesAt(examplesEl.value)
    viewer.setExamples(v)
    setQuery('examples', v === 'style' ? undefined : v)
  })
  hideSchemasEl.addEventListener('change', () => {
    setQuery('hideSchemas', hideSchemasEl.checked ? '1' : undefined)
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
  pointerEl.addEventListener('change', () => {
    const v = pointerEl.value.trim()
    showEmbed(v ? v : null)
  })
  $('#embed-close').addEventListener('click', () => {
    pointerEl.value = ''
    showEmbed(null)
  })
  showEmbed(q.has('embed') ? (q.get('embed') ?? '') : null)

  // ---- an example, or the files given
  /** what is loaded now: an example by id, or the files */
  let source: 'example' | 'files' = 'example'
  async function load(id: string): Promise<void> {
    source = 'example'
    const ex = list.find((e) => e.id === id) ?? list[0]!
    showLabel.hidden = !ex.before
    status.textContent = 'loading…'
    started = performance.now()
    const params = new URLSearchParams(location.hash.slice(1))
    if (params.get('example') !== ex.id) {
      params.delete('entry')
      params.delete('mode')
      params.set('example', ex.id)
      history.replaceState(history.state, '', `#${params}`)
    }
    if (ex.before && showEl.value === 'changes') {
      const [before, after] = await Promise.all([ex.before(), ex.after()])
      await viewer.setCompare(before, after, ex.labels)
    } else await viewer.setSource(await ex.after())
  }
  select.addEventListener('change', () => void load(select.value))
  showEl.addEventListener('change', () => void load(select.value))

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
  beforeFile.addEventListener('change', () => void loadFiles())
  afterFile.addEventListener('change', () => void loadFiles())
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
