/** Schemas written in Protobuf inside OpenAPI and AsyncAPI documents, drawn with the Protobuf adapter. (Part of the rows → lines converter, see ./index.ts.) */
import { protoAdapter, protoDocOf } from '../../../core/proto-parse'
import { formatWord } from '../../../formats/format-word'
import { DIFF_TYPES } from '../../../core/diff-types'
import { RowModel } from '../../../core/rows'
import { isObject, join, keysOf } from '../../../core/pointer'
import { type Pointer } from '../../../core/types'
import type { Line, Token } from '../../model'
import { derefAt } from './asyncapi'
import { type Ctx, type Side, type TNode, tok, type Whole } from './context'
import { labelled } from './details'
import { fromRows } from './index'
import { lineOf } from './tokens'
import { at, gone, sevAt } from './values'

/** a Protobuf schema at a pointer: the .proto text itself (an AsyncAPI payload), or a Multi Format Schema Object
 *  { schemaFormat, schema } inline or behind a $ref (an OpenAPI body) */
export function protoSource(c: Ctx, ptr: Pointer, s: Side): { text: string; format?: string } | undefined {
  const v = derefAt(c, at(c, ptr, s), s) as any
  if (typeof v === 'string') return { text: v }
  return isObject(v) && typeof v.schema === 'string'
    ? { text: v.schema, format: typeof v.schemaFormat === 'string' ? v.schemaFormat : undefined }
    : undefined
}

/** an OpenAPI body in Protobuf: the message's name and format, then its fields drawn by the Protobuf lines */
export function protoBody(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): Line[] {
  const ep = embeddedProto(c, n, depth, inh)
  const ptr = n.row.dataPtr ?? n.row.ptr
  const head = lineOf(
    depth,
    (s) => {
      const src = gone(n.row, s) ? undefined : protoSource(c, ptr, s)
      const fw = formatWord(src?.format)
      return src ? labelled('Schema', [...(ep.name ? [tok('label', ep.name)] : []), ...(fw ? [tok('code', fw)] : [])]) : []
    },
    { inh, sev: sevAt(c, join(ptr, 'schemaFormat')) },
  )
  return [...(head ? [head] : []), ...ep.lines]
}

/** the message a parsed .proto payload is: the first top-level message of the file, as a pointer in its document */
export function protoMessageOf(pd: any): Pointer | undefined {
  const keys = keysOf(pd?.components?.messages)
  const key = keys.find((k) => !keys.some((o) => o !== k && k.startsWith(o + '.'))) ?? keys[0]
  return key === undefined ? undefined : join('/components/messages', key)
}

/**
 * A payload written in Protobuf, drawn by the Protobuf adapter and lines: the parsed document's message as its own
 * entry, its fields under the payload. In changes, a .proto that changed shows its old fields removed and its new
 * fields added.
 */
export function embeddedProto(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): { name: string; lines: Line[] } {
  const ptr = n.row.dataPtr ?? n.row.ptr
  const linesOf = (pd: any): { name: string; lines: Line[] } => {
    const mp = protoMessageOf(pd)
    const protoapi = protoAdapter()
    const ref = mp && protoapi ? [...protoapi.outline(pd).entries.values()].find((e) => e.pointer === mp) : undefined
    const view = ref && protoapi!.entry(pd, ref.id)
    if (!ref || !view) return { name: '', lines: [] }
    const model = new RowModel(view, pd, protoapi!.dialect, {
      filters: new Set(DIFF_TYPES),
      hideUnchanged: false,
      detailed: true,
      expanded: new Map(),
      revealed: new Set(),
      expandDepth: 8,
    } as any)
    // the message's own line is the payload line: its fields and details, one level under it
    const lines = fromRows({ format: 'protoapi', view, rows: model.rows, doc: pd })
      .filter((l) => l.depth > 0)
      .map((l) => ({ ...l, depth: l.depth - 1 + depth }))
    return { name: ref.title, lines }
  }
  // the .proto text of each side, parsed now (the document keeps the text)
  const text = (s: Side) => (gone(n.row, s) ? undefined : protoSource(c, ptr, s)?.text)
  const parsed = (s: Side) => {
    const t = text(s)
    return t === undefined ? undefined : protoDocOf(t)
  }
  const after = parsed('after')
  const before = parsed('before')
  // the parser is not loaded or the text does not parse: the text itself
  if ((text('after') !== undefined && !after) || (text('before') !== undefined && !before)) {
    const l = lineOf(depth, (s) => (text(s) !== undefined ? labelled('Schema', [tok('code', text(s)!)]) : []), { inh, sev: sevAt(c, ptr) })
    return { name: '', lines: l ? [l] : [] }
  }
  const mark = (ls: Line[], action: 'add' | 'remove' | undefined, inherited: boolean): Line[] =>
    ls.map((l) => ({ ...l, change: action ? { action, inherited } : l.change }))
  if (!c.diff || text('after') === text('before')) {
    const r = linesOf(after ?? before)
    return { name: r.name, lines: mark(r.lines, inh, true) }
  }
  const b = before ? linesOf(before) : { name: '', lines: [] }
  const a = after ? linesOf(after) : { name: '', lines: [] }
  if (inh || !before || !after)
    return { name: a.name || b.name, lines: [...mark(b.lines, 'remove', !!inh), ...mark(a.lines, 'add', !!inh)] }
  return { name: a.name || b.name, lines: mergeLines(b.lines, a.lines) }
}

