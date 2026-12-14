/**
 * The lines of one entry: slice → row model (parts not sent yet loaded and grafted) → names of both versions → lines.
 * One pipeline for the viewer's single display, its stacked display and the fixture generators, so the checks test
 * exactly what the viewer draws. Where the slices come from is the caller's: the worker client in the viewer, the
 * worker handler in scripts.
 */
import { mergeEntryDiff } from '../core/diff-index'
import { DIFF_TYPES, total } from '../core/diff-types'
import { get } from '../core/pointer'
import { loadProtoParser, protoTexts } from '../core/proto-parse'
import { RowModel } from '../core/rows'
import { graft, isStub } from '../core/slice'
import type {
  DiffMarks,
  DiffSummary,
  EntryDiffData,
  EntryRef,
  EntryView,
  FormatAdapter,
  FormatId,
  Outline,
  Pointer,
  Problem,
} from '../core/types'
import { fromRows, fromRowsChunks, type RowsInput, rowNames, rowValues, streams } from './adapters/from-rows'
import type { Line } from './model'

/** which document of a session: the merged diff, or one side */
export type DocKey = 'merged' | 'before' | 'after'

/** an entry's slice: its part of the document, its change marks (merged document) and its converter problems */
interface EntrySlice {
  doc: unknown
  diff?: DiffMarks
  problems?: Problem[]
}

export interface EntrySource {
  format: FormatId
  adapter: FormatAdapter
  outlines: Partial<Record<DocKey, Outline>>
  summary?: DiffSummary
  /** the slice of an entry (a caller may cache it: parts loaded later are grafted into the same object) */
  slice(key: DocKey, id: string): Promise<EntrySlice>
  /** the parts of a document not sent with a slice (stubs), and their change marks */
  subtree(key: DocKey, pointers: Pointer[]): Promise<{ doc: unknown; diff?: EntryDiffData; roots: Pointer[] } | undefined>
  /**
   * The slice at once, where the documents are in process (the worker): with `lazyNames` the names of both versions are
   * read while the lines are built, the before / after rows built only as far as the lines ask (the worker's lines request).
   */
  sliceSync?(key: DocKey, id: string): EntrySlice
  /** whether a document has the entry (default: its outline lists it); the worker answers for node entries too */
  has?(key: DocKey, id: string): boolean
}

/** a node entry (`node:<pointer>`, src/worker/nodes.ts): a value drawn as a type, its status from the marks on it */
const NODE_KIND = 'node'
function nodeViewOf(entry: EntryRef, doc: unknown): EntryView | undefined {
  const value = get(doc, entry.pointer)
  if (value === undefined) return undefined
  return {
    ref: entry,
    header: { title: entry.title, path: `#${entry.pointer}` },
    sections: [
      {
        id: 'schema',
        title: 'Schema',
        kind: 'nodes',
        nodes: [{ key: 'schema', label: entry.title, pointer: entry.pointer, value, role: 'schema' }],
      },
    ],
  }
}
const viewOf = (src: EntrySource, entry: EntryRef, doc: unknown): EntryView | undefined =>
  entry.kind === NODE_KIND ? nodeViewOf(entry, doc) : src.adapter.entry(doc, entry.id)
/** a node added or removed as a whole: the mark on it or on a container above it */
function nodeStatus(diff: DiffMarks | undefined, p: Pointer): 'added' | 'removed' | undefined {
  if (!diff) return undefined
  for (let q = p; ; q = q.slice(0, Math.max(0, q.lastIndexOf('/')))) {
    const a = diff.marks.get(q)?.action
    if (a === 'add') return 'added'
    if (a === 'remove') return 'removed'
    if (!q) return undefined
  }
}

interface EntryLinesOptions {
  /** the document: 'merged' draws the changes */
  key: DocKey
  /** rows the reader opened on demand (cycles, repeats, deeper levels): laid out in place */
  opened?: ReadonlySet<string>
  /** open every repeated type in place too (static fixtures, which cannot open anything on demand) */
  expandRepeats?: boolean
  /** levels opened at the start (default 8) */
  expandDepth?: number
  /** lines at most, the rest cut per section (default: no limit; the viewer draws only the lines in view) */
  maxLines?: number
  /** a schema entry gets a generated example line (design 002 D-18) */
  schemaExamples?: boolean
  /** false once the result is no longer wanted (the reader moved on): the work stops early */
  isCurrent?: () => boolean
  /**
   * B+C (C2 in part): the names of both versions are looked up lazily while the lines are built, from before / after
   * row models pumped in document order as far as each lookup needs (needs `EntrySource.sliceSync`).
   */
  lazyNames?: boolean
  /**
   * Time slicing (the viewer without a worker): the rows are built in slices of a few ms with `pace()` awaited
   * between them, so building a huge entry never blocks the page for long.
   */
  pace?: () => Promise<void>
}

