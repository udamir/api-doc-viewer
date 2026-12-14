/**
 * The lines request: an entry's lines are built here, in document order, and
 * each chunk's structure (StructureBuilder, for the variant asked) is sent to the page as columns, the buffers
 * transferred. Nothing of the entry crosses to the page but the structure.
 *
 * An entry's production (its lines so far, their keys, the producer while it runs) is kept for the last entries: a
 * request for another variant of the same entry, or one cancelled half-way and asked again, replays the lines
 * produced and goes on with the producer. A part opened on demand builds the entry again with that row laid out; the
 * lines that were there keep their keys (a diff against the production before), the new ones take keys from 2^30 up,
 * so the page's state stays on its lines.
 *
 * Between chunks the loop yields to the event loop: a cancel (or a newer request) is read there.
 */
import { hydrateEntryDiff } from '../core/diff-index'
import type { ChangeGroup, EntryRef, Problem } from '../core/types'
import { buildEntryLines, type DocKey, type EntrySource, streamEntryLines } from '../lines/entry-lines'
import { ExampleCollector } from '../lines/examples'
import type { Line } from '../lines/model'
import { documentTitle, type ProblemCounts, problemCounts, sectionParts } from '../lines/parts'
import { PART_KEYS } from '../lines/store/store'
import { chunkBuffers, type StoreChunk, StructureBuilder, type StructureFacts } from '../lines/store/structure'
import type { DiffSummary, FormatAdapter, FormatId, Outline } from '../core/types'
import { refToPointer } from '../core/pointer'
import { LINE_PTRS } from '../lines/adapters/from-rows/context'
import type {
  EntryInfoResponse,
  ErrorResponse,
  ExamplesResponse,
  LinesChunk,
  LinesDone,
  LocatedResponse,
  ReadAnswer,
  ReadAsk,
  Request,
  Response,
} from './protocol'

/** what the lines request reads of the worker's session */
export interface LinesSession {
  format: FormatId
  adapter: FormatAdapter
  outlines: Partial<Record<DocKey, Outline>>
  summary?: DiffSummary
  /** a new load or comparison: what was kept of the previous one is dropped */
  gen: number
  /** a workspace: the file read (its productions are kept beside the other files') */
  file?: string
  /** the whole slice of an entry, in process */
  slice(doc: DocKey, entry: string): Response
  /** an entry of a document's outline, or a node entry (`node:<pointer>`, a value drawn as a type) */
  entry(doc: DocKey, id: string): EntryRef | undefined
  /** the productions kept for this session's handler (default: the module's) */
  cache?: LinesCache
  /** the value at a pointer of a document (locate reads the field a `required` item names) */
  value?(doc: DocKey, pointer: string): unknown
}

/** an entry's lines as they are produced (all of them once `done`) */
interface Production {
  lines: Line[]
  keys: number[]
  gen?: Generator<Line[], void, void>
  done: boolean
  estimate: number
  facts: StructureFacts
  groups: ChangeGroup[]
  examples: ExampleCollector
  problems: ProblemCounts
  /** the next key of the range lines inserted by a part opened on demand take */
  nextKey: number
  /** a stack's parts (a document entry): their lines, titled */
  parts?: { n: number; title: string; subtitle?: string; lines: Line[] }[]
  docTitle?: { text: string; version?: string }
  /** the entry's slice problems (a Protobuf file's declarations count theirs) */
  sliceProblems?: Problem[]
  sliceDoc?: unknown
}

const KEEP = 4

/** the productions of one handler (the worker's, or one page-mode session's) */
export class LinesCache {
  readonly productions = new Map<string, Production>()
  /** a request's production key without the parts opened: the production of the same entry before a part opened */
  readonly latest = new Map<string, string>()
  generation = -1
  drop() {
    this.productions.clear()
    this.latest.clear()
  }
}
export const defaultCache = new LinesCache()

/** streams to stop between chunks (a cancel is read as soon as it arrives, outside the queue); request ids are unique per page */
export const cancelled = new Set<number>()

