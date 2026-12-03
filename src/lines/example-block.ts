/**
 * Examples in a comparison: the example lines of a section (a request body's, a response's, a message's) are drawn as
 * one block in the lines, each side in its own column (side by side: the before example on the left, the after one on
 * the right, row by row; inline: before above after), with the status of each example as a whole (added, removed,
 * changed) instead of the severity of its lines: examples are data. This finds, for a visible line, its place in its
 * block (first, last), whether it starts an example, and that example's status.
 */
import type { ExampleRow, ExampleStatus, LineAction } from './model'

export type { ExampleRow, ExampleStatus } from './model'

/** the visible lines, as read for example blocks */
export interface ExampleLines {
  count: number
  /** visible position k is an example line */
  isExample(k: number): boolean
  /** visible position k starts an example: its `Example` line (a title or a lone value) */
  isHead(k: number): boolean
  depth(k: number): number
  action(k: number): LineAction
}

/** the status of an example from its lines' actions: added or removed as a whole, else changed when any line is */
export function statusOf(actions: readonly LineAction[]): ExampleStatus {
  if (actions.every((a) => a === 'add')) return 'added'
  if (actions.every((a) => a === 'remove')) return 'removed'
  return actions.every((a) => a === 'same') ? 'unchanged' : 'changed'
}

/**
 * Visible line k's place in its example block, or undefined when it is not an example line. A block is a run of
 * visible example lines; an example starts at the block's first line, at an `Example` line, or at a line less deep
 * than the example it follows (the examples panel reads them the same way).
 */
export function exampleRow(L: ExampleLines, k: number): ExampleRow | undefined {
  if (k < 0 || k >= L.count || !L.isExample(k)) return undefined
  let a = k
  while (a > 0 && L.isExample(a - 1)) a--
  let b = k
  while (b + 1 < L.count && L.isExample(b + 1)) b++
  // the example k belongs to: its first line, then its lines up to the next example
  let head = a
  let top = L.depth(a)
  for (let j = a + 1; j <= k; j++)
    if (L.isHead(j) || L.depth(j) < top) {
      head = j
      top = L.depth(j)
    }
  let end = k
  while (end < b && !(L.isHead(end + 1) || L.depth(end + 1) < top)) end++
  const actions: LineAction[] = []
  for (let j = head; j <= end; j++) actions.push(L.action(j))
  return { first: k === a, last: k === b, head: k === head, status: statusOf(actions) }
}
