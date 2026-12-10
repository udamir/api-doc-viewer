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
import { baseName, hoistPrefixes, normPath, prefixOf, resolvePath } from '../core/files'
import type { ChangeRecord, Counts, DiffSummaryData, FormatId, Group, Outline, Problem, RefProblem } from '../core/types'
import { detectFormat, loadAdapter } from '../formats/registry'
import { isUnsupported, messageOf } from '../core/errors'
import { type InPlaceLookup, needsFullProto, problemsOf, setProblems, toDocument, withProtoIssues } from './convert'
import { compareSession, docSession, sameSession, type HandlerSession } from './docs'
import type {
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
  /** a set's `.proto` file: the files its build imported (directly or not), by repository path */
  imports?: ProtoImport[]
}

/** a file a `.proto` build imported: its repository path and content id; `read` through the host's reader */
interface ProtoImport {
  path: string
  /** the import path it was asked for */
  imp: string
  content?: string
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
  /** the set's texts by path (`.md` and `.proto` references read in place, `.proto` imports) */
  texts: Map<string, string>
  /** the set's content ids by path */
  contents: Map<string, string>
  /** files a `.proto` build read through the reader (sources only) */
  protoReads: Map<string, Parsed>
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

/**
 * The file parts of a document's `$ref`s to other JSON or YAML files (`.proto` and `.md` references are read by the
 * converter); `first`: only the first one found
 */
function refTargets(doc: unknown, first = false): string[] {
  const out = new Set<string>()
  const seen = new Set<object>()
  const stack: unknown[] = [doc]
  while (stack.length) {
    const v = stack.pop()
    if (typeof v !== 'object' || v === null || seen.has(v)) continue
    seen.add(v)
    if (!Array.isArray(v)) {
      const r = (v as { $ref?: unknown }).$ref
      const target = typeof r === 'string' ? FOREIGN.exec(r)?.[1] : undefined
      if (target !== undefined && !IN_PLACE.test(target)) {
        out.add(target)
        if (first) break
      }
    }
    for (const x of Array.isArray(v) ? v : Object.values(v)) if (typeof x === 'object' && x !== null) stack.push(x)
  }
  return [...out]
}

/** whether a document has `$ref`s to other files the bundler resolves */
const hasForeignRefs = (doc: unknown): boolean => refTargets(doc, true).length > 0

/** api-ref-bundler, imported with the first workspace (one document never needs it) */
let lib!: typeof RefBundler
/** a path in its canonical form, as api-ref-bundler names documents */
const normal = normPath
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
  const kind = 'text' in input ? kindOf(input.name) : 'doc'
  if (ctx?.set && kind === 'proto' && 'text' in input) return parseSetProto(file, input.text, ctx, t0)
  const keep = file.content !== undefined && 'text' in input && !input.files ? file.content : undefined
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
  } catch (e) {
    const message = messageOf(e)
    const kind = /HTTP \d+|fetch/i.test(message) ? 'fetch' : isUnsupported(e) ? 'unsupported' : 'parse'
    out = { file, error: { kind, message }, ms: performance.now() - t0 }
  }
  if (volatile) out.volatile = true
  else if (keep !== undefined) store.setParsed(keep, kind, out.error ? { error: out.error } : { doc: out.doc })
  return out
}

/** a `.md` or `.proto` reference of a set's document: from the set by its resolved path, else from the reader */
async function inPlace(ref: string, from: string, ctx: SideCtx): Promise<{ text: string } | { problem: Omit<Problem, 'pointer'> }> {
  const path = resolvePath(ref, normal(from))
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

/** what a repository path never holds: a path with one is refused, the reader is not asked */
const NOT_A_PATH = /[?#:\\]/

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
    if (NOT_A_PATH.test(path))
      return new RefFail('unreadable', `"${path}" is not a repository path: "?", "#", ":" and "\\" are not allowed`)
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
      title: baseName(path),
      path,
      input: { text: r.text, name: r.name ?? path },
      ...(r.content !== undefined ? { content: r.content } : {}),
    }
    const parsed = await parse(file, ctx)
    parsed.read = true
    if (parsed.doc === undefined) return new RefFail('unreadable', parsed.error?.message)
    const bad = malformedRefs(parsed.doc)
    if (bad.length) return new RefFail('unreadable', malformedMessage(bad))
    return parsed
  })
  ctx.reads.set(path, p)
  return p
}

/** a file's format and whether it is shown as an API or as a library of definitions */
interface FormatOf {
  format: FormatId
  role: 'api' | 'library'
  version?: string
}

