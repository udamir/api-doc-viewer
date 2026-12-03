/**
 * The structure step of the line layout (docs/architecture/05 §5.3), chunk
 * by chunk and independent of the reader's picks and folds. It runs where the lines are built (the worker; on the page
 * for `Line[]` input) and emits the items a view draws as store chunks (src/lines/store/store.ts).
 *
 * The passes are today's (`layout()` in ../layout.ts stays the reference of the tests): responses, requests, choices,
 * type segments, badges, descriptions first, compact, roles, operation shift. What differs:
 *
 * - Nothing depends on picks or folds. Every response group's members, every option's lines and, in changes, both a
 *   fold line and the unchanged lines it stands for are kept, each marked with its segment (response run and group,
 *   option memberships, fold). The page shows the ones the picks and folds select, builds the switches from their
 *   descriptors (side tables) and the blocks over the items shown (src/lines/store/projection.ts).
 * - A pass that carries state from line to line (the badge host, the operation block) starts a segment with its
 *   parent segment's state, as today's pass does in a view where only that segment is shown; a run of details ends at
 *   a segment's edge; the owner search of a strip skips the other response groups, as today's does after the responses
 *   pass hid them, and sees the other options' lines, as today's does before the choices pass hides them.
 * - Lines arrive in chunks. A pass that looks ahead decides with what has arrived and corrects an item sent before when
 *   a later line changes the decision: a patch (a switch descriptor's fixed options, an owner's tokens, a flag), an
 *   insertion before items sent (a node's detail lines that come after its children, the Request heading, an option's
 *   caption), or a hold (a fold and the detail lines at the end of a chunk wait for the next line). Chunk by chunk, the
 *   store equals the store of one push of every line, at any cut (test/unit/lines/structure.test.ts).
 *
 * Keys: `L<n>` with n the line's production index (or the key given with it: lines a part opened on demand inserts take
 * keys from 2^30 up); derived items: `request`, `L<n>:rh` (a response's line in the options list), `L<n>:o<k>` (an
 * option's caption in the options list).
 */
import { STATUS_RE } from '../status'
import * as P from '../passes'
import type { Line, LineRole, Severity, SwitchOption, ViewToken } from '../model'
import {
  ACTION_IX,
  LINE_KIND_IX,
  ROLE_IX,
  SEVERITY_IX,
  SWITCH_KIND,
  SideTable,
  StringTable,
  type TokenColumns,
  ix,
  tokenColumns,
  toWire,
  writeToken,
  type WireColumns,
} from './columns'

// ---- variant, facts, descriptors ------------------------------------------------------------------------------------

/** what changes which lines exist or how the passes read them (one structure per variant) */
export interface Variant {
  /** documentation: removed lines and folds are not drawn */
  docs: boolean
  /** descriptions, examples, docs links, extensions (false: only rules) */
  annotations: boolean
  /** example lines in the lines (false: a panel shows them) */
  examples: boolean
  /** every option listed under its caption (true) or one at a time behind a switch */
  optionsList: boolean
}

export const variantKey = (v: Variant): string =>
  (v.docs ? 'd' : 'c') + (v.annotations ? 'a' : '-') + (v.examples ? 'e' : '-') + (v.optionsList ? 'l' : '-')

/** facts of the whole entry known before its lines exist (from its rows): they spare a later correction */
export interface StructureFacts {
  /** the entry has response sections (the Request heading is placed before they arrive) */
  responses?: boolean
  /** the first response run's groups: changed (in changes the first changed one is shown first), removed */
  responseGroups?: { changed: boolean; removed: boolean }[]
}

/** an option strip's switch: its options as the strip line gives them, the ones without lines of their own (fixed) */
export interface StripDesc {
  t: 'strip'
  key: string
  /** the strip's group (its options' lines name it); absent for a line of choice chips */
  group?: number
  base: SwitchOption[]
  /** per option: no lines of its own and the strip is not bare (shown, not selectable); empty without a group */
  fixed: boolean[]
  /** options list: every option is listed under its caption (a fixed switch on the owner) */
  listed: boolean
}

/** a run of responses: the switch on the Responses heading and the name line of the chosen response */
export interface RunDesc {
  t: 'run'
  key: string
  /** options list: every response under its own line, a fixed switch */
  list: boolean
  groups: { label: string; title: string; subtitle: string; action: 'same' | 'add' | 'remove'; changes: number; severity?: Severity }[]
  /** every group has arrived (while streaming, `hint` is the group shown first) */
  done: boolean
  hint?: number
}

export type SwitchDesc = StripDesc | RunDesc

/** store flag bits of an item */
export const F = {
  inherited: 1,
  inheritedFalse: 2,
  closed: 4,
  example: 8,
  entity: 16,
  /** a fold with unchanged lines after it (it opens) */
  foldable: 32,
  /** an unchanged line a fold stands for (changes: shown when its fold opens) */
  docOnly: 64,
  /** hidden by a later chunk (a guess that did not hold) */
  hidden: 128,
  /** a section drawn as a bar by the roles pass (its kind, name and note as tokens) */
  bar: 256,
} as const

/** one chunk of a store: new items (appended, or at their positions), patches of items sent before, table deltas */
export interface StoreChunk {
  /** items in the store before this chunk */
  base: number
  /** new items: count, and their positions in the store after the chunk (absent: appended at the end, in order) */
  n: number
  at?: Int32Array
  columns: WireColumns
  /** items sent before whose columns or tokens changed: their positions after the chunk, then their rows */
  patched: number
  patchAt?: Int32Array
  patchColumns?: WireColumns
  strings: string[]
  side: unknown[]
  /** side-table entries replaced (switch descriptors that changed) */
  sideSet: [number, unknown][]
  /** production lines received so far */
  lines: number
  done: boolean
}

