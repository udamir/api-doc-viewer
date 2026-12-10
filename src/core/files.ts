/**
 * Several documents in one session (a workspace): the files a host gives, their ids, the entry keys and addresses
 * that name an entry or a pointer of one file, and how the files of two versions are paired. Pure: used on the page
 * (session, shells) and in the worker.
 */
import { hasScheme, normalizeDocumentId, resolveDocumentId } from 'api-ref-bundler'
import type { ApiInput, DiffSummary, FormatId } from './types'

/** one document of a workspace */
export interface ApiFile {
  /**
   * a stable id: a repository path works (`specs/orders.yaml`): no `:`, `#`, `?` or whitespace, no leading or trailing
   * `/`, no empty, `.` or `..` segments; default derived from the path (its last segment without the extension)
   */
  id?: string
  /** the name shown (sidebar, stack band, overview); default the path's last segment, else the id */
  title?: string
  /** where the file sits, for `$ref`s between files (`specs/common.yaml`); default `url`, else `source.name` */
  path?: string
  /** the content, as one document is given (`{ text, name }`, `{ document }`, `{ graphql }`, `{ proto }`, `{ url }`) */
  source?: ApiInput
  /** shorthand for `source: { url }` */
  url?: string
  /** the format, when it cannot be detected (a file of shared definitions only: `components:` without `openapi:`) */
  format?: FormatId
}

/**
 * How the files of a comparison are paired: 'auto' (default) by id, then by path, then by base name; 'path' by id and
 * path only (no base-name guess: `v1/orders.yaml` never pairs with `v2/orders.yaml`); explicit pairs
 * `[beforeId, afterId]` first (the rest 'auto'); or a function that returns the pairs (ids, `undefined` for a file
 * added or removed as a whole).
 */
export type FilePairing =
  | 'auto'
  | 'path'
  | readonly (readonly [before: string, after: string])[]
  | ((before: readonly ApiFile[], after: readonly ApiFile[]) => [string | undefined, string | undefined][])

/** a file of a workspace as the session has it (a comparison: the pair) */
export interface FileInfo {
  /** the file's id (a comparison: the pair's, the after id, else the before id) */
  id: string
  /** the name shown (a renamed pair: the after file's) */
  title: string
  path?: string
  /** 'api', or 'library': a file of shared definitions only (no `openapi:` / `asyncapi:`), read with its referrer's format */
  role: 'api' | 'library'
  /** 'ready', or 'error': the file could not be read, parsed or compared (the others work) */
  state: 'ready' | 'error'
  error?: { kind: string; message: string }
  format?: FormatId
  specVersion?: string
  /** the document's own `info.version` (a comparison: per side) */
  version?: string | { before?: string; after?: string }
  /** the API's title (info.title, the GraphQL schema, the proto package) */
  apiTitle?: string
  /** ids of the files this one references (`$ref` to another file), and of those that reference it */
  refs: string[]
  usedBy: string[]
  /** a comparison: the files paired, the pair's status and its own summary */
  diff?: {
    before?: { id: string; title: string; path?: string }
    after?: { id: string; title: string; path?: string }
    status: 'added' | 'removed' | 'renamed' | 'changed' | 'unchanged'
    summary?: DiffSummary
  }
  convertMs?: number
}

/**
 * A file's own version as a mode shows it: one version's, or in a comparison's changes `1.4.0 → 1.5.0` when it changed
 */
export function fileVersion(f: Pick<FileInfo, 'version'>, mode: 'diff' | 'before' | 'after'): string | undefined {
  const v = f.version
  if (typeof v === 'string' || v === undefined) return v || undefined
  if (mode === 'before') return v.before
  if (mode === 'after') return v.after
  return v.before && v.after && v.before !== v.after ? `${v.before} → ${v.after}` : (v.after ?? v.before)
}

/** whether a version shows a file of a comparison: the later one has no file removed, the earlier none added */
export const fileShown = (f: Pick<FileInfo, 'diff'>, mode: 'diff' | 'before' | 'after'): boolean =>
  !(mode === 'after' && f.diff?.status === 'removed') && !(mode === 'before' && f.diff?.status === 'added')

/** a file with its id, title and path settled */
export interface NamedFile extends ApiFile {
  id: string
  title: string
  path: string
}

const ALLOWED = /[^A-Za-z0-9._-]+/g

/** the last segment of a path or URL, without a query or hash */
export const baseName = (p: string): string =>
  p
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .split('/')
    .pop() ?? p

/** a path without its extension */
const stem = (name: string) => name.replace(/\.(ya?ml|json|graphqls?|gql|proto)$/i, '')

/** where a file sits: its path, else its URL, else the name of its source */
function pathOf(f: ApiFile): string | undefined {
  const s = f.source as { name?: string; url?: string } | undefined
  return f.path ?? f.url ?? s?.url ?? s?.name
}

/**
 * whether a string is a valid file id: anything an entry key (`file:entry`) and an address (`file#/pointer`) can hold,
 * so a repository path is one (`specs/orders.yaml`); never `:`, `#`, `?` or whitespace, never a leading or trailing
 * `/`, an empty segment, or a `.` / `..` segment
 */