/** what bundling one side's files shares */
interface BundleEnv {
  /** a file of the side by its exact path, as the bundler asks for them */
  find: (path: string) => Parsed | undefined
  /** the id a file's hoisted definitions are named after */
  idOf: (f: WorkerFile) => string
  /** each file's hoisted prefix; a file read on demand gets one when it is first used */
  prefixes: Map<string, string>
  ctx: SideCtx
  /** files that could not be read: a reference to one is a problem of its own kind, not a missing file */
  unreadable: ReadonlySet<string>
}

/**
 * One side's files made ready: library fragments read with their referrer's format, each file with references to
 * the others bundled (`naming` gives each hoisted definition the name `<file id>.<name>`; `idOf` the id used for a
 * file: the pair's in a comparison, so both versions hoist under the same names).
 */
async function prepare(
  given: Parsed[],
  idOf: (f: WorkerFile) => string,
  prefixes: Map<string, string>,
  ctx: SideCtx,
): Promise<Map<string, Prepared | Parsed>> {
  const out = new Map<string, Prepared | Parsed>()
  // a file whose references the bundler cannot read is that file's error (and unreadable to the files that use it)
  const parsed = given.map((p) => (p.doc !== undefined && malformedRefs(p.doc).length ? withMalformed(p) : p))
  const ok = parsed.filter((p) => p.doc !== undefined)
  // documents by their exact path, as the bundler asks for them (no base-name guess: `../other/schemas.yaml` never
  // stands for an unrelated `schemas.yaml`)
  const byPath = new Map<string, Parsed>()
  for (const p of ok) byPath.set(normal(p.file.path), p)
  const find = (path: string): Parsed | undefined => byPath.get(normal(path))
  const foreign = new Map<Parsed, boolean>()
  for (const p of ok) foreign.set(p, hasForeignRefs(p.doc))
  const formats = formatsOf(ok, foreign, find, out)
  const unreadable = new Set(parsed.filter((p) => p.doc === undefined).map((p) => normal(p.file.path)))
  const env: BundleEnv = { find, idOf, prefixes, ctx, unreadable }
  for (const p of ok) {
    const f = formats.get(p)
    if (f && !out.has(p.file.id)) out.set(p.file.id, await bundleFile(p, f, foreign.get(p) === true, env).catch((e) => unbundled(p, e)))
  }
  for (const p of parsed) if (!out.has(p.file.id)) out.set(p.file.id, p)
  return out
}

/**
 * The files' formats: detected; a fragment referenced by another file takes the referrer's format (its own `format`
 * wins), else it is read as JSON Schema. A file whose format is not read gets its error in `out`.
 */
function formatsOf(
  ok: readonly Parsed[],
  foreign: ReadonlyMap<Parsed, boolean>,
  find: (path: string) => Parsed | undefined,
  out: Map<string, Prepared | Parsed>,
): Map<Parsed, FormatOf> {
  const formats = new Map<Parsed, FormatOf>()
  for (const p of ok) {
    if (isFragment(p.doc)) continue
    try {
      const f = p.file.format ?? detectFormat(p.doc)
      const version = (p.doc as Record<string, unknown>)[f]
      formats.set(p, { format: f, role: 'api', version: typeof version === 'string' ? version : undefined })
    } catch (e) {
      out.set(p.file.id, { ...p, doc: undefined, error: { kind: 'unsupported', message: messageOf(e) } })
    }
  }
  const referrers = new Map<Parsed, Parsed[]>()
  for (const p of ok) {
    if (!foreign.get(p)) continue
    for (const target of refTargets(p.doc)) {
      const t = find(resolvePath(target, normal(p.file.path)))
      if (t && t !== p) referrers.set(t, [...(referrers.get(t) ?? []), p])
    }
  }
  for (const p of ok) {
    if (formats.has(p) || out.has(p.file.id)) continue
    const by = (referrers.get(p) ?? []).map((r) => formats.get(r)).find((x) => x && (x.format === 'openapi' || x.format === 'asyncapi'))
    const format = p.file.format ?? by?.format
    formats.set(p, format ? { format, role: 'library', version: by?.version } : { format: 'jsonschema', role: 'api' })
  }
  return formats
}

/** a file whose references the bundler could not follow at all (it threw): the file's error, the other files load */
const unbundled = (p: Parsed, e: unknown): Parsed => ({
  ...p,
  doc: undefined,
  error: { kind: 'parse', message: `its references could not be resolved: ${messageOf(e)}` },
})

/**
 * the references to other files whose `%` escapes the bundler cannot read: api-ref-bundler 1.1.0 throws on a
 * malformed escape (`100%.yaml`); a bundler that reads it as written has none
 */
