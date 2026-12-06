/**
 * The projection of an EntryStore (src/lines/store/store.ts) for the reader's state: what layout's `project()` (and the
 * parts of its structure step that read picks and folds) compute, with typed arrays over the store's items.
 *
 * 1. Shown (picks, folds, Show unchanged): the chosen response's members, the chosen options' lines, a fold or the
 *    unchanged lines it stands for. The switch models and the Responses heading's name line follow the picks.
 * 2. Blocks over the items shown, as today's structure computes them over its items: parents, block ends, bars with
 *    content; the entry's problem counts on its title line.
 * 3. Visibility (the open state): closed parents and closed bars hide their lines; positions; prefix sums of the line
 *    heights. A toggle recomputes only the toggled line's block and splices it in.
 * 4. Line views, one line at a time (the window's): chevrons, indents, cells, frames. A frame's edges come from its
 *    neighbours; where its block's last direct child on the side is comes from a walk back over the block's children
 *    (cached per block and side): every visible line of the block counts, never only the drawn window or one run.
 *
 * test/unit/lines/projection.test.ts checks that the views equal `layout()`'s for every fixture in many states.
 */
import { BASE, DETAIL_ALIGN, METRICS, afterName, glyphOf, headingTokens, hintOf, sideTokens } from '../passes'
import type { Cell, Change, ChevronState, Frame, LineRole, LineView, SwitchModel, SwitchOption, ViewMode, ViewToken } from '../model'
import { ACTIONS, ROLES, SEVERITIES, SWITCH_KIND, TOKEN_KIND_IX, TOKEN_KINDS, TYPES_KIND } from './columns'
import { bucket, type MinimapMarks } from '../minimap'
import { type ExampleLines, exampleRow } from '../example-block'
import { BG, C, K, type PreviewLine, pushToken, resetLine } from '../preview'
import type { EntryStore } from './store'
import { F, type RunDesc, type StripDesc } from './structure'

const R = Object.fromEntries(ROLES.map((r, i) => [r, i])) as Record<LineRole, number>
const A_ADD = ACTIONS.indexOf('add')
const A_REMOVE = ACTIONS.indexOf('remove')
const A_SAME = ACTIONS.indexOf('same')
const KIND_LINE = 0
const KIND_FOLD = 2
type Side = 'docs' | 'before' | 'after' | 'inline'

/** block flags */
const B_PARENT = 1
const B_CAPHOST = 2
const B_BARCONTENT = 4

/** estimated height of a line not measured yet, px */
export const EST = 34

/** every change type kept: bits 1 (breaking) … 6 (unclassified), the severity codes of the store */
export const ALL_TYPES = 0b1111110

export interface ProjectionOptions {
  view: ViewMode
  chevron?: 'triangle' | 'chevron' | 'round'
  /** cycle lines open on demand */
  cycles?: boolean
  /** changes: every fold shows the unchanged lines it stands for */
  unchanged?: boolean
  /** the entry's error and warning counts on its title line (default true) */
  problemSummary?: boolean
  /**
   * changes: the change types shown, as bits of the severity codes (1 breaking … 6 unclassified; default every type).
   * A changed line of a type not kept is hidden with its lines, unless one of them has a change of a type kept: then
   * it stays (its other lines are filtered one by one). Unchanged lines are not filtered on their own.
   */
  types?: number
}

/** the preview's colour code of each token kind (0: not drawn) */
const PREVIEW_COLOR = new Uint8Array(TOKEN_KINDS.length)
for (const [names, c] of [
  [['note', 'text', 'description', 'detailLabel', 'info', 'expander'], C.text],
  [['name', 'deprecatedName', 'argument', 'responseName'], C.name],
  [['type', 'types', 'choice', 'choiceOn', 'switch'], C.type],
  [['code', 'chip', 'method', 'status'], C.value],
  [['pill', 'required', 'requiredText', 'deprecated', 'star', 'badge'], C.key],
  [['error', 'errorCount'], C.error],
  [['warning', 'warningCount'], C.warning],
  [['label', 'caption', 'heading'], C.head],
] as const)
  for (const n of names) PREVIEW_COLOR[TOKEN_KINDS.indexOf(n)] = c
/** characters a switch is drawn with in the preview */
const SWITCH_CHARS = 10

const isRowLike = (r: number) => r === R.field || r === R.detail || r === R.operation || r === R.caption || r === R.fold
const isBarRole = (r: number) => r === R.heading || r === R.section

/** a growable Int32 list */
class I32 {
  a: Int32Array = new Int32Array(64)
  n = 0
  push(v: number) {
    if (this.n === this.a.length) {
      const b = new Int32Array(this.a.length * 2)
      b.set(this.a)
      this.a = b
    }
    this.a[this.n++] = v
  }
}

export class Projection {
  readonly s: EntryStore
  o: Required<ProjectionOptions>
  /** per item: 0 default (open unless it starts closed), 1 open, 2 closed */
  open: Uint8Array = new Uint8Array(0)
  /** switch key → chosen option */
  picks = new Map<string, number>()
  /** the state lines arriving later take (Expand all / Collapse all while lines are still coming) */
  newOpen = 0
  /** measured heights per item (0: not measured) */
  hgt: Float32Array = new Float32Array(0)
  /**
   * parts whose lines an example takes the place of (a section's Example tab): the part stays, its lines are not
   * visible, and it neither opens nor closes
   */
  private replaced = new Set<number>()

  // ---- 1-2: shown and blocks ----
  shown: Uint8Array = new Uint8Array(0)
  parent: Int32Array = new Int32Array(0)
  bflag: Uint8Array = new Uint8Array(0)
  /** a block's end (the first item after its lines), a bar's end (the next bar) */
  end: Int32Array = new Int32Array(0)
  /** the bars shown, in order */
  private bars = new I32()
  private stripModel = new Map<number, { model: SwitchModel; chosen: number }>()
  private runModel = new Map<number, { model: SwitchModel; sel: number; tail: ViewToken[] }>()
  private chosenOf = new Map<number, number>()
  private listedGroups = new Set<number>()
  private selOf = new Map<number, number>()
  private counts = { errors: 0, warnings: 0, title: -1, op: -1, first: -1 }

  // ---- 3: visibility ----
  /** some ancestor-or-self is a closed parent */
  private a: Uint8Array = new Uint8Array(0)
  visible: Int32Array = new Int32Array(0)
  count = 0
  /** prefix sums of the visible lines' heights: `sums[k]` is the height of visible lines 0..k-1 */
  sums: Float64Array = new Float64Array(1)
  /** bumped by every change of what is shown or where (views and runs cached for it are dropped) */
  version = 0
  private items = 0
  private step: number = METRICS.triangle.step
  private frameOff: number = METRICS.triangle.frame
  private runCache = new Map<number, number>()
  private runVersion = -1

