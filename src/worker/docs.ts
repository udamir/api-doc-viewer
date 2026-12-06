// The documents of one load or comparison as the worker keeps them (a workspace keeps one per file): the document(s),
// their outlines, the diff index. Built here for `load`, `compare` and each file of a `workspace`.
import { MarkLookup, buildDiffIndex, hydrateSummary, summarize, type AsdDiff } from '../core/diff-index'
import type {
  ChangeRecord,
  Counts,
  DiffIndexData,
  DiffSummary,
  DiffSummaryData,
  EntrySummary,
  FormatAdapter,
  FormatId,
  Outline,
  Pointer,
  Problem,
} from '../core/types'
import { problemsOf } from './convert'
import type { DocKey } from './protocol'

/** the documents of a load or comparison, which never cross to the main thread whole */
export interface HandlerSession {
  format: FormatId
  adapter: FormatAdapter
  docs: Partial<Record<DocKey, unknown>>
  /** converter problems per document (the merged document shows the after document's) */
  problems: Partial<Record<DocKey, Problem[]>>
  diff?: { marks: MarkLookup; subtree: Map<Pointer, Counts>; changes: ChangeRecord[]; entries: Map<string, EntrySummary> }
  /** outlines and summary as the main thread has them (the lines request builds an entry's lines here) */
  outlines: Partial<Record<DocKey, Outline>>
  summary?: DiffSummary
  /** a new load or comparison: cached lines of the previous one are dropped */
  gen: number
  /** a workspace: the file's id (the lines cache keeps the productions of several files) */
  file?: string
  /** a workspace: pointers of definitions hoisted from other files (the search leaves them to their own file) */
  hoisted?: string[]
}

/** one document: its outline */
export function docSession(document: unknown, format: FormatId, adapter: FormatAdapter, gen: number): HandlerSession {
  const outlines = { after: adapter.outline(document) }
  return { format, adapter, docs: { after: document }, problems: { after: problemsOf(document) }, outlines, gen }
}

/** a comparison of two documents of one format: the merged document, its diff index and the outlines of all three */
export async function compareSession(
  before: unknown,
  after: unknown,
  format: FormatId,
  adapter: FormatAdapter,
  gen: number,
): Promise<{ session: HandlerSession; index: DiffIndexData; summary: DiffSummaryData }> {
  const { apiCompare } = await import('api-smart-diff')
  const c0 = performance.now()
  const result = apiCompare(before, after, { metaKey: '$diff', arrayMeta: false })
  const compareMs = performance.now() - c0
  const index = buildDiffIndex({
    merged: result.merged,
    before,
    after,
    diffs: result.diffs as AsdDiff[],
    errors: result.errors as any,
    adapter,
    compareMs,
  })
  const outlines = { merged: adapter.outline(result.merged), before: adapter.outline(before), after: adapter.outline(after) }
  const summary = summarize(index)
  const session: HandlerSession = {
    outlines,
    summary: hydrateSummary(summary),
    gen,
    format,
    adapter,
    docs: { before, after, merged: result.merged },
    problems: { before: problemsOf(before), after: problemsOf(after), merged: problemsOf(after) },
    diff: {
      marks: new MarkLookup(new Map(index.marks)),
      subtree: new Map(index.subtree),
      changes: index.changes,
      entries: new Map(index.entries),
    },
  }
  return { session, index, summary }
}
