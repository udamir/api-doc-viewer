// The lines of an rpc of a .proto file (documentation, or a comparison of two versions), built by the viewer's own
// pipeline over the worker handler: for tests of what the lines and their examples say about an rpc.
import { hydrateEntryDiff, hydrateSummary } from '../../src/core/diff-index'
import type { EntryRef } from '../../src/core/types'
import { loadAdapter } from '../../src/formats/registry'
import { buildEntryLines, type EntrySource } from '../../src/lines/entry-lines'
import type { Line } from '../../src/lines/model'
import { handle } from '../../src/worker/handle'

/** the lines of the entry whose id contains `match` (an rpc: `Service/Method`); `before`: a comparison */
export async function protoLines(after: string, match: string, before?: string): Promise<Line[]> {
  const input = (t: string) => ({ proto: { 'x.proto': t } })
  const res = await handle({ id: 1, type: 'compare', before: input(before ?? after), after: input(after) })
  if (res.type !== 'compared') throw new Error(res.type === 'error' ? res.message : res.type)
  const src: EntrySource = {
    format: res.format,
    adapter: await loadAdapter(res.format),
    outlines: res.outlines,
    summary: hydrateSummary(res.summary),
    slice: async (key, id) => {
      const sl = await handle({ id: 2, type: 'slice', doc: key, entry: id, full: true })
      if (sl.type !== 'slice') throw new Error('no slice')
      return { doc: sl.doc, diff: sl.diff ? hydrateEntryDiff(sl.diff) : undefined, problems: sl.problems }
    },
    subtree: async (key, pointers) => {
      const sl = await handle({ id: 3, type: 'subtree', doc: key, pointers })
      return sl.type === 'slice' ? sl : undefined
    },
  }
  const key = before === undefined ? 'after' : 'merged'
  const outline = before === undefined ? src.outlines.after! : src.outlines.merged!
  const entry = [...outline.entries.values()].find((e: EntryRef) => e.id.includes(match))
  if (!entry) throw new Error(`no entry ${match}`)
  const built = await buildEntryLines(src, entry, { key: key as 'after', expandDepth: 8 })
  return built!.lines
}
