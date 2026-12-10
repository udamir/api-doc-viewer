import { normPath } from '../core/files'
import { own, refToPointer, setOwn } from '../core/pointer'
import type { ApiInput, Problem } from '../core/types'
import { decycle } from './decycle'

/** only a document that does not parse is refused; every other build issue is a problem shown on its line (§5.5) */
const FATAL = new Set(['syntax'])
const WARNING = new Set(['unknown-option'])

/** problems found while converting a document, by document */
const problems = new WeakMap<object, Problem[]>()
export const problemsOf = (doc: unknown): Problem[] => (typeof doc === 'object' && doc !== null ? (problems.get(doc) ?? []) : [])
/** the problems of a document made from others (a workspace file bundled, a fragment read with a format) */
export const setProblems = (doc: object, list: Problem[]): void => void problems.set(doc, list)

/** an import of a file the core bundle does not carry (well-known types, googleapis, protovalidate) */
const NEEDS_FULL = /^\s*import\s+(public\s+|weak\s+)?"(google|buf|validate)\//m

/** the error of a GraphQL document read on the page (`worker: false`) where the host did not install graphql */
export const GRAPHQL_MISSING = 'GraphQL documents with worker: false need the graphql package (^16.11 || ^17) installed'

/**
 * graphql and gqlapi, imported on demand. graphql is an optional peer dependency: the worker file bundles its own copy,
 * but on the page (`worker: false`) it is the host's; a failed import of it is reported as such, not as a module error.
 */
export async function loadGraphql(imports = () => Promise.all([import('graphql'), import('gqlapi')])) {
  try {
    return await imports()
  } catch (e) {
    throw new Error(GRAPHQL_MISSING, { cause: e })
  }
}

/**
 * Turns any supported input into the document api-smart-diff compares and the viewer renders. Converters are imported
 * on demand: YAML, graphql + gqlapi and protoapi only load when an input needs them.
 */
