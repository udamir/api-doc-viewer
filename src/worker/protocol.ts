import type { ApiInput, ChangeGroup, Counts, DiffSummaryData, EntryDiffData, FormatId, Outline, Problem } from '../core/types'
import type { ValueDiff, ValueDiffOptions, ValueDiffPair } from '../core/value-diff'
import type { ExampleItem } from '../lines/examples'
import type { SearchQuery } from '../core/search'
import type { SearchResult } from './search'
import type { EntryFacts } from './facts'
import type { StoreChunk, Variant } from '../lines/store/structure'

/** which document of the session: the merged diff, or one side's documentation */
export type DocKey = 'merged' | 'before' | 'after'

/** a file of a workspace as the worker reads it */
export interface WorkerFile {
  id: string
  title: string
  /** where it sits: `$ref`s between files resolve against it */
  path: string
  /** absent: a text the worker holds by its `content` id (sent with an earlier request) */
  input?: ApiInput
  format?: FormatId
  /** an id of the content (a git blob id): equal ids, equal texts; parsing and bundling are reused across loads */
  content?: string
  /** the host could not read it: the file's error */
  error?: { kind: string; message: string }
}

/** a side of a workspace that is a file set: its root, the roots shown (default detected), the limits */
export interface WorkerSet {
  root?: string
  roots?: string[]
  /** a reader is there for misses (and an embed's entry) */
  read?: boolean
  /** an embed's entry: the one file shown, read first */
  entry?: string
  /** Protobuf: the folders import paths are relative to, without trailing `/` (default `[root ?? '']`) */
  importRoots?: string[]
  limits: { maxFiles: number; maxBytes: number; maxDepth: number }
}

/**
 * Several documents (a workspace): `files` each loaded; a comparison: `before` and `after` files, compared as `pairs`
 * say (a pair with one side only: a file added or removed as a whole). Every other request then names its `file`
 * (the pair's id in a comparison).
 */
export interface WorkspaceRequest {
  id: number
  type: 'workspace'
  files?: WorkerFile[]
  before?: WorkerFile[]
  after?: WorkerFile[]
  pairs?: { id: string; before?: string; after?: string }[]
  /** a set (a comparison: per side): roots shown only, limits, reads on demand */
  set?: WorkerSet
  sets?: { before?: WorkerSet; after?: WorkerSet }
}

/** a file a set references, read on demand: the worker asks, the page answers (`readResult`) */
export interface ReadAsk {
  path: string
  side: 'doc' | 'before' | 'after'
  from?: string
  ref?: string
}

/** what a read gave: a text, no such file (`null`), or why it could not be read */
export type ReadAnswer = { text: string; name?: string; content?: string } | null | { error: { kind: string; message: string } }

/** a file read but not shown: inline in the files that reference it, or unused */
export interface WorkspaceSource {
  path: string
  role: 'inline' | 'unused'
  usedBy: string[]
  side?: 'before' | 'after'
  read?: boolean
  error?: { kind: string; message: string }
}

/** one file of a workspace loaded (a comparison: one pair compared), or why it could not be */
export type WorkspaceFileResult =
  | {
      id: string
      ok: true
      format: FormatId
      role: 'api' | 'library'
      specVersion?: string
      version?: string | { before?: string; after?: string }
      apiTitle?: string
      outlines: Partial<Record<DocKey, Outline>>
      summary?: DiffSummaryData
      /** a comparison: the pair's status (renamed: paired files with another id, path or title) */
      status?: 'added' | 'removed' | 'renamed' | 'changed' | 'unchanged'
      /** ids of the files it references with `$ref` */
      refs: string[]
      convertMs: number
    }
  | { id: string; ok: false; kind: string; message: string }

/** a file of the workspace (the pair's id in a comparison); none: the one document or comparison loaded */
type InFile = { file?: string }

