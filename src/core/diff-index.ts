import { addCounts, emptyCounts, total, typeIndex } from './diff-types'
import { META, get, isObject, join, parent, refToPointer, toPointer } from './pointer'
import type {
  ChangeGroup,
  ChangeRecord,
  Counts,
  DiffIndexData,
  DiffMarks,
  DiffType,
  DiffSummary,
  DiffSummaryData,
  EntryDiffData,
  EntrySummary,
  FormatAdapter,
  MarkMeta,
  Pointer,
} from './types'
import type { SliceResult } from './slice'
import { reclassify } from './classify'

/** api-smart-diff Diff (only the fields the viewer reads) */
export interface AsdDiff {
  type: MarkMeta['type']
  action: MarkMeta['action']
  path: (string | number)[]
  description?: string
  scope: string
  origin?: { before: (string | number)[]; after: (string | number)[] }
}

const isArrayMeta = (m: any): m is { array: Record<string, any> } => isObject(m) && 'array' in m && !('action' in m)

/**
 * Collects every `$diff` entry of the merged document as a mark keyed by the pointer of the changed child. The walk is
 * iterative (explicit stack): merged documents are trees, api-smart-diff stops `$ref` cycles at the reference.
 */
function collectMarks(merged: unknown): Map<Pointer, MarkMeta> {
  const marks = new Map<Pointer, MarkMeta>()
  const addMeta = (ptr: Pointer, meta: any) => {
    if (isArrayMeta(meta)) for (const [i, m] of Object.entries(meta.array)) addMeta(join(ptr, i), m)
    else if (isObject(meta) && meta.action) marks.set(ptr, meta as MarkMeta)
  }
  // pointers are built lazily: only nodes that carry meta (and their ancestors) pay for string building and escaping
  interface Frame {
    v: any
    p: Frame | null
    k: string | number
    ptr?: Pointer
  }
  const pointerOf = (f: Frame): Pointer => (f.ptr ??= f.p ? join(pointerOf(f.p), f.k) : '')
  const stack: Frame[] = [{ v: merged, p: null, k: '' }]
  while (stack.length) {
    const f = stack.pop()!
    const v = f.v
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) if (typeof v[i] === 'object' && v[i] !== null) stack.push({ v: v[i], p: f, k: i })
      continue
    }
    const meta = v[META]
    if (meta !== undefined && isObject(meta)) {
      const ptr = pointerOf(f)
      for (const k in meta) addMeta(join(ptr, k), meta[k])
    }
    for (const k in v) {
      if (k === META) continue
      const c = v[k]
      if (typeof c === 'object' && c !== null) stack.push({ v: c, p: f, k })
    }
  }
  return marks
}

/** counts of marks at and below every pointer that has any (sparse) */
function subtreeCounts(marks: Map<Pointer, MarkMeta>): Map<Pointer, Counts> {
  const out = new Map<Pointer, Counts>()
  for (const [ptr, m] of marks) {
    const t = typeIndex(m.type)
    let p = ptr
    for (;;) {
      let c = out.get(p)
      if (!c) out.set(p, (c = emptyCounts()))
      c[t]!++
      if (!p) break
      p = parent(p)
    }
  }
  return out
}

const withoutMeta = (_k: string, v: unknown) =>
  isObject(v) && META in v ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== META)) : v
const sameJson = (a: unknown, b: string) => JSON.stringify(a, withoutMeta) === b

/**
 * Translates `diff.path` (a before-document path) into a pointer of the merged document: follows renames through the
 * `$diff` rename meta and re-matches array items by the adapter's identity, then by value (docs/architecture/03 §3.6.4).
 */
