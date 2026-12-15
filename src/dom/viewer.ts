/**
 * The main shell: sidebar, entry pane (one entry, or every entry stacked),
 * an examples column, hash routing; fed by a session (its own, or one shared with other shells). Layouts
 * are combinable axes: sidebar on / off × single / stacked × examples block / tab / sidebar. It has no toolbar and
 * no status bar: its state (`state()`, `info()`, `stats()`, the `state` and `stats` events) and setters are what a host builds
 * its own bars on. Narrower than 1200 px it shows a compact bar of its own (unless `hideCompactToolbar`), its sidebar
 * becomes a drawer (below 900 px) and its examples column a sheet (api-viewer-next#008).
 */
import { messageOf } from '../core/errors'
import {
  type FileReader,
  type FileSet,
  type FileSetCompareInput,
  type FileSetInput,
  isSetCompare,
  isSetInput,
  type WorkspaceLimits,
} from '../core/sets'
import { activeIn, setPortal } from '../lines/root'
import { type ApiFile, type FilePairing, entryKey, fileShown, parseEntryKey } from '../core/files'
import type { ApiInput, ChangeGroup, DiffSummary, DiffType, EntryRef, Group, Outline } from '../core/types'
import { distinctOf } from './viewer/filters'
import { DIFF_TYPES } from '../core/diff-types'
import { type ScrollOption, scrollOptions } from '../lines/minimap'
import { StaticScroller } from '../lines/scroller'
import { type ExampleFormat, onStyle, readStyle } from '../lines/style'
import type { LinesViewOptions } from '../lines/view'
import { createSession, type Mode, type Session, type SessionInfo, type SessionOptions, versionLabel } from '../session/session'
import type { HistoryProvider, HistoryRoute } from '../session/history'
import { historyBarFor } from './history-bar'
import { type ChangeMarks, type Controller, ControllerImpl, type HistoryAt, type LinesTarget, until } from './controller'
import { type Fit, watchFit, watchMedia } from './adaptive'
import { EntryViewPart } from './entry-view'
import { LinesMarker } from './highlight'
import { esc } from './html'
import { createDescriptions } from './descriptions'
import { followLinks, type LinkOptions } from './links'
import type { ChangePathDisplay } from './changes-bar'
import { actionContext, actionsOf, type EntryActions } from './actions'
import { severitiesOf, SidebarPart, syncSidebar, wireSidebar } from './sidebar'
import { badgeOf, type Filtered } from './sidebar-tree'
import {
  type ExamplesAt,
  examplesColumn,
  examplesOption,
  examplesPlace,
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
import { CompactBar, type CompactTitle } from './viewer/compact-bar'
import { EntryHead } from './viewer/entry-head'
import { Overlays } from './viewer/overlays'
import { type EntryPaneHost, outlineGrouping } from './viewer/entry-pane'
import { ExamplesPane } from './viewer/examples-pane'
import { type DocDetails, overviewHeadHtml } from './viewer/overview'
import { OverviewTable } from './viewer/overview-table'
import { readSidebarWidth, SIDEBAR_WIDTH, SidebarResize, writeSidebarWidth } from './viewer/resize'
import { hashAdapter, noneAdapter, type RouteAdapter, type ViewerRoute, writeRoute } from './viewer/routing'
import { StackPane } from './viewer/stack-pane'
import type { StackOptions, StackPlace } from './stack'
import { SKELETON } from './viewer/skeleton'
import { updateStats } from './viewer/stats'

export type { ExamplesAt, Layout, Pane, RouteAdapter, Theme, ViewerEvents, ViewerInfo, ViewerMode, ViewerRoute, ViewerState, ViewerStats }

export interface ViewerOptions {
  /** a session to draw (shared with other shells: not destroyed with the viewer); else the viewer makes its own */
  session?: Session
  source?: ApiInput
  /** several documents (formats may be mixed), one workspace: each file a group in the sidebar, the stack and the overview */
  files?: ApiFile[]
  /** two versions of a document, or two sets of files (paired by id, then path, then base name; `pairs` to say otherwise) */
  compare?:
    | { before: ApiInput; after: ApiInput; labels?: [string, string] }
    | { before: ApiFile[]; after: ApiFile[]; labels?: [string, string]; pairs?: FilePairing }
    | FileSetCompareInput
  /** every file of a folder at one version (paths, texts, content ids): its spec files shown, the files they use inline */
  set?: FileSet
  /** with `set`: reads the files its references need outside it */
  read?: FileReader
  /** with `set` or a compare of sets: files, characters and reference depth (default 200, 10,000,000, 32) */
  limits?: WorkspaceLimits
  /**
   * its own session: conversion, comparison and the lines in a Web Worker (default true); false on the page; a
   * factory makes the worker; 'auto' the page when the worker cannot start (see SessionOptions)
   */
  worker?: SessionOptions['worker']
  /** layout axis: no outline beside the entries (default false: the outline is there); `setSidebar` */
  hideSidebar?: boolean
  /**
   * how the entries are grouped and ordered, in the sidebar, the stacked pane and the overview's table (with the sidebar
   * off too): OpenAPI 'path' (default), 'tag' or 'flat'; AsyncAPI 'channel' (default), 'kind' or 'flat'; GraphQL 'kind'
   * or 'flat'; Protobuf 'service' or 'flat'. Kept across loads; the reader can change it in the sidebar's view options.
   * `setGrouping`; `outline()` gives the groups as the stack follows them.
   */
  grouping?: string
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
  /**
   * layout axis: examples as the viewer style says (default), beside or after each section, behind a tab, or in a
   * column beside the entry
   */
  examples?: ExamplesAt
  /**
   * how examples show a JSON value: 'json' or 'yaml' always (no toggle), 'json-yaml' / 'yaml-json' a JSON | YAML
   * toggle that starts on JSON / on YAML. Default: the page-wide viewer style's `exampleFormat`, else 'json-yaml'.
   */
  exampleFormat?: ExampleFormat
  layout?: Layout
  /**
   * a comparison: replaced descriptions show the whole old and new text (default false: only their changed words are
   * marked); the changes bar's By words toggle; `setWordDiff`
   */
  disableWordDiff?: boolean
  /**
   * a comparison: how a replaced value and a replaced run of words are coloured: 'changed' (default) a colour of its
   * own on both sides, the old one struck; 'added-removed' the old one as removed and the new one as added; `setChangeMarks`
   */
  changeMarks?: ChangeMarks
  filters?: DiffType[]
  /** a comparison: unchanged fields shown (default false: folded); `setShowUnchanged` */
  showUnchanged?: boolean
  theme?: Theme
  /**
   * where the open entry, file and mode live: 'hash' (default) location.hash, back / forward through popstate; 'none'
   * nowhere (the host follows the `navigate` event; the first load starts at `initial`); a RouteAdapter: the host's
   * router (each load starts at its `read()`, every move goes to its `write(route, 'push' | 'replace')`)
   */
  routing?: 'hash' | 'none' | RouteAdapter
  /** with routing 'none': where the first load starts (an entry or a file's overview, the mode), drawn without an overview first */
  initial?: ViewerRoute
  /** stacked: entries open at the start (default none) */
  expand?: 'none' | 'all' | 'first'
  /**
   * list the entries of schemas and types (OpenAPI and AsyncAPI schemas, AsyncAPI messages, Protobuf messages, enums
   * and extensions, GraphQL types) in the outline, the stacks and the outline's search, or only what a client calls —
   * operations, rpcs, root fields, files and the document. Unset = the format's default: off for OpenAPI, AsyncAPI and
   * GraphQL, on for Protobuf; true or false applies to every format. Hidden ones still show where they
   * are used, and a link, a route or `navigate` still opens them. A JSON Schema's definitions are its entries: always
   * listed. The reader switches it with "Show schemas" ("Show messages" for Protobuf) in the sidebar's view options;
   * `setShowSchemas`, `outline().showSchemas`.
   */
  showSchemas?: boolean | undefined
  /** the Links tab beside the Examples (default false; `setShowLinks`) */
  showLinks?: boolean
  /**
   * the host's versions of an entry or of the document (default none): a History tab in the right sidebar (with
   * examples in the lines, a column with History only; on the Overview, the document's history when the host has it);
   * `setHistory`
   */
  history?: HistoryProvider
  /**
   * no viewer keys (default false: the keys work): `n` / `p` next / previous change and `e` / `E` expand / collapse all
   * while the entry pane or the stack has the focus; `/` and Ctrl / Cmd + F the outline's search while the focus is in
   * the viewer
   */
  disableKeys?: boolean
  /**
   * the scrollbar of every pane of lines: 'preview' a miniature of the lines with the changes highlighted and a box
   * over the part in view (no ticks); 'standard' a thin scrollbar with ticks for the changes (of the change types the
   * filters keep) and the problems; 'none' no bar (the panes still scroll by wheel, keys and touch). `{ mode, width,
   * markers: false }`: its width (px), no ticks. 'style' (the default): as the page-wide viewer style's `scroll` says,
   * else 'preview'. Changed later with `setScroll`.
   */
  scroll?: ScrollOption
  /**
   * no changes bar above an open entry's lines in a comparison: the lines start right under the entry's title (default
   * false: the bar is there — its status, a counter per change type that filters (the change list and the lines'
   * marks, as `setFilters`), the side-by-side / inline switch, previous / next change with the position, and the change
   * list (expand / collapse, resizable)). `setChangesBar`.
   */
  hideChangesBar?: boolean
  /**
   * where each change of the change lists (the changes bar's, the overview's) is: its JSON path (a workspace: its
   * address in the file that declares it) in the row's tooltip ('tooltip', default), also on the row from the entry
   * ('inline'), or not at all ('none'). `setChangePath`.
   */
  changePath?: ChangePathDisplay
  /** where pop-up lists open (default: the viewer's root node: the document, or the shadow root it is in) */
  portal?: HTMLElement | ShadowRoot
  /**
   * no compact bar above the viewer below 1200 px (default false: the bar is there, with the buttons of the drawer, the
   * search and the examples sheet): a host with its own header drives them with `openNav`, `openPanel` and
   * `closeOverlays`, reading `state().overlay`. `setCompactToolbar`.
   */
  hideCompactToolbar?: boolean
  /**
   * a host's buttons on each entry (Copy link, Open in…): icons at the right end of its title line and of its bar in
   * a stack; the same for every entry, or a function of the entry. A press is the `action` event; the viewer does
   * nothing else. `setActions`.
   */
  actions?: EntryActions
  /**
   * links in descriptions: `target` where absolute http(s) links open (default '_blank'); `onClick` a click on any
   * of them (true: the host handled it, the browser does nothing). Every click is also the `link` event.
   */
  links?: LinkOptions
}

export interface Viewer {
  /** the session drawn */
  readonly session: Session
  /**
   * the viewer's controller: its open entry, mode, layout, change-type filters, previous / next and the response shown.
   * Components connected to it (`createExamples(host, { controller: viewer.controller })`…) work with the viewer.
   */
  readonly controller: Controller
  /**
   * load a document into the viewer's session (a shared session: every shell on it follows); a list of files: several
   * documents, one workspace
   */
  setSource(input: ApiInput | ApiFile[] | FileSetInput): Promise<void>
  /**
   * compare two versions of a document, or two lists of files (`pairs`: how their files are paired, default by name),
   * or two file sets (`{ before, after, labels }`, paired by path)
   */
  setCompare(
    before: ApiInput | ApiFile[] | FileSetCompareInput,
    after?: ApiInput | ApiFile[],
    labels?: [string, string],
    o?: { pairs?: FilePairing },
  ): Promise<void>
  /** the reader's state: mode, open entry, pane, layout, filters, hide unchanged, theme… (a copy) */
  state(): ViewerState
  /** the document drawn in the mode shown (title, version, format), its modes and change counts; undefined before a load */
  info(): ViewerInfo | undefined
  /**
   * open an entry (`entry: undefined`: the overview) and / or switch the mode; what is not given stays. A workspace:
   * `entry` an entry key (`petstore:GET /pets`), or `file` and the entry's id in it; `file` alone opens the file's own
   * overview (its document entry), or the workspace's overview when its format has none.
   */
  navigate(target: { entry?: string; mode?: Mode; file?: string }): void
  setLayout(layout: Layout): void
  /** a comparison's replaced descriptions show their changed words marked (true) or the whole texts */
  setWordDiff(on: boolean): void
  /** how a replaced value is coloured: 'changed' (a colour of its own) or 'added-removed' */
  setChangeMarks(marks: ChangeMarks): void
  /** one entry at a time, or every entry stacked */
  setPane(pane: Pane): void
  /** the outline beside the entries, or not */
  setSidebar(on: boolean): void
  /** how the entries are grouped and ordered (see the `grouping` option): the sidebar, the stack and the overview follow */
  setGrouping(grouping: string): void
  /** schemas and types listed in the sidebar, the stacks and the outline's search, or not; see the `showSchemas` option */
  setShowSchemas(show: boolean): void
  /** the Links tab in the examples column, or not (see the `showLinks` option) */
  setShowLinks(show: boolean): void
  /** the host's history provider, or none (see the `history` option); in history mode the document shown is restored first */
  setHistory(history: HistoryProvider | undefined): void
  /**
   * history mode: show a past version (`{ version }`), compare one with the current version (`{ from }`) or two
   * versions (`{ from, version }`). Resolves true once shown; View of the version marked current leaves history mode.
   * The route keeps it (`history`, `historyFrom` in the hash), so a reload or a shared link reopens it.
   */
  openHistory(route: HistoryRoute): Promise<boolean>
  /** leave history mode: the document loaded before comes back at the entry, mode and position the reader had */
  closeHistory(): Promise<void>
  /**
   * the outline of the mode shown, grouped as the stack and the sidebar show it: `grouping` the outline's grouping in
   * use (a grouping the outline does not have, 'flat', is its first), `groups` its groups (a workspace: each file a
   * group at the top), `entries` every entry by id; undefined before a load
   */
  outline(): ViewerOutline | undefined
  /** the sidebar's width in px (180 to 640); not kept as the reader's width */
  setSidebarWidth(width: number): void
  /** examples as the viewer style says, beside or after each section, behind a tab, or in a column */
  setExamples(examples: ExamplesAt): void
  /** the widest a stack's content is, centred (px or a CSS length; undefined: the whole width) */
  setStackMaxWidth(width: number | string | undefined): void
  /** the change types the outline, the overview and the entry head list */
  setFilters(types: DiffType[]): void
  /** the changes bar above an entry's lines in a comparison: shown, or left out of the layout */
  setChangesBar(on: boolean): void
  /** where each change of the change lists is: 'none', 'tooltip' or 'inline' */
  setChangePath(display: ChangePathDisplay): void
  /** other buttons on each entry (see the `actions` option) */
  setActions(actions: EntryActions | undefined): void
  /** replaces the link options (rules, disableSchemaLinks, target, onClick) and redraws */
  setLinks(links: LinkOptions | undefined): void
  /** unchanged fields shown (true) or folded */
  setShowUnchanged(show: boolean): void
  setTheme(theme: Theme): void
  /** the panes' scrollbar: 'preview', 'standard' or 'none' (or with its width and ticks); the position stays */
  setScroll(scroll: ScrollOption): void
  /** the compact bar shown below 1200 px (true), or left out (see the `hideCompactToolbar` option) */
  setCompactToolbar(on: boolean): void
  /**
   * open the entries (a host's own header, api-viewer-next#008): below 900 px the drawer (`search`: in search mode,
   * its field focused); at 900-1199 px a sidebar folded to a rail expands; a docked sidebar's search field is focused
   * with `search`. Returns whether something opened or took the focus (false: the sidebar is off, or nothing to do).
   */
  openNav(o?: { search?: boolean }): boolean
  /**
   * open the examples sheet below 1200 px, on a tab ('examples', 'links'); at 1200 px and wider the docked column only
   * shows the tab. Returns whether the sheet opened (false: nothing to show, as on the overview, or a docked column).
   */
  openPanel(tab?: 'examples' | 'links' | 'history'): boolean
  /** close the drawer and the sheet (the phone sheet goes back to its peek); returns whether something closed */
  closeOverlays(): boolean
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

/** the outline as a viewer groups it (`viewer.outline()`) */
export interface ViewerOutline {
  mode: Mode
  grouping: string
  /** schemas and types are listed in the sidebar and the stacks (a workspace of several formats: all of them) */
  showSchemas: boolean
  groups: readonly Group[]
  entries: ReadonlyMap<string, EntryRef>
}

export function createViewer(host: HTMLElement, given: ViewerOptions = {}): Viewer {
  // the options as the parts read them
  const showSchemas = given.showSchemas
  const options: ViewerOptions & { sidebar: boolean; hideUnchanged: boolean; hideSchemas?: boolean; keys: boolean; changesBar: boolean } = {
    ...given,
    sidebar: !(given.hideSidebar ?? false),
    hideUnchanged: !(given.showUnchanged ?? false),
    hideSchemas: showSchemas === undefined ? undefined : !showSchemas,
    keys: !(given.disableKeys ?? false),
    changesBar: !(given.hideChangesBar ?? false),
  }
  const listeners = new Map<string, Set<(e: any) => void>>()
  const emit = <E extends keyof ViewerEvents>(e: E, v: ViewerEvents[E]) => listeners.get(e)?.forEach((cb) => cb(v))
  const own = !options.session
  const session = options.session ?? createSession(undefined, { worker: options.worker })
  // descriptions: one cached renderer (link rules, schema links) for every lines view and the overview's head
  const descriptions = createDescriptions(
    session,
    () => st.mode,
    (e) => emit('error', e),
  )
  descriptions.setLinks(options.links)
  const routing = options.routing ?? 'hash'
  /** what the last navigate event said (push: the route changed; replace: it did not) */
  let lastRoute = ''
  /** why the viewer moves now: the host's navigate(), a load; else the reader */
  let cause: 'user' | 'api' | 'load' = 'user'
  // the router: read at every load (the controller's start), written at every move (navEvent)
  const router: RouteAdapter =
    routing === 'hash' ? hashAdapter() : routing === 'none' ? noneAdapter(options.initial, currentRoute) : routing
  /**
   * a history route read by the first load (D-16): opened once the original is drawn, with the route's entry and file
   * (D-29); later loads never take one (only back / forward do)
   */
  let pendingHistory: { history: HistoryRoute; entry?: string; file?: string } | undefined
  let firstStart = true
  // the state the parts share: the open entry and mode (each load starts at the route), layout, filters, theme…
  const ctl = new ControllerImpl(session, {
    layout: options.layout ?? 'side-by-side',
    disableWordDiff: !!options.disableWordDiff,
    ...(options.changeMarks ? { changeMarks: options.changeMarks } : {}),
    filters: options.filters ?? [...DIFF_TYPES],
    showUnchanged: !(options.hideUnchanged ?? true),
    theme: options.theme ?? 'system',
    ...(options.history ? { history: options.history } : {}),
    start: (next) => {
      const r = router.read()
      if (firstStart) {
        firstStart = false
        const h = r.history
        if (h && (h.version !== undefined || h.from !== undefined))
          pendingHistory = {
            history: { ...(h.from !== undefined ? { from: h.from } : {}), ...(h.version !== undefined ? { version: h.version } : {}) },
            ...(r.entry !== undefined ? { entry: r.entry } : {}),
            ...(r.file !== undefined ? { file: r.file } : {}),
          }
      }
      return { mode: next.summary ? (r.mode && r.mode !== 'diff' ? r.mode : 'diff') : 'after', ...routeEntry(r, next) }
    },
  })
  // its own session is destroyed with the viewer: nothing to restore into it (D-28)
  ctl.ownsSession = own

  // ---------------------------------------------------------------- DOM skeleton
  host.classList.add('av-root')
  setPortal(host, options.portal)
  host.innerHTML = SKELETON
  const $ = <T extends HTMLElement>(sel: string) => host.querySelector(sel) as T
  const body = $('.av-body')
  const overviewEl = $('.av-overview')
  const loadingEl = $('.av-loading')
  // the overview scrolls with the component's scroller, as the lines do
  const overview = new StaticScroller(overviewEl, { label: 'Overview' })
  const ovBody = overview.el
  // the overview of a loaded document: its head and the endpoints table, a virtual list on its own scroller
  let changePath: ChangePathDisplay = options.changePath ?? 'tooltip'
  const table = new OverviewTable(overviewEl, {
    session,
    mode: () => st.mode,
    filtered: () => overviewFiltered(),
    types: () => st.filters,
    headHtml: () => {
      const l = c.loaded
      const o = outlineOf(c)
      if (!l || !o) return ''
      const diff = st.mode === 'diff' ? l.summary : undefined
      // a file's overview: the file's outline and its own summary, its document-level entries in the head
      const file = ctl.file !== undefined ? session.file(ctl.file) : undefined
      const fo = file ? session.outline(st.mode, file.id) : undefined
      if (file && fo)
        return overviewHeadHtml({
          format: file.format ?? l.format,
          describe: descriptions.forFile(file.id),
          outline: fo,
          summary: diff ? file.diff?.summary : undefined,
          diff: !!diff,
          label: versionLabel(l, st.mode),
          mode: st.mode,
          file,
          docs: docDetails(fo, file.id),
          ...(diff ? { docChanges: docChanges(fo, diff) } : {}),
        })
      return overviewHeadHtml({
        format: l.format,
        describe: descriptions.forFile(undefined),
        outline: o,
        summary: diff,
        label: versionLabel(l, st.mode),
        convertMs: l.convertMs,
        ...(l.sources ? { sources: l.sources } : {}),
        ...(l.complete === false ? { complete: false } : {}),
        ...(l.files && l.files.length > 1
          ? {
              mode: st.mode,
              // a version shown: the files it has (a file removed is not in the later one, an added one not in the earlier)
              files: l.files
                .filter((f) => f.state === 'error' || (!!session.outline(st.mode, f.id) && fileShown(f, st.mode)))
                .map((f) => ({ info: f, outline: session.outline(st.mode, f.id) })),
            }
          : { docs: docDetails(o), ...(diff ? { docChanges: docChanges(o, diff) } : {}) }),
      })
    },
    open: (entry) => navigate({ entry }),
    openFile: (file) => navigate({ file }),
    revealChange: (entry, g) => void ctl.revealChange(entry, g),
    changePath: () => changePath,
  })
  table.el.hidden = true
  const linesScroll = $('.av-lines')
  const linesHost = $('.av-lines-in')
  const stackEl = $('.av-stackpane')

  /** the load drawn (set once the viewer drew it) */
  let loaded: SessionInfo | undefined
  const c: ViewerCtx = {
    host,
    session,
    get loaded() {
      return loaded
    },
    // the shared part of the state is the controller's; the layout axes are the viewer's own
    state: {
      get mode() {
        return ctl.mode
      },
      set mode(m) {
        ctl.mode = m
      },
      get entryId() {
        return ctl.entry
      },
      set entryId(e) {
        ctl.entry = e
      },
      get layout() {
        return ctl.layout
      },
      get appliedLayout() {
        return ctl.appliedLayout
      },
      get filters() {
        return ctl.filters
      },
      get hideUnchanged() {
        return ctl.hideUnchanged
      },
      get theme() {
        return ctl.theme
      },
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
  // the outline: the sidebar part, driven by the viewer (same DOM as a standalone sidebar); one source of truth for the
  // change types: the sidebar's severity filter is the controller's filters (none checked: all)
  const sidebar = (c.sidebar = new SidebarPart(
    body,
    {
      session,
      filter: { severities: severitiesOf(st.filters) },
      ...(options.showSchemas !== undefined ? { showSchemas: options.showSchemas } : {}),
      ...(options.grouping !== undefined ? { grouping: options.grouping } : {}),
    },
    true,
  ))
  // a pick opens the entry, the severity filter filters: as a connected sidebar does
  wireSidebar(sidebar, ctl)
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
  /** the grouping chosen (the option, `setGrouping` or the reader's): kept across loads */
  let grouping = options.grouping
  /** the grouping the stack was drawn with */
  let stackGrouping: string | undefined
  sidebar.on('filter', (f) => {
    // the overview's table follows the sidebar's grouping and change filters (not its search)
    const k = `${f.grouping}|${f.changedOnly}|${f.statuses}|${f.severities}`
    if (f.grouping !== (grouping ?? '')) grouping = f.grouping
    // "Show schemas" switched in the view options: the stacks and the overview follow
    if (sidebar.schemasSetting !== hideSchemas) applyHideSchemas(sidebar.schemasSetting)
    if (k !== tableFilter) {
      tableFilter = k
      if (!st.entryId && st.pane === 'single' && c.loaded) renderOverview()
    }
    // the stack follows the grouping
    if (st.pane === 'stacked' && c.loaded && stackGrouping !== undefined && stackGrouping !== sidebar.grouping) showStack()
  })

  /** schemas hidden or listed (the option, `setShowSchemas` or the reader's "Show schemas"; undefined: as the format says) */
  let hideSchemas = options.hideSchemas
  /** the stacks and the overview follow schemas hidden or listed (the sidebar has them already) */
  function applyHideSchemas(h: boolean | undefined): void {
    hideSchemas = c.hideSchemas = paneHost.hideSchemas = entryView.paneHost.hideSchemas = h
    if (!c.loaded) return changed()
    if (st.pane === 'stacked') showStack()
    else if (!st.entryId) renderOverview()
    else {
      // a document's (a Protobuf file's) stack of its entries
      const e = session.entry(st.entryId, st.mode)
      if (e && (e.kind === 'document' || e.kind === 'file')) void guarded('lines', () => openLines(e))
    }
    changed()
  }

  let stackMaxWidth = options.stackMaxWidth
  /** the Links tab beside the examples (design 002 D-01) */
  let showLinks = !!options.showLinks
  /** a Links item chosen: the reader moves there (D-17) */
  const onUsage = (entry: string) => {
    cause = 'user'
    ctl.navigate({ entry })
    // a Links item of the open sheet: the sheet closes, the entry takes the focus (api-viewer-next#008)
    if (overlays.right === 'open') overlays.close('navigate')
  }
  const usageHref = routing === 'hash' ? (entry: string) => writeRoute('', { entry }) : undefined
  /** the stacks' Links tab (their columns): the session, the navigation, the mode shown */
  const stackUsage = (): StackOptions['usage'] =>
    showLinks ? { session, onUsage, mode: () => st.mode, ...(usageHref ? { href: usageHref } : {}) } : undefined
  const stackExtras = () => ({
    maxWidth: stackMaxWidth,
    openElsewhere: (e: EntryRef) => {
      st.pane = 'single'
      navigate({ entry: e.id })
    },
    usage: stackUsage(),
  })
  // the single pane: an entry view of the controller, opened in the viewer's order
  const entryView = new EntryViewPart(
    linesHost,
    ctl,
    {
      scroll: st.scroll,
      examples: examplesOption(c).examples,
      ...(options.exampleFormat ? { exampleFormat: options.exampleFormat } : {}),
      ...(options.showSchemas !== undefined ? { showSchemas: options.showSchemas } : {}),
      grouping: () => sidebar.grouping,
      stackExtras,
    },
    true,
  )
  entryView.on('error', (e) => emit('error', { kind: 'lines', message: e.message }))
  const entryPane = entryView.pane
  /** the stacked pane's lines: an entry view's, with the stack's examples */
  const lineOptions = (): Omit<LinesViewOptions, 'frame' | 'height'> => {
    const { examples: _x, ...o } = entryView.lineOptions()
    return { ...o, ...examplesOption(c) }
  }
  // a host's buttons on each entry: the entry view's title line, the stacks' bars
  let actions = options.actions
  const actionHost: Pick<EntryPaneHost, 'actions' | 'onAction'> = {
    actions: (e) => (actions ? actionsOf(actions, actionContext(session, e, st.mode)) : []),
    onAction: (e, id, anchor) => emit('action', { ...actionContext(session, e, st.mode), id, anchor }),
  }
  const describe = (e: EntryRef) => descriptions.forFile(e.file)
  Object.assign(entryView.paneHost, actionHost, { describe })
  /** the stacked pane's History tab in each open entry's column, while a provider is set (task 007 D-06, D-20) */
  const stackHistory = (): StackOptions['history'] =>
    ctl.hist.provided ? { session, hostFor: (entry) => ctl.historyHostFor(entry) } : undefined
  const paneHost: EntryPaneHost = {
    session,
    mode: () => st.mode,
    lines: lineOptions,
    opened: (id) => ctl.opened(id),
    hideSchemas: options.hideSchemas,
    grouping: () => sidebar.grouping,
    stackExtras: () => ({ ...stackExtras(), history: stackHistory() }),
    onError: (message) => emit('error', { kind: 'lines', message }),
    ...actionHost,
    describe,
  }
  // the entry head's changes bar: fed by the controller; a change of its list shows its line, its counters, layout
  // switch and previous / next act on the controller
  const head = new EntryHead(
    ctl,
    $('.av-entry-head'),
    () => changePath,
    (e) => emit('copyPath', e),
  )
  head.setShown(st.changesBar)
  // history mode's bar: the entry pane's first child, above the changes bar, on the Overview too (D-19)
  // (in the DOM only in history mode: the viewer's markup outside it is unchanged)
  // (below 640 px its pickers' lists take their row's width; the compact bar's subtitle follows it: api-viewer-next#008)
  let hbarDrawn: (() => void) | undefined
  const hbar = historyBarFor(ctl, {
    afterExit: () => void focusAfterExit(),
    phone: () => !!fit?.phone,
    drawn: () => hbarDrawn?.(),
  })
  /** the stack drawn last (the focus after an exit waits for the restore's) */
  let stackShown: Promise<unknown> = Promise.resolve()
  /** the absent state's message (D-15), in the lines' place */
  let absentEl: HTMLElement | undefined
  const stackPane = new StackPane(paneHost, stackEl, options.expand, (entry, e) =>
    emit('entryInView', { entry, ...(e?.file !== undefined ? { file: e.file } : {}), mode: st.mode }),
  )
  let examplesPane: ExamplesPane | undefined
  const keys = options.keys ?? true
  // previous / next and a change revealed act on the pane shown: the entry view, or the stack
  const stackTarget: LinesTarget = {
    view: undefined,
    async openPart(entry, rowId, current) {
      const s = stackPane.stack
      const id = stackPane.itemOf(entry) ?? entry
      if (!s || !(await until(() => !current() || !!s.viewOf(id) || !s.has(id)))) return false
      await s.viewOf(id)?.openPart(rowId)
      return true
    },
    async revealLine(entry, key, part) {
      // a document entry: the line of one of its parts (each a stack item)
      const id = stackPane.itemOf(entry, part) ?? entry
      return !!stackPane.stack && stackPane.stack.revealLine(id, key)
    },
  }
  ctl.targetOf = () => (st.pane === 'stacked' ? stackTarget : entryView)

  // ---------------------------------------------------------------- layout axes
  function applyAxes(): void {
    const stacked = st.pane === 'stacked'
    host.classList.toggle('av-stacked', stacked)
    // 0.1.0's single display had the outline, its stacked display had none: each keeps its exact DOM
    host.classList.toggle('av-sidebar-off', !stacked && !st.sidebar)
    host.classList.toggle('av-sidebar-on', stacked && st.sidebar)
    const exPanel = examplesColumn(c)
    // with a history provider the single pane has the column too: History only when the examples are in the lines
    const panel = exPanel || (!stacked && ctl.hist.provided)
    host.classList.toggle('av-ex-panel', panel)
    if (examplesPane && (!panel || examplesPane.historyOnly === exPanel)) {
      examplesPane.destroy()
      examplesPane = undefined
    }
    // one entry: its examples beside it (the stacked pane: a column in each open entry, drawn by the stack)
    if (panel && !examplesPane)
      examplesPane = new ExamplesPane(
        body,
        ctl,
        themeOf(c),
        options.exampleFormat,
        {
          showLinks,
          ...(usageHref ? { usageHref } : {}),
          onUsage: (e) => onUsage(e.entry),
        },
        !exPanel,
      )
    // the Overview's history answering, the History tab coming or going: the sheet follows (#008 T-35, T-36)
    if (examplesPane) examplesPane.onChange = () => overlays.sync()
    overlays.sync()
  }
  /** where examples go changed (the axis, or the style it follows): the column, the stack and the entry's lines follow */
  function applyExamples(): void {
    applyAxes()
    stackPane.update({ examples: examplesOption(c).examples ?? 'style' })
    entryView.setExamples(examplesOption(c).examples)
    if (st.pane === 'single') showExamples(st.entryId, true)
  }
  function showExamples(entry: string | undefined, force = false): void {
    examplesPane?.show(c.loaded ? entry : undefined, force)
    // the sheet follows what the column shows (no content: no peek, no button)
    overlays.sync()
  }

  /** what follows the mode and the layout: the outline's head (title, grouping switch, filter button), the root's classes */
  function applyMode(): void {
    const diffUi = st.mode === 'diff' && !!c.loaded?.summary
    sidebar.useMode(st.mode)
    sidebar.renderHead()
    host.classList.toggle('av-diff', diffUi)
    host.classList.toggle('av-inline', st.appliedLayout === 'inline')
  }

  // ---------------------------------------------------------------- the controller's state, drawn in the viewer's order

  /** the change types counted: the outline (its severity filter is the controller's), overview, entry head, the panes */
  ctl.on('filters', () => {
    syncSidebar(sidebar, ctl)
    applyMode()
    sidebar.build()
    // the panes show the lines of the change types kept, their minimaps mark them
    stackPane.update(entryView.minimap())
    entryView.update(entryView.minimap())
    // previous / next counts the changes left: where it stopped starts again (the controller did)
    if (entryView.view && openEntryRef()) head.render()
    else if (st.pane === 'single' && !st.entryId) renderOverview()
    changed()
  })
  ctl.on('layout', () => {
    applyMode()
    stackPane.update({ view: linesMode(c) })
    entryView.update({ view: linesMode(c) })
    // the changes bar's switch shows the layout
    if (entryView.view && openEntryRef()) head.render()
    changed()
  })
  // ---------------------------------------------------------------- the viewer's width (api-viewer-next#008)
  /** the viewer's size class (undefined until the first size) */
  let fit: Fit | undefined
  /** a preview scrollbar is drawn as a standard one: no room below 900 px, or a coarse pointer (D-21) */
  let noPreview = false
  const applyPreview = () => {
    const on = !!fit?.overlayLeft || coarse.on
    if (on === noPreview) return
    noPreview = on
    // the entry view's lines (and the views drawn from now on); the stacked pane's stack reads the same lines options
    entryView.useNoPreview(on)
    stackPane.update({ disablePreview: on })
  }
  const coarse = watchMedia('(pointer: coarse)', applyPreview)
  applyPreview()
  // the drawer, the sheets and the rail below 1200 px (D-13, D-16, D-17): the sidebar and the examples column are moved
  // over the entry, not made again
  const overlays = new Overlays(
    {
      root: host,
      body,
      sidebar,
      nav: () => st.sidebar,
      pane: () => examplesPane,
    },
    {
      focusEntry: () => {
        const pane = st.pane === 'stacked' ? stackEl : linesScroll.style.display === 'none' ? overviewEl : linesScroll
        pane.querySelector<HTMLElement>('.lb-vp')?.focus({ preventScroll: true })
      },
      changed: () => changed(),
    },
  )
  // an entry picked in the drawer: the drawer closes, the entry takes the focus
  sidebar.on('select', () => {
    if (overlays.left === 'open' || overlays.left === 'search') overlays.close('navigate')
  })
  /** the compact bar (D-15): built on the first fit below 1200 px unless the host hides it, then kept */
  let hideBar = !!options.hideCompactToolbar
  let bar: CompactBar | undefined
  /** the opener a host's call leaves (D-32): the element focused when it called, if any */
  const focusedNow = (): HTMLElement | undefined => {
    const a = activeIn(host)
    return a instanceof HTMLElement && a !== a.ownerDocument.body ? a : undefined
  }
  hbarDrawn = () => {
    if (bar && !bar.el.hidden) bar.setTitle(barTitle())
  }
  function applyBar(): void {
    const narrow = !!fit?.overlayRight
    if (narrow && !hideBar && !bar) {
      bar = new CompactBar(host, {
        menu: (b) => (overlays.left === 'open' ? overlays.close('button') : overlays.openLeft('open', b)),
        search: (b) => (overlays.left === 'search' ? overlays.close('button') : overlays.openLeft('search', b)),
        panel: (b) => (overlays.right === 'open' ? overlays.close('button') : overlays.openRight(undefined, b)),
      })
      overlays.setBar(bar)
    }
    if (!bar) return
    bar.el.hidden = hideBar || !narrow
    if (!bar.el.hidden) bar.setTitle(barTitle())
  }
  /** the bar's title: the open entry (its badge as the sidebar draws it), else the document; the version shown */
  function barTitle(): CompactTitle {
    const l = c.loaded
    const o = outlineOf(c)
    const version = o?.version ? (/^v/i.test(o.version) ? o.version : `v${o.version}`) : undefined
    // history mode: the version viewed, or the two compared (#008 § Cross-project contract)
    const sub = hbar.subtitle() ?? (l && versionLabel(l, st.mode)) ?? version
    const e = st.pane === 'single' ? openEntryRef() : undefined
    if (!e) return { title: o?.title ?? '', ...(sub ? { sub } : {}) }
    const [text, token, title] = badgeOf(e)
    return { ...(text ? { badge: { text, token, title } } : {}), title: e.title, ...(sub ? { sub } : {}) }
  }
  // nothing is recreated across widths (AC-2): CSS moves the same elements, the lines reflow themselves; only a
  // change of the layout drawn redraws the lines (the `layout` event above, the line at the top kept)
  const offFit = watchFit(host, (f) => {
    fit = f
    ctl.setWidthLimit(f.phone ? 'inline' : f.overlayLeft ? 'inline-default' : 'none')
    applyPreview()
    overlays.setFit(f)
    applyBar()
    // a phone: the changes bar's compact row, the overview's cards (D-22, D-23)
    head.setCompact(f.phone)
    table.setCards(f.phone)
  })
  ctl.on('wordDiff', (e) => {
    stackPane.update({ disableWordDiff: !e.on })
    entryView.update({ disableWordDiff: !e.on })
    // the changes bar's toggle shows it
    if (entryView.view && openEntryRef()) head.render()
    changed()
  })
  ctl.on('changeMarks', (e) => {
    // a class on the root colours every pane (the lines, the examples); the lines draw their scrollbar's preview again
    applyMarks()
    stackPane.update({ changeMarks: e.marks })
    entryView.update({ changeMarks: e.marks })
    changed()
  })
  ctl.on('showUnchanged', (e) => {
    stackPane.update({ showUnchanged: e.show })
    entryView.update({ showUnchanged: e.show })
    changed()
  })
  ctl.on('theme', (t) => {
    applyTheme()
    // the system's theme changed: the root follows it
    if (t.system) return changed()
    applyMode()
    entryPane.view?.update({ theme: themeOf(c) })
    stackPane.update({ theme: themeOf(c) })
    entryPane.stack?.update({ theme: themeOf(c) })
    examplesPane?.setTheme(themeOf(c))
    changed()
  })
  // previous / next stopped (n / p, the changes bar, `nextChange`)
  ctl.on('position', (p) => {
    head.setPosition(p)
    if (ctl.stopped) stats()
  })
  ctl.on('navigate', (e) => {
    if (!c.loaded) return
    const t = ctl.lastNav
    // the stack stays when only the entry changes: the entry is revealed in it
    if (st.pane === 'stacked' && st.mode === e.previous.mode && 'entry' in t && t.entry && stackPane.reveal(t.entry)) {
      syncSidebar(sidebar, ctl)
      sidebar.build()
      emit('navigate', navEvent())
      changed()
      return
    }
    showAll()
  })
  ctl.on('load', (next) => finishLoad(next))

  // ---------------------------------------------------------------- history mode (D-14, D-16)
  /** what history mode replaced: the reader's place, put back by the restore load (D-14) */
  let saved: Place | undefined
  /** the restore load's place for the lines and the stack (applied once they are drawn) */
  let pendingLine: { entry: string; key: string; offset: number } | undefined
  let pendingStackAt: StackPlace | undefined
  let pendingStackOpen: string[] | undefined
  /** the restore load's navigate: the route has no history any more */
  let routeNoHistory = false
  let inHistory = false
  interface Place {
    line?: { entry: string; key: string; offset: number }
    /** the stack's place: the slot at its top and px into it */
    stackAt?: StackPlace
    /** the stack's open entries */
    stackOpen?: string[]
    tableY?: number
    treeY: number
    folders: Map<string, boolean>
  }
  function savePlace(): Place {
    const top = st.pane === 'single' && st.entryId && entryView.view ? entryView.view.topLine() : undefined
    return {
      ...(top && st.entryId ? { line: { entry: st.entryId, ...top } } : {}),
      ...(st.pane === 'stacked' && stackPane.stack ? { stackAt: stackPane.stack.viewPlace, stackOpen: stackPane.stack.openedIds } : {}),
      ...(st.pane === 'single' && !st.entryId && !table.el.hidden ? { tableY: table.scrollY } : {}),
      treeY: sidebar.scrollY,
      folders: sidebar.folderState(),
    }
  }
  function applyHistory(): void {
    const h = ctl.history
    host.classList.toggle('av-history', !!h)
    host.classList.toggle('av-history-view', h?.mode === 'view')
    host.classList.toggle('av-history-diff', h?.mode === 'diff')
  }
  ctl.on('history', (e) => {
    if (e.state && !inHistory) saved = savePlace()
    inHistory = !!e.state
    placeBar()
    applyHistory()
    if (!e.state) {
      saved = undefined
      // a host load ended history: the route loses it before that load's start reads the router (D-16, F2)
      if (e.cause === 'load') writeRouteNow('replace')
    }
    emit('history', e)
    changed()
  })
  /**
   * history mode's bar in the pane shown (D-19): the first child of `.av-main` (the single pane, the Overview too), or
   * of `.av-stackpane` above the stack (D-06); out of the DOM outside history mode
   */
  function placeBar(): void {
    if (!ctl.history) return hbar.root.remove()
    const parent = st.pane === 'stacked' ? stackEl : $('.av-main')
    if (parent.firstElementChild !== hbar.root) parent.prepend(hbar.root)
  }
  /**
   * after the exit: the History tab when shown (the column's, the open entry's column's in the stack), else the pane
   * shown: the stack, the Overview's table or the entry (D-25). The stack is drawn again by the restore: its columns
   * are there once it is shown and placed.
   */
  async function focusAfterExit(): Promise<void> {
    const tab = host.querySelector<HTMLElement>('.av-expane [role="tab"][data-tab="history"]')
    if (tab && !tab.closest('[hidden]')) return tab.focus()
    if (st.pane === 'stacked') {
      await stackShown
      await frame()
      await frame()
      if (st.pane !== 'stacked' || ctl.history) return
      const TAB = '[role="tab"][data-tab="history"]'
      const tabOf = () => {
        const own = st.entryId
          ? [...stackEl.querySelectorAll<HTMLElement>('.av-stk-ex')].find((c) => c.dataset.id === st.entryId)
          : undefined
        return own?.querySelector<HTMLElement>(TAB) ?? stackEl.querySelector<HTMLElement>(`.av-stk-ex ${TAB}`)
      }
      const found = tabOf()
      if (found) return found.focus({ preventScroll: true })
      // the columns come with the entries' examples, after the stack: the stack's viewport first, then the History
      // tab once a column has it (up to a second; not when the reader has moved the focus meanwhile)
      const vp = stackEl.querySelector<HTMLElement>('.av-stk .lb-vp')
      vp?.focus({ preventScroll: true })
      const root = host.getRootNode() as Document | ShadowRoot
      for (let i = 0; i < 60; i++) {
        await frame()
        if (st.pane !== 'stacked' || ctl.history || (vp && root.activeElement !== vp)) return
        const t = tabOf()
        if (t) return t.focus({ preventScroll: true })
      }
      return
    }
    // the Overview: its table's viewport (the Overview scroller's own is not shown while the table is)
    const pane = !st.entryId ? overviewEl.querySelector<HTMLElement>('.av-ovt .lb-vp') : (entryView.view?.root ?? linesScroll)
    pane?.focus?.({ preventScroll: true })
  }
  /** the next animation frame (a timer where there is none) */
  const frame = () =>
    new Promise<void>((r) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)))
  /** the version's label for the absent message */
  const versionName = (id: string | undefined) => (id === undefined ? 'the current version' : (ctl.historyHost.version(id)?.label ?? id))
  function absentText(entry: string): string {
    const h = ctl.history
    const name = c.loaded?.files ? parseEntryKey(entry).entry : entry
    if (!h || h.mode === 'view') return `${name} is not in ${versionName(h?.version)}: it was added later, removed or renamed.`
    return `${name} is in neither ${versionName(h.from)} nor ${versionName(h.version)}: it was added later, removed or renamed.`
  }
  // a search's query marked in the lines drawn (the entry pane and the stack)
  const marker = new LinesMarker(body)
  ctl.on('highlight', (q) => marker.set(q))

  /**
   * the navigate event: the entry, the mode, a workspace's file, what moved the viewer and whether the route changed
   * ('push') or not ('replace'; a load always replaces); the route goes to the router (not a history move's)
   */
  const navEvent = (): ViewerEvents['navigate'] => {
    const f = c.loaded?.files && st.entryId ? (openEntryRef()?.file ?? parseEntryKey(st.entryId).file) : ctl.file
    const route = currentRoute()
    const key = routeKey(route)
    const how = cause === 'load' || key === lastRoute ? 'replace' : 'push'
    lastRoute = key
    if (!fromPopState && !popDepth) router.write(route, how)
    const e = {
      entry: st.entryId,
      mode: st.mode,
      ...(f !== undefined ? { file: f } : {}),
      cause,
      how,
      ...(route.history ? { history: { ...route.history } } : {}),
    } as const
    cause = 'user'
    return e
  }
  const routeKey = (r: ViewerRoute) => JSON.stringify([r.entry, r.file, r.mode, r.history?.from, r.history?.version])
  /** write the route as it is now (no navigate event: a history change the route must follow at once) */
  function writeRouteNow(how: 'push' | 'replace'): void {
    const r = currentRoute()
    lastRoute = routeKey(r)
    if (!fromPopState && !popDepth) router.write(r, how)
  }

  /** the overview's table: the sidebar's tree under its change filters; a file's overview: that file's part of it */
  function overviewFiltered(): Filtered | undefined {
    const all = sidebar.overviewTree()
    if (!all || ctl.file === undefined) return all
    const n = all.roots.find((x) => x.f.file?.info.id === ctl.file)
    return n ? { roots: n.folders, loose: n.leaves, docs: n.docs ?? [] } : { roots: [], loose: [], docs: [] }
  }

  /**
   * The facts of the document-level entries the head lists (a Protobuf file's syntax, package, imports, options) in
   * the mode shown; in a comparison each fact with the earlier version's value
   */
  function docDetails(o: Outline, file?: string): DocDetails[] {
    const before = st.mode === 'diff' ? session.outline('before', file) : undefined
    const after = st.mode === 'diff' ? session.outline('after', file) : undefined
    const out: DocDetails[] = []
    for (const e of o.entries.values()) {
      if (!e.details && !(st.mode === 'diff' && e.kind === 'file')) continue
      if (st.mode !== 'diff') {
        if (e.details?.length) out.push({ entry: e.id, title: e.title, after: e.details })
        continue
      }
      const b = before?.entries.get(e.id)?.details
      const a = after?.entries.get(e.id)?.details
      if (b || a) out.push({ entry: e.id, title: e.title, ...(b ? { before: b } : {}), ...(a ? { after: a } : {}) })
    }
    return out
  }

  /** a comparison: the document-level entries that changed (the overview's head links them: the table has no row) */
  function docChanges(o: Outline, summary: DiffSummary): { entry: string; title: string; changes: number }[] {
    const out: { entry: string; title: string; changes: number }[] = []
    for (const e of o.entries.values()) {
      if (e.kind !== 'document' && e.kind !== 'file') continue
      const s = summary.entries.get(e.id)
      if (!s || s.status === 'unchanged') continue
      out.push({ entry: e.id, title: e.title, changes: distinctOf(s).reduce((a, b) => a + b, 0) })
    }
    return out
  }

  /** the open entry, when the outline has it */
  const openEntryRef = (): EntryRef | undefined => (st.entryId ? outlineOf(c)?.entries.get(st.entryId) : undefined)

  /**
   * the entry a route names (a workspace: a file and the entry's id in it, a renamed file's earlier id too), or a
   * file alone: that file's overview
   */
  function routeEntry(r: { entry?: string; file?: string }, info: SessionInfo): { entry?: string; file?: string } {
    const files = info.files
    if (!files) return { entry: r.entry }
    const f = r.file !== undefined ? files.find((x) => x.id === r.file || x.diff?.before?.id === r.file) : undefined
    if (f) return r.entry !== undefined ? { entry: entryKey(f.id, r.entry) } : files.length > 1 ? { file: f.id } : {}
    if (r.entry === undefined) return {}
    // no file: the first file that has the entry
    for (const x of files) {
      const k = entryKey(x.id, r.entry)
      if (session.outline(info.diff ? 'diff' : 'after')?.entries.has(k)) return { entry: k }
    }
    return { entry: r.entry }
  }

  // ---------------------------------------------------------------- state, for a host's bar
  const stateOf = (): ViewerState => ({
    mode: st.mode,
    entry: st.entryId,
    ...(c.loaded?.files && st.entryId
      ? { file: openEntryRef()?.file ?? parseEntryKey(st.entryId).file }
      : ctl.file !== undefined
        ? { file: ctl.file }
        : {}),
    pane: st.pane,
    layout: st.layout,
    appliedLayout: st.appliedLayout,
    wordDiff: ctl.wordDiff,
    changeMarks: ctl.changeMarks,
    sidebar: st.sidebar,
    sidebarWidth: resize.width,
    changesBar: st.changesBar,
    grouping: sidebar.grouping,
    examples: st.examples,
    filters: DIFF_TYPES.filter((t) => st.filters.has(t)),
    showUnchanged: !st.hideUnchanged,
    theme: st.theme,
    scroll: scrollOptions(st.scroll, 'preview', readStyle()).mode,
    appliedTheme: themeOf(c),
    overlay: overlays.overlay,
    ...(ctl.history ? { history: { ...ctl.history } } : {}),
  })
  const changed = () => {
    // the compact bar's title follows the entry, the mode and the load
    if (bar && !bar.el.hidden) bar.setTitle(barTitle())
    emit('state', stateOf())
  }
  // the page-wide style's scrollbar changed: the panes follow it themselves; the state says the mode they draw
  let styleScroll = stateOf().scroll
  let styleExamples = examplesPlace(c)
  const offStyle = onStyle(() => {
    // examples as the style says: where they go follows it
    const ex = examplesPlace(c)
    if (ex !== styleExamples) {
      styleExamples = ex
      applyExamples()
    }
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
      ...(l.files ? { files: l.files } : {}),
    }
  }

  // ---------------------------------------------------------------- theme
  const applyTheme = () => {
    host.dataset.theme = ctl.appliedTheme
  }
  /** the change marks' colours (api-viewer-next#006): 'added-removed' is a class on the root */
  const applyMarks = () => {
    host.classList.toggle('lb-marks-ar', ctl.changeMarks === 'added-removed')
  }

  // ---------------------------------------------------------------- entry pane
  async function openEntry(): Promise<void> {
    const e = openEntryRef()
    closeLines()
    absentEl?.remove()
    absentEl = undefined
    if (c.loaded && !e && st.entryId !== undefined && ctl.history) {
      // history mode: the entry is in neither version shown; the bar and the History tab stay (D-15)
      ctl.seq++
      overviewEl.style.display = 'none'
      head.clear()
      linesScroll.style.display = ''
      absentEl = document.createElement('div')
      absentEl.className = 'av-hb-absent'
      absentEl.textContent = absentText(st.entryId)
      linesScroll.appendChild(absentEl)
      showExamples(st.entryId)
      stats()
      return
    }
    if (!c.loaded || !e) {
      // what was opening stops
      ctl.seq++
      overviewEl.style.display = ''
      head.clear()
      renderOverview()
      showExamples(undefined)
      stats()
      return
    }
    // the entry's change list comes with its first lines
    ctl.opening()
    showExamples(e.id)
    await guarded('lines', () => openLines(e))
  }

  /** draw the open entry: its lines streamed from the session (a document: its parts and every entry, stacked) */
  async function openLines(e: EntryRef): Promise<void> {
    overviewEl.style.display = 'none'
    ovBody.innerHTML = ''
    linesScroll.style.display = ''
    head.render()
    c.stats.rows = 0
    c.stats.firstLinesMs = c.stats.buildMs = undefined
    const t0 = performance.now()
    // the examples column follows the response the lines show (the controller links them once drawn)
    entryView.useExamples(examplesOption(c).examples)
    const drawn = await entryView.open(e, {
      onGroups: () => head.render(),
      onChunk: (lines, first) => {
        c.stats.rows = lines
        if (first) c.stats.firstLinesMs = performance.now() - t0
        stats()
      },
      onDone: (lines) => {
        c.stats.rows = lines
        c.stats.buildMs = performance.now() - t0
        // the restore load: the line that was first in view is first again (D-14)
        const pl = pendingLine
        pendingLine = undefined
        const v = entryView.view
        if (pl && v && pl.entry === e.id) {
          v.scrollTo(pl.key, { align: 'start' })
          if (pl.offset) v.scrollTo({ px: v.scrollTop + pl.offset })
        }
        // every line arrived: the changes bar counts the changes to step through
        if (!ctl.stopped) head.setPosition(ctl.change)
        stats()
      },
    })
    if (drawn) stats()
  }

  function closeLines(): void {
    entryView.close()
    linesScroll.style.display = 'none'
  }
  function setLayout(l: Layout): void {
    ctl.setLayout(l)
  }
  function setFilters(types: DiffType[]): void {
    ctl.setFilters(types)
  }
  function stepLines(dir: 1 | -1): void {
    ctl.nextChange(dir)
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

  /** the outline's search: in the drawer below 900 px (D-28), in a folded rail expanded first, else where it is */
  const toSearch = (select: boolean) => {
    if (st.sidebar && fit?.overlayLeft) overlays.openLeft('search', focusedNow())
    else if (st.sidebar && overlays.left === 'rail') overlays.openNav(true)
    if (select) sidebar.focusSearch(true)
    else if (!fit?.overlayLeft) sidebar.focusSearch()
  }
  const onHostKey = (ev: KeyboardEvent) => {
    if (!keys) return
    const search = sidebar.root.querySelector('.av-search')
    if (ev.key === '/' && activeIn(host) !== search && !(ev.target as HTMLElement).matches('input, textarea, select')) {
      ev.preventDefault()
      toSearch(false)
    }
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'f' && host.contains(activeIn(host))) {
      // rows outside the window are not in the DOM: the viewer's own search replaces find-in-page
      ev.preventDefault()
      toSearch(true)
    }
  }
  host.addEventListener('keydown', onHostKey)

  // ---------------------------------------------------------------- description links
  let links = options.links
  const fileOfEntry = (id: string) => (c.loaded?.files ? (session.entry(id, st.mode)?.file ?? parseEntryKey(id).file) : undefined)
  const offLinks = followLinks(
    host,
    () => links,
    (a) => {
      // a stack's entry, the overview (its file), else the entry open in the single pane
      const item = a.closest<HTMLElement>('.av-stk-i[data-id]')
      const entry = item ? item.dataset.id : overviewEl.contains(a) ? undefined : st.entryId
      const file = entry !== undefined ? fileOfEntry(entry) : c.loaded?.files ? ctl.file : undefined
      return { ...(entry !== undefined ? { entry } : {}), ...(file !== undefined ? { file } : {}) }
    },
    (l) => emit('link', l),
    // a schema link opens its entry as the reader's move: a push, so Back returns (design.md D-11)
    {
      fileOf: fileOfEntry,
      open: (t) => ctl.navigate({ entry: t.entry }),
      ...(routing === 'hash' ? { href: (key: string) => routeOf(key) } : {}),
    },
  )
  /**
   * Under hash routing a schema link's href is its entry's route, written when the pointer or the focus reaches it, so
   * a middle-click or "open in new tab" opens that entry (D-17); the rendered and cached HTML keeps `href="#"`.
   */
  function routeOf(key: string): string {
    const k = c.loaded?.files ? parseEntryKey(key) : { file: undefined, entry: key }
    const file = c.loaded?.files ? (session.entry(key, st.mode)?.file ?? k.file) : undefined
    return writeRoute(location.hash, { mode: st.mode, ...(file !== undefined ? { file } : {}), entry: k.entry })
  }
  const routeHref = (ev: Event) => {
    const t = (ev.composedPath()[0] ?? ev.target) as Element
    const a = t?.closest?.<HTMLAnchorElement>('a.lb-sl[data-entry]')
    if (!a || !host.contains(a)) return
    a.setAttribute('href', routeOf(a.dataset.entry!))
  }
  // pointerdown too: a touch or a pen may press without a hover first
  const ROUTE_EVENTS = ['pointerover', 'pointerdown', 'focusin'] as const
  if (routing === 'hash') for (const n of ROUTE_EVENTS) host.addEventListener(n, routeHref)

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
    const k = `${l.generation}|${st.mode}|${ctl.file ?? ''}`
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
  const stats = () => updateStats(c, !!entryPane.view, ctl.stopped)

  // ---------------------------------------------------------------- routing
  /** the route the state is at: a workspace's file and the entry's id in it; the mode only for a comparison */
  function currentRoute(): ViewerRoute {
    const mode = c.loaded?.summary ? st.mode : undefined
    const k = c.loaded?.files && st.entryId ? parseEntryKey(st.entryId) : undefined
    const h = routeNoHistory ? undefined : (ctl.history ?? pendingHistory?.history)
    const history = h
      ? { history: { ...(h.from !== undefined ? { from: h.from } : {}), ...(h.version !== undefined ? { version: h.version } : {}) } }
      : {}
    return k?.file !== undefined
      ? { entry: k.entry, file: k.file, ...(mode ? { mode } : {}), ...history }
      : !st.entryId && ctl.file !== undefined
        ? { file: ctl.file, ...(mode ? { mode } : {}), ...history }
        : { ...(st.entryId !== undefined ? { entry: st.entryId } : {}), ...(mode ? { mode } : {}), ...history }
  }
  /** a back / forward move (popstate) opens its route; it is not written again */
  let fromPopState = false
  /** history-mode opens and closes started by back / forward, still running: their navigations are not written */
  let popDepth = 0
  /** where a history route opens: the route's entry and file, resolved in the version's outline (D-29) */
  function atOf(r: { entry?: string; file?: string }, l: SessionInfo): HistoryAt {
    if (!l.files) return r.entry !== undefined ? { entry: r.entry } : {}
    if (r.entry === undefined) return r.file !== undefined ? { entry: undefined, file: r.file } : {}
    if (r.file !== undefined) return { entry: entryKey(r.file, r.entry), file: undefined }
    return { entry: routeEntry(r, l).entry }
  }
  function popNavigate(r: ViewerRoute): void {
    const l = c.loaded
    if (!l) return
    const m = r.mode && (r.mode === 'after' || l.summary) ? r.mode : l.summary ? 'diff' : 'after'
    const { entry, file } = routeEntry(r, l)
    // through the controller: components attached to it hear the navigation (the address is already the entry's)
    if (m !== st.mode || entry !== st.entryId || file !== ctl.file) {
      fromPopState = true
      try {
        ctl.navigate(entry === undefined && file !== undefined ? { entry: undefined, file, mode: m } : { entry, mode: m })
      } finally {
        fromPopState = false
      }
    }
  }
  const offRouter = router.listen?.((r) => {
    const l = c.loaded
    if (!l) return
    // history mode's route (the host's versions): open, switch or close it, without writing the route again (D-16)
    const rh = r.history && (r.history.version !== undefined || r.history.from !== undefined) ? r.history : undefined
    const h = ctl.history
    const same = rh && h ? rh.from === h.from && rh.version === h.version : !rh && !h
    if (!same && ctl.hist.provided) {
      popDepth++
      const op = rh ? ctl.openHistory(rh, { ...atOf(r, l), cause: 'user' }).then(() => undefined) : ctl.closeHistory()
      void op.finally(() => {
        popDepth--
        if (!rh) popNavigate(r)
      })
      return
    }
    popNavigate(r)
  })

  function showAll(): void {
    applyAxes()
    placeBar()
    syncSidebar(sidebar, ctl)
    applyMode()
    sidebar.build()
    if (st.pane === 'stacked') {
      closeLines()
      showStack()
    } else {
      stackPane.destroy()
      void openEntry()
    }
    emit('navigate', navEvent())
    changed()
  }

  function showStack(): void {
    stackGrouping = sidebar.grouping
    stackShown = stackPane.show().then((ok) => {
      const at = pendingStackAt
      const open = pendingStackOpen
      pendingStackAt = undefined
      pendingStackOpen = undefined
      // the restore load: the stack's entries open as they were, then the stack where it was (D-14)
      if (ok && at && stackPane.stack) return stackPane.stack.restore(open ?? [], at)
      if (ok && st.entryId) stackPane.reveal(st.entryId)
      return undefined
    })
  }

  function navigate(t: { entry?: string; mode?: Mode; file?: string }): void {
    if (!c.loaded) return
    cause = 'api'
    if (t.file === undefined || !c.loaded.files) return ctl.navigate(t)
    // a workspace: a file and the entry's id in it, or the file alone (its own overview)
    const { file, ...rest } = t
    ctl.navigate(t.entry !== undefined ? { ...rest, entry: entryKey(file, t.entry) } : { ...rest, entry: undefined, file })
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
      fail(kind, messageOf(err))
    }
  }
  function fail(kind: string, message: string): void {
    setLoading()
    overviewEl.style.display = ''
    closeLines()
    overviewMessage(`<div class="av-ov"><div class="av-ov-errors"><b>${esc(kind)}</b><p>${esc(message)}</p></div></div>`)
    emit('error', { kind, message })
  }

  /** a load: the controller set where it starts (the route), the viewer draws it */
  function finishLoad(next: SessionInfo): void {
    loaded = next
    if (next.hydrateMs !== undefined) c.stats.hydrateMs = next.hydrateMs
    // history's loads (a version, a pair, the restore): no `ready`; the reader's folders stay, the restore puts back
    // those the document had (D-14, D-16)
    const own = ctl.hist.owns(next.generation)
    const restore = own && ctl.hist.restores(next.generation)
    const place = restore ? saved : undefined
    const folders = own ? (restore ? place?.folders : sidebar.folderState()) : undefined
    sidebar.reset(grouping)
    if (folders) sidebar.setFolderState(folders)
    examplesPane?.reset()
    setLoading()
    if (!own && pendingHistory && !ctl.hist.provided) pendingHistory = undefined
    cause = own ? ctl.historyCause : 'load'
    if (place) {
      pendingLine = place.line
      pendingStackAt = place.stackAt
      pendingStackOpen = place.stackOpen
    }
    routeNoHistory = restore
    try {
      showAll()
    } finally {
      routeNoHistory = false
    }
    if (place) {
      sidebar.setScrollY(place.treeY)
      if (place.tableY !== undefined && st.pane === 'single' && !st.entryId) table.setScrollY(place.tableY)
    }
    if (own) return
    emit('ready', { format: next.format })
    // a reload in history mode: the version opens once the original is drawn (D-16, D-29)
    const p = pendingHistory
    pendingHistory = undefined
    if (p) void ctl.openHistory(p.history, { ...atOf(p, next), cause: 'load' })
  }

  const offSession = [
    session.on('loading', () => {
      setLoading(loadingText ?? 'Loading document…')
      loadingText = undefined
    }),
    session.on('error', (e) => fail(e.kind, e.message)),
    session.on('destroy', () => {
      loaded = undefined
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

  function setSchemasHidden(h: boolean | undefined): void {
    if (h === hideSchemas) return
    sidebar.setHideSchemas(h)
    sidebar.refresh()
    applyHideSchemas(h)
  }
  const api: Viewer = {
    session,
    controller: ctl,
    state: stateOf,
    info: infoOf,
    setSource: (input) =>
      load(
        Array.isArray(input) || isSetInput(input) ? 'Loading files…' : 'Loading document…',
        Array.isArray(input) ? { files: input } : input,
      ),
    setCompare: (before, after, labels = ['before', 'after'], o) =>
      isSetCompare(before)
        ? load('Comparing in a worker…', before)
        : after === undefined
          ? Promise.reject(new Error('setCompare: no after version'))
          : load(
              'Comparing in a worker…',
              Array.isArray(before) || Array.isArray(after)
                ? {
                    before: Array.isArray(before) ? before : [{ source: before }],
                    after: Array.isArray(after) ? after : [{ source: after }],
                    labels,
                    ...(o?.pairs ? { pairs: o.pairs } : {}),
                  }
                : { before, after, labels },
            ),
    navigate(t) {
      navigate(t)
      cause = 'user'
    },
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
    setCompactToolbar(on) {
      if (on === !hideBar) return
      hideBar = !on
      applyBar()
    },
    openNav(o) {
      return overlays.openNav(!!o?.search, focusedNow())
    },
    openPanel(tab) {
      return overlays.openRight(tab, focusedNow())
    },
    closeOverlays() {
      return overlays.close('api')
    },
    setShowSchemas(show) {
      setSchemasHidden(!show)
    },
    setShowLinks(on) {
      if (on === showLinks) return
      showLinks = on
      // the columns only: the examples column's tabs, the stack's columns
      examplesPane?.setShowLinks(on)
      stackPane.stack?.setUsage(stackUsage())
      entryPane.stack?.setUsage(stackUsage())
      changed()
    },
    openHistory: (route) => ctl.openHistory(route),
    closeHistory: () => ctl.closeHistory(),
    setHistory(h) {
      ctl.setHistory(h)
      // the stacks' columns: History in each, or not
      stackPane.stack?.setHistory(stackHistory())
      // the history-only column comes or goes with the provider
      const had = examplesPane
      applyAxes()
      if (examplesPane !== had && st.pane === 'single') showExamples(st.entryId, true)
      changed()
    },
    setGrouping(g) {
      grouping = g
      if (g === sidebar.grouping) return
      sidebar.setGrouping(g)
      const f = sidebar.filter
      tableFilter = `${sidebar.grouping}|${f.changedOnly}|${f.statuses}|${f.severities}`
      if (c.loaded && st.pane === 'single' && !st.entryId) renderOverview()
      if (c.loaded && st.pane === 'stacked') showStack()
      changed()
    },
    outline() {
      const o = c.loaded ? session.outline(st.mode) : undefined
      if (!o) return undefined
      const g = outlineGrouping(o, sidebar.grouping)
      const hidden = sidebar.schemasHidden
      return { mode: st.mode, grouping: g, showSchemas: !hidden, groups: o.groups[g] ?? [], entries: o.entries }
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
      styleExamples = examplesPlace(c)
      applyExamples()
      changed()
    },
    setLayout,
    setFilters,
    setLinks(l) {
      links = l
      descriptions.setLinks(l)
      // the open lines and the overview's head drawn again with the new rules (the cache was cleared)
      entryPane.update({})
      stackPane.update({})
      if (c.loaded) table.render()
    },
    setActions(a) {
      actions = a
      entryPane.refreshActions()
      stackPane.refreshActions()
    },
    setChangePath(display) {
      if (display === changePath) return
      changePath = display
      head.setChangePath(display)
      table.render()
    },
    setChangesBar(on) {
      if (on === st.changesBar) return
      st.changesBar = on
      head.setShown(on)
      changed()
    },
    setShowUnchanged(show) {
      ctl.setShowUnchanged(show)
    },
    setWordDiff(on) {
      ctl.setWordDiff(on)
    },
    setChangeMarks(marks) {
      ctl.setChangeMarks(marks)
    },
    setTheme(t) {
      ctl.setTheme(t)
    },
    setScroll(s) {
      st.scroll = s
      styleScroll = stateOf().scroll
      entryView.useScroll(s)
      stackPane.update(entryView.minimap())
      entryView.update(entryView.minimap())
      changed()
    },
    nextChange: (dir = 1) => stepLines(dir),
    revealChange: (entry, change, o) => ctl.revealChange(entry, change, o),
    expandAll() {
      if (st.pane === 'stacked' && stackPane.stack) return stackPane.expandAll()
      entryView.expandAll()
    },
    collapseAll() {
      if (st.pane === 'stacked' && stackPane.stack) return stackPane.collapseAll()
      entryView.collapseAll()
    },
    stats: () => c.stats,
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(cb)
      return () => listeners.get(event)!.delete(cb)
    },
    destroy() {
      setPortal(host, undefined)
      ctl.seq++
      offFit()
      overlays.destroy()
      bar?.destroy()
      bar = undefined
      coarse.off()
      offStyle()
      for (const f of offSession) f()
      stackPane.destroy()
      head.destroy()
      hbar.destroy()
      marker.destroy()
      host.removeEventListener('keydown', onHostKey)
      offLinks()
      for (const n of ROUTE_EVENTS) host.removeEventListener(n, routeHref)
      descriptions.destroy()
      offRouter?.()
      closeLines()
      entryView.destroy()
      examplesPane?.destroy()
      examplesPane = undefined
      resize.destroy()
      sidebar.destroy()
      table.destroy()
      overview.destroy()
      ctl.destroy()
      if (own) session.destroy()
      host.innerHTML = ''
      host.style.removeProperty('--av-sidebar-w')
      host.classList.remove(
        'av-root',
        'av-diff',
        'av-inline',
        'av-stacked',
        'av-sidebar-off',
        'av-sidebar-on',
        'av-ex-panel',
        'lb-marks-ar',
        'av-history',
        'av-history-view',
        'av-history-diff',
      )
      listeners.clear()
    },
  }

  applyTheme()
  applyMarks()
  applyMode()
  setLoading()
  overviewMessage('<div class="av-ov"><div class="av-ov-empty">No document loaded.</div></div>')
  linesScroll.style.display = 'none'
  if (options.compare && isSetCompare(options.compare)) void api.setCompare(options.compare)
  else if (options.compare)
    void api.setCompare(
      options.compare.before,
      options.compare.after,
      options.compare.labels,
      'pairs' in options.compare ? { pairs: options.compare.pairs } : undefined,
    )
  else if (options.set)
    void api.setSource({
      set: options.set,
      ...(options.read ? { read: options.read } : {}),
      ...(options.limits ? { limits: options.limits } : {}),
    })
  else if (options.files) void api.setSource(options.files)
  else if (options.source) void api.setSource(options.source)
  else if (session.state === 'ready' && session.info)
    queueMicrotask(() => session.info && !c.loaded && ctl.loaded && finishLoad(ctl.loaded))
  else if (session.state === 'loading') setLoading('Loading document…')
  return api
}