/** drop everything kept for a session that ended (a new load) */
export function dropProductions(cache: LinesCache = defaultCache) {
  cache.drop()
}

/** a macrotask break: messages that arrived (a cancel) are read before the next chunk */
export const pause = (): Promise<void> =>
  typeof MessageChannel !== 'undefined'
    ? new Promise((r) => {
        const ch = new MessageChannel()
        ch.port1.onmessage = () => {
          ch.port1.close()
          r()
        }
        ch.port2.postMessage(0)
      })
    : new Promise((r) => setTimeout(r, 0))

const lineSig = (l: Line): string => {
  // option strips are numbered per conversion: their numbers are not compared
  const { group: _g, opts: _o, ...rest } = l
  return JSON.stringify(rest)
}

/**
 * Keys of a production built again with a part opened: the lines before and after the change keep the keys they had
 * (compared without strip numbers); in the changed range a line keeps its key when the same line comes in the same
 * order (a greedy match by content), the line where the change starts keeps its key when it is the same field (the
 * part's own line, now open), and the other lines take new keys from the part range.
 */
function rekey(prev: Production, lines: Line[], next: Production) {
  const a = prev.lines
  const n = Math.min(a.length, lines.length)
  const sa = a.map(lineSig)
  const sb = lines.map(lineSig)
  let pre = 0
  while (pre < n && sa[pre] === sb[pre]) pre++
  let suf = 0
  while (suf < n - pre && sa[a.length - 1 - suf] === sb[lines.length - 1 - suf]) suf++
  const keys: number[] = new Array(lines.length)
  for (let i = 0; i < pre; i++) keys[i] = prev.keys[i]!
  for (let i = 0; i < suf; i++) keys[lines.length - 1 - i] = prev.keys[a.length - 1 - i]!
  // the changed range: old lines by content, in order
  const oldEnd = a.length - suf
  const byS = new Map<string, { at: number[]; k: number }>()
  for (let i = pre; i < oldEnd; i++) {
    const e = byS.get(sa[i]!)
    if (e) e.at.push(i)
    else byS.set(sa[i]!, { at: [i], k: 0 })
  }
  next.nextKey = prev.nextKey
  let last = pre - 1
  const same = (x: Line, y: Line) =>
    x.depth === y.depth && x.tokens[0]?.kind === y.tokens[0]?.kind && x.tokens[0]?.text === y.tokens[0]?.text
  for (let j = pre; j < lines.length - suf; j++) {
    const e = byS.get(sb[j]!)
    if (e) while (e.k < e.at.length && e.at[e.k]! <= last) e.k++
    if (e && e.k < e.at.length) {
      last = e.at[e.k++]!
      keys[j] = prev.keys[last]!
    } else if (j === pre && pre < oldEnd && same(a[pre]!, lines[pre]!)) {
      last = pre
      keys[j] = prev.keys[pre]!
    } else keys[j] = next.nextKey++
  }
  next.keys = keys
}

