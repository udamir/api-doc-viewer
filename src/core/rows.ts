import { addCounts, emptyCounts, topType, total, typeIndex } from './diff-types'
import { HeightIndex } from './heights'
import { META, escape, get, isObject, lastKey, parent as parentPointer, refToPointer, resolveRef, setOwn } from './pointer'
import { hasStubMember, isStub } from './slice'
import type {
  ChildRef,
  Counts,
  Detail,
  DialectContext,
  DiffMarks,
  DiffType,
  EntryView,
  MarkMeta,
  NodeShape,
  Pointer,
  SchemaDialect,
  Section,
} from './types'

type RowKind = 'section' | 'node' | 'detail' | 'more' | 'markdown' | 'keyvalue'

/** how a node row was produced, kept so the row can be rebuilt in place (a stub loaded, a node toggled) */
interface Origin {
  c: ChildRef
  parentId: string
  refs: Pointer[]
  refIds: string[]
  inherited: 'add' | 'remove' | undefined
  dialect: SchemaDialect
}

export interface Row {
  /** unique, stable key (DOM recycling, measured heights) */
  key: string
  kind: RowKind
  depth: number
  /** expansion id of the node the row belongs to */
  id: string
  /** where the row's value lives (marks are looked up here) */
  ptr: Pointer
  label: string
  prefix?: string
  section?: Section
  shape?: NodeShape
  detail?: Detail
  text?: string
  /** own mark (the value at ptr was added, removed, replaced or renamed) */
  mark?: MarkMeta
  /** the row is inside an added or removed subtree */
  inherited?: 'add' | 'remove'
  /** marks at and below this node */
  counts?: Counts
  /** most severe mark on the row itself (own mark, type parts, flags, detail) — a navigation stop */
  change?: DiffType
  expandable: boolean
  expanded: boolean
  /** circular reference: name of the target */
  cycle?: string
  /** the row where the target of this reference is open (the cycle's ancestor, or its first appearance) */
  seeId?: string
  /** this referenced type is open at its first appearance; automatic expansion skips repeats */
  repeat?: boolean
  refName?: string
  /** "more" rows: hidden unchanged children */
  hidden?: number
  /** the node's value (or a member of it) was not sent yet: the pointer to load */
  stub?: Pointer
  /** the whole value is a stub: type and children are unknown until loaded */
  stubWhole?: boolean
  // building state
  value?: unknown
  dataPtr?: Pointer
  refs?: Pointer[]
  refIds?: string[]
  dialect?: SchemaDialect
  origin?: Origin
}

interface RowState {
  diff?: DiffMarks
  filters: ReadonlySet<DiffType>
  hideUnchanged: boolean
  detailed: boolean
  expanded: Map<string, boolean>
  revealed: Set<string>
  /** expand everything down to this depth (expand all) */
  expandDepth?: number
  /** cycle rows whose referenced type is shown anyway, one level (its own repeats stay cycles) */
  unroll?: ReadonlySet<string>
  /** keys whose references only name a type (the adapter's `nameOnlyRefKeys`): its changes are not reached through them */
  nameOnlyRefKeys?: ReadonlySet<string>
}

const EST = { section: 34, node: 24, detail: 22, more: 22, keyvalue: 22 }
const MAX_EXPAND_DEPTH = 24
/** rows a diff view expands on its own (changed paths); beyond it changed nodes stay collapsed with count badges */
const AUTO_EXPAND_ROWS = 2_500

function estimateHeight(r: Row): number {
  if (r.kind === 'markdown' || (r.kind === 'detail' && r.detail?.kind === 'markdown')) {
    const len = (r.text ?? r.detail?.value ?? '').length
    return 8 + 19 * Math.max(1, Math.ceil(len / 95))
  }
  if (r.kind === 'detail' && r.detail?.kind === 'code') return 8 + 18 * Math.min(12, (r.detail.value ?? '').split('\n').length)
  return EST[r.kind as keyof typeof EST] ?? 22
}

const withoutStubs = (v: Record<string, unknown>) => {
  const o: Record<string, unknown> = {}
  for (const k of Object.keys(v)) if (!isStub(v[k])) setOwn(o, k, v[k])
  return o
}