function translatePath(diff: AsdDiff, merged: unknown, before: unknown, adapter: FormatAdapter): Pointer | undefined {
  let cur: any = merged
  let bcur: any = before
  let ptr: Pointer = ''
  const path = diff.path
  for (let i = 0; i < path.length; i++) {
    const seg = path[i]!
    const last = i === path.length - 1
    if (Array.isArray(cur)) {
      const idx = Number(seg)
      if (last && diff.action === 'add') return join(ptr, idx)
      const bItem = Array.isArray(bcur) ? bcur[idx] : undefined
      let j = -1
      const id = bItem !== undefined ? adapter.identity?.(ptr, bItem) : undefined
      if (id !== undefined) j = cur.findIndex((x: unknown) => adapter.identity!(ptr, x) === id)
      if (j < 0 && bItem !== undefined) {
        const s = JSON.stringify(bItem)
        j = cur.findIndex((x: unknown) => sameJson(x, s))
      }
      if (j < 0 && idx < cur.length) j = idx
      if (j < 0) return undefined
      cur = cur[j]
      bcur = bItem
      ptr = join(ptr, j)
    } else if (isObject(cur)) {
      const key = String(seg)
      let next = key
      if (!(key in cur)) {
        const meta = cur[META]
        const renamed = isObject(meta)
          ? Object.entries(meta).find(([, m]: [string, any]) => m?.action === 'rename' && m.replaced === key)?.[0]
          : undefined
        if (renamed === undefined) return last ? join(ptr, key) : undefined
        next = renamed
      }
      cur = cur[next]
      bcur = isObject(bcur) ? bcur[key] : undefined
      ptr = join(ptr, next)
    } else return undefined
  }
  return ptr
}

/**
 * api-smart-diff reports an annotation change of a declaration (a schema's description) at the declaration only, not at
 * the usages where it compares the declaration's content (its POLICY-57), and its merged document inlines a usage that
 * has other changes: such a usage no longer reaches the declaration through a `$ref`, so the entry that shows it would
 * not count the change, and its line would not mark it. Each `$ref` a change reported at a usage crosses (its path read
 * in the before document) maps that inlined usage to its declaration; the declaration's annotation changes are copied
 * to each such usage, as the other changes are reported there.
 */
function annotationsAtUsages(diffs: readonly AsdDiff[], before: unknown, merged: unknown): AsdDiff[] {
  const usages = new Map<Pointer, (string | number)[][]>()
  const seenUsage = new Set<string>()
  const inline = (path: (string | number)[]): boolean => {
    let v: any = merged
    for (const seg of path) {
      v = v?.[seg as any]
      if (v === undefined) return false
    }
    return isObject(v) && typeof v.$ref !== 'string'
  }
  for (const d of diffs) {
    if (!d.origin) continue
    let cur: any = before
    for (let i = 0; i <= d.path.length && cur !== undefined; i++) {
      for (let hops = 0; isObject(cur) && typeof cur.$ref === 'string' && hops < 32; hops++) {
        const t = cur.$ref.startsWith('#') ? refToPointer(cur.$ref) : undefined
        if (t === undefined) break
        const at = d.path.slice(0, i)
        const key = `${t}\n${toPointer(at)}`
        if (at.length && !seenUsage.has(key) && inline(at)) {
          seenUsage.add(key)
          ;(usages.get(t) ?? usages.set(t, []).get(t)!).push(at)
        }
        cur = get(before, t)
      }
      if (i < d.path.length) cur = cur?.[d.path[i] as any]
    }
  }
  if (!usages.size) return []
  const reported = new Set(diffs.map((d) => `${d.action} ${toPointer(d.path)}`))
  const out: AsdDiff[] = []
  for (const d of diffs) {
    if (d.type !== 'annotation' || d.origin) continue
    const p = toPointer(d.path)
    for (let q = parent(p), n = d.path.length - 1; q; q = parent(q), n--)
      for (const at of usages.get(q) ?? []) {
        const path = [...at, ...d.path.slice(n)]
        const key = `${d.action} ${toPointer(path)}`
        if (reported.has(key)) continue
        reported.add(key)
        out.push({ ...d, path, origin: { before: d.path, after: d.path } })
      }
  }
  return out
}

interface BuildIndexInput {
  merged: unknown
  before: unknown
  /** the after document (classification rules that read it: an enum's openness) */
  after?: unknown
  diffs: AsdDiff[]
  errors?: { kind: string; message: string; path: (string | number)[] }[]
  adapter: FormatAdapter
  compareMs: number
}

/** whether keywords next to `$ref` are ignored by the document's schema dialect (draft-04 to draft-07, OpenAPI 3.0) */
function refSiblingsIgnored(doc: unknown): boolean {
  if (!isObject(doc)) return false
  if (typeof doc.openapi === 'string') return doc.openapi.startsWith('3.0')
  if (doc.asyncapi !== undefined) return true
  return typeof doc.$schema === 'string' && /draft-0[3-7]/.test(doc.$schema)
}

