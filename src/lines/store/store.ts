/**
 * EntryStore: the items of an entry's structure as columns on the page, built from
 * the chunks a StructureBuilder emits (src/lines/store/structure.ts). Chunks append items, insert items before ones
 * received (a late detail line, the Request heading), patch items received (an owner's new switch, a flag) and replace
 * switch descriptors. A Projection (./project.ts) reads the store.
 *
 * Columns grow by doubling, so appending a chunk is O(chunk); an insertion rebuilds them once, O(n).
 */
import { MARKS, REPLACED_BIT, SWITCH_KIND, TOKEN_KINDS, TYPES_KIND, fromWire } from './columns'
import type { StoreChunk, SwitchDesc } from './structure'
import type { ViewToken } from '../model'

type Typed = Uint8Array | Uint16Array | Uint32Array | Int32Array
type Ctor = new (n: number) => Typed

/** item columns: one entry per item */
const ITEM = ['key', 'role', 'depth', 'shift', 'kind', 'action', 'severity', 'flags', 'extra', 'rs', 'fold', 'probs'] as const
const TOK = ['tKind', 'tMark', 'tText'] as const
/** the columns whose change moves or hides lines (a patch of only tokens does not) */
const STRUCT = ['role', 'depth', 'shift', 'flags', 'rs', 'fold', 'probs'] as const
const OPT = ['optGroup', 'optIndex'] as const
type ItemCol = (typeof ITEM)[number]

/** the first key of the range parts opened on demand take (no key of the entry's own lines moves) */
export const PART_KEYS = 2 ** 30

/** what a chunk changed: the first item whose data changed or that is new, and whether items moved */
export interface StoreChange {
  /** items before it kept their index and data (the projection can keep what it computed for them) */
  first: number
  /** items were inserted before items received (indices after `first` moved) */
  moved: boolean
  /** switch descriptors changed (picks and the items they show) */
  switches: boolean
  /** items received before whose data changed */
  patched: number[]
  /** a patch changed more than tokens (a role, a depth, a flag): the lines shown may move */
  structural: boolean
}

function grow<T extends Typed>(a: T, need: number): T {
  if (need <= a.length) return a
  let cap = Math.max(256, a.length)
  while (cap < need) cap *= 2
  const b = new (a.constructor as unknown as Ctor)(cap) as T
  b.set(a)
  return b
}

export class EntryStore {
  n = 0
  key = new Int32Array(0)
  role = new Uint8Array(0)
  depth = new Uint16Array(0)
  shift = new Uint8Array(0)
  kind = new Uint8Array(0)
  action = new Uint8Array(0)
  severity = new Uint8Array(0)
  flags = new Uint16Array(0)
  /** side-table index of an item's rare data (a section's title and subtitle, a cycle's row id), 0 = none */
  extra = new Uint32Array(0)
  /** response run << 16 | group (-1: not a member) */
  rs = new Int32Array(0)
  /** an unchanged line: its fold's key number (-1: none) */
  fold = new Int32Array(0)
  /** errors | warnings << 8 */
  probs = new Uint16Array(0)
  /** option memberships of item i: [optStart[i], optStart[i + 1]) */
  optStart = new Uint32Array(1)
  optGroup = new Uint32Array(0)
  optIndex = new Uint16Array(0)
  /** tokens of item i: [tokStart[i], tokStart[i + 1]) */
  tokStart = new Uint32Array(1)
  tKind = new Uint8Array(0)
  tMark = new Uint8Array(0)
  tText = new Uint32Array(0)
  strings: string[] = ['']
  side: unknown[] = [null]
  /** tokens of items patched after they arrived, by key number (a line's tokens cannot grow in place) */
  tokOverride = new Map<number, ViewToken[]>()
  /** production lines received; the last chunk came */
  lines = 0
  complete = false
  /** bumped by every change */
  version = 0
  /** item of a key number: production keys in an array, the others in a map */
  private byKey = new Int32Array(0).fill(-1)
  private byOther = new Map<number, number>()

  /** the item of a key number, -1 when there is none */
  itemOfNum(num: number): number {
    if (num >= 0 && num < this.byKey.length) return this.byKey[num]!
    return this.byOther.get(num) ?? -1
  }

  /** the item of a key (`L12`, `request`, `L3:rh`), -1 when there is none */
  itemOf(key: string): number {
    if (key.charCodeAt(0) === 76 /* L */) {
      let ok = key.length > 1
      for (let i = 1; i < key.length && ok; i++) ok = key.charCodeAt(i) >= 48 && key.charCodeAt(i) <= 57
      if (ok) return this.itemOfNum(Number(key.slice(1)))
    }
    const id = this.stringId(key)
    return id > 0 ? this.itemOfNum(-id) : -1
  }