export async function toDocument(input: ApiInput, base?: string, lookup?: InPlaceLookup): Promise<unknown> {
  // objects (dereferenced documents) and YAML (anchors) can share objects and contain real cycles
  if ('document' in input) return externalFiles(decycle(input.document).doc, input.files, base, lookup)
  if ('url' in input) {
    const r = await fetch(input.url)
    if (!r.ok) throw new Error(`${input.url}: HTTP ${r.status}`)
    return toDocument({ text: await r.text(), name: input.url }, input.url)
  }
  if ('graphql' in input) {
    const [{ buildSchema }, { buildFromSchema }] = await loadGraphql()
    return buildFromSchema(buildSchema(input.graphql))
  }
  if ('proto' in input) {
    // the full entry bundles the well-known types and the common googleapis files; the core one keeps the chunk small
    const full = Object.values(input.proto).some((t) => NEEDS_FULL.test(t))
    const { buildFromProto } = await (full ? import('protoapi') : import('protoapi/core'))
    const { document, issues } = buildFromProto(input.proto, { imports: 'user' })
    return withProtoIssues(document, issues)
  }
  const name = input.name ?? ''
  if (/\.(graphql|gql|graphqls)$/i.test(name)) return toDocument({ graphql: input.text })
  if (/\.proto$/i.test(name)) return toDocument({ proto: { [name.split('/').pop()!]: input.text } })
  const files = 'files' in input ? input.files : undefined
  const t = input.text.trimStart()
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      return await externalFiles(JSON.parse(input.text), files, base, lookup)
    } catch {
      // not JSON after all: fall through to YAML
    }
  }
  if (/^\s*(type|schema|extend|scalar|enum|input|interface|union|directive)\s/m.test(t) && !/^\s*[\w-]+\s*:/m.test(t))
    return toDocument({ graphql: input.text })
  // a YAML document can embed .proto text (an AsyncAPI payload with schemaFormat protobuf): a YAML name or a top-level
  // `key:` line wins over the .proto sniff
  const yaml = /\.(ya?ml|json)$/i.test(name) || /^[A-Za-z_$][\w$-]*\s*:(\s|$)/m.test(input.text)
  if (!yaml && (/^\s*syntax\s*=\s*"proto/m.test(t) || /^\s*(message|service)\s+\w+\s*\{/m.test(t)))
    return toDocument({ proto: { [name || 'input.proto']: input.text } })
  const { parse } = await import('yaml')
  return externalFiles(decycle(parse(input.text, { maxAliasCount: -1 })).doc, files, base, lookup)
}

/** a protoapi build issue as protoapi gives it */
export interface ProtoIssue {
  code: string
  message: string
  file?: string
  pointer?: string
}

/**
 * A protoapi build's document with its issues as problems; a syntax error (in `fatalIn`, when given: in that file
 * only) or no document at all is the document's error
 */
export function withProtoIssues(document: unknown, issues: readonly ProtoIssue[], fatalIn?: string): unknown {
  const fatal = issues.filter((i) => FATAL.has(i.code) && (fatalIn === undefined || i.file === undefined || i.file === fatalIn))
  if (fatal.length || !document)
    throw new Error(`.proto: ${(fatal.length ? fatal : issues).map((i) => `${i.file ?? ''} ${i.message}`).join('; ')}`)
  const list: Problem[] = []
  for (const i of issues) {
    const pointer = typeof i.pointer === 'string' ? (refToPointer(i.pointer.startsWith('#') ? i.pointer : '#' + i.pointer) ?? '') : ''
    list.push({
      pointer,
      level: WARNING.has(i.code) ? 'warning' : 'error',
      message: fatalIn && i.file && i.file !== fatalIn ? `${i.file}: ${i.message}` : i.message,
    })
  }
  if (list.length) problems.set(document as object, list)
  return document
}

/** whether `.proto` texts import files only protoapi's full bundle carries (well-known types, googleapis, protovalidate) */
export const needsFullProto = (texts: Iterable<string>): boolean => {
  for (const t of texts) if (NEEDS_FULL.test(t)) return true
  return false
}

/**
 * Where a file set reads the `.proto` and `.md` files its documents reference in place: by the reference as written
 * (the set resolves it against the referring file), a text or the problem of the reference
 */
export type InPlaceLookup = (ref: string) => Promise<{ text: string } | { problem: Omit<Problem, 'pointer'> }>

/** a `$ref` to a file this viewer reads in place: a `.proto` (a schema in Protobuf) or a `.md` (a description) */
const FILE_REF = /^(?!#)([^#]+\.(proto|md|markdown))(#.*)?$/i

/**
 * References to `.proto` and `.md` files, read as a bundler would: a `.md` becomes the description text; a `.proto`
 * becomes a Protobuf schema where it is referenced (the `.proto` text of a payload that names its schemaFormat, or
 * a Multi Format Schema Object { schemaFormat, schema } in a schema's place). Files come from `files`, or are fetched
 * relative to the document's URL; a file that cannot be read keeps its `$ref` and is a problem on that line.
 */
async function externalFiles(
  doc: unknown,
  files: Record<string, string> | undefined,
  base: string | undefined,
  lookup?: InPlaceLookup,
): Promise<unknown> {
  if (typeof doc !== 'object' || doc === null) return doc
  const refs: { parent: any; key: string | number; path: string; kind: 'proto' | 'md'; ptr: string }[] = []
  const seen = new Set<object>()
  const esc = (k: string | number) => String(k).replace(/~/g, '~0').replace(/\//g, '~1')
  const walk = (v: any, ptr: string, d: number) => {
    if (d > 60 || typeof v !== 'object' || v === null || seen.has(v)) return
    seen.add(v)
    for (const k of Array.isArray(v) ? v.keys() : Object.keys(v)) {
      const x = (v as any)[k]
      const m = typeof x === 'object' && x !== null && typeof x.$ref === 'string' ? FILE_REF.exec(x.$ref) : null
      if (m) refs.push({ parent: v, key: k, path: m[1]!, kind: /\.proto$/i.test(m[1]!) ? 'proto' : 'md', ptr: ptr + '/' + esc(k) })
      else walk(x, ptr + '/' + esc(k), d + 1)
    }
  }
  walk(doc, '', 0)
  if (!refs.length) return doc
  const texts = new Map<string, string | undefined>()
  const failed = new Map<string, Omit<Problem, 'pointer'>>()
  const read = async (path: string): Promise<string | undefined> => {
    if (lookup) {
      const r = await lookup(path)
      if ('text' in r) return r.text
      failed.set(path, r.problem)
      return undefined
    }
    const given = own(files, path) ?? own(files, normPath(path))
    if (given !== undefined) return given
    let url: URL | undefined
    try {
      url = new URL(path, base)
    } catch {
      return undefined
    }
    if (!/^(https?|file):$/.test(url.protocol)) return undefined
    try {
      const r = await fetch(url)
      return r.ok ? await r.text() : undefined
    } catch {
      return undefined
    }
  }
  await Promise.all([...new Set(refs.map((r) => r.path))].map(async (p) => texts.set(p, await read(p))))
  const list: Problem[] = [...problemsOf(doc)]
  for (const r of refs) {
    const text = texts.get(r.path)
    if (text === undefined) {
      const f = failed.get(r.path)
      list.push(f ? { ...f, pointer: r.ptr } : { pointer: r.ptr, level: 'warning', message: `${r.path} could not be read` })
      continue
    }
    if (r.kind === 'md') {
      setOwn(r.parent, r.key, text)
      continue
    }
    // a payload that names its format (an AsyncAPI message or Multi Format Schema Object): the text in the ref's place
    if (typeof r.parent.schemaFormat === 'string') {
      setOwn(r.parent, r.key, text)
      continue
    }
    const version = /^\s*syntax\s*=\s*"proto2"/m.test(text) ? '2' : '3'
    setOwn(r.parent, r.key, { schemaFormat: `application/vnd.google.protobuf;version=${version}`, schema: text })
  }
  if (list.length) problems.set(doc as object, list)
  return doc
}
