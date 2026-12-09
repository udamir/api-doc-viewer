/**
 * Core contracts of the viewer (docs/architecture/03 §3.5). Everything here is plain data or a pure function, so the
 * same types are used in the worker (diff index) and in the main thread (rows, renderer).
 */

export type FormatId = 'openapi' | 'asyncapi' | 'graphapi' | 'protoapi' | 'jsonschema'

export type DiffType = 'breaking' | 'risky' | 'non-breaking' | 'deprecated' | 'annotation' | 'unclassified'
export type ActionType = 'add' | 'remove' | 'replace' | 'rename'

/** Diff meta as api-smart-diff writes it under `$diff` (one entry per changed child key / array index). */
export interface MarkMeta {
  action: ActionType
  type: DiffType
  /** replace: the before value; rename: the old key */
  replaced?: unknown
}

/** Counts per diff type, in the order of DIFF_TYPES. */
export type Counts = [number, number, number, number, number, number]

/** JSON pointer (RFC 6901), root = "". */
export type Pointer = string

export interface Badge {
  text: string
  tone: 'method' | 'kind' | 'muted' | 'warn'
  /** css token suffix, e.g. "get" -> --av-method-get */
  token?: string
}

export interface EntryRef {
  /** stable id, also the route segment */
  id: string
  kind: string
  title: string
  subtitle?: string
  badge?: Badge
  deprecated?: boolean
  /** pointer of the entry value in the rendered document */
  pointer: Pointer
  /** pointers whose add/remove/rename marks decide the entry status (the entry value and its containers) */
  statusPointers?: Pointer[]
  /** an entry made of several values (a Protobuf `extend` block: its fields): their pointers, all in its slice */
  members?: Pointer[]
  /** a schema entry (OpenAPI and AsyncAPI component schemas, JSON Schema): its shape, the sidebar's OBJ / ARR / ENUM… */
  shape?: SchemaShape
  /** an AsyncAPI operation: the address of its channel (the name in 2.x), what the sidebar's Channels grouping splits */
  channel?: string
  /** a workspace of several files: the entry's file (its `id` is then an entry key, `file:entry`) */
  file?: string
  /**
   * a document-level entry: the facts its overview's head lists (a Protobuf file entry: its syntax or edition,
   * package, imports and options), in order
   */
  details?: { key: string; value: string }[]
}

/** what a schema entry is at its top level: its type, an enum, a combination or a reference */
export type SchemaShape =
  | 'object'
  | 'array'
  | 'enum'
  | 'string'
  | 'integer'
  | 'number'
  | 'boolean'
  | 'null'
  | 'oneOf'
  | 'anyOf'
  | 'allOf'
  | 'ref'

export interface Group {
  id: string
  label: string
  description?: string
  entries: string[]
  children: Group[]
}

export interface Outline {
  title: string
  version?: string
  description?: string
  format: FormatId
  specVersion?: string
  stats: { label: string; value: number }[]
  groupings: string[]
  /** groups per grouping mode */
  groups: Record<string, Group[]>
  entries: Map<string, EntryRef>
}

/** One part of a row's type label; marks on `pointer` make the part show before / after values. */
export interface TypePart {
  text: string
  pointer?: Pointer
  /** formats a replaced (before) raw value */
  format?: (value: unknown) => string
}

export interface Flag {
  text: string
  pointer?: Pointer
  tone?: 'required' | 'deprecated' | 'muted' | 'info'
}

export type DetailKind = 'text' | 'markdown' | 'list' | 'code'

export interface Detail {
  key: string
  label: string
  kind: DetailKind
  /** text / markdown / code value */
  value?: string
  /** list items (enum values, examples); each item may carry its own pointer */
  items?: { text: string; pointer?: Pointer }[]
  pointer?: Pointer
  /** formats a replaced (before) raw value */
  format?: (value: unknown) => string
}

/** A child slot of a node: where its value lives and how to label it. */
export interface ChildRef {
  key: string
  label: string
  /** pointer of the child value in the rendered document */
  pointer: Pointer
  value: unknown
  role?: string
  /** extra flags contributed by the parent (e.g. "required" from the parent's required list) */
  flags?: Flag[]
  /** label prefix for variants ("oneOf") */
  prefix?: string
  /** extra details contributed by the parent (e.g. "Then also" from the parent's dependentRequired) */
  details?: Detail[]
}