export type Request =
  | { id: number; type: 'load'; input: ApiInput }
  | { id: number; type: 'compare'; before: ApiInput; after: ApiInput }
  /** `full`: the whole entry at once, no stubs (scripts and tests read entries this way) */
  | WorkspaceRequest
  | ({ id: number; type: 'slice'; doc: DocKey; entry: string; full?: boolean } & InFile)
  | ({ id: number; type: 'subtree'; doc: DocKey; pointers: string[] } & InFile)
  /**
   * An entry's structure for a variant: its lines are built here in document
   * order, each chunk's structure is sent as columns (`linesChunk`, buffers transferred), then `linesDone`.
   * `opened`: rows opened on demand; `part`: the k-th part of a document entry (its stack); `first` / `chunk`: lines of
   * the first and of the next chunks (default 400 and 2,000).
   */
  | ({
      id: number
      type: 'lines'
      doc: DocKey
      entry: string
      opened: string[]
      variant: Variant
      part?: number
      first?: number
      chunk?: number
      /** a schema entry gets a generated example line (design 002 D-18) */
      schemaExamples?: true
    } & InFile)
  /** what a stack needs before an entry's lines: a document's parts and title, a Protobuf file's declarations */
  | ({ id: number; type: 'entryInfo'; doc: DocKey; entry: string } & InFile)
  /** stop a stream between chunks (read as soon as it arrives, not queued) */
  | { id: number; type: 'cancel'; target: number }
  /** the page's answer to a worker's `read` (read beside the queue, as a cancel is) */
  | { id: number; type: 'readResult'; key: number; answer: ReadAnswer }
  /** a JSON pointer into the normalized document: the whole document, an entry, a node (src/session/resolve.ts) */
  | ({ id: number; type: 'resolve'; doc: DocKey; pointer: string } & InFile)
  /** an entry's examples (its production pulled to the end) */
  | ({ id: number; type: 'examples'; doc: DocKey; entry: string; opened: string[]; schemaExamples?: true } & InFile)
  /**
   * The line of a document pointer in an entry's lines (a change's merged pointer): the pointers are tried in order,
   * the first that lands on a line deeper than the entry's own line wins. `opened` as the lines request's.
   */
  | ({ id: number; type: 'locate'; doc: DocKey; entry: string; opened: string[]; pointers: string[]; schemaExamples?: true } & InFile)
  /** a comparison: the change lists of these entries (the entry head's, without building their lines) */
  | ({ id: number; type: 'changes'; entries: string[] } & InFile)
  /** what the overview table shows of each entry: a short description, the query parameters */
  | ({ id: number; type: 'facts'; doc: DocKey } & InFile)
  /**
   * texts of a document that match a query (a comparison: of both versions, joined): built on the first search into an
   * index, run in slices outside the request queue, stopped by a `cancel`
   */
  | ({ id: number; type: 'search'; docs: DocKey[]; query: SearchQuery; limit?: number; perEntry?: number } & InFile)
  /** the schemas an operation uses or the entries that use a schema, per document side (compare: diffed) */
  | ({ id: number; type: 'usage'; doc: DocKey; entry: string } & InFile)
  /** example values compared (display detail, never counted); needs no loaded document */
  | { id: number; type: 'valueDiff'; pairs: ValueDiffPair[]; options?: ValueDiffOptions }

/**
 * Documents stay in the worker: the main thread receives outlines and the diff index once, then the structure of the
 * entries it opens (docs/architecture/03 §3.4).
 */
export type Response =
  /** the worker started (its first message): a client in 'auto' mode waits for it before sending requests */
  | { id: 0; type: 'ready' }
  | { id: number; type: 'loaded'; format: FormatId; outlines: Partial<Record<DocKey, Outline>>; ms: number }
  | {
      id: number
      type: 'compared'
      format: FormatId
      outlines: Partial<Record<DocKey, Outline>>
      summary: DiffSummaryData
      convertMs: number
      ms: number
    }
  | WorkspaceResponse
  | NeedResponse
  | { id: number; type: 'read'; key: number; ask: ReadAsk }
  | SearchResponse
  | UsageResponse
  | { id: number; type: 'slice'; doc: unknown; diff?: EntryDiffData; stubs: number; roots: string[]; problems?: Problem[]; ms: number }
  | LinesChunk
  | LinesDone
  | EntryInfoResponse
  | ExamplesResponse
  | ValueDiffResponse
  | { id: number; type: 'resolved'; resolution: Resolution }
  | LocatedResponse
  | { id: number; type: 'changes'; groups: [string, ChangeGroup[]][] }
  | { id: number; type: 'facts'; facts: [string, EntryFacts][] }
  | ErrorResponse

/** the hits of a search (`cancelled`: a newer search or a cancel stopped it) */
interface SearchResponse extends SearchResult {
  id: number
  type: 'searched'
}

/**
 * A workspace loaded: each file (each pair) ready or failed, in the order asked; a comparison's totals over every
 * pair (`totalsDeduped`: a change of a file other files use, seen through them too, counted once)
 */
export interface WorkspaceResponse {
  id: number
  type: 'workspace'
  files: WorkspaceFileResult[]
  totals?: Counts
  totalsDeduped?: Counts
  /** a set: the files read but not shown */
  sources?: WorkspaceSource[]
  ms: number
}

/** the worker does not hold these contents (evicted, or a new worker): send their texts again */
export interface NeedResponse {
  id: number
  type: 'need'
  contents: string[]
}

/**
 * Where a pointer is in an entry's lines: `key` the line (`L12`; a document entry: in its part `part`), `exact` when the
 * line stands for the pointer itself (else for its closest container drawn); `open`: the line is a part not laid out
 * (a type shown above, a level deeper) and the pointer is inside it: open that row (`LinesSource.openPart`) and ask
 * again. No key: the entry draws no line for it.
 */
export interface LocatedResponse {
  id: number
  type: 'located'
  key?: string
  part?: number
  exact: boolean
  /**
   * how the line stands for the pointer: `exact` the line is the pointer's own; `container` the closest container drawn;
   * `inside` the first line drawn inside it (an added schema's first field); `reference` the line that uses the type
   * it is in (a type the entry only names); `entry` none of these, the entry's first line
   */
  how?: 'exact' | 'container' | 'inside' | 'reference' | 'entry'
  open?: string
  /** the pointer that was found (one of those asked) */
  pointer?: string
}

