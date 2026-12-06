/**
 * An example value's rows in YAML: the rows of pretty JSON (./value-rows.ts: one value's, or a value diff's with its
 * marks) mapped onto the rows YAML has, so the add / remove / change marks, `old → new`, the moves and the folds stay
 * on the same values: the YAML is never a text diff of two YAML dumps. Every key and scalar is written by the YAML
 * writer (./yaml-format.ts); this file only maps rows: a member `key: value`, an item `- value`, an opener `key:`
 * (its members and items on the rows under it), an item that is a container on one row with its first member or item
 * (`- name: Rex`, `- - 1`), closers and the root's braces without a row, the indent, and a multiline string's block
 * lines on rows of their own. The rows of one value read as the writer's text of it, line for line.
 */
import { type JsonDiffRow, textDiffRows, wordDiff } from './value-rows'
import { yamlKey, yamlScalarLines } from './yaml-format'

const opener = (r: JsonDiffRow) => r.text === '{' || r.text === '['
const closer = (r: JsonDiffRow) => r.key === undefined && (r.text === '}' || r.text === ']')
/** a row's scalar (JSON text: a string, number, literal, `{}`, `[]`) as YAML lines */
const linesOf = (json: string) => yamlScalarLines(JSON.parse(json))

const cache = new WeakMap<readonly JsonDiffRow[], JsonDiffRow[]>()

/**
 * The rows of pretty JSON (a value's, or a value diff's of `format: 'json'`) as YAML rows: `depth` the YAML indent
 * level, `lead` the item dashes a row starts with, `key` `name: ` (an opener's `name:`), `text` and `was` YAML
 * scalars, `block` a line of a multiline string. Kept per rows array (a diff's rows are drawn again on every frame).
 */
export function yamlRows(rows: readonly JsonDiffRow[]): JsonDiffRow[] {
  const hit = cache.get(rows)
  if (hit) return hit
  const out: JsonDiffRow[] = []
  /** item openers waiting for their first child, to share its row: the outermost, and the dashes so far */
  let pend: { first: JsonDiffRow; lead: string } | undefined
  const flush = () => {
    if (!pend) return
    const f = pend.first
    // a container item whose first child is on another side: the dash on a row of its own
    out.push({ ...omit(f), depth: Math.max(0, f.depth - 1), lead: pend.lead.trimEnd(), text: '', comma: [false, false] })
    pend = undefined
  }
  for (const r of rows) {
    if (closer(r) || (r.depth === 0 && opener(r))) continue
    const item = r.key === undefined && r.depth > 0
    if (pend && !(r.side === pend.first.side && (!pend.first.mark || r.mark === pend.first.mark))) flush()
    if (item && opener(r)) {
      if (pend) pend.lead += '- '
      else pend = { first: r, lead: '- ' }
      continue
    }
    const open = opener(r)
    const y: JsonDiffRow = { ...omit(r), depth: Math.max(0, r.depth - 1), text: '', comma: [false, false] }
    if (r.key !== undefined) y.key = yamlKey(JSON.parse(r.key.slice(0, r.key.lastIndexOf(':'))) as string) + (open ? ':' : ': ')
    if (item) y.lead = '- '
    if (pend) {
      const f = pend.first
      y.depth = Math.max(0, f.depth - 1)
      y.lead = pend.lead + (y.lead ?? '')
      if (f.moved !== undefined) y.moved = f.moved
      if (!y.mark && f.mark) y.mark = f.mark
      pend = undefined
    }
    if (open) out.push(y)
    else scalarRows(out, y, r)
  }
  flush()
  cache.set(rows, out)
  return out
}

/**
 * A scalar's row `y` (its key, dashes and depth set) with its YAML value from the JSON row `r`: one row, or a
 * multiline string's block: its header (`|-`) on the row, its lines on rows under it. A changed multiline string:
 * the lines compared as text (changed lines with word marks) under one header, or, when the headers differ (a block
 * and a one-line scalar), the before block removed and the after block added.
 */
function scalarRows(out: JsonDiffRow[], y: JsonDiffRow, r: JsonDiffRow): void {
  const a = linesOf(r.text)
  const b = r.was !== undefined ? linesOf(r.was) : a
  if (a.length === 1 && b.length === 1) {
    y.text = a[0]!
    if (r.was !== undefined) {
      y.was = b[0]!
      // word marks on the YAML text shown (its quotes and escapes are the writer's, not JSON's)
      const words = r.words && wordDiff(y.was, y.text)
      if (words) y.words = words
    }
    out.push(y)
    return
  }
  // a block's lines: one level under the key, or where an item's value starts (dashes after the indent; the root: 1)
  const depth = y.depth + (y.lead ? y.lead.split('-').length - 1 : 0) + (y.key !== undefined ? 1 : 0) || 1
  const { mark: _m, moved: _v, ...base } = omit(y)
  const lines = (ls: string[]) => ls.slice(1).map((t) => t.slice(2))
  const block = (ls: string[], o: Pick<JsonDiffRow, 'side' | 'mark'>): JsonDiffRow[] =>
    lines(ls).map((text) => ({ ...base, ...o, depth, text, block: true }))
  if (r.was === undefined) {
    out.push({ ...y, text: a[0]! }, ...block(a, { side: y.side, ...(y.mark ? { mark: y.mark } : {}) }))
  } else if (a[0] === b[0]) {
    // the header on both sides, the lines compared as text
    const { mark: _x, ...same } = y
    out.push({ ...same, text: a[0]! })
    for (const l of textDiffRows(lines(b).join('\n'), lines(a).join('\n'), { words: true, budget: 250_000 }).rows) {
      const { cid: _c, pointer: _p, ...t } = l
      out.push({ ...base, ...t, depth, block: true })
    }
  } else {
    // a block and a one-line scalar: the before value removed, the after value added (a move shown on it)
    const { moved: _w, ...noMove } = y
    out.push({ ...noMove, side: 'before', mark: 'remove', text: b[0]! }, ...block(b, { side: 'before', mark: 'remove' }))
    out.push({ ...y, side: 'after', mark: 'add', text: a[0]! }, ...block(a, { side: 'after', mark: 'add' }))
  }
}

/** a row without its JSON-only fields (key, lead, was, words: set again from the JSON row) */
function omit(r: JsonDiffRow): JsonDiffRow {
  const { key: _k, lead: _l, was: _w, words: _x, ...rest } = r
  return rest
}

/** how a YAML scalar is coloured: a string, a number, a literal (true, false, null), punctuation (`{}`, `[]`, `|-`) */
export function yamlKind(text: string): 's' | 'n' | 'l' | 'p' {
  if (text === '{}' || text === '[]' || /^[|>]/.test(text)) return 'p'
  if (text === 'true' || text === 'false' || text === 'null') return 'l'
  if (/^[-+.\d]/.test(text) && !Number.isNaN(Number(text))) return 'n'
  return 's'
}