/** What a dialect reads from one schema-like value. */
export interface NodeShape {
  type: TypePart[]
  flags: Flag[]
  details: Detail[]
  children: ChildRef[]
  /** short badge before the key (e.g. protobuf field number) */
  badge?: string
  /** pointer of the named type the children come from (nominal references); used for cycle detection */
  through?: Pointer
  /** name of that type, shown next to the type label */
  refName?: string
}

export interface DialectContext {
  /** root of the rendered document (for $ref resolution) */
  root: unknown
  resolve(ref: string): { value: unknown; pointer: Pointer } | undefined
}

export interface SchemaDialect {
  read(value: unknown, pointer: Pointer, ctx: DialectContext, role?: string): NodeShape
  /** a reference the row builder expands lazily (local `$ref`, anchors, `$dynamicRef`, `$recursiveRef`) */
  refOf(value: unknown): string | undefined
  /** the shape of a reference's target with the keywords written next to the reference applied (or flagged) */
  siblings?(refValue: unknown, refPointer: Pointer, target: NodeShape, ctx: DialectContext): NodeShape
}

export type SectionKind = 'nodes' | 'markdown' | 'keyvalues'

export interface Section {
  id: string
  title: string
  subtitle?: string
  kind: SectionKind
  /** nodes: top-level children rendered at depth 0 */
  nodes?: ChildRef[]
  markdown?: string
  /** pointer of the section value (marks on it frame the whole section) */
  pointer?: Pointer
  keyvalues?: { key: string; value: string; pointer?: Pointer }[]
  /** dialect for this section (defaults to the adapter's) */
  dialect?: SchemaDialect
}

export interface EntryView {
  ref: EntryRef
  header: { title: string; path?: string; description?: string; tags?: string[]; source?: string }
  sections: Section[]
}

export interface FormatAdapter {
  id: FormatId
  label: string
  detect(doc: unknown): boolean
  outline(doc: any): Outline
  entry(doc: any, id: string): EntryView | undefined
  dialect: SchemaDialect
  /** entries a pointer belongs to (diff index: counts per entry) */
  entryOf(pointer: Pointer, doc: any): string[]
  /** pointers an entry needs besides its own subtree and its references (default: the entry pointer) */
  slicePointers?(entry: EntryRef): Pointer[]
  /** the engine folds diffs but keeps their meta in merged (ProtoApi): marks are collected from merged too */
  foldsDiffs?: boolean
  /** keys whose `$ref`s the viewer shows as names only (interfaces, implementedBy, directive usages): changes of their
   *  targets do not belong to the entry that names them */
  nameOnlyRefKeys?: string[]
  /** identity of an array item, used to translate diff paths (before indexes) into merged indexes */
  identity?(arrayPointer: Pointer, item: unknown): string | undefined
  /**
   * facts a slice cannot hold because they need the whole document, per pointer of the slice: the names of the
   * schemas that extend a discriminator parent through allOf (OpenAPI). The worker puts them on the slice as
   * `$extendedBy: { before, after }` (see EXTENDED_BY).
   */
  extendedBy?(doc: unknown, slice: unknown): Record<Pointer, string[]>
}

/** root key of a slice that carries FormatAdapter.extendedBy for each side */
export const EXTENDED_BY = '$extendedBy'

/** A change from api-smart-diff, joined with the merged document. */
export interface ChangeRecord {
  id: number
  type: DiffType
  action: ActionType
  description: string
  scope: string
  path: Pointer
  origin?: Pointer
  /** where the change is in the merged document; undefined when it could not be resolved */
  mergedPointer?: Pointer
  entries: string[]
  dedupeKey: string
  /** a workspace: where the change is in the file that declares it (`common#/components/schemas/Pet/properties/tag`) */
  address?: string
}