export interface EntryLines {
  lines: Line[]
  slice: EntrySlice
  view: EntryView
}

/** the rows of an entry as a reader sees them: open to a depth, each type laid out once, opened rows laid out in place */
export function readerRows(
  adapter: FormatAdapter,
  view: EntryView,
  doc: unknown,
  diff: DiffMarks | undefined,
  o: Pick<EntryLinesOptions, 'opened' | 'expandRepeats' | 'expandDepth'> = {},
  progressive = false,
): RowModel {
  const expanded = new Map<string, boolean>()
  for (const id of o.opened ?? []) expanded.set(id, true)
  const state = {
    diff,
    filters: new Set(DIFF_TYPES),
    hideUnchanged: false,
    detailed: true,
    expanded,
    revealed: new Set<string>(),
    expandDepth: o.expandDepth ?? 8,
    unroll: o.opened,
    ...(adapter.nameOnlyRefKeys ? { nameOnlyRefKeys: new Set(adapter.nameOnlyRefKeys) } : {}),
  }
  const m = new RowModel(view, doc, adapter.dialect, state, progressive)
  // static output: repeated types open in place, a few rounds (each round can reveal more repeats)
  for (let pass = 0; o.expandRepeats && pass < 6; pass++) {
    const repeats = m.rows.filter((r) => r.kind === 'node' && r.repeat && r.expandable && !r.expanded && !r.stub)
    if (!repeats.length) break
    for (const r of repeats) state.expanded.set(r.id, true)
    m.setState({})
  }
  return m
}

/** the reader's rows; with `o.pace`, built a few ms at a time with the page let run between */
async function pacedRows(
  adapter: FormatAdapter,
  view: EntryView,
  doc: unknown,
  diff: DiffMarks | undefined,
  o: EntryLinesOptions,
): Promise<RowModel> {
  if (!o.pace || o.expandRepeats) return readerRows(adapter, view, doc, diff, o)
  const m = readerRows(adapter, view, doc, diff, o, true)
  while (!m.pump(performance.now() + 8)) await o.pace()
  return m
}

/** the rows of one version built progressively (no repeats opened in place): a lazy name lookup pumps them */
function readerRowsProgressive(adapter: FormatAdapter, view: EntryView, doc: unknown, o: EntryLinesOptions): RowModel {
  const expanded = new Map<string, boolean>()
  for (const id of o.opened ?? []) expanded.set(id, true)
  const state = {
    diff: undefined,
    filters: new Set(DIFF_TYPES),
    hideUnchanged: false,
    detailed: true,
    expanded,
    revealed: new Set<string>(),
    expandDepth: o.expandDepth ?? 8,
    unroll: o.opened,
  }
  return new RowModel(view, doc, adapter.dialect, state, true)
}

/**
 * One version's names and values by row id, read lazily (B+C, C2 in part): the version's slice and row model are made
 * at the first lookup, and the rows are built only until the id asked for appears, or the nearest of its ancestors
 * that this version has is complete without it. (An id the merged document marks added or removed is still looked up:
 * a renumbered Protobuf field is removed under its old number and still in the other version.)
 */
class LazySide {
  private model: RowModel | undefined | null
  private seen = 0
  private nameMap = new Map<string, string>()
  private valueMap = new Map<string, unknown>()
  readonly names: Map<string, string>
  readonly values: Map<string, unknown>
  constructor(private make: () => RowModel | undefined) {
    const self = this
    this.names = {
      get: (id: string) => self.lookup(id, self.nameMap),
      get size() {
        self.until(() => self.nameMap.size > 0)
        return self.nameMap.size
      },
    } as unknown as Map<string, string>
    this.values = {
      get: (id: string) => self.lookup(id, self.valueMap),
      get size() {
        return self.valueMap.size
      },
    } as unknown as Map<string, unknown>
  }

  private lookup<V>(id: string, map: Map<string, V>): V | undefined {
    if (map.has(id) || this.model === null) return map.get(id)
    this.until(() => this.seenIds.has(id) || this.passed(id))
    return map.get(id)
  }

