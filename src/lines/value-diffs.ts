/**
 * The page's side of example value diffs: the pairs a view draws are asked for lazily (only when drawn), in one batch
 * per frame, from a differ (the session's worker, or the comparison imported on the page), and kept (the last 128).
 * A view draws a pending pair as its after value, then again when the answer arrives.
 */
import type { ValueDiffOptions } from '../core/value-diff'
import type { ValueDiff, ValueDiffPair } from '../core/value-rows'

/** compares pairs of example values (the session's `valueDiffs`, or the page's) */
export type ValueDiffer = (pairs: ValueDiffPair[]) => Promise<ValueDiff[]>

export type { ValueDiffPair } from '../core/value-rows'

/** compares on the page: the comparison's module (with api-smart-diff) is imported the first time */
export const pageDiffer: ValueDiffer = async (pairs) => {
  const { diffValueTexts } = await import('../core/value-diff')
  return pairs.map((p) => diffValueTexts(p))
}

/**
 * Compare two example values (one-line JSON or text, and their media types) on the page: the structural comparison
 * (api-smart-diff, no classification; never counted) imported the first time. A session's `valueDiffs` does the same in
 * its worker.
 */
export async function diffExampleValues(pair: ValueDiffPair, options?: ValueDiffOptions): Promise<ValueDiff> {
  const { diffValueTexts } = await import('../core/value-diff')
  return diffValueTexts(pair, options)
}

const KEEP = 128
const keyOf = (p: ValueDiffPair) =>
  `${p.media?.[0] ?? ''}\u0000${p.media?.[1] ?? ''}\u0000${p.before.length}\u0000${p.before}\u0000${p.after}`

export class ValueDiffCache {
  private done = new Map<string, ValueDiff>()
  private asked = new Set<string>()
  private queue = new Map<string, ValueDiffPair>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private gen = 0

  constructor(
    private differ: ValueDiffer,
    private onReady: () => void,
  ) {}

  /** a pair's diff: known, or pending (asked for in the next batch) */
  get(p: ValueDiffPair): ValueDiff | 'pending' {
    const k = keyOf(p)
    const hit = this.done.get(k)
    if (hit) {
      this.done.delete(k)
      this.done.set(k, hit)
      return hit
    }
    if (!this.asked.has(k)) {
      this.asked.add(k)
      this.queue.set(k, p)
      this.timer ??= setTimeout(() => this.flush(), 0)
    }
    return 'pending'
  }

  private flush() {
    this.timer = undefined
    const batch = [...this.queue]
    this.queue.clear()
    if (!batch.length) return
    const gen = this.gen
    this.differ(batch.map(([, p]) => p)).then(
      (diffs) => {
        if (gen !== this.gen) return
        batch.forEach(([k], i) => {
          this.asked.delete(k)
          this.done.set(k, diffs[i] ?? { kind: 'skip', reason: 'error' })
        })
        while (this.done.size > KEEP) this.done.delete(this.done.keys().next().value!)
        this.onReady()
      },
      (e: unknown) => {
        if (gen !== this.gen) return
        for (const [k] of batch) {
          this.asked.delete(k)
          this.done.set(k, { kind: 'skip', reason: 'error', message: String((e as Error)?.message ?? e) })
        }
        this.onReady()
      },
    )
  }

  /** another differ (a new session): what is known is dropped, late answers are ignored */
  reset(differ?: ValueDiffer): void {
    if (differ) this.differ = differ
    this.gen++
    this.done.clear()
    this.asked.clear()
    this.queue.clear()
  }

  destroy(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
    this.gen++
  }
}