/** a change the reader can never see: a `$comment`, or a keyword next to `$ref` that the dialect ignores */
function invisible(d: AsdDiff, merged: unknown, ignoreSiblings: boolean): boolean {
  const last = d.path[d.path.length - 1]
  if (last === '$comment') return true
  if (!ignoreSiblings || last === '$ref' || d.path.length < 2) return false
  let v: any = merged
  for (const seg of d.path.slice(0, -1)) {
    v = v?.[seg as any]
    if (v === undefined) return false
  }
  return isObject(v) && typeof v.$ref === 'string'
}

export function buildDiffIndex({ merged, before, after, diffs: all, errors = [], adapter, compareMs }: BuildIndexInput): DiffIndexData {
  const t0 = performance.now()
  const ignoreSiblings = refSiblingsIgnored(before)
  // the diff path is a before-document path; the merged document inlines changed references
  const shown = all.filter((d) => !invisible(d, before, ignoreSiblings))
  // (a copy at a usage crosses a `$ref`: not a sibling of one, which `invisible` reads its before path as)
  const diffs = [...shown, ...annotationsAtUsages(shown, before, merged)].map((d) => {
    const t = reclassify(adapter.id, d as any, before, after ?? merged)
    return t && t !== d.type ? { ...d, type: t } : d
  })
  let unresolved = 0
  const changes: ChangeRecord[] = diffs.map((d, id) => {
    let mergedPointer = translatePath(d, merged, before, adapter)
    if (mergedPointer === undefined) unresolved++
    // a rename is reported at the map; the renamed node is the child under its new key
    else if (d.action === 'rename') mergedPointer = join(mergedPointer, String((d as any).after))
    const path = toPointer(d.path)
    const origin = d.origin ? toPointer(d.origin.after.length ? d.origin.after : d.origin.before) : undefined
    return {
      id,
      type: d.type,
      action: d.action,
      description: d.description ?? `${d.action} ${path}`,
      scope: d.scope,
      path,
      origin,
      mergedPointer,
      entries: adapter.entryOf(mergedPointer ?? path, merged),
      dedupeKey: `${d.action} ${origin ?? path}`,
    }
  })

  // marks come from the translated diffs (one per diff: api-smart-diff reports every usage), so the merged document,
  // which inlines each changed $ref at every usage and can be many times the input, is not walked. Engines that fold
  // diffs (ProtoApi) keep extra meta in merged: those documents are walked as well.
  const marks = new Map<Pointer, MarkMeta>()
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i]!
    if (c.mergedPointer === undefined) continue
    const d = diffs[i]! as any
    const prev = marks.get(c.mergedPointer)
    if (prev && typeIndex(prev.type) <= typeIndex(c.type)) continue
    marks.set(c.mergedPointer, {
      action: c.action,
      type: c.type,
      replaced: c.action === 'replace' || c.action === 'rename' ? d.before : undefined,
    })
  }
  if (adapter.foldsDiffs) for (const [p, m] of collectMarks(merged)) if (!marks.has(p)) marks.set(p, m)
  const subtree = subtreeCounts(marks)

  const totals = emptyCounts()
  const totalsDeduped = emptyCounts()
  const seen = new Set<string>()
  for (const c of changes) {
    totals[typeIndex(c.type)]!++
    if (!seen.has(c.dedupeKey)) {
      seen.add(c.dedupeKey)
      totalsDeduped[typeIndex(c.type)]!++
    }
  }

  const outline = adapter.outline(merged)
  // a reference inside a node added or removed as a whole draws its target as part of that one change (the lines show
  // one added or removed block, a single change stop): the target's own changes do not reach the entry through it
  const swallowed = (p: Pointer): boolean => {
    for (let q = p; ; q = parent(q)) {
      const m = marks.get(q)
      if (m && (m.action === 'add' || m.action === 'remove')) return true
      if (!q) return false
    }
  }
  const through = changedThroughRefs(
    merged,
    [...outline.entries.values()].map((e) => e.pointer),
    subtree,
    new Set(adapter.nameOnlyRefKeys ?? []),
    swallowed,
  )
  const entries: [string, EntrySummary][] = []
  const byEntry = new Map<string, number[]>()
  for (const c of changes) for (const e of c.entries) (byEntry.get(e) ?? byEntry.set(e, []).get(e)!).push(c.id)
  // changes inside a referenced type belong to every entry that shows it (counted once per entry)
  const idByPointer = new Map([...outline.entries.values()].map((e) => [e.pointer, e.id]))
  // an entry inside another entry's value (a JSON Schema definition inside the root schema) is that entry's own: its
  // changes reach the outer entry only through references, like any other entry's
  const ownerOf = (p: Pointer): Pointer | undefined => {
    for (let q = p; ; q = parent(q)) {
      if (idByPointer.has(q)) return q
      if (!q) return undefined
    }
  }
  const nested = new Map<Pointer, Pointer[]>()
  for (const p of idByPointer.keys()) {
    if (!p) continue
    const o = ownerOf(parent(p))
    if (o !== undefined) (nested.get(o) ?? nested.set(o, []).get(o)!).push(p)
  }
  const viaRef = new Map<string, Counts>()
  const viaRefIds = new Map<string, Set<number>>()
  if (through.size)
    for (const c of changes) {
      if (c.mergedPointer === undefined) continue
      const users = new Set<string>()
      for (let q = c.mergedPointer; ; q = parent(q)) {
        for (const u of through.get(q) ?? []) {
          const id = idByPointer.get(u)
          if (id && !c.entries.includes(id) && ownerOf(c.mergedPointer) !== u) users.add(id)
        }
        if (!q) break
      }
      for (const id of users) {
        const list = byEntry.get(id) ?? byEntry.set(id, []).get(id)!
        if (list.includes(c.id)) continue
        list.push(c.id)
        ;(viaRefIds.get(id) ?? viaRefIds.set(id, new Set()).get(id)!).add(c.id)
        const counts = viaRef.get(id) ?? viaRef.set(id, emptyCounts()).get(id)!
        counts[typeIndex(c.type)]!++
      }
    }
  for (const e of outline.entries.values()) {
    let status: EntrySummary['status'] = 'unchanged'
    for (const p of e.statusPointers ?? [e.pointer]) {
      // the entry value or one of its containers was added, removed or renamed as a whole
      for (let q = p; ; q = parent(q)) {
        const m = marks.get(q)
        if (m && m.action !== 'replace') {
          status = m.action === 'add' ? 'added' : m.action === 'remove' ? 'removed' : 'renamed'
          break
        }
        if (!q) break
      }
      if (status !== 'unchanged') break
    }
    const counts = addCounts(addCounts(emptyCounts(), subtree.get(e.pointer) ?? emptyCounts()), viaRef.get(e.id) ?? emptyCounts())
    for (const q of nested.get(e.pointer) ?? []) subtree.get(q)?.forEach((n, i) => (counts[i] = counts[i]! - n))
    // changes the adapter attributes to the entry from elsewhere (path-level parameters, global security, servers)
    for (const id of byEntry.get(e.id) ?? []) {
      const c = changes[id]!
      const mp = c.mergedPointer
      if (mp === undefined || ownerOf(mp) === e.pointer) continue
      if (viaRefIds.get(e.id)?.has(id)) continue
      counts[typeIndex(c.type)]!++
    }
    if (status === 'unchanged' && total(counts) > 0) status = 'changed'
    if (status === 'unchanged' && byEntry.has(e.id)) status = 'changed'
    const ids = byEntry.get(e.id) ?? []
    entries.push([e.id, { status, counts, distinct: ids.length ? distinctCounts(ids.map((i) => changes[i]!)) : counts, changes: ids }])
  }

  return {
    marks: [...marks],
    subtree: [...subtree],
    changes,
    entries,
    totals,
    totalsDeduped,
    errors: errors.map((e) => ({ kind: e.kind, message: e.message, path: toPointer(e.path ?? []) })),
    stats: { compareMs, indexMs: performance.now() - t0, marks: marks.size, diffs: diffs.length, unresolved },
  }
}