  /** ids seen: false while the row's subtree is still being built, true once a row after it left it */
  private seenIds = new Map<string, boolean>()
  private open: { id: string; depth: number }[] = []

  /** the nearest ancestor of `id` this version has is complete without it: the version has no such row */
  private passed(id: string): boolean {
    for (let at = id.lastIndexOf('/'); at > 0; at = id.lastIndexOf('/', at - 1)) {
      const done = this.seenIds.get(id.slice(0, at))
      if (done !== undefined) return done
    }
    return false
  }

  /** pump the rows until `stop` holds or they are all built */
  private until(stop: () => boolean) {
    if (this.model === undefined) this.model = this.make() ?? null
    const m = this.model
    if (!m) return
    for (;;) {
      if (stop()) return
      const rows = m.rows
      for (; this.seen < rows.length; this.seen++) {
        const r = rows[this.seen]!
        if (r.kind !== 'node') continue
        // rows are in document order: a row closes the subtrees of the open rows at its depth or deeper
        while (this.open.length && this.open[this.open.length - 1]!.depth >= r.depth) this.seenIds.set(this.open.pop()!.id, true)
        this.open.push({ id: r.id, depth: r.depth })
        this.seenIds.set(r.id, false)
        // as rowNames / rowValues: a later row with the same id wins
        if (r.refName) this.nameMap.set(r.id, r.refName)
        this.valueMap.set(r.id, r.value)
      }
      if (stop()) return
      if (!m.building) {
        for (const o of this.open) this.seenIds.set(o.id, true)
        this.open.length = 0
        this.model = null
        return
      }
      m.advance(64)
    }
  }
}

/** build the lines of `entry` in the document `o.key`; undefined when the entry has no view or the work was abandoned */
export async function buildEntryLines(src: EntrySource, entry: EntryRef, o: EntryLinesOptions): Promise<EntryLines | undefined> {
  const p = await prepareEntry(src, entry, o)
  return p && { lines: fromRows(p.input), slice: p.slice, view: p.view }
}

/** the lines of an entry as chunks in document order (option C: the first lines can be drawn before the rest exist) */
interface EntryLineStream {
  slice: EntrySlice
  view: EntryView
  /** lines expected in all (the entry's rows: rows and lines are within a few percent of each other), for a scroll height */
  estimate: number
  /** whether the entry comes in more than one chunk (an entry with a line cap comes in one) */
  streamed: boolean
  /** the entry has responses (from its sections, before any line exists): the layout places the Request heading at once */
  responses: boolean
  /** the chunks; pull them one at a time (each is built when asked for) */
  chunks: Generator<Line[], void, void>
  /** what the structure needs before the lines exist (B+C: the layout runs per chunk), read from the rows */
  facts: StreamFacts
}

/**
 * Facts of the whole entry read from its rows before any line exists, for a
 * structure built chunk by chunk: the response sections in order (which one the Responses switch shows first) and
 * whether the entry has problems (the Problems line goes in the first chunk).
 */
interface StreamFacts {
  responses: { changed: boolean; removed: boolean }[]
  problems: boolean
}

function streamFacts(input: RowsInput): StreamFacts {
  const whole = !!input.diff && (input.status === 'added' || input.status === 'removed')
  const responses: StreamFacts['responses'] = []
  for (const r of input.rows) {
    if (r.kind !== 'section' || !r.section?.id.startsWith('response-')) continue
    const a = r.mark?.action
    responses.push({ changed: whole || (!!input.diff && (a === 'add' || a === 'remove' || total(r.counts) > 0)), removed: a === 'remove' })
  }
  return { responses, problems: (input.problems?.length ?? 0) > 0 }
}

/** the same lines as buildEntryLines, as a stream of chunks of about `chunk` lines (the rows and names are built first) */
export async function streamEntryLines(
  src: EntrySource,
  entry: EntryRef,
  o: EntryLinesOptions & { chunk?: number },
): Promise<EntryLineStream | undefined> {
  const p = await prepareEntry(src, entry, o)
  if (!p) return undefined
  return {
    slice: p.slice,
    view: p.view,
    estimate: p.input.rows.length,
    streamed: streams(p.input),
    responses: p.view.sections.some((s) => s.id.startsWith('response-')),
    chunks: fromRowsChunks(p.input, o.chunk),
    facts: streamFacts(p.input),
  }
}