/** the counts of the subtrees at some pointers, each mark once (a pointer below another one is counted with it) */
function countsOnce(subtree: Map<Pointer, Counts>, pointers: Pointer[]): Counts | undefined {
  let out: Counts | undefined
  let last: Pointer | undefined
  for (const q of [...pointers].sort()) {
    if (last !== undefined && (last === '' || q === last || q.startsWith(last + '/'))) continue
    last = q
    const c = subtree.get(q)
    if (c && total(c) > 0) out = addCounts(out ?? emptyCounts(), c)
  }
  return out
}

/** rows produced by one generator run go here: the model's own arrays, or a splice buffer */
interface Sink {
  rows: Row[]
  hs: number[]
}

/** large inserts without spreading arguments (V8 limits the argument count) */
function spliceInto<T>(arr: T[], start: number, remove: number, items: T[]): T[] {
  if (items.length < 10_000 && remove < 10_000) {
    arr.splice(start, remove, ...items)
    return arr
  }
  return arr.slice(0, start).concat(items, arr.slice(start + remove))
}

/**
 * The flat line model of one entry (docs/architecture/04): every visible thing is a row with a depth; nesting exists
 * only as numbers. Rows are produced by a generator, so a large build (expand all) can run in time slices; a toggle
 * splices only the node's rows; heights live in a parallel array behind a Fenwick index; parent / section / change
 * indexes are computed when first asked for after a change.
 */
export class RowModel {
  rows: Row[] = []
  private hs: number[] = []
  readonly heights = new HeightIndex()
  private measured = new Map<string, number>()
  private version = 0
  private cache: {
    v: number
    parentOf?: Int32Array
    sectionOf?: Int32Array
    changeRows?: number[]
    byPtr?: Map<Pointer, number>
    stubRows?: number[]
    stubIndex?: Map<Pointer, number[]>
  } = { v: -1 }
  /** rows that may still be created by the current run (expand-all of a wide type graph is capped) */
  private budget = 0
  /** rows created by the current run (the automatic expansion budget) */
  private created = 0
  /** the last run stopped at the row budget */
  truncated = false
  private gen: Generator<void> | undefined
  /** referenced type -> id of the row where it was first opened (each type expands automatically once per entry) */
  private opened = new Map<Pointer, string>()
  static MAX_ROWS = 100_000

  constructor(
    private view: EntryView,
    private root: unknown,
    private dialect: SchemaDialect,
    private state: RowState,
    progressive = false,
  ) {
    if (progressive) this.begin()
    else this.build()
  }

  private ctx: DialectContext = {
    root: undefined,
    resolve: (ref) => {
      const p = refToPointer(ref)
      if (p === undefined) return undefined
      const value = get(this.root, p)
      return value === undefined || isStub(value) ? undefined : { value, pointer: p }
    },
  }

  /** builds everything now */
  setState(patch: Partial<RowState>): void {
    Object.assign(this.state, patch)
    this.build()
  }

  /** starts a progressive build; call pump() until it returns true */
  setStateProgressive(patch: Partial<RowState>): void {
    Object.assign(this.state, patch)
    this.begin()
  }

  get diff(): DiffMarks | undefined {
    return this.state.diff
  }

  get building(): boolean {
    return !!this.gen
  }

  build(): void {
    this.begin()
    this.pump(Infinity)
  }

  begin(): void {
    this.reached.clear()
    this.declRefs.clear()
    this.ctx.root = this.root
    this.budget = RowModel.MAX_ROWS
    this.created = 0
    this.truncated = false
    this.rows = []
    this.hs = []
    this.opened.clear()
    this.gen = this.genAll({ rows: this.rows, hs: this.hs })
    this.commit()
  }

  /** runs the build until `deadline` (performance.now() value); returns true when done */
  pump(deadline: number): boolean {
    const g = this.gen
    if (!g) return true
    let n = 0
    for (;;) {
      if (g.next().done) {
        this.gen = undefined
        break
      }
      if (++n % 16 === 0 && performance.now() > deadline) break
    }
    this.commit()
    return !this.gen
  }

  /**
   * Runs `steps` steps of a progressive build without updating the height index (a reader of the rows only: the lazy
   * names of B+C); returns true when done.
   */
  advance(steps: number): boolean {
    const g = this.gen
    if (!g) return true
    for (let n = 0; n < steps; n++)
      if (g.next().done) {
        this.gen = undefined
        break
      }
    return !this.gen
  }

  /** finishes a running build synchronously (before a toggle, a reveal, a navigation) */
  finish(): void {
    if (this.gen) this.pump(Infinity)
  }