  constructor(s: EntryStore, o: ProjectionOptions) {
    this.s = s
    this.o = { chevron: 'triangle', cycles: false, unchanged: false, problemSummary: true, types: ALL_TYPES, ...o }
    const M = METRICS[this.o.chevron]
    this.step = M.step
    this.frameOff = M.frame
    this.refresh()
  }

  // ---- state ------------------------------------------------------------------------------------------------
  keyOf(i: number): string {
    return this.s.keyOf(i)
  }
  itemOf(key: string): number {
    return this.s.itemOf(key)
  }
  role(i: number): LineRole {
    return ROLES[this.s.role[i]!]!
  }
  private has(i: number, bit: number) {
    return (this.s.flags[i]! & bit) !== 0
  }
  isParent(i: number) {
    return (this.bflag[i]! & B_PARENT) !== 0
  }
  private capHost(i: number) {
    return (this.bflag[i]! & B_CAPHOST) !== 0
  }
  private barHas(i: number) {
    return (this.bflag[i]! & B_BARCONTENT) !== 0
  }
  openOf(i: number): boolean {
    if (this.s.role[i] === R.caption) return true
    const v = this.open[i]!
    return v === 0 ? !this.has(i, F.closed) : v === 1
  }
  isExample(i: number) {
    return this.has(i, F.example)
  }
  isFold(i: number) {
    return this.s.role[i] === R.fold
  }
  isCycle(i: number) {
    return this.o.cycles && this.s.cycleOf(i) !== undefined && !this.isParent(i)
  }

  /** the parts whose lines are replaced (by item); projected again when they changed; returns whether they did */
  setReplaced(items: ReadonlySet<number>): boolean {
    if (items.size === this.replaced.size && [...items].every((i) => this.replaced.has(i))) return false
    this.replaced = new Set(items)
    this.project()
    return true
  }

  /** whether a part's lines are replaced (by an example) */
  isReplaced(i: number): boolean {
    return this.replaced.has(i)
  }

  /** options that change the projection; returns whether anything changed */
  setOptions(o: Partial<ProjectionOptions>): void {
    const next = { ...this.o, ...o }
    const structural =
      next.unchanged !== this.o.unchanged ||
      next.view !== this.o.view ||
      next.problemSummary !== this.o.problemSummary ||
      next.types !== this.o.types
    this.o = next
    const M = METRICS[next.chevron]
    this.step = M.step
    this.frameOff = M.frame
    if (structural) this.refresh()
    else this.version++
  }

  /** the open state from a key map (after the store was replaced) */
  setOpenFrom(open: ReadonlyMap<string, boolean>) {
    this.open.fill(0)
    for (const [k, v] of open) {
      const i = this.itemOf(k)
      if (i >= 0) this.open[i] = v ? 1 : 2
    }
  }

  /** whether a line can open (the view's `expandable`, before the open state) */
  expandable(i: number): boolean {
    const r = this.s.role[i]!
    if (this.isCycle(i)) return true
    if (r === R.fold && this.has(i, F.foldable)) return true
    if (this.barHas(i)) return true
    return r !== R.caption && (this.isParent(i) || (this.has(i, F.closed) && isRowLike(r)))
  }

  // ---- 1: switches and what is shown --------------------------------------------------------------------------
  private stripOf(id: number): { model: SwitchModel; chosen: number } {
    let m = this.stripModel.get(id)
    if (m) return m
    const d = this.s.desc(id) as StripDesc
    const options: SwitchOption[] = d.base.map((o) => ({ ...o }))
    const picked = this.picks.get(d.key)
    if (picked !== undefined && options[picked])
      options.forEach((o) => {
        o.selected = o.index === picked
      })
    if (d.group !== undefined) {
      for (const o of options)
        if (d.fixed[o.index]) {
          o.fixed = true
          o.selected = false
        }
      if (!options.some((o) => o.selected)) {
        const f = options.find((o) => !o.fixed)
        if (f) f.selected = true
      }
    } else if (!options.some((o) => o.selected) && options[0]) options[0].selected = true
    const chosen = options.find((o) => o.selected)?.index ?? -1
    const shown = d.listed ? options.map((o) => ({ ...o, fixed: true, selected: false })) : options
    m = { model: { kind: 'choices', key: d.key, options: shown }, chosen }
    this.stripModel.set(id, m)
    return m
  }

  private runOf(id: number): { model: SwitchModel; sel: number; tail: ViewToken[] } {
    let m = this.runModel.get(id)
    if (m) return m
    const d = this.s.desc(id) as RunDesc
    const docs = this.o.view === 'docs'
    const options: SwitchOption[] = d.groups.map((g, index) => ({
      label: g.label,
      full: g.title,
      selected: false,
      action: g.action,
      changes: g.changes,
      severity: g.severity,
      index,
    }))
    const usable = (o: SwitchOption) => !(docs && o.action === 'remove')
    const picked = this.picks.get(d.key)
    const first = docs ? options.findIndex(usable) : options.findIndex((o) => o.action !== 'same' || o.changes > 0)
    let sel = picked !== undefined && options[picked] && usable(options[picked]!) ? picked : first >= 0 ? first : options.findIndex(usable)
    // while the responses are still coming, the one the entry's rows say goes first (no switch back and forth)
    if (!d.done && d.hint !== undefined && picked === undefined && d.hint < options.length) sel = d.hint
    options.forEach((o) => {
      o.selected = o.index === sel
    })
    const chosen = d.groups[sel] ?? d.groups[0]!
    const name = chosen.title.slice(options[sel]?.label.length ?? 0).trim()
    const sub = afterName(name, chosen.subtitle)
    const tail: ViewToken[] = d.list
      ? []
      : [...(name ? [{ kind: 'responseName' as const, text: name }] : []), ...(sub ? [{ kind: 'note' as const, text: sub }] : [])]
    const model: SwitchModel = d.list
      ? { kind: 'responses', key: d.key, options: options.map((o) => ({ ...o, fixed: true, selected: false })) }
      : { kind: 'responses', key: d.key, options }
    m = { model, sel: d.list ? -2 : sel, tail }
    this.runModel.set(id, m)
    return m
  }

  /** every switch's chosen option (picks applied): which lines of options and responses are shown */
  private switches() {
    this.sideSeen = this.s.side.length
    this.stripModel.clear()
    this.runModel.clear()
    this.chosenOf.clear()
    this.listedGroups.clear()
    this.selOf.clear()
    const side = this.s.side
    for (let id = 1; id < side.length; id++) {
      const d = side[id] as { t?: string } | null
      if (!d || typeof d !== 'object') continue
      if (d.t === 'strip') {
        const sd = d as StripDesc
        if (sd.group === undefined) continue
        if (sd.listed) this.listedGroups.add(sd.group)
        else this.chosenOf.set(sd.group, this.stripOf(id).chosen)
      } else if (d.t === 'run') {
        const rd = d as RunDesc
        if (!rd.list) this.selOf.set(id, this.runOf(id).sel)
      }
    }
  }

