/**
 * The main shell: sidebar, entry pane (one entry, or every entry stacked),
 * an examples column, hash routing; fed by a session (its own, or one shared with other shells). Layouts
 * are combinable axes: sidebar on / off × single / stacked × examples inline / panel. It has no toolbar and no status
 * bar: its state (`state()`, `info()`, `stats()`, the `state` and `stats` events) and setters are what a host builds
 * its own bars on.
 */
import type { ApiInput, ChangeGroup, DiffType, EntryRef } from '../core/types'
import { DIFF_TYPES } from '../core/diff-types'
import { type ScrollOption, scrollOptions } from '../lines/minimap'
import { StaticScroller } from '../lines/scroller'
import { onStyle, readStyle } from '../lines/style'
import type { LinesViewOptions } from '../lines/view'
import { createSession, type Mode, type Session, type SessionInfo, versionLabel } from '../session/session'
import { esc } from './html'
import { SidebarPart } from './sidebar'
import {
  type ExamplesAt,
  examplesColumn,
  examplesOption,
  type Layout,
  linesMode,
  outlineOf,
  type Pane,
  type Theme,
  themeOf,
  type ViewerCtx,
  type ViewerEvents,
  type ViewerInfo,
  type ViewerMode,
  type ViewerState,
  type ViewerStats,
} from './viewer/context'
import { EntryHead } from './viewer/entry-head'
import { type EntryPaneHost, EntryPane } from './viewer/entry-pane'
import { ExamplesPane } from './viewer/examples-pane'
import { overviewHeadHtml } from './viewer/overview'
import { OverviewTable } from './viewer/overview-table'
import { readSidebarWidth, SIDEBAR_WIDTH, SidebarResize, writeSidebarWidth } from './viewer/resize'
import { readRoute, writeRoute } from './viewer/routing'
import { StackPane } from './viewer/stack-pane'
import { SKELETON } from './viewer/skeleton'
import { updateStats } from './viewer/stats'

export type { ExamplesAt, Layout, Mode, Pane, Theme, ViewerEvents, ViewerInfo, ViewerMode, ViewerState, ViewerStats }

export interface ViewerOptions {
  /** a session to draw (shared with other shells: not destroyed with the viewer); else the viewer makes its own */
  session?: Session
  source?: ApiInput
  compare?: { before: ApiInput; after: ApiInput; labels?: [string, string] }
  /** its own session: conversion, comparison and the lines in a Web Worker (default true) */
  worker?: boolean
  /** layout axis: the outline beside the entries (default true) */
  sidebar?: boolean
  /**
   * the sidebar's width in px (default 300; 180 to 640): the width it starts with until the reader resizes it. The
   * reader drags the handle on its right edge (or moves it with the arrow keys; a double click goes back to this
   * width); the width they choose is kept page-wide, as the viewer style is, and wins over this option on the next load.
   * `setSidebarWidth` sets it from a host.
   */
  sidebarWidth?: number
  /** layout axis: one entry at a time, or every entry stacked, each a bar that opens in place (default 'single') */
  pane?: Pane
  /**
   * the widest a stack's content is (its bars, open entries and their examples columns), centred: px or a CSS length
   * ('960px', '70rem'); default the pane's whole width. The stacked pane and a document's stack. `setStackMaxWidth`.
   */
  stackMaxWidth?: number | string
  /** layout axis: examples as the viewer style says (default), in the lines, or in a column beside them */
  examples?: ExamplesAt
  layout?: Layout
  filters?: DiffType[]
  hideUnchanged?: boolean
  theme?: Theme
  /** keep entry and mode in location.hash (default 'hash') */
  routing?: 'hash' | 'none'
  /** stacked: entries open at the start (default none) */
  expand?: 'none' | 'all' | 'first'
  /**
   * hide the entries of schemas and types (OpenAPI and AsyncAPI schemas, AsyncAPI messages, Protobuf messages, enums
   * and extensions, GraphQL types) from the outline and the stacks; operations, rpcs, root fields, files and the
   * document stay. Their content still shows where they are used.
   */
  hideSchemas?: boolean
  /**
   * the viewer's keys (default true): `n` / `p` next / previous change and `e` / `E` expand / collapse all while the
   * entry pane or the stack has the focus; `/` and Ctrl / Cmd + F the outline's search while the focus is in the viewer
   */
  keys?: boolean
  /**
   * the scrollbar of every pane of lines: 'preview' a miniature of the lines with the changes highlighted and a box
   * over the part in view (no ticks); 'standard' a thin scrollbar with ticks for the changes (of the change types the
   * filters keep) and the problems; 'none' no bar (the panes still scroll by wheel, keys and touch). `{ mode, width,
   * markers: false }`: its width (px), no ticks. 'style' (the default): as the page-wide viewer style's `scroll` says,
   * else 'preview'. Changed later with `setScroll`.
   */
  scroll?: ScrollOption
  /**
   * the changes bar above an open entry's lines in a comparison (default true): its status, a counter per change type
   * that filters (the change list and the lines' marks, as `setFilters`), the side-by-side / inline switch, previous /
   * next change with the position, and the change list (expand / collapse, resizable). false: no bar, the lines start
   * right under the entry's title. `setChangesBar`.
   */
  changesBar?: boolean
}