async function production(
  req: Extract<Request, { type: 'lines' | 'entryInfo' | 'examples' | 'locate' }>,
  ss: LinesSession,
  o: LinesLoopOptions = {},
): Promise<Production | string> {
  const cache = ss.cache ?? defaultCache
  const { productions, latest } = cache
  if (ss.gen !== cache.generation) {
    cache.generation = ss.gen
    cache.drop()
  }
  const opened = req.type === 'lines' || req.type === 'examples' || req.type === 'locate' ? [...req.opened].sort() : []
  // a workspace's files share the cache: their productions are told apart by file
  // schema examples (design 002 D-18) make another production of a schema entry: the lines and the examples agree
  const schemaExamples = req.type !== 'entryInfo' && req.schemaExamples === true
  const base = (ss.file !== undefined ? [ss.file, req.doc, req.entry] : [req.doc, req.entry]).join('|') + (schemaExamples ? '|x' : '')
  const ck = base + '|' + opened.join('\n')
  const hit = productions.get(ck)
  if (hit) {
    productions.delete(ck)
    productions.set(ck, hit)
    return hit
  }
  const entry = ss.entry(req.doc, req.entry)
  if (!entry) return `no entry ${req.entry}`
  let groups: ChangeGroup[] = []
  let sliceProblems: Problem[] | undefined
  let sliceDoc: unknown
  const sliceSync = (key: DocKey, id: string) => {
    const r = ss.slice(key, id)
    if (r.type !== 'slice') throw new Error(r.type === 'error' ? r.message : 'no slice')
    const diff = r.diff ? hydrateEntryDiff(r.diff) : undefined
    if (key === req.doc && id === req.entry) {
      groups = diff?.groups ?? []
      sliceProblems = r.problems
      sliceDoc = r.doc
    }
    return { doc: r.doc, diff, problems: r.problems }
  }
  const src: EntrySource = {
    format: ss.format,
    adapter: ss.adapter,
    outlines: ss.outlines,
    summary: ss.summary,
    slice: async (key, id) => sliceSync(key, id),
    sliceSync,
    // whole slices: nothing is left to load
    subtree: async () => undefined,
  }
  const prevKey = latest.get(base)
  const prev = prevKey && prevKey !== ck ? productions.get(prevKey) : undefined
  const p: Production = {
    lines: [],
    keys: [],
    done: false,
    estimate: 0,
    facts: {},
    groups: [],
    examples: new ExampleCollector(),
    problems: { errors: 0, warnings: 0 },
    nextKey: PART_KEYS,
  }
  const set = new Set(opened)
  if (entry.kind === 'document' || prev?.done) {
    // a document is split into parts (one chunk each); a part opened on demand is built whole and keyed against the
    // production before it
    const built = await buildEntryLines(src, entry, {
      key: req.doc,
      opened: set,
      lazyNames: true,
      ...(schemaExamples ? { schemaExamples } : {}),
      ...(o.page ? { pace: pause } : {}),
    })
    if (!built) return `no lines for ${req.entry}`
    p.lines = built.lines
    if (prev?.done && entry.kind !== 'document') rekey(prev, built.lines, p)
    else p.keys = built.lines.map((_l, i) => i)
    p.done = true
    p.estimate = built.lines.length
    p.examples.push(built.lines)
    problemCounts(built.lines, p.problems)
    if (entry.kind === 'document') {
      p.parts = sectionParts(built.lines)
      p.docTitle = documentTitle(p.parts)
    }
  } else {
    const st = await streamEntryLines(src, entry, {
      key: req.doc,
      opened: set,
      chunk: 64,
      lazyNames: true,
      ...(schemaExamples ? { schemaExamples } : {}),
      ...(o.page ? { pace: pause } : {}),
    })
    if (!st) return `no lines for ${req.entry}`
    p.gen = st.chunks
    p.estimate = st.estimate
    p.facts = { responses: st.facts.responses.length > 0, responseGroups: st.facts.responses }
  }
  p.groups = groups
  p.sliceProblems = sliceProblems
  p.sliceDoc = sliceDoc
  productions.set(ck, p)
  latest.set(base, ck)
  while (productions.size > KEEP) productions.delete(productions.keys().next().value!)
  return p
}

/** pull the producer's next batch into the production; false when it ended */
function produce(p: Production): boolean {
  if (p.done || !p.gen) return false
  const r = p.gen.next()
  if (r.done) {
    p.done = true
    p.gen = undefined
    return false
  }
  for (const l of r.value) {
    p.keys.push(p.lines.length)
    p.lines.push(l)
  }
  p.examples.push(r.value)
  problemCounts(r.value, p.problems)
  return true
}

export interface LinesLoopOptions {
  /** yield to the event loop between chunks (a cancel is read there); false in tests */
  pause?: boolean
  /** the page runs the loop (no worker): chunks are cut by a time budget so no task is long */
  page?: boolean
  /** a workspace load: the host's reader, through the page (a set's misses, an embed's entry) */
  read?: (ask: ReadAsk) => Promise<ReadAnswer>
}