  private commit(): void {
    this.heights.build(this.hs)
    this.version++
  }

  private push(sink: Sink, r: Row): void {
    sink.rows.push(r)
    sink.hs.push(this.measured.get(r.key) ?? estimateHeight(r))
    this.created++
  }

  private *genAll(sink: Sink): Generator<void> {
    for (const s of this.view.sections) {
      const sectionMark = s.pointer ? this.markAt(s.pointer) : undefined
      this.push(sink, {
        key: `§${s.id}`,
        kind: 'section',
        depth: 0,
        id: s.id,
        ptr: s.pointer ?? '',
        label: s.title,
        text: s.subtitle,
        section: s,
        mark: sectionMark,
        counts: s.pointer ? this.countsReached(s.pointer, s.pointer, true) : undefined,
        change: sectionMark && this.inFilter(sectionMark.type) ? sectionMark.type : undefined,
        expandable: false,
        expanded: true,
      })
      const inherited =
        sectionMark && sectionMark.action !== 'replace' && sectionMark.action !== 'rename'
          ? (sectionMark.action as 'add' | 'remove')
          : undefined
      if (s.kind === 'markdown' && s.markdown)
        this.push(sink, {
          key: `§${s.id}/md`,
          kind: 'markdown',
          depth: 0,
          id: s.id,
          ptr: s.pointer ?? '',
          label: '',
          text: s.markdown,
          expandable: false,
          expanded: false,
          inherited,
        })
      if (s.kind === 'keyvalues')
        for (const kv of s.keyvalues ?? []) {
          const m = kv.pointer ? this.markAt(kv.pointer) : undefined
          this.push(sink, {
            key: `§${s.id}/kv/${kv.key}`,
            kind: 'keyvalue',
            depth: 0,
            id: s.id,
            ptr: kv.pointer ?? '',
            label: kv.key,
            text: kv.value,
            mark: m,
            change: m && this.inFilter(m.type) ? m.type : undefined,
            expandable: false,
            expanded: false,
            inherited,
          })
        }
      if (s.kind === 'nodes') yield* this.genChildren(sink, s.nodes ?? [], s.id, 0, [], [], inherited, s.dialect ?? this.dialect)
    }
  }

  private markAt(p: Pointer): MarkMeta | undefined {
    return this.state.diff?.marks.get(p)
  }

  private countsAt(p: Pointer): Counts | undefined {
    return this.state.diff?.subtree.get(p)
  }

  /** counts of a node with the declarations it reaches (memo), the references inside each declaration (memo) */
  private reached = new Map<string, Counts | undefined>()
  private declRefs = new Map<Pointer, Pointer[]>()

  /** the targets of the local references inside the value at a pointer (its whole subtree; name-only keys skipped) */
  private refsIn(t: Pointer): Pointer[] {
    let out = this.declRefs.get(t)
    if (out) return out
    const found = new Set<Pointer>()
    const skip = this.state.nameOnlyRefKeys
    const stack: unknown[] = [get(this.root, t)]
    while (stack.length) {
      const v = stack.pop()
      if (typeof v !== 'object' || v === null || isStub(v)) continue
      if (Array.isArray(v)) {
        for (const x of v) if (typeof x === 'object' && x !== null) stack.push(x)
        continue
      }
      const r = (v as any).$ref
      if (typeof r === 'string' && r.startsWith('#')) {
        const q = refToPointer(r)
        if (q !== undefined) found.add(q)
      }
      for (const k in v) {
        if (k === META || skip?.has(k)) continue
        const x = (v as any)[k]
        if (typeof x === 'object' && x !== null) stack.push(x)
      }
    }
    out = [...found]
    this.declRefs.set(t, out)
    return out
  }

  /**
   * The changes a node shows: its own subtree's, and, when it refers to a declaration (a field's message, a schema's
   * `$ref`), those of that declaration and of every declaration it reaches through references, directly or through
   * chains of them (a oneof member whose message has a field of an imported message that changed), each subtree once.
   */
  private countsReached(p: Pointer, target: Pointer | undefined, within = false): Counts | undefined {
    const subtree = this.state.diff?.subtree
    if (!subtree) return undefined
    if (target === undefined || (target === p && !within)) return subtree.get(p)
    // within: the references inside the node itself are followed (a section: a message whose payload is a reference)
    const key = `${p}\n${target}${within ? '\n*' : ''}`
    if (this.reached.has(key)) return this.reached.get(key)
    const seen = new Set<Pointer>([target])
    const queue = [target]
    while (queue.length) for (const x of this.refsIn(queue.pop()!)) if (!seen.has(x)) (seen.add(x), queue.push(x))
    const out = countsOnce(subtree, [p, ...seen])
    this.reached.set(key, out)
    return out
  }