/** the buffers of a chunk, for a transfer list */
export const chunkBuffers = (c: StoreChunk): ArrayBuffer[] => [
  ...Object.values(c.columns).map((x) => x.buffer),
  ...Object.values(c.patchColumns ?? {}).map((x) => x.buffer),
  ...(c.at ? [c.at.buffer as ArrayBuffer] : []),
  ...(c.patchAt ? [c.patchAt.buffer as ArrayBuffer] : []),
]

// ---- items ---------------------------------------------------------------------------------------------------------

interface Item {
  key: string
  /** the key column: ≥ 0 the production key, < 0 a string of the table */
  num: number
  line: Line
  role: LineRole
  depth: number
  /** tokens through the passes before type segments and badges (switches go in here) */
  raw: ViewToken[]
  title?: string
  subtitle?: string
  /** not drawn: a strip, a response section, a response of documentation that was removed, merged badges */
  hidden: boolean
  /** compact: merged into this host (hidden only after the choices and descriptions passes) */
  mergedInto?: Item
  shift: number
  /** compact: badges of the lines merged into this one */
  merged?: ViewToken[]
  /** compact: the badge host after this item; the operation block after this item */
  hostAfter?: Item
  opAfter: boolean
  /** segment context (pass state starts per segment) */
  cx: number
  /** response run << 16 | group, -1 none */
  rs: number
  /** docOnly: the fold's key number; -1 none */
  fold: number
  foldable: boolean
  /** an option's caption (placed after the owner search of today's pass: never an owner) */
  cap?: boolean
  /** store index (-1: not in the store), sent (in a chunk, or decided not to be), in the store */
  si: number
  sent: boolean
  inStore?: boolean
  /** errors | warnings << 8 of the line (documentation: removed words are not counted) */
  probs: number
}

const MEDIA_RE = /^[\w.+-]+\/[\w.*+-]+/
/** hidden as of the choices and descriptions passes (badges merge after them) */
const early = (y: Item) => y.hidden && !y.mergedInto

/** segment contexts: interned paths (`r<run>:<group>`, `o<group>:<option>`, `f<fold>`), each with its parent */
class Contexts {
  private ids = new Map<string, number>([['', 0]])
  readonly parent: number[] = [-1]
  readonly path: string[] = ['']
  id(path: string): number {
    let i = this.ids.get(path)
    if (i === undefined) {
      const at = path.lastIndexOf('|')
      const p = this.id(at < 0 ? '' : path.slice(0, at))
      i = this.path.length
      this.parent.push(p)
      this.path.push(path)
      this.ids.set(path, i)
    }
    return i
  }
  isAncestor(a: number, b: number): boolean {
    for (let x = b; x >= 0; x = this.parent[x]!) if (x === a) return true
    return false
  }
}

/** state carried from line to line, kept per segment: a segment starts with its parent's state */
class CtxState<T> {
  private states = new Map<number, T>()
  private last = 0
  /** a fold's lines start with the state before the fold line (in a view where they show, it is not there) */
  readonly start = new Map<number, T>()
  constructor(
    private cx: Contexts,
    private init: T,
  ) {}
  get(c: number): T {
    if (c !== this.last && !this.cx.isAncestor(c, this.last)) {
      // entering a segment: the state of the nearest segment around it that has one
      let v = this.init
      for (let p = c; p >= 0; p = this.cx.parent[p]!) {
        if (p !== c && this.states.has(p)) {
          v = this.states.get(p)!
          break
        }
        if (this.start.has(p)) {
          v = this.start.get(p)!
          break
        }
      }
      this.states.set(c, v)
    }
    this.last = c
    return this.states.has(c) ? this.states.get(c)! : this.init
  }
  set(c: number, v: T) {
    this.states.set(c, v)
    this.last = c
  }
}

interface Run {
  id: number
  head: Item
  desc: RunDesc
  side: number
  /** the group of the items that follow */
  gi: number
}

interface Strip {
  x: Item
  g?: number
  desc: StripDesc
  side: number
  host?: Item
  /** options with lines of their own (among the lines received) */
  has: Set<number>
  bare: boolean
  /** options list: the options whose caption is not placed yet, the last caption placed, options taken as empty */
  captions?: { pending: number[]; last: Item | undefined; empty: Set<number> }
}

// ---- the builder ------------------------------------------------------------------------------------------------

export class StructureBuilder {
  private items: Item[] = []
  private cx = new Contexts()
  private strings = new StringTable()
  private side = new SideTable()
  private sentStrings = 1
  private sentSide = 1
  private sideDirty = new Set<number>()
  private dirty = new Set<Item>()
  /** production lines received, items in the store */
  lines = 0
  private stored = 0
  /** items[0, sentEnd) were sent; an item placed before sentEnd is an insertion */
  private sentEnd = 0
  private insertedBefore = Number.POSITIVE_INFINITY
  private held: { line: Line; key: number }[] = []
  private done = false
  // carried pass state
  private run: Run | undefined
  private runs = 0
  private pendingRh: { x: Item; g: RunDesc['groups'][number] } | undefined
  private inReq = false
  private firstReq: Item | undefined
  private reqHeading: Item | undefined
  private reqDecided = false
  private sawResponse = false
  private strips = new Map<number, Strip>()
  private bareWait: Strip[] = []
  private revealing: Item | undefined
  /** a fold's path (for its lines' contexts) and the number of option memberships of the fold line */
  private foldPath = new Map<number, { path: string; opts: number }>()
  private compactState: CtxState<Item | undefined>
  private opState: CtxState<boolean>
  /** where a structure that does not depend on picks and folds cannot agree with today's layout (tests read it) */
  readonly divergences: string[] = []