/**
 * Stream an entry's structure for a variant: chunks of the lines produced (first a small one, so the first lines
 * are drawn soon), each pushed through a StructureBuilder and sent; then the end.
 */
export async function handleLines(
  req: Extract<Request, { type: 'lines' }>,
  ss: LinesSession,
  emit: (res: LinesChunk) => void,
  o: LinesLoopOptions = {},
): Promise<LinesDone | ErrorResponse> {
  const t0 = performance.now()
  const stop = () => cancelled.has(req.id)
  try {
    const pr = await production(req, ss, o)
    if (typeof pr === 'string') return { id: req.id, type: 'error', kind: 'lines', message: pr }
    const p = pr
    const prepareMs = performance.now() - t0
    // a document's part: its own lines, one chunk
    let lines = p.lines
    let keys = p.keys
    if (req.part !== undefined) {
      const part = p.parts?.[req.part]
      if (!part) return { id: req.id, type: 'error', kind: 'lines', message: `no part ${req.part} of ${req.entry}` }
      lines = part.lines
      keys = part.lines.map((_l, i) => i)
    }
    const b = new StructureBuilder(req.variant, p.facts)
    const ms = { prepare: prepareMs, produce: 0, structure: 0 }
    let chunks = 0
    let sentExamples = -1
    const send = (from: number, to: number, done: boolean) => {
      const a = performance.now()
      const chunk: StoreChunk = b.push(lines.slice(from, to), done, keys.slice(from, to))
      ms.structure += performance.now() - a
      const ex = p.examples.version !== sentExamples
      sentExamples = p.examples.version
      emit({
        id: req.id,
        type: 'linesChunk',
        chunk,
        estimate: req.part !== undefined ? lines.length : Math.max(p.estimate, p.lines.length),
        ...(chunks === 0 ? { groups: p.groups } : {}),
        ...(ex && req.part === undefined ? { examples: p.examples.items } : {}),
        ms: { since: performance.now() - t0, ...(chunks === 0 ? { prepare: prepareMs } : {}) },
      })
      chunks++
    }
    const first = req.first ?? 400
    const size = req.chunk ?? 2000
    // in the worker a chunk is cut at its size or after 40 ms of production; on the page after 8 ms (one task each)
    const budget = o.page ? 8 : 40
    let at = 0
    for (;;) {
      if (stop()) break
      const want = chunks === 0 ? first : size
      if (req.part === undefined) {
        const t = performance.now()
        while (!p.done && p.lines.length - at < want) {
          if (p.lines.length > at && performance.now() - t >= budget) break
          const a = performance.now()
          produce(p)
          ms.produce += performance.now() - a
        }
        lines = p.lines
        keys = p.keys
      }
      const to = Math.min(lines.length, at + want)
      const last = (req.part !== undefined || p.done) && to >= lines.length
      send(at, to, last)
      at = to
      if (last) break
      if (o.pause !== false) await pause()
    }
    const cancelledNow = stop()
    return {
      id: req.id,
      type: 'linesDone',
      lines: req.part !== undefined ? lines.length : p.lines.length,
      chunks,
      examples: req.part !== undefined ? [] : p.examples.items,
      problems: req.part !== undefined ? problemCounts(lines) : p.problems,
      ...(cancelledNow ? { cancelled: true } : {}),
      ms: { ...ms, total: performance.now() - t0 },
    }
  } finally {
    cancelled.delete(req.id)
  }
}