/**
 * Entries (by pointer) that reach a changed subtree through local `$ref`s, directly or through other references.
 * One walk of the merged document collects the references; the changed targets then propagate backwards along them.
 * `ignore(location)`: a reference that does not carry its target's changes (one inside a node added or removed as a
 * whole, where the target reads as part of that change).
 */
function changedThroughRefs(
  merged: unknown,
  entryPointers: Pointer[],
  subtree: Map<Pointer, Counts>,
  skip = new Set<string>(),
  ignore?: (location: Pointer) => boolean,
): Map<Pointer, Set<Pointer>> {
  const changed = (p: Pointer) => {
    const c = subtree.get(p)
    return !!c && total(c) > 0
  }
  // reference locations and their targets
  const refs: [Pointer, Pointer][] = []
  const targets = new Set<Pointer>()
  const stack: [unknown, Pointer][] = [[merged, '']]
  while (stack.length) {
    const [v, p] = stack.pop()!
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) if (typeof v[i] === 'object' && v[i] !== null) stack.push([v[i], join(p, i)])
      continue
    }
    if (!isObject(v)) continue
    const r = (v as any).$ref
    if (typeof r === 'string' && r.startsWith('#')) {
      const t = refToPointer(r)
      if (t !== undefined && !ignore?.(p)) {
        refs.push([p, t])
        targets.add(t)
      }
    }
    for (const k in v)
      if (k !== META && !skip.has(k) && typeof (v as any)[k] === 'object' && (v as any)[k] !== null) stack.push([(v as any)[k], join(p, k)])
  }
  if (!refs.length) return new Map()
  // nodes: entries and targets; a reference belongs to every node that contains it
  const nodes = new Set<Pointer>([...entryPointers, ...targets])
  const users = new Map<Pointer, Pointer[]>()
  for (const [loc, t] of refs)
    for (let q = loc; ; q = parent(q)) {
      if (nodes.has(q) && q !== t) (users.get(t) ?? users.set(t, []).get(t)!).push(q)
      if (!q) break
    }
  // every changed target and everything that reaches it
  const out = new Map<Pointer, Set<Pointer>>()
  for (const t of targets) {
    if (!changed(t)) continue
    const reach = new Set<Pointer>()
    const queue = [t]
    while (queue.length)
      for (const u of users.get(queue.pop()!) ?? [])
        if (!reach.has(u)) {
          reach.add(u)
          queue.push(u)
        }
    out.set(t, reach)
  }
  return out
}

