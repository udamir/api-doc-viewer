/**
 * The comparison of two example values: display detail of a comparison, never counted (no severity, no `Counts`, no
 * badge, filter or navigation stop; the document diff keeps its one `annotation` per changed example).
 *
 * api-smart-diff's generic engine (`compare`) with no classification rule (every diff `unclassified`), a Symbol meta key
 * (example data may hold a `$diff` key) and a custom array mapping: identity key (`id`, `key`, `name`, `code`, `uuid`)
 * (the items it leaves, an identity that changed, paired when their other fields are mostly equal) → LCS on deep
 * equality → the items left between two matches paired by position. api-smart-diff's own `arrayMappingResolver` pairs
 * by position only, so the mapping is the viewer's, given to the engine as its `mapping` rule. The rows of both sides are laid out
 * by a walk of both values with the mappings the engine used, so marks and rows agree; on top of what the engine gives:
 * moves (an item kept by identity but reordered), word marks inside long strings, and a line diff for text (XML, YAML,
 * plain) examples and for a media type change. Budgets keep one comparison short (see ValueDiffOptions).
 *
 * Runs in the worker (`valueDiff` request, src/worker/handle.ts); the page imports it only without a worker.
 */
import { type CompareContext, compare, type MapKeysResult, objectMappingResolver } from 'api-smart-diff'
import {
  blockRows,
  countChanges,
  type DataChange,
  isContainer,
  isObj,
  type JsonDiffRow,
  lcs,
  parseJson,
  ptr,
  textDiffRows,
  type ValueDiff,
  type ValueDiffPair,
  wordDiff,
} from './value-rows'

export type { DataAction, DataChange, DataCounts, JsonDiffRow, Seg, ValueDiff, ValueDiffPair } from './value-rows'

export interface ValueDiffOptions {
  /** array items are matched by the first of these keys every item of both sides has, with a unique scalar value */
  identityKeys?: readonly string[]
  /** chars per side; over it, `skip: too-large` (default 262 144) */
  maxText?: number
  /** values per side; over it, `skip: too-large` (default 20 000) */
  maxNodes?: number
  /** n × m cells of one LCS (an array's items, a text's lines, a string's words); over it, matched by position (default 250 000) */
  maxLcsCells?: number
  /** rows of the result; over it, `skip: too-large` (default 30 000) */
  maxRows?: number
  /** a string longer than this (chars, either side) gets word marks when replaced (default 40) */
  wordsFrom?: number
}

const DEFAULTS: Required<ValueDiffOptions> = {
  identityKeys: ['id', 'key', 'name', 'code', 'uuid'],
  maxText: 262_144,
  maxNodes: 20_000,
  maxLcsCells: 250_000,
  maxRows: 30_000,
  wordsFrom: 40,
}

const typeOf = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v)

class TooLarge extends Error {}

/** a value's stable JSON text (object keys sorted), memoised per object: deep equality by text */
class Stable {
  private memo = new WeakMap<object, string>()
  of(v: unknown): string {
    if (!isContainer(v)) return JSON.stringify(v) ?? 'null'
    const hit = this.memo.get(v)
    if (hit !== undefined) return hit
    const s = Array.isArray(v)
      ? '[' + v.map((x) => this.of(x)).join(',') + ']'
      : '{' +
        Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + this.of((v as Record<string, unknown>)[k]))
          .join(',') +
        '}'
    this.memo.set(v, s)
    return s
  }
  equal(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (typeof a !== typeof b || isContainer(a) !== isContainer(b)) return false
    return this.of(a) === this.of(b)
  }
}

/** how many values a value holds, up to `max` (then Infinity) */
function countNodes(v: unknown, max: number): number {
  let n = 0
  const stack: unknown[] = [v]
  while (stack.length) {
    const x = stack.pop()
    if (++n > max) return Number.POSITIVE_INFINITY
    if (Array.isArray(x)) for (const y of x) stack.push(y)
    else if (isObj(x)) for (const k in x) stack.push(x[k])
  }
  return n
}

/**
 * The items an identity key left unmatched (their identity changed: its value, or its type): a removed item and an
 * added one whose fields (all but the identity key) are mostly equal (more equal fields than differing, added or
 * removed ones) are one changed item, compared field by field, not a removal and an addition. The pairs with the most
 * equal fields first, then the closest positions; an item unlike every other stays removed or added. Over the budget (removed × added cells): unpaired.
 */
