// A workspace: several documents loaded (or two sets compared, pair by pair) into one handler, one HandlerSession
// per file. `$ref`s between the files are resolved by bundling each file with api-ref-bundler: what a file uses of
// another is hoisted into its own containers under a name that does not change between versions
// (`#/components/schemas/common.Pet`), so every file stays one self-contained document and everything below the
// handler (slices, rows, the diff index, lines) works on it as on one document. A hoisted definition is listed once,
// in its own file (its home); its changes count there, and once in the workspace's deduplicated totals.
import { DIFF_TYPES } from '../core/diff-types'
import { isObject, refToPointer, toPointer } from '../core/pointer'
import type * as RefBundler from 'api-ref-bundler'
import { hoistPrefixes } from '../core/files'
import type { ChangeRecord, Counts, DiffSummaryData, FormatAdapter, FormatId, Group, Outline, Problem, RefProblem } from '../core/types'
import { detectFormat, loadAdapter } from '../formats/registry'
import { problemsOf, setProblems, toDocument } from './convert'
import { compareSession, docSession, type HandlerSession } from './docs'
import type { DocKey, WorkerFile, WorkspaceFileResult, WorkspaceRequest, WorkspaceResponse } from './protocol'

const emptyCounts = (): Counts => [0, 0, 0, 0, 0, 0]
const typeIndex = (t: string) => Math.max(0, DIFF_TYPES.indexOf(t as (typeof DIFF_TYPES)[number]))

/** a file read: its document, or why it could not be */
interface Parsed {
  file: WorkerFile
  doc?: unknown
  error?: { kind: string; message: string }
  ms: number
}

/** a file as it is shown and compared: bundled, its format settled, its hoisted definitions' homes */
interface Prepared {
  file: WorkerFile
  doc: unknown
  format: FormatId
  role: 'api' | 'library'
  /** hoisted pointer → its home (`common#/components/schemas/Pet`) */
  homes: Map<string, string>
  /** ids of the files whose definitions it uses */
  refs: string[]
  ms: number
}

