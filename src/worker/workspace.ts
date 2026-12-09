// A workspace: several documents loaded (or two sets compared, pair by pair) into one handler, one HandlerSession
// per file. `$ref`s between the files are resolved by bundling each file with api-ref-bundler: what a file uses of
// another is hoisted into its own containers under a name that does not change between versions
// (`#/components/schemas/common.Pet`), so every file stays one self-contained document and everything below the
// handler (slices, rows, the diff index, lines) works on it as on one document. A hoisted definition is listed once,
// in its own file (its home); its changes count there, and once in the workspace's deduplicated totals.
//
// A file set (`set`): the spec files shown are its roots (detected, or the host's `roots`); a file they reference is
// inline (its definitions drawn where they are used, its changes counted in each root and once in the totals); a
// fragment nothing references is shown as a library. References that leave the set are read through the host's
// reader when there is one. Parsed documents and bundles are kept by content id across loads (store.ts), and a pair
// whose two closures have the same contents is unchanged without running the diff.
import { DIFF_TYPES } from '../core/diff-types'
import { isObject, refToPointer, toPointer } from '../core/pointer'
import type * as RefBundler from 'api-ref-bundler'
import { hoistPrefixes } from '../core/files'
import type { ChangeRecord, Counts, DiffSummaryData, FormatAdapter, FormatId, Group, Outline, Problem, RefProblem } from '../core/types'
import { detectFormat, loadAdapter } from '../formats/registry'
import { type InPlaceLookup, problemsOf, setProblems, toDocument } from './convert'
import { compareSession, docSession, sameSession, type HandlerSession } from './docs'
import type {
  DocKey,
  NeedResponse,
  ReadAnswer,
  ReadAsk,
  WorkerFile,
  WorkerSet,
  WorkspaceFileResult,
  WorkspaceRequest,
  WorkspaceResponse,
  WorkspaceSource,
} from './protocol'
import { store } from './store'

const emptyCounts = (): Counts => [0, 0, 0, 0, 0, 0]
const typeIndex = (t: string) => Math.max(0, DIFF_TYPES.indexOf(t as (typeof DIFF_TYPES)[number]))

/** a file read: its document, or why it could not be */
interface Parsed {
  file: WorkerFile
  doc?: unknown
  error?: { kind: string; message: string }
  ms: number
  /** its document depends on other files (`.md` / `.proto` read in place): not kept by content id */
  volatile?: boolean
  /** read through the host's reader (not one of the set's files) */
  read?: boolean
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
  /** the contents of its closure (`path=content` of the file and of every file it uses), when every one has an id */
  sig?: string
  /** the longest chain of files its references go through */
  depth: number
}

/** a load's side: how its references to files outside the list are read */
interface SideCtx {
  set?: WorkerSet
  /** a comparison: the version */
  side?: 'before' | 'after'
  /** the host's reader, through the page */
  read?: (ask: ReadAsk) => Promise<ReadAnswer>
  /** reads of this load by path (a file read once) */
  reads: Map<string, Promise<Parsed | RefFail>>
  /** the set's texts by path (`.md` and `.proto` references read in place) */
  texts: Map<string, string>
  /** the set's files used in place by a document */
  inPlace: Set<string>
  /** files counted against `maxFiles` (the set's and those read) */
  count: number
}

/** a set's file that is not a document (a `.md` description, a text): only read in place */
const DOC_FILE = /\.(ya?ml|json|graphqls?|gql|proto)$/i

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

/** how a text is read: its name's extension decides between YAML / JSON, GraphQL and Protobuf */
const kindOf = (name: string | undefined) =>
  /\.(graphql|gql|graphqls)$/i.test(name ?? '') ? 'graphql' : /\.proto$/i.test(name ?? '') ? 'proto' : 'doc'