function pairLeftovers(
  b: readonly unknown[],
  a: readonly unknown[],
  idKey: string,
  r: { mapped: Record<number, number>; added: number[]; removed: number[] },
  budget: number,
  stable: Stable,
): { mapped: Record<number, number>; added: number[]; removed: number[] } {
  if (!r.added.length || !r.removed.length || r.added.length * r.removed.length > budget) return r
  const cand: [score: number, dist: number, i: number, j: number][] = []
  for (const i of r.removed) {
    const x = b[i] as Record<string, unknown>
    for (const j of r.added) {
      const y = a[j] as Record<string, unknown>
      let score = 0
      let other = 0
      for (const k in x) {
        if (k === idKey) continue
        if (Object.hasOwn(y, k) && stable.equal(x[k], y[k])) score++
        else other++
      }
      for (const k in y) if (k !== idKey && !Object.hasOwn(x, k)) other++
      if (score > other) cand.push([score, Math.abs(i - j), i, j])
    }
  }
  if (!cand.length) return r
  cand.sort((p, q) => q[0] - p[0] || p[1] - q[1] || p[2] - q[2] || p[3] - q[3])
  const usedB = new Set<number>()
  const usedA = new Set<number>()
  for (const [, , i, j] of cand) {
    if (usedB.has(i) || usedA.has(j)) continue
    usedB.add(i)
    usedA.add(j)
    r.mapped[i] = j
  }
  return { mapped: r.mapped, added: r.added.filter((j) => !usedA.has(j)), removed: r.removed.filter((i) => !usedB.has(i)) }
}

/**
 * Array matching (the engine's mapping rule): by an identity key when every item of both sides is an object with that
 * key's scalar value unique per side (the items it leaves unmatched paired by their equal fields, see pairLeftovers);
 * else LCS on deep equality (over the budget: the common head and tail) with the
 * items left between two matches paired by position. `approximate`: the LCS was over its budget.
 */
export function matchArray(
  b: readonly unknown[],
  a: readonly unknown[],
  o: Pick<Required<ValueDiffOptions>, 'identityKeys' | 'maxLcsCells'> = DEFAULTS,
  stable = new Stable(),
): MapKeysResult<number> & { approximate?: true } {
  const mapped: Record<number, number> = {}
  const added: number[] = []
  const removed: number[] = []
  if (b.length && a.length && b.every(isObj) && a.every(isObj)) {
    for (const k of o.identityKeys) {
      const unique = (xs: readonly unknown[]) => {
        const seen = new Set<unknown>()
        for (const x of xs as Record<string, unknown>[]) {
          const v = x[k]
          if (v === undefined || isContainer(v) || seen.has(v)) return false
          seen.add(v)
        }
        return true
      }
      if (!unique(b) || !unique(a)) continue
      const at = new Map<unknown, number>()
      a.forEach((x, j) => at.set((x as Record<string, unknown>)[k], j))
      const used = new Set<number>()
      b.forEach((x, i) => {
        const j = at.get((x as Record<string, unknown>)[k])
        if (j === undefined) removed.push(i)
        else {
          mapped[i] = j
          used.add(j)
        }
      })
      a.forEach((_, j) => {
        if (!used.has(j)) added.push(j)
      })
      return pairLeftovers(b, a, k, { mapped, added, removed }, o.maxLcsCells, stable)
    }
  }
  const kb = b.map((x) => stable.of(x))
  const ka = a.map((x) => stable.of(x))
  let pairs = lcs(kb, ka, o.maxLcsCells)
  let approximate = false
  if (!pairs) {
    approximate = true
    pairs = []
    let s = 0
    while (s < b.length && s < a.length && kb[s] === ka[s]) pairs.push([s, s++])
    let e = 0
    const tail: [number, number][] = []
    while (e < b.length - s && e < a.length - s && kb[b.length - 1 - e] === ka[a.length - 1 - e]) {
      tail.unshift([b.length - 1 - e, a.length - 1 - e])
      e++
    }
    pairs.push(...tail)
  }
  let pi = 0
  let pj = 0
  for (const [i, j] of [...pairs, [b.length, a.length] as [number, number]]) {
    const gb = i - pi
    const ga = j - pj
    const k = Math.min(gb, ga)
    for (let x = 0; x < k; x++) mapped[pi + x] = pj + x
    for (let x = k; x < gb; x++) removed.push(pi + x)
    for (let x = k; x < ga; x++) added.push(pj + x)
    if (i < b.length) mapped[i] = j
    pi = i + 1
    pj = j + 1
  }
  return approximate ? { mapped, added, removed, approximate: true } : { mapped, added, removed }
}

