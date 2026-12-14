/** Token lists: one line from the tokens of both sides, the word-level diff, compacting. (Part of the rows → lines converter, see ./index.ts.) */
import { type MarkMeta } from '../../../core/types'
import type { Change, Line, Severity, Token } from '../../model'
import { type Ctx, keyOf, type Side, tagWith, type TNode, tok, type Whole, worst } from './context'
import { marksFrom, shared } from './values'

const tkey = (t: Token) => t.kind + '\u0000' + t.text

/** before and after tokens to one list: common tokens unmarked, the rest marked remove / add (removed first in each gap) */
export function diffTokens(a: Token[], b: Token[]): Token[] {
  const n = a.length
  const m = b.length
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      dp[i]![j] = tkey(a[i]!) === tkey(b[j]!) ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!)
  const out: Token[] = []
  let rem: Token[] = []
  let add: Token[] = []
  const flush = () => {
    out.push(...rem, ...add)
    rem = []
    add = []
  }
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && tkey(a[i]!) === tkey(b[j]!)) {
      flush()
      out.push(tok(a[i]!.kind, a[i]!.text))
      i++
      j++
    } else if (j >= m || (i < n && dp[i + 1]![j]! >= dp[i]![j + 1]!)) rem.push(tok(a[i]!.kind, a[i++]!.text, 'remove'))
    else add.push(tok(b[j]!.kind, b[j++]!.text, 'add'))
  }
  flush()
  return pairMarks(compact(out))
}

/** tokens that are switched on or off rather than added or removed: a flag in a changed line is a change of state */
const FLAGS = new Set<Token['kind']>(['required', 'deprecated'])

/**
 * The marked runs of a changed line's tokens as replaces (api-viewer-next#006): `diffTokens` writes each change as its
 * removed tokens followed by its added ones, between unchanged tokens, so a run of marked tokens that holds both is one
 * replaced value (`replaced` on each); a run of flags only (`required`, `deprecated`) is a flag switched on or off.
 * A run with only added or only removed tokens (an enum value) keeps its plain mark. The line DSL reads its changed
 * lines through it too, so fixtures and stories draw the same pairs without a marker of their own.
 */
export function pairMarks(tokens: Token[]): Token[] {
  let out: Token[] | undefined
  for (let i = 0; i < tokens.length; ) {
    if (!tokens[i]!.mark) {
      i++
      continue
    }
    let j = i
    let add = false
    let rem = false
    let flags = true
    for (; j < tokens.length && tokens[j]!.mark; j++) {
      const t = tokens[j]!
      if (t.mark === 'add') add = true
      else rem = true
      if (!FLAGS.has(t.kind)) flags = false
    }
    if ((add && rem) || flags) {
      out ??= tokens.slice()
      for (let k = i; k < j; k++) out[k] = { ...tokens[k]!, replaced: true }
    }
    i = j
  }
  return out ?? tokens
}

/** a list type: `array[Book]`, `array[string <UUID>]`; notes about the items stay after it */
export function arrayOf(items: Token[]): Token[] {
  const words = items.filter((t) => t.kind === 'type' || t.kind === 'label')
  const rest = items.filter((t) => t.kind !== 'type' && t.kind !== 'label')
  return [tok('type', `array[${words.map((t) => t.text).join(' ') || 'any value'}]`), ...rest]
}

/** neighbouring type words with the same mark read as one phrase: `t:list of | t:string` → `t:list of string` */
function compact(tokens: Token[]): Token[] {
  const out: Token[] = []
  for (const t of tokens) {
    const prev = out[out.length - 1]
    if (prev && t.kind === 'type' && prev.kind === 'type' && prev.mark === t.mark && !!prev.replaced === !!t.replaced)
      out[out.length - 1] = { ...tok('type', prev.text + ' ' + t.text, t.mark), ...(t.replaced ? { replaced: true } : {}) }
    else out.push(t)
  }
  return out
}

export interface Act {
  /** inside an added or removed parent */
  inh?: Whole
  /** the row's own add / remove / rename mark */
  own?: MarkMeta
  sev?: Severity
}

/**
 * A wholly added or removed entry is read from its own side only (the merged document also holds members of the
 * other version: fields removed from a type an added RPC uses, the after path of a removed operation). Set by fromRows.
 */

/**
 * The worst mark inside a row's own value (a type list item removed, a tuple position added, a `$ref` replaced) where
 * the row's own pointers carry none: named child fields are left out, they draw their own lines.
 */
export function innerSeverity(c: Ctx, n: TNode): Severity | undefined {
  if (!c.diff) return undefined
  const base = n.row.dataPtr ?? n.row.ptr
  const own = (k: TNode) => {
    const key = keyOf(k.row)
    return key === 'items' || key === 'ap' || key.startsWith('pi:') || key.startsWith('i:')
  }
  const skip = n.kids.filter((k) => !own(k)).map((k) => (k.row.dataPtr ?? k.row.ptr) + '/')
  const skipExact = new Set(n.kids.filter((k) => !own(k)).map((k) => k.row.dataPtr ?? k.row.ptr))
  let sev: Severity | undefined
  for (const p of marksFrom(c, base + '/')) {
    const m = c.marks.get(p)!
    if (skipExact.has(p) || skip.some((q) => p.startsWith(q))) continue
    // properties of an object are its fields (their own lines); keywords and positions are the row's
    const rest = p.slice(base.length + 1).split('/')
    if (['properties', 'patternProperties', '$defs', 'definitions', 'methods', 'values', 'args'].includes(rest[0]!) && rest.length > 1)
      continue
    sev = worst(sev, m.type)
  }
  return sev
}

/** one line from its tokens on both sides; it stands for the pointers read to make it (`LINE_PTRS`) */
export function line(depth: number, before: Token[], after: Token[], act: Act): Line | undefined {
  const l = makeLine(depth, before, after, act)
  if (shared.reads?.length) {
    if (l) tagWith(l, shared.reads)
    shared.reads = []
  }
  return l
}

function makeLine(depth: number, before: Token[], after: Token[], act: Act): Line | undefined {
  if (shared.onlySide) before = after = shared.onlySide === 'before' ? before : after
  if (!before.length && !after.length) return undefined
  const d = depth
  if (act.inh) {
    const t = act.inh === 'add' ? after : before
    return t.length ? { kind: 'line', depth: d, change: { action: act.inh, inherited: true }, tokens: compact(t) } : undefined
  }
  const own = act.own?.action
  if (own === 'add' || (!before.length && after.length))
    return {
      kind: 'line',
      depth: d,
      change: { action: 'add', severity: act.own?.type ?? act.sev ?? 'unclassified' },
      tokens: compact(after),
    }
  if (own === 'remove' || (!after.length && before.length))
    return {
      kind: 'line',
      depth: d,
      change: { action: 'remove', severity: act.own?.type ?? act.sev ?? 'unclassified' },
      tokens: compact(before),
    }
  const tokens = diffTokens(before, after)
  const changed = own === 'rename' || tokens.some((t) => t.mark)
  const change: Change = changed
    ? { action: own === 'rename' ? 'rename' : 'change', severity: act.own?.type ?? act.sev ?? 'unclassified' }
    : { action: 'same' }
  return { kind: 'line', depth: d, change, tokens }
}

const both = (f: (side: Side) => Token[]): [Token[], Token[]] => [f('before'), f('after')]

export const lineOf = (depth: number, f: (side: Side) => Token[], act: Act) => line(depth, ...both(f), act)

export const push = (out: Line[], l: Line | undefined) => {
  if (l) out.push(l)
}