  private ids: Map<string, number> | undefined
  private idsAt = 0
  private stringId(s: string): number {
    if (!this.ids) this.ids = new Map()
    for (; this.idsAt < this.strings.length; this.idsAt++) this.ids.set(this.strings[this.idsAt]!, this.idsAt)
    return this.ids.get(s) ?? 0
  }

  keyOf(i: number): string {
    const k = this.key[i]!
    return k >= 0 ? 'L' + k : this.strings[-k]!
  }

  private index(from: number) {
    let max = this.byKey.length - 1
    for (let i = from; i < this.n; i++) {
      const k = this.key[i]!
      if (k >= 0 && k < PART_KEYS && k > max) max = k
    }
    if (max + 1 > this.byKey.length) {
      const b = new Int32Array(Math.max(max + 1, this.byKey.length * 2)).fill(-1)
      b.set(this.byKey)
      this.byKey = b
    }
    for (let i = from; i < this.n; i++) {
      const k = this.key[i]!
      if (k >= 0 && k < PART_KEYS) this.byKey[k] = i
      else this.byOther.set(k, i)
    }
  }

  private extraOf(i: number): { title?: string; subtitle?: string; cycle?: string } | undefined {
    const e = this.extra[i]!
    return e ? (this.side[e] as { title?: string; subtitle?: string; cycle?: string }) : undefined
  }
  /** a section's title and subtitle, a cycle line's row id */
  titleOf(i: number): string | undefined {
    return this.extraOf(i)?.title
  }
  subtitleOf(i: number): string | undefined {
    return this.extraOf(i)?.subtitle
  }
  cycleOf(i: number): string | undefined {
    return this.extraOf(i)?.cycle
  }

  /** the descriptor of a switch token */
  desc(id: number): SwitchDesc {
    return this.side[id] as SwitchDesc
  }

  /** the tokens of item i (switch tokens carry their descriptor: `desc`) */
  tokens(i: number): ViewToken[] {
    const o = this.tokOverride.get(this.key[i]!)
    if (o) return o
    const out: ViewToken[] = []
    for (let j = this.tokStart[i]!; j < this.tokStart[i + 1]!; j++) out.push(this.token(this.tKind[j]!, this.tMark[j]!, this.tText[j]!))
    return out
  }

  private token(k: number, m: number, t: number): ViewToken {
    if (k === SWITCH_KIND) return { kind: 'switch', text: '', desc: t } as unknown as ViewToken
    if (k === TYPES_KIND) return { kind: 'types', text: '', parts: this.side[t] as { text: string }[] }
    const mark = MARKS[m & (REPLACED_BIT - 1)]
    const text = this.strings[t]!
    if (!mark) return { kind: TOKEN_KINDS[k]!, text } as ViewToken
    return (m & REPLACED_BIT ? { kind: TOKEN_KINDS[k]!, text, mark, replaced: true } : { kind: TOKEN_KINDS[k]!, text, mark }) as ViewToken
  }

  /** apply a chunk */
  apply(c: StoreChunk): StoreChange {
    if (c.base !== this.n) throw new Error(`entry store: a chunk for ${c.base} items, the store has ${this.n}`)
    for (const s of c.strings) this.strings.push(s)
    for (const s of c.side) this.side.push(s)
    for (const [id, v] of c.sideSet) this.side[id] = v
    const cols = fromWire(c.columns) as Record<string, Typed>
    const n0 = this.n
    let first = n0
    let moved = false
    if (c.at && c.n) {
      first = c.at[0]!
      moved = c.at[0]! < n0
      this.merge(cols, c.at)
    } else if (c.n) this.append(cols)
    const patched: number[] = []
    let structural = false
    if (c.patched && c.patchAt && c.patchColumns) {
      const pc = fromWire(c.patchColumns) as Record<string, Typed>
      for (let q = 0; q < c.patched; q++) {
        const i = c.patchAt[q]!
        const r = this as unknown as Record<ItemCol, Typed>
        if (i < n0) for (const k of STRUCT) if (r[k][i] !== pc[k]![q]) structural = true
        for (const k of ITEM) r[k][i] = pc[k]![q]!
        const toks: ViewToken[] = []
        for (let j = pc.tokStart![q]!; j < pc.tokStart![q + 1]!; j++) toks.push(this.token(pc.tKind![j]!, pc.tMark![j]!, pc.tText![j]!))
        this.tokOverride.set(this.key[i]!, toks)
        patched.push(i)
        if (i < first) first = i
      }
    }
    this.lines = c.lines
    this.complete = c.done
    if (c.done) this.trim()
    this.version++
    return { first, moved, switches: c.sideSet.length > 0, patched, structural }
  }