/** the values of a longest increasing subsequence (O(n log n)): the mapped items that kept their order */
export function increasingRun(seq: readonly number[]): Set<number> {
  const tails: number[] = []
  const tailAt: number[] = []
  const prev = new Int32Array(seq.length).fill(-1)
  for (let i = 0; i < seq.length; i++) {
    const v = seq[i]!
    let lo = 0
    let hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (tails[mid]! < v) lo = mid + 1
      else hi = mid
    }
    tails[lo] = v
    tailAt[lo] = i
    prev[i] = lo > 0 ? tailAt[lo - 1]! : -1
  }
  const out = new Set<number>()
  for (let i = tails.length ? tailAt[tails.length - 1]! : -1; i >= 0; i = prev[i]!) out.add(seq[i]!)
  return out
}

/** the rows and changes of a comparison: a walk of both values with the array mappings the engine used */
class Walker {
  rows: JsonDiffRow[] = []
  changes: DataChange[] = []
  approximate = false
  constructor(
    private records: Map<string, MapKeysResult<number> & { approximate?: true }>,
    private o: Required<ValueDiffOptions>,
    private stable: Stable,
  ) {}

  private change(c: DataChange): number {
    this.changes.push(c)
    return this.changes.length - 1
  }

  private push(r: JsonDiffRow) {
    if (this.rows.length >= this.o.maxRows) throw new TooLarge()
    this.rows.push(r)
  }

  private block(...args: Parameters<typeof blockRows> extends [unknown, ...infer R] ? R : never) {
    const before = this.rows.length
    blockRows(this.rows, ...args)
    if (this.rows.length > this.o.maxRows && this.rows.length > before) throw new TooLarge()
  }