/** what a stack needs before an entry's lines: a document's parts and title, a Protobuf file's declarations */
export async function handleEntryInfo(
  req: Extract<Request, { type: 'entryInfo' }>,
  ss: LinesSession,
): Promise<EntryInfoResponse | ErrorResponse> {
  const p = await production(req, ss)
  if (typeof p === 'string') return { id: req.id, type: 'error', kind: 'lines', message: p }
  const entry = ss.entry(req.doc, req.entry) as EntryRef
  const out: EntryInfoResponse = { id: req.id, type: 'entryInfo', groups: p.groups }
  if (p.parts) {
    out.parts = p.parts.map((x) => ({
      n: x.n,
      title: x.title,
      ...(x.subtitle ? { subtitle: x.subtitle } : {}),
      problems: problemCounts(x.lines),
    }))
    if (p.docTitle) out.title = p.docTitle
  }
  if (ss.format === 'protoapi' && entry.kind === 'file') {
    const { fileDeclarations } = await import('../formats/protoapi')
    const outline = ss.outlines[req.doc]
    out.declarations = fileDeclarations(p.sliceDoc, entry.title).map((d) => {
      const re = outline?.entries.get(d.id)
      const own = re ? (p.sliceProblems ?? []).filter((q) => q.pointer === re.pointer || q.pointer.startsWith(re.pointer + '/')) : []
      const errors = own.filter((q) => q.level !== 'warning').length
      const warnings = own.filter((q) => q.level === 'warning').length
      return { ...d, ...(errors || warnings ? { problems: { errors, warnings } } : {}) }
    })
  }
  return out
}

/** an entry's examples: its production pulled to the end (kept: the lines request after it replays it) */
export async function handleExamples(
  req: Extract<Request, { type: 'examples' }>,
  ss: LinesSession,
  o: LinesLoopOptions = {},
): Promise<ExamplesResponse | ErrorResponse> {
  const p = await production(req, ss, o)
  if (typeof p === 'string') return { id: req.id, type: 'error', kind: 'lines', message: p }
  let t = performance.now()
  while (produce(p))
    if (o.page && performance.now() - t > 8) {
      await pause()
      t = performance.now()
    }
  return { id: req.id, type: 'examples', items: p.examples.items }
}

/** whether `q` is `p` or a container of it (segment-wise: `/a/b` holds `/a/b/c`, not `/a/bc`) */
const holds = (q: string, p: string): boolean => q === p || (p.startsWith(q) && (q === '' || p.charCodeAt(q.length) === 47))

/** the pointers of the objects in `doc` whose `$ref` leads to `p` or a container of it (who uses a changed type) */
function refSites(doc: unknown, p: string, limit = 50): string[] {
  const out: string[] = []
  const walk = (v: unknown, at: string, depth: number) => {
    if (out.length >= limit || depth > 64 || !v || typeof v !== 'object') return
    if (Array.isArray(v)) {
      v.forEach((x, i) => walk(x, `${at}/${i}`, depth + 1))
      return
    }
    const o = v as Record<string, unknown>
    if (typeof o.$ref === 'string') {
      const t = refToPointer(o.$ref)
      if (t !== undefined && holds(t, p)) out.push(at)
    }
    for (const k of Object.keys(o))
      if (k !== '$diff' && k !== '$ref') walk(o[k], `${at}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`, depth + 1)
  }
  walk(doc, '', 0)
  return out
}

/**
 * The line of a pointer in an entry's lines. Each pointer asked (a change's usages) is
 * looked up in the production, pulled further as needed: the deepest line that stands for it or a container of it
 * (`exact` / `container`); else the first line drawn inside it (`inside`: an added schema's first field); a pointer
 * above the entry (its path item, its channel) is the entry's own line. A `required` item is looked up as the field
 * it names first. A change inside a type the entry only names (a GraphQL or Protobuf type, a schema not laid out
 * here) lands on the line that uses the type (`reference`). A line that is a part not laid out, with the pointer
 * inside it, answers `open`. Nothing better: the entry's first line (`entry`).
 */