  constructor(
    readonly variant: Variant,
    readonly facts: StructureFacts = {},
  ) {
    this.compactState = new CtxState<Item | undefined>(this.cx, undefined)
    this.opState = new CtxState<boolean>(this.cx, false)
  }

  /** the next lines of the entry, in production order (`keys`: their key numbers; default: their production index) */
  push(chunk: readonly Line[], done: boolean, keys?: readonly number[]): StoreChunk {
    if (this.done) throw new Error('structure: pushed after the last chunk')
    const lines: { line: Line; key: number }[] = this.held
    this.held = []
    for (let k = 0; k < chunk.length; k++) lines.push({ line: chunk[k]!, key: keys ? keys[k]! : this.lines + k })
    this.lines += chunk.length
    this.done = done
    // a fold decides with the line after it, a run of details is sorted as a whole: the ones at the end wait
    if (!done) {
      let end = lines.length
      while (end > 0) {
        const l = lines[end - 1]!.line
        if (l.kind === 'fold' || (l.kind === 'line' && P.roleOf(l) === 'detail')) end--
        else break
      }
      this.held = lines.splice(end)
    }
    const from = this.items.length
    this.add(lines)
    if (done) this.finish()
    const start = Math.min(from, this.insertedBefore)
    this.order(start)
    this.carry(Math.min(start, this.insertedBefore))
    return this.encode()
  }

  private touch(x: Item) {
    if (x.sent) this.dirty.add(x)
  }

  // ---- items: the view's filter, folds, then the passes that read only what came before -------------------------
  private add(lines: { line: Line; key: number }[]) {
    const v = this.variant
    const keep = (l: Line) =>
      !(v.annotations === false ? l.example || (l.kind === 'line' && P.isAnnotation(l)) : v.examples === false && l.example)
    const shown = lines.filter((x) => keep(x.line))
    for (let i = 0; i < shown.length; i++) {
      const { line, key } = shown[i]!
      if (v.docs) {
        if (line.kind === 'fold' || line.change.action === 'remove') continue
        this.place(this.item(line, key))
        continue
      }
      if (line.kind === 'fold') {
        const x = this.item(line, key)
        x.foldable = !!shown[i + 1]?.line.docOnly
        this.revealing = x.foldable ? x : undefined
        this.place(x)
        continue
      }
      if (line.docOnly) {
        // the unchanged lines right after a fold stand for it; others are never drawn in changes
        if (!this.revealing) continue
        const x = this.item(line, key)
        x.fold = this.revealing.num
        this.place(x)
        continue
      }
      this.revealing = undefined
      this.place(this.item(line, key))
    }
  }

  private item(line: Line, key: number): Item {
    let probs = 0
    if (line.kind === 'line') {
      let e = 0
      let w = 0
      for (const t of line.tokens) {
        if (this.variant.docs && t.mark === 'remove') continue
        if (t.kind === 'error') e++
        else if (t.kind === 'warning') w++
      }
      probs = Math.min(e, 255) | (Math.min(w, 255) << 8)
    }
    return {
      key: 'L' + key,
      num: key,
      line,
      role: P.roleOf(line),
      depth: line.depth,
      raw: line.kind === 'fold' ? [{ kind: 'text', text: (line.folded ?? '') + ' unchanged' }] : (line.tokens as ViewToken[]),
      title: line.title,
      subtitle: line.subtitle,
      hidden: false,
      shift: 0,
      opAfter: false,
      cx: 0,
      rs: -1,
      fold: -1,
      foldable: false,
      si: -1,
      sent: false,
      probs,
    }
  }

  private derived(key: string, action: 'same' | 'add' | 'remove', role: LineRole, depth: number, tokens: ViewToken[]): Item {
    const it = this.item({ kind: 'line', depth, change: { action }, tokens: [] }, 0)
    it.key = key
    it.num = -this.strings.id(key)
    it.role = role
    it.raw = tokens
    return it
  }

  /** an item arrives: its segment, then today's passes in their order, each reading only what came before */
  private place(x: Item) {
    this.responses(x)
    this.context(x)
    this.items.push(x)
    this.requests(x)
    this.bareCheck(x)
    this.choices(x)
    this.optionLine(x)
  }

  /** the segment of an item: its response group, its options, its fold */
  private context(x: Item) {
    const opts = x.line.opts ?? []
    let path = x.rs >= 0 ? 'r' + (x.rs >> 16) + ':' + (x.rs & 0xffff) : ''
    let from = 0
    if (x.fold >= 0) {
      const f = this.foldPath.get(x.fold)
      if (f) {
        path = f.path
        from = f.opts
      }
    }
    for (let k = from; k < opts.length; k++) path += (path ? '|' : '') + 'o' + opts[k]![0] + ':' + opts[k]![1]
    x.cx = path ? this.cx.id(path) : 0
    if (x.line.kind === 'fold' && x.foldable) {
      const base = this.cx.path[x.cx]!
      this.foldPath.set(x.num, { path: (base ? base + '|' : '') + 'f' + x.num, opts: opts.length })
    }
  }