/** everything the converter reads for an entry: slice, rows (parts not sent yet loaded), names of both versions */
async function prepareEntry(
  src: EntrySource,
  entry: EntryRef,
  o: EntryLinesOptions,
): Promise<{ input: RowsInput; slice: EntrySlice; view: EntryView } | undefined> {
  const current = o.isCurrent ?? (() => true)
  const sl = await src.slice(o.key, entry.id)
  if (!current()) return undefined
  const view = viewOf(src, entry, sl.doc)
  if (!view) return undefined
  const diff = o.key === 'merged' ? sl.diff : undefined
  let m = await pacedRows(src.adapter, view, sl.doc, diff, o)
  // parts not sent with the slice: load them into it, lay out again, until none is left (a round that resolves
  // nothing ends it)
  for (let seen = ''; ;) {
    const stubs = [...new Set(m.rows.filter((r) => r.stub).map((r) => r.stub!))]
    const sig = stubs.join('\n')
    if (!stubs.length || sig === seen) break
    seen = sig
    const res = await src.subtree(o.key, stubs)
    if (!current()) return undefined
    if (!res) break
    graft(sl.doc, res.doc)
    if (diff && res.diff) mergeEntryDiff(diff, res.diff, res.roots, (p) => isStub(get(sl.doc, p)))
    m = await pacedRows(src.adapter, view, sl.doc, diff, o)
  }
  // a comparison reads the names and values of both versions (the merged document inlines changed references)
  let names: Parameters<typeof fromRows>[0]['names']
  if (o.key === 'merged' && src.summary && o.lazyNames && src.sliceSync) {
    const side = (k: 'before' | 'after') =>
      (src.has ? src.has(k, entry.id) : src.outlines[k]?.entries.has(entry.id))
        ? new LazySide(() => {
            const s2 = src.sliceSync!(k, entry.id)
            const v = viewOf(src, entry, s2.doc)
            return v ? readerRowsProgressive(src.adapter, v, s2.doc, o) : undefined
          })
        : undefined
    const b = side('before')
    const a = side('after')
    names = { before: b?.names, after: a?.names, afterValues: a?.values }
  } else if (o.key === 'merged' && src.summary) {
    const side = async (k: 'before' | 'after') => {
      if (!(src.has ? src.has(k, entry.id) : src.outlines[k]?.entries.has(entry.id))) return undefined
      const s2 = await src.slice(k, entry.id)
      const v = viewOf(src, entry, s2.doc)
      return v ? readerRows(src.adapter, v, s2.doc, undefined, o).rows : undefined
    }
    const [b, a] = await Promise.all([side('before'), side('after')])
    if (!current()) return undefined
    names = { before: b && rowNames(b), after: a && rowNames(a), afterValues: a && rowValues(a) }
  }
  // a comparison's examples made from a schema: from each version's own slice (read once, when one is made)
  let sideDocs: RowsInput['sideDocs']
  if (o.key === 'merged') {
    const has = (k: 'before' | 'after') => (src.has ? src.has(k, entry.id) : src.outlines[k]?.entries.has(entry.id))
    const docs = new Map<'before' | 'after', unknown>()
    if (!src.sliceSync) {
      // no synchronous slices: both read now
      for (const k of ['before', 'after'] as const) docs.set(k, has(k) ? (await src.slice(k, entry.id)).doc : undefined)
      if (!current()) return undefined
    }
    sideDocs = (k) => {
      if (!docs.has(k)) docs.set(k, has(k) ? src.sliceSync!(k, entry.id).doc : undefined)
      return docs.get(k)
    }
  }
  // a Protobuf payload is parsed while its lines are built: load the parser first (once, only when one is there)
  const protos = src.format === 'asyncapi' || src.format === 'openapi' ? protoTexts(m.document) : []
  if (protos.length) {
    await loadProtoParser(protos)
    if (!current()) return undefined
  }
  const status =
    o.key !== 'merged' ? undefined : entry.kind === NODE_KIND ? nodeStatus(diff, entry.pointer) : src.summary?.entries.get(entry.id)?.status
  const input: RowsInput = {
    format: src.format,
    view,
    rows: m.rows,
    doc: m.document,
    diff,
    problems: sl.problems,
    status,
    names,
    ...(sideDocs ? { sideDocs } : {}),
    ...(o.schemaExamples ? { schemaExamples: true } : {}),
    maxLines: o.maxLines ?? Infinity,
  }
  return { input, slice: sl, view }
}