  /** the declaration a child value refers to: its `$ref`, or that of its items, values or schema (an rpc side) */
  private targetOf(value: unknown): Pointer | undefined {
    let v: any = value
    for (let i = 0; i < 3 && isObject(v); i++) {
      if (typeof v.$ref === 'string') return v.$ref.startsWith('#') ? refToPointer(v.$ref) : undefined
      v = isObject(v.items) ? v.items : isObject(v.additionalProperties) ? v.additionalProperties : v.schema
    }
    return undefined
  }

  private inFilter(t: DiffType): boolean {
    return this.state.filters.has(t)
  }

  private isChanged(c: ChildRef, inherited?: 'add' | 'remove'): boolean {
    if (!this.state.diff) return true
    if (inherited) return true
    return total(this.countsReached(c.pointer, this.targetOf(c.value)), this.state.filters) > 0
  }

  private *genChildren(
    sink: Sink,
    children: ChildRef[],
    parentId: string,
    depth: number,
    refs: Pointer[],
    refIds: string[],
    inherited: 'add' | 'remove' | undefined,
    dialect: SchemaDialect,
  ): Generator<void> {
    const hide = !!this.state.diff && this.state.hideUnchanged && !this.state.revealed.has(parentId)
    let hidden = 0
    const flushHidden = () => {
      if (!hidden) return
      this.push(sink, {
        key: `${parentId}/…${sink.rows.length}`,
        kind: 'more',
        depth,
        id: parentId,
        ptr: '',
        label: '',
        hidden,
        expandable: false,
        expanded: false,
      })
      hidden = 0
    }
    for (const c of children) {
      if (hide && !this.isChanged(c, inherited)) {
        hidden++
        continue
      }
      flushHidden()
      yield* this.genNode(sink, c, parentId, depth, refs, refIds, inherited, dialect)
    }
    flushHidden()
  }