  /**
   * The entry's first run of responses: its switch key, whether every response is listed (options list), each
   * response's status and title, and the chosen one's index (-1 when listed). Undefined: the entry has no responses.
   */
  responseRun(): { key: string; list: boolean; groups: { status: string; title: string }[]; selected: number } | undefined {
    const id = this.runIds[0]
    if (id === undefined) return undefined
    const d = this.s.desc(id) as RunDesc
    const m = this.runOf(id)
    return {
      key: d.key,
      list: d.list,
      groups: d.groups.map((g) => ({ status: g.label, title: g.title })),
      selected: d.list ? -1 : m.sel,
    }
  }

  /**
   * The response an item belongs to, in a run of responses (its title and subtitle as its section line has them: the
   * place examples name); undefined outside a run
   */
  responseOf(i: number): { title: string; subtitle: string } | undefined {
    const rs = this.s.rs[i]!
    if (rs < 0) return undefined
    const id = this.runIds[(rs >> 16) - 1]
    const g = id !== undefined ? (this.s.desc(id) as RunDesc).groups[rs & 0xffff] : undefined
    return g ? { title: g.title, subtitle: g.subtitle } : undefined
  }

  /** run ids of the store are the order of their descriptors: run k is the k-th run descriptor */
  private runIds: number[] = []

  private isShown(i: number): boolean {
    const s = this.s
    const f = s.flags[i]!
    if (f & F.hidden) return false
    if (f & F.docOnly) {
      const fi = s.itemOfNum(s.fold[i]!)
      if (!(this.o.unchanged || (fi >= 0 && this.open[fi] === 1))) return false
    } else if (s.role[i] === R.fold && f & F.foldable && (this.o.unchanged || this.open[i] === 1)) return false
    const rs = s.rs[i]!
    if (rs >= 0) {
      const id = this.runIds[(rs >> 16) - 1]
      if (id !== undefined && this.selOf.get(id) !== (rs & 0xffff)) return false
    }
    for (let o = s.optStart[i]!; o < s.optStart[i + 1]!; o++) {
      const g = s.optGroup[o]!
      if (this.listedGroups.has(g)) continue
      const c = this.chosenOf.get(g)
      if (c !== undefined && c !== s.optIndex[o]) return false
    }
    return true
  }

  /** what is shown and the blocks over it, then the visibility: after picks, folds, options or new chunks */
  refresh() {
    const s = this.s
    const n = s.n
    this.size(n)
    this.runIds = []
    for (let id = 1; id < s.side.length; id++) if ((s.side[id] as { t?: string } | null)?.t === 'run') this.runIds.push(id)
    this.switches()
    // shown
    for (let i = 0; i < n; i++) this.shown[i] = this.isShown(i) ? 1 : 0
    this.blocks()
    // the change types filtered out: their lines leave what is shown, and the blocks are made again without them
    if (this.filtering && this.filterTypes()) this.blocks()
    this.problemCounts()
    this.project()
  }

  /** some change types are filtered out (changes only) */
  private get filtering(): boolean {
    return this.o.view !== 'docs' && (this.o.types & ALL_TYPES) !== ALL_TYPES
  }

  /** the change type code (1 … 6) of a changed line that has its own (0: unchanged, a section, inherited, an example) */
  private ownCode(i: number): number {
    const s = this.s
    if (s.action[i] === A_SAME || s.role[i] === R.section || this.has(i, F.inherited) || this.has(i, F.example)) return 0
    return s.severity[i] || 6
  }

  /** whether a change type code is kept by the filters */
  private keeps(code: number): boolean {
    return (this.o.types & (1 << code)) !== 0
  }

  /**
   * Hide the changed lines of a type filtered out, with their lines (a block; a bar: up to the next bar), unless
   * something inside them has a change of a type kept. Over the blocks of what is shown; returns whether any hid.
   */
  private filterTypes(): boolean {
    const s = this.s
    const n = s.n
    // a change kept at or below each line (rows: along the parents; bars hold no parents, they are scanned)
    const kept = new Uint8Array(n)
    for (let i = n - 1; i >= 0; i--) {
      if (!this.shown[i]) continue
      const c = this.ownCode(i)
      if (c && this.keeps(c)) kept[i] = 1
      const p = this.parent[i]!
      if (kept[i] && p >= 0) kept[p] = 1
    }
    // the lines shown under each row before the filter
    const before = new Int32Array(n)
    for (let i = 0; i < n; i++) if (this.shown[i] && this.parent[i]! >= 0) before[this.parent[i]!]! += 1
    let hid = false
    for (let i = 0; i < n; i++) {
      if (!this.shown[i]) continue
      const c = this.ownCode(i)
      if (!c || this.keeps(c)) continue
      const end = Math.max(i + 1, this.end[i]!)
      let keep = false
      if (isBarRole(s.role[i]!)) {
        for (let j = i + 1; j < end && !keep; j++) if (this.shown[j] && kept[j]) keep = true
      } else keep = kept[i] === 1
      if (keep) continue
      for (let j = i; j < end; j++) this.shown[j] = 0
      hid = true
      i = end - 1
    }
    if (!hid) return false
    // an unchanged row (not a section, not a bar) whose lines were all filtered out leaves too: children first, so a
    // row emptied by its emptied children follows them
    const after = new Int32Array(n)
    for (let i = 0; i < n; i++) if (this.shown[i] && this.parent[i]! >= 0) after[this.parent[i]!]! += 1
    for (let i = n - 1; i >= 0; i--) {
      if (!this.shown[i] || !before[i] || after[i] || this.ownCode(i) || s.role[i] === R.section || isBarRole(s.role[i]!)) continue
      this.shown[i] = 0
      const p = this.parent[i]!
      if (p >= 0) after[p]! -= 1
    }
    return true
  }

  /** per-item arrays for n items (grown by doubling, their contents kept: a chunk that appends goes on from them) */
  private size(n: number) {
    if (this.items === n && this.shown.length >= n) return
    const keep = this.items
    const cap = Math.max(n, 16, this.shown.length * 2)
    const grow = <T extends Uint8Array | Int32Array | Float32Array>(a: T): T => {
      if (a.length >= n) return a
      const b = new (a.constructor as new (n: number) => T)(cap)
      b.set(a.subarray(0, keep) as never)
      return b
    }
    this.open = grow(this.open)
    if (this.newOpen && n > keep) this.open.fill(this.newOpen, keep, n)
    this.hgt = grow(this.hgt)
    this.shown = grow(this.shown)
    this.bflag = grow(this.bflag)
    this.a = grow(this.a)
    this.parent = grow(this.parent)
    this.end = grow(this.end)
    this.items = n
  }