/**
 * The lines of two versions of the same Protobuf message as one comparison: lines are matched in order by what
 * identifies them (a field by its number, a detail by its label, a description by its place), a matched pair whose
 * words differ becomes a changed line with the old and new words marked, the rest are removed or added. The .proto
 * text carries no change classification, so a change is unclassified.
 */
export function mergeLines(before: Line[], after: Line[]): Line[] {
  const keyOf = (l: Line) => {
    const t = l.tokens
    const num = t[0]?.kind === 'note' && /^#?\d+$/.test(t[0].text) ? t[0].text : undefined
    return `${l.kind}|${l.depth}|${num ?? (t[0]?.kind === 'description' ? 'q' : t[0]?.kind === 'detailLabel' ? 'h:' + t[0].text : `${t[0]?.kind}:${t[0]?.text}`)}`
  }
  const same = (x: Token, y: Token) => x.kind === y.kind && x.text === y.text
  // longest common subsequence of keys
  const lcs = <T>(a: T[], b: T[], eq: (x: T, y: T) => boolean): [number, number][] => {
    const n = a.length
    const m = b.length
    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--) dp[i]![j] = eq(a[i]!, b[j]!) ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
    const out: [number, number][] = []
    for (let i = 0, j = 0; i < n && j < m;) {
      if (eq(a[i]!, b[j]!)) {
        out.push([i, j])
        i++
        j++
      } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++
      else j++
    }
    return out
  }
  const bk = before.map(keyOf)
  const ak = after.map(keyOf)
  const pairs = lcs(bk, ak, (x, y) => x === y)
  const out: Line[] = []
  let i = 0
  let j = 0
  const flush = (ti: number, tj: number) => {
    for (; i < ti; i++) out.push({ ...before[i]!, change: { action: 'remove', severity: 'unclassified' } })
    for (; j < tj; j++) out.push({ ...after[j]!, change: { action: 'add', severity: 'unclassified' } })
  }
  for (const [pi, pj] of pairs) {
    flush(pi, pj)
    const b = before[pi]!
    const a = after[pj]!
    if (b.tokens.length === a.tokens.length && b.tokens.every((t, k) => same(t, a.tokens[k]!))) out.push(a)
    else {
      // the words of both versions in order: the common ones once, the old ones marked removed, the new ones added
      const tp = lcs(b.tokens, a.tokens, same)
      const tokens: Token[] = []
      let x = 0
      let y = 0
      for (const [px, py] of [...tp, [b.tokens.length, a.tokens.length] as [number, number]]) {
        // an old word next to the new word of its kind (`-n:stored_at +n:stored_at_ms -t:… +t:…`)
        const rem = b.tokens.slice(x, px)
        const add = a.tokens.slice(y, py)
        for (const r of rem) {
          tokens.push({ ...r, mark: 'remove' })
          const k = add.findIndex((t) => t.kind === r.kind)
          if (k >= 0) tokens.push({ ...add.splice(k, 1)[0]!, mark: 'add' })
        }
        for (const t of add) tokens.push({ ...t, mark: 'add' })
        x = px
        y = py
        if (px < b.tokens.length) {
          tokens.push(a.tokens[py]!)
          x++
          y++
        }
      }
      out.push({ ...a, tokens, change: { action: 'change', severity: 'unclassified' } })
    }
    i = pi + 1
    j = pj + 1
  }
  flush(before.length, after.length)
  return out
}
