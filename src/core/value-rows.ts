/**
 * The rows of an example value as the example views draw them (src/lines/example-view.ts): pretty JSON or text, one
 * row per line, each with the side it is on and its mark (added, removed, replaced), the folding of unchanged runs,
 * and the text and word diffs. No dependency: the page draws documentation examples and the runs of a value diff with
 * it; the structural comparison itself (api-smart-diff) is in ./value-diff.ts, in the worker.
 */

/** what happened to a value inside an example: data, never a severity */
export type DataAction = 'add' | 'remove' | 'replace'

/** a piece of a string with a word mark (a long string edited) */
export interface Seg {
  t: string
  /** the piece is only on its side (a removed word before, an added word after) */
  x?: true
}

/** one row of an example value: pretty JSON (a member, an item, an opener or a closer) or a line of text */
export interface JsonDiffRow {
  depth: number
  /** `"name": ` of an object member (YAML rows: `name: `, an opener's `name:`) */
  key?: string
  /** YAML rows (./value-yaml.ts): the item dashes the row starts with (`- `, `- - `; a dash alone: `-`) */
  lead?: string
  /** YAML rows (./value-yaml.ts): a line of a multiline string's block (string text, whatever it reads like) */
  block?: true
  /** the value on the after side (a removed row: the before side): a scalar, `{`, `}`, `[`, `]`, `{}`, `[]`, a text line */
  text: string
  /** replace: the before value's text */
  was?: string
  /** a replaced long string (or a replaced text line): word marks for both sides */
  words?: { b: Seg[]; a: Seg[] }
  /** a trailing comma per side (they differ when the last item changes) */
  comma: [before: boolean, after: boolean]
  /** which sides have the row */
  side: 'both' | 'before' | 'after'
  /** add: the row is only after; remove: only before; replace: `was` → `text`; absent: the same on both sides */
  mark?: DataAction
  /** JSON pointer of the value (after coordinates; a removed row: before coordinates); a text row: `L<line>` */
  pointer: string
  /** an array item that kept its identity but moved: its index before */
  moved?: number
  /** the change the row belongs to (an index into the diff's changes) */
  cid?: number
}

/** one change inside an example value, for summaries: `+birthDate`, `id: number → string`, `↕ tags[2]` */
export interface DataChange {
  action: DataAction | 'move'
  /** JSON pointer (after coordinates; removed: before coordinates); a text diff: `L<line>` */
  pointer: string
  label: string
}

export interface DataCounts {
  add: number
  remove: number
  replace: number
  move: number
}

/**
 * The comparison of two example values (never counted: no severity, no `Counts`):
 * - `diff`: the rows of both sides with their marks, the changes and their counts; `format` `json` (a structural
 *   comparison) or `text` (a line diff: an XML, YAML or plain text example, or a media type change);
 * - `same`: equal values; `formatting` when their texts differ (key order, whitespace);
 * - `skip`: not compared (over a budget, or the comparison failed): draw both values as they are.
 */
export type ValueDiff =
  | {
      kind: 'diff'
      format: 'json' | 'text'
      rows: JsonDiffRow[]
      changes: DataChange[]
      counts: DataCounts
      /** an array over the LCS budget was matched by position (its rows may pair items that are not the same) */
      approximate?: true
      /** a text diff: why (`media`: the media type changed; `text`: the values are not JSON) */
      note?: 'media' | 'text'
      /** ms the comparison took (in the worker) */
      ms: number
    }
  | { kind: 'same'; formatting: boolean }
  | { kind: 'skip'; reason: 'too-large' | 'error'; message?: string }

/** one pair of example values as the lines and the panels hold them: one-line JSON or text, and their media types */
export interface ValueDiffPair {
  before: string
  after: string
  /** the media type of each side, when known: a change compares the two as text, line by line */
  media?: [before: string | undefined, after: string | undefined]
}

// ---- JSON helpers ---------------------------------------------------------------------------------------------------