const malformedRefs = (doc: unknown): string[] => {
  if (!bundlerThrows() || typeof doc !== 'object' || doc === null) return []
  let bad = badRefs.get(doc)
  if (!bad) badRefs.set(doc, (bad = refTargets(doc).filter(malformed)))
  return bad
}
/** each document's malformed references, kept while the document is (a file loaded again unchanged is not walked again) */
const badRefs = new WeakMap<object, string[]>()
let throws: boolean | undefined
const bundlerThrows = (): boolean => {
  if (throws === undefined)
    throws = (() => {
      try {
        lib.normalizeDocumentId('a%zz')
        return false
      } catch {
        return true
      }
    })()
  return throws
}
/** a file with such references: its error, naming them */
const withMalformed = (p: Parsed): Parsed => ({
  ...p,
  doc: undefined,
  error: { kind: 'parse', message: malformedMessage(malformedRefs(p.doc)) },
})
const malformedMessage = (refs: string[]) => `a reference holds a malformed "%" escape: ${refs.map((r) => `\`${r}\``).join(', ')}`

/** whether a path has a `%` escape `decodeURIComponent` cannot read */
const malformed = (path: string): boolean => {
  try {
    decodeURIComponent(path)
    return false
  } catch {
    return true
  }
}

/** a file bundled with the files it references (a bundle kept from an earlier load when every file used is the same) */
async function bundleFile(p: Parsed, f: FormatOf, foreign: boolean, env: BundleEnv): Promise<Prepared> {
  const { find, idOf, prefixes, ctx } = env
  const t0 = performance.now()
  const from = normal(p.file.path)
  const own = p.file.content !== undefined && !p.volatile ? `${from}=${p.file.content}` : undefined
  const problems: Problem[] = [...problemsOf(p.doc)]
  if (p.imports) return finish(p, f, protoBundled(p, own, problems, env), ctx.side, t0)
  if (!foreign)
    return finish(p, f, { doc: p.doc, problems, homes: new Map(), refs: [], ...(own ? { sig: own } : {}), depth: 0 }, ctx.side, t0)
  // a bundle kept from an earlier load: the same file, format and contents of every file it uses, the same names
  const key = own ? `${own}\0${f.format}\0${f.role}\0${f.version ?? ''}\0${idOf(p.file)}` : undefined
  const kept = key ? store.bundle<KeptBundle>(key) : undefined
  if (kept && keptValid(kept, find, idOf, prefixes)) return finish(p, f, kept, ctx.side, t0)
  const b = await bundleWith(p, from, problems, env)
  // the closure's contents (every file used has a content id)
  const sig =
    own && b.used.every((t) => t.file.content !== undefined && !t.volatile)
      ? [own, ...b.used.map((t) => `${normal(t.file.path)}=${t.file.content}`).sort()].join('\n')
      : undefined
  const bundled: Bundled = { doc: b.doc, problems, homes: b.homes, refs: b.refs, ...(sig ? { sig } : {}), depth: b.depth }
  // kept only when every file it used is one of the set's (a file read through the reader is not checked on reuse)
  if (key && sig && !b.failed && b.used.every((t) => !t.read))
    store.setBundle(key, {
      ...bundled,
      problems: problems.filter((x) => !x.ref),
      sig,
      deps: b.used.map((t) => [normal(t.file.path), t.file.content ?? '', idOf(t.file), prefixes.get(idOf(t.file))]),
    } satisfies KeptBundle)
  return finish(p, f, bundled, ctx.side, t0)
}

/** a file bundled by api-ref-bundler: the bundle, its hoisted definitions' homes, the files used, how deep they go */
async function bundleWith(p: Parsed, from: string, problems: Problem[], env: BundleEnv) {
  const { find, idOf, prefixes, ctx, unreadable } = env
  const side = ctx.side
  const reader = ctx.read !== undefined
  const docs = new Map<string, Parsed>()
  let failed = false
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
          const prefix = prefixOf(prefixes, id)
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
  const doc = b.bundle()
  const homes = new Map<string, string>()
  const refs = new Set<string>()
  for (const [out, loc] of b.sourceMap) {
    const ptr = refToPointer(out.startsWith('#') ? out : `#${out}`)
    const t = docs.get(loc.document) ?? find(loc.document)
    if (ptr === undefined || !t || t === p) continue
    refs.add(t.file.id)
    homes.set(ptr, `${idOf(t.file)}#${toPointer(loc.tokens)}`)
  }
  // a target's wave counts the references followed before it (0: one from this file)
  let depth = 0
  for (const t of b.graph.targets.values()) if (t.document !== from) depth = Math.max(depth, t.wave + 1)
  return { doc, homes, refs: [...refs], used: [...docs.values()].filter((t) => t !== p), depth, failed }
}

/** a file bundled: its document, its problems, its hoisted definitions' homes and the files it uses */
interface Bundled {
  doc: unknown
  problems: Problem[]
  homes: Map<string, string>
  refs: string[]
  /** the contents of its closure, when every file has a content id */
  sig?: string
  /** the longest chain of files its references go through */
  depth: number
}

