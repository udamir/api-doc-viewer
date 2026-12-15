/**
 * The embedded shell: what one JSON pointer addresses — the whole document stacked,
 * an entry (an operation, a schema, a type, a message, an rpc, a file), or any node's subtree — drawn as lines only:
 * no toolbar, outline, entry head or status bar. Mode, layout and theme come from options; a click on a type name that
 * is an entry of the document is a `link` event for the host.
 */
import { messageOf } from '../core/errors'
import type { FileReader, FileSet, FileSetCompareInput, WorkspaceLimits } from '../core/sets'
import { setPortal } from '../lines/root'
import type { ApiFile, FilePairing } from '../core/files'
import { LINKABLE, prefixesOf } from '../core/schema-index'
import type { ApiInput, EntryRef } from '../core/types'
import type { ViewMode } from '../lines/model'
import type { ScrollOption } from '../lines/minimap'
import type { ExampleFormat } from '../lines/style'
import type { LinesViewOptions } from '../lines/view'
import { createSession, type Mode, type Resolution, type Session, type SessionOptions } from '../session/session'
import type { UsageLink } from '../worker/protocol'
import { createExamples, type ExamplesBlock } from './examples'
import { esc } from './html'
import { examplesWidth, linkResponses } from './viewer/examples-pane'
import { type ExamplesAt, type Layout, resolveExamples, type Theme } from './viewer/context'
import type { ChangeMarks } from '../lines/model'
import { type EntryPaneHost, EntryPane, stackActions, stackItems, stackOptions, withDocumentParts, entrySource } from './viewer/entry-pane'
import { EntryStack, type StackOptions } from './stack'
import { createDescriptions } from './descriptions'
import { followLinks, type LinkOptions } from './links'
import { actionContext, actionsOf, type EntryActionEvent, type EntryActions } from './actions'
import { LinesView } from '../lines/view'
import { AUTO_MAX, type ScrollHeight, StaticScroller } from '../lines/scroller'
import { type Fit, watchFit, watchMedia } from './adaptive'
import { isEntryInput, isSetCompare, isSetInput } from '../core/sets'
import { isFilesCompare, isFilesInput } from '../session/workspace'
import { type HistoryProvider, type HistoryRoute, type HistoryTarget, targetOf as historyTargetOf } from '../session/history'
import type { HistoryHost, HistoryState, WidthLimit } from './controller'
import { HistoryRoutes } from './history-routes'
import { historyBarFor } from './history-bar'