/** a file parsed (a text with a content id: once, kept in the store across loads) */
async function parse(file: WorkerFile, ctx?: SideCtx): Promise<Parsed> {
  const t0 = performance.now()
  if (file.error) return { file, error: file.error, ms: 0 }
  const input = file.input!
  const keep = file.content !== undefined && 'text' in input && !input.files ? file.content : undefined
  const kind = 'text' in input ? kindOf(input.name) : 'doc'
  if (keep !== undefined) {
    const hit = store.parsed(keep, kind)
    if (hit) return { file, ...hit, ms: 0 }
  }
  let volatile = false
  const lookup: InPlaceLookup | undefined = ctx?.set
    ? async (ref) => {
        volatile = true
        return inPlace(ref, file.path, ctx)
      }
    : undefined
  let out: Parsed
  try {
    const base = 'url' in input ? input.url : undefined
    const doc = await toDocument(input, base, lookup)
    out = { file, doc, ms: performance.now() - t0 }
  } catch (e: any) {
    const kind = /HTTP \d+|fetch/i.test(String(e?.message)) ? 'fetch' : e?.name === 'UnsupportedSpecError' ? 'unsupported' : 'parse'
    out = { file, error: { kind, message: String(e?.message ?? e) }, ms: performance.now() - t0 }
  }
  if (volatile) out.volatile = true
  else if (keep !== undefined) store.setParsed(keep, kind, out.error ? { error: out.error } : { doc: out.doc })
  return out
}

/** a `.md` or `.proto` reference of a set's document: from the set by its resolved path, else from the reader */
async function inPlace(ref: string, from: string, ctx: SideCtx): Promise<{ text: string } | { problem: Omit<Problem, 'pointer'> }> {
  const path = lib.resolveDocumentId(ref, normal(from))
  const given = ctx.texts.get(path)
  if (given !== undefined) {
    ctx.inPlace.add(path)
    return { text: given }
  }
  const r = await readText(path, ctx, from, ref)
  if (!(r instanceof RefFail)) return { text: r.text }
  const p: RefProblem = {
    kind: r.kind,
    ref,
    path,
    from,
    ...(ctx.side ? { side: ctx.side } : {}),
    ...(r.reason ? { reason: r.reason } : {}),
  }
  return { problem: { level: 'error', message: refMessage(p), ref: p } }
}

/** a file outside the list read through the host's reader (once per load); its kind of failure, else */
const texts = new WeakMap<SideCtx, Map<string, Promise<{ text: string; name?: string; content?: string } | RefFail>>>()
function readText(
  path: string,
  ctx: SideCtx,
  from?: string,
  ref?: string,
): Promise<{ text: string; name?: string; content?: string } | RefFail> {
  let m = texts.get(ctx)
  if (!m) texts.set(ctx, (m = new Map()))
  const had = m.get(path)
  if (had) return had
  const p = (async () => {
    const kind = refKind(path, new Set(), ctx)
    if (kind !== 'missing' || !ctx.read) return new RefFail(kind)
    if (ctx.count >= ctx.set!.limits.maxFiles) return new RefFail('limit')
    ctx.count++
    const a = await ctx.read({ path, side: ctx.side ?? 'doc', ...(from ? { from } : {}), ...(ref ? { ref } : {}) })
    if (a === null) return new RefFail('missing')
    if ('error' in a) {
      const k = a.error.kind === 'outside-scope' ? 'outside' : a.error.kind === 'remote' ? 'remote' : 'unreadable'
      return new RefFail(k, a.error.message)
    }
    if (a.content !== undefined) store.put(a.content, a.text)
    return a
  })()
  m.set(path, p)
  return p
}

/** a document outside the list, read and parsed (once per load) */
function readDoc(path: string, ctx: SideCtx): Promise<Parsed | RefFail> {
  const had = ctx.reads.get(path)
  if (had) return had
  const p = readText(path, ctx).then(async (r) => {
    if (r instanceof RefFail) return r
    const file: WorkerFile = {
      id: path,
      title: baseOf(path),
      path,
      input: { text: r.text, name: r.name ?? path },
      ...(r.content !== undefined ? { content: r.content } : {}),
    }
    const parsed = await parse(file, ctx)
    parsed.read = true
    if (parsed.doc === undefined) return new RefFail('unreadable', parsed.error?.message)
    return parsed
  })
  ctx.reads.set(path, p)
  return p
}