  /** new items at the end */
  private append(cols: Record<string, Typed>) {
    const n0 = this.n
    const m = cols.key!.length
    const n1 = n0 + m
    const r = this as unknown as Record<string, Typed>
    for (const k of ITEM) {
      r[k] = grow(r[k]!, n1)
      r[k]!.set(cols[k]!, n0)
    }
    const t0 = this.tokStart[n0]!
    const o0 = this.optStart[n0]!
    const tn = cols.tKind!.length
    const on = cols.optGroup!.length
    for (const k of TOK) {
      r[k] = grow(r[k]!, t0 + tn)
      r[k]!.set(cols[k]!, t0)
    }
    for (const k of OPT) {
      r[k] = grow(r[k]!, o0 + on)
      r[k]!.set(cols[k]!, o0)
    }
    this.tokStart = grow(this.tokStart, n1 + 1)
    this.optStart = grow(this.optStart, n1 + 1)
    const ts = cols.tokStart!
    const os = cols.optStart!
    for (let q = 0; q <= m; q++) {
      this.tokStart[n0 + q] = t0 + ts[q]!
      this.optStart[n0 + q] = o0 + os[q]!
    }
    this.n = n1
    this.index(n0)
  }

  /** new items at their positions among the items received (`at`: their indices after the merge, ascending) */
  private merge(cols: Record<string, Typed>, at: Int32Array) {
    const n0 = this.n
    const m = at.length
    const n1 = n0 + m
    const r = this as unknown as Record<string, Typed>
    // which source each final index takes: a new item (its index in the chunk) or an old one
    const src = new Int32Array(n1)
    let a = 0
    let o = 0
    for (let i = 0; i < n1; i++) src[i] = a < m && at[a] === i ? -1 - a++ : o++
    for (const k of ITEM) {
      const old = r[k]!
      const nu = cols[k]!
      const out = new (old.constructor as unknown as Ctor)(Math.max(n1, 256))
      for (let i = 0; i < n1; i++) {
        const s = src[i]!
        out[i] = s >= 0 ? old[s]! : nu[-1 - s]!
      }
      r[k] = out
    }
    const range = (start: Uint32Array, cs: Uint32Array, lists: readonly string[]) => {
      const nuStart = new Uint32Array(n1 + 1)
      let total = 0
      for (let i = 0; i < n1; i++) {
        const s = src[i]!
        total += s >= 0 ? start[s + 1]! - start[s]! : cs[-s]! - cs[-1 - s]!
        nuStart[i + 1] = total
      }
      for (const k of lists) {
        const old = r[k]!
        const nu = cols[k]!
        const out = new (old.constructor as unknown as Ctor)(Math.max(total, 256))
        for (let i = 0; i < n1; i++) {
          const s = src[i]!
          if (s >= 0) out.set(old.subarray(start[s]!, start[s + 1]!), nuStart[i]!)
          else out.set(nu.subarray(cs[-1 - s]!, cs[-s]!), nuStart[i]!)
        }
        r[k] = out
      }
      return nuStart
    }
    this.tokStart = range(this.tokStart, cols.tokStart as Uint32Array, TOK)
    this.optStart = range(this.optStart, cols.optStart as Uint32Array, OPT)
    this.n = n1
    this.byKey.fill(-1)
    this.byOther.clear()
    this.index(0)
  }

  /** the last chunk: the columns give back the room they kept for growing */
  private trim() {
    const r = this as unknown as Record<string, Typed>
    const n = this.n
    for (const k of ITEM) r[k] = r[k]!.slice(0, n)
    const tn = this.tokStart[n]!
    const on = this.optStart[n]!
    for (const k of TOK) r[k] = r[k]!.slice(0, tn)
    for (const k of OPT) r[k] = r[k]!.slice(0, on)
    this.tokStart = this.tokStart.slice(0, n + 1)
    this.optStart = this.optStart.slice(0, n + 1)
  }

  /** bytes held by the columns (stats) */
  get bytes(): number {
    const r = this as unknown as Record<string, Typed>
    let b = 0
    for (const k of [...ITEM, ...TOK, ...OPT, 'tokStart', 'optStart', 'byKey']) b += r[k]!.byteLength
    return b
  }
}