  /**
   * The store changed (a chunk). New items only at the end, nothing received before changed in a way that moves
   * lines, and the same options chosen: the projection goes on from the last item (O(chunk)); otherwise it is done
   * again (inserted items take their place in the per-item state first).
   */
  storeChanged(change?: { at?: Int32Array; first: number; structural?: boolean; switches?: boolean }) {
    const n0 = this.items
    if (change?.at?.length && change.at[0]! < n0) {
      this.insertState(change.at)
      return this.refresh()
    }
    if (!change || change.structural || change.first < n0) return this.refresh()
    if (change.switches) {
      const before = this.choiceSig()
      this.runIds = []
      for (let id = 1; id < this.s.side.length; id++) if ((this.s.side[id] as { t?: string } | null)?.t === 'run') this.runIds.push(id)
      this.switches()
      if (this.choiceSig() !== before) return this.refresh()
    } else {
      // descriptors added by the chunk (new strips, a new run)
      const runs = this.runIds.length
      this.runIds = []
      for (let id = 1; id < this.s.side.length; id++) if ((this.s.side[id] as { t?: string } | null)?.t === 'run') this.runIds.push(id)
      if (this.runIds.length !== runs || this.s.side.length !== this.sideSeen) this.switches()
    }
    // the filters read whole blocks: lines that join a block filtered out go with it
    if (this.filtering) return this.refresh()
    this.extend(n0)
  }

  private sideSeen = 0

  /** what the switches choose (a change shows other lines) */
  private choiceSig(): string {
    return JSON.stringify([[...this.chosenOf], [...this.selOf], [...this.listedGroups]])
  }

  /** items appended: shown, blocks, counts and visibility of the new ones */
  private extend(from: number) {
    const s = this.s
    const n = s.n
    this.size(n)
    for (let i = from; i < n; i++) this.shown[i] = this.isShown(i) ? 1 : 0
    // a line that became a parent with these lines and starts closed hides them: they are projected as usual, but a
    // parent closed by default that was visible changes its own `a`
    const top = this.bk.stack.slice()
    this.blocks(from)
    for (const p of top) {
      const pp = this.parent[p]!
      this.a[p] = this.closedParent(p) || (pp >= 0 && this.a[pp] === 1) ? 1 : 0
    }
    this.problemCounts(from)
    if (this.visible.length < n) {
      const v = new Int32Array(Math.max(n, this.visible.length * 2))
      v.set(this.visible.subarray(0, this.count))
      this.visible = v
    }
    let c = this.count
    let closedBar = this.barClosedAt(from)
    for (let i = from; i < n; i++) {
      if (!this.shown[i]) continue
      const bar = isBarRole(s.role[i]!)
      const v = this.visibleOne(i, closedBar)
      if (bar) closedBar = this.barHas(i) && !this.openOf(i)
      if (v) this.visible[c++] = i
    }
    const k0 = this.count
    this.count = c
    this.prefixFrom(k0)
    this.version++
  }

  /** items inserted at `at` (their indices after the insertion): the open state and the heights of the others move */
  private insertState(at: Int32Array) {
    const n = this.s.n
    const old = this.items
    const open = new Uint8Array(Math.max(n, 16))
    const hgt = new Float32Array(Math.max(n, 16))
    let a = 0
    let o = 0
    for (let i = 0; i < n; i++) {
      if (a < at.length && at[a] === i) {
        a++
        open[i] = this.newOpen
        continue
      }
      if (o < old) {
        open[i] = this.open[o]!
        hgt[i] = this.hgt[o]!
      }
      o++
    }
    this.open = open
    this.hgt = hgt
    this.items = n
    this.shown = new Uint8Array(Math.max(n, 16))
    this.bflag = new Uint8Array(Math.max(n, 16))
    this.a = new Uint8Array(Math.max(n, 16))
    this.parent = new Int32Array(Math.max(n, 16))
    this.end = new Int32Array(Math.max(n, 16))
  }

  // ---- 2: blocks ----------------------------------------------------------------------------------------------
  /** the block pass's state after the last item (a chunk that only appends goes on from it) */
  private bk: { stack: number[]; prev: number; lastBar: number; done: number } = { stack: [], prev: -1, lastBar: -1, done: 0 }

  private blocks(from = 0) {
    const s = this.s
    const n = s.n
    if (from === 0) {
      this.bk = { stack: [], prev: -1, lastBar: -1, done: 0 }
      this.bars.n = 0
    }
    const bk = this.bk
    const stack = bk.stack
    const eff = (k: number) => (s.role[k] === R.caption ? s.depth[k]! - 0.5 : s.depth[k]!)
    const close = (at: number) => {
      for (const k of stack) this.end[k] = at
      stack.length = 0
    }
    for (let i = from; i < n; i++) {
      this.bflag[i] = 0
      this.parent[i] = -1
      this.end[i] = i + 1
      if (!this.shown[i]) continue
      const r = s.role[i]!
      const prev = bk.prev
      if (prev >= 0 && isBarRole(s.role[prev]!) && !isBarRole(r)) this.bflag[prev]! |= B_BARCONTENT
      if (isBarRole(r)) {
        if (bk.lastBar >= 0) this.end[bk.lastBar] = i
        bk.lastBar = i
        this.bars.push(i)
      }
      if (r === R.part) {
        close(i)
        stack.push(i)
      } else if (!isRowLike(r)) close(i)
      else {
        while (stack.length && eff(stack[stack.length - 1]!) >= eff(i)) this.end[stack.pop()!] = i
        const p = stack.length ? stack[stack.length - 1]! : -1
        this.parent[i] = p
        if (p >= 0 && r !== R.detail) this.bflag[p]! |= B_PARENT
        if (r === R.caption && p >= 0) this.bflag[p]! |= B_CAPHOST
        stack.push(i)
      }
      bk.prev = i
    }
    // the blocks still open reach the last item so far
    for (const k of stack) this.end[k] = n
    if (bk.lastBar >= 0) this.end[bk.lastBar] = n
    bk.done = n
  }

  private problemCounts(from = 0) {
    const s = this.s
    if (from === 0) this.counts = { errors: 0, warnings: 0, title: -1, op: -1, first: -1 }
    const c = this.counts
    for (let i = from; i < s.n; i++) {
      if (!this.shown[i]) continue
      if (c.first < 0) c.first = i
      if (c.op < 0 && s.role[i] === R.operation) c.op = i
      const p = s.probs[i]!
      if (p && s.kind[i] === KIND_LINE) {
        c.errors += p & 0xff
        c.warnings += p >> 8
      }
    }
    c.title = c.op >= 0 ? c.op : c.first
  }