  /** both sides of a value at the same place */
  pair(
    b: unknown,
    a: unknown,
    depth: number,
    key: string | undefined,
    pb: string,
    pa: string,
    comma: [boolean, boolean],
    path: string,
    moved?: number,
  ): void {
    if (this.stable.equal(b, a)) {
      // unchanged (key order may differ: drawn in the after order); kept by identity but moved
      const cid = moved !== undefined ? this.change({ action: 'move', pointer: pa, label: `↕ ${path || 'item'}` }) : undefined
      this.block(a, depth, key, pa, 'both', undefined, comma, cid, moved)
      return
    }
    const bothArr = Array.isArray(b) && Array.isArray(a)
    const bothObj = isObj(b) && isObj(a)
    if (bothArr || bothObj) {
      const open: JsonDiffRow = {
        depth,
        ...(key !== undefined ? { key } : {}),
        text: bothArr ? '[' : '{',
        comma: [false, false],
        side: 'both',
        pointer: pa,
      }
      if (moved !== undefined) {
        open.moved = moved
        open.cid = this.change({ action: 'move', pointer: pa, label: `↕ ${path || 'item'}` })
      }
      this.push(open)
      const kids: [string | number | undefined, string | number | undefined][] = []
      if (bothObj) {
        // after key order; a removed key goes after the key that precedes it before
        const bo = b as Record<string, unknown>
        const ao = a as Record<string, unknown>
        const order: string[] = Object.keys(ao)
        const at = new Map(order.map((k, i) => [k, i]))
        let prev = -1
        for (const k of Object.keys(bo)) {
          if (Object.hasOwn(ao, k)) prev = at.get(k)!
          else {
            order.splice(prev + 1, 0, k)
            prev++
            at.clear()
            order.forEach((x, i) => at.set(x, i))
          }
        }
        for (const k of order) kids.push([Object.hasOwn(bo, k) ? k : undefined, Object.hasOwn(ao, k) ? k : undefined])
      } else {
        const ba = b as unknown[]
        const aa = a as unknown[]
        const r = this.records.get(pa) ?? matchArray(ba, aa, this.o, this.stable)
        if (r.approximate) {
          this.approximate = true
        }
        const fromB = new Map<number, number>()
        const afterOf = new Map<number, number>()
        for (const [i, j] of Object.entries(r.mapped)) {
          fromB.set(j as number, Number(i))
          afterOf.set(Number(i), j as number)
        }
        // a removed item goes after the after item that the before item preceding it maps to
        const removedAfter = new Map<number, number[]>()
        const head: number[] = []
        for (const i of [...r.removed].sort((x, y) => x - y)) {
          let k = i - 1
          while (k >= 0 && !afterOf.has(k)) k--
          if (k < 0) head.push(i)
          else {
            const j = afterOf.get(k)!
            const list = removedAfter.get(j)
            if (list) list.push(i)
            else removedAfter.set(j, [i])
          }
        }
        for (const i of head) kids.push([i, undefined])
        for (let j = 0; j < aa.length; j++) {
          kids.push([fromB.get(j), j])
          for (const i of removedAfter.get(j) ?? []) kids.push([i, undefined])
        }
      }
      // moved: mapped items off the longest run that kept its order
      const movedSet = new Set<number>()
      if (bothArr) {
        const seq: number[] = []
        for (const k of kids) if (k[0] !== undefined && k[1] !== undefined) seq.push(k[0] as number)
        const keep = increasingRun(seq)
        for (const i of seq) if (!keep.has(i)) movedSet.add(i)
      }
      let lastB = -1
      let lastA = -1
      kids.forEach((k, x) => {
        if (k[0] !== undefined) lastB = x
        if (k[1] !== undefined) lastA = x
      })
      kids.forEach(([kb, ka], x) => {
        const cm: [boolean, boolean] = [kb !== undefined && x < lastB, ka !== undefined && x < lastA]
        const k = kb ?? ka!
        const keyText = bothObj ? JSON.stringify(k) + ': ' : undefined
        const sub = bothObj ? (path ? path + '.' : '') + k : `${path}[${ka ?? kb}]`
        if (kb !== undefined && ka !== undefined) {
          const bv = (b as Record<string | number, unknown>)[kb]
          const av = (a as Record<string | number, unknown>)[ka]
          this.pair(bv, av, depth + 1, keyText, ptr(pb, kb), ptr(pa, ka), cm, sub, movedSet.has(kb as number) ? (kb as number) : undefined)
        } else if (ka !== undefined) {
          const av = (a as Record<string | number, unknown>)[ka]
          const cid = this.change({ action: 'add', pointer: ptr(pa, ka), label: `+${sub}` })
          this.block(av, depth + 1, keyText, ptr(pa, ka), 'after', 'add', cm, cid)
        } else {
          const bv = (b as Record<string | number, unknown>)[kb!]
          const cid = this.change({ action: 'remove', pointer: ptr(pb, kb!), label: `−${sub}` })
          this.block(bv, depth + 1, keyText, ptr(pb, kb!), 'before', 'remove', cm, cid)
        }
      })
      this.push({ depth, text: bothArr ? ']' : '}', comma, side: 'both', pointer: pa })
      return
    }
    const tb = typeOf(b)
    const ta = typeOf(a)
    const label = tb !== ta ? `${path || 'value'}: ${tb} → ${ta}` : `~${path || 'value'}`
    const cid = this.change({ action: 'replace', pointer: pa, label })
    if (!isContainer(b) && !isContainer(a)) {
      const row: JsonDiffRow = {
        depth,
        ...(key !== undefined ? { key } : {}),
        text: JSON.stringify(a) ?? 'null',
        was: JSON.stringify(b) ?? 'null',
        comma,
        side: 'both',
        mark: 'replace',
        pointer: pa,
        cid,
      }
      if (typeof b === 'string' && typeof a === 'string' && (a.length > this.o.wordsFrom || b.length > this.o.wordsFrom)) {
        const words = wordDiff(row.was!, row.text, this.o.maxLcsCells)
        if (words) row.words = words
      }
      this.push(row)
      if (moved !== undefined) row.moved = moved
      return
    }
    // a value replaced by another type: the removed block, then the added block
    this.block(b, depth, key, pb, 'before', 'remove', comma, cid)
    this.block(a, depth, key, pa, 'after', 'add', comma, cid)
  }
}