  // ---- responses: one heading with a switch; every group kept, its members marked -------------------------------
  private responses(x: Item) {
    const l = x.line
    if (l.kind === 'section' && !l.response) {
      if (this.run) this.endRun()
      return
    }
    if (l.kind === 'section') {
      this.sawResponse = true
      const action = l.change.action === 'add' ? 'add' : l.change.action === 'remove' ? 'remove' : 'same'
      const code = (l.title!.match(STATUS_RE) ?? [l.title!])[0]
      const g: RunDesc['groups'][number] = { label: code, title: l.title ?? '', subtitle: l.subtitle ?? '', action, changes: 0 }
      const list = this.variant.optionsList
      if (!this.run) {
        const id = ++this.runs
        const desc: RunDesc = { t: 'run', key: 'rs:' + x.key, list, groups: [g], done: false }
        if (id === 1 && this.facts.responseGroups) desc.hint = this.hint(this.facts.responseGroups)
        const side = this.side.add(desc)
        this.run = { id, head: x, desc, side, gi: 0 }
        x.role = 'heading'
        x.depth = 0
        x.raw = [{ kind: 'heading', text: 'Responses' }, switchToken(side)]
      } else {
        this.run.gi = this.run.desc.groups.length
        this.run.desc.groups.push(g)
        this.sideDirty.add(this.run.side)
        x.hidden = true
      }
      // options list: each response under its own line (code, name, description), right after its section
      if (list && !(this.variant.docs && action === 'remove')) this.pendingRh = { x, g }
      this.reqCheck()
      return
    }
    const run = this.run
    if (!run) return
    const g = run.desc.groups[run.gi]!
    if (l.change.action !== 'same' && l.change.severity) {
      g.changes++
      g.severity = P.worse(g.severity, l.change.severity)
      this.sideDirty.add(run.side)
    }
    if (run.desc.list) {
      // the options list shows every response a reader can get (documentation: not the removed ones)
      if (this.variant.docs && g.action === 'remove') x.hidden = true
    } else x.rs = (run.id << 16) | run.gi
    const f = l.tokens[0]
    if (l.kind === 'line' && x.depth === 0 && f && (f.kind === 'type' || f.kind === 'detailLabel') && P.RESPONSE_PARTS.has(f.text)) {
      x.role = 'part'
      x.raw = x.raw.map((t, i) => (i === 0 ? { kind: 'heading', text: f.text } : t))
    }
  }

  private hint(groups: { changed: boolean; removed: boolean }[]): number {
    const docs = this.variant.docs
    const usable = (i: number) => !(docs && groups[i]!.removed)
    const first = docs ? groups.findIndex((_g, i) => usable(i)) : groups.findIndex((g) => g.changed)
    return first >= 0 ? first : groups.findIndex((_g, i) => usable(i))
  }

  private endRun() {
    const r = this.run!
    r.desc.done = true
    delete r.desc.hint
    this.sideDirty.add(r.side)
    this.run = undefined
  }

  /** the options list's line of a response, right after its section (before the next item) */
  private placeRh() {
    const p = this.pendingRh
    if (!p) return
    this.pendingRh = undefined
    const { x, g } = p
    const name = g.title.slice(g.label.length).trim()
    const sub = P.afterName(name, g.subtitle)
    const mark = g.action === 'add' ? { mark: 'add' as const } : g.action === 'remove' ? { mark: 'remove' as const } : {}
    const rh = this.derived(x.key + ':rh', g.action, 'detail', 0, [
      { kind: 'status', text: g.label, ...mark },
      ...(name ? [{ kind: 'responseName' as const, text: name }] : []),
      ...(sub ? [{ kind: 'note' as const, text: sub }] : []),
    ])
    rh.cx = x.cx
    this.items.push(rh)
    this.bareCheck(rh)
  }

  // ---- requests: request sections become parts, their lines one level in; the Request heading -----------------
  private requests(x: Item) {
    if (this.pendingRh && x !== this.pendingRh.x) {
      const at = this.items.pop()!
      this.placeRh()
      this.items.push(at)
    }
    const l = x.line
    if (l.kind === 'section') {
      this.inReq = false
      if (l.response || x.hidden || !P.REQUEST_PARTS[l.title ?? '']) return
      const sub = String(l.subtitle ?? '')
        .split(' · ')
        .filter((s) => s && !/^\d+ parameters?$/.test(s))
      x.role = 'part'
      x.raw = [
        { kind: 'heading', text: P.REQUEST_PARTS[l.title!]! },
        ...sub
          .filter((s) => s !== 'required')
          .map((s): ViewToken => (/^[\w.+-]+\/[\w.*+-]+$/.test(s) ? { kind: 'code', text: s } : { kind: 'note', text: s })),
        ...(sub.includes('required') ? [{ kind: 'requiredText' as const, text: 'required' }] : []),
      ]
      this.inReq = true
      if (!this.firstReq) {
        this.firstReq = x
        this.reqCheck()
      }
      return
    }
    if (this.inReq) x.depth += 1
  }

  /** the Request heading goes before the first request section when the entry has responses */
  private reqCheck() {
    const first = this.firstReq
    if (!first) return
    const want = this.sawResponse || (!this.done && !this.reqDecided && !!this.facts.responses)
    this.reqDecided = true
    if (want && !this.reqHeading) {
      const h = this.derived('request', 'same', 'heading', 0, [{ kind: 'heading', text: 'Request' }])
      h.cx = first.cx
      this.insert(this.items.lastIndexOf(first), h)
      this.reqHeading = h
    } else if (want && this.reqHeading?.hidden) {
      this.reqHeading.hidden = false
      this.touch(this.reqHeading)
    } else if (!want && this.reqHeading && !this.reqHeading.hidden) {
      if (!this.reqHeading.sent) {
        // not sent: it goes (placed again if a response comes after all)
        this.items.splice(this.items.lastIndexOf(this.reqHeading), 1)
        this.reqHeading = undefined
        return
      }
      this.reqHeading.hidden = true
      this.touch(this.reqHeading)
    }
  }

