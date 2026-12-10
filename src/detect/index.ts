/**
 * api-doc-viewer/detect: which files of a folder are API documents, with the viewer's own rules, without a session,
 * a worker or the DOM. Pure ECMAScript: it runs in Node, in browsers and in a sandboxed JS host without Node APIs.
 *
 * `describeFile` reads one file (one parse, no bundling, no diff); `apiRoots` applies the rule a file set uses to pick
 * the documents it shows; `closureOf` lists the files one of them needs.
 */
import { hasScheme } from 'api-ref-bundler'
import { normPath, resolvePath, validFileId } from '../core/files'
import type { Problem } from '../core/types'
import type * as Graphql from 'graphql'

export type { Problem }

/** the formats a file can be an API document of */
export type ApiFileFormat = 'openapi' | 'asyncapi' | 'protoapi' | 'graphapi'

/** what one file is, as the viewer reads it */
export interface ApiFileFacts {
  path: string
  /** undefined: not an API document (an unmarked JSON or YAML file, a JSON Schema, a text that does not parse) */
  format?: ApiFileFormat
  /** 'OpenAPI 3.1.0', 'AsyncAPI 3.0.0', 'proto3' / 'proto2' / 'edition 2023'; undefined for GraphQL */
  specVersion?: string
  /** OpenAPI / AsyncAPI `info.title`; Protobuf: the single service, else the package; GraphQL: undefined */
  title?: string
  /** OpenAPI / AsyncAPI `info.version` */
  version?: string
  /** a document the viewer recognises but does not read (Swagger 2.0, OpenAPI 1.x / 2.x, AsyncAPI 1.x) */
  unsupported?: string
  /**
   * the files it references, as repository paths (resolved, normalised, sorted, no duplicates): `$ref` targets
   * (including `.proto` and `.md` files read in place), `.proto` imports under `protoRoot` (imports protoapi bundles,
   * such as `google/protobuf/*.proto`, left out). Remote URLs and paths above the repository root are left out.
   */
  refs: string[]
  /** Protobuf: declares at least one service; GraphQL: builds a schema on its own (undefined: graphql is not installed) */
  standalone?: boolean
  /** parse problems only (a syntax error); a file with an error may still have facts read before it */
  problems: Problem[]
}

export interface DescribeOptions {
  /** the folder `.proto` import paths are relative to (repository path, default the repository root) */
  protoRoot?: string
}