export interface Viewer {
  /** the session drawn */
  readonly session: Session
  /** load a document into the viewer's session (a shared session: every shell on it follows) */
  setSource(input: ApiInput): Promise<void>
  setCompare(before: ApiInput, after: ApiInput, labels?: [string, string]): Promise<void>
  /** the reader's state: mode, open entry, pane, layout, filters, hide unchanged, theme… (a copy) */
  state(): ViewerState
  /** the document drawn in the mode shown (title, version, format), its modes and change counts; undefined before a load */
  info(): ViewerInfo | undefined
  /** open an entry (`entry: undefined`: the overview) and / or switch the mode; what is not given stays */
  navigate(target: { entry?: string; mode?: Mode }): void
  setLayout(layout: Layout): void
  /** one entry at a time, or every entry stacked */
  setPane(pane: Pane): void
  /** the outline beside the entries, or not */
  setSidebar(on: boolean): void
  /** the sidebar's width in px (180 to 640); not kept as the reader's width */
  setSidebarWidth(width: number): void
  /** examples as the viewer style says, in the lines, or in a column */
  setExamples(examples: ExamplesAt): void
  /** the widest a stack's content is, centred (px or a CSS length; undefined: the whole width) */
  setStackMaxWidth(width: number | string | undefined): void
  /** the change types the outline, the overview and the entry head list */
  setFilters(types: DiffType[]): void
  /** the changes bar above an entry's lines in a comparison: shown, or left out of the layout */
  setChangesBar(on: boolean): void
  /** unchanged fields folded (true) or shown */
  setHideUnchanged(on: boolean): void
  setTheme(theme: Theme): void
  /** the panes' scrollbar: 'preview', 'standard' or 'none' (or with its width and ticks); the position stays */
  setScroll(scroll: ScrollOption): void
  /** move to the next (1) or previous (-1) change of the open entry; where it stopped is `stats().change` */
  nextChange(dir?: 1 | -1): void
  /**
   * A comparison: open an entry at one of its changes. The change's line scrolls into view and is highlighted; what
   * hides it opens first (a closed parent, an option or a response not chosen, a part not laid out). `change`: a change
   * of the entry's change list (`session.changes`, the entry head's; `usage`: which of its usages, default the first)
   * or a merged document pointer. The viewer switches to the changes when it shows a version. Resolves whether a line
   * was shown (false: the reader moved on, or the entry draws nothing for it).
   */
  revealChange(entry: string, change: ChangeGroup | string, o?: { usage?: number }): Promise<boolean>
  expandAll(): void
  collapseAll(): void
  /** lines, DOM nodes, timings, the change position of the open entry (also the `stats` event, on every change) */
  stats(): ViewerStats
  on<E extends keyof ViewerEvents>(event: E, cb: (e: ViewerEvents[E]) => void): () => void
  destroy(): void
}