  /** insert an item at an index of `items` (an insertion before items sent is recorded) */
  private insert(at: number, x: Item) {
    this.items.splice(at, 0, x)
    if (at < this.sentEnd) {
      this.sentEnd++
      this.insertedBefore = Math.min(this.insertedBefore, at)
    }
  }

  // ---- choices: a switch on the owner's line; every option kept --------------------------------------------------
  /** whether item y is in today's item list of a view that draws x: other folds' lines and x's own fold line are not */
  private existsFor(y: Item, x: Item, captions = false): boolean {
    if (y.cap && !captions) return false
    if (y.fold >= 0 && y.fold !== x.fold) return false
    if (x.fold >= 0 && y.num === x.fold && y.line.kind === 'fold') return false
    return true
  }

  /** whether z is in today's item list, not hidden, in a view that draws y: not a sibling segment of y's */
  private withY(z: Item, y: Item): boolean {
    if (!this.existsFor(z, y, true)) return false
    if (z.cx === y.cx) return true
    return this.cx.isAncestor(z.cx, y.cx) || this.cx.isAncestor(y.cx, z.cx)
  }

  /** hidden in today's item list when x is drawn (strips, response sections, the other response groups) */
  private hiddenFor(y: Item, x: Item): boolean {
    return early(y) || (y.rs >= 0 && y.rs !== x.rs)
  }

  /** the line after a strip says whether it is bare (its options all selectable) */
  private bareCheck(x: Item) {
    if (!this.bareWait.length) return
    const rest: Strip[] = []
    for (const st of this.bareWait) {
      if (st.x === x || !this.existsFor(x, st.x) || this.hiddenFor(x, st.x)) {
        rest.push(st)
        continue
      }
      st.bare = !x.line.opts && x.depth >= st.x.depth && x.line.kind === 'line'
      this.refix(st)
    }
    this.bareWait = rest
  }

  /** a strip's fixed options from the lines that arrived */
  private refix(st: Strip) {
    if (st.g === undefined) return
    const fixed = st.desc.base.map((o) => !st.bare && !st.has.has(o.index))
    if (fixed.some((f, i) => f !== st.desc.fixed[i])) {
      st.desc.fixed = fixed
      this.sideDirty.add(st.side)
    }
  }

  private choices(x: Item) {
    if (x.hidden) return
    let options: SwitchOption[] | undefined
    if (x.line.kind === 'choices') {
      options = (x.line.choices ?? []).map((o, index) => ({
        label: o.label,
        full: o.label,
        selected: !!o.selected,
        action: o.mark === 'add' ? 'add' : o.mark === 'remove' ? 'remove' : 'same',
        changes: o.changes ?? 0,
        severity: o.severity,
        index,
      }))
    } else if (P.isChoiceLine(x.line)) {
      options = x.line.tokens.map((t, index) => ({
        label: t.text,
        full: t.text,
        selected: t.kind === 'choiceOn',
        action: t.mark === 'add' ? 'add' : t.mark === 'remove' ? 'remove' : 'same',
        changes: 0,
        index,
      }))
    }
    if (!options) return
    const g = x.line.group
    const desc: StripDesc = { t: 'strip', key: 'ch:' + x.key, base: options, fixed: [], listed: false }
    if (g !== undefined) desc.group = g
    const st: Strip = { x, g, desc, side: this.side.add(desc), has: new Set(), bare: false }
    if (g !== undefined) {
      desc.fixed = options.map(() => true)
      this.strips.set(g, st)
      this.bareWait.push(st)
    }
    // the owner: the closest line above with a smaller depth, or the line right above at the same depth when it is a
    // field (as in today's pass: other response groups hidden, other options' lines not yet)
    const items = this.items
    let host: Item | undefined
    let first = true
    for (let i = items.length - 2; i >= 0; i--) {
      const y = items[i]!
      if (!this.existsFor(y, x)) continue
      const imm = first
      first = false
      if (this.hiddenFor(y, x)) continue
      if (y.line.kind === 'section' || y.role === 'heading' || y.role === 'part') {
        host = y
        break
      }
      if (y.depth < x.depth || (imm && y.depth === x.depth && y.role !== 'detail')) {
        host = y
        break
      }
      if (y.line.kind !== 'line') break
    }
    st.host = host
    if (host && x.rs >= 0 && host.rs !== x.rs) this.divergences.push(`strip ${x.key}: its owner ${host.key} is outside its response`)
    if (host && x.fold >= 0 && host.fold !== x.fold) this.divergences.push(`strip ${x.key}: its owner ${host.key} is outside its fold`)
    if (host?.mergedInto) this.divergences.push(`strip ${x.key}: its owner ${host.key} had its badges merged`)
    if (!host) {
      x.line = { ...x.line, kind: 'line' }
      x.role = 'field'
      x.raw = [switchToken(st.side)]
      return
    }
    this.giveSwitch(host, st)
    x.hidden = true
  }

