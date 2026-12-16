// What the main shell's parts share: its options, its session, the reader's state,
// the root's elements, and a few derived values. Each part (entry head, entry pane, stack pane, examples column, stats)
// is a function or class of this context.
import type { ScrollMode, ScrollOption } from '../../lines/minimap'
import type { FileInfo } from '../../core/files'
import type { ChangeGroup, DiffType, FormatId, Outline } from '../../core/types'
import type { LinesViewOptions } from '../../lines/view'
import type { ViewMode } from '../../lines/model'
import type { Mode, Session, SessionInfo } from '../../session/session'
import { type ExamplesPlace, examplesPlaceOf, readStyle } from '../../lines/style'
import type { SidebarPart } from '../sidebar'

import type { ChangeMarks, HistoryState, Layout, Theme } from '../controller'
import type { HistoryRoute } from '../../session/history'
import type { LinkContext } from '../links'
import type { EntryActionEvent } from '../actions'

export type { Layout, Theme }
/** one entry beside the outline, or every entry stacked */
export type Pane = 'single' | 'stacked'
/**
 * where examples go: as the viewer style says (else the component's default), beside or after each section
 * ('block'), behind a Schema | Example tab on each section ('tab'), in a column beside the lines ('sidebar'; 'panel'
 * is its earlier name). An earlier 'inline' (in the lines, no longer offered) is read as 'block'.
 */
export type ExamplesAt = 'style' | 'block' | 'tab' | 'sidebar' | 'panel'
/** where examples are: an axis value resolved (the style's when 'style', else `dflt`) */
type ExamplesPlaceAt = ExamplesPlace

export function resolveExamples(at: ExamplesAt | undefined, dflt: ExamplesPlaceAt): ExamplesPlaceAt {
  return (!at || at === 'style' ? undefined : examplesPlaceOf(at)) ?? readStyle().examples ?? dflt
}

export interface ViewerStats {
  format?: FormatId
  /** lines of the open entry received so far (all of them once its stream ended) */
  rows: number
  dom: number
  convertMs?: number
  compareMs?: number
  indexMs?: number
  diffs?: number
  marks?: number
  unresolved?: number
  /** the open entry: ms from opening it to its first lines drawn, and to its last chunk */
  firstLinesMs?: number
  buildMs?: number
  /** the open entry: the change `n` / `p` (or `nextChange`) stopped at, 1-based, of `total` (0: no changes) */
  change?: { position: number; total: number }
  hydrateMs?: number
}

/** what the reader sees: the mode, the open entry and every setting a host's bar shows (`viewer.state()`) */
export interface ViewerState {
  /** 'diff' (the changes), 'before' or 'after' (the documentation of one version); 'after' for one document */
  mode: Mode
  /** the open entry (single) or the one revealed (stacked); undefined: the overview. A workspace: an entry key */
  entry: string | undefined
  /** a workspace of several files: the open entry's file (undefined: the workspace's overview, or one document) */
  file?: string
  pane: Pane
  layout: Layout
  /**
   * the comparison's layout drawn: `layout`, or 'inline' where the viewer is too narrow for side by side (below 640 px
   * always; below 900 px unless side by side was picked there)
   */
  appliedLayout: Layout
  /** a comparison's replaced descriptions show their changed words marked */
  wordDiff: boolean
  /** how a replaced value is coloured: 'changed' (a colour of its own) or 'added-removed' */
  changeMarks: ChangeMarks
  sidebar: boolean
  /** the sidebar's width, px */
  sidebarWidth: number
  examples: ExamplesAt
  /** the change types listed, in severity order */
  filters: DiffType[]
  /** unchanged fields shown, not folded */
  showUnchanged: boolean
  theme: Theme
  /** how the panes' scrollbars look: a preview of the lines, a thin bar, none */
  scroll: ScrollMode
  /** the theme drawn: `theme`, with 'system' resolved */
  appliedTheme: 'light' | 'dark'
  /** history mode (the host's versions): the version shown or the two compared; absent outside it */
  history?: HistoryState
  /** the changes bar above an entry's lines in a comparison (shown, or left out of the layout) */
  changesBar: boolean
  /**
   * the grouping the outline, the stack and the overview follow, as chosen (`grouping`, `setGrouping`, or the sidebar's
   * view options): 'tag', 'path', 'kind', 'channel', 'service', 'flat'; '' the format's own
   */
  grouping: string
  /**
   * what is open over the viewer below 1200 px (api-viewer-next#008): 'nav' the drawer of entries, 'search' the drawer
   * in search mode, 'panel' the examples and links sheet; 'none' nothing (also a docked column, and the phone sheet's
   * peek). The `state` event follows every change, so a host's own buttons keep their `aria-expanded`.
   */
  overlay: 'none' | 'nav' | 'search' | 'panel'
}

/** a mode the document drawn has, with the label a switch shows ('Changes', or the label of a version) */
export interface ViewerMode {
  mode: Mode
  label: string
}