export const summarize = (d: DiffIndexData): DiffSummaryData => ({
  entries: d.entries,
  totals: d.totals,
  totalsDeduped: d.totalsDeduped,
  errors: d.errors,
  stats: d.stats,
})

export const hydrateSummary = (d: DiffSummaryData): DiffSummary => ({
  entries: new Map(d.entries),
  totals: d.totals,
  totalsDeduped: d.totalsDeduped,
  errors: d.errors,
  stats: d.stats,
})

/**
 * Marks by pointer, sorted, so the marks inside a subtree are one binary-searched range: every descendant of `p`
 * starts with `p/`, and those strings sort between `p/` and `p0` ("0" follows "/").
 */
export class MarkLookup {
  private sorted: Pointer[]
  constructor(private marks: Map<Pointer, MarkMeta>) {
    this.sorted = [...marks.keys()].sort()
  }
  private lower(x: string): number {
    let lo = 0
    let hi = this.sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.sorted[mid]! < x) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  at(p: Pointer): MarkMeta | undefined {
    return this.marks.get(p)
  }
  within(pointers: Iterable<Pointer>): [Pointer, MarkMeta][] {
    const out = new Map<Pointer, MarkMeta>()
    for (const p of pointers) {
      const own = this.marks.get(p)
      if (own) out.set(p, own)
      const end = this.lower(`${p}0`)
      for (let i = this.lower(`${p}/`); i < end; i++) out.set(this.sorted[i]!, this.marks.get(this.sorted[i]!)!)
    }
    return [...out]
  }
}

/** changes per type, each change once at its most severe type (the types of `groupChanges`' groups) */
function distinctCounts(changes: readonly ChangeRecord[]): Counts {
  const type = new Map<string, DiffType>()
  for (const c of changes) {
    const t = type.get(c.dedupeKey)
    if (t === undefined || typeIndex(c.type) < typeIndex(t)) type.set(c.dedupeKey, c.type)
  }
  const out = emptyCounts()
  for (const t of type.values()) out[typeIndex(t)]!++
  return out
}