export interface EntrySummary {
  status: 'added' | 'removed' | 'renamed' | 'changed' | 'unchanged'
  /** changes per type, every usage counted (a change in a type used at three places counts three times) */
  counts: Counts
  /**
   * changes per type, each change once (a change reached through several usages, a recursive or shared type, counts
   * once, at its most severe type): what the entry's change list holds, and what the overview and the entry head count
   */
  distinct?: Counts
  changes: number[]
}

/** The full index, built and kept in the worker. */
export interface DiffIndexData {
  marks: [Pointer, MarkMeta][]
  subtree: [Pointer, Counts][]
  changes: ChangeRecord[]
  entries: [string, EntrySummary][]
  totals: Counts
  totalsDeduped: Counts
  errors: { kind: string; message: string; path: Pointer }[]
  stats: { compareMs: number; indexMs: number; marks: number; diffs: number; unresolved: number }
}

/** What the main thread receives once per comparison: per-entry status and counts, totals, errors. */
export interface DiffSummaryData {
  entries: [string, EntrySummary][]
  totals: Counts
  totalsDeduped: Counts
  errors: DiffIndexData['errors']
  stats: DiffIndexData['stats']
}

export interface DiffSummary {
  entries: Map<string, EntrySummary>
  totals: Counts
  totalsDeduped: Counts
  errors: DiffIndexData['errors']
  stats: DiffIndexData['stats']
}

/** Changes that are the same change reported at several usages (a shared type changed), shown as one line. */
export interface ChangeGroup {
  key: string
  type: DiffType
  action: ActionType
  description: string
  scope: string
  origin?: Pointer
  /** where the change is, as api-smart-diff reports it (the first usage's path) */
  path: Pointer
  /** a workspace: that path's address in the file that declares it (`common#/components/schemas/Pet/properties/tag`) */
  address?: string
  count: number
  /** merged pointers of the first usages (navigation cycles through them) */
  pointers: Pointer[]
  /** at least one usage could not be located in the merged document */
  unresolved?: boolean
}

/** The diff of one slice: marks of its copied containers, counts of its stubs, and (for an entry) its grouped changes. */
export interface EntryDiffData {
  marks: [Pointer, MarkMeta][]
  stubs: [Pointer, Counts][]
  groups: ChangeGroup[]
}

/** What rows and cells read: marks, counts at and below each pointer (stubs included), grouped changes. */
export interface DiffMarks {
  marks: Map<Pointer, MarkMeta>
  stubs: Map<Pointer, Counts>
  subtree: Map<Pointer, Counts>
  groups: ChangeGroup[]
}

/**
 * A problem the converter found in the document (Protobuf build issues, a `$ref` to a file that cannot be read): shown
 * as a chip on the line it is about.
 */
export interface Problem {
  pointer: Pointer
  level: 'error' | 'warning'
  message: string
  /** a `$ref` to another file that could not be followed */
  ref?: RefProblem
}

/**
 * A `$ref` to another file that could not be followed: `missing` the path is not one of the files, `outside` it leaves
 * the files' root (`../` above it, or an absolute path), `remote` a URL that is not one of the files, `unreadable` the
 * host could not read it, `limit` a workspace limit was reached
 */
export interface RefProblem {
  kind: 'missing' | 'outside' | 'remote' | 'unreadable' | 'limit'
  /** the reference as written (`../common/schemas.yaml#/components/schemas/Money`) */
  ref: string
  /** the file it resolves to (`common/schemas.yaml`) */
  path: string
  /** the file that holds the reference */
  from: string
  /** a comparison: the version it is in */
  side?: 'before' | 'after'
  /** why the host's reader could not read it (`unreadable`, `outside`, `remote` from a reader) */
  reason?: string
}

/**
 * What the viewer opens. A document can reference other files with `$ref`: a `.proto` file where a schema goes (drawn
 * as Protobuf) and a `.md` file for a description. Those files come from `files` (path relative to the document →
 * text) or, for a document opened by `url`, are fetched relative to it.
 */
export type ApiInput =
  | { document: unknown; files?: Record<string, string> }
  | { text: string; name?: string; files?: Record<string, string> }
  | { graphql: string }
  | { proto: Record<string, string> }
  | { url: string }