export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
export const isContainer = (v: unknown): v is object => !!v && typeof v === 'object'
/** a JSON pointer segment appended */
export const ptr = (base: string, k: string | number): string => base + '/' + String(k).replace(/~/g, '~0').replace(/\//g, '~1')

/** a parsed value, or undefined when the text is not JSON */
export function parseJson(text: string): { value: unknown } | undefined {
  const s = text.trim()
  if (!s) return undefined
  try {
    return { value: JSON.parse(s) }
  } catch {
    return undefined
  }
}

// ---- LCS -------------------------------------------------------------------------------------------------------------

/**
 * The longest common subsequence of two key lists, as index pairs in order. `budget`: the largest table (n × m cells);
 * over it, undefined (the caller matches by position).
 */
export function lcs(a: readonly string[], b: readonly string[], budget = Number.POSITIVE_INFINITY): [number, number][] | undefined {
  // the common head and tail are matched without the table
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  const n = a.length - s - e
  const m = b.length - s - e
  const out: [number, number][] = []
  for (let i = 0; i < s; i++) out.push([i, i])
  if (n > 0 && m > 0) {
    if (n * m > budget) return undefined
    const w = m + 1
    const t = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        t[i * w + j] = a[s + i] === b[s + j] ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!)
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (a[s + i] === b[s + j]) {
        out.push([s + i, s + j])
        i++
        j++
      } else if (t[(i + 1) * w + j]! >= t[i * w + j + 1]!) i++
      else j++
    }
  }
  for (let k = e; k > 0; k--) out.push([a.length - k, b.length - k])
  return out
}

// ---- words ----------------------------------------------------------------------------------------------------------

const WORD = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu

/** a word-level diff of two strings (undefined over the budget: the strings are drawn as replaced whole) */
export function wordDiff(b: string, a: string, budget = 250_000): { b: Seg[]; a: Seg[] } | undefined {
  const tb = b.match(WORD) ?? []
  const ta = a.match(WORD) ?? []
  const pairs = lcs(tb, ta, budget)
  if (!pairs) return undefined
  const sb: Seg[] = []
  const sa: Seg[] = []
  const push = (out: Seg[], t: string, x: boolean) => {
    const last = out[out.length - 1]
    if (last && !!last.x === x) last.t += t
    else out.push(x ? { t, x: true } : { t })
  }
  let i = 0
  let j = 0
  for (const [pi, pj] of [...pairs, [tb.length, ta.length] as [number, number]]) {
    while (i < pi) push(sb, tb[i++]!, true)
    while (j < pj) push(sa, ta[j++]!, true)
    if (pi < tb.length) {
      push(sb, tb[i++]!, false)
      push(sa, ta[j++]!, false)
    }
  }
  return { b: sb, a: sa }
}

// ---- one value's rows -------------------------------------------------------------------------------------------------

/** the rows of one value: pretty JSON, every row on `side` with `mark` (an added, removed or unchanged value) */
export function plainRows(v: unknown, side: JsonDiffRow['side'] = 'both', mark?: DataAction): JsonDiffRow[] {
  const out: JsonDiffRow[] = []
  blockRows(out, v, 0, undefined, '', side, mark, [false, false])
  return out
}

/** the rows of a text value: one per line */
export function plainTextRows(t: string, side: JsonDiffRow['side'] = 'both', mark?: DataAction): JsonDiffRow[] {
  return t.split('\n').map((s, i) => ({
    depth: 0,
    text: s,
    comma: [false, false] as [boolean, boolean],
    side,
    ...(mark ? { mark } : {}),
    pointer: `L${i + 1}`,
  }))
}