  /** the row of one node (and its detail rows), without its children */
  private nodeRows(
    sink: Sink,
    c: ChildRef,
    parentId: string,
    depth: number,
    refs: Pointer[],
    refIds: string[],
    inherited: 'add' | 'remove' | undefined,
    dialect: SchemaDialect,
  ): Row {
    const id = `${parentId}/${escape(c.key)}`
    // the slice may have been grafted since the child ref was made: read the value at its pointer when possible
    let value = c.value
    if (isStub(value)) {
      const fresh = get(this.root, c.pointer)
      if (fresh !== undefined) value = fresh
    }
    let dataPtr = c.pointer
    let refName: string | undefined
    let cycle: string | undefined
    let seeId: string | undefined
    let nextRefs = refs
    let nextRefIds = refIds
    const ref = dialect.refOf(value)
    const refValue = value
    let refTarget: Pointer | undefined
    if (ref) {
      const target = ref.startsWith('#/') || ref === '#' ? refToPointer(ref) : resolveRef(this.root, ref, c.pointer)
      refTarget = target
      if (target !== undefined) {
        refName = lastKey(target)
        const at = refs.indexOf(target)
        if (at >= 0 && !this.state.unroll?.has(id)) {
          cycle = refName
          seeId = refIds[at]
        } else {
          const resolved = get(this.root, target)
          if (resolved !== undefined) {
            value = resolved
            dataPtr = target
            nextRefs = [...refs, target]
            nextRefIds = [...refIds, id]
          }
        }
      }
    }
    // the entry's own root is a reference target too: a definition that refers to itself repeats it as a cycle
    if (!ref && depth === 0 && !refs.length && c.pointer === this.view.ref.pointer) {
      nextRefs = [c.pointer]
      nextRefIds = [id]
    }
    let stub: Pointer | undefined
    let stubWhole = false
    let shape: NodeShape
    if (cycle) shape = { type: [{ text: refName ?? 'ref' }], flags: [], details: [], children: [] }
    else if (isStub(value)) {
      // the stub's pointer is where it sits: the child slot, or the reference target
      stub = dataPtr
      stubWhole = true
      shape = { type: [{ text: '…' }], flags: [], details: [], children: [] }
    } else {
      let readValue = value
      if (hasStubMember(value)) {
        stub = dataPtr
        readValue = withoutStubs(value as Record<string, unknown>)
      }
      shape = dialect.read(readValue, dataPtr, this.ctx, c.role)
      // keywords next to a reference (2019-09 and later apply them; older drafts ignore them)
      if (refTarget !== undefined && dataPtr === refTarget && dialect.siblings)
        shape = dialect.siblings(refValue, c.pointer, shape, this.ctx)
    }
    if (c.flags) shape.flags = [...c.flags, ...shape.flags]
    if (c.details) shape.details = [...shape.details, ...c.details]
    if (shape.through && !cycle) {
      refName ??= shape.refName
      const at = refs.indexOf(shape.through)
      if (at >= 0) {
        cycle = shape.refName ?? lastKey(shape.through)
        seeId = refIds[at]
      } else {
        nextRefs = [...refs, shape.through]
        nextRefIds = [...refIds, id]
      }
      // a nominal type that is not loaded yet
      const t = get(this.root, shape.through)
      if (isStub(t) || hasStubMember(t)) stub = shape.through
    }
    const mark = this.markAt(c.pointer)
    // changes reached through references (a field's message, the messages that one's fields use, ...): the node shows
    // them, as the entry counts them (a oneof member reads as changed, a collapsed node carries their badge)
    const counts = cycle
      ? this.countsAt(c.pointer)
      : this.countsReached(c.pointer, shape.through ?? (dataPtr !== c.pointer ? dataPtr : undefined))
    const row: Row = {
      key: id,
      kind: 'node',
      depth,
      id,
      ptr: c.pointer,
      label: c.label,
      prefix: c.prefix,
      shape,
      mark,
      inherited,
      counts,
      change: stubWhole ? undefined : this.rowChange(mark, shape, inherited),
      expandable: !cycle && (shape.children.length > 0 || !!stub),
      expanded: false,
      cycle,
      seeId,
      refName,
      stub,
      stubWhole,
      value,
      dataPtr,
      refs: nextRefs,
      refIds: nextRefIds,
      dialect,
      origin: { c, parentId, refs, refIds, inherited, dialect },
    }
    // a referenced type opens automatically at its first appearance in the entry only: repeats (a DAG or mutually
    // recursive types reached through other paths) stay collapsed with a link to it, so expanding everything is
    // linear in the number of types, not in the number of paths through them
    const typeKey = nextRefs !== refs ? nextRefs[nextRefs.length - 1] : undefined
    const firstAt = typeKey !== undefined ? this.opened.get(typeKey) : undefined
    if (firstAt !== undefined && firstAt !== id) {
      row.repeat = true
      row.seeId = firstAt
    }
    row.expanded = row.expandable && !stub && this.defaultExpanded(row)
    if (row.expanded && typeKey !== undefined && firstAt === undefined) this.opened.set(typeKey, id)
    this.push(sink, row)
    const ownInherited = inherited ?? (mark && (mark.action === 'add' || mark.action === 'remove') ? mark.action : undefined)
    this.pushDetails(sink, row, ownInherited)
    return row
  }

  private *genNode(
    sink: Sink,
    c: ChildRef,
    parentId: string,
    depth: number,
    refs: Pointer[],
    refIds: string[],
    inherited: 'add' | 'remove' | undefined,
    dialect: SchemaDialect,
  ): Generator<void> {
    if (--this.budget < 0) {
      this.truncated = true
      return
    }
    const row = this.nodeRows(sink, c, parentId, depth, refs, refIds, inherited, dialect)
    yield
    if (row.expanded) {
      const ownInherited =
        inherited ?? (row.mark && (row.mark.action === 'add' || row.mark.action === 'remove') ? row.mark.action : undefined)
      yield* this.genChildren(sink, row.shape!.children, row.id, depth + 1, row.refs ?? [], row.refIds ?? [], ownInherited, dialect)
    }
  }