  private giveSwitch(host: Item, st: Strip) {
    const sw = switchToken(st.side)
    if (host.line.kind === 'section' && host.role === 'section') {
      host.role = 'heading'
      host.raw = [{ kind: 'heading', text: host.line.title ?? '' }, sw]
    } else if (host.role === 'part' || host.role === 'heading') {
      // several media types read like a oneOf: "one of" then the switch, before any right-hand badge
      const o = st.desc.base
      const media = o.length > 1 && o.every((x) => MEDIA_RE.test(x.label))
      const at = host.raw.findIndex((t) => t.kind === 'requiredText')
      const add: ViewToken[] = media ? [{ kind: 'type', text: 'one of' }, sw] : [sw]
      host.raw = at >= 0 ? [...host.raw.slice(0, at), ...add, ...host.raw.slice(at)] : [...host.raw, ...add]
    } else host.raw = P.insertAfterWords(host.raw, sw)
    this.touch(host)
  }

  /** a line of an option: its strip learns the option has lines (fixed options; options list: listed, captions) */
  private optionLine(x: Item) {
    const opts = x.line.opts
    if (!opts) return
    for (const [g, i] of opts) {
      const st = this.strips.get(g)
      if (!st) continue
      if (!st.has.has(i)) {
        st.has.add(i)
        this.refix(st)
        if (st.captions?.empty.has(i)) this.divergences.push(`caption ${st.x.key}:o${i}: its lines came after a later option's`)
      }
      if (this.variant.optionsList && !st.desc.listed) this.list(st)
      if (st.captions?.pending.includes(i)) this.caption(st, x, i)
    }
  }

  /** options list: a strip whose options have lines lists them under captions */
  private list(st: Strip) {
    if (st.g === undefined || st.desc.listed) return
    st.desc.listed = true
    this.sideDirty.add(st.side)
    // no owner: the strip line goes
    if (!st.host && !st.x.hidden) {
      st.x.hidden = true
      this.touch(st.x)
    }
    st.captions = { pending: st.desc.base.map((o) => o.index), last: undefined, empty: new Set() }
  }

  /**
   * Options list: an option's caption goes before its first line; an option without lines of its own gets its caption
   * right after the caption before it (as today's pass places them).
   */
  private caption(st: Strip, x: Item, opt: number) {
    const c = st.captions!
    for (const o of c.pending.filter((o) => o < opt)) this.emptyCaption(st, o)
    c.pending = c.pending.filter((o) => o > opt)
    const cap = this.captionItem(st, opt)
    this.insert(this.items.lastIndexOf(x), cap)
    c.last = cap
  }

  private emptyCaption(st: Strip, o: number) {
    const c = st.captions!
    c.empty.add(o)
    const idx = c.last ? this.items.lastIndexOf(c.last) + 1 : this.items.lastIndexOf(st.x) + 1
    const cap = this.captionItem(st, o)
    this.insert(idx, cap)
    c.last = cap
  }

  private captionItem(st: Strip, index: number): Item {
    const o = st.desc.base[index]!
    const mark = o.action === 'add' ? { mark: 'add' as const } : o.action === 'remove' ? { mark: 'remove' as const } : {}
    const cap = this.derived(st.x.key + ':o' + index, o.action, 'caption', st.x.depth, [
      { kind: 'label', text: o.label, ...mark },
      ...(o.changes ? [{ kind: 'note' as const, text: '● ' + o.changes }] : []),
    ])
    cap.cx = st.x.cx
    cap.cap = true
    // a strip among a fold's unchanged lines: its captions are drawn with them
    cap.fold = st.x.fold
    return cap
  }

  /** the last chunk: what waited for a next line is decided */
  private finish() {
    if (this.run) this.endRun()
    this.placeRh()
    for (const st of this.bareWait) {
      st.bare = false
      this.refix(st)
    }
    this.bareWait = []
    for (const st of this.strips.values()) {
      const c = st.captions
      if (!c) continue
      for (const o of c.pending) this.emptyCaption(st, o)
      c.pending = []
    }
    this.reqCheck()
  }

  // ---- descriptions first: a node's late detail lines up to its leading details; runs of details sorted ----------
  private order(start: number) {
    const items = this.items
    // late details: a detail line with a label, one level under a field or part, after the node's children, goes up
    // to the end of the node's leading details. Read as today's pass reads it where y is drawn: other response groups
    // and other options of y's strips are not there, the options below y's segment are (one of them is drawn).
    for (let k = start; k < items.length; k++) {
      const y = items[k]!
      if (y.sent || early(y) || y.role !== 'detail' || y.raw[0]?.kind !== 'detailLabel' || y.depth < 1) continue
      let o = -1
      let between = false
      for (let i = k - 1; i >= 0; i--) {
        const z = items[i]!
        if (early(z) || !this.withY(z, y)) continue
        if (z.line.kind === 'section' || z.depth <= y.depth - 1) {
          if (z.depth === y.depth - 1 && z.line.kind === 'line' && (z.role === 'field' || z.role === 'part')) o = i
          break
        }
        if (!(z.role === 'detail' && z.depth === y.depth)) between = true
      }
      if (o < 0 || !between) continue
      let lead = o + 1
      while (
        lead < k &&
        (early(items[lead]!) ||
          !this.existsFor(items[lead]!, y, true) ||
          (items[lead]!.role === 'detail' && items[lead]!.depth === y.depth))
      )
        lead++
      if (lead >= k) continue
      items.splice(k, 1)
      this.insert(lead, y)
    }
    // runs: consecutive details at one depth in one segment, sorted (Summary, descriptions, the rest); items sent
    // keep their order (they were sorted), new ones go in by rank
    const rank = (x: Item) => {
      const f = x.raw[0]
      if (f?.kind === 'detailLabel' && f.text === 'Summary') return 0
      return f?.kind === 'description' ? 1 : 2
    }
    const inRun = (y: Item, x: Item) => !early(y) && y.role === 'detail' && y.depth === x.depth && y.cx === x.cx
    for (let i = start; i < items.length;) {
      const x = items[i]!
      if (x.sent || early(x) || x.role !== 'detail') {
        i++
        continue
      }
      let s = i
      while (s > 0 && inRun(items[s - 1]!, x)) s--
      let j = i
      while (j < items.length && inRun(items[j]!, x)) j++
      if (j - s > 1) {
        const run = items.slice(s, j)
        const sorted = run
          .map((y, k) => ({ y, k }))
          .sort((a, b) => rank(a.y) - rank(b.y) || a.k - b.k)
          .map((e) => e.y)
        for (let q = 0; q < sorted.length; q++) {
          if (sorted[q] === run[q]) continue
          items[s + q] = sorted[q]!
          if (s + q < this.sentEnd) this.insertedBefore = Math.min(this.insertedBefore, s + q)
        }
      }
      i = j
    }
  }

