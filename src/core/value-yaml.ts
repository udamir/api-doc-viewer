/**
 * An example value's rows in YAML syntax: the rows of pretty JSON (./value-rows.ts: one value's, or a value diff's with
 * its marks) laid out again as YAML, row for row where YAML has the row: a member `key: value`, an item `- value`, a
 * container's opener `key:` (its items and members on the rows under it), an item that is a container on one row with
 * its first member or item (`- name: Rex`, `- - 1`). Closers and the root's braces have no row. Every row keeps its
 * side, mark, pointer, move and change, so the add / remove / change marks, `old → new` and the word marks are the
 * same as the JSON rows': the YAML is never a text diff of two YAML dumps.
 *
 * Scalars: a string is plain when it cannot be read as anything else (a letter first; letters, digits, spaces and
 * `_ . , / @ + ( ) -` after it; not a word YAML reads as a boolean or null), else double-quoted, which is its JSON text
 * (JSON's escapes are YAML's). A multiline string is double-quoted on its row (`\n`), so it keeps one row. Numbers,
 * booleans and null are written as JSON writes them; an empty object or array as `{}` / `[]`.
 */
import { type JsonDiffRow, plainRows, type Seg } from './value-rows'

/** words YAML 1.1 or 1.2 reads as a boolean or null: quoted */
const RESERVED = /^(?:true|false|null|yes|no|on|off|y|n|~)$/i
/** a string written plain */
const PLAIN = /^[\p{L}_][\p{L}\p{N}_ .,/@+()-]*$/u

/** a string as a YAML scalar: plain, else double-quoted (its JSON text) */
export function yamlString(s: string): string {
  return PLAIN.test(s) && !s.endsWith(' ') && !RESERVED.test(s) ? s : JSON.stringify(s)
}

/** a row's JSON value text (a scalar, `{}`, `[]`) as YAML */
function scalar(text: string): string {
  if (text[0] !== '"') return text
  try {
    return yamlString(JSON.parse(text) as string)
  } catch {
    return text
  }
}

/** a member's key (`"name": `) as a YAML key, without its colon */
function keyOf(key: string): string {
  try {
    return yamlString(JSON.parse(key.slice(0, key.lastIndexOf(':'))) as string)
  } catch {
    return key
  }
}

/** word marks of a JSON string (its quotes in the first and last piece) for a plain YAML string: the quotes taken off */
function unquote(segs: readonly Seg[]): Seg[] {
  const out = segs.map((s) => ({ ...s }))
  if (out.length && out[0]!.t.startsWith('"')) out[0]!.t = out[0]!.t.slice(1)
  const last = out[out.length - 1]
  if (last && last.t.endsWith('"')) last.t = last.t.slice(0, -1)
  return out.filter((s) => s.t !== '')
}

const opener = (r: JsonDiffRow) => r.text === '{' || r.text === '['
const closer = (r: JsonDiffRow) => r.key === undefined && (r.text === '}' || r.text === ']')

const cache = new WeakMap<readonly JsonDiffRow[], JsonDiffRow[]>()

/**
 * The rows of pretty JSON (a value's, or a value diff's of `format: 'json'`) as YAML rows: `depth` the YAML indent
 * level, `lead` the item dashes a row starts with, `key` `name: ` (an opener's `name:`), `text` and `was` YAML
 * scalars, no commas. Kept per rows array (a diff's rows are drawn again on every frame of a column).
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
    const y: JsonDiffRow = {
      ...omit(r),
      depth: Math.max(0, r.depth - 1),
      text: open ? '' : scalar(r.text),
      comma: [false, false],
    }
    if (r.key !== undefined) y.key = keyOf(r.key) + (open ? ':' : ': ')
    if (item) y.lead = '- '
    if (r.was !== undefined) y.was = scalar(r.was)
    if (r.words) {
      const plainB = r.was !== undefined && r.was[0] === '"' && y.was![0] !== '"'
      const plainA = r.text[0] === '"' && y.text[0] !== '"'
      y.words = { b: plainB ? unquote(r.words.b) : r.words.b, a: plainA ? unquote(r.words.a) : r.words.a }
    }
    if (pend) {
      const f = pend.first
      y.depth = Math.max(0, f.depth - 1)
      y.lead = pend.lead + (y.lead ?? '')
      if (f.moved !== undefined) y.moved = f.moved
      if (!y.mark && f.mark) y.mark = f.mark
      pend = undefined
    }
    out.push(y)
  }
  flush()
  cache.set(rows, out)
  return out
}

/** a row without its JSON-only fields (key, lead, was, words: set again from the JSON row) */
function omit(r: JsonDiffRow): JsonDiffRow {
  const { key: _k, lead: _l, was: _w, words: _x, ...rest } = r
  return rest
}

/** a YAML row as text: its indent, dashes, key and value */
export const yamlLine = (r: JsonDiffRow): string => '  '.repeat(r.depth) + (r.lead ?? '') + (r.key ?? '') + r.text

/** a value as YAML text (what Copy copies in YAML): the same rows the view draws */
export function yamlText(v: unknown): string {
  return yamlRows(plainRows(v))
    .map((r) => yamlLine(r).trimEnd())
    .join('\n')
}

/** how a YAML scalar is coloured: a string, a number, a literal (true, false, null), punctuation (`{}`, `[]`) */
export function yamlKind(text: string): 's' | 'n' | 'l' | 'p' {
  if (text === '{}' || text === '[]') return 'p'
  if (text === 'true' || text === 'false' || text === 'null') return 'l'
  if (/^-?\d/.test(text)) return 'n'
  return 's'
}