export async function handleLocate(
  req: Extract<Request, { type: 'locate' }>,
  ss: LinesSession,
  o: LinesLoopOptions = {},
): Promise<LocatedResponse | ErrorResponse> {
  const p = await production(req, ss, o)
  if (typeof p === 'string') return { id: req.id, type: 'error', kind: 'lines', message: p }
  const root = ss.entry(req.doc, req.entry)?.pointer ?? ''
  // the whole production: a container line may come after an exact one is ruled out, `inside` needs every line
  let t = performance.now()
  while (produce(p))
    if (o.page && performance.now() - t > 8) {
      await pause()
      t = performance.now()
    }
  const parts = p.parts ?? [{ lines: p.lines }]
  type Hit = { part: number; i: number; len: number; q: string; inside: { part: number; i: number } | undefined }
  const quiet = (h: Hit) => h.i >= 0 && parts[h.part]!.lines[h.i]!.change.action === 'same'
  const find = (ptr: string): Hit => {
    let hit: Hit = { part: -1, i: -1, len: -1, q: '', inside: undefined }
    parts.forEach((x, k) => {
      const lines = x.lines
      for (let i = 0; i < lines.length; i++) {
        // an example line is never drawn in the lines (the examples' own place shows it): what holds it is its line
        const ptrs = lines[i]!.example ? undefined : LINE_PTRS.get(lines[i]!)
        if (!ptrs) continue
        for (const q of ptrs) {
          // the deepest line; of lines as deep, the first that shows a change (a line made after reading the value
          // of another detail stands for it too, e.g. a description line before the Length line)
          if (holds(q, ptr) && (q.length > hit.len || (q.length === hit.len && quiet(hit) && lines[i]!.change.action !== 'same')))
            hit = { ...hit, part: k, i, len: q.length, q }
          else if (!hit.inside && q.length > ptr.length && holds(ptr, q)) hit.inside = { part: k, i }
        }
      }
    })
    return hit
  }
  const answer = (part: number, i: number, how: NonNullable<LocatedResponse['how']>, ptr: string): LocatedResponse => {
    const line = parts[part]!.lines[i]!
    const res: LocatedResponse = {
      id: req.id,
      type: 'located',
      exact: how === 'exact',
      how,
      pointer: ptr,
      key: 'L' + (p.parts ? i : p.keys[i]!),
      ...(p.parts ? { part } : {}),
    }
    // a part not laid out yet opens (once: a part already opened that still does not draw the change is its line)
    if (line.cycle && how !== 'exact' && how !== 'inside' && !req.opened.includes(line.cycle)) res.open = line.cycle
    return res
  }
  // a required item: the field it names first
  const named = (ptr: string): string[] => {
    const m = /^(.*)\/required\/\d+$/.exec(ptr)
    const name = m ? ss.value?.(req.doc, ptr) : undefined
    return typeof name === 'string' ? [`${m![1]}/properties/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`, ptr] : [ptr]
  }
  /** a pointer whose closest line is the entry's own (the operation line holds its summary, its operationId) */
  let own: LocatedResponse | undefined
  for (const asked of req.pointers)
    for (const ptr of named(asked)) {
      // the entry itself (or what holds it) changed: its own line
      if (holds(ptr, root)) return answer(0, 0, 'exact', asked)
      const h = find(ptr)
      // a line of its own: not one that stands for the entry or what holds it
      if (h.i >= 0 && !holds(h.q, root)) return answer(h.part, h.i, h.len === ptr.length ? 'exact' : 'container', asked)
      if (h.inside) return answer(h.inside.part, h.inside.i, 'inside', asked)
      if (h.i >= 0) own ??= answer(h.part, h.i, 'container', asked)
    }
  // inside a type the entry only names: the lines that use it (a few levels of use)
  if (p.sliceDoc !== undefined)
    for (const asked of req.pointers) {
      let targets = [asked]
      for (let level = 0; level < 3 && targets.length; level++) {
        const sites = targets.flatMap((x) => refSites(p.sliceDoc, x))
        for (const s of sites) {
          const h = find(s)
          if (h.i >= 0 && !holds(h.q, root)) return answer(h.part, h.i, 'reference', asked)
        }
        targets = sites
      }
    }
  if (own) return own
  if (!parts[0]?.lines.length) return { id: req.id, type: 'located', exact: false }
  return answer(0, 0, 'entry', req.pointers[0] ?? root)
}

/** the buffers of a response, for the transfer list of postMessage */
export const transferOf = (res: Response): Transferable[] => (res.type === 'linesChunk' ? chunkBuffers(res.chunk) : [])