export function createViewer(host: HTMLElement, options: ViewerOptions = {}): Viewer {
  const listeners = new Map<string, Set<(e: any) => void>>()
  const emit = <E extends keyof ViewerEvents>(e: E, v: ViewerEvents[E]) => listeners.get(e)?.forEach((cb) => cb(v))
  const own = !options.session
  const session = options.session ?? createSession(undefined, { worker: options.worker })
  const routing = options.routing ?? 'hash'

  // ---------------------------------------------------------------- DOM skeleton
  host.classList.add('av-root')
  host.innerHTML = SKELETON
  const $ = <T extends HTMLElement>(sel: string) => host.querySelector(sel) as T
  const body = $('.av-body')
  const overviewEl = $('.av-overview')
  const loadingEl = $('.av-loading')
  // the overview scrolls with the component's scroller, as the lines do
  const overview = new StaticScroller(overviewEl, { label: 'Overview' })
  const ovBody = overview.el
  // the overview of a loaded document: its head and the endpoints table, a virtual list on its own scroller
  const table = new OverviewTable(overviewEl, {
    session,
    mode: () => st.mode,
    filtered: () => sidebar.overviewTree(),
    types: () => st.filters,
    headHtml: () => {
      const l = c.loaded
      const o = outlineOf(c)
      return l && o
        ? overviewHeadHtml({
            format: l.format,
            outline: o,
            summary: st.mode === 'diff' ? l.summary : undefined,
            label: versionLabel(l, st.mode),
            convertMs: l.convertMs,
          })
        : ''
    },
    open: (entry) => navigate({ entry }),
    revealChange: (entry, g) => void revealChange(entry, g),
  })
  table.el.hidden = true
  const linesScroll = $('.av-lines')
  const linesHost = $('.av-lines-in')
  const stackEl = $('.av-stackpane')

  const c: ViewerCtx = {
    host,
    session,
    loaded: undefined,
    state: {
      mode: 'after',
      entryId: undefined,
      layout: options.layout ?? 'side-by-side',
      filters: new Set<DiffType>(options.filters ?? DIFF_TYPES),
      hideUnchanged: options.hideUnchanged ?? true,
      theme: options.theme ?? 'system',
      scroll: options.scroll ?? 'style',
      pane: options.pane ?? 'single',
      sidebar: options.sidebar ?? true,
      examples: options.examples ?? 'style',
      changesBar: options.changesBar ?? true,
    },
    hideSchemas: options.hideSchemas,
    expand: options.expand,
    sidebar: undefined as unknown as SidebarPart,
    stats: { rows: 0, dom: 0 },
    emit,
    $,
  }
  const st = c.state
  // the outline: the sidebar part, driven by the viewer (same DOM as a standalone sidebar)
  // one source of truth for the change types: the sidebar's severity filter is the viewer's filters (none checked: all)
  const severitiesOf = (types: ReadonlySet<DiffType>): DiffType[] =>
    DIFF_TYPES.every((t) => types.has(t)) ? [] : DIFF_TYPES.filter((t) => types.has(t))
  const sidebar = (c.sidebar = new SidebarPart(
    body,
    { session, filter: { severities: severitiesOf(st.filters) }, hideSchemas: options.hideSchemas },
    true,
  ))
  sidebar.on('select', (e) => navigate({ entry: e.entry }))
  // its width: the handle on its right edge; the reader's width is kept page-wide
  const defaultWidth = options.sidebarWidth ?? SIDEBAR_WIDTH
  const resize = new SidebarResize(host, sidebar.root, {
    width: readSidebarWidth() ?? defaultWidth,
    defaultWidth,
    changed(w, reset) {
      writeSidebarWidth(reset ? undefined : w)
      changed()
    },
  })
  let tableFilter = ''
  sidebar.on('filter', (f) => {
    const types = f.severities.length ? f.severities : DIFF_TYPES
    if (types.length !== st.filters.size || types.some((t) => !st.filters.has(t))) applyFilters(types)
    // the overview's table follows the sidebar's grouping and change filters (not its search)
    const k = `${f.grouping}|${f.changedOnly}|${f.statuses}|${f.severities}`
    if (k !== tableFilter) {
      tableFilter = k
      if (!st.entryId && st.pane === 'single' && c.loaded) renderOverview()
    }
  })

  let stackMaxWidth = options.stackMaxWidth
  /** cycle rows opened per entry and mode (kept while the document is loaded) */
  const cycleState = new Map<string, Set<string>>()
  /**
   * The change-type filters in the panes: the lines of the types filtered out are hidden (previous / next skip them),
   * the scrollbar's ticks (and a stack's bars) mark the types kept
   */
  // the mode stays unresolved ('style' or none: the panes follow the page-wide style, else their default 'preview')
  const minimapOption = (): Pick<LinesViewOptions, 'scroll' | 'changeTypes'> => {
    const o = typeof st.scroll === 'object' ? st.scroll : st.scroll === 'style' ? {} : { mode: st.scroll }
    const kept = DIFF_TYPES.filter((t) => st.filters.has(t))
    return { scroll: { ...o, markers: o.markers === false ? false : kept }, changeTypes: kept }
  }
  const lineOptions = (): Omit<LinesViewOptions, 'frame' | 'height'> => ({
    view: linesMode(c),
    labels: c.loaded?.labels ?? ['before', 'after'],
    theme: themeOf(c),
    showUnchanged: !st.hideUnchanged,
    ...examplesOption(c),
    ...minimapOption(),
  })
  const paneHost: EntryPaneHost = {
    session,
    mode: () => st.mode,
    lines: lineOptions,
    opened(id) {
      const k = `${st.mode}|${id}`
      let s = cycleState.get(k)
      if (!s) cycleState.set(k, (s = new Set()))
      return s
    },
    hideSchemas: options.hideSchemas,
    grouping: () => sidebar.grouping,
    stackExtras: () => ({
      maxWidth: stackMaxWidth,
      openElsewhere: (e: EntryRef) => {
        st.pane = 'single'
        navigate({ entry: e.id })
      },
    }),
    onError: (message) => emit('error', { kind: 'lines', message }),
  }
  // the entry head's changes bar: a change of its list shows its line (the usage the list stepped to); its counters,
  // layout switch and previous / next do what the viewer's calls do
  const head = new EntryHead(c, {
    reveal: (g, usage) => {
      if (st.entryId) void revealChange(st.entryId, g, { usage })
    },
    filters: (types) => setFilters(types),
    layout: (l) => setLayout(l),
    step: (dir) => stepLines(dir),
    position: () => change ?? (entryPane.view ? { position: 0, total: entryPane.view.changeStops.length } : undefined),
  })
  head.setShown(st.changesBar)
  const entryPane = new EntryPane(paneHost, linesHost)
  const stackPane = new StackPane(paneHost, stackEl, options.expand)
  let examplesPane: ExamplesPane | undefined
  let openSeq = 0
  /** where n / p stopped in the open entry */
  let change: { position: number; total: number } | undefined
  const keys = options.keys ?? true

  // ---------------------------------------------------------------- layout axes
  function applyAxes(): void {
    const stacked = st.pane === 'stacked'
    host.classList.toggle('av-stacked', stacked)
    // 0.1.0's single display had the outline, its stacked display had none: each keeps its exact DOM
    host.classList.toggle('av-sidebar-off', !stacked && !st.sidebar)
    host.classList.toggle('av-sidebar-on', stacked && st.sidebar)
    const panel = examplesColumn(c)
    host.classList.toggle('av-ex-panel', panel)
    // one entry: its examples beside it (the stacked pane: a column in each open entry, drawn by the stack)
    if (panel && !examplesPane) {
      examplesPane = new ExamplesPane(body, session, themeOf(c))
      examplesPane.follow(entryPane.view)
    }
    if (!panel && examplesPane) {
      examplesPane.destroy()
      examplesPane = undefined
    }
  }
  function showExamples(entry: string | undefined, force = false): void {
    examplesPane?.show(c.loaded ? entry : undefined, st.mode, force)
  }

  /** what follows the mode and the layout: the outline's head (title, grouping switch, filter button), the root's classes */
  function applyMode(): void {
    const diffUi = st.mode === 'diff' && !!c.loaded?.summary
    sidebar.useMode(st.mode)
    sidebar.renderHead()
    host.classList.toggle('av-diff', diffUi)
    host.classList.toggle('av-inline', st.layout === 'inline')
  }

  /** the change types counted: the outline (its severity filter is already set), overview, entry head, minimaps */
  function applyFilters(types: readonly DiffType[]): void {
    st.filters = new Set(types)
    applyMode()
    sidebar.build()
    // the panes show the lines of the change types kept, their minimaps mark them
    stackPane.update(minimapOption())
    entryPane.update(minimapOption())
    // previous / next counts the changes left: where it stopped starts again
    change = undefined
    const e = entryPane.view && st.entryId ? outlineOf(c)?.entries.get(st.entryId) : undefined
    if (e) head.render(e)
    else if (st.pane === 'single' && !st.entryId) renderOverview()
    changed()
  }

  // ---------------------------------------------------------------- state, for a host's bar
  const stateOf = (): ViewerState => ({
    mode: st.mode,
    entry: st.entryId,
    pane: st.pane,
    layout: st.layout,
    sidebar: st.sidebar,
    sidebarWidth: resize.width,
    changesBar: st.changesBar,
    examples: st.examples,
    filters: DIFF_TYPES.filter((t) => st.filters.has(t)),
    hideUnchanged: st.hideUnchanged,
    theme: st.theme,
    scroll: scrollOptions(st.scroll, 'preview', readStyle()).mode,
    appliedTheme: themeOf(c),
  })
  const changed = () => emit('state', stateOf())
  // the page-wide style's scrollbar changed: the panes follow it themselves; the state says the mode they draw
  let styleScroll = stateOf().scroll
  const offStyle = onStyle(() => {
    const now = stateOf().scroll
    if (now === styleScroll) return
    styleScroll = now
    changed()
  })
  function infoOf(): ViewerInfo | undefined {
    const l = c.loaded
    const o = outlineOf(c)
    if (!l || !o) return undefined
    const modes: ViewerMode[] = l.summary
      ? [
          { mode: 'diff', label: 'Changes' },
          { mode: 'before', label: l.labels[0] },
          { mode: 'after', label: l.labels[1] },
        ]
      : [{ mode: 'after', label: l.labels[1] }]
    // each change once (a change in a shared or recursive type counts once, as the change lists have it)
    const t = l.summary?.totalsDeduped
    return {
      format: l.format,
      title: o.title,
      ...(o.version ? { version: o.version } : {}),
      ...(o.specVersion ? { specVersion: o.specVersion } : {}),
      diff: !!l.summary,
      labels: [...l.labels],
      modes,
      ...(t ? { counts: Object.fromEntries(DIFF_TYPES.map((d, i) => [d, t[i]!])) as Record<DiffType, number> } : {}),
    }
  }

  // ---------------------------------------------------------------- theme
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const applyTheme = () => {
    host.dataset.theme = st.theme === 'system' ? (media.matches ? 'dark' : 'light') : st.theme
  }
  const onMedia = () => {
    if (st.theme !== 'system') return
    applyTheme()
    changed()
  }
  media.addEventListener('change', onMedia)

  // ---------------------------------------------------------------- entry pane
  async function openEntry(): Promise<void> {
    const seq = ++openSeq
    const o = outlineOf(c)
    const e = st.entryId ? o?.entries.get(st.entryId) : undefined
    closeLines()
    if (!c.loaded || !e) {
      overviewEl.style.display = ''
      head.clear()
      renderOverview()
      showExamples(undefined)
      stats()
      return
    }
    head.groupsOfEntry = []
    showExamples(e.id)
    await guarded('lines', () => openLines(e, seq))
  }

  /** draw the open entry: its lines streamed from the session (a document: its parts and every entry, stacked) */
  async function openLines(e: EntryRef, seq: number): Promise<void> {
    const mode = st.mode
    const current = () => seq === openSeq && !!c.loaded && st.mode === mode
    overviewEl.style.display = 'none'
    ovBody.innerHTML = ''
    linesScroll.style.display = ''
    head.render(e)
    change = undefined
    c.stats.rows = 0
    c.stats.firstLinesMs = c.stats.buildMs = undefined
    const t0 = performance.now()
    const drawn = await entryPane.open(e, current, {
      onGroups: (g) => {
        head.groupsOfEntry = g
        head.render(e)
      },
      onChunk: (lines, first) => {
        c.stats.rows = lines
        if (first) c.stats.firstLinesMs = performance.now() - t0
        stats()
      },
      onDone: (lines) => {
        c.stats.rows = lines
        c.stats.buildMs = performance.now() - t0
        // every line arrived: the changes bar counts the changes to step through
        if (!change) head.setPosition(entryPane.view ? { position: 0, total: entryPane.view.changeStops.length } : undefined)
        stats()
      },
    })
    if (drawn) {
      // the examples column follows the response the lines show
      examplesPane?.follow(entryPane.view)
      stats()
    }
  }

  function closeLines(): void {
    examplesPane?.follow(undefined)
    entryPane.close()
    linesScroll.style.display = 'none'
  }
  function setLayout(l: Layout): void {
    st.layout = l
    applyMode()
    stackPane.update({ view: linesMode(c) })
    entryPane.update({ view: linesMode(c) })
    // the changes bar's switch shows the layout
    const e = entryPane.view && st.entryId ? outlineOf(c)?.entries.get(st.entryId) : undefined
    if (e) head.render(e)
    changed()
  }
  function setFilters(types: DiffType[]): void {
    sidebar.setFilter({ severities: severitiesOf(new Set(types)) })
    applyFilters(types)
  }
  function stepLines(dir: 1 | -1): void {
    const v = entryPane.view
    if (!v) return
    const r = v.nextChange(dir)
    change = { position: r.total ? r.pos + 1 : 0, total: r.total }
    head.setPosition(change)
    stats()
  }
  /** wait (a few frames, up to 3 s) until `ok()`: an entry pane or a stack drawn after a navigation */
  async function until(ok: () => boolean, ms = 3000): Promise<boolean> {
    for (const t0 = performance.now(); !ok();) {
      if (performance.now() - t0 > ms) return false
      await new Promise((r) => requestAnimationFrame(r))
    }
    return true
  }

  async function revealChange(entry: string, change: ChangeGroup | string, o: { usage?: number } = {}): Promise<boolean> {
    const l = c.loaded
    if (!l?.summary || !session.outline('diff')?.entries.has(entry)) return false
    let pointers = typeof change === 'string' ? [change] : [...change.pointers]
    // the usage asked for first, the others after it (one of them may draw nothing)
    const u = o.usage ?? 0
    if (u > 0 && u < pointers.length) pointers = [...pointers.slice(u), ...pointers.slice(0, u)]
    if (!pointers.length) return false
    if (st.entryId !== entry || st.mode !== 'diff') navigate({ entry, mode: 'diff' })
    const seq = openSeq
    const stacked = st.pane === 'stacked'
    const current = () => seq === openSeq && st.entryId === entry && st.mode === 'diff' && c.loaded === l
    const opened = paneHost.opened(entry)
    for (let tries = 0; tries < 8; tries++) {
      const r = await session.locate(entry, pointers, { mode: 'diff', opened })
      if (!current() || !r.key) return false
      if (r.open) {
        // a part not laid out holds it: open it (the lines come again with it), then ask again
        if (stacked) {
          const s = stackPane.stack
          if (!s || !(await until(() => !current() || !!s.viewOf(entry) || !s.has(entry)))) return false
          await s.viewOf(entry)?.openPart(r.open)
        } else {
          if (!(await until(() => !current() || !!entryPane.view))) return false
          await entryPane.openPart(r.open)
        }
        if (!current()) return false
        continue
      }
      if (stacked) return !!stackPane.stack && stackPane.stack.revealLine(entry, r.key)
      if (!(await until(() => !current() || !!entryPane.view || !!entryPane.stack))) return false
      if (!current()) return false
      return entryPane.revealLine(r.key, r.part)
    }
    return false
  }

  // keys of the entry pane: n / p next / previous change, e / E expand / collapse all
  linesScroll.addEventListener('keydown', (ev) => {
    if (!keys || !entryPane.view || (ev.target as HTMLElement).matches('input, textarea, select')) return
    const k = ev.key
    if (k === 'n') stepLines(1)
    else if (k === 'p') stepLines(-1)
    else if (k === 'e') api.expandAll()
    else if (k === 'E') api.collapseAll()
    else return
    ev.preventDefault()
  })
  // keys of the stacked pane (focus on a bar or in an entry): e / E expand / collapse all
  stackEl.addEventListener('keydown', (ev) => {
    if (!keys || !stackPane.stack || ev.metaKey || ev.ctrlKey || ev.altKey || (ev.target as HTMLElement).matches('input, textarea, select'))
      return
    if (ev.key === 'e') api.expandAll()
    else if (ev.key === 'E') api.collapseAll()
    else return
    ev.preventDefault()
  })

  const onHostKey = (ev: KeyboardEvent) => {
    if (!keys) return
    const search = sidebar.root.querySelector('.av-search')
    if (ev.key === '/' && document.activeElement !== search && !(ev.target as HTMLElement).matches('input, textarea, select')) {
      ev.preventDefault()
      sidebar.focusSearch()
    }
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'f' && host.contains(document.activeElement)) {
      // rows outside the window are not in the DOM: the viewer's own search replaces find-in-page
      ev.preventDefault()
      sidebar.focusSearch(true)
    }
  }
  host.addEventListener('keydown', onHostKey)

  // ---------------------------------------------------------------- overview
  /** the load and mode the table was drawn for: another one starts it at its top, its entries closed */
  let tableFor = ''
  function renderOverview(): void {
    const o = outlineOf(c)
    const l = c.loaded
    if (!l || !o) {
      table.el.hidden = true
      overview.sc.root.style.display = ''
      return
    }
    overview.sc.root.style.display = 'none'
    ovBody.innerHTML = ''
    table.el.hidden = false
    const k = `${l.generation}|${st.mode}`
    if (k !== tableFor) {
      tableFor = k
      table.reset()
    }
    table.render()
  }
  /** a message in the overview's place (no document, a failure) */
  function overviewMessage(html: string): void {
    table.el.hidden = true
    overview.sc.root.style.display = ''
    overview.sc.scrollTo(0)
    ovBody.innerHTML = html
  }

  // ---------------------------------------------------------------- stats
  const stats = () => updateStats(c, !!entryPane.view, change)

  // ---------------------------------------------------------------- routing
  function readHash(): { entry?: string; mode?: Mode } {
    return routing === 'hash' ? readRoute(location.hash) : {}
  }
  function writeHash(): void {
    if (routing !== 'hash') return
    const h = writeRoute(location.hash, { entry: st.entryId, mode: c.loaded?.summary ? st.mode : undefined })
    if (h !== location.hash) history.pushState(null, '', h)
  }
  const onPop = () => {
    const r = readHash()
    const l = c.loaded
    if (!l) return
    const m = r.mode && (r.mode === 'after' || l.summary) ? r.mode : l.summary ? 'diff' : 'after'
    if (m !== st.mode || r.entry !== st.entryId) {
      st.mode = m
      st.entryId = r.entry
      showAll()
    }
  }
  window.addEventListener('popstate', onPop)

  function showAll(): void {
    applyAxes()
    sidebar.select(st.entryId)
    applyMode()
    sidebar.build()
    if (st.pane === 'stacked') {
      closeLines()
      showStack()
    } else {
      stackPane.destroy()
      void openEntry()
    }
    emit('navigate', { entry: st.entryId, mode: st.mode })
    changed()
  }

  function showStack(): void {
    stackPane.show()
    if (st.entryId) stackPane.reveal(st.entryId)
  }

  function navigate(t: { entry?: string; mode?: Mode }): void {
    const l = c.loaded
    if (!l) return
    const before = st.mode
    if (t.mode && (t.mode === 'after' || l.summary)) st.mode = t.mode
    if ('entry' in t) st.entryId = t.entry
    writeHash()
    // the stack stays when only the entry changes: the entry is revealed in it
    if (st.pane === 'stacked' && st.mode === before && 'entry' in t && t.entry && stackPane.reveal(t.entry)) {
      sidebar.select(st.entryId)
      sidebar.build()
      emit('navigate', { entry: st.entryId, mode: st.mode })
      changed()
      return
    }
    showAll()
  }

  // ---------------------------------------------------------------- loading
  let loadingText: string | undefined
  function setLoading(text?: string): void {
    loadingEl.style.display = text ? '' : 'none'
    if (text) loadingEl.querySelector('.av-loading-text')!.textContent = text
  }
  /** run a step; an exception is reported like any other failure (error event, message in the pane), never lost */
  async function guarded(kind: string, step: () => Promise<void>): Promise<void> {
    try {
      await step()
    } catch (err) {
      fail(kind, String((err as Error)?.message ?? err))
    }
  }
  function fail(kind: string, message: string): void {
    setLoading()
    overviewEl.style.display = ''
    closeLines()
    overviewMessage(`<div class="av-ov"><div class="av-ov-errors"><b>${esc(kind)}</b><p>${esc(message)}</p></div></div>`)
    emit('error', { kind, message })
  }

  function finishLoad(next: SessionInfo): void {
    c.loaded = next
    cycleState.clear()
    const r = readHash()
    st.mode = next.summary ? (r.mode && r.mode !== 'diff' ? r.mode : 'diff') : 'after'
    st.entryId = r.entry && session.outline(st.mode)?.entries.has(r.entry) ? r.entry : undefined
    if (next.hydrateMs !== undefined) c.stats.hydrateMs = next.hydrateMs
    sidebar.reset()
    examplesPane?.reset()
    setLoading()
    showAll()
    emit('ready', { format: next.format })
  }

  const offSession = [
    session.on('loading', () => {
      setLoading(loadingText ?? 'Loading document…')
      loadingText = undefined
    }),
    session.on('ready', (i) => finishLoad(i)),
    session.on('error', (e) => fail(e.kind, e.message)),
    session.on('destroy', () => {
      c.loaded = undefined
      closeLines()
      stackPane.destroy()
      overviewEl.style.display = ''
      overviewMessage('<div class="av-ov"><div class="av-ov-empty">No document loaded.</div></div>')
    }),
  ]

  async function load(text: string, input: Parameters<Session['load']>[0]): Promise<void> {
    loadingText = text
    try {
      await session.load(input)
    } catch {
      /* the error event reported it (or a newer load replaced this one) */
    }
  }

  const api: Viewer = {
    session,
    state: stateOf,
    info: infoOf,
    setSource: (input) => load('Loading document…', input),
    setCompare: (before, after, labels = ['before', 'after']) => load('Comparing in a worker…', { before, after, labels }),
    navigate,
    setPane(p) {
      if (p === st.pane) return
      st.pane = p
      showAll()
    },
    setSidebar(on) {
      if (on === st.sidebar) return
      st.sidebar = on
      applyAxes()
      sidebar.build()
      changed()
    },
    setSidebarWidth(w) {
      if (!Number.isFinite(w)) return
      resize.set(w)
      changed()
    },
    setStackMaxWidth(w) {
      stackMaxWidth = w
      stackPane.stack?.setMaxWidth(w)
      entryPane.stack?.setMaxWidth(w)
    },
    setExamples(x) {
      if (x === st.examples) return
      st.examples = x
      applyAxes()
      const patch = { examples: examplesOption(c).examples ?? 'style' } as const
      stackPane.update(patch)
      entryPane.update(patch)
      if (st.pane === 'single') showExamples(st.entryId, true)
      changed()
    },
    setLayout,
    setFilters,
    setChangesBar(on) {
      if (on === st.changesBar) return
      st.changesBar = on
      head.setShown(on)
      changed()
    },
    setHideUnchanged(on) {
      if (on === st.hideUnchanged) return
      st.hideUnchanged = on
      stackPane.update({ showUnchanged: !on })
      entryPane.update({ showUnchanged: !on })
      changed()
    },
    setTheme(t) {
      st.theme = t
      applyTheme()
      applyMode()
      entryPane.view?.update({ theme: themeOf(c) })
      stackPane.update({ theme: themeOf(c) })
      entryPane.stack?.update({ theme: themeOf(c) })
      examplesPane?.setTheme(themeOf(c))
      changed()
    },
    setScroll(s) {
      st.scroll = s
      styleScroll = stateOf().scroll
      stackPane.update(minimapOption())
      entryPane.update(minimapOption())
      changed()
    },
    nextChange: (dir = 1) => stepLines(dir),
    revealChange,
    expandAll() {
      if (st.pane === 'stacked' && stackPane.stack) return stackPane.expandAll()
      entryPane.expandAll()
    },
    collapseAll() {
      if (st.pane === 'stacked' && stackPane.stack) return stackPane.collapseAll()
      entryPane.collapseAll()
    },
    stats: () => c.stats,
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(cb)
      return () => listeners.get(event)!.delete(cb)
    },
    destroy() {
      openSeq++
      offStyle()
      for (const f of offSession) f()
      stackPane.destroy()
      head.destroy()
      host.removeEventListener('keydown', onHostKey)
      window.removeEventListener('popstate', onPop)
      media.removeEventListener('change', onMedia)
      closeLines()
      examplesPane?.destroy()
      examplesPane = undefined
      resize.destroy()
      sidebar.destroy()
      table.destroy()
      overview.destroy()
      if (own) session.destroy()
      host.innerHTML = ''
      host.style.removeProperty('--av-sidebar-w')
      host.classList.remove('av-root', 'av-diff', 'av-inline', 'av-stacked', 'av-sidebar-off', 'av-sidebar-on', 'av-ex-panel')
      listeners.clear()
    },
  }

  applyTheme()
  applyMode()
  setLoading()
  overviewMessage('<div class="av-ov"><div class="av-ov-empty">No document loaded.</div></div>')
  linesScroll.style.display = 'none'
  if (options.compare) void api.setCompare(options.compare.before, options.compare.after, options.compare.labels)
  else if (options.source) void api.setSource(options.source)
  else if (session.state === 'ready' && session.info) queueMicrotask(() => session.info && !c.loaded && finishLoad(session.info))
  else if (session.state === 'loading') setLoading('Loading document…')
  return api
}