  /** the entry's problem counts (a host that shows them elsewhere, a stack bar) */
  get problems(): { errors: number; warnings: number } {
    return { errors: this.counts.errors, warnings: this.counts.warnings }
  }

  // ---- 3: visibility --------------------------------------------------------------------------------------------
  private closedParent(p: number) {
    return (this.isParent(p) && !this.openOf(p)) || this.replaced.has(p)
  }

  /** whether item i is visible, given its ancestors' `a` and the bar state */
  private visibleOne(i: number, closedBar: boolean): boolean {
    const s = this.s
    const p = this.parent[i]!
    this.a[i] = this.closedParent(i) || (p >= 0 && this.a[p] === 1) ? 1 : 0
    if (p >= 0) {
      if (this.closedParent(p) && (s.role[i] !== R.detail || this.replaced.has(p))) return false
      const pp = this.parent[p]!
      if (pp >= 0 && this.a[pp]) return false
    }
    return !closedBar || isBarRole(s.role[i]!)
  }

  /** every item's visibility, positions and prefix sums */
  project() {
    const s = this.s
    const n = s.n
    if (this.visible.length < n) this.visible = new Int32Array(Math.max(n, 16))
    let c = 0
    let closedBar = false
    for (let i = 0; i < n; i++) {
      if (!this.shown[i]) continue
      const bar = isBarRole(s.role[i]!)
      const v = this.visibleOne(i, closedBar)
      if (bar) closedBar = this.barHas(i) && !this.openOf(i)
      if (v) this.visible[c++] = i
    }
    this.count = c
    this.prefixFrom(0)
    this.version++
  }