export interface EmbedOptions {
  /** a session to draw (shared: not destroyed with the embed); else the embed makes its own */
  session?: Session
  source?: ApiInput
  /** several documents, one workspace (`pointer` then takes addresses: `petstore#/paths/~1pets/get`, `petstore#`) */
  files?: ApiFile[]
  /** two versions of a document, or two sets of files */
  compare?:
    | { before: ApiInput; after: ApiInput; labels?: [string, string] }
    | { before: ApiFile[]; after: ApiFile[]; labels?: [string, string]; pairs?: FilePairing }
    | FileSetCompareInput
  /** every file of a folder at one version (`pointer` takes addresses: `specs/orders.yaml#/paths/~1orders/get`) */
  set?: FileSet
  /**
   * one file of a split spec by its path, its references read on demand with `read`: the entry file and every file
   * its references reach (the whole file's closure, not only what the pointer's entry uses), never the rest of the
   * folder
   */
  entry?: string
  /** with `entry`: reads a file by its path; with `set`: the files its references need outside it */
  read?: FileReader
  /** with `set` or `entry`: files, characters and reference depth (default 200, 10,000,000, 32) */
  limits?: WorkspaceLimits
  /** its own session: in a Web Worker (default true); false, a factory or 'auto' as SessionOptions['worker'] */
  worker?: SessionOptions['worker']
  /**
   * what to show: '' or '#' the whole document stacked; an entry's or any node's pointer (#/paths/~1pets/get). A
   * workspace: an address (`petstore#/paths/~1pets/get`; `petstore#` one file stacked, `#` every file stacked)
   */
  pointer: string
  /** documentation of a side, or the changes (default: changes for a comparison, else the document) */
  mode?: Mode
  /** changes: side by side or inline */
  layout?: Layout
  /** changes: replaced descriptions show the whole old and new text (default false: only their changed words marked) */
  disableWordDiff?: boolean
  /**
   * changes: how a replaced value and a replaced run of words are coloured: 'changed' (default) a colour of its own on
   * both sides, the old one struck; 'added-removed' the old one as removed and the new one as added
   */
  changeMarks?: ChangeMarks
  theme?: Theme
  /** changes: unchanged lines shown (default false: behind folds) */
  showUnchanged?: boolean
  /**
   * examples: as the viewer style says (default; unset there: 'block'), beside or after each section ('block'),
   * behind a Schema | Example tab on each section ('tab'), or in a panel beside the lines ('sidebar'; 'panel' is its
   * earlier name)
   */
  examples?: ExamplesAt
  /**
   * how examples show a JSON value: 'json' or 'yaml' always (no toggle), 'json-yaml' / 'yaml-json' a JSON | YAML
   * toggle that starts on JSON / on YAML. Default: the page-wide viewer style's `exampleFormat`, else 'json-yaml'.
   */
  exampleFormat?: ExampleFormat
  /** the whole document's stack: entries open at the start */
  expand?: 'none' | 'all' | 'first'
  /** the whole document's stack lists schemas and types too, or only what a client calls (unset = the format's default: off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf) */
  showSchemas?: boolean | undefined
  /** the Links tab beside the Examples (default false; `setShowLinks`) */
  showLinks?: boolean
  /** the whole document's stack: the widest its content is, centred (px or a CSS length; default the whole width) */
  stackMaxWidth?: number | string
  /**
   * the scrollbar beside the lines: 'standard' a thin scrollbar with ticks for the changes and problems, 'preview' a
   * miniature of the lines with the changes highlighted (no ticks), 'none' no bar; `{ mode, width, markers }`.
   * 'style' (the default): as the page-wide viewer style's `scroll` says, else 'standard'. Changed later with
   * `setScroll`.
   */
  scroll?: ScrollOption
  /**
   * 'auto' (default): the embed is as tall as its lines up to `maxHeight`, then they scroll (it fits an auto-height
   * parent, a page's flow). 'fill': it fills its host, which must give it a height.
   */
  height?: ScrollHeight
  /** 'auto': the largest height of the lines, px or a CSS length ('80vh', '30rem'; 'none': no limit); default '80vh' */
  maxHeight?: number | string
  /** where pop-up lists open (default: the embed's root node: the document, or the shadow root it is in) */
  portal?: HTMLElement | ShadowRoot
  /** links in descriptions: where absolute links open, and a host's click handler (see the viewer's `links`) */
  links?: LinkOptions
  /**
   * a host's buttons on the entry (its title line) and, for a whole document, on each bar of its stack; a press is the
   * `action` event. `setActions`.
   */
  actions?: EntryActions
  /**
   * the host's versions of what the embed shows (task 007): the examples panel gets a History tab (examples not in a
   * panel: a panel with History only), and a version picked there shows it, with the history bar above the lines.
   * `setHistory`.
   */
  history?: HistoryProvider
}

export interface EmbedEvents {
  /** the pointer was resolved and its lines are on the way */
  ready: { resolution: Resolution }
  /**
   * a type name that is an entry of the document, or a link in a description, was clicked; a workspace: `entry` an entry key, `pointer` an address
   * (`common#/components/schemas/Pet`), `file` its file (a definition of another file links to that file)
   */
  link: {
    /** 'type': a type name; 'description': a link in a description (`href` as written there); 'usage': a Links tab item */
    kind: 'type' | 'description' | 'usage'
    /** a type: the entry it names; a description: the entry it belongs to (`file#pointer` in a workspace) */
    pointer: string
    /** that entry's id (an entry key in a workspace; '' for the document itself) */
    entry: string
    text: string
    file?: string
    /** a description's link: its target as written (`../docs/auth.md`); `#` for a refused scheme */
    href?: string
    /** 'usage': the Links tab section the item was in (`uses`, `usedInOperations`, `usedInSchemas`) */
    section?: UsageLink
  }
  error: { kind: string; message: string }
  /** one of a host's buttons was pressed (see the `actions` option) */
  action: EntryActionEvent
  /**
   * history mode started, changed or ended (`state` undefined). `cause`: 'user' the reader (the panel, the bar), 'api'
   * a call (`openHistory`, `closeHistory`, `setHistory`), 'load' a host load ended it. History loads emit this, not
   * `ready`.
   */
  history: { state: HistoryState | undefined; cause: 'user' | 'api' | 'load' }
}