  private pushDetails(sink: Sink, row: Row, inherited: 'add' | 'remove' | undefined): void {
    if (!this.state.detailed || !row.shape) return
    const diffOnly = !!this.state.diff && this.state.hideUnchanged && !inherited
    for (const d of row.shape.details) {
      const m = d.pointer ? this.markAt(d.pointer) : undefined
      const itemTypes = (d.items ?? [])
        .map((it) => (it.pointer ? this.markAt(it.pointer)?.type : undefined))
        .filter((t): t is DiffType => !!t && this.inFilter(t))
      const own = m && this.inFilter(m.type) ? m.type : undefined
      const change = [own, ...itemTypes].filter(Boolean).sort((a, b) => typeIndex(a!) - typeIndex(b!))[0]
      if (diffOnly && !m && !itemTypes.length) continue
      this.push(sink, {
        key: `${row.id}#${d.key}`,
        kind: 'detail',
        depth: row.depth + 1,
        id: row.id,
        ptr: d.pointer ?? row.dataPtr ?? '',
        label: d.label,
        detail: d,
        mark: m,
        inherited: inherited ?? (m && m.action !== 'replace' && m.action !== 'rename' ? (m.action as 'add' | 'remove') : undefined),
        change: change ?? undefined,
        expandable: false,
        expanded: false,
      })
    }
  }

  private rowChange(mark: MarkMeta | undefined, shape: NodeShape, inherited?: 'add' | 'remove'): DiffType | undefined {
    if (!this.state.diff || inherited) return undefined
    const types: DiffType[] = []
    if (mark) types.push(mark.type)
    for (const p of shape.type)
      if (p.pointer) {
        const m = this.markAt(p.pointer)
        if (m) types.push(m.type)
      }
    for (const f of shape.flags)
      if (f.pointer) {
        const m = this.markAt(f.pointer)
        if (m) types.push(m.type)
      }
    const inF = types.filter((t) => this.inFilter(t))
    return inF.sort((a, b) => typeIndex(a) - typeIndex(b))[0]
  }

  private defaultExpanded(row: Row): boolean {
    const explicit = this.state.expanded.get(row.id)
    if (explicit !== undefined) return explicit
    if (row.repeat) return false
    if (this.state.expandDepth !== undefined) return row.depth < this.state.expandDepth
    if (this.state.diff) {
      if (row.inherited || row.mark?.action === 'add' || row.mark?.action === 'remove') return false
      return (
        total(row.counts, this.state.filters) > 0 &&
        row.depth < MAX_EXPAND_DEPTH &&
        (row.refs?.length ?? 0) <= 1 &&
        this.created < AUTO_EXPAND_ROWS
      )
    }
    return row.depth < 1
  }

  /** first row after the node's own detail rows */
  private bodyStart(i: number): number {
    const id = this.rows[i]!.id
    let j = i + 1
    while (j < this.rows.length && this.rows[j]!.kind === 'detail' && this.rows[j]!.id === id) j++
    return j
  }

  private bodyEnd(i: number): number {
    const depth = this.rows[i]!.depth
    let j = this.bodyStart(i)
    while (j < this.rows.length && this.rows[j]!.kind !== 'section' && this.rows[j]!.depth > depth) j++
    return j
  }

  private replaceRange(start: number, remove: number, sink: Sink): void {
    this.rows = spliceInto(this.rows, start, remove, sink.rows)
    this.hs = spliceInto(this.hs, start, remove, sink.hs)
    this.commit()
  }

  /** expand or collapse the node at row i; a stub row cannot expand until its subtree is loaded (`needsLoad`) */
  toggle(i: number, expand?: boolean): [number, number, number] | undefined {
    this.finish()
    const row = this.rows[i]
    if (!row || row.kind !== 'node' || !row.expandable) return undefined
    const next = expand ?? !row.expanded
    if (next === row.expanded) return undefined
    if (next && row.stub) return undefined
    this.state.expanded.set(row.id, next)
    row.expanded = next
    const start = this.bodyStart(i)
    const sink: Sink = { rows: [], hs: [] }
    let removed = 0
    if (next) {
      this.budget = RowModel.MAX_ROWS - this.rows.length
      this.created = 0
      this.truncated = false
      const inh = row.inherited ?? (row.mark && (row.mark.action === 'add' || row.mark.action === 'remove') ? row.mark.action : undefined)
      const g = this.genChildren(
        sink,
        row.shape!.children,
        row.id,
        row.depth + 1,
        row.refs ?? [],
        row.refIds ?? [],
        inh,
        row.dialect ?? this.dialect,
      )
      while (!g.next().done);
    } else removed = this.bodyEnd(i) - start
    this.replaceRange(start, removed, sink)
    return [start, removed, sink.rows.length]
  }

