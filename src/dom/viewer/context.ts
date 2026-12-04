// What the main shell's parts share: its options, its session, the reader's state,
// the root's elements, and a few derived values. Each part (entry head, entry pane, stack pane, examples column, stats)
// is a function or class of this context.
import type { ScrollMode, ScrollOption } from '../../lines/minimap'
import type { DiffType, FormatId, Outline } from '../../core/types'
import type { LinesViewOptions } from '../../lines/view'
import type { ViewMode } from '../../lines/model'
import type { Mode, Session, SessionInfo } from '../../session/session'
import type { SidebarPart } from '../sidebar'

export type Layout = 'side-by-side' | 'inline'
export type Theme = 'light' | 'dark' | 'system'
/** one entry beside the outline, or every entry stacked */
export type Pane = 'single' | 'stacked'
/** where examples go: as the viewer style says, in the lines, or in a column beside them */
export type ExamplesAt = 'style' | 'inline' | 'panel'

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
  /** the open entry (single) or the one revealed (stacked); undefined: the overview */
  entry: string | undefined
  pane: Pane
  layout: Layout
  sidebar: boolean
  /** the sidebar's width, px */
  sidebarWidth: number
  examples: ExamplesAt
  /** the change types listed, in severity order */
  filters: DiffType[]
  hideUnchanged: boolean
  theme: Theme
  /** how the panes' scrollbars look: a preview of the lines, a thin bar, none */
  scroll: ScrollMode
  /** the theme drawn: `theme`, with 'system' resolved */
  appliedTheme: 'light' | 'dark'
  /** the changes bar above an entry's lines in a comparison (shown, or left out of the layout) */
  changesBar: boolean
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
}

export interface ViewerEvents {
  ready: { format: FormatId }
  navigate: { entry?: string; mode: Mode }
  /** after any change of the state: navigation, a setter, a load, the system theme */
  state: ViewerState
  error: { kind: string; message: string }
  stats: ViewerStats
}

export interface ViewState {
  mode: Mode
  entryId: string | undefined
  layout: Layout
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

/** the lines' view: the layout of a comparison in diff mode, else documentation */
export const linesMode = (c: ViewerCtx): ViewMode => (c.state.mode === 'diff' && c.loaded?.summary ? c.state.layout : 'docs')

export const themeOf = (c: ViewerCtx): 'light' | 'dark' => (c.host.dataset.theme === 'dark' ? 'dark' : 'light')

/**
 * Whether the shell shows its examples column beside the entry: the axis 'panel' in the single pane, in documentation.
 * In the stacked pane the examples are a column in each open entry, drawn by the stack.
 * A comparison has no column: its examples are in the lines, one block per section
 * with each side in its column (src/lines/example-block.ts).
 */
export const examplesColumn = (c: ViewerCtx): boolean =>
  c.state.examples === 'panel' && c.state.pane === 'single' && linesMode(c) === 'docs'

/**
 * The lines views' examples option: out of the lines when the shell's column shows them (single pane), 'panel' in
 * the stacked pane (the stack's column in each open entry), in the lines, or as the viewer style says
 */
export const examplesOption = (c: ViewerCtx): Pick<LinesViewOptions, 'examples'> =>
  c.state.examples === 'panel'
    ? { examples: c.state.pane === 'stacked' ? 'panel' : 'external' }
    : c.state.examples === 'inline'
      ? { examples: 'inline' }
      : {}