export interface Embed {
  readonly session: Session
  readonly resolution: Resolution | undefined
  setPointer(pointer: string): Promise<Resolution | undefined>
  setMode(mode: Mode): void
  setLayout(layout: Layout): void
  /** changes: replaced descriptions show their changed words marked (true) or the whole texts */
  setWordDiff(on: boolean): void
  /** changes: how a replaced value is coloured, 'changed' (a colour of its own) or 'added-removed' */
  setChangeMarks(marks: ChangeMarks): void
  setTheme(theme: Theme): void
  /** the scrollbar: 'standard', 'preview', 'none' or 'style' (or with its width and ticks); the position stays */
  setScroll(scroll: ScrollOption): void
  /**
   * the height: 'auto' (as tall as the lines up to `maxHeight`) or 'fill' (as the host); what is left out stays.
   * The lines, the position and what is open stay; nothing is asked of the session again.
   */
  setSize(size: { height?: ScrollHeight; maxHeight?: number | string }): void
  /** other buttons on the entry (see the `actions` option) */
  setActions(actions: EntryActions | undefined): void
  /** replaces the link options (rules, disableSchemaLinks, target, onClick) and redraws */
  setLinks(links: LinkOptions | undefined): void
  /** the Links tab in the examples column, or not */
  setShowLinks(show: boolean): void
  /** set or unset the history provider; in history mode the document loaded is restored first */
  setHistory(history: HistoryProvider | undefined): void
  /**
   * Show a past version (`{ version }`), or compare two (`{ from, version }`; no `version`: with the current one):
   * View draws the version's side, Diff the changes, whatever `mode` says. Resolves true once shown; View of the
   * version marked current is `closeHistory`. An `entry` + `read` embed compares with the current version through the
   * version its list marks current.
   */
  openHistory(route: HistoryRoute): Promise<boolean>
  /** leave history mode: the document loaded before comes back, drawn in the embed's own mode */
  closeHistory(): Promise<void>
  /** history mode's state (undefined: the document loaded) */
  readonly historyState: HistoryState | undefined
  expandAll(): void
  collapseAll(): void
  on<E extends keyof EmbedEvents>(event: E, cb: (e: EmbedEvents[E]) => void): () => void
  destroy(): void
}

/** the examples panel's largest height under the lines (below 900 px, D-25) */
const PANEL_MAX = '60vh'