/** the same change at many usages becomes one group (most entries have a handful; a huge operation can have thousands) */
export function groupChanges(changes: ChangeRecord[], maxPointers = 25): ChangeGroup[] {
  const groups = new Map<string, ChangeGroup>()
  for (const c of changes) {
    let g = groups.get(c.dedupeKey)
    if (!g) {
      g = {
        key: c.dedupeKey,
        type: c.type,
        action: c.action,
        description: c.description,
        scope: c.scope,
        origin: c.origin,
        path: c.path,
        ...(c.address !== undefined ? { address: c.address } : {}),
        count: 0,
        pointers: [],
      }
      groups.set(c.dedupeKey, g)
    }
    g.count++
    if (typeIndex(c.type) < typeIndex(g.type)) g.type = c.type
    if (c.mergedPointer === undefined) g.unresolved = true
    else if (g.pointers.length < maxPointers) g.pointers.push(c.mergedPointer)
  }
  return [...groups.values()]
}

/** marks of the slice's copied containers, counts of its stubs, grouped changes of the entry */
export function entryDiff(
  lookup: MarkLookup,
  subtree: Map<Pointer, Counts>,
  slice: SliceResult,
  changes: ChangeRecord[] | undefined,
): EntryDiffData {
  const marks: [Pointer, MarkMeta][] = []
  for (const [p, m] of lookup.within([...slice.roots, ...(slice.shared ?? [])])) if (slice.copied.has(parent(p))) marks.push([p, m])
  // whole-container marks above a root (a path item renamed, a channel added): they decide how the entry reads
  const seen = new Set(marks.map(([p]) => p))
  // the root's own mark (a definition replaced as a whole: `true` to a schema), whatever its container
  for (const r of slice.roots) {
    const m = lookup.at(r)
    if (m && !seen.has(r)) {
      seen.add(r)
      marks.push([r, m])
    }
  }
  for (const r of slice.roots)
    for (let q = parent(r); q; q = parent(q)) {
      const m = lookup.at(q)
      if (m && m.action !== 'replace' && !seen.has(q)) {
        seen.add(q)
        marks.push([q, m])
      }
    }
  const stubs: [Pointer, Counts][] = []
  for (const p of slice.stubs) {
    const c = subtree.get(p)
    if (c) stubs.push([p, c])
  }
  return { marks, stubs, groups: changes ? groupChanges(changes) : [] }
}

function addAlong(subtree: Map<Pointer, Counts>, ptr: Pointer, c: Counts): void {
  for (let p = ptr; ; p = parent(p)) {
    let t = subtree.get(p)
    if (!t) subtree.set(p, (t = emptyCounts()))
    addCounts(t, c)
    if (!p) break
  }
}

function recount(d: DiffMarks): void {
  d.subtree = subtreeCounts(d.marks)
  for (const [p, c] of d.stubs) addAlong(d.subtree, p, c)
}

export function hydrateEntryDiff(d: EntryDiffData): DiffMarks {
  const out: DiffMarks = { marks: new Map(d.marks), stubs: new Map(d.stubs), subtree: new Map(), groups: d.groups }
  recount(out)
  return out
}

/**
 * Merges the diff of a fetched subtree incrementally: the counts of the stubs it replaced (among the grafted roots)
 * come off, its marks and its own stubs go on. Cost is proportional to the fetched part, not to the entry.
 */
export function mergeEntryDiff(into: DiffMarks, d: EntryDiffData, grafted: Iterable<Pointer>, isStill: (p: Pointer) => boolean): void {
  for (const p of grafted) {
    const c = into.stubs.get(p)
    if (!c || isStill(p)) continue
    into.stubs.delete(p)
    addAlong(into.subtree, p, c.map((x) => -x) as Counts)
  }
  for (const [p, m] of d.marks) {
    if (into.marks.has(p)) continue
    into.marks.set(p, m)
    const one = emptyCounts()
    one[typeIndex(m.type)] = 1
    addAlong(into.subtree, p, one)
  }
  for (const [p, c] of d.stubs) {
    if (into.stubs.has(p)) continue
    into.stubs.set(p, c)
    addAlong(into.subtree, p, c)
  }
}