/** a bundle kept by its file's content and format: valid while every file it used has the same content and name */
interface KeptBundle extends Bundled {
  sig: string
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
function finish(p: Parsed, f: FormatOf, b: Bundled, side: 'before' | 'after' | undefined, t0: number): Prepared {
  let doc = b.doc
  if (f.role === 'library' && isObject(doc)) doc = asFormat(doc, f.format, f.version, p.file.title)
  const list = side ? b.problems.map((x) => (x.ref && x.ref.side !== side ? { ...x, ref: { ...x.ref, side } } : x)) : b.problems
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
    homes: b.homes,
    refs: b.refs,
    ms: p.ms + performance.now() - t0,
    ...(b.sig ? { sig: b.sig } : {}),
    depth: b.depth,
  }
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
function refMessage(r: RefProblem): string {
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

/** the hoisted pointer a pointer is in, if any: the pointer or one of its parents (a lookup per level, not per home) */
function hoistedOf(p: string | undefined, homes: ReadonlyMap<string, string>): string | undefined {
  if (p === undefined || !homes.size) return undefined
  for (let q = p; ;) {
    if (homes.has(q)) return q
    const i = q.lastIndexOf('/')
    if (i <= 0) return undefined
    q = q.slice(0, i)
  }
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

/** a document's title, version and spec version, from its outline (`p`: the file, for the title of its own API) */
const titleOf = (o: Outline | undefined, p?: Prepared) => {
  const title = p ? apiTitleOf(p, o) : o?.title
  return { ...(title ? { apiTitle: title } : {}), ...(o?.specVersion ? { specVersion: o.specVersion } : {}) }
}

/** a set's `.proto` document: the import path of the file it was built for */
const protoEntries = new WeakMap<object, string>()

/**
 * The title of a file's own API: OpenAPI and AsyncAPI `info.title`; Protobuf the single service the file declares,
 * else its package (none: no title); GraphQL none (SDL has no title)
 */
function apiTitleOf(p: Prepared, o: Outline | undefined): string | undefined {
  if (p.format === 'graphapi') return undefined
  if (p.format !== 'protoapi') return o?.title
  const doc = rawDoc(p)
  if (!isObject(doc)) return undefined
  const services = isObject(doc.services) ? Object.entries(doc.services) : []
  if (services.length === 1) {
    const [fqn, svc] = services[0]!
    return (isObject(svc) && typeof svc.title === 'string' && svc.title) || fqn.split('.').pop()
  }
  const files = isObject(doc.files) ? doc.files : {}
  const entry = protoEntries.get(doc)
  const pkgOf = (f: unknown) => (isObject(f) && typeof f.package === 'string' ? f.package : undefined)
  if (entry !== undefined) return pkgOf(files[entry])
  const pkgs = new Set(
    Object.values(files)
      .filter((f) => !(isObject(f) && f.bundled))
      .map(pkgOf),
  )
  return pkgs.size === 1 ? [...pkgs][0] : undefined
}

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
      if (
        marked(p)
          ? !usedByMarked.has(id) || declaresService(p)
          : !usedByAny.has(id) && (!('format' in p) || isFragment(rawDoc(p))) && !ctx.inPlace.has(id)
      )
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

/** a set's `.proto` file that declares a service: shown even when another file imports it */
const declaresService = (p: Prepared | Parsed): boolean =>
  'format' in p && p.format === 'protoapi' && isObject(p.doc) && isObject(p.doc.services) && Object.keys(p.doc.services).length > 0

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
    contents: new Map(),
    protoReads: new Map(),
    inPlace: new Set(),
    count: files.length,
  }
  const docs: WorkerFile[] = []
  for (const f of files) {
    const held = f.input === undefined && f.content !== undefined ? store.text(f.content) : undefined
    const input = f.input ?? (held !== undefined ? { text: held, name: f.path } : undefined)
    const file: WorkerFile = input ? { ...f, input } : { ...f, error: f.error ?? { kind: 'unavailable', message: 'the text was not kept' } }
    if (set && input && 'text' in input) ctx.texts.set(normal(f.path), input.text)
    if (set && f.content !== undefined) ctx.contents.set(normal(f.path), f.content)
    // a set's .proto files are one input, by their paths under the set's root: each can be read in place too
    if (set && input && 'proto' in input)
      for (const [rel, text] of Object.entries(input.proto)) ctx.texts.set(normal(set.root ? `${set.root}/${rel}` : rel), text)
    if (set && !f.error && !DOC_FILE.test(f.path)) continue
    docs.push(file)
  }
  return { docs, ctx }
}

/** the contents a request names that the worker does not hold (the texts it carries kept first) */
function missingContents(req: WorkspaceRequest): string[] {
  const all = [...(req.files ?? []), ...(req.before ?? []), ...(req.after ?? [])]
  for (const f of all) if (f.input && 'text' in f.input && f.content !== undefined) store.put(f.content, f.input.text)
  const out = new Set<string>()
  for (const f of all) if (!f.input && !f.error && f.content !== undefined && !store.has(f.content)) out.add(f.content)
  return [...out]
}

interface LoadOptions {
  /** the host's reader, through the page (a set's misses, an embed's entry) */
  read?: (ask: ReadAsk) => Promise<ReadAnswer>
}

/** a shown file that references deeper than the limit: its error */
const tooDeep = (p: Prepared, set: WorkerSet | undefined): string | undefined =>
  set && p.depth > set.limits.maxDepth
    ? `references nest ${p.depth} files deep: more than the limit of ${set.limits.maxDepth} (limits.maxDepth)`
    : undefined

type Loaded = { sessions: Map<string, HandlerSession>; response: Omit<WorkspaceResponse, 'id' | 'ms'> }

/**
 * Load a workspace: every file parsed (one failing is that file's error), bundled where it references another, and
 * loaded (documentation) or compared pair by pair (a pair with one side only: against an empty document of its own).
 * A set shows its roots only; an embed's entry is read first. Contents the worker no longer holds: `need`.
 */
export async function loadWorkspace(req: WorkspaceRequest, gen: number, o: LoadOptions = {}): Promise<Loaded | Omit<NeedResponse, 'id'>> {
  const need = missingContents(req)
  if (need.length) return { type: 'need', contents: need }
  lib ??= await import('api-ref-bundler')
  return req.pairs ? comparePairs(req, req.pairs, gen, o) : loadFiles(req, gen, o)
}

/** a file that could not be loaded or compared: its result */
const failed = (id: string, kind: string, message: string): WorkspaceFileResult => ({ id, ok: false, kind, message })

/** the files read for a set on demand (its sources only) */
const readFiles = async (c: SideCtx) => [
  ...(await Promise.all(c.reads.values())).filter((r): r is Parsed => !(r instanceof RefFail)),
  ...c.protoReads.values(),
]

/** the prepared files' parsed documents, before a library's format was put around them */
function keepRaw(parsed: readonly Parsed[], ready: ReadonlyMap<string, Prepared | Parsed>): void {
  for (const p of parsed) {
    const r = ready.get(p.file.id)
    if (r && 'format' in r) docs0.set(r, p.doc)
  }
}

/** documentation: each file (a set's roots) loaded in a session of its own */
async function loadFiles(req: WorkspaceRequest, gen: number, o: LoadOptions): Promise<Loaded> {
  const sessions = new Map<string, HandlerSession>()
  const { docs: listed, ctx } = sideOf(req.files ?? [], req.set, undefined, o.read)
  const parsed = await Promise.all(listed.map((f) => parse(f, ctx)))
  // an embed's entry: read first (it is the file shown)
  const entry = req.set?.entry
  if (entry !== undefined && !parsed.some((p) => p.file.path === entry)) {
    const r = await readDoc(entry, ctx)
    if (r instanceof RefFail) {
      const why = r.kind === 'missing' ? 'not found' : r.kind === 'limit' ? 'not read: a limit was reached' : (r.reason ?? r.kind)
      return { sessions, response: { type: 'workspace', files: [failed(entry, r.kind, `${entry}: ${why}`)] } }
    }
    r.read = false
    ctx.reads.delete(entry)
    parsed.push(r)
  }
  const files = parsed.map((p) => p.file)
  const ready = await prepare(parsed, (f) => f.id, hoistPrefixes(files.map((f) => f.id)), ctx)
  keepRaw(parsed, ready)
  const roots = req.set ? rootsOf(ready, req.set, ctx, await readFiles(ctx)) : undefined
  const shown = roots?.shown
  const results: WorkspaceFileResult[] = []
  for (const f of files) {
    const p = ready.get(f.id)
    if (!p || (shown && !shown.has(f.id))) continue
    results.push(await loadFile(f, p, shown, req.set, gen, sessions))
  }
  return { sessions, response: { type: 'workspace', files: results, ...(roots ? { sources: roots.sources } : {}) } }
}

/** one file loaded for documentation: its session kept in `sessions`, its result */
async function loadFile(
  f: WorkerFile,
  p: Prepared | Parsed,
  shown: ReadonlySet<string> | undefined,
  set: WorkerSet | undefined,
  gen: number,
  sessions: Map<string, HandlerSession>,
): Promise<WorkspaceFileResult> {
  if (!('format' in p)) return failed(f.id, p.error?.kind ?? 'parse', p.error?.message ?? 'could not be read')
  const deep = tooDeep(p, set)
  if (deep) return failed(f.id, 'too-large', deep)
  try {
    const adapter = await loadAdapter(p.format)
    const s = docSession(p.doc, p.format, adapter, gen)
    s.problems.after = problemsOf(p.doc)
    s.file = f.id
    const listedHere = listedHomes(p.homes, shown)
    if (listedHere.size) s.hoisted = listedHere
    const after = s.outlines.after ? dropHoisted(s.outlines.after, listedHere) : undefined
    s.outlines = after ? { after } : {}
    sessions.set(f.id, s)
    return {
      id: f.id,
      ok: true,
      format: p.format,
      role: libraryOf(p, !!shown),
      ...titleOf(after, p),
      ...(after?.version ? { version: after.version } : {}),
      outlines: s.outlines,
      refs: shown ? p.refs.filter((r) => shown.has(r)) : p.refs,
      convertMs: p.ms,
    }
  } catch (e) {
    return failed(f.id, isUnsupported(e) ? 'unsupported' : 'parse', messageOf(e))
  }
}

/** a comparison: each side's files read and bundled, hoisting under the pair's id, then compared pair by pair */
async function comparePairs(
  req: WorkspaceRequest,
  pairs: NonNullable<WorkspaceRequest['pairs']>,
  gen: number,
  o: LoadOptions,
): Promise<Loaded> {
  const pairOf = new Map<string, string>()
  for (const p of pairs) {
    if (p.before !== undefined) pairOf.set(`b:${p.before}`, p.id)
    if (p.after !== undefined) pairOf.set(`a:${p.after}`, p.id)
  }
  const sb = sideOf(req.before ?? [], req.sets?.before, 'before', o.read)
  const sa = sideOf(req.after ?? [], req.sets?.after, 'after', o.read)
  const [pb, pa] = await Promise.all([Promise.all(sb.docs.map((f) => parse(f, sb.ctx))), Promise.all(sa.docs.map((f) => parse(f, sa.ctx)))])
  const prefixes = hoistPrefixes(pairs.map((p) => p.id))
  const [rb, ra] = await Promise.all([
    // each side its own copy: a file read on demand is named within its side, whatever order the reads answer in
    prepare(pb, (f) => pairOf.get(`b:${f.id}`) ?? f.id, new Map(prefixes), sb.ctx),
    prepare(pa, (f) => pairOf.get(`a:${f.id}`) ?? f.id, new Map(prefixes), sa.ctx),
  ])
  keepRaw(pb, rb)
  keepRaw(pa, ra)
  // sets: the pairs shown (either side a root), the others' files as sources
  const sets = req.sets
  const limits = (sets?.before ?? sets?.after)?.limits
  let shownPairs: Set<string> | undefined
  const sources: WorkspaceSource[] = []
  if (sets && limits) {
    const xb = rootsOf(rb, sets.before ?? { limits }, sb.ctx, await readFiles(sb.ctx))
    const xa = rootsOf(ra, sets.after ?? { limits }, sa.ctx, await readFiles(sa.ctx))
    shownPairs = new Set(
      pairs
        .filter((p) => (p.before !== undefined && xb.shown.has(p.before)) || (p.after !== undefined && xa.shown.has(p.after)))
        .map((p) => p.id),
    )
    sources.push(...xa.sources, ...xb.sources)
  }
  const keys = new Map<string, number>()
  const totals = emptyCounts()
  const sessions = new Map<string, HandlerSession>()
  const results: WorkspaceFileResult[] = []
  for (const pair of pairs) {
    if (shownPairs && !shownPairs.has(pair.id)) continue
    const b = pair.before !== undefined ? rb.get(pair.before) : undefined
    const a = pair.after !== undefined ? ra.get(pair.after) : undefined
    const r = await comparePair(pair.id, b, a, { sets, shownPairs, pairOf, keys, gen })
    results.push(r.result)
    if (r.session) sessions.set(pair.id, r.session)
    if (r.totals) for (let i = 0; i < 6; i++) totals[i]! += r.totals[i]!
  }
  const totalsDeduped = emptyCounts()
  for (const t of keys.values()) totalsDeduped[t]!++
  return {
    sessions,
    response: { type: 'workspace', files: results, totals, totalsDeduped, ...(sources.length || shownPairs ? { sources } : {}) },
  }
}

/** what comparing the pairs of a load shares */
interface PairEnv {
  sets: WorkspaceRequest['sets']
  /** the pairs shown (a set's roots), when the sides are sets */
  shownPairs: ReadonlySet<string> | undefined
  /** a side's file id (`b:` / `a:` before it) → its pair's id */
  pairOf: ReadonlyMap<string, string>
  /** the workspace's deduplication keys of changes (`fileSummary`) */
  keys: Map<string, number>
  gen: number
}

/** one pair compared: its result, and its session when it could be compared */
async function comparePair(
  id: string,
  b: Prepared | Parsed | undefined,
  a: Prepared | Parsed | undefined,
  env: PairEnv,
): Promise<{ result: WorkspaceFileResult; session?: HandlerSession; totals?: Counts }> {
  const bad = [b, a].find((x): x is Parsed => x !== undefined && !('format' in x))
  if (bad) return { result: failed(id, bad.error?.kind ?? 'parse', `${bad.file.title}: ${bad.error?.message ?? 'could not be read'}`) }
  const pb = b as Prepared | undefined
  const pa = a as Prepared | undefined
  const one = pa ?? pb
  if (!one) return { result: failed(id, 'parse', 'neither version of the file was given') }
  if (pb && pa && pb.format !== pa.format)
    return { result: failed(id, 'unsupported', `Cannot compare ${pb.format} with ${pa.format}: pair them differently`) }
  const deep = (pb && tooDeep(pb, env.sets?.before)) || (pa && tooDeep(pa, env.sets?.after))
  if (deep) return { result: failed(id, 'too-large', deep) }
  const format = one.format
  try {
    const adapter = await loadAdapter(format)
    const beforeDoc = pb ? pb.doc : skeleton(one.doc)
    const afterDoc = pa ? pa.doc : skeleton(one.doc)
    const homes = new Map([...(pb?.homes ?? []), ...(pa?.homes ?? [])])
    const listed = listedHomes(homes, env.shownPairs)
    // the same contents on both sides (every file of both closures): unchanged, without running the diff
    const same = pb?.sig !== undefined && pb.sig === pa?.sig
    const { session, index, summary } = same
      ? sameSession(afterDoc, format, adapter, env.gen)
      : await compareSession(beforeDoc, afterDoc, format, adapter, env.gen)
    session.file = id
    if (listed.size) session.hoisted = listed
    session.problems = { before: problemsOf(beforeDoc), after: problemsOf(afterDoc), merged: problemsOf(afterDoc) }
    const drop = (x: Outline | undefined) => (x ? dropHoisted(x, listed) : x)
    session.outlines = { merged: drop(session.outlines.merged), before: drop(session.outlines.before), after: drop(session.outlines.after) }
    const fs = fileSummary(summary, index.changes, homes, listed, id, env.keys)
    // each change's address: in the file that declares it (a hoisted definition's home), else in this file
    for (const c of index.changes) c.address = homeOf(c.origin ?? c.path, homes) ?? `${id}#${c.path}`
    if (listed.size) {
      const shownEntries = session.outlines.merged?.entries
      fs.entries = fs.entries.filter(([e]) => !shownEntries || shownEntries.has(e) || e.startsWith('node:'))
    }
    const renamed =
      pb && pa && (pb.file.id !== pa.file.id || normal(pb.file.path) !== normal(pa.file.path) || pb.file.title !== pa.file.title)
    const status = !pb ? 'added' : !pa ? 'removed' : renamed ? 'renamed' : changedPair(fs) ? 'changed' : 'unchanged'
    const vb = session.outlines.before?.version
    const va = session.outlines.after?.version
    const version = vb === va ? va : { ...(pb && vb ? { before: vb } : {}), ...(pa && va ? { after: va } : {}) }
    const refs = [
      ...new Set([...(pb?.refs ?? []), ...(pa?.refs ?? [])].map((r) => env.pairOf.get(`a:${r}`) ?? env.pairOf.get(`b:${r}`) ?? r)),
    ]
    const shown = env.shownPairs
    const result: WorkspaceFileResult = {
      id,
      ok: true,
      format,
      role: libraryOf(one, !!shown),
      ...titleOf(session.outlines.after ?? session.outlines.before, pa ?? pb),
      ...(vb || va ? { version: version! } : {}),
      outlines: session.outlines,
      summary: fs,
      status,
      refs: shown ? refs.filter((r) => shown.has(r)) : refs,
      convertMs: (pb?.ms ?? 0) + (pa?.ms ?? 0),
    }
    return { result, session, totals: fs.totals }
  } catch (e) {
    return { result: failed(id, 'compare', messageOf(e)) }
  }
}

// ------------------------------------------------------------------------------------------------ Protobuf in a set

/** the folders a set's `.proto` import paths are relative to */
const importRootsOf = (set: WorkerSet): string[] => set.importRoots ?? [set.root ?? '']

/** a file's import path: relative to the first import root that holds it (protoc's `-I`), else its path */
function importPathOf(path: string, roots: readonly string[]): string {
  for (const r of roots) {
    if (r === '') return path
    if (path.startsWith(r + '/')) return path.slice(r.length + 1)
  }
  return path
}

/** a `.proto` build kept by its file's content: valid while every file it imported has the same content */
interface KeptProto {
  doc?: unknown
  error?: { kind: string; message: string }
  imports: ProtoImport[]
}

/**
 * A set's `.proto` file built on its own: its declarations in full, and of the files it imports only what it uses
 * (protoapi's `imports: 'referenced'`). Imports are the set's files under the import roots, else read through the
 * host's reader under each root in turn; protoapi's bundle (well-known types, googleapis) is consulted first. The files
 * imported are its `imports` (a file's own content id and theirs say when the build can be reused).
 */
async function parseSetProto(file: WorkerFile, text: string, ctx: SideCtx, t0: number): Promise<Parsed> {
  const set = ctx.set!
  const roots = importRootsOf(set)
  const entry = importPathOf(file.path, roots)
  const key = file.content !== undefined ? `proto\0${file.content}\0${entry}\0${roots.join('\0')}` : undefined
  const kept = key ? store.bundle<KeptProto>(key) : undefined
  if (kept && kept.imports.every((i) => !i.read && i.content !== undefined && ctx.contents.get(i.path) === i.content)) {
    const { imports } = kept
    return { file, ...(kept.error ? { error: kept.error } : { doc: kept.doc }), imports, ms: 0 }
  }
  const imports: ProtoImport[] = []
  const loader = async (imp: string): Promise<string | undefined> => {
    for (const r of roots) {
      const path = normal(r ? `${r}/${imp}` : imp)
      const given = ctx.texts.get(path)
      if (given !== undefined) {
        imports.push({ path, imp, ...(ctx.contents.has(path) ? { content: ctx.contents.get(path)! } : {}) })
        return given
      }
      if (!ctx.read) continue
      const got = await readText(path, ctx, file.path, imp)
      if (got instanceof RefFail) {
        if (got.kind === 'missing') continue
        return undefined
      }
      imports.push({ path, imp, ...(got.content !== undefined ? { content: got.content } : {}), read: true })
      if (!ctx.protoReads.has(path)) ctx.protoReads.set(path, { file: { id: path, title: baseName(path), path }, ms: 0, read: true })
      return got.text
    }
    return undefined
  }
  let out: Parsed
  try {
    const texts = [text, ...[...ctx.texts].filter(([p]) => /\.proto$/i.test(p)).map(([, t]) => t)]
    const m = await (needsFullProto(texts) ? import('protoapi') : import('protoapi/core'))
    const { document, issues } = await m.buildFromProtoAsync({ [entry]: text }, { entry: [entry], imports: 'referenced', loader })
    out = { file, doc: withProtoIssues(document, issues, entry), imports, ms: performance.now() - t0 }
    if (isObject(out.doc)) protoEntries.set(out.doc, entry)
  } catch (e) {
    out = { file, error: { kind: 'parse', message: messageOf(e) }, imports, ms: performance.now() - t0 }
  }
  if (key && imports.every((i) => !i.read && i.content !== undefined))
    store.setBundle(key, { ...(out.error ? { error: out.error } : { doc: out.doc }), imports } satisfies KeptProto)
  return out
}

/** the component kinds of a ProtoApi document whose declarations carry the file that declares them */
const PROTO_COMPONENTS = ['messages', 'enums', 'extensions']

/**
 * A set's `.proto` file made ready: its document as built (no `$ref` to other files), the set's files it imported as
 * its references, the declarations of imported files homed in those files (so a change of a shared message counts
 * once in the totals), and the contents of every file of the build as its closure's signature (when every one has an
 * id and none was read through the reader)
 */
function protoBundled(p: Parsed, own: string | undefined, problems: Problem[], env: BundleEnv): Bundled {
  const imports = p.imports ?? []
  const refs = [
    ...new Set(
      imports
        .map((i) => env.find(i.path)?.file.id ?? (i.read ? i.path : undefined))
        .filter((x): x is string => x !== undefined && x !== p.file.id),
    ),
  ]
  const sig =
    own && imports.every((i) => i.content !== undefined && !i.read)
      ? [own, ...imports.map((i) => `${i.path}=${i.content}`).sort()].join('\n')
      : undefined
  const homes = new Map<string, string>()
  const byImport = new Map(imports.map((i) => [i.imp, i.path]))
  const comps = isObject(p.doc) && isObject(p.doc.components) ? p.doc.components : {}
  for (const kind of PROTO_COMPONENTS) {
    const list = (comps as Record<string, unknown>)[kind]
    if (!isObject(list)) continue
    for (const [name, el] of Object.entries(list)) {
      const from = isObject(el) && typeof el.file === 'string' ? byImport.get(el.file) : undefined
      if (from === undefined) continue
      const t = env.find(from)
      const ptr = toPointer(['components', kind, name])
      homes.set(ptr, `${t ? env.idOf(t.file) : from}#${ptr}`)
    }
  }
  return { doc: p.doc, problems, homes, refs, ...(sig ? { sig } : {}), depth: imports.length ? 1 : 0 }
}
