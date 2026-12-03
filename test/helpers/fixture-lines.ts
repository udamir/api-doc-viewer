// Fixture lines: the viewer's own pipeline (src/lines/entry-lines.ts) over the worker handler's session, with the
// options of static output (repeated types open in place, 400 lines per entry).
import { hydrateEntryDiff } from '../../src/core/diff-index'
import type { DiffSummary, EntryRef, FormatAdapter, FormatId, Outline } from '../../src/core/types'
import { buildEntryLines, type DocKey, type EntryLines, type EntrySource } from '../../src/lines/entry-lines'
import { handle } from '../../src/worker/handle'

/** the current session of the worker handler (after a `load` or `compare` request) as an entry source */
export function sessionSource(
  format: FormatId,
  adapter: FormatAdapter,
  outlines: Partial<Record<DocKey, Outline>>,
  summary?: DiffSummary,
): EntrySource {
  let id = 10
  return {
    format,
    adapter,
    outlines,
    summary,
    slice: async (key, entry) => {
      const sl = await handle({ id: id++, type: 'slice', doc: key, entry, full: true })
      if (sl.type !== 'slice') throw new Error(sl.type === 'error' ? sl.message : 'no slice')
      return { doc: sl.doc, diff: sl.diff ? hydrateEntryDiff(sl.diff) : undefined, problems: sl.problems }
    },
    subtree: async (key, pointers) => {
      const sl = await handle({ id: id++, type: 'subtree', doc: key, pointers })
      return sl.type === 'slice' ? sl : undefined
    },
  }
}

/** a fixture's lines of one entry: everything open to a depth, repeated types in place, at most 400 lines */
export function fixtureLines(src: EntrySource, key: DocKey, entry: EntryRef | undefined): Promise<EntryLines | undefined> {
  return entry ? buildEntryLines(src, entry, { key, expandRepeats: true, expandDepth: 8, maxLines: 400 }) : Promise.resolve(undefined)
}