/** the document drawn, in the mode shown (`viewer.info()`): what a title, a mode switch and filter chips show */
export interface ViewerInfo {
  format: FormatId
  /** the document's title, version and specification version (of the version shown: before or after) */
  title: string
  version?: string
  specVersion?: string
  /** a comparison of two versions */
  diff: boolean
  /** the versions' labels (before, after) */
  labels: [string, string]
  /** the modes: diff, before and after for a comparison; after alone for one document */
  modes: ViewerMode[]
  /** a comparison: its changes per type over the whole document, each change once (the same in every mode) */
  counts?: Record<DiffType, number>
  /** a workspace of several files: its files (a comparison: its pairs); `title` then says how many */
  files?: FileInfo[]
}

export interface ViewerEvents {
  ready: { format: FormatId }
  /**
   * the viewer moved: `cause` 'user' (the reader), 'api' (the host's `navigate()`), 'load' (where a load landed);
   * `how` 'push' when the route (entry, file, mode, history) changed, else 'replace'. `history`: history mode's route
   * (the host's versions shown, not the browser's back / forward history); absent outside history mode.
   */
  navigate: {
    entry?: string
    mode: Mode
    file?: string
    cause: 'user' | 'api' | 'load'
    how: 'push' | 'replace'
    history?: HistoryRoute
  }
  /**
   * history mode (the host's versions, see the `history` option) started, changed or ended (`state` undefined).
   * `cause`: 'user' the reader, 'api' a call, 'load' a host load ended it or the route opened it.
   */
  history: { state: HistoryState | undefined; cause: 'user' | 'api' | 'load' }
  /** after any change of the state: navigation, a setter, a load, the system theme */
  state: ViewerState
  error: { kind: string; message: string }
  stats: ViewerStats
  /**
   * the stacked pane: the entry at the top of the view changed (the reader scrolled, an entry was revealed, or the
   * lines above it moved). `entry` the entry's id (a workspace: its entry key; a document's Info, Servers…: the document
   * entry's id), undefined above the first entry. Not a navigation: the route and `state().entry` stay.
   */
  entryInView: { entry: string | undefined; file?: string; mode: Mode }
  /** a link in a description was clicked (see the `links` option) */
  link: LinkContext
  /** one of a host's buttons on an entry was pressed (see the `actions` option) */
  action: EntryActionEvent
  /**
   * `c` on a change of the changes bar's list: where the change is (its path or address), copied where the page may
   * write the clipboard (a frame without clipboard access copies it itself)
   */
  copyPath: { group: ChangeGroup; path: string }
}

interface ViewState {
  mode: Mode
  entryId: string | undefined
  layout: Layout
  /** the comparison's layout drawn (the controller's, limited by the viewer's width) */
  readonly appliedLayout: Layout
  filters: Set<DiffType>
  hideUnchanged: boolean
  theme: Theme
  scroll: ScrollOption
  pane: Pane
  sidebar: boolean
  examples: ExamplesAt
  /** the changes bar above an entry's lines (a comparison) */
  changesBar: boolean
}

export interface ViewerCtx {
  host: HTMLElement
  session: Session
  /** the session's load this viewer shows (set when it is drawn) */
  loaded: SessionInfo | undefined
  state: ViewState
  hideSchemas: boolean | undefined
  expand: 'none' | 'all' | 'first' | undefined
  sidebar: SidebarPart
  stats: ViewerStats
  emit<E extends keyof ViewerEvents>(e: E, v: ViewerEvents[E]): void
  $<T extends HTMLElement>(sel: string): T
}

/** the outline of the document drawn */
export const outlineOf = (c: ViewerCtx): Outline | undefined => (c.loaded ? c.session.outline(c.state.mode) : undefined)

/** the lines' view: the layout drawn of a comparison in diff mode, else documentation */
export const linesMode = (c: ViewerCtx): ViewMode => (c.state.mode === 'diff' && c.loaded?.summary ? c.state.appliedLayout : 'docs')

export const themeOf = (c: ViewerCtx): 'light' | 'dark' => (c.host.dataset.theme === 'dark' ? 'dark' : 'light')

/** where the viewer's examples are: the axis, else the page-wide style's, else a sidebar */
export const examplesPlace = (c: ViewerCtx): ExamplesPlaceAt => resolveExamples(c.state.examples, 'sidebar')

/**
 * Whether the shell shows its examples column beside the entry: examples in a sidebar, in the single pane (in
 * documentation and in a comparison: Before | After | Diff per example). In the stacked pane the examples are a column
 * in each open entry, drawn by the stack.
 */
export const examplesColumn = (c: ViewerCtx): boolean => examplesPlace(c) === 'sidebar' && c.state.pane === 'single'

/**
 * The lines views' examples option: out of the lines when the shell's column shows them (single pane), 'sidebar' in
 * the stacked pane (the stack's column in each open entry), else where they go (block, tab)
 */
export const examplesOption = (c: ViewerCtx): Pick<LinesViewOptions, 'examples'> => {
  const at = examplesPlace(c)
  return at === 'sidebar' ? { examples: c.state.pane === 'stacked' ? 'sidebar' : 'external' } : { examples: at }
}