/** a `$ref` to another JSON or YAML file (`.proto` and `.md` references are read by the converter) */
const FOREIGN = /^(?!#)([^#]+)(#.*)?$/
const IN_PLACE = /\.(proto|md|markdown)$/i

/** whether a document has `$ref`s to other files the bundler resolves */
function hasForeignRefs(doc: unknown): boolean {
  const seen = new Set<object>()
  const stack: unknown[] = [doc]
  while (stack.length) {
    const v = stack.pop()
    if (typeof v !== 'object' || v === null || seen.has(v)) continue
    seen.add(v)
    if (!Array.isArray(v)) {
      const r = (v as { $ref?: unknown }).$ref
      if (typeof r === 'string') {
        const m = FOREIGN.exec(r)
        if (m && !IN_PLACE.test(m[1]!)) return true
      }
    }
    for (const x of Array.isArray(v) ? v : Object.values(v)) if (typeof x === 'object' && x !== null) stack.push(x)
  }
  return false
}

/** api-ref-bundler, imported with the first workspace (one document never needs it) */
let lib!: typeof RefBundler
/** a path in its canonical form (`./a/./b.yaml` → `a/b.yaml`), as api-ref-bundler names documents */
const normal = (p: string) => lib.normalizeDocumentId(p)
const lastSegment = (p: string) =>
  p
    .replace(/[?#].*$/, '')
    .split('/')
    .pop() ?? p

/** a fragment of shared definitions (`components:` without `openapi:` / `asyncapi:`) */
const isFragment = (doc: unknown): boolean =>
  isObject(doc) &&
  doc.openapi === undefined &&
  doc.asyncapi === undefined &&
  doc.graphapi === undefined &&
  doc.protoapi === undefined &&
  doc.$schema === undefined &&
  isObject(doc.components)

/** a fragment read with a format: the format's marker and an info title around its definitions */
function asFormat(doc: Record<string, unknown>, format: FormatId, version: string | undefined, title: string): unknown {
  if (format === 'openapi') return { openapi: version ?? '3.1.0', info: { title, version: '' }, ...doc }
  if (format === 'asyncapi') return { asyncapi: version ?? '3.0.0', info: { title, version: '' }, ...doc }
  return doc
}

/** the markers kept in an empty document of a format (everything else emptied) */
const MARKERS = new Set(['openapi', 'asyncapi', 'graphapi', 'protoapi', '$schema', 'info', 'id', 'jsonSchemaDialect', 'defaultContentType'])

/**
 * A document with nothing in it: its markers and `info` kept, every other top-level member emptied (an object `{}`,
 * an array `[]`, other values dropped). A file added (removed) as a whole is compared with this as its before (after)
 * document, so its entries are classified as any added (removed) entry is.
 */
export function skeleton(doc: unknown): unknown {
  if (!isObject(doc)) return {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(doc)) {
    if (MARKERS.has(k)) out[k] = v
    else if (Array.isArray(v)) out[k] = []
    else if (isObject(v)) out[k] = {}
  }
  return out
}

async function parse(file: WorkerFile): Promise<Parsed> {
  const t0 = performance.now()
  try {
    const base = 'url' in file.input ? file.input.url : undefined
    const doc = await toDocument(file.input, base)
    return { file, doc, ms: performance.now() - t0 }
  } catch (e: any) {
    const kind = /HTTP \d+|fetch/i.test(String(e?.message)) ? 'fetch' : e?.name === 'UnsupportedSpecError' ? 'unsupported' : 'parse'
    return { file, error: { kind, message: String(e?.message ?? e) }, ms: performance.now() - t0 }
  }
}

/**
 * One side's files made ready: library fragments read with their referrer's format, each file with references to
 * the others bundled (`naming` gives each hoisted definition the name `<file id>.<name>`; `idOf` the id used for a
 * file: the pair's in a comparison, so both versions hoist under the same names).
 */
async function prepare(
  parsed: Parsed[],
  idOf: (f: WorkerFile) => string,
  prefixes: ReadonlyMap<string, string>,
  side?: 'before' | 'after',
): Promise<Map<string, Prepared | Parsed>> {
  const out = new Map<string, Prepared | Parsed>()
  const ok = parsed.filter((p) => p.doc !== undefined)
  // documents by their exact path, as the bundler asks for them (no base-name guess: `../other/schemas.yaml` never
  // stands for an unrelated `schemas.yaml`)
  const byPath = new Map<string, Parsed>()
  for (const p of ok) byPath.set(normal(p.file.path), p)
  const find = (path: string): Parsed | undefined => byPath.get(normal(path))
  // formats: detected; a fragment referenced by another file takes the referrer's format (its own `format` wins)
  const formats = new Map<Parsed, { format: FormatId; role: 'api' | 'library'; version?: string }>()
  const foreign = new Map<Parsed, boolean>()
  for (const p of ok) {
    foreign.set(p, hasForeignRefs(p.doc))
    if (isFragment(p.doc)) continue
    try {
      const f = p.file.format ?? detectFormat(p.doc)
      const d = p.doc as Record<string, unknown>
      formats.set(p, { format: f, role: 'api', version: typeof d[f] === 'string' ? (d[f] as string) : undefined })
    } catch (e: any) {
      out.set(p.file.id, { ...p, doc: undefined, error: { kind: 'unsupported', message: String(e?.message ?? e) } })
    }
  }
  const referrers = new Map<Parsed, Parsed[]>()
  if (ok.some((p) => foreign.get(p))) {
    for (const p of ok) {
      if (!foreign.get(p)) continue
      for (const target of refTargets(p.doc)) {
        const t = find(lib.resolveDocumentId(target, normal(p.file.path)))
        if (t && t !== p) referrers.set(t, [...(referrers.get(t) ?? []), p])
      }
    }
  }
  for (const p of ok) {
    if (formats.has(p) || out.has(p.file.id)) continue
    const by = (referrers.get(p) ?? []).map((r) => formats.get(r)).find((x) => x && (x.format === 'openapi' || x.format === 'asyncapi'))
    const format = p.file.format ?? by?.format
    if (format) formats.set(p, { format, role: 'library', version: by?.version })
    else formats.set(p, { format: 'jsonschema', role: 'api' })
  }
  // bundling: each file with references to other files
  const bundler = ok.some((p) => foreign.get(p)) ? lib : undefined
  // files that could not be read: a reference to one is a problem of its own kind, not a missing file
  const unreadable = new Set(parsed.filter((p) => p.doc === undefined).map((p) => normal(p.file.path)))
  for (const p of ok) {
    if (out.has(p.file.id)) continue
    const f = formats.get(p)!
    const t0 = performance.now()
    const homes = new Map<string, string>()
    const refs = new Set<string>()
    let doc = p.doc
    const problems: Problem[] = [...problemsOf(p.doc)]
    if (bundler && foreign.get(p)) {
      const docs = new Map<string, Parsed>()
      const from = normal(p.file.path)
      const b = await bundler.createBundler(
        from,
        (path: string) => {
          const t = path === from ? p : find(path)
          if (!t || t.doc === undefined) throw new RefFail(refKind(path, unreadable))
          docs.set(path, t)
          return t.doc as object
        },
        {
          definitions: {
            naming: ({ document, tokens }) => {
              const t = docs.get(document) ?? find(document)
              const id = t ? idOf(t.file) : document
              return `${prefixes.get(id) ?? lastSegment(id).replace(/\.[^.]*$/, '')}.${tokens.at(-1) ?? 'root'}`
            },
          },
          hooks: {
            onError: (message, ctx, detail) => {
              const path = (ctx as { path?: (string | number)[] })?.path
              const pointer = path ? toPointer(path) : ''
              const cause = detail?.cause
              if (!(cause instanceof RefFail) || !detail) {
                problems.push({ pointer, level: 'warning', message })
                return
              }
              // the reference as written and the file it is written in: the graph's site of this target
              const site = b.graph.sites.find((x) => x.error?.document === detail.document && same(x.error.tokens, detail.tokens))
              const ref: RefProblem = {
                kind: cause.kind,
                ref: site?.ref ?? detail.ref,
                path: detail.document,
                from: site?.document ?? from,
                ...(side ? { side } : {}),
              }
              problems.push({ pointer, level: 'error', message: refMessage(ref), ref })
            },
          },
        },
      )
      doc = b.bundle()
      for (const [out, loc] of b.sourceMap) {
        const ptr = refToPointer(out.startsWith('#') ? out : `#${out}`)
        const t = docs.get(loc.document) ?? find(loc.document)
        if (ptr === undefined || !t || t === p) continue
        refs.add(t.file.id)
        homes.set(ptr, `${idOf(t.file)}#${toPointer(loc.tokens)}`)
      }
    }
    if (f.role === 'library' && isObject(doc)) doc = asFormat(doc, f.format, f.version, p.file.title)
    if (problems.length && isObject(doc) && doc !== p.doc) setProblems(doc, problems)
    out.set(p.file.id, { file: p.file, doc, format: f.format, role: f.role, homes, refs: [...refs], ms: p.ms + performance.now() - t0 })
  }
  for (const p of parsed) if (!out.has(p.file.id)) out.set(p.file.id, p)
  return out
}

/** the file parts of a document's `$ref`s to other files */
function refTargets(doc: unknown): string[] {
  const out = new Set<string>()
  const seen = new Set<object>()
  const stack: unknown[] = [doc]
  while (stack.length) {
    const v = stack.pop()
    if (typeof v !== 'object' || v === null || seen.has(v)) continue
    seen.add(v)
    if (!Array.isArray(v)) {
      const r = (v as { $ref?: unknown }).$ref
      const m = typeof r === 'string' ? FOREIGN.exec(r) : null
      if (m && !IN_PLACE.test(m[1]!)) out.add(m[1]!)
    }
    for (const x of Array.isArray(v) ? v : Object.values(v)) if (typeof x === 'object' && x !== null) stack.push(x)
  }
  return [...out]
}

/** why a reference to a path could not be followed: it is outside the root, remote, unreadable or missing */
function refKind(path: string, unreadable: ReadonlySet<string>): RefProblem['kind'] {
  if (unreadable.has(path)) return 'unreadable'
  if (lib.hasScheme(path)) return 'remote'
  if (path.startsWith('/') || path === '..' || path.startsWith('../')) return 'outside'
  return 'missing'
}

/** a resolver's refusal of a path, read back in the bundler's error hook */
class RefFail extends Error {
  constructor(readonly kind: RefProblem['kind']) {
    super(kind)
  }
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** the text of a reference problem: the ref as written, the file it resolves to, why it is not followed */
export function refMessage(r: RefProblem): string {
  const at = r.ref.split('#')[0] === r.path ? `\`${r.ref}\`` : `\`${r.ref}\` (${r.path})`
  const where = r.side ? ` in the ${r.side} version` : ''
  if (r.kind === 'outside') return `${at} leaves the files of this workspace${where}`
  if (r.kind === 'remote') return `remote reference not loaded: ${at}`
  if (r.kind === 'unreadable') return `${at} could not be read${where}`
  if (r.kind === 'limit') return `${at} not read: a workspace limit was reached`
  return `${at} not found${where}: it is not one of the files (referenced from ${r.from})`
}

// ------------------------------------------------------------------------------------------------ hoisted definitions

const under = (p: string, h: string) => p === h || p.startsWith(h + '/')

/** the hoisted pointer a pointer is in, if any */
function hoistedOf(p: string | undefined, homes: ReadonlyMap<string, string>): string | undefined {
  if (p === undefined) return undefined
  for (const h of homes.keys()) if (under(p, h)) return h
  return undefined
}

/** a pointer's home address (`common#/components/schemas/Pet/properties/tag`), when it is inside a hoisted definition */
function homeOf(p: string | undefined, homes: ReadonlyMap<string, string>): string | undefined {
  const h = hoistedOf(p, homes)
  return h === undefined ? undefined : homes.get(h)! + p!.slice(h.length)
}

/** the outline without the entries of hoisted definitions (they are listed in their own file) */
function dropHoisted(o: Outline, homes: ReadonlyMap<string, string>): Outline {
  if (!homes.size) return o
  const gone = new Set<string>()
  for (const e of o.entries.values()) if (hoistedOf(e.pointer, homes) !== undefined) gone.add(e.id)
  if (!gone.size) return o
  const groups = (gs: Group[]): Group[] =>
    gs.map((g) => ({ ...g, entries: g.entries.filter((id) => !gone.has(id)), children: groups(g.children) }))
  return {
    ...o,
    entries: new Map([...o.entries].filter(([id]) => !gone.has(id))),
    groups: Object.fromEntries(Object.entries(o.groups).map(([k, gs]) => [k, groups(gs)])),
  }
}

/**
 * A pair's summary as the workspace counts it: entries of hoisted definitions left out (their home file counts
 * them), changes inside a hoisted definition (not at a usage) not counted, and each change deduplicated by its home
 * when it has one. `keys` collects the workspace's deduplication keys.
 */
function fileSummary(
  s: DiffSummaryData,
  changes: readonly ChangeRecord[],
  homes: ReadonlyMap<string, string>,
  file: string,
  keys: Map<string, number>,
): DiffSummaryData {
  const totals = emptyCounts()
  const totalsDeduped = emptyCounts()
  const seen = new Set<string>()
  for (const c of changes) {
    if (hoistedOf(c.path, homes) !== undefined) continue
    const t = typeIndex(c.type)
    totals[t]!++
    const home = homeOf(c.origin ?? c.path, homes)
    const key = `${c.action} ${home ?? `${file}#${c.origin ?? c.path}`}`
    if (!seen.has(key)) {
      seen.add(key)
      totalsDeduped[t]!++
    }
    const prev = keys.get(key)
    if (prev === undefined || t < prev) keys.set(key, t)
  }
  return { ...s, totals, totalsDeduped }
}

/** whether a pair changed at all (any change counted, or an entry added, removed or changed) */
const changedPair = (s: DiffSummaryData) => s.totals.some((n) => n > 0) || s.entries.some(([, e]) => e.status !== 'unchanged')

/** a document's title, version and spec version, from its outline */
const titleOf = (o: Outline | undefined) => ({
  ...(o?.title ? { apiTitle: o.title } : {}),
  ...(o?.specVersion ? { specVersion: o.specVersion } : {}),
})

/**
 * Load a workspace: every file parsed (one failing is that file's error), bundled where it references another, and
 * loaded (documentation) or compared pair by pair (a pair with one side only: against an empty document of its own).
 */
export async function loadWorkspace(
  req: WorkspaceRequest,
  gen: number,
): Promise<{ sessions: Map<string, HandlerSession>; response: Omit<WorkspaceResponse, 'id' | 'ms'> }> {
  lib ??= await import('api-ref-bundler')
  const sessions = new Map<string, HandlerSession>()
  const results: WorkspaceFileResult[] = []
  const fail = (id: string, kind: string, message: string) => results.push({ id, ok: false, kind, message })
  const adapterOf = (f: FormatId): Promise<FormatAdapter> => loadAdapter(f)
  const filtered = (o: Outline | undefined, homes: ReadonlyMap<string, string>) => (o ? dropHoisted(o, homes) : o)

  if (!req.pairs) {
    const files = req.files ?? []
    const parsed = await Promise.all(files.map(parse))
    const ready = await prepare(parsed, (f) => f.id, hoistPrefixes(files.map((f) => f.id)))
    const usedBy = new Map<string, string[]>()
    for (const f of files) {
      const p = ready.get(f.id)!
      if (!('format' in p)) {
        fail(f.id, p.error?.kind ?? 'parse', p.error?.message ?? 'could not be read')
        continue
      }
      try {
        const adapter = await adapterOf(p.format)
        const s = docSession(p.doc, p.format, adapter, gen)
        s.problems.after = problemsOf(p.doc)
        s.file = f.id
        if (p.homes.size) s.hoisted = [...p.homes.keys()]
        s.outlines = { after: filtered(s.outlines.after, p.homes)! }
        sessions.set(f.id, s)
        for (const r of p.refs) usedBy.set(r, [...(usedBy.get(r) ?? []), f.id])
        const o = s.outlines.after
        results.push({
          id: f.id,
          ok: true,
          format: p.format,
          role: p.role,
          ...titleOf(o),
          ...(o?.version ? { version: o.version } : {}),
          outlines: s.outlines,
          refs: p.refs,
          convertMs: p.ms,
        })
      } catch (e: any) {
        fail(f.id, e?.name === 'UnsupportedSpecError' ? 'unsupported' : 'parse', String(e?.message ?? e))
      }
    }
    return { sessions, response: { type: 'workspace', files: results } }
  }

  // a comparison: each side's files read and bundled, hoisting under the pair's id
  const before = req.before ?? []
  const after = req.after ?? []
  const pairOf = new Map<string, string>()
  for (const p of req.pairs) {
    if (p.before !== undefined) pairOf.set(`b:${p.before}`, p.id)
    if (p.after !== undefined) pairOf.set(`a:${p.after}`, p.id)
  }
  const [pb, pa] = await Promise.all([Promise.all(before.map(parse)), Promise.all(after.map(parse))])
  const prefixes = hoistPrefixes(req.pairs.map((p) => p.id))
  const [rb, ra] = await Promise.all([
    prepare(pb, (f) => pairOf.get(`b:${f.id}`) ?? f.id, prefixes, 'before'),
    prepare(pa, (f) => pairOf.get(`a:${f.id}`) ?? f.id, prefixes, 'after'),
  ])
  const keys = new Map<string, number>()
  const totals = emptyCounts()
  for (const pair of req.pairs) {
    const b = pair.before !== undefined ? rb.get(pair.before) : undefined
    const a = pair.after !== undefined ? ra.get(pair.after) : undefined
    const bad = [b, a].find((x) => x && !('format' in x)) as Parsed | undefined
    if (bad) {
      fail(pair.id, bad.error?.kind ?? 'parse', `${bad.file.title}: ${bad.error?.message ?? 'could not be read'}`)
      continue
    }
    const pb2 = b as Prepared | undefined
    const pa2 = a as Prepared | undefined
    if (pb2 && pa2 && pb2.format !== pa2.format) {
      fail(pair.id, 'unsupported', `Cannot compare ${pb2.format} with ${pa2.format}: pair them differently`)
      continue
    }
    const format = (pa2 ?? pb2)!.format
    try {
      const adapter = await adapterOf(format)
      const beforeDoc = pb2 ? pb2.doc : skeleton(pa2!.doc)
      const afterDoc = pa2 ? pa2.doc : skeleton(pb2!.doc)
      const homes = new Map([...(pb2?.homes ?? []), ...(pa2?.homes ?? [])])
      const { session, index, summary } = await compareSession(beforeDoc, afterDoc, format, adapter, gen)
      session.file = pair.id
      if (homes.size) session.hoisted = [...homes.keys()]
      session.problems = {
        before: problemsOf(beforeDoc),
        after: problemsOf(afterDoc),
        merged: problemsOf(afterDoc),
      }
      session.outlines = {
        merged: filtered(session.outlines.merged, homes),
        before: filtered(session.outlines.before, homes),
        after: filtered(session.outlines.after, homes),
      }
      const fs = fileSummary(summary, index.changes, homes, pair.id, keys)
      if (homes.size) {
        const listed = session.outlines.merged?.entries
        fs.entries = fs.entries.filter(([id]) => !listed || listed.has(id) || id.startsWith('node:'))
      }
      for (let i = 0; i < 6; i++) totals[i]! += fs.totals[i]!
      sessions.set(pair.id, session)
      const renamed =
        pb2 && pa2 && (pb2.file.id !== pa2.file.id || normal(pb2.file.path) !== normal(pa2.file.path) || pb2.file.title !== pa2.file.title)
      const status = !pb2 ? 'added' : !pa2 ? 'removed' : renamed ? 'renamed' : changedPair(fs) ? 'changed' : 'unchanged'
      const vb = session.outlines.before?.version
      const va = session.outlines.after?.version
      results.push({
        id: pair.id,
        ok: true,
        format,
        role: (pa2 ?? pb2)!.role,
        ...titleOf(session.outlines.after ?? session.outlines.before),
        ...(vb || va ? { version: vb === va ? va! : { ...(pb2 && vb ? { before: vb } : {}), ...(pa2 && va ? { after: va } : {}) } } : {}),
        outlines: session.outlines,
        summary: fs,
        status,
        refs: [...new Set([...(pb2?.refs ?? []), ...(pa2?.refs ?? [])].map((r) => pairOf.get(`a:${r}`) ?? pairOf.get(`b:${r}`) ?? r))],
        convertMs: (pb2?.ms ?? 0) + (pa2?.ms ?? 0),
      })
    } catch (e: any) {
      fail(pair.id, 'compare', String(e?.message ?? e))
    }
  }
  const totalsDeduped = emptyCounts()
  for (const t of keys.values()) totalsDeduped[t]!++
  return { sessions, response: { type: 'workspace', files: results, totals, totalsDeduped } }
}

export type { DocKey }