  /** the row at i needs its subtree loaded before it can expand */
  needsLoad(i: number): Pointer | undefined {
    const r = this.rows[i]
    return r?.kind === 'node' ? r.stub : undefined
  }

  /** rebuilds the node at row i (and its children) after its subtree was grafted into the document */
  reload(i: number, expand: boolean): void {
    this.finish()
    this.reached.clear()
    this.declRefs.clear()
    const row = this.rows[i]
    if (!row?.origin) return
    const end = this.bodyEnd(i)
    if (expand) this.state.expanded.set(row.id, true)
    const sink: Sink = { rows: [], hs: [] }
    this.budget = RowModel.MAX_ROWS - this.rows.length
    this.created = 0
    const { c, parentId, refs, refIds, inherited, dialect } = row.origin
    const g = this.genNode(
      sink,
      { ...c, value: get(this.root, c.pointer) ?? c.value },
      parentId,
      row.depth,
      refs,
      refIds,
      inherited,
      dialect,
    )
    while (!g.next().done);
    this.replaceRange(i, end - i, sink)
  }

  /** rows that wait for a stub to load */
  get stubRows(): number[] {
    return this.indexes().stubRows!
  }

  /**
   * Rebuilds the stub rows whose subtree is now in the document, all in one pass over the arrays (a graft can resolve
   * dozens of visible stubs at once). `expandId` is the row the user asked to expand.
   */
  reloadResolved(grafted: Iterable<Pointer>, resolved: (p: Pointer) => boolean, expandId?: string): number {
    this.finish()
    this.reached.clear()
    this.declRefs.clear()
    // only rows waiting for one of the grafted roots (the requested stubs and the references sent with them)
    const index = this.indexes().stubIndex!
    const set = new Set<number>()
    for (const p of grafted) for (const i of index.get(p) ?? []) set.add(i)
    const targets = [...set].sort((a, b) => a - b).filter((i) => resolved(this.rows[i]!.stub!))
    if (!targets.length) return 0
    const rows: Row[] = []
    const hs: number[] = []
    let at = 0
    for (const i of targets) {
      for (; at < i; at++) {
        rows.push(this.rows[at]!)
        hs.push(this.hs[at]!)
      }
      const row = this.rows[i]!
      const end = this.bodyEnd(i)
      if (row.id === expandId) this.state.expanded.set(row.id, true)
      const sink: Sink = { rows: [], hs: [] }
      this.budget = RowModel.MAX_ROWS - this.rows.length
      this.created = 0
      const { c, parentId, refs, refIds, inherited, dialect } = row.origin!
      const g = this.genNode(
        sink,
        { ...c, value: get(this.root, c.pointer) ?? c.value },
        parentId,
        row.depth,
        refs,
        refIds,
        inherited,
        dialect,
      )
      while (!g.next().done);
      for (let k = 0; k < sink.rows.length; k++) {
        rows.push(sink.rows[k]!)
        hs.push(sink.hs[k]!)
      }
      at = end
    }
    for (; at < this.rows.length; at++) {
      rows.push(this.rows[at]!)
      hs.push(this.hs[at]!)
    }
    this.rows = rows
    this.hs = hs
    this.commit()
    return targets.length
  }

  /** stub rows inside [from, to] */
  stubsIn(from: number, to: number, wholeOnly = true): number[] {
    const out: number[] = []
    for (let i = Math.max(0, from); i <= Math.min(to, this.rows.length - 1); i++) {
      const r = this.rows[i]!
      if (r.stub && (!wholeOnly || r.stubWhole)) out.push(i)
    }
    return out
  }

  indexOfId(id: string): number {
    for (let i = 0; i < this.rows.length; i++) if (this.rows[i]!.id === id && this.rows[i]!.kind === 'node') return i
    return -1
  }

  reveal(parentId: string): void {
    this.state.revealed.add(parentId)
    this.build()
  }