/** a whole value on one side (or unchanged on both), appended to `out` */
export function blockRows(
  out: JsonDiffRow[],
  v: unknown,
  depth: number,
  key: string | undefined,
  p: string,
  side: JsonDiffRow['side'],
  mark: DataAction | undefined,
  comma: [boolean, boolean],
  cid?: number,
  moved?: number,
): void {
  const extra = { side, ...(mark ? { mark } : {}), ...(cid !== undefined ? { cid } : {}) }
  const kv = key !== undefined ? { key } : {}
  const mv = moved !== undefined ? { moved } : {}
  if (!isContainer(v)) {
    out.push({ depth, ...kv, text: JSON.stringify(v) ?? 'null', comma, pointer: p, ...extra, ...mv })
    return
  }
  const arr = Array.isArray(v)
  const keys = arr ? null : Object.keys(v)
  const n = arr ? (v as unknown[]).length : keys!.length
  if (!n) {
    out.push({ depth, ...kv, text: arr ? '[]' : '{}', comma, pointer: p, ...extra, ...mv })
    return
  }
  out.push({ depth, ...kv, text: arr ? '[' : '{', comma: [false, false], pointer: p, ...extra, ...mv })
  for (let i = 0; i < n; i++) {
    const last = i === n - 1
    const k = arr ? i : keys![i]!
    blockRows(
      out,
      arr ? (v as unknown[])[i] : (v as Record<string, unknown>)[k as string],
      depth + 1,
      arr ? undefined : JSON.stringify(k) + ': ',
      ptr(p, k),
      side,
      mark,
      [!last, !last],
      cid,
    )
  }
  out.push({ depth, text: arr ? ']' : '}', comma, pointer: p, ...extra })
}

// ---- folds ------------------------------------------------------------------------------------------------------------

export interface FoldRun {
  /** the first and the last + 1 row folded */
  from: number
  to: number
  /** the fold's id in its example (`f<first row of the run>`) */
  id: string
  /** where the code after the fold is (`items[22]`), to say what is folded */
  at?: string
}

/** a display list of a value's rows: rows, and folds of unchanged runs */
export type FoldItem = { row: JsonDiffRow; i: number } | { fold: FoldRun }

/** a row that is the same on both sides and did not move */
const plain = (r: JsonDiffRow) => !r.mark && r.moved === undefined

/** where a pointer is, read as a path: `/items/22/name` → `items[22].name` */
export function pathOf(p: string): string {
  return p
    .split('/')
    .slice(1)
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'))
    .map((s, i) => (/^\d+$/.test(s) ? `[${s}]` : (i ? '.' : '') + s))
    .join('')
}

/**
 * The rows as shown: unchanged runs longer than `2 × context + 1` rows fold into one (`context` rows kept next to a
 * change, none at the value's edges), unless `all` or the reader opened that fold (`open(id)`). Rows without any mark
 * (an unchanged value) are never folded.
 */
export function foldRows(rows: readonly JsonDiffRow[], context: number, open: (id: string) => boolean, all: boolean): FoldItem[] {
  if (all || !rows.some((r) => !plain(r))) return rows.map((row, i) => ({ row, i }))
  const out: FoldItem[] = []
  let i = 0
  while (i < rows.length) {
    if (!plain(rows[i]!)) {
      out.push({ row: rows[i]!, i })
      i++
      continue
    }
    let j = i
    while (j < rows.length && plain(rows[j]!)) j++
    const head = i === 0 ? 0 : context
    const tail = j === rows.length ? 0 : context
    const id = `f${i}`
    if (j - i > head + tail + 1 && !open(id)) {
      for (let k = i; k < i + head; k++) out.push({ row: rows[k]!, i: k })
      const next = rows[j - tail]
      // the value the next row is in (an item's opener: the item itself)
      const opener = !!next && next.key === undefined && (next.text === '{' || next.text === '[')
      const at =
        next && !next.pointer.startsWith('L')
          ? pathOf(opener ? next.pointer : next.pointer.split('/').slice(0, -1).join('/')) || pathOf(next.pointer)
          : ''
      out.push({ fold: { from: i + head, to: j - tail, id, ...(at ? { at } : {}) } })
      for (let k = j - tail; k < j; k++) out.push({ row: rows[k]!, i: k })
    } else for (let k = i; k < j; k++) out.push({ row: rows[k]!, i: k })
    i = j
  }
  return out
}

// ---- text -------------------------------------------------------------------------------------------------------------

const NO_COMMA: [boolean, boolean] = [false, false]

