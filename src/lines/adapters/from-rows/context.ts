/** The conversion context (Ctx, RowsInput) and the small helpers every module uses. (Part of the rows → lines converter, see ./index.ts.) */
import { lastKey } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import {
  type DiffMarks,
  type EntrySummary,
  type EntryView,
  type FormatId,
  type MarkMeta,
  type Pointer,
  type Problem,
  type Section,
} from '../../../core/types'
import type { Line, Severity, Token, TokenKind, TokenMark } from '../../model'

/**
 * The document pointers a line stands for (its row's value, a detail's key, a section), read by `locate` (a change's
 * pointer → its line). A WeakMap, not a `Line` field: lines, their fixtures and the DSL stay as they are.
 */
export const LINE_PTRS = new WeakMap<Line, readonly Pointer[]>()

/** a line stands for these pointers too */
export function tagLine<L extends Line | undefined>(l: L, ...ptrs: (Pointer | undefined)[]): L {
  if (l) tagWith(l, ptrs)
  return l
}

/** `tagLine` with an array (the converter's reads: taken as they are when the line has no tag yet) */
export function tagWith(l: Line, ptrs: readonly (Pointer | undefined)[]): void {
  const had = LINE_PTRS.get(l) as Pointer[] | undefined
  if (!had) {
    let all = true
    for (const p of ptrs) if (p === undefined) all = false
    const own = all ? (ptrs as Pointer[]) : (ptrs.filter((p) => p !== undefined) as Pointer[])
    if (own.length) LINE_PTRS.set(l, own)
    return
  }
  let out: Pointer[] | undefined
  for (const p of ptrs) if (p !== undefined && !had.includes(p) && !out?.includes(p)) (out ??= []).push(p)
  if (out) LINE_PTRS.set(l, [...had, ...out])
}

/** a line that stands for nothing yet stands for these pointers (the lines under a field its own did not tag) */
export function tagUntagged<L extends Line | undefined>(l: L, ...ptrs: (Pointer | undefined)[]): L {
  return l && LINE_PTRS.has(l) ? l : tagLine(l, ...ptrs)
}

/** a copy of a line stands for what the line stood for */
export function keepTag<L extends Line>(from: Line, to: L): L {
  const t = LINE_PTRS.get(from)
  if (t && !LINE_PTRS.has(to)) LINE_PTRS.set(to, t)
  return to
}

export interface RowsInput {
  format: FormatId
  view: EntryView
  /** the entry's rows, expanded the way the reader sees them (hideUnchanged off: unchanged runs fold here) */
  rows: Row[]
  /** the document the rows read (RowModel.document): the entry's slice */
  doc: unknown
  /** marks of the comparison; absent = documentation */
  diff?: DiffMarks
  /** the entry's status in the comparison */
  status?: EntrySummary['status']
  /** schema names per row id in the before / after documents (the merged document inlines references that changed) */
  names?: { before?: Map<string, string>; after?: Map<string, string>; afterValues?: Map<string, unknown> }
  /** a comparison: the entry's slice of each version's own document (read when an example is made from a schema) */
  sideDocs?: (side: Side) => unknown
  /** lines at most; the rest is cut with a note */
  maxLines?: number
  /**
   * a schema entry (a JSON-Schema-based schema, a Protobuf message) gets a generated `Example` line, made as a body's
   * (its own `example` first) (design 002 D-18)
   */
  schemaExamples?: boolean
  /** problems the converter found inside the entry: a chip on the line of the row they are about */
  problems?: Problem[]
}

export type Side = 'before' | 'after'

export type Whole = 'add' | 'remove'

/** a node row with its detail rows and child nodes */
export interface TNode {
  row: Row
  details: Row[]
  kids: TNode[]
}

export interface TSection {
  row: Row
  section: Section
  /** markdown and keyvalue rows */
  items: Row[]
  nodes: TNode[]
}

export interface Ctx {
  in: RowsInput
  doc: unknown
  marks: Map<Pointer, MarkMeta>
  diff: boolean
  /** the whole entry was added or removed: no folds, every line carries its tint */
  whole?: Whole
  byId: Map<string, Row>
  family: 'json' | 'graphql' | 'proto'
  /** problem chips per row id */
  problems: Map<string, Token[]>
  /** parameters moved to another location: note per row id */
  moved: Map<string, string>
  /** the streaming producer runs: large parts may be deferred (see `deferLines`) */
  stream?: boolean
}

const RANK: Severity[] = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified']

export const worst = (...s: (Severity | undefined)[]): Severity | undefined =>
  s.filter((x): x is Severity => !!x).sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0]

export const tok = (kind: TokenKind, text: string, mark?: TokenMark): Token => (mark ? { kind, text, mark } : { kind, text })

export const keyOf = (r: Row) => r.origin?.c.key ?? lastKey(r.id)

export const roleOf = (r: Row) => r.origin?.c.role

export const refShort = (ref: unknown) =>
  String(ref ?? '')
    .split('/')
    .pop()!
    .split('.')
    .pop()!

export const oneLine = (s: unknown) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
