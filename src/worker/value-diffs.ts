// The `valueDiff` request: example values compared in the worker (src/core/value-diff.ts), the last results kept. Needs
// no loaded document. A batch yields to the worker's queue every 40 ms, so a stream in flight is not starved.
import { diffValueTexts, type ValueDiff, type ValueDiffOptions, type ValueDiffPair } from '../core/value-diff'
import type { ErrorResponse, Request, ValueDiffResponse } from './protocol'

/** results kept (by both texts, their media types and the options) */
const KEEP = 64
const cache = new Map<string, ValueDiff>()

const keyOf = (p: ValueDiffPair, o: ValueDiffOptions | undefined) =>
  `${p.before.length}:${p.after.length}:${p.media?.[0] ?? ''}\u0000${p.media?.[1] ?? ''}\u0000${o ? JSON.stringify(o) : ''}\u0000${p.before}\u0000${p.after}`

/** one pair compared, from the cache when it was compared lately */
export function valueDiffOf(p: ValueDiffPair, o?: ValueDiffOptions): ValueDiff {
  const k = keyOf(p, o)
  const hit = cache.get(k)
  if (hit) {
    cache.delete(k)
    cache.set(k, hit)
    return hit
  }
  const d = diffValueTexts(p, o)
  cache.set(k, d)
  while (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  return d
}

export async function handleValueDiff(
  req: Extract<Request, { type: 'valueDiff' }>,
  o: { pause?: boolean } = {},
): Promise<ValueDiffResponse | ErrorResponse> {
  const diffs: ValueDiff[] = []
  let t = performance.now()
  for (const p of req.pairs) {
    diffs.push(valueDiffOf(p, req.options))
    if (o.pause !== false && performance.now() - t > 40) {
      await new Promise((r) => setTimeout(r, 0))
      t = performance.now()
    }
  }
  return { id: req.id, type: 'valueDiff', diffs }
}