/**
 * what a pointer addresses; a workspace: `file` the file it is in (an entry by entry key; a document with a file:
 * that file's whole document, without: the whole workspace)
 */
export type Resolution =
  | { kind: 'document'; pointer: ''; file?: string }
  | { kind: 'entry'; pointer: string; entry: string; side?: 'before' | 'after'; file?: string }
  | { kind: 'node'; pointer: string; entry: string; within?: string; title: string; side?: 'before' | 'after'; file?: string }
  | { kind: 'missing'; pointer: string }

/** the comparisons of a `valueDiff` request, in the order of its pairs */
export interface ValueDiffResponse {
  id: number
  type: 'valueDiff'
  diffs: ValueDiff[]
}

export interface ExamplesResponse {
  id: number
  type: 'examples'
  items: ExampleItem[]
}

/** one chunk of a lines request (more follow until `linesDone`) */
export interface LinesChunk {
  id: number
  type: 'linesChunk'
  chunk: StoreChunk
  /** production lines expected in all (the entry's rows), for the scroll height */
  estimate: number
  /** first chunk: the entry's change list (the entry head) */
  groups?: ChangeGroup[]
  /** the examples panel's items, when they changed */
  examples?: ExampleItem[]
  /** worker ms since the request arrived; first chunk: the entry's preparation (slice, rows) */
  ms: { since: number; prepare?: number }
}

/** the end of a lines request */
export interface LinesDone {
  id: number
  type: 'linesDone'
  /** production lines of the entry */
  lines: number
  chunks: number
  examples: ExampleItem[]
  /** the entry's errors and warnings (a stack bar shows them) */
  problems: { errors: number; warnings: number }
  cancelled?: boolean
  ms: { total: number; prepare: number; produce: number; structure: number }
}

export interface EntryInfoResponse {
  id: number
  type: 'entryInfo'
  /** the entry's change list */
  groups: ChangeGroup[]
  /** a document entry: its parts (one stack item each) and its title */
  parts?: { n: number; title: string; subtitle?: string; problems: { errors: number; warnings: number } }[]
  title?: { text: string; version?: string }
  /** a Protobuf file: what it declares, in order, with a heading at each group's first, and their problem counts */
  declarations?: { id: string; heading?: string; problems?: { errors: number; warnings: number } }[]
}

/** one link of the Links tab */
export interface UsageItem {
  /** id in the requested document's outline (merged in diff); a workspace: the entry key */
  entry: string
  /** the first-use place: `uses` inside the viewed entry (`Response 200`, `Pet.owner`), `usedIn*` inside the user */
  place: string
  /**
   * an operation's `uses`: its group: the section its first use's head names when it names one member of several
   * (`Parameters`, `Arguments`, ...), else that head (`Request body`, `Response 200`); an item reached through another
   * schema has the group of the item that leads to it
   */
  section?: string
  /** places of that link (absent: 1) */
  places?: number
  change?: 'added' | 'removed'
}

/**
 * The kind of links a section of the Links tab lists (design 002 R-11), never mixed: `uses` the schemas the entry
 * uses (an operation: every schema it reaches; a schema: the schemas it references directly), `usedInOperations` and
 * `usedInSchemas` the operations and schemas that use the entry directly
 */
export type UsageLink = 'uses' | 'usedInOperations' | 'usedInSchemas'

/** one section of the Links tab: one kind of links; `added` / `removed`: its marks in `diff` mode */
export interface UsageSection {
  link: UsageLink
  items: UsageItem[]
  added: number
  removed: number
}

/** the answer to a `usage` request */
export interface UsageResponse {
  id: number
  type: 'usage'
  /** an operation: `uses`; a schema: `uses`, `usedInOperations`, `usedInSchemas` (in this order); other kinds: none */
  sections: UsageSection[]
  /** the marks of every section */
  added: number
  removed: number
  ms: number
}

/** a failed request: the input (parse, unsupported) or the comparison failed, or the worker itself (worker) */
export interface ErrorResponse {
  id: number
  type: 'error'
  message: string
  kind: 'parse' | 'unsupported' | 'compare' | 'worker' | 'lines'
}

/** the answer to each request type (besides an error) */
export interface ResponseOf {
  load: Extract<Response, { type: 'loaded' }>
  compare: Extract<Response, { type: 'compared' }>
  workspace: WorkspaceResponse | NeedResponse
  readResult: ErrorResponse
  search: SearchResponse
  slice: Extract<Response, { type: 'slice' }>
  subtree: Extract<Response, { type: 'slice' }>
  lines: LinesDone
  entryInfo: EntryInfoResponse
  cancel: ErrorResponse
  resolve: Extract<Response, { type: 'resolved' }>
  examples: ExamplesResponse
  valueDiff: ValueDiffResponse
  locate: LocatedResponse
  changes: Extract<Response, { type: 'changes' }>
  facts: Extract<Response, { type: 'facts' }>
  usage: UsageResponse
}
