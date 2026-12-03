/** The row tree: the flat engine rows grouped into sections and nodes with their details. (Part of the rows → lines converter, see ./index.ts.) */
import type { Row } from '../../../core/rows'
import { type TNode, type TSection } from './context'

export function tree(rows: Row[]): TSection[] {
  const out: TSection[] = []
  let cur: TSection | undefined
  const stack: TNode[] = []
  for (const r of rows) {
    if (r.kind === 'section') {
      cur = { row: r, section: r.section!, items: [], nodes: [] }
      out.push(cur)
      stack.length = 0
      continue
    }
    if (!cur) continue
    if (r.kind === 'markdown' || r.kind === 'keyvalue') {
      cur.items.push(r)
      continue
    }
    if (r.kind === 'detail') {
      for (let i = stack.length - 1; i >= 0; i--)
        if (stack[i]!.row.id === r.id) {
          stack[i]!.details.push(r)
          break
        }
      continue
    }
    while (stack.length && stack[stack.length - 1]!.row.depth >= r.depth) stack.pop()
    const t: TNode = { row: r, details: [], kids: [] }
    ;(stack.length ? stack[stack.length - 1]!.kids : cur.nodes).push(t)
    if (r.kind === 'node') stack.push(t)
  }
  return out
}
