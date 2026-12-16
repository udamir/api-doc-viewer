import './dom/styles.css'
import './lines/lines.css'

// ---- the session: parse, normalize, compare, outlines, lines sources, pointers, examples (headless) -----------------------
export { createSession, SessionError } from './session/session'
export { setWorkerFactory } from './worker/factory'
export type { UsageItem, UsageLink, UsageSection } from './worker/protocol'
export type {
  EntryExamples,
  EntryFacts,
  DocHit,
  DocSearch,
  DocSearchOptions,
  DocSearchResult,
  EntryInfo,
  EntryUsage,
  FilesCompareInput,
  FilesInput,
  LinesSourceHooks,
  Located,
  Mode,
  Resolution,
  SearchField,
  SearchQuery,
  Session,
  SessionEvents,
  SessionInfo,
  SessionInput,
  SessionNotice,
  SessionOptions,
  SessionState,
  WorkerFactory,
} from './session/session'

// ---- history (a host's versions of an entry or of the document) ------
export type {
  HistoryContent,
  HistoryListContext,
  HistoryPage,
  HistoryProvider,
  HistoryReadContext,
  HistoryRoute,
  HistoryTarget,
  HistoryVersion,
} from './session/history'

// ---- several documents in one session (a workspace): files, entry keys (`file:entry`), addresses (`file#/pointer`) ------
export { entryKey, parseAddress, parseEntryKey } from './core/files'
export { type SearchTab, tabOfField } from './core/search'
export type { ApiFile, FileInfo, FilePairing } from './core/files'
export { DEFAULT_LIMITS, FileReadError } from './core/sets'
export type {
  FileContent,
  FileEntryInput,
  FileReadContext,
  FileReader,
  FileSet,
  FileSetCompareInput,
  FileSetInput,
  SetFile,
  SourceInfo,
  WorkspaceLimits,
} from './core/sets'

// ---- the controller: the state the components share (open entry, mode, layout, filters, previous / next, response) ------
export {
  createController,
  type Controller,
  type ControllerEvents,
  type ControllerOptions,
  type ControllerState,
  type HistoryState,
  type ResponsesState,
} from './dom/controller'

// ---- the shells: the main viewer (layout axes), the embed by JSON pointer, the custom element ------------------------------
export { createViewer } from './dom/viewer'
export type { ChangeMarks } from './lines/model'
export type {
  ExamplesAt,
  Layout,
  Pane,
  RouteAdapter,
  Theme,
  Viewer,
  ViewerEvents,
  ViewerInfo,
  ViewerMode,
  ViewerOptions,
  ViewerOutline,
  ViewerRoute,
  ViewerState,
  ViewerStats,
} from './dom/viewer'
export { createEmbed, type Embed, type EmbedEvents, type EmbedOptions } from './dom/embed'
export type { LinkRule, LinkRuleProblem } from './core/link-rules'
export type { LinkContext, LinkOptions } from './dom/links'
export type { EntryAction, EntryActionContext, EntryActionEvent, EntryActions } from './dom/actions'
export { ApiViewerElement, defineApiViewer } from './dom/element'
export type { ApiViewerElementEventMap } from './dom/element'

// ---- components: the navigation sidebar, the examples block, the changes bar, the entry view -------------------------------------------
export {
  createSidebar,
  type Sidebar,
  type SidebarEvents,
  type SidebarFilter,
  type SidebarFilterState,
  type SidebarOptions,
  type SidebarStatus,
} from './dom/sidebar'
export { createExamples, type ExamplesBlock, type ExamplesEvents, type ExamplesOptions } from './dom/examples'
export {
  createChangesBar,
  type ChangesBar,
  type ChangesBarData,
  type ChangesBarEvents,
  type ChangesBarOptions,
  type ChangesLayout,
  type ChangePathDisplay,
} from './dom/changes-bar'
export { createHistoryBar, type HistoryBar, type HistoryBarOptions } from './dom/history-bar'
export { createEntryView, type EntryView, type EntryViewEvents, type EntryViewExamples, type EntryViewOptions } from './dom/entry-view'
export { pairExamples, type ExamplePair } from './lines/examples'
export { diffExampleValues, type ValueDiffer } from './lines/value-diffs'
export type { DataAction, DataChange, DataCounts, JsonDiffRow, Seg, ValueDiff, ValueDiffPair } from './core/value-rows'
export type { ValueDiffOptions } from './core/value-diff'
export { generateExample, generateProtoExample, type GenerateExampleOptions } from './core/generate'

// ---- change types: severity order (the order of `Counts`) and labels ------------------------------------------------------
export { DIFF_LABEL, DIFF_TYPES } from './core/diff-types'

// ---- formats --------------------------------------------------------------------------------------------------------------
export { detectFormat, UnsupportedDocumentError } from './formats/registry'

// ---- types a host meets: inputs, outline, entries, changes, problems -------------------------------------------------------
export type {
  ApiInput,
  Badge,
  ChangeGroup,
  Counts,
  DiffSummary,
  DiffType,
  EntryRef,
  EntrySummary,
  FormatId,
  Group,
  Outline,
  Problem,
  RefProblem,
  SchemaShape,
} from './core/types'

// ---- the line renderer: a lines view of lines or of a source; its style ------------------------------------------------------
export * from './lines/index'