const GRAPHQL = /\.(graphql|gql|graphqls)$/i
const PROTO = /\.proto$/i
/** a `$ref` to another file (not a local `#/…` one) */
const FOREIGN = /^(?!#)([^#]+)(#.*)?$/
/** imports protoapi may resolve from its full bundle (well-known types, googleapis, protovalidate, grpc-gateway) */
const BUNDLE_PREFIX = /^(google|buf|validate|protoc-gen-openapiv2)\//
const SWAGGER = 'Swagger 2.0 is not supported: convert it to OpenAPI 3 first'

const problem = (message: string, level: Problem['level'] = 'error'): Problem => ({ pointer: '', level, message })
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : undefined)
/** a path made repository-relative and normalised; undefined when it is not one (remote, absolute, above the root) */
const repoPath = (p: string): string | undefined => {
  if (hasScheme(p)) return undefined
  const n = normPath(p).replace(/^\.\//, '')
  return validFileId(n) ? n : undefined
}
const sorted = (s: Iterable<string>) => [...new Set(s)].sort()

/** describe one file by its path and text */
export async function describeFile(path: string, text: string, o: DescribeOptions = {}): Promise<ApiFileFacts> {
  if (PROTO.test(path)) return describeProto(path, text, o.protoRoot ?? '')
  if (GRAPHQL.test(path)) return describeGraphql(path, text)
  return describeDocument(path, text)
}

/** an OpenAPI or AsyncAPI document (JSON or YAML), or not an API document */
async function describeDocument(path: string, text: string): Promise<ApiFileFacts> {
  const out: ApiFileFacts = { path, refs: [], problems: [] }
  let doc: unknown
  const t = text.trimStart()
  try {
    if (t.startsWith('{') || t.startsWith('[')) {
      try {
        doc = JSON.parse(text)
      } catch {
        doc = undefined
      }
    }
    if (doc === undefined) {
      const { parse } = await import('yaml')
      doc = parse(text, { maxAliasCount: -1 })
    }
  } catch (e) {
    out.problems.push(problem(String((e as Error)?.message ?? e)))
    return out
  }
  if (!isObj(doc)) return out
  const info = isObj(doc.info) ? doc.info : undefined
  const meta = () => {
    const title = str(info?.title)
    const version = str(info?.version)
    if (title) out.title = title
    if (version) out.version = version
  }
  if (doc.openapi !== undefined) {
    const v = str(doc.openapi) ?? ''
    if (!v.startsWith('3.')) out.unsupported = `OpenAPI ${v} is not supported: only OpenAPI 3.x`
    else {
      out.format = 'openapi'
      out.specVersion = `OpenAPI ${v}`
    }
    meta()
  } else if (doc.asyncapi !== undefined) {
    const v = str(doc.asyncapi) ?? ''
    if (!/^[23]\./.test(v)) out.unsupported = `AsyncAPI ${v} is not supported: only AsyncAPI 2.x and 3.x`
    else {
      out.format = 'asyncapi'
      out.specVersion = `AsyncAPI ${v}`
    }
    meta()
  } else if (doc.swagger !== undefined) {
    out.unsupported = SWAGGER
    meta()
  } else if (doc.protoapi !== undefined || doc.graphapi !== undefined) {
    // the JSON forms of the viewer's Protobuf and GraphQL documents: self-contained
    out.format = doc.protoapi !== undefined ? 'protoapi' : 'graphapi'
    out.standalone = true
  }
  out.refs = sorted(refsOf(doc, path))
  return out
}

/** the repository paths of a document's `$ref`s to other files */
function refsOf(doc: unknown, path: string): string[] {
  const out: string[] = []
  const from = normPath(path)
  const seen = new Set<object>()
  const stack: unknown[] = [doc]
  while (stack.length) {
    const v = stack.pop()
    if (typeof v !== 'object' || v === null || seen.has(v)) continue
    seen.add(v)
    if (!Array.isArray(v)) {
      const r = (v as { $ref?: unknown }).$ref
      const target = typeof r === 'string' ? FOREIGN.exec(r)?.[1] : undefined
      if (target !== undefined && !hasScheme(target)) {
        let resolved: string | undefined
        try {
          resolved = repoPath(resolvePath(target, from))
        } catch {
          resolved = undefined
        }
        if (resolved !== undefined) out.push(resolved)
      }
    }
    for (const x of Array.isArray(v) ? v : Object.values(v)) if (typeof x === 'object' && x !== null) stack.push(x)
  }
  return out
}

/** the statements of a `.proto` file this module reads (protoapi's AST) */
interface ProtoStatement {
  type: string
  syntax?: { text: string }
  edition?: { text: string }
  fullIdent?: { identOrDots: { text: string }[] }
  strLit?: { tokens: { text: string }[] }
  serviceName?: { text: string }
}

/** a string literal's value (its tokens unquoted and joined: `"a/" "b.proto"` → `a/b.proto`) */
const strValue = (tokens: readonly { text: string }[]): string =>
  tokens
    .map((t) => {
      const s = t.text.slice(1, -1)
      try {
        return JSON.parse(`"${s.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`) as string
      } catch {
        return s
      }
    })
    .join('')

const bundled: { core?: Set<string>; full?: Set<string> } = {}

/** whether protoapi resolves an import from its bundle (the full bundle loaded only when an import may be in it) */
async function inBundle(imp: string): Promise<boolean> {
  bundled.core ??= new Set(Object.keys((await import('protoapi/core')).bundledFiles))
  if (bundled.core.has(imp)) return true
  if (!BUNDLE_PREFIX.test(imp)) return false
  bundled.full ??= new Set(Object.keys((await import('protoapi')).bundledFiles))
  return bundled.full.has(imp)
}

/** a `.proto` file: syntax, package, services and imports from protoapi's parser (no build) */
async function describeProto(path: string, text: string, root: string): Promise<ApiFileFacts> {
  const { parseProto } = await import('protoapi/core')
  const r = parseProto(text, path)
  const out: ApiFileFacts = { path, format: 'protoapi', refs: [], problems: r.issues.map((i) => problem(i.message)) }
  let pkg: string | undefined
  const services: string[] = []
  const imports: string[] = []
  for (const s of r.ast.statements as unknown as ProtoStatement[]) {
    if (s.type === 'syntax' && s.syntax) out.specVersion = s.syntax.text.replace(/^["']|["']$/g, '')
    else if (s.type === 'edition' && s.edition) out.specVersion = `edition ${s.edition.text.replace(/^["']|["']$/g, '')}`
    else if (s.type === 'package' && s.fullIdent) pkg = s.fullIdent.identOrDots.map((t) => t.text).join('')
    else if (s.type === 'import' && s.strLit) imports.push(strValue(s.strLit.tokens))
    else if (s.type === 'service' && s.serviceName) services.push(s.serviceName.text)
  }
  // a file without a syntax statement is proto2 (protoc's rule)
  if (!out.specVersion && !r.error) out.specVersion = 'proto2'
  const title = services.length === 1 ? services[0] : pkg
  if (title) out.title = title
  out.standalone = services.length > 0
  const base = root.replace(/^\.?\/+|\/+$/g, '')
  const refs: string[] = []
  for (const imp of imports) {
    if (await inBundle(imp)) continue
    const p = repoPath(base ? `${base}/${imp}` : imp)
    if (p !== undefined) refs.push(p)
  }
  out.refs = sorted(refs)
  return out
}

/** a GraphQL schema file: whether it builds a schema on its own (graphql, the optional peer dependency) */
async function describeGraphql(path: string, text: string): Promise<ApiFileFacts> {
  const out: ApiFileFacts = { path, format: 'graphapi', refs: [], problems: [] }
  let graphql: typeof Graphql
  try {
    graphql = await import('graphql')
  } catch {
    out.problems.push(problem('GraphQL files need the graphql package (^16.11 || ^17) installed', 'warning'))
    return out
  }
  let ast
  try {
    ast = graphql.parse(text)
  } catch (e) {
    out.problems.push(problem(String((e as Error)?.message ?? e)))
    out.standalone = false
    return out
  }
  try {
    graphql.buildASTSchema(ast)
    out.standalone = true
  } catch {
    // a part of a split schema (`extend type`, types declared in another file): not a schema on its own
    out.standalone = false
  }
  return out
}

/**
 * The files that are API documents of their own, in the order given: an OpenAPI or AsyncAPI document that no other
 * API document references (a referenced one is a fragment of that one); a `.proto` file that declares a service or
 * that no other `.proto` file imports; a GraphQL file that builds a schema on its own. Unsupported documents and files
 * without a format are never roots. The rule a file set uses when it is given no `roots`.
 */
export function apiRoots(files: readonly ApiFileFacts[]): string[] {
  const marked = files.filter((f) => f.format !== undefined && f.unsupported === undefined)
  const usedByDoc = new Set<string>()
  const imported = new Set<string>()
  for (const f of marked) {
    for (const r of f.refs) {
      if (r === f.path) continue
      if (f.format === 'protoapi') imported.add(r)
      else usedByDoc.add(r)
    }
  }
  const out: string[] = []
  for (const f of marked) {
    const root =
      f.format === 'protoapi'
        ? f.standalone === true || !imported.has(f.path)
        : f.format === 'graphapi'
          ? f.standalone !== false
          : !usedByDoc.has(f.path)
    if (root) out.push(f.path)
  }
  return out
}

/**
 * The files one file needs: the file itself first, then every path reachable through `refs`, sorted (paths that are
 * not among `files` included: a host reads them, or reports them missing)
 */
export function closureOf(root: string, files: readonly ApiFileFacts[]): string[] {
  const byPath = new Map(files.map((f) => [f.path, f]))
  const seen = new Set<string>([root])
  const queue = [root]
  while (queue.length) {
    const f = byPath.get(queue.shift()!)
    for (const r of f?.refs ?? []) {
      if (seen.has(r)) continue
      seen.add(r)
      queue.push(r)
    }
  }
  seen.delete(root)
  return [root, ...[...seen].sort()]
}