  // ---- compact, operation shift: state carried in item order, per segment -----------------------------------------
  private carry(start: number) {
    const items = this.items
    for (let k = start; k < items.length; k++) {
      const x = items[k]!
      if (x.sent) {
        // an item sent before an insertion: its state stands, read by the new items after it
        if (!x.hidden) {
          this.compactState.set(x.cx, x.hostAfter)
          this.opState.set(x.cx, x.opAfter)
        }
        continue
      }
      if (x.hidden) continue
      if (x.line.kind === 'fold' && x.foldable) {
        // a fold's lines start with the state before the fold line (where they are shown, it is not)
        const block = this.cx.id(this.foldPath.get(x.num)!.path)
        this.compactState.start.set(block, this.compactState.get(x.cx))
        this.opState.start.set(block, this.opState.get(x.cx))
      }
      this.compact(x)
      if (!x.hidden) this.shiftOf(x)
    }
  }

  /** an item's tokens after type segments, badges and the compact rules of its own line */
  private ownTokens(x: Item): ViewToken[] {
    let t = x.line.kind === 'line' ? P.badges(P.typeSegments(x.raw)) : x.raw
    if (x.role === 'detail' && t[0]?.kind === 'detailLabel') {
      const f = t[0]
      if (P.PLAIN_LABELS.has(f.text)) t = t.slice(1)
      else {
        const words = P.BADGE_LABELS[f.text]
        if (words)
          t = t
            .slice(1)
            .flatMap((u) =>
              u.kind === 'switch' ? [u] : words(u).map((w): ViewToken => ({ kind: 'badge', text: w, ...(u.mark ? { mark: u.mark } : {}) })),
            )
      }
    }
    return t
  }

  private compact(x: Item) {
    const plain = (y: Item) => this.variant.docs || y.line.change.action === 'same'
    const t = this.ownTokens(x)
    const badge = x.role === 'detail' && t.length > 0 && t.every((u) => u.kind === 'badge')
    const host = this.compactState.get(x.cx)
    if (host && badge && x.depth === host.depth && plain(x)) {
      host.merged = [...(host.merged ?? []), ...t]
      this.touch(host)
      x.hidden = true
      x.mergedInto = host
      x.hostAfter = host
      return
    }
    x.hostAfter = badge && plain(x) ? x : undefined
    this.compactState.set(x.cx, x.hostAfter)
  }

  private shiftOf(x: Item) {
    let inOp = this.opState.get(x.cx)
    const r = x.role
    if (r === 'operation') inOp = true
    else if (r !== 'field' && r !== 'detail' && r !== 'fold') inOp = false
    else {
      if (x.depth === 0) inOp = false
      x.shift = inOp && x.depth > 0 ? P.OP_SHIFT : 0
    }
    x.opAfter = inOp
    this.opState.set(x.cx, inOp)
  }

  // ---- encode ------------------------------------------------------------------------------------------------
  /** the item's role and tokens as drawn: own tokens, merged badges, the roles pass */
  private final(x: Item): { role: LineRole; tokens: ViewToken[]; bar: boolean } {
    let role = x.role
    let bar = false
    let tokens = this.ownTokens(x)
    if (x.merged) tokens = [...tokens, ...x.merged]
    if (role === 'section' && tokens.length) role = 'heading'
    if (role === 'section' && x.line.kind === 'section') {
      const [kind, ...name] = String(x.title ?? '').split(' · ')
      const sub = String(x.subtitle ?? '')
      role = 'heading'
      bar = true
      tokens = [
        { kind: 'heading', text: kind ?? '' },
        ...(name.length ? [{ kind: 'responseName' as const, text: name.join(' · ') }] : []),
        ...(sub ? [{ kind: 'note' as const, text: sub }] : []),
      ]
    }
    return { role, tokens, bar }
  }

  private flagsOf(x: Item): number {
    const inh = x.line.change.inherited
    return (
      (inh ? F.inherited : inh === false ? F.inheritedFalse : 0) |
      (x.line.closed ? F.closed : 0) |
      (x.line.example ? F.example : 0) |
      (x.line.entity ? F.entity : 0) |
      (x.foldable ? F.foldable : 0) |
      (x.fold >= 0 ? F.docOnly : 0) |
      (x.hidden ? F.hidden : 0)
    )
  }