/**
 * A line diff of two texts (an XML, YAML or plain text example; a media type change): lines matched by LCS (over the
 * budget: the common head and tail, the rest by position), the lines between two matches paired as replaced with word
 * marks (`words` false: no word marks, two formats are not compared word by word), the rest added or removed.
 */
export function textDiffRows(
  before: string,
  after: string,
  o: { words: boolean; budget: number },
): { rows: JsonDiffRow[]; changes: DataChange[]; approximate: boolean } {
  const lb = before.split('\n')
  const la = after.split('\n')
  let pairs = lcs(lb, la, o.budget)
  let approximate = false
  if (!pairs) {
    // over the budget: lines matched where they are equal at the same position (an edit in place stays one line)
    approximate = true
    pairs = []
    for (let i = 0; i < lb.length && i < la.length; i++) if (lb[i] === la[i]) pairs.push([i, i])
  }
  const rows: JsonDiffRow[] = []
  const changes: DataChange[] = []
  let i = 0
  let j = 0
  for (const [pi, pj] of [...pairs, [lb.length, la.length] as [number, number]]) {
    const gb = pi - i
    const ga = pj - j
    const k = Math.min(gb, ga)
    for (let x = 0; x < k; x++) {
      const b = lb[i + x]!
      const a = la[j + x]!
      changes.push({ action: 'replace', pointer: `L${j + x + 1}`, label: `~line ${j + x + 1}` })
      const words = o.words ? wordDiff(b, a, o.budget) : undefined
      rows.push({
        depth: 0,
        text: a,
        was: b,
        ...(words ? { words } : {}),
        comma: NO_COMMA,
        side: 'both',
        mark: 'replace',
        pointer: `L${j + x + 1}`,
        cid: changes.length - 1,
      })
    }
    for (let x = k; x < gb; x++) {
      changes.push({ action: 'remove', pointer: `L${i + x + 1}`, label: `−line ${i + x + 1}` })
      rows.push({
        depth: 0,
        text: lb[i + x]!,
        comma: NO_COMMA,
        side: 'before',
        mark: 'remove',
        pointer: `L${i + x + 1}`,
        cid: changes.length - 1,
      })
    }
    for (let x = k; x < ga; x++) {
      changes.push({ action: 'add', pointer: `L${j + x + 1}`, label: `+line ${j + x + 1}` })
      rows.push({
        depth: 0,
        text: la[j + x]!,
        comma: NO_COMMA,
        side: 'after',
        mark: 'add',
        pointer: `L${j + x + 1}`,
        cid: changes.length - 1,
      })
    }
    if (pi < lb.length) rows.push({ depth: 0, text: la[pj]!, comma: NO_COMMA, side: 'both', pointer: `L${pj + 1}` })
    i = pi + 1
    j = pj + 1
  }
  return { rows, changes, approximate }
}

/** the counts of a diff's changes */
export function countChanges(changes: readonly DataChange[]): DataCounts {
  const c: DataCounts = { add: 0, remove: 0, replace: 0, move: 0 }
  for (const x of changes) c[x.action]++
  return c
}

/**
 * The rows as text, one per line, for tests and bug reports: `=` same, `-` removed, `+` added, `~` replaced
 * (`was → text`), the depth, then the row; `|,` a comma only after, `,|` only before; `↕n` moved from index n.
 */
export function rowsText(rows: readonly JsonDiffRow[]): string {
  return rows
    .map((r) => {
      const m = r.mark === 'add' ? '+' : r.mark === 'remove' ? '-' : r.mark === 'replace' ? '~' : '='
      const v = r.mark === 'replace' ? `${r.was} → ${r.text}` : r.text
      const c = r.comma[0] && r.comma[1] ? ',' : r.comma[1] ? '|,' : r.comma[0] ? ',|' : ''
      return `${m}${r.depth} ${r.lead ?? ''}${r.key ?? ''}${v}${c}${r.moved !== undefined ? ` ↕${r.moved}` : ''}`
    })
    .join('\n')
}