/** compare two JSON values: api-smart-diff with no rule but the array mapping (every diff unclassified), then the rows */
export function diffValues(before: unknown, after: unknown, options?: ValueDiffOptions): ValueDiff {
  const o = { ...DEFAULTS, ...options }
  const t0 = performance.now()
  try {
    if (countNodes(before, o.maxNodes) === Number.POSITIVE_INFINITY || countNodes(after, o.maxNodes) === Number.POSITIVE_INFINITY)
      return { kind: 'skip', reason: 'too-large' }
    const stable = new Stable()
    if (stable.equal(before, after)) return { kind: 'same', formatting: false }
    const META = Symbol('value-diff')
    const records = new Map<string, MapKeysResult<number> & { approximate?: true }>()
    const mapping = (b: unknown, a: unknown, ctx: CompareContext) => {
      if (!Array.isArray(b) || !Array.isArray(a))
        return objectMappingResolver(b as Record<string, unknown>, a as Record<string, unknown>, ctx)
      const r = matchArray(b, a, o, stable)
      records.set(
        ctx.after.path.reduce<string>((s, k) => ptr(s, k as string | number), ''),
        r,
      )
      return r
    }
    const res = compare(before, after, { rules: { mapping, '/**': { mapping } } as never, metaKey: META, arrayMeta: false })
    if (res.errors?.length)
      return { kind: 'skip', reason: 'error', message: String((res.errors[0] as { message?: string }).message ?? 'compare') }
    const w = new Walker(records, o, stable)
    w.pair(before, after, 0, undefined, '', '', [false, false], '')
    const out: ValueDiff = {
      kind: 'diff',
      format: 'json',
      rows: w.rows,
      changes: w.changes,
      counts: countChanges(w.changes),
      ms: Math.round((performance.now() - t0) * 100) / 100,
    }
    if (w.approximate) out.approximate = true
    return out
  } catch (e) {
    if (e instanceof TooLarge) return { kind: 'skip', reason: 'too-large' }
    return { kind: 'skip', reason: 'error', message: String((e as Error)?.message ?? e) }
  }
}

/** lines with their indentation and inner runs of whitespace made one space: equal → a formatting-only change */
const normalised = (t: string) =>
  t
    .split('\n')
    .map((l) => l.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
    .join('\n')

/** a JSON text indented (the text as written when it is not JSON) */
const prettyText = (t: string, parsed: { value: unknown } | undefined) =>
  parsed && isContainer(parsed.value) ? JSON.stringify(parsed.value, null, 2) : t

/**
 * Compare two example values from their texts (one-line JSON, or text): both JSON and the same media type → the
 * structural comparison (`same` with `formatting` when only the texts differ); else a line diff of the texts (a media
 * type change: lines paired without word marks).
 */
export function diffValueTexts(pair: ValueDiffPair, options?: ValueDiffOptions): ValueDiff {
  const o = { ...DEFAULTS, ...options }
  const { before, after } = pair
  if (before.length > o.maxText || after.length > o.maxText) return { kind: 'skip', reason: 'too-large' }
  const [mb, ma] = pair.media ?? []
  const media = mb !== undefined && ma !== undefined && mb !== ma
  const pb = parseJson(before)
  const pa = parseJson(after)
  if (pb && pa && !media) {
    const d = diffValues(pb.value, pa.value, o)
    // equal values: their texts differ only in key order or whitespace
    if (d.kind === 'same') return { kind: 'same', formatting: before.trim() !== after.trim() }
    return d
  }
  const t0 = performance.now()
  const tb = prettyText(before, pb)
  const ta = prettyText(after, pa)
  if (tb === ta) return { kind: 'same', formatting: false }
  if (!media && normalised(tb) === normalised(ta)) return { kind: 'same', formatting: true }
  const { rows, changes, approximate } = textDiffRows(tb, ta, { words: !media, budget: o.maxLcsCells })
  if (rows.length > o.maxRows) return { kind: 'skip', reason: 'too-large' }
  return {
    kind: 'diff',
    format: 'text',
    rows,
    changes,
    counts: countChanges(changes),
    note: media ? 'media' : 'text',
    ...(approximate ? { approximate: true as const } : {}),
    ms: Math.round((performance.now() - t0) * 100) / 100,
  }
}