export function createEmbed(host: HTMLElement, options: EmbedOptions): Embed {
  const listeners = new Map<string, Set<(e: any) => void>>()
  const emit = <E extends keyof EmbedEvents>(e: E, v: EmbedEvents[E]) => listeners.get(e)?.forEach((cb) => cb(v))
  const own = !options.session
  const session = options.session ?? createSession(undefined, { worker: options.worker })
  setPortal(host, options.portal)
  let pointer = options.pointer
  let mode: Mode | undefined = options.mode
  let layout: Layout = options.layout ?? 'side-by-side'
  let theme: Theme = options.theme ?? 'system'
  let wordDiff = !options.disableWordDiff
  let changeMarks: ChangeMarks = options.changeMarks === 'added-removed' ? 'added-removed' : 'changed'
  const hideUnchanged = !(options.showUnchanged ?? false)
  const showSchemas = options.showSchemas
  const examples: ExamplesAt = options.examples ?? 'style'
  /** where examples go: the option, else the page-wide style's, else a block beside or after each section */
  const exAt = () => resolveExamples(examples, 'block')
  let resolution: Resolution | undefined
  let seq = 0
  let actions = options.actions
  /** the Links tab beside the examples (design 002 D-01) */
  let showLinks = !!options.showLinks
  /** a Links item chosen: a `link` event of kind 'usage' (D-17) */
  const onUsage = (entry: string, file?: string, section?: UsageLink) => {
    const e = session.entry(entry, currentMode())
    const f = file ?? e?.file
    emit('link', {
      kind: 'usage',
      pointer: `${f ?? ''}#${e?.pointer ?? ''}`,
      entry,
      text: e?.title ?? entry,
      ...(f !== undefined ? { file: f } : {}),
      ...(section ? { section } : {}),
    })
  }
  const stackUsage = (): StackOptions['usage'] => (showLinks ? { session, onUsage, mode: currentMode } : undefined)
  let size: { height: ScrollHeight; maxHeight: number | string } = {
    height: options.height ?? 'auto',
    maxHeight: options.maxHeight ?? AUTO_MAX,
  }

  host.classList.add('av-root', 'av-embed')
  if (size.height === 'auto') host.classList.add('av-embed-auto')
  // the lines (or the stack) scroll themselves: as tall as they are up to a maximum ('auto'), or as the host ('fill')
  host.innerHTML = '<div class="av-embed-body"><div class="av-embed-in"></div></div>'
  const body = host.querySelector<HTMLElement>('.av-embed-body')!
  const inner = host.querySelector<HTMLElement>('.av-embed-in')!

  const media = window.matchMedia('(prefers-color-scheme: dark)')
  const themeOf = (): 'light' | 'dark' => (theme === 'system' ? (media.matches ? 'dark' : 'light') : theme)
  const applyTheme = () => {
    host.dataset.theme = themeOf()
  }
  media.addEventListener('change', applyTheme)
  applyTheme()
  /** the change marks' colours (api-viewer-next#006): 'added-removed' is a class on the root */
  const applyMarks = () => host.classList.toggle('lb-marks-ar', changeMarks === 'added-removed')
  applyMarks()

  /** a mode the host set while in history mode (D-30: it works there as in the viewer; cleared as history moves) */
  let histMode: Mode | undefined
  /** what history mode draws (D-30): View the version, Diff the changes; none outside it and for the restore load */
  const historyMode = (): Mode | undefined => {
    const h = hist.state
    const info = session.info
    if (!h || (info && hist.core.restores(info.generation))) return undefined
    return histMode ?? (h.mode === 'view' ? 'after' : 'diff')
  }
  const currentMode = (): Mode => {
    const m = historyMode() ?? mode ?? session.defaultMode()
    return m !== 'after' && !session.info?.diff ? 'after' : m
  }
  // ---- the embed's width (api-viewer-next#008, D-25): no bar and no overlays; below 900 px the examples panel goes
  // under the lines and the changes are drawn inline unless side by side was picked there (D-18, as the controller)
  let fit: Fit | undefined
  let limit: WidthLimit = 'none'
  /** side by side was picked (`setLayout`) while the limit was 'inline-default': drawn there */
  let pickedNarrow = false
  /** the layout drawn: the choice (`layout`), limited by the width */
  const applied = (): Layout =>
    limit === 'inline'
      ? 'inline'
      : limit === 'inline-default'
        ? layout === 'side-by-side' && pickedNarrow
          ? 'side-by-side'
          : 'inline'
        : layout
  const coarse = watchMedia('(pointer: coarse)', () => applyPreview())
  /** a preview scrollbar is drawn as a standard one below 900 px or on a coarse pointer (D-21) */
  const noPreview = () => !!fit?.overlayLeft || coarse.on
  const view = (): ViewMode => (currentMode() === 'diff' ? applied() : 'docs')
  let scroll: ScrollOption = options.scroll ?? 'style'
  const cycleState = new Map<string, Set<string>>()
  const lineOptions = (): Omit<LinesViewOptions, 'frame' | 'height'> => ({
    view: view(),
    labels: session.info?.labels ?? ['before', 'after'],
    theme: themeOf(),
    showUnchanged: !hideUnchanged,
    disableWordDiff: !wordDiff,
    changeMarks,
    examples: exAt() === 'sidebar' ? 'external' : exAt(),
    ...(options.exampleFormat ? { exampleFormat: options.exampleFormat } : {}),
    // example value diffs in the session's worker
    valueDiff: (pairs) => session.valueDiffs(pairs),
    scroll,
    // the embed's own default when neither its option nor the page-wide style sets one
    scrollDefault: 'standard',
    ...(noPreview() ? { disablePreview: true } : {}),
  })
  // descriptions: one cached renderer (link rules, schema links) for every lines view of the embed
  const descriptions = createDescriptions(session, currentMode, (e) => emit('error', e))
  descriptions.setLinks(options.links)
  const paneHost: EntryPaneHost = {
    session,
    mode: currentMode,
    lines: lineOptions,
    describe: (e) => descriptions.forFile(e.file),
    opened(id) {
      const k = `${currentMode()}|${id}`
      let s = cycleState.get(k)
      if (!s) cycleState.set(k, (s = new Set()))
      return s
    },
    hideSchemas: showSchemas === undefined ? undefined : !showSchemas,
    size,
    grouping: () => '',
    // a Protobuf file's stack: its examples columns fixed at the top of their entries, as the document's
    stackExtras: () => ({ stickyExamples: false, usage: stackUsage() }),
    onError: (message) => emit('error', { kind: 'lines', message }),
    actions: (e) => (actions ? actionsOf(actions, actionContext(session, e, currentMode())) : []),
    onAction: (e, id, anchor) => emit('action', { ...actionContext(session, e, currentMode()), id, anchor }),
  }
  const pane = new EntryPane(paneHost, inner)

  // ---- history mode (task 007): the embed's own core; its target is what the pointer resolves to
  let lastTarget: HistoryTarget | undefined
  const targetNow = (): HistoryTarget => {
    const r = resolution
    if (r && r.kind !== 'missing') {
      const t =
        r.kind === 'document'
          ? historyTargetOf(session, undefined, r.file, currentMode())
          : historyTargetOf(session, r.entry, r.file, currentMode())
      lastTarget = t
      return t
    }
    return lastTarget ?? historyTargetOf(session, undefined, undefined, currentMode())
  }
  /** what the pointer addresses is not in the version shown (the state's `absent`) */
  let absentNow = false
  const histCbs = new Set<() => void>()
  /** what the History panel and the bar show may have changed */
  const notifyHistory = () => {
    for (const cb of [...histCbs]) cb()
  }
  // the routes the controller uses too; the embed has one place: what its pointer resolves to
  const hist = new HistoryRoutes(session, options.history, {
    place: () => ({ entry: undefined, file: undefined }),
    targetFor: () => targetNow(),
    isCurrent: () => true,
    absent: () => absentNow,
    entered: () => {
      absentNow = false
    },
    ended: () => {
      absentNow = false
    },
    emit: (e) => {
      histMode = undefined
      placeBar(!!e.state)
      emit('history', e)
      notifyHistory()
    },
  })
  /** the panel's and the bar's access to history */
  const histHost: HistoryHost = {
    watch: (t, cb) => hist.core.watch(t, cb),
    more: (t) => hist.core.more(t),
    retry: (t) => hist.core.retry(t),
    version: (id) => hist.core.version(id),
    target: () => hist.target(),
    open: (route) => hist.open(route, undefined, 'user'),
    close: () => hist.close('user'),
    provided: () => hist.core.provided,
    state: () => (hist.state ? { ...hist.state } : undefined),
    on: (cb) => {
      histCbs.add(cb)
      return () => histCbs.delete(cb)
    },
  }
  /** whether the version shown lacks what the pointer addresses (the panel and the bar stay, D-15) */
  function setAbsent(absent: boolean): void {
    if (absent === absentNow) return
    absentNow = absent
    const h = hist.state
    if (!h) return
    const { absent: _, ...rest } = h
    hist.state = absent ? { ...rest, absent: true } : rest
    notifyHistory()
  }
  const themeCbs = new Set<() => void>()
  const bar = historyBarFor(
    {
      host: histHost,
      theme: () => themeOf(),
      on: (cb: () => void) => {
        themeCbs.add(cb)
        return () => themeCbs.delete(cb)
      },
    },
    { afterExit: () => focusAfterExit(), phone: () => !!fit?.phone },
  )
  /** the bar above the lines in history mode only (the embed's markup outside it is unchanged) */
  function placeBar(on: boolean): void {
    if (!on) bar.root.remove()
    else if (bar.root.nextElementSibling !== body) host.insertBefore(bar.root, body)
  }
  /** after the exit: the History tab when shown, else the lines */
  function focusAfterExit(): void {
    const tab = host.querySelector<HTMLElement>('.av-expane [role="tab"][data-tab="history"]')
    if (tab && !tab.closest('[hidden]')) return tab.focus()
    inner.querySelector<HTMLElement>('.lb-vp')?.focus({ preventScroll: true })
  }
  /** a version's label (its row's), else its id */
  const labelOf = (id: string | undefined) => (id === undefined ? 'the current version' : (hist.core.version(id)?.label ?? id))
  /** what a pointer the version lacks reads in history mode (D-15): "Not in v1.4.0." */
  const notIn = (): string | undefined => {
    const h = hist.state
    if (!h || historyMode() === undefined) return undefined
    if (h.mode === 'view') return `Not in ${labelOf(h.version)}.`
    return `Not in ${labelOf(h.from)} or ${labelOf(h.version)}.`
  }
  /**
   * the pointer to resolve: an `entry` + `read` embed's pointer is in its file; a version that is a workspace takes it
   * as an address in that file (D-11)
   */
  const pointerNow = (): string => {
    const original = hist.core.original
    const input = session.input
    // only a workspace version (a file list or a set, or two of them) holds the entry's file (D-11)
    const workspace = isSetInput(input) || isSetCompare(input) || isFilesInput(input) || isFilesCompare(input)
    if (!isEntryInput(original) || !workspace || !(pointer === '' || pointer.startsWith('#'))) return pointer
    return `${original.entry}${pointer === '' ? '#' : pointer}`
  }
  let stack: EntryStack | undefined
  let nodeView: LinesView | undefined
  let exBlock: ExamplesBlock | undefined
  let exEl: HTMLElement | undefined
  let exSc: StaticScroller | undefined
  let exWidth: (() => void) | undefined

  let unlinkEx: (() => void) | undefined
  /** the examples panel follows the response the lines show (a switch), and a response picked in it shows in them */
  function linkEx(view: LinesView | undefined): void {
    unlinkEx?.()
    unlinkEx = exBlock && view ? linkResponses(exBlock, view) : undefined
  }

  function clear(): void {
    linkEx(undefined)
    pane.close()
    stack?.destroy()
    stack = undefined
    nodeView?.destroy()
    nodeView = undefined
    inner.innerHTML = ''
  }

  function message(text: string): void {
    clear()
    inner.innerHTML = `<div class="av-embed-msg">${esc(text)}</div>`
  }

  /** the entry the examples panel was last given */
  let exEntry: string | undefined
  /** the panel has History only (examples kept in the lines, Q-06) */
  let exOnly = false
  function examplesFor(entry: string | undefined): void {
    exEntry = entry
    // the whole document's stack: a column in each open entry (the stack's); one entry: its column beside it (a
    // comparison: Before | After | Diff per example); with a history provider and examples in the lines, a panel with
    // History only (task 007 Q-06)
    const only = exAt() !== 'sidebar'
    if ((only && !hist.core.provided) || stack || (exBlock && exOnly !== only)) {
      exWidth?.()
      exWidth = undefined
      exSc?.destroy()
      exEl?.remove()
      linkEx(undefined)
      exBlock?.destroy()
      exBlock = exSc = exEl = undefined
      host.classList.remove('av-ex-panel')
      if ((only && !hist.core.provided) || stack) return
    }
    if (!exBlock) {
      exEl = document.createElement('aside')
      exEl.className = 'av-expane'
      exEl.setAttribute('aria-label', 'Examples')
      body.appendChild(exEl)
      exSc = new StaticScroller(exEl, { label: 'Examples', className: 'lb-sc-hover' })
      applyPanelHeight()
      exWidth = examplesWidth(exEl, body)
      host.classList.add('av-ex-panel')
      exOnly = only
      exBlock = createExamples(exSc.el, {
        session,
        theme: themeOf(),
        ...(options.exampleFormat ? { exampleFormat: options.exampleFormat } : {}),
        showLinks: showLinks && !only,
        history: { host: histHost, only },
      })
      exBlock.on('usage', (e) => onUsage(e.entry, e.file, e.section))
    }
    exBlock.setResponse(undefined)
    void exBlock.show(entry, currentMode())
  }

  /** `quiet`: a history load's draw (no `ready`, D-30) */
  async function draw(quiet = false): Promise<Resolution | undefined> {
    const my = ++seq
    const info = session.info
    host.classList.toggle('av-diff', currentMode() === 'diff')
    host.classList.toggle('av-inline', applied() === 'inline')
    if (!info) {
      clear()
      return undefined
    }
    let r: Resolution
    try {
      r = await session.resolve(pointerNow(), currentMode())
    } catch (e) {
      if (my !== seq) return undefined
      message(messageOf(e))
      emit('error', { kind: 'resolve', message: messageOf(e) })
      return undefined
    }
    if (my !== seq) return undefined
    resolution = r
    clear()
    const current = () => my === seq && !!session.info
    // in history mode a pointer the version lacks: "Not in v1.4.0.", the bar and the panel stay (D-15)
    const absent = notIn()
    setAbsent(r.kind === 'missing' && absent !== undefined)
    if (r.kind === 'missing') {
      if (absent !== undefined) {
        message(absent)
        return r
      }
      message(`Nothing at ${r.pointer || '#'}.`)
      emit('error', { kind: 'missing', message: `nothing at ${r.pointer}` })
      return r
    }
    if (!quiet) emit('ready', { resolution: r })
    if (r.kind === 'document') {
      // a workspace: `file#` that file's stack; `#` every file's, each after its band
      // the document's own parts (Info open, Security, Servers) at the top, each a section of the stack
      const { items } = await withDocumentParts(paneHost, stackItems(paneHost, session.outline(currentMode(), r.file)))
      if (!current()) return undefined
      const so = stackOptions(paneHost, items, options.expand)
      if (options.stackMaxWidth !== undefined) so.maxWidth = options.stackMaxWidth
      // examples 'sidebar': the stack's column in each open entry (the lines of one entry keep the column beside them),
      // fixed at the top of its entry: an embed scrolls with its page, the column does not follow the reading line
      if (exAt() === 'sidebar') {
        so.lines = () => ({ ...lineOptions(), examples: 'sidebar' })
        so.stickyExamples = false
      }
      stack = new EntryStack(inner, so)
      examplesFor(undefined)
      return r
    }
    if (r.kind === 'node') {
      const e: EntryRef = { id: r.entry, kind: 'node', title: r.title, pointer: r.pointer }
      nodeView = new LinesView(inner, entrySource(paneHost, e), { ...lineOptions(), ...size, describe: descriptions.forFile(r.file) })
      examplesFor(r.entry)
      linkEx(nodeView)
      return r
    }
    const e = session.entry(r.entry, currentMode())
    if (!e) {
      message(`No entry ${r.entry}.`)
      return r
    }
    examplesFor(e.id)
    try {
      await pane.open(e, current)
      if (current()) linkEx(pane.view)
    } catch (err) {
      if (current()) {
        message(messageOf(err))
        emit('error', { kind: 'lines', message: messageOf(err) })
      }
    }
    return r
  }

  // ---- links: a type name that names an entry of the document
  function linkOf(el: Element): EmbedEvents['link'] | undefined {
    const raw = el.textContent?.trim()
    // a type label names the entry; a type (`array[Pet]`) names it in brackets
    const text = el.classList.contains('lb-tk-t') ? raw?.match(/\[([^\]]+)\]$/)?.[1] : raw
    const o = session.outline(currentMode())
    if (!text || !o) return undefined
    let hit: EntryRef | undefined
    for (const e of o.entries.values()) {
      if (!LINKABLE.has(e.kind)) continue
      if (e.title === text || e.subtitle === text) {
        hit = e
        break
      }
    }
    // a workspace: a definition of another file is named `<prefix>.<name>` where it is used (the prefix: the file's
    // stem, `common` for `specs/common.yaml`): it links to its own file
    const files = session.info?.files
    if (!hit && files && text.includes('.'))
      for (const [file, prefix] of prefixesOf(files)) {
        if (!text.startsWith(`${prefix}.`)) continue
        const name = text.slice(prefix.length + 1)
        for (const e of session.outline(currentMode(), file)?.entries.values() ?? [])
          if (LINKABLE.has(e.kind) && e.title === name) {
            hit = e
            break
          }
        if (hit) break
      }
    if (!hit) return undefined
    // the entry drawn links nowhere
    if (resolution?.kind === 'entry' && resolution.entry === hit.id) return undefined
    if (hit.file !== undefined) return { kind: 'type', pointer: `${hit.file}#${hit.pointer}`, entry: hit.id, text, file: hit.file }
    return { kind: 'type', pointer: `#${hit.pointer}`, entry: hit.id, text }
  }
  const LINK = '.lb-tk-l, .lb-tk-t'
  const onOver = (ev: MouseEvent) => {
    const el = (ev.target as HTMLElement).closest?.(LINK)
    if (el && !el.classList.contains('av-link') && linkOf(el)) el.classList.add('av-link')
  }
  const onClick = (ev: MouseEvent) => {
    const el = (ev.target as HTMLElement).closest?.(LINK)
    if (!el) return
    const l = linkOf(el)
    if (l) emit('link', l)
  }
  inner.addEventListener('mouseover', onOver)
  inner.addEventListener('click', onClick)
  // links in descriptions: the entry they belong to (a stack's item, else the one drawn)
  const fileOf = (id: string | undefined) =>
    (id !== undefined ? session.entry(id, currentMode())?.file : undefined) ??
    (resolution && 'file' in resolution ? resolution.file : undefined)
  let links = options.links
  const offLinks = followLinks(
    inner,
    () => links,
    (a) => {
      const item = a.closest<HTMLElement>('.av-stk-i[data-id]')
      const entry = item?.dataset.id ?? (resolution && 'entry' in resolution ? resolution.entry : undefined)
      const file = fileOf(entry)
      return { ...(entry !== undefined ? { entry } : {}), ...(file !== undefined ? { file } : {}) }
    },
    (l) => {
      // a schema link is a type link to its entry, so a host that handles type links gets them too (design.md D-11)
      if (l.schema) {
        const t = session.entry(l.schema.entry, currentMode())
        const file = l.schema.file
        emit('link', {
          kind: 'type',
          pointer: `${file ?? ''}#${t?.pointer ?? ''}`,
          entry: l.schema.entry,
          text: l.text,
          ...(file !== undefined ? { file } : {}),
        })
        return
      }
      const e = l.entry !== undefined ? session.entry(l.entry, currentMode()) : undefined
      const pointer = `${l.file ?? ''}#${e?.pointer ?? ''}`
      emit('link', {
        kind: 'description',
        pointer,
        entry: l.entry ?? '',
        text: l.text,
        href: l.href,
        ...(l.file !== undefined ? { file: l.file } : {}),
      })
    },
    // a schema link stays in place: the embed shows one entry, the host decides (the `link` event)
    { fileOf: (id) => session.entry(id, currentMode())?.file },
  )

  /** the layout drawn: the root's class and the lines (the same views, redrawn in place) */
  function applyLayout(): void {
    host.classList.toggle('av-inline', applied() === 'inline')
    const patch = { view: view() }
    pane.update(patch)
    stack?.update(patch)
    nodeView?.update(patch)
  }
  /** the examples panel's scroller: below 900 px under the lines, as tall as its examples up to 60vh; else it fills */
  function applyPanelHeight(): void {
    if (fit?.overlayLeft) exSc?.sc.setHeight('auto', PANEL_MAX)
    else exSc?.sc.setHeight('fill')
  }
  let previewOff = false
  function applyPreview(): void {
    const on = noPreview()
    if (on === previewOff) return
    previewOff = on
    const patch = { disablePreview: on }
    pane.update(patch)
    stack?.update(patch)
    nodeView?.update(patch)
  }
  // nothing is recreated across widths: CSS moves the panel, the scroller changes its sizing in place, and only a
  // change of the layout drawn redraws the lines
  const offFit = watchFit(host, (f) => {
    const wasPanel = !!fit?.overlayLeft
    const was = applied()
    fit = f
    const next: WidthLimit = f.phone ? 'inline' : f.overlayLeft ? 'inline-default' : 'none'
    if (next !== limit) {
      limit = next
      if (applied() !== was) applyLayout()
    }
    if (f.overlayLeft !== wasPanel) applyPanelHeight()
    applyPreview()
  })

  const offSession = [
    session.on('ready', (info) => {
      cycleState.clear()
      // a history load or the restore: drawn without `ready` (D-30)
      void draw(hist.core.owns(info.generation))
      // a load (a host load drops the lists): the panel watches again
      notifyHistory()
    }),
    session.on('error', (e) => {
      message(`${e.kind}: ${e.message}`)
      emit('error', e)
    }),
    session.on('destroy', () => clear()),
  ]

  const api: Embed = {
    session,
    get resolution() {
      return resolution
    },
    setPointer(p) {
      pointer = p
      return draw()
    },
    setMode(m) {
      mode = m
      if (hist.state) histMode = m
      void draw()
    },
    setLayout(l) {
      layout = l
      // side by side picked where it is drawn only when picked (640-899) is the reader's pick (D-18)
      if (l === 'inline' || limit === 'none') pickedNarrow = false
      else if (limit === 'inline-default') pickedNarrow = true
      applyLayout()
    },
    setWordDiff(on) {
      if (!!on === wordDiff) return
      wordDiff = !!on
      const patch = { disableWordDiff: !wordDiff }
      pane.update(patch)
      stack?.update(patch)
      nodeView?.update(patch)
    },
    setChangeMarks(marks) {
      const m: ChangeMarks = marks === 'added-removed' ? 'added-removed' : 'changed'
      if (m === changeMarks) return
      changeMarks = m
      applyMarks()
      const patch = { changeMarks }
      pane.update(patch)
      stack?.update(patch)
      nodeView?.update(patch)
    },
    setTheme(t) {
      theme = t
      applyTheme()
      for (const cb of [...themeCbs]) cb()
      const patch = { theme: themeOf() }
      pane.update(patch)
      stack?.update(patch)
      nodeView?.update(patch)
      exBlock?.setTheme(themeOf())
    },
    setScroll(s) {
      scroll = s
      const patch = { scroll }
      pane.update(patch)
      stack?.update(patch)
      nodeView?.update(patch)
    },
    setLinks(l) {
      links = l
      descriptions.setLinks(l)
      // the lines drawn again with the new rules (the cache was cleared)
      pane.update({})
      stack?.update({})
      nodeView?.update({})
    },
    setShowLinks(on) {
      if (on === showLinks) return
      showLinks = on
      exBlock?.setShowLinks(on)
      stack?.setUsage(stackUsage())
      pane.stack?.setUsage(stackUsage())
    },
    setActions(a) {
      actions = a
      pane.refreshActions()
      stack?.setActions(stackActions(paneHost).actions)
    },
    setSize(next) {
      size = { height: next.height ?? size.height, maxHeight: next.maxHeight ?? size.maxHeight }
      host.classList.toggle('av-embed-auto', size.height === 'auto')
      pane.setSize(size)
      stack?.setSize(size.height, size.maxHeight)
      nodeView?.setSize(size.height, size.maxHeight)
    },
    setHistory(h) {
      hist.setProvider(h)
      notifyHistory()
      // the panel follows: History only comes or goes with the provider
      if (resolution && resolution.kind !== 'missing') examplesFor(exEntry)
    },
    openHistory: (route) => hist.open(route, undefined, 'api'),
    closeHistory: () => hist.close('api'),
    get historyState() {
      return hist.state ? { ...hist.state } : undefined
    },
    expandAll() {
      if (stack) return stack.expandAll()
      if (nodeView) return nodeView.expandAll()
      pane.expandAll()
    },
    collapseAll() {
      if (stack) return stack.collapseAll()
      if (nodeView) return nodeView.collapseAll()
      pane.collapseAll()
    },
    on(event, cb) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(cb)
      return () => listeners.get(event)!.delete(cb)
    },
    destroy() {
      setPortal(host, undefined)
      seq++
      offFit()
      coarse.off()
      for (const f of offSession) f()
      bar.destroy()
      themeCbs.clear()
      // history mode: the original back into a session the embed does not destroy (D-28)
      hist.dispose(!own)
      histCbs.clear()
      inner.removeEventListener('mouseover', onOver)
      inner.removeEventListener('click', onClick)
      offLinks()
      descriptions.destroy()
      media.removeEventListener('change', applyTheme)
      clear()
      exWidth?.()
      exBlock?.destroy()
      exSc?.destroy()
      if (own) session.destroy()
      host.innerHTML = ''
      host.classList.remove('av-root', 'av-embed', 'av-embed-auto', 'av-diff', 'av-inline', 'av-ex-panel', 'lb-marks-ar')
      delete host.dataset.theme
      listeners.clear()
    },
  }

  const limits = options.limits ? { limits: options.limits } : {}
  if (options.compare) void session.load({ ...options.compare }).catch(() => undefined)
  else if (options.entry !== undefined && options.read)
    void session.load({ entry: options.entry, read: options.read, ...limits }).catch(() => undefined)
  else if (options.set)
    void session.load({ set: options.set, ...(options.read ? { read: options.read } : {}), ...limits }).catch(() => undefined)
  else if (options.files) void session.load({ files: options.files }).catch(() => undefined)
  else if (options.source) void session.load(options.source).catch(() => undefined)
  else if (session.info) void draw()
  return api
}