const baseOf = (p: string) => p.split('/').pop() ?? p

/**
 * One side's files made ready: library fragments read with their referrer's format, each file with references to
 * the others bundled (`naming` gives each hoisted definition the name `<file id>.<name>`; `idOf` the id used for a
 * file: the pair's in a comparison, so both versions hoist under the same names).
 */
async function prepare(
  parsed: Parsed[],
  idOf: (f: WorkerFile) => string,
  prefixes: ReadonlyMap<string, string>,
  ctx: SideCtx,
): Promise<Map<string, Prepared | Parsed>> {
  const side = ctx.side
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
  // files that could not be read: a reference to one is a problem of its own kind, not a missing file
  const unreadable = new Set(parsed.filter((p) => p.doc === undefined).map((p) => normal(p.file.path)))
  const reader = ctx.read !== undefined
  for (const p of ok) {
    if (out.has(p.file.id)) continue
    const f = formats.get(p)!
    const t0 = performance.now()
    const from = normal(p.file.path)
    const own = p.file.content !== undefined && !p.volatile ? `${from}=${p.file.content}` : undefined
    // a bundle kept from an earlier load: the same file, format and contents of every file it uses, the same names
    const key = own && foreign.get(p) ? `${own}\0${f.format}\0${f.role}\0${f.version ?? ''}\0${idOf(p.file)}` : undefined
    const kept = key ? store.bundle<KeptBundle>(key) : undefined
    if (kept && keptValid(kept, find, idOf, prefixes)) {
      out.set(p.file.id, finish(p, f, kept.doc, kept.problems, kept.homes, kept.refs, kept.sig, kept.depth, side, t0))
      continue
    }
    const homes = new Map<string, string>()
    const refs = new Set<string>()
    let doc = p.doc
    const problems: Problem[] = [...problemsOf(p.doc)]
    let sig = own
    let depth = 0
    let failed = false
    if (lib && foreign.get(p)) {
      const docs = new Map<string, Parsed>()
      const b = await lib.createBundler(
        from,
        (path: string) => {
          const t = path === from ? p : find(path)
          if (t) {
            if (t.doc === undefined) throw new RefFail(refKind(path, unreadable, ctx))
            docs.set(path, t)
            return t.doc as object
          }
          if (!reader || unreadable.has(path)) throw new RefFail(refKind(path, unreadable, ctx))
          return readDoc(path, ctx).then((r) => {
            if (r instanceof RefFail) throw r
            docs.set(path, r)
            return r.doc as object
          })
        },
        {
          definitions: {
            naming: ({ document, tokens }) => {
              const t = docs.get(document) ?? find(document)
              const id = t ? idOf(t.file) : document
              const prefix = prefixes.get(id) ?? lastSegment(id).replace(/\.[^.]*$/, '')
              // a whole file used as a definition (a schema file): the file's stem names it
              return tokens.length ? `${prefix}.${tokens.at(-1)}` : prefix
            },
          },
          hooks: {
            onError: (message, c, detail) => {
              const path = (c as { path?: (string | number)[] })?.path
              const pointer = path ? toPointer(path) : ''
              const cause = detail?.cause
              failed = true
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
                ...(cause.reason ? { reason: cause.reason } : {}),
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
      // the closure's contents (every file used has a content id), and how deep its references go
      const used = [...docs.values()].filter((t) => t !== p)
      sig =
        own && used.every((t) => t.file.content !== undefined && !t.volatile)
          ? [own, ...used.map((t) => `${normal(t.file.path)}=${t.file.content}`).sort()].join('\n')
          : undefined
      // a target's wave counts the references followed before it (0: one from this file)
      for (const t of b.graph.targets.values()) if (t.document !== from) depth = Math.max(depth, t.wave + 1)
      if (key && sig && !failed)
        store.setBundle(key, {
          doc,
          problems: problems.filter((x) => !x.ref),
          homes,
          refs: [...refs],
          sig,
          depth,
          deps: used.map((t) => [normal(t.file.path), t.file.content!, idOf(t.file), prefixes.get(idOf(t.file))]),
        } satisfies KeptBundle)
    }
    out.set(p.file.id, finish(p, f, doc, problems, homes, [...refs], sig, depth, side, t0))
  }
  for (const p of parsed) if (!out.has(p.file.id)) out.set(p.file.id, p)
  return out
}

/** a bundle kept by its file's content and format: valid while every file it used has the same content and name */
interface KeptBundle {
  doc: unknown
  problems: Problem[]
  homes: Map<string, string>
  refs: string[]
  sig: string
  depth: number
  /** each file used: its path, content, id and the prefix of the names hoisted from it */
  deps: [path: string, content: string, id: string, prefix: string | undefined][]
}

function keptValid(
  k: KeptBundle,
  find: (path: string) => Parsed | undefined,
  idOf: (f: WorkerFile) => string,
  prefixes: ReadonlyMap<string, string>,
): boolean {
  return k.deps.every(([path, content, id, prefix]) => {
    const t = find(path)
    return t !== undefined && t.file.content === content && !t.volatile && idOf(t.file) === id && prefixes.get(id) === prefix
  })
}

/** a file made ready: a library fragment read with its format, the problems on the document (a copy when they differ) */
function finish(
  p: Parsed,
  f: { format: FormatId; role: 'api' | 'library'; version?: string },
  bundled: unknown,
  problems: Problem[],
  homes: Map<string, string>,
  refs: string[],
  sig: string | undefined,
  depth: number,
  side: 'before' | 'after' | undefined,
  t0: number,
): Prepared {
  let doc = bundled
  if (f.role === 'library' && isObject(doc)) doc = asFormat(doc, f.format, f.version, p.file.title)
  const list = side ? problems.map((x) => (x.ref && x.ref.side !== side ? { ...x, ref: { ...x.ref, side } } : x)) : problems
  // a document shared with the store (a parse or a bundle kept) gets a copy of its own top level to carry its problems
  if (list.length && isObject(doc) && doc !== p.doc) {
    doc = { ...doc }
    setProblems(doc as object, list)
  }
  return {
    file: p.file,
    doc,
    format: f.format,
    role: f.role,
    homes,
    refs,
    ms: p.ms + performance.now() - t0,
    ...(sig ? { sig } : {}),
    depth,
  }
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

/**
 * why a reference to a path could not be followed: remote, outside the root (above the repository's, or out of the
 * set's folder with no reader), unreadable or missing
 */
function refKind(path: string, unreadable: ReadonlySet<string>, ctx?: SideCtx): RefProblem['kind'] {
  if (unreadable.has(path)) return 'unreadable'
  if (lib.hasScheme(path)) return 'remote'
  if (path.startsWith('/') || path === '..' || path.startsWith('../')) return 'outside'
  const root = ctx?.set?.root
  if (root && !path.startsWith(root + '/') && !ctx?.read) return 'outside'
  return 'missing'
}

/** a resolver's refusal of a path, read back in the bundler's error hook */
class RefFail extends Error {
  constructor(
    readonly kind: RefProblem['kind'],
    readonly reason?: string,
  ) {
    super(kind)
  }
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i])

/** the text of a reference problem: the ref as written, the file it resolves to, why it is not followed */
export function refMessage(r: RefProblem): string {
  const at = r.ref.split('#')[0] === r.path ? `\`${r.ref}\`` : `\`${r.ref}\` (${r.path})`
  const where = r.side ? ` in the ${r.side} version` : ''
  const why = r.reason ? `: ${r.reason}` : ''
  if (r.kind === 'outside') return `${at} leaves the files of this workspace${where}${why}`
  if (r.kind === 'remote') return `remote reference not loaded: ${at}${why}`
  if (r.kind === 'unreadable') return `${at} could not be read${where}${why}`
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
  listed: ReadonlyMap<string, string>,
  file: string,
  keys: Map<string, number>,
): DiffSummaryData {
  const totals = emptyCounts()
  const totalsDeduped = emptyCounts()
  const seen = new Set<string>()
  for (const c of changes) {
    if (hoistedOf(c.path, listed) !== undefined) continue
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

/** the hoisted definitions whose home is a file shown (listed there): the others stay in the files that use them */
function listedHomes(homes: ReadonlyMap<string, string>, shown: ReadonlySet<string> | undefined): Map<string, string> {
  if (!shown) return new Map(homes)
  const out = new Map<string, string>()
  for (const [k, v] of homes) if (shown.has(v.slice(0, v.indexOf('#')))) out.set(k, v)
  return out
}

/** a document with a format's marker (a spec file, not a fragment or a plain schema) */
const marked = (p: Prepared | Parsed): boolean => {
  const d = p.doc
  if (!('format' in p) || p.role !== 'api' || !isObject(d)) return false
  return p.file.format !== undefined || ['openapi', 'asyncapi', 'graphapi', 'protoapi', '$schema'].some((k) => d[k] !== undefined)
}

/**
 * A set's files shown: the host's roots, else every file with a format marker that no other such file uses, and every
 * fragment or unreadable file that no file uses (a fragment shown as a library); the rest are sources, inline where a
 * shown file uses them. `extra`: files read on demand (sources only).
 */
function rootsOf(
  ready: Map<string, Prepared | Parsed>,
  set: WorkerSet,
  ctx: SideCtx,
  extra: Iterable<Parsed>,
): { shown: Set<string>; sources: WorkspaceSource[] } {
  const all = [...ready.values()]
  const refsOf = (p: Prepared | Parsed) => ('refs' in p ? p.refs : [])
  const shown = new Set<string>()
  if (set.entry !== undefined) shown.add(set.entry)
  else if (set.roots) for (const r of set.roots) shown.add(r)
  else {
    const usedByMarked = new Set<string>()
    const usedByAny = new Set<string>()
    for (const p of all) {
      for (const r of refsOf(p)) {
        usedByAny.add(r)
        if (marked(p)) usedByMarked.add(r)
      }
    }
    for (const p of all) {
      const id = p.file.id
      if (marked(p) ? !usedByMarked.has(id) : !usedByAny.has(id) && (!('format' in p) || isFragment(rawDoc(p))) && !ctx.inPlace.has(id))
        shown.add(id)
    }
  }
  const users = new Map<string, string[]>()
  for (const id of shown) {
    const p = ready.get(id)
    for (const r of p ? refsOf(p) : []) users.set(r, [...(users.get(r) ?? []), id])
  }
  const sources: WorkspaceSource[] = []
  const side = ctx.side ? { side: ctx.side } : {}
  for (const p of all) {
    if (shown.has(p.file.id)) continue
    const used = users.get(p.file.id) ?? []
    sources.push({
      path: p.file.path,
      role: used.length || ctx.inPlace.has(p.file.path) ? 'inline' : 'unused',
      usedBy: used,
      ...side,
      ...('error' in p && p.error ? { error: p.error } : {}),
    })
  }
  for (const p of extra) sources.push({ path: p.file.path, role: 'inline', usedBy: users.get(p.file.id) ?? [], read: true, ...side })
  return { shown, sources }
}

/** a set's fragment shown on its own (nothing references it) is a library, though no file gave it a format */
const libraryOf = (p: Prepared, set: boolean): 'api' | 'library' =>
  set && !marked(p) && p.role === 'api' && isFragment(rawDoc(p)) ? 'library' : p.role

/** the parsed document a file was made from (before a library's format was put around it) */
const docs0 = new WeakMap<Prepared, unknown>()
const rawDoc = (p: Prepared | Parsed) => docs0.get(p as Prepared) ?? p.doc

/** a side's files: the texts the worker holds filled in, the set's non-document files kept for in-place reads */
function sideOf(
  files: WorkerFile[],
  set: WorkerSet | undefined,
  side: 'before' | 'after' | undefined,
  read: LoadOptions['read'],
): {
  docs: WorkerFile[]
  ctx: SideCtx
} {
  const ctx: SideCtx = {
    ...(set ? { set } : {}),
    ...(side ? { side } : {}),
    ...(set?.read && read ? { read } : {}),
    reads: new Map(),
    texts: new Map(),
    inPlace: new Set(),
    count: files.length,
  }
  const docs: WorkerFile[] = []
  for (const f of files) {
    const held = f.input === undefined && f.content !== undefined ? store.text(f.content) : undefined
    const input = f.input ?? (held !== undefined ? { text: held, name: f.path } : undefined)
    const file: WorkerFile = input ? { ...f, input } : { ...f, error: f.error ?? { kind: 'unavailable', message: 'the text was not kept' } }
    if (set && input && 'text' in input) ctx.texts.set(normal(f.path), input.text)
    if (set && !f.error && !DOC_FILE.test(f.path)) continue
    docs.push(file)
  }
  return { docs, ctx }
}

/** the contents a request names that the worker does not hold (the texts it carries kept first) */
export function missingContents(req: WorkspaceRequest): string[] {
  const all = [...(req.files ?? []), ...(req.before ?? []), ...(req.after ?? [])]
  for (const f of all) if (f.input && 'text' in f.input && f.content !== undefined) store.put(f.content, f.input.text)
  const out = new Set<string>()
  for (const f of all) if (!f.input && !f.error && f.content !== undefined && !store.has(f.content)) out.add(f.content)
  return [...out]
}

export interface LoadOptions {
  /** the host's reader, through the page (a set's misses, an embed's entry) */
  read?: (ask: ReadAsk) => Promise<ReadAnswer>
}

/** a shown file that references deeper than the limit: its error */
const tooDeep = (p: Prepared, set: WorkerSet | undefined): string | undefined =>
  set && p.depth > set.limits.maxDepth
    ? `references nest ${p.depth} files deep: more than the limit of ${set.limits.maxDepth} (limits.maxDepth)`
    : undefined

/**
 * Load a workspace: every file parsed (one failing is that file's error), bundled where it references another, and
 * loaded (documentation) or compared pair by pair (a pair with one side only: against an empty document of its own).
 * A set shows its roots only; an embed's entry is read first. Contents the worker no longer holds: `need`.
 */
export async function loadWorkspace(
  req: WorkspaceRequest,
  gen: number,
  o: LoadOptions = {},
): Promise<{ sessions: Map<string, HandlerSession>; response: Omit<WorkspaceResponse, 'id' | 'ms'> } | Omit<NeedResponse, 'id'>> {
  const need = missingContents(req)
  if (need.length) return { type: 'need', contents: need }
  lib ??= await import('api-ref-bundler')
  const sessions = new Map<string, HandlerSession>()
  const results: WorkspaceFileResult[] = []
  const fail = (id: string, kind: string, message: string) => results.push({ id, ok: false, kind, message })
  const adapterOf = (f: FormatId): Promise<FormatAdapter> => loadAdapter(f)
  const filtered = (o: Outline | undefined, homes: ReadonlyMap<string, string>) => (o ? dropHoisted(o, homes) : o)

  if (!req.pairs) {
    const { docs: listed, ctx } = sideOf(req.files ?? [], req.set, undefined, o.read)
    const parsed = await Promise.all(listed.map((f) => parse(f, ctx)))
    // an embed's entry: read first (it is the file shown)
    const entry = req.set?.entry
    if (entry !== undefined && !parsed.some((p) => p.file.path === entry)) {
      const r = await readDoc(entry, ctx)
      if (r instanceof RefFail) {
        const why = r.kind === 'missing' ? 'not found' : r.kind === 'limit' ? 'not read: a limit was reached' : (r.reason ?? r.kind)
        return { sessions, response: { type: 'workspace', files: [{ id: entry, ok: false, kind: r.kind, message: `${entry}: ${why}` }] } }
      }
      r.read = false
      ctx.reads.delete(entry)
      parsed.push(r)
    }
    const files = parsed.map((p) => p.file)
    const ready = await prepare(parsed, (f) => f.id, hoistPrefixes(files.map((f) => f.id)), ctx)
    for (const p of parsed) {
      const r = ready.get(p.file.id)
      if (r && 'format' in r) docs0.set(r, p.doc)
    }
    const extra = (await Promise.all(ctx.reads.values())).filter((r): r is Parsed => !(r instanceof RefFail))
    const { shown, sources } = req.set ? rootsOf(ready, req.set, ctx, extra) : { shown: undefined, sources: undefined }
    for (const f of files) {
      if (shown && !shown.has(f.id)) continue
      const p = ready.get(f.id)!
      if (!('format' in p)) {
        fail(f.id, p.error?.kind ?? 'parse', p.error?.message ?? 'could not be read')
        continue
      }
      const deep = tooDeep(p, req.set)
      if (deep) {
        fail(f.id, 'too-large', deep)
        continue
      }
      try {
        const adapter = await adapterOf(p.format)
        const s = docSession(p.doc, p.format, adapter, gen)
        s.problems.after = problemsOf(p.doc)
        s.file = f.id
        const listedHere = listedHomes(p.homes, shown)
        if (listedHere.size) s.hoisted = [...listedHere.keys()]
        s.outlines = { after: filtered(s.outlines.after, listedHere)! }
        sessions.set(f.id, s)
        const o2 = s.outlines.after
        const role = libraryOf(p, !!shown)
        results.push({
          id: f.id,
          ok: true,
          format: p.format,
          role,
          ...titleOf(o2),
          ...(o2?.version ? { version: o2.version } : {}),
          outlines: s.outlines,
          refs: shown ? p.refs.filter((r) => shown.has(r)) : p.refs,
          convertMs: p.ms,
        })
      } catch (e: any) {
        fail(f.id, e?.name === 'UnsupportedSpecError' ? 'unsupported' : 'parse', String(e?.message ?? e))
      }
    }
    return { sessions, response: { type: 'workspace', files: results, ...(sources ? { sources } : {}) } }
  }

  // a comparison: each side's files read and bundled, hoisting under the pair's id
  const pairOf = new Map<string, string>()
  for (const p of req.pairs) {
    if (p.before !== undefined) pairOf.set(`b:${p.before}`, p.id)
    if (p.after !== undefined) pairOf.set(`a:${p.after}`, p.id)
  }
  const sb = sideOf(req.before ?? [], req.sets?.before, 'before', o.read)
  const sa = sideOf(req.after ?? [], req.sets?.after, 'after', o.read)
  const [pb, pa] = await Promise.all([Promise.all(sb.docs.map((f) => parse(f, sb.ctx))), Promise.all(sa.docs.map((f) => parse(f, sa.ctx)))])
  const prefixes = hoistPrefixes(req.pairs.map((p) => p.id))
  const [rb, ra] = await Promise.all([
    prepare(pb, (f) => pairOf.get(`b:${f.id}`) ?? f.id, prefixes, sb.ctx),
    prepare(pa, (f) => pairOf.get(`a:${f.id}`) ?? f.id, prefixes, sa.ctx),
  ])
  for (const [list, ready] of [
    [pb, rb],
    [pa, ra],
  ] as const)
    for (const p of list) {
      const r = ready.get(p.file.id)
      if (r && 'format' in r) docs0.set(r, p.doc)
    }
  // sets: the pairs shown (either side a root), the others' files as sources
  const sets = req.sets
  let shownPairs: Set<string> | undefined
  const sources: WorkspaceSource[] = []
  if (sets?.before || sets?.after) {
    const extra = async (c: SideCtx) => (await Promise.all(c.reads.values())).filter((r): r is Parsed => !(r instanceof RefFail))
    const xb = rootsOf(rb, sets.before ?? { limits: sets.after!.limits }, sb.ctx, await extra(sb.ctx))
    const xa = rootsOf(ra, sets.after ?? { limits: sets.before!.limits }, sa.ctx, await extra(sa.ctx))
    shownPairs = new Set(
      req.pairs
        .filter((p) => (p.before !== undefined && xb.shown.has(p.before)) || (p.after !== undefined && xa.shown.has(p.after)))
        .map((p) => p.id),
    )
    sources.push(...xa.sources, ...xb.sources)
  }
  const keys = new Map<string, number>()
  const totals = emptyCounts()
  for (const pair of req.pairs) {
    if (shownPairs && !shownPairs.has(pair.id)) continue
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
    const deep = (pb2 && tooDeep(pb2, sets?.before)) || (pa2 && tooDeep(pa2, sets?.after))
    if (deep) {
      fail(pair.id, 'too-large', deep)
      continue
    }
    const format = (pa2 ?? pb2)!.format
    try {
      const adapter = await adapterOf(format)
      const beforeDoc = pb2 ? pb2.doc : skeleton(pa2!.doc)
      const afterDoc = pa2 ? pa2.doc : skeleton(pb2!.doc)
      const homes = new Map([...(pb2?.homes ?? []), ...(pa2?.homes ?? [])])
      const listed = listedHomes(homes, shownPairs)
      // the same contents on both sides (every file of both closures): unchanged, without running the diff
      const same = pb2?.sig !== undefined && pb2.sig === pa2?.sig
      const { session, index, summary } = same
        ? sameSession(afterDoc, format, adapter, gen)
        : await compareSession(beforeDoc, afterDoc, format, adapter, gen)
      session.file = pair.id
      if (listed.size) session.hoisted = [...listed.keys()]
      session.problems = {
        before: problemsOf(beforeDoc),
        after: problemsOf(afterDoc),
        merged: problemsOf(afterDoc),
      }
      session.outlines = {
        merged: filtered(session.outlines.merged, listed),
        before: filtered(session.outlines.before, listed),
        after: filtered(session.outlines.after, listed),
      }
      const fs = fileSummary(summary, index.changes, homes, listed, pair.id, keys)
      // each change's address: in the file that declares it (a hoisted definition's home), else in this file
      for (const c of index.changes) c.address = homeOf(c.origin ?? c.path, homes) ?? `${pair.id}#${c.path}`
      if (listed.size) {
        const shownEntries = session.outlines.merged?.entries
        fs.entries = fs.entries.filter(([id]) => !shownEntries || shownEntries.has(id) || id.startsWith('node:'))
      }
      for (let i = 0; i < 6; i++) totals[i]! += fs.totals[i]!
      sessions.set(pair.id, session)
      const renamed =
        pb2 && pa2 && (pb2.file.id !== pa2.file.id || normal(pb2.file.path) !== normal(pa2.file.path) || pb2.file.title !== pa2.file.title)
      const status = !pb2 ? 'added' : !pa2 ? 'removed' : renamed ? 'renamed' : changedPair(fs) ? 'changed' : 'unchanged'
      const vb = session.outlines.before?.version
      const va = session.outlines.after?.version
      const refs = [...new Set([...(pb2?.refs ?? []), ...(pa2?.refs ?? [])].map((r) => pairOf.get(`a:${r}`) ?? pairOf.get(`b:${r}`) ?? r))]
      results.push({
        id: pair.id,
        ok: true,
        format,
        role: libraryOf(pa2 ?? pb2!, !!shownPairs),
        ...titleOf(session.outlines.after ?? session.outlines.before),
        ...(vb || va ? { version: vb === va ? va! : { ...(pb2 && vb ? { before: vb } : {}), ...(pa2 && va ? { after: va } : {}) } } : {}),
        outlines: session.outlines,
        summary: fs,
        status,
        refs: shownPairs ? refs.filter((r) => shownPairs.has(r)) : refs,
        convertMs: (pb2?.ms ?? 0) + (pa2?.ms ?? 0),
      })
    } catch (e: any) {
      fail(pair.id, 'compare', String(e?.message ?? e))
    }
  }
  const totalsDeduped = emptyCounts()
  for (const t of keys.values()) totalsDeduped[t]!++
  return {
    sessions,
    response: { type: 'workspace', files: results, totals, totalsDeduped, ...(sources.length || shownPairs ? { sources } : {}) },
  }
}

export type { DocKey }