  private indexes() {
    if (this.cache.v === this.version) return this.cache
    const n = this.rows.length
    const parentOf = new Int32Array(n)
    const sectionOf = new Int32Array(n)
    const changeRows: number[] = []
    const stubRows: number[] = []
    const stubIndex = new Map<Pointer, number[]>()
    const byPtr = new Map<Pointer, number>()
    const stack: number[] = []
    let section = -1
    for (let i = 0; i < n; i++) {
      const r = this.rows[i]!
      if (r.kind === 'section') {
        section = i
        stack.length = 0
      }
      sectionOf[i] = section
      while (stack.length && this.rows[stack[stack.length - 1]!]!.depth >= r.depth) stack.pop()
      parentOf[i] = stack.length ? stack[stack.length - 1]! : -1
      if (r.kind === 'node') stack.push(i)
      if (r.change) changeRows.push(i)
      if (r.stub) {
        stubRows.push(i)
        const l = stubIndex.get(r.stub)
        if (l) l.push(i)
        else stubIndex.set(r.stub, [i])
      }
      if (r.kind === 'node' || r.kind === 'section') {
        if (!byPtr.has(r.ptr)) byPtr.set(r.ptr, i)
        if (r.dataPtr !== undefined && !byPtr.has(r.dataPtr)) byPtr.set(r.dataPtr, i)
      }
    }
    this.cache = { v: this.version, parentOf, sectionOf, changeRows, byPtr, stubRows, stubIndex }
    return this.cache
  }

  /** index of the nearest enclosing node row (-1 at top level) */
  get parentOf(): Int32Array {
    return this.indexes().parentOf!
  }
  /** index of the section row each row belongs to */
  get sectionOf(): Int32Array {
    return this.indexes().sectionOf!
  }
  /** rows that are navigation stops */
  get changeRows(): number[] {
    return this.indexes().changeRows!
  }

  /**
   * Expands ancestors until a row with this data pointer (or its closest ancestor pointer) is visible; returns its
   * index. When that row is a stub covering the pointer, the caller loads it and asks again.
   */
  revealPointer(ptr: Pointer): number {
    this.finish()
    for (let guard = 0; guard < 64; guard++) {
      const byPtr = this.indexes().byPtr!
      let best = -1
      for (let p = ptr; ; p = parentPointer(p)) {
        const i = byPtr.get(p)
        if (i !== undefined) {
          best = i
          break
        }
        if (!p) break
      }
      // the entry itself (an added rpc or message): its first row
      if (best < 0) return ptr === this.view.ref.pointer || this.view.ref.pointer.startsWith(`${ptr}/`) ? 0 : -1
      const r = this.rows[best]!
      if (r.ptr === ptr || r.dataPtr === ptr || !r.expandable || r.stub) return best
      if (r.kind === 'section' || r.expanded) {
        // the pointer is below an expanded node (or a section) but no child row matches: reveal hidden children
        if (this.state.revealed.has(r.id)) return best
        this.state.revealed.add(r.id)
        this.build()
        continue
      }
      this.toggle(best, true)
    }
    return -1
  }

  /**
   * Next navigation stop after (dir 1) or before (dir -1) row `from`; expands collapsed changed nodes on the way. A
   * collapsed stub with changes inside is returned as a stop (the caller loads it and asks again).
   */
  nextChange(from: number, dir: 1 | -1): number {
    this.finish()
    for (let guard = 0; guard < 10000; guard++) {
      let i = from + dir
      for (; i >= 0 && i < this.rows.length; i += dir) {
        const r = this.rows[i]!
        if (r.change) return i
        if (
          r.kind === 'node' &&
          !r.expanded &&
          r.expandable &&
          total(r.counts, this.state.filters) > 0 &&
          !r.inherited &&
          r.mark?.action !== 'add' &&
          r.mark?.action !== 'remove'
        ) {
          if (r.stub) return i
          break
        }
      }
      if (i < 0 || i >= this.rows.length) return -1
      this.toggle(i, true)
      from = dir === 1 ? i : this.bodyEnd(i)
    }
    return -1
  }

  measuredHeight(key: string): number | undefined {
    return this.measured.get(key)
  }

  setMeasured(i: number, h: number): void {
    const r = this.rows[i]
    if (!r) return
    this.measured.set(r.key, h)
    this.hs[i] = h
    this.heights.set(i, h)
  }

  /** counts of navigation stops by type, for the counter */
  stopCounts(): Counts {
    const c = emptyCounts()
    for (const i of this.changeRows) c[typeIndex(this.rows[i]!.change!)]!++
    return c
  }

  /** marks visible in a collapsed subtree, for badges */
  collapsedTop(r: Row): DiffType | undefined {
    if (r.expanded || !r.counts) return undefined
    return topType(r.counts, this.state.filters)
  }

  /** the document the rows read (the slice, grafted in place as stubs load) */
  get document(): unknown {
    return this.root
  }
}