export const validFileId = (id: string): boolean =>
  /^[^\s:#?]+$/.test(id) && id.split('/').every((s) => s !== '' && s !== '.' && s !== '..')

/**
 * The files with their ids, titles and paths: a given id is kept (a duplicate, or one with a character an entry key
 * or an address cannot hold, is an error), else derived from the path without directory and extension, reduced to the
 * allowed characters (`specs/pet store.v2.yaml` → `pet_store.v2`); a collision gets `-2`, `-3` in list order.
 */
export function nameFiles(files: readonly ApiFile[]): NamedFile[] {
  const given = new Set<string>()
  for (const f of files) {
    if (f.id === undefined) continue
    if (!validFileId(f.id))
      throw new Error(`file id "${f.id}": no ":", "#", "?", whitespace, leading or trailing "/", empty, "." or ".." segments`)
    if (given.has(f.id)) throw new Error(`file id "${f.id}" is given twice`)
    given.add(f.id)
  }
  const used = new Set(given)
  return files.map((f, i) => {
    const p = pathOf(f)
    let id = f.id
    if (id === undefined) {
      const base = (p ? stem(baseName(p)) : '').replace(ALLOWED, '_').replace(/^_+|_+$/g, '') || `file${i + 1}`
      id = base
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`
      used.add(id)
    }
    return { ...f, id, title: f.title ?? (p ? baseName(p) : id), path: p ?? id }
  })
}

/** the input of a file (its source, or its URL) */
export function inputOf(f: ApiFile): ApiInput {
  if (f.source) return f.source
  if (f.url) return { url: f.url }
  throw new Error(`file ${f.id ?? f.path ?? ''}: no source and no url`)
}

// ------------------------------------------------------------------------------------------------ entry keys

/** an entry of a file: `petstore:GET /pets` (file ids hold no `:`) */
export const entryKey = (file: string, entry: string): string => `${file}:${entry}`

/** a key's file and its entry id in that file (split at the first `:`); a key without `:` is an entry of no file */
export function parseEntryKey(key: string): { file: string | undefined; entry: string } {
  const i = key.indexOf(':')
  return i < 0 ? { file: undefined, entry: key } : { file: key.slice(0, i), entry: key.slice(i + 1) }
}

/**
 * A pointer with a file, written as a `$ref` is (`petstore#/paths/~1pets/get`, `petstore#` the whole file): its file
 * (an id, a path or a title, matched exactly where `files` knows it) and its pointer in that file. No file part: `file`
 * undefined.
 */
export function parseAddress(
  address: string,
  files?: readonly Pick<NamedFile, 'id' | 'path' | 'title'>[],
): { file?: string; pointer: string } {
  const i = address.indexOf('#')
  const head = i < 0 ? '' : address.slice(0, i)
  if (i < 0 || !head) return { pointer: i < 0 ? address : address.slice(i + 1) }
  const pointer = address.slice(i + 1)
  if (!files) return { file: head, pointer }
  const f =
    files.find((x) => x.id === head) ??
    files.find((x) => x.path === head) ??
    files.find((x) => normPath(x.path) === normPath(head)) ??
    files.find((x) => x.title === head)
  return { file: f?.id ?? head, pointer }
}

// ------------------------------------------------------------------------------------------------ pairing

/** a pair of a comparison of two sets of files: the before and after file ids (one missing: removed or added) */
interface FilePair {
  /** the pair's id: the after file's id, else the before file's */
  id: string
  before?: string
  after?: string
}

/** a path whose every `%` is taken literally: what a path with a malformed `%` escape (`100%.yaml`) is read as */
const literal = (p: string) => p.replace(/%/g, '%25')

/**
 * a path in its canonical form, as api-ref-bundler names documents: `.` and `..` segments resolved, `%` escapes
 * decoded (`./a/../b%20c.yaml` → `b c.yaml`), a URL as the URL parser writes it; a path with a malformed `%` escape is
 * kept as written (api-ref-bundler 1.1.0 throws on it)
 */
export function normPath(p: string): string {
  try {
    return normalizeDocumentId(p)
  } catch {
    return normalizeDocumentId(literal(p))
  }
}

/**
 * the canonical path a reference's file part names, resolved against the referencing file's canonical path (see
 * `normPath`; its `%` were decoded already, so they are taken literally, not decoded twice)
 */
export function resolvePath(ref: string, from: string): string {
  const base = hasScheme(from) ? from : literal(from)
  try {
    return resolveDocumentId(ref, base)
  } catch {
    return resolveDocumentId(literal(ref), base)
  }
}

/**
 * Pairs the files of two versions. Explicit pairs (or the function) first; then, over the files still unpaired: the
 * same id, the same path, the same base name ('path': no base-name pass). What stays unpaired is removed (before) or added (after). The pairs are
 * in the after list's order, removed files after them in the before list's order.
 */
export function pairFiles(before: readonly NamedFile[], after: readonly NamedFile[], pairing: FilePairing = 'auto'): FilePair[] {
  const out = new Map<string, string | undefined>() // after id → before id
  const freeB = new Set(before.map((f) => f.id))
  const freeA = new Set(after.map((f) => f.id))
  const link = (b: string, a: string) => {
    if (!freeB.has(b) || !freeA.has(a)) return
    freeB.delete(b)
    freeA.delete(a)
    out.set(a, b)
  }
  if (typeof pairing === 'function') {
    for (const [b, a] of pairing(before, after)) if (b !== undefined && a !== undefined) link(b, a)
  } else {
    if (pairing !== 'auto' && pairing !== 'path') for (const [b, a] of pairing) link(b, a)
    const passes: ((f: NamedFile) => string)[] = [(f) => f.id, (f) => normPath(f.path)]
    if (pairing !== 'path') passes.push((f) => baseName(f.path))
    for (const key of passes) {
      const byKey = new Map<string, string>()
      for (const f of before) if (freeB.has(f.id) && !byKey.has(key(f))) byKey.set(key(f), f.id)
      for (const f of after) {
        if (!freeA.has(f.id)) continue
        const b = byKey.get(key(f))
        if (b !== undefined && freeB.has(b)) link(b, f.id)
      }
    }
  }
  const pairs: FilePair[] = after.map((f) => {
    const b = out.get(f.id)
    return b !== undefined ? { id: f.id, before: b, after: f.id } : { id: f.id, after: f.id }
  })
  const taken = new Set(pairs.map((p) => p.id))
  for (const f of before) {
    if (!freeB.has(f.id)) continue
    // a removed file keeps its id unless an after file took it (then it is told apart)
    let id = f.id
    for (let n = 2; taken.has(id); n++) id = `${f.id}-${n}`
    taken.add(id)
    pairs.push({ id, before: f.id })
  }
  return pairs
}

// ------------------------------------------------------------------------------------------------ hoisted names

/**
 * The prefix of the definitions hoisted from each file (`common` in `#/components/schemas/common.Money`): the file
 * id's last segment without its extension, so a path id gives a short name (`specs/common.yaml` → `common`). Files
 * whose stems collide are told apart by their folders, as few as tell them apart (`paths/order.yaml` and
 * `schemas/order.yaml` → `paths.order`, `schemas.order`), else `-2`, `-3`, in the order of their ids (sorted, so both
 * versions of a comparison, which share the pair ids, hoist under the same names whatever order the host lists the
 * files in).
 */
export function hoistPrefixes(ids: Iterable<string>): Map<string, string> {
  const all = [...new Set(ids)].sort()
  const byStem = new Map<string, string[]>()
  for (const id of all) {
    const st = stemOf(id)
    byStem.set(st, [...(byStem.get(st) ?? []), id])
  }
  const out = new Map<string, string>()
  const used = new Set<string>()
  for (const id of all) {
    const same = byStem.get(stemOf(id))!
    out.set(id, freePrefix(id, used, same.length > 1 ? same : undefined))
  }
  return out
}

/** a file id's stem: its last segment without the extension */
const stemOf = (id: string): string => stem(baseName(id)) || id

/** a path's segments, the last without its extension, reduced to what a name holds */
const segmentsOf = (id: string): string[] => {
  const parts = id.split('/').filter((x) => x && x !== '.' && x !== '..')
  if (parts.length) parts[parts.length - 1] = stem(parts[parts.length - 1]!)
  return parts.map((x) => x.replace(/[^A-Za-z0-9_-]+/g, '_')).filter(Boolean)
}

/**
 * A file's prefix not yet in `used`, added to it: its stem; with `rivals` (the other files of the same stem) or a stem
 * taken, the fewest of its last path segments that no rival and no name taken has (`paths.order`), else `-2`, `-3`
 */
function freePrefix(id: string, used: Set<string>, rivals?: readonly string[]): string {
  const base = stemOf(id)
  const segs = segmentsOf(id)
  const others = (rivals ?? []).filter((r) => r !== id).map(segmentsOf)
  const tail = (xs: string[], n: number) => xs.slice(-n).join('.')
  let name = base
  if (rivals || used.has(name))
    for (let n = 2; n <= segs.length; n++) {
      const cand = tail(segs, n)
      if (!used.has(cand) && !others.some((o) => tail(o, n) === cand)) {
        name = cand
        break
      }
    }
  const first = name
  for (let n = 2; used.has(name); n++) name = `${first}-${n}`
  used.add(name)
  return name
}

/**
 * The prefix of a file's hoisted definitions; a file that has none yet (one read on demand, its id its path) gets
 * one the same way, told apart from those already given (`common-2`), and keeps it in `prefixes`.
 */
export function prefixOf(prefixes: Map<string, string>, id: string): string {
  const had = prefixes.get(id)
  if (had !== undefined) return had
  const name = freePrefix(id, new Set(prefixes.values()))
  prefixes.set(id, name)
  return name
}