  /** the bar state that applies to item i (the closest bar before it) */
  private barClosedAt(i: number): boolean {
    const bars = this.bars
    let lo = 0
    let hi = bars.n
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (bars.a[mid]! < i) lo = mid + 1
      else hi = mid
    }
    const b = lo > 0 ? bars.a[lo - 1]! : -1
    return b >= 0 && this.barHas(b) && !this.openOf(b)
  }

  /** the open state of one line changed: only its block (or bar) is projected again */
  toggle(i: number, open: boolean) {
    this.open[i] = open ? 1 : 2
    const s = this.s
    if (!this.shown[i]) return
    const bar = isBarRole(s.role[i]!)
    const from = i + 1
    const to = this.end[i]!
    if (to <= from && !bar) {
      this.version++
      return
    }
    // the visible run of the region before and after
    const p0 = this.lowerBound(from)
    const p1 = this.lowerBound(to)
    const fresh = new I32()
    let closedBar = bar ? this.barHas(i) && !this.openOf(i) : this.barClosedAt(i)
    // the toggled line's own `a` (its closed state) is read by its lines
    const pi = this.parent[i]!
    this.a[i] = this.closedParent(i) || (pi >= 0 && this.a[pi] === 1) ? 1 : 0
    for (let k = from; k < to; k++) {
      if (!this.shown[k]) continue
      const isBar = isBarRole(s.role[k]!)
      const v = this.visibleOne(k, closedBar)
      if (isBar) closedBar = this.barHas(k) && !this.openOf(k)
      if (v) fresh.push(k)
    }
    const removed = p1 - p0
    const added = fresh.n
    const count = this.count - removed + added
    if (this.visible.length < count) {
      const v = new Int32Array(Math.max(count, this.visible.length * 2))
      v.set(this.visible.subarray(0, this.count))
      this.visible = v
    }
    this.visible.copyWithin(p0 + added, p1, this.count)
    this.visible.set(fresh.a.subarray(0, added), p0)
    this.count = count
    this.prefixFrom(Math.max(0, p0 - 1))
    this.version++
  }

  /** the first visible position whose item is ≥ i */
  lowerBound(i: number): number {
    let lo = 0
    let hi = this.count
    const v = this.visible
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (v[mid]! < i) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** the visible position of item i, -1 when it is not visible */
  posOf(i: number): number {
    const k = this.lowerBound(i)
    return k < this.count && this.visible[k] === i ? k : -1
  }

  /** heights summed from visible position k on */
  private prefixFrom(k: number) {
    const N = this.count
    if (this.sums.length < N + 1) {
      const b = new Float64Array(Math.max(N + 1, this.sums.length * 2))
      b.set(this.sums)
      this.sums = b
    }
    const v = this.visible
    const h = this.hgt
    const sums = this.sums
    if (k === 0) sums[0] = 0
    for (let q = k; q < N; q++) {
      const hh = h[v[q]!]!
      sums[q + 1] = sums[q]! + (hh > 0 ? hh : EST)
    }
  }

  /** a line's height was measured */
  setHeight(i: number, h: number): boolean {
    if (Math.abs((this.hgt[i] || EST) - h) <= 0.5 && this.hgt[i]) return false
    this.hgt[i] = h
    return true
  }

  /** prefix sums of heights again (after measurements) */
  resum() {
    this.prefixFrom(0)
  }

  /** prefix sums again from visible position k on (heights measured from there) */
  resumFrom(k: number) {
    this.prefixFrom(Math.max(0, Math.min(k, this.count)))
  }

  /** the first visible line whose bottom is below y */
  lineAt(y: number): number {
    const s = this.sums
    let lo = 0
    let hi = this.count
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (s[mid + 1]! <= y) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  // ---- 4: line views ------------------------------------------------------------------------------------------
  private sides(): Side[] {
    return this.o.view === 'docs' ? ['docs'] : this.o.view === 'inline' ? ['inline'] : ['before', 'after']
  }

  private missing(i: number, side: Side) {
    const act = this.s.action[i]
    return (side === 'before' && act === A_ADD) || (side === 'after' && act === A_REMOVE)
  }

  // scratch for the frames of one line
  private fl: Int32Array = new Int32Array(64)
  private fLevel: Int32Array = new Int32Array(64)
  private fAct: Uint8Array = new Uint8Array(64)
  private fDeep: Uint8Array = new Uint8Array(64)
  private fAnc: Int32Array = new Int32Array(64)
  private anc: Int32Array = new Int32Array(64)

  /** the frames of item i on a side into the scratch arrays (outermost first); returns how many */
  private frames(
    i: number,
    side: Side,
    out: { fl: Int32Array; fLevel?: Int32Array; fAct?: Uint8Array; fDeep?: Uint8Array; fAnc?: Int32Array },
  ): number {
    if (this.missing(i, side)) return 0
    const s = this.s
    const p0 = this.parent[i]!
    const detail = s.role[i] === R.detail
    let na = 0
    for (let p = p0; p >= 0; p = this.parent[p]!)
      if (this.isParent(p) && !this.capHost(p) && !(p === p0 && detail)) {
        if (na === this.anc.length) this.grow()
        this.anc[na++] = p
      }
    const shift = s.shift[i]!
    const docs = this.o.view === 'docs'
    let c = 0
    for (let k = 0; k < na; k++) {
      const p = this.anc[na - 1 - k]!
      const pa = s.action[p]!
      const act = !docs && (pa === A_ADD || pa === A_REMOVE) ? pa : 0
      if (side === 'before' && act === A_ADD) continue
      if (side === 'after' && act === A_REMOVE) continue
      const d = s.role[p] === R.caption ? s.depth[p]! - 1 : s.depth[p]!
      out.fl[c] = BASE + d * this.step + this.frameOff - shift
      if (out.fLevel) out.fLevel[c] = d
      if (out.fAct) out.fAct[c] = act
      if (out.fDeep) out.fDeep[c] = k >= 4 ? 1 : 0
      if (out.fAnc) out.fAnc[c] = p
      c++
    }
    return c
  }

  private grow() {
    const g = <T extends Int32Array | Uint8Array>(x: T): T => {
      const y = new (x.constructor as new (n: number) => T)(x.length * 2)
      y.set(x)
      return y
    }
    this.fl = g(this.fl)
    this.fLevel = g(this.fLevel)
    this.fAct = g(this.fAct)
    this.fDeep = g(this.fDeep)
    this.fAnc = g(this.fAnc)
    this.anc = g(this.anc)
    this.nb = g(this.nb)
  }

  private nb: Int32Array = new Int32Array(64)
  /** whether visible line k has a frame at `left` on a side (a section draws none) */
  private hasLeft(k: number, side: Side, left: number): boolean {
    if (k < 0 || k >= this.count) return false
    const j = this.visible[k]!
    if (this.s.role[j] === R.section) return false
    const n = this.frames(j, side, { fl: this.nb })
    for (let f = 0; f < n; f++) if (this.nb[f] === left) return true
    return false
  }

  /** a direct child of a's block for the tree connectors (its innermost frame is a's) */
  private candidate(j: number, a: number) {
    const r = this.s.role[j]
    if (r !== R.field && r !== R.fold) return false
    let p = this.parent[j]!
    while (p >= 0 && !(this.isParent(p) && !this.capHost(p))) p = this.parent[p]!
    return p === a
  }

  /**
   * the visible line of the last direct child of ancestor a's block drawn on a side (-1: none), over all the block's
   * visible lines: a line missing on the side (or anything else that cuts the run of a's frame) and the drawn window do
   * not make an earlier child the last one (cached per block and side until the visible lines change)
   */
  private lastChild(a: number, side: Side): number {
    if (this.runVersion !== this.version) {
      this.runCache.clear()
      this.runVersion = this.version
    }
    const ck = a * 4 + (side === 'after' ? 1 : side === 'before' ? 2 : 0)
    const hit = this.runCache.get(ck)
    if (hit !== undefined) return hit
    const v = this.visible
    let last = -1
    // back from the block's end: each child's block is passed whole (its lines are not a's direct children)
    let p = this.lowerBound(this.end[a]!) - 1
    while (p >= 0) {
      const j = v[p]!
      if (j <= a) break
      if (this.candidate(j, a) && !this.missing(j, side)) {
        last = p
        break
      }
      let x = j
      while (x >= 0 && this.parent[x] !== a) x = this.parent[x]!
      if (x >= 0 && x !== j && this.isParent(x) && !this.capHost(x)) {
        const px = this.posOf(x)
        if (px >= 0 && px < p) {
          p = px
          continue
        }
      }
      p--
    }
    this.runCache.set(ck, last)
    return last
  }

  private frameObjects(k: number, i: number, side: Side): Frame[] {
    const out = { fl: this.fl, fLevel: this.fLevel, fAct: this.fAct, fDeep: this.fDeep, fAnc: this.fAnc }
    const cnt = this.frames(i, side, out)
    if (!cnt) return []
    const fr: Frame[] = []
    for (let f = 0; f < cnt; f++) {
      const x: Frame = { left: this.fl[f]!, level: this.fLevel[f]!, first: false, last: false, deep: this.fDeep[f] === 1 }
      if (this.fAct[f]) x.action = this.fAct[f] === A_ADD ? 'add' : 'remove'
      fr.push(x)
    }
    const anc = Array.from(this.fAnc.subarray(0, cnt))
    const r = this.s.role[i]
    const innermost = fr[cnt - 1]!.left
    const seen = new Set<number>()
    for (let f = 0; f < cnt; f++) {
      const x = fr[f]!
      x.first = !this.hasLeft(k - 1, side, x.left)
      x.last = !this.hasLeft(k + 1, side, x.left)
      // tree style, on the first frame with this left: direct child, last direct child, below it
      if (seen.has(x.left)) continue
      seen.add(x.left)
      const lc = this.lastChild(anc[f]!, side)
      x.elbow = innermost === x.left && (r === R.field || r === R.fold)
      x.end = k === lc
      x.after = lc >= 0 && k > lc
    }
    return fr
  }

  private change(i: number): Change {
    const s = this.s
    const c: Change = { action: ACTIONS[s.action[i]!]! }
    const sev = SEVERITIES[s.severity[i]!]
    if (sev) c.severity = sev
    if (this.has(i, F.inherited)) c.inherited = true
    else if (this.has(i, F.inheritedFalse)) c.inherited = false
    return c
  }

  /** item i's tokens as drawn: switch models for the picks, the Responses heading's name line, the problem counts */
  tokens(i: number): ViewToken[] {
    const raw = this.s.tokens(i)
    const out: ViewToken[] = []
    for (const t of raw) {
      const d = (t as unknown as { desc?: number }).desc
      if (t.kind !== 'switch' || d === undefined) {
        out.push(t)
        continue
      }
      const desc = this.s.desc(d)
      if (desc.t === 'strip') out.push({ kind: 'switch', text: '', switch: this.stripOf(d).model })
      else {
        const m = this.runOf(d)
        out.push({ kind: 'switch', text: '', switch: m.model })
        if (m.tail.length) out.push({ kind: 'break', text: '' }, ...m.tail)
      }
    }
    if (this.o.problemSummary && i === this.counts.title && (this.counts.errors || this.counts.warnings)) {
      const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
      const counts: ViewToken[] = [
        ...(this.counts.errors ? [{ kind: 'errorCount' as const, text: n(this.counts.errors, 'error') }] : []),
        ...(this.counts.warnings ? [{ kind: 'warningCount' as const, text: n(this.counts.warnings, 'warning') }] : []),
      ]
      // a section's bar is made after the counts: a section that carries them reads as its counts only (as today)
      if (this.s.kind[i] === 1 && this.s.role[i] === R.heading && this.has(i, F.bar)) return counts
      return [...out, ...counts]
    }
    return out
  }

  /** the LineView of visible line k */
  viewAt(k: number): LineView {
    const s = this.s
    const view = this.o.view
    const i = this.visible[k]!
    const r = s.role[i]!
    const lineChange = this.change(i)
    const change: Change = view === 'docs' ? { action: 'same' } : lineChange
    const isParent = this.isParent(i)
    const cyc = this.isCycle(i) ? s.cycleOf(i) : undefined
    const fold = r === R.fold && this.has(i, F.foldable)
    // a part whose lines an example replaces still opens and closes (closed, its example is hidden too)
    const expandable = this.expandable(i)
    // a visible fold never shows the unchanged lines (they replace it when it opens)
    const expanded = fold ? false : !cyc && expandable && this.openOf(i)
    const p = this.parent[i]!
    const capOfField = r === R.caption && p >= 0 && s.role[p] === R.field
    const bar = r === R.heading || r === R.part || (r === R.caption && !capOfField) || r === R.operation
    const barHas = this.barHas(i)
    const chevron: ChevronState =
      bar && !(r === R.part && expandable) && !barHas
        ? 'none'
        : r === R.fold
          ? 'space'
          : expandable
            ? expanded
              ? 'open'
              : 'closed'
            : 'space'
    const shift = s.shift[i]!
    const depth = s.depth[i]!
    const alignDetail =
      (r === R.detail || capOfField) && !shift && p >= 0 && s.depth[p] === depth - 1 && (s.role[p] === R.field || s.role[p] === R.part)
    const indent = alignDetail ? BASE + s.depth[p]! * this.step + DETAIL_ALIGN : BASE + depth * this.step - shift
    // a closed heading draws its bar only: the line after its break is part of what it folds
    const tokens = r === R.heading ? headingTokens(this.tokens(i), expandable && !expanded) : this.tokens(i)
    const prev = k > 0 ? this.visible[k - 1]! : -1
    const act = s.action[i]!
    const firstOfRun = !(this.has(i, F.inherited) && prev >= 0 && s.action[prev] === act && (act === A_ADD || act === A_REMOVE))
    const cells: Cell[] = this.sides().map((side) => {
      const missing = this.missing(i, side)
      return {
        indent,
        frames: missing ? [] : this.frameObjects(k, i, side),
        chevron,
        tokens: missing ? [] : sideTokens(tokens, side),
        missing,
      }
    })
    const v: LineView = {
      key: this.keyOf(i),
      role: ROLES[r]!,
      depth,
      change,
      glyph: view === 'docs' ? '' : glyphOf(change),
      hint: view === 'docs' ? '' : hintOf(change),
      firstOfRun,
      expandable,
      expanded,
      title: s.titleOf(i),
      subtitle: s.subtitleOf(i),
      cells,
      parent: isParent,
    }
    if (cyc) v.cycle = cyc
    if (this.has(i, F.example)) {
      v.example = true
      // a comparison draws a section's examples as one block, each example with its status as a whole
      if (view !== 'docs') v.ex = exampleRow(this.exampleLines, k)
    }
    if ((k === 0 && depth === 0 && r === R.field && isParent) || this.has(i, F.entity)) v.root = true
    return v
  }

  /** the visible lines as example blocks read them */
  private get exampleLines(): ExampleLines {
    return {
      count: this.count,
      isExample: (k) => this.isExample(this.visible[k]!),
      isHead: (k) => {
        const t = this.s.tokens(this.visible[k]!)[0]
        return t?.kind === 'detailLabel' && t.text === 'Example'
      },
      depth: (k) => this.s.depth[this.visible[k]!]!,
      action: (k) => ACTIONS[this.s.action[this.visible[k]!]!]!,
    }
  }

  /** visible positions of the lines that start a change (of a type the filters keep) */
  changeStops(): number[] {
    const out: number[] = []
    if (this.o.view === 'docs') return out
    const s = this.s
    const filtering = this.filtering
    let last = 0
    for (let k = 0; k < this.count; k++) {
      const i = this.visible[k]!
      const act = s.action[i]!
      if (act === A_SAME || s.role[i] === R.section) continue
      // the line's type; inherited: its parent's (as the minimap marks it)
      const code = s.severity[i]! || (this.has(i, F.inherited) && last ? last : 6)
      last = code
      const prev = k > 0 ? this.visible[k - 1]! : -1
      if (this.has(i, F.inherited) && prev >= 0 && s.action[prev] === act && (act === A_ADD || act === A_REMOVE)) continue
      // a line kept for a change below it: its own change filtered out is no stop
      if (filtering && !this.keeps(code)) continue
      out.push(k)
    }
    return out
  }

  /**
   * The minimap's marks of the visible lines, bucketed per pixel row of the bar (`out`'s rows stand for `total` px;
   * line k starts at `offset + sums[k]`): its change type code (1 breaking … 6 unclassified; a line inside an added or
   * removed parent without its own takes its parent's), on the before or the after half in a side-by-side view, and its
   * problems. One pass over the typed columns: no line view is built.
   */
  marks(out: MinimapMarks, total: number, offset: number, types: ReadonlySet<number>): void {
    const s = this.s
    const sums = this.sums
    const split = out.split
    const changes = this.o.view !== 'docs'
    let last = 0
    for (let k = 0; k < this.count; k++) {
      const i = this.visible[k]!
      const act = s.action[i]!
      const pr = s.probs[i]!
      if (act === A_SAME && !pr) continue
      const top = offset + sums[k]!
      const h = sums[k + 1]! - sums[k]!
      if (pr) bucket(out.problems, total, top, h, pr & 0xff ? 1 : 2)
      if (act === A_SAME || !changes || s.role[i] === R.section) continue
      const sev = s.severity[i]!
      const code = sev || (this.has(i, F.inherited) && last ? last : 6)
      last = code
      if (!types.has(code)) continue
      if (!split || act !== A_ADD) bucket(out.left, total, top, h, code)
      if (split && act !== A_REMOVE) bucket(out.right, total, top, h, code)
    }
  }

  /**
   * Row k of the preview (src/lines/preview.ts): its kind (a heading or section is a band), indentation, the
   * background of each side (added, removed, changed; side by side, a side without the line), a changed line's
   * severity code (1 breaking … 6 unclassified; `inh` when it has none of its own and takes its parent's, as `marks`
   * does), and, with `tokens`, its tokens as colour codes and text lengths. Read from the typed columns: no line view
   * is built.
   */
  previewLine(k: number, out: PreviewLine, tokens: boolean): void {
    resetLine(out)
    const s = this.s
    const i = this.visible[k]
    if (i === undefined) return
    const r = s.role[i]!
    out.kind = r === R.heading || r === R.section || r === R.part || r === R.operation ? K.head : r === R.fold ? K.fold : K.line
    out.indent = 1 + 2 * Math.max(0, s.depth[i]! - (s.shift[i] ? 1 : 0))
    const view = this.o.view
    const split = view === 'side-by-side'
    const act = s.action[i]!
    if (view !== 'docs' && act !== A_SAME && r !== R.section) {
      const both = act === A_ADD ? BG.add : act === A_REMOVE ? BG.remove : BG.change
      const sev = s.severity[i]!
      out.sev = sev
      out.inh = !sev && this.has(i, F.inherited) ? 1 : 0
      if (!split) out.bg0 = both
      else {
        out.bg0 = act === A_ADD ? BG.missing : both
        out.bg1 = act === A_REMOVE ? BG.missing : both
      }
    }
    if (!tokens) return
    let c0 = 0
    let c1 = 0
    // one token: a mark colours it (added, removed); side by side each side shows its own (as sideTokens)
    const put = (kind: number, mark: number, len: number) => {
      if (view === 'docs' && mark === 2) return
      const color = view !== 'docs' && mark ? (mark === 1 ? C.add : C.remove) : PREVIEW_COLOR[kind]!
      if (!color || len <= 0) return
      if (!split) {
        pushToken(out, 0, c0, len, color)
        c0 += len + 1
        return
      }
      if (mark !== 1 && act !== A_ADD) {
        pushToken(out, 0, c0, len, color)
        c0 += len + 1
      }
      if (mark !== 2 && act !== A_REMOVE) {
        pushToken(out, 1, c1, len, color)
        c1 += len + 1
      }
    }
    const typesLen = (parts: unknown) => {
      let n = 0
      for (const p of (parts as { text: string }[]) ?? []) n += p.text.length + 3
      return Math.max(1, n - 3)
    }
    const o = s.tokOverride.get(s.key[i]!)
    if (o) {
      for (const t of o) {
        const kind = TOKEN_KIND_IX.get(t.kind) ?? 0
        const mark = t.mark === 'add' ? 1 : t.mark === 'remove' ? 2 : 0
        put(
          kind,
          mark,
          kind === SWITCH_KIND ? SWITCH_CHARS : kind === TYPES_KIND ? typesLen((t as { parts?: unknown }).parts) : t.text.length,
        )
      }
    } else {
      for (let j = s.tokStart[i]!; j < s.tokStart[i + 1]!; j++) {
        const kind = s.tKind[j]!
        const tt = s.tText[j]!
        put(
          kind,
          s.tMark[j]!,
          kind === SWITCH_KIND ? SWITCH_CHARS : kind === TYPES_KIND ? typesLen(s.side[tt]) : (s.strings[tt]?.length ?? 0),
        )
      }
    }
    if (!out.n && out.kind === K.head) {
      const title = s.titleOf(i)
      if (title) put(TOKEN_KIND_IX.get('heading')!, 0, title.length)
    }
  }

  /** every visible line's view (tests, a list without a window) */
  all(): LineView[] {
    const out: LineView[] = new Array(this.count)
    for (let k = 0; k < this.count; k++) out[k] = this.viewAt(k)
    return out
  }

  /** open every line that can open but cycles and folds (`streaming`: lines that may still become parents too) */
  expandAll(streaming = false) {
    const s = this.s
    for (let i = 0; i < s.n; i++) {
      const r = s.role[i]!
      if (this.shown[i] && (streaming || this.expandable(i)) && !this.isCycle(i) && r !== R.fold) this.open[i] = 1
    }
    this.newOpen = streaming ? 1 : 0
    this.project()
  }

  /** close every visible line that can close */
  collapseAll(streaming = false) {
    for (let k = 0; k < this.count; k++) {
      const i = this.visible[k]!
      if (this.expandable(i)) this.open[i] = 2
    }
    this.newOpen = streaming ? 2 : 0
    this.project()
  }

  /** a pick changed: what is shown follows */
  pick(key: string, index: number) {
    this.picks.set(key, index)
    this.refresh()
  }

  /** an unchanged run opened (changes) */
  openFold(i: number) {
    this.open[i] = 1
    this.refresh()
  }

  /**
   * Make item i visible: the option and the response that hold it chosen, the fold it is folded in opened, then its
   * closed parents and the closed bar above it opened. Returns the picks it made (switch key → option), so a view
   * keeps them; undefined when the item was visible already.
   */
  expose(i: number): Map<string, number> | undefined {
    const s = this.s
    if (i < 0 || i >= s.n) return undefined
    if (this.posOf(i) >= 0) return undefined
    const picks = new Map<string, number>()
    if (!this.shown[i]) {
      const f = s.flags[i]!
      if (f & F.docOnly) {
        const fi = s.itemOfNum(s.fold[i]!)
        if (fi >= 0) this.open[fi] = 1
      }
      const rs = s.rs[i]!
      if (rs >= 0) {
        const id = this.runIds[(rs >> 16) - 1]
        const d = id !== undefined ? (s.desc(id) as RunDesc) : undefined
        if (d) picks.set(d.key, rs & 0xffff)
      }
      for (let o = s.optStart[i]!; o < s.optStart[i + 1]!; o++) {
        const g = s.optGroup[o]!
        if (this.listedGroups.has(g) || this.chosenOf.get(g) === s.optIndex[o]) continue
        for (let id = 1; id < s.side.length; id++) {
          const d = s.side[id] as StripDesc | null
          if (d && typeof d === 'object' && d.t === 'strip' && d.group === g) {
            picks.set(d.key, s.optIndex[o]!)
            break
          }
        }
      }
      for (const [k, v] of picks) this.picks.set(k, v)
      this.refresh()
    }
    // its closed parents, and the closed bar it is under
    for (let q = this.parent[i]!; q >= 0; q = this.parent[q]!) if (this.closedParent(q)) this.open[q] = 1
    if (!isBarRole(s.role[i]!)) {
      let lo = 0
      let hi = this.bars.n
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (this.bars.a[mid]! < i) lo = mid + 1
        else hi = mid
      }
      const b = lo > 0 ? this.bars.a[lo - 1]! : -1
      if (b >= 0 && this.barHas(b) && !this.openOf(b)) this.open[b] = 1
    }
    this.project()
    return picks
  }

  /** whether the folds of changes show (a key may name a fold) */
  isFoldKey(key: string): boolean {
    const i = this.itemOf(key)
    return i >= 0 && this.s.role[i] === R.fold
  }
}

void KIND_FOLD