  private columns(list: Item[]): WireColumns {
    const n = list.length
    const finals = list.map((x) => this.final(x))
    let tokens = 0
    for (const f of finals) tokens += f.tokens.length
    const c = {
      key: new Int32Array(n),
      role: new Uint8Array(n),
      depth: new Uint16Array(n),
      shift: new Uint8Array(n),
      kind: new Uint8Array(n),
      action: new Uint8Array(n),
      severity: new Uint8Array(n),
      flags: new Uint16Array(n),
      extra: new Uint32Array(n),
      rs: new Int32Array(n),
      fold: new Int32Array(n),
      probs: new Uint16Array(n),
      optStart: new Uint32Array(n + 1),
      tokStart: new Uint32Array(n + 1),
      ...tokenColumns(tokens),
    }
    let opts = 0
    for (const x of list) opts += x.line.opts?.length ?? 0
    const optGroup = new Uint32Array(opts)
    const optIndex = new Uint16Array(opts)
    let j = 0
    let o = 0
    for (let q = 0; q < n; q++) {
      const x = list[q]!
      const f = finals[q]!
      c.key[q] = x.num
      c.role[q] = ix(ROLE_IX, f.role, 'role')
      if (x.depth !== (x.depth | 0) || x.depth < 0) throw new Error('structure: depth ' + x.depth)
      c.depth[q] = x.depth
      c.shift[q] = x.shift
      c.kind[q] = ix(LINE_KIND_IX, x.line.kind, 'line kind')
      c.action[q] = ix(ACTION_IX, x.line.change.action, 'action')
      c.severity[q] = ix(SEVERITY_IX, x.line.change.severity, 'severity')
      c.flags[q] = this.flagsOf(x) | (f.bar ? F.bar : 0)
      // rare data (a section's title and subtitle, a cycle's row id) in the side table
      if (x.title !== undefined || x.subtitle !== undefined || x.line.cycle !== undefined)
        c.extra[q] = this.side.add({ title: x.title, subtitle: x.subtitle, cycle: x.line.cycle })
      c.rs[q] = x.rs
      c.fold[q] = x.fold
      c.probs[q] = x.probs
      c.optStart[q] = o
      for (const [g, i] of x.line.opts ?? []) {
        optGroup[o] = g
        optIndex[o++] = i
      }
      c.tokStart[q] = j
      for (const t of f.tokens) writeTok(c, j++, t, this.strings, this.side)
    }
    c.optStart[n] = o
    c.tokStart[n] = j
    return toWire({ ...c, optGroup, optIndex } as unknown as Record<string, Int32Array>).columns
  }

  private encode(): StoreChunk {
    const items = this.items
    const base = this.stored
    const fresh: Item[] = []
    let at: Int32Array | undefined
    if (this.insertedBefore < Number.POSITIVE_INFINITY) {
      // an insertion before sent items: every item's store index again
      let si = 0
      const pos: number[] = []
      for (const x of items) {
        // an item in the store stays when it is hidden later (its flag says so); a hidden new one is not sent
        if (x.inStore ? false : x.hidden || x.sent) {
          x.si = -1
          continue
        }
        x.si = si++
        if (!x.inStore) {
          fresh.push(x)
          pos.push(x.si)
        }
      }
      at = Int32Array.from(pos)
      this.stored = si
    } else {
      for (let k = this.sentEnd; k < items.length; k++) {
        const x = items[k]!
        if (x.hidden) continue
        x.si = this.stored++
        fresh.push(x)
      }
    }
    const patched = [...this.dirty].filter((x) => x.si >= 0).sort((a, b) => a.si - b.si)
    this.dirty.clear()
    const columns = this.columns(fresh)
    const patchColumns = patched.length ? this.columns(patched) : undefined
    for (let k = Math.min(this.sentEnd, items.length); k < items.length; k++) items[k]!.sent = true
    for (const x of fresh) {
      x.sent = true
      x.inStore = true
    }
    this.sentEnd = items.length
    this.insertedBefore = Number.POSITIVE_INFINITY
    const sideSet: [number, unknown][] = []
    for (const id of this.sideDirty) if (id < this.sentSide) sideSet.push([id, copy(this.side.list[id])])
    this.sideDirty.clear()
    const chunk: StoreChunk = {
      base,
      n: fresh.length,
      ...(at ? { at } : {}),
      columns,
      patched: patched.length,
      ...(patchColumns ? { patchAt: Int32Array.from(patched.map((x) => x.si)), patchColumns } : {}),
      strings: this.strings.list.slice(this.sentStrings),
      side: this.side.list.slice(this.sentSide).map(copy),
      sideSet,
      lines: this.lines,
      done: this.done,
    }
    this.sentStrings = this.strings.list.length
    this.sentSide = this.side.list.length
    return chunk
  }
}

/** a switch token in the builder: its model is built on the page from the descriptor (side table) and the picks */
function switchToken(desc: number): ViewToken {
  return { kind: 'switch', text: '', switch: undefined as never, desc } as unknown as ViewToken
}

/** descriptors change in the builder after they are sent: a chunk carries copies */
const copy = (v: unknown): unknown => (v && typeof v === 'object' && 't' in (v as object) ? JSON.parse(JSON.stringify(v)) : v)

/** a token into the columns; a switch token's descriptor is its side-table index */
function writeTok(c: TokenColumns, j: number, t: ViewToken, strings: StringTable, side: SideTable) {
  const d = (t as unknown as { desc?: number }).desc
  if (t.kind === 'switch' && d !== undefined) {
    c.tKind[j] = SWITCH_KIND
    c.tMark[j] = 0
    c.tText[j] = d
    return
  }
  writeToken(c, j, t, strings, side)
}
