// The navigation sidebar's model: an outline (and a comparison's entry summaries) as one folder tree per grouping, the
// tree under the search and the change filters, and the flat rows of its virtual list. Pure: no DOM, read only from the
// outline the session holds (the worker made it), never from documents.
import { DIFF_TYPES, topType } from '../core/diff-types'
import type { FileInfo } from '../core/files'
import type { DocHit } from '../worker/search'
import type { DiffType, EntryRef, EntrySummary, FormatId, Group, Outline, SchemaShape } from '../core/types'
import { distinctOf, listed, schemasHidden } from './viewer/filters'

/** an entry's status in a comparison (renamed counts as changed) */
export type SidebarStatus = 'added' | 'removed' | 'changed' | 'unchanged'

/** what the filter popover can keep: a comparison's statuses and change types */
export interface SidebarFilter {
  /** only entries with changes */
  changedOnly: boolean
  /** only entries of these statuses (none: every status) */
  statuses: Exclude<SidebarStatus, 'unchanged'>[]
  /** only entries with changes of these types (none: every type); the main viewer keeps it in step with its filters */
  severities: DiffType[]
}

export interface Leaf {
  id: string
  e: EntryRef
  /** the badge text in a fixed column (GET, DEL, QUERY, RPC, SEND, OBJ, ENUM…) and its color token (`av-tok-*`) */
  badge: string
  token: string
  /** what the badge stands for (tooltip): the method, `query`, `schema (object)`… */
  badgeTitle: string
  /** the path, channel or signature: tooltip and sort key */
  path: string
  status: SidebarStatus
  summary?: EntrySummary
  /** lower case: badge, its meaning, title, subtitle, id (the search) */
  hay: string
}

export interface Folder {
  id: string
  label: string
  /** tooltip (a tag's description, a service's full name) */
  title?: string
  folders: Folder[]
  leaves: Leaf[]
  /** a workspace of several files: the folder is a file (the tree's first level) */
  file?: FileFolder
}

/** a file's folder in a workspace: the file, its format's badge, its document-level entries */
interface FileFolder {
  info: FileInfo
  /** the format's short name in the badge column (OAS, ASYNC, GQL, PROTO, JSON; `lib` for a library file) */
  badge: string
  /** the format and spec version (tooltip) */
  badgeTitle: string
  /** the file's first document-level entry (see `docs`) */
  overview?: Leaf
  /** the file's document-level entries (see `SidebarTree.docs`): listed by the file's overview, not as rows */
  docs: Leaf[]
  /** entries counted (the search placeholder) */
  count: number
}

export interface SidebarTree {
  format: FormatId
  roots: Folder[]
  /** entries outside any folder (a path with no literal segment) */
  loose: Leaf[]
  /** the groupings the header switches between (none: one natural grouping) */
  groupings: { id: string; label: string }[]
  grouping: string
  /** the first document-level entry (see `docs`) */
  overview?: Leaf
  /**
   * the document-level entries: the document's own entry (OpenAPI and AsyncAPI `document`, GraphQL `schema`, JSON
   * Schema `root`), or a Protobuf document's files (`file:<name>`, its syntax, package, imports and options). Not rows
   * of the tree: the overview's head and the first rows of its table list them.
   */
  docs: Leaf[]
  /** what the search placeholder counts: "endpoints", "operations"… */
  noun: string
  /** how many of those (an entry under two tags counts once) */
  count: number
  /** every leaf once */
  all: Leaf[]
  /** schema and type entries (what "Show schemas" shows or hides): how many there are, listed or not */
  schemas: number
  /** some of them are hidden (`hideSchemas`, else the format's default) */
  schemasHidden: boolean
  /** what the toggle calls them: Protobuf's are messages (and enums), the others' schemas */
  schemasNoun: 'schemas' | 'messages'
}

interface TreeInput {
  outline: Outline
  /** a comparison's entry summaries (diff mode) */
  summaries?: ReadonlyMap<string, EntrySummary>
  /** the grouping asked for (unknown: the format's first) */
  grouping?: string
  hideSchemas?: boolean
}

// ------------------------------------------------------------------------------------------------ badges

const METHOD_TEXT: Record<string, string> = { DELETE: 'DEL', OPTIONS: 'OPT', CONNECT: 'CONN' }
const GQL_ROOT: Record<string, [string, string]> = {
  query: ['QUERY', 'query'],
  mutation: ['MUT', 'mutation'],
  subscription: ['SUB', 'subscription'],
}
const GQL_TYPE: Record<string, [string, string]> = {
  objects: ['OBJ', 'object type'],
  interfaces: ['IFACE', 'interface'],
  unions: ['UNION', 'union'],
  enums: ['ENUM', 'enum'],
  inputObjects: ['INPUT', 'input type'],
  scalars: ['SCLR', 'scalar'],
  directives: ['DIR', 'directive'],
}
const SHAPE: Record<SchemaShape, string> = {
  object: 'OBJ',
  array: 'ARR',
  enum: 'ENUM',
  string: 'STR',
  integer: 'INT',
  number: 'NUM',
  boolean: 'BOOL',
  null: 'NULL',
  oneOf: 'ONEOF',
  anyOf: 'ANYOF',
  allOf: 'ALLOF',
  ref: 'REF',
}

/** [badge text, color token, meaning] of an entry, all the same width in the sidebar's badge column */
export function badgeOf(e: EntryRef): [string, string, string] {
  const tok = e.badge?.token ?? ''
  const text = (e.badge?.text ?? '').toUpperCase()
  switch (e.kind) {
    case 'operation':
    case 'webhook':
      return [METHOD_TEXT[text] ?? text.slice(0, 5), tok || 'other', text === 'DEL' ? 'DELETE' : text]
    case 'graphql-field': {
      const [b, t] = GQL_ROOT[tok] ?? ['FIELD', 'field']
      return [b, tok || 'other', t]
    }
    case 'type': {
      const [b, t] = GQL_TYPE[tok] ?? ['TYPE', 'type']
      return [b, 'kind', t]
    }
    case 'rpc':
      return ['RPC', 'rpc', 'rpc']
    case 'async-operation': {
      const b = text === 'RECEIVE' ? 'RECV' : text.slice(0, 5)
      return [b, tok || 'other', `${text.toLowerCase()} operation`]
    }
    case 'message':
    case 'messages':
      return ['MSG', 'kind', 'message']
    case 'enums':
      return ['ENUM', 'kind', 'enum']
    case 'extensions':
      return ['EXT', 'kind', 'extend block']
    case 'file':
      return ['FILE', 'kind', 'file']
    case 'schema': {
      const s = e.shape ?? 'object'
      return [SHAPE[s] ?? 'OBJ', 'kind', `schema (${s})`]
    }
    default:
      return [text.slice(0, 5) || 'ITEM', 'kind', e.kind]
  }
}

function statusOf(s?: EntrySummary): SidebarStatus {
  if (!s) return 'unchanged'
  if (s.status === 'added' || s.status === 'removed') return s.status
  if (s.status === 'renamed' || s.status === 'changed') return 'changed'
  return s.counts.some((n) => n > 0) ? 'changed' : 'unchanged'
}

// ------------------------------------------------------------------------------------------------ the tree

const METHOD_ORDER = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query']
/** an entry's method in the order of the path item's fields (other badges after) */
export const methodRank = (l: Leaf) => {
  const i = METHOD_ORDER.indexOf(l.token)
  return i < 0 ? 99 : i
}
/** by path, then by method */
const byPath = (a: Leaf, b: Leaf) => (a.path !== b.path ? (a.path < b.path ? -1 : 1) : methodRank(a) - methodRank(b))
const byTitle = (a: Leaf, b: Leaf) => (a.e.title < b.e.title ? -1 : a.e.title > b.e.title ? 1 : 0)

const folder = (id: string, label: string, leaves: Leaf[] = [], folders: Folder[] = [], title?: string): Folder => ({
  id,
  label,
  title,
  folders,
  leaves,
})

/** a path parameter, also inside a segment (`file.{ext}`), or an AsyncAPI channel parameter: not a folder */
const isParam = (seg: string) => seg.includes('{') || seg.startsWith(':')

/**
 * Folders by the literal segments of a path or channel (`/lps/{id}/symbols` → lps › symbols): parameters are skipped,
 * the literal segments every path starts with (`/api/v1`) are dropped. A top-level segment is always a folder, a deeper
 * one only when it holds at least two entries; otherwise its entries stay in the parent folder.
 */
function literalTree(idPrefix: string, leaves: Leaf[], split: (l: Leaf) => string[]): { folders: Folder[]; loose: Leaf[] } {
  const segs = leaves.map(split)
  let common = 0
  while (segs.length && segs.every((s) => s.length > common + 1 && s[common] === segs[0]![common] && !isParam(s[common]!))) common++
  interface T {
    kids: Map<string, T>
    own: Leaf[]
    total: number
  }
  const root: T = { kids: new Map(), own: [], total: 0 }
  leaves.forEach((l, i) => {
    let t = root
    t.total++
    const s = segs[i]!
    for (let k = common; k < s.length; k++) {
      const seg = s[k]!
      if (isParam(seg)) continue
      let n = t.kids.get(seg)
      if (!n) t.kids.set(seg, (n = { kids: new Map(), own: [], total: 0 }))
      t = n
      t.total++
    }
    t.own.push(l)
  })
  const sorted = (m: Map<string, T>) => [...m].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const build = (t: T, id: string, name: string): Folder => {
    const f = folder(id, name)
    const take = (n: T, nid: string) => {
      for (const [s, k] of sorted(n.kids)) {
        if (k.total >= 2) f.folders.push(build(k, `${nid}/${s}`, s))
        else take(k, `${nid}/${s}`)
      }
      f.leaves.push(...n.own)
    }
    take(t, id)
    f.leaves.sort(byPath)
    return f
  }
  return { folders: sorted(root.kids).map(([s, k]) => build(k, `${idPrefix}/${s}`, s)), loose: root.own.sort(byPath) }
}

/** the outline's groups as folders (tags split on "/", GraphQL kinds, Protobuf services, JSON Schema sections) */
function fromGroups(groups: Group[], leafOf: (id: string) => Leaf | undefined, sort?: (a: Leaf, b: Leaf) => number): Folder[] {
  return groups.map((g) => {
    const leaves: Leaf[] = []
    for (const id of g.entries) {
      const l = leafOf(id)
      if (l) leaves.push(l)
    }
    if (sort) leaves.sort(sort)
    return folder(`g:${g.id}`, g.label, leaves, fromGroups(g.children, leafOf, sort), g.description)
  })
}

/** Flat: no folders at all, one list (a workspace: one per file), the kinds of entry in turn */
const FLAT = { id: 'flat', label: 'Flat' }

/**
 * The groupings the view options menu offers per format, the format's own first (the default). JSON Schema has one
 * section of definitions already: nothing to choose.
 */
const GROUPINGS: Partial<Record<FormatId, { id: string; label: string }[]>> = {
  openapi: [{ id: 'tag', label: 'Tags' }, { id: 'path', label: 'Paths' }, FLAT],
  asyncapi: [{ id: 'kind', label: 'Kinds' }, { id: 'channel', label: 'Channels' }, FLAT],
  graphapi: [{ id: 'kind', label: 'Kinds' }, FLAT],
  protoapi: [{ id: 'service', label: 'Services' }, FLAT],
}

/** the grouping a format starts with: paths (OpenAPI), channels (AsyncAPI); the others their first */
const DEFAULT_GROUPING: Partial<Record<FormatId, string>> = { openapi: 'path', asyncapi: 'channel' }

/** the grouping a format starts with */
export const defaultGrouping = (fmt: FormatId | undefined): string | undefined =>
  fmt ? (DEFAULT_GROUPING[fmt] ?? GROUPINGS[fmt]?.[0]?.id) : undefined

/** the document's own entry: the title of the sidebar, not a row */
const OVERVIEW_IDS = ['document', 'schema', 'root']

/** whether an entry is of the document level (see `SidebarTree.docs`); `lid`: its id in its file */
function isDocLevel(e: EntryRef, lid: string, fmt: FormatId): boolean {
  if (fmt === 'protoapi') return e.kind === 'file'
  return OVERVIEW_IDS.includes(lid) && (e.kind === 'document' || (fmt === 'jsonschema' && lid === 'root'))
}

export function buildTree(input: TreeInput): SidebarTree {
  const { outline, summaries, hideSchemas } = input
  const fmt = outline.format
  const groupings = GROUPINGS[fmt] ?? []
  const grouping = groupings.find((g) => g.id === input.grouping)?.id ?? defaultGrouping(fmt) ?? outline.groupings[0] ?? ''
  const leaves = new Map<string, Leaf>()
  const docs: Leaf[] = []
  let schemas = 0
  for (const e of outline.entries.values()) {
    // a workspace's entry ids are entry keys: the id in its file decides
    const lid = e.file !== undefined ? e.id.slice(e.file.length + 1) : e.id
    const isOverview = isDocLevel(e, lid, fmt)
    if (!isOverview && !listed(e.kind, true, fmt)) schemas++
    if (!isOverview && !listed(e.kind, hideSchemas, fmt)) continue
    const s = summaries?.get(e.id)
    const [badge, token, badgeTitle] = badgeOf(e)
    const path =
      e.kind === 'webhook'
        ? (e.subtitle?.replace(/^webhook /, '') ?? e.title)
        : e.kind === 'operation'
          ? (e.subtitle ?? e.title)
          : e.kind === 'async-operation'
            ? (e.channel ?? e.subtitle ?? '')
            : (e.subtitle ?? e.title)
    const l: Leaf = {
      id: e.id,
      e,
      badge,
      token,
      badgeTitle,
      path,
      status: statusOf(s),
      summary: s,
      hay: `${badge} ${badgeTitle} ${e.title} ${e.subtitle ?? ''} ${e.id}`.toLowerCase(),
    }
    if (isOverview) docs.push(l)
    else leaves.set(e.id, l)
  }
  const overview = docs[0]
  const leafOf = (id: string) => leaves.get(id)
  const all = [...leaves.values()]
  const byKind = (...kinds: string[]) => all.filter((l) => kinds.includes(l.e.kind))
  const roots: Folder[] = []
  let loose: Leaf[] = []
  let noun = 'entries'
  let counted = (_l: Leaf) => true
  // A section of one kind of entry (Endpoints, Webhooks, Schemas, Messages…): none in Flat (one list, the kinds in
  // order); with schemas hidden none for what a client calls (it is all there is); and one alone at the top is dropped
  const bare = schemas > 0 && schemasHidden(hideSchemas, fmt)
  const sections = new Set<string>()
  const section = (id: string, label: string, ls: Leaf[], callable = false) => {
    if (!ls.length) return
    if (grouping === 'flat' || (callable && bare)) loose.push(...ls)
    else {
      sections.add(id)
      roots.push(folder(id, label, ls))
    }
  }

  if (fmt === 'openapi') {
    noun = 'endpoints'
    counted = (l) => l.e.kind === 'operation' || l.e.kind === 'webhook'
    if (grouping === 'flat') {
      section('endpoints', 'Endpoints', byKind('operation').sort(byPath), true)
    } else if (grouping === 'tag') {
      roots.push(
        ...fromGroups(
          (outline.groups.tag ?? []).filter((g) => g.id.startsWith('tag:')),
          leafOf,
          byPath,
        ),
      )
    } else {
      const t = literalTree('p:', byKind('operation'), (l) => l.path.split('/').filter(Boolean))
      roots.push(...t.folders)
      loose = t.loose
    }
    section('webhooks', 'Webhooks', byKind('webhook').sort(byTitle))
    section('schemas', 'Schemas', byKind('schema').sort(byTitle))
  } else if (fmt === 'asyncapi') {
    noun = 'operations'
    counted = (l) => l.e.kind === 'async-operation'
    const ops = byKind('async-operation')
    if (grouping === 'channel') {
      const t = literalTree('ch:', ops.sort(byPath), (l) => l.path.split(/[/.]/).filter(Boolean))
      roots.push(...t.folders)
      loose = t.loose
    } else section('operations', 'Operations', grouping === 'flat' ? ops.sort(byTitle) : ops, true)
    section('messages', 'Messages', byKind('message').sort(byTitle))
    section('schemas', 'Schemas', byKind('schema').sort(byTitle))
  } else if (fmt === 'graphapi') {
    noun = 'fields and types'
    const rootIds = ['queries', 'mutations', 'subscriptions']
    if (grouping === 'flat') {
      // the root fields in one section (the badge says query, mutation or subscription)
      section('fields', 'Fields', byKind('graphql-field').sort(byTitle), true)
    } else
      roots.push(
        ...fromGroups(
          (outline.groups.kind ?? []).filter((g) => rootIds.includes(g.id)),
          leafOf,
        ),
      )
    section('types', 'Types', byKind('type').sort(byTitle))
  } else if (fmt === 'protoapi') {
    noun = 'rpcs and messages'
    // services without the package every one of them shares (shop.v1.Shop → Shop), the full name in the tooltip
    const svcs = (outline.groups.service ?? []).filter((g) => g.id.startsWith('svc:'))
    const pkgs = svcs.map((g) => g.label.split('.').slice(0, -1).join('.'))
    const shared = pkgs.length > 0 && pkgs.every((p) => p === pkgs[0])
    if (grouping === 'flat') {
      section('rpcs', 'RPCs', byKind('rpc').sort(byTitle), true)
    } else
      for (const f of fromGroups(svcs, leafOf)) {
        const full = f.label
        if (shared) f.label = full.split('.').pop()!
        f.title = f.title ? `${full}\n${f.title}` : full
        roots.push(f)
      }
    section('messages', 'Messages', byKind('messages', 'enums', 'extensions').sort(byTitle))
    // its files are the document level (`docs`): the overview lists them
  } else {
    // JSON Schema: the root schema is the title, the outline's other groups are folders
    noun = 'definitions'
    const groups = (outline.groups[outline.groupings[0] ?? ''] ?? []).filter((g) => !g.entries.every((id) => id === overview?.id))
    for (const f of fromGroups(groups, leafOf, byTitle)) {
      sections.add(f.id)
      roots.push(f)
    }
  }
  const prune = (fs: Folder[]): Folder[] =>
    fs.filter((f) => {
      f.folders = prune(f.folders)
      return f.leaves.length + f.folders.length > 0
    })
  let kept = prune(roots)
  // one section alone (only messages, only schemas): its entries at the top level, no wrapper around them
  if (kept.length === 1 && !loose.length && sections.has(kept[0]!.id) && !kept[0]!.folders.length) {
    loose = kept[0]!.leaves
    kept = []
  }
  let count = 0
  for (const l of all) if (counted(l)) count++
  return {
    format: fmt,
    roots: mergeChains(kept),
    loose,
    groupings,
    grouping,
    overview,
    docs,
    noun,
    count,
    all,
    schemas,
    schemasHidden: bare,
    schemasNoun: fmt === 'protoapi' ? 'messages' : 'schemas',
  }
}

/** the badge of a format in a file's row */
const FORMAT_BADGE: Record<FormatId, string> = { openapi: 'OAS', asyncapi: 'ASYNC', graphapi: 'GQL', protoapi: 'PROTO', jsonschema: 'JSON' }
const FORMAT_NAME: Record<FormatId, string> = {
  openapi: 'OpenAPI',
  asyncapi: 'AsyncAPI',
  graphapi: 'GraphQL',
  protoapi: 'Protocol Buffers',
  jsonschema: 'JSON Schema',
}

interface WorkspaceTreeInput {
  /** the workspace's files (a comparison: its pairs), in order */
  files: readonly FileInfo[]
  /** a file's outline in the mode drawn (undefined: the file has none in it, a file added has no before) */
  outlineOf: (file: string) => Outline | undefined
  summaries?: ReadonlyMap<string, EntrySummary>
  grouping?: string
  hideSchemas?: boolean
}

/**
 * A workspace's tree: a folder per file (its title, its format's badge; a file that failed has no content), the
 * file's own tree inside (each file grouped by the grouping when its format has it, else by its own first). The
 * groupings offered are those of every format present.
 */
export function buildWorkspaceTree(input: WorkspaceTreeInput): SidebarTree {
  const groupings: { id: string; label: string }[] = []
  for (const f of input.files)
    for (const g of (f.format && GROUPINGS[f.format]) || []) if (!groupings.some((x) => x.id === g.id)) groupings.push(g)
  if (groupings.length && groupings[groupings.length - 1]!.id !== FLAT.id && groupings.some((g) => g.id === FLAT.id)) {
    // Flat last
    groupings.splice(
      groupings.findIndex((g) => g.id === FLAT.id),
      1,
    )
    groupings.push(FLAT)
  }
  // the default: the first file's format's that offers a choice
  const first = input.files.find((f) => f.format && GROUPINGS[f.format])?.format
  const grouping = groupings.find((g) => g.id === input.grouping)?.id ?? defaultGrouping(first) ?? groupings[0]?.id ?? ''
  const roots: Folder[] = []
  const all: Leaf[] = []
  let count = 0
  let schemas = 0
  let hidden = false
  const nouns = new Set<SidebarTree['schemasNoun']>()
  for (const f of input.files) {
    const o = f.state === 'ready' ? input.outlineOf(f.id) : undefined
    if (f.state === 'ready' && !o) continue
    const fmt = f.format
    const badge = f.role === 'library' ? 'LIB' : fmt ? FORMAT_BADGE[fmt] : '!'
    const spec = fmt === 'graphapi' || fmt === 'protoapi' ? undefined : f.specVersion
    const badgeTitle = fmt ? `${spec ?? FORMAT_NAME[fmt]}${f.role === 'library' ? ' (shared definitions)' : ''}` : 'not read'
    const id = `F:${f.id}`
    if (!o) {
      roots.push({
        id,
        label: f.title,
        title: f.error?.message,
        folders: [],
        leaves: [],
        file: { info: f, badge, badgeTitle, docs: [], count: 0 },
      })
      continue
    }
    const own = fmt ? GROUPINGS[fmt] : undefined
    const t = buildTree({
      outline: o,
      summaries: input.summaries,
      grouping: own?.some((g) => g.id === grouping) ? grouping : undefined,
      hideSchemas: input.hideSchemas,
    })
    schemas += t.schemas
    hidden ||= t.schemasHidden
    if (t.schemas) nouns.add(t.schemasNoun)
    // every entry of the file hidden ("Show schemas" off): the file goes too
    if (t.schemasHidden && !t.all.length) continue
    const prefix = (fs: Folder[]): Folder[] => fs.map((x) => ({ ...x, id: `${id}/${x.id}`, folders: prefix(x.folders) }))
    const tip = [f.apiTitle, f.path && f.path !== f.title ? f.path : undefined].filter(Boolean).join('\n')
    roots.push({
      id,
      label: f.title,
      ...(tip ? { title: tip } : {}),
      folders: prefix(t.roots),
      leaves: t.loose,
      file: { info: f, badge, badgeTitle, ...(t.overview ? { overview: t.overview } : {}), docs: t.docs, count: t.count },
    })
    all.push(...t.all)
    count += t.count
  }
  return {
    format: input.files.find((f) => f.format)?.format ?? 'openapi',
    roots,
    loose: [],
    groupings,
    grouping,
    docs: [],
    noun: 'entries',
    count,
    all,
    schemas,
    schemasHidden: hidden,
    // a workspace of Protobuf files only: messages
    schemasNoun: nouns.size === 1 && nouns.has('messages') ? 'messages' : 'schemas',
  }
}

/** folders that never merge with what they hold: "Other tags" collects undeclared tags, it is not a tag of its own */
const UNMERGED = new Set(['g:tag:Other tags'])

/**
 * A folder whose only content is one sub-folder becomes one folder named by both (`core` › `symbols` → `core/symbols`,
 * the tag `Admin` holding only `Admin/Users` → `Admin/Users`), as deep as the chain goes. The merged folder keeps the
 * innermost folder's id (its open state, the reveal of its entries) and both tooltips. Done once on the whole tree: a
 * search or a filter that leaves a folder with one sub-folder does not merge it (the tree keeps its shape).
 */
function mergeChains(fs: Folder[]): Folder[] {
  return fs.map((f) => {
    let m = f
    while (m.leaves.length === 0 && m.folders.length === 1 && !UNMERGED.has(m.id)) {
      const k = m.folders[0]!
      const title = [m.title, k.title].filter(Boolean).join('\n')
      m = folder(k.id, `${m.label}/${k.label}`, k.leaves, k.folders, title || undefined)
    }
    m.folders = mergeChains(m.folders)
    return m
  })
}

// ------------------------------------------------------------------------------------------------ search and filters

export interface FNode {
  f: Folder
  folders: FNode[]
  leaves: Leaf[]
  /** entries under it (an entry under two sub-folders counts twice, as drawn) */
  total: number
  /** a comparison: something under it changed */
  changed: boolean
  /** a comparison: the most severe change under it (added and removed entries count by their own severity) */
  top?: DiffType
  /** a workspace's file: its document-level entries kept (see `SidebarTree.docs`) */
  docs?: Leaf[]
}

export interface Filtered {
  roots: FNode[]
  loose: Leaf[]
  /** the document-level entries kept (one document; a workspace's are on its files' nodes) */
  docs?: Leaf[]
}

/** the change filters a comparison starts with (and Reset returns to): changed only, every status and change type */
export const DEFAULT_FILTER: SidebarFilter = { changedOnly: true, statuses: [], severities: [] }

/** whether the change filters differ from the default (the filter button shows it) */
export const filterActive = (f: SidebarFilter): boolean => !f.changedOnly || f.statuses.length > 0 || f.severities.length > 0

/** whether the change filters hide anything (an empty tree then says "Nothing matches") */
export const filterNarrows = (f: SidebarFilter): boolean => f.changedOnly || f.statuses.length > 0 || f.severities.length > 0

/**
 * The tree under the search (every word must be in the entry's text or in the name of one of its folders, so
 * `lps symbol` finds everything under LPs › Symbols) and, in a comparison, the change filters. Empty folders go.
 * `found`: entries whose content matched the search, kept whatever their names; `only` 'found': only those (a tab of
 * content matches), 'title': only the entries whose names matched. A document-level entry (not a row) is kept by its
 * content's matches only while searching.
 */
export function filterTree(
  tree: SidebarTree,
  query: string,
  filter: SidebarFilter | undefined,
  found?: ReadonlySet<string>,
  only?: 'found' | 'title',
): Filtered {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const diff = !!filter
  const stat = new Set<string>(filter?.statuses ?? [])
  const sevs = filter?.severities ?? []
  const sevIdx = sevs.map((t) => DIFF_TYPES.indexOf(t)).filter((i) => i >= 0)
  const worse = (a: number, b: number) => (a < 0 ? b : b < 0 ? a : Math.min(a, b))
  const keep = (l: Leaf, ctx: string) => {
    if (filter) {
      if (filter.changedOnly && l.status === 'unchanged') return false
      if (stat.size && !stat.has(l.status)) return false
      // the change types of its change list (each change once, at its most severe type)
      if (sevIdx.length && !sevIdx.some((i) => (l.summary ? distinctOf(l.summary)[i]! : 0) > 0)) return false
    }
    // an entry whose content matched the search (the sidebar's content search) stays whatever its name
    if (only !== 'title' && found?.has(l.id)) return true
    if (only === 'found') return false
    for (const w of words) if (!l.hay.includes(w) && !ctx.includes(w)) return false
    return true
  }
  // the document level: by its content while searching (its name is the file's, or the overview's)
  const keepDoc = (l: Leaf, ctx: string) => (words.length ? only !== 'title' && !!found?.has(l.id) && keep(l, ctx) : keep(l, ctx))
  const walk = (fs: Folder[], ctx: string): FNode[] => {
    const out: FNode[] = []
    for (const f of fs) {
      const c = words.length ? `${ctx} ${f.label.toLowerCase()}` : ''
      const folders = walk(f.folders, c)
      const leaves = f.leaves.filter((l) => keep(l, c))
      // a file's document level: kept as its entries are (its file stays for them)
      const docs = f.file ? f.file.docs.filter((l) => keepDoc(l, c)) : undefined
      let total = leaves.length
      for (const n of folders) total += n.total
      // a file that failed stays (its error is news), unless a search leaves it out
      const failed = f.file?.info.state === 'error' && words.every((w) => c.includes(w))
      if (!total && !failed && !docs?.length) continue
      let top = -1
      const own = docs ? [...docs, ...leaves] : leaves
      if (diff) {
        for (const l of own) if (l.status !== 'unchanged') top = worse(top, DIFF_TYPES.indexOf(topOf(l, sevs) ?? 'unclassified'))
        for (const n of folders) if (n.top) top = worse(top, DIFF_TYPES.indexOf(n.top))
      }
      out.push({
        f,
        folders,
        leaves,
        total,
        changed: diff && (own.some((l) => l.status !== 'unchanged') || folders.some((n) => n.changed)),
        ...(top >= 0 ? { top: DIFF_TYPES[top] } : {}),
        ...(docs ? { docs } : {}),
      })
    }
    return out
  }
  return { roots: walk(tree.roots, ''), loose: tree.loose.filter((l) => keep(l, '')), docs: tree.docs.filter((l) => keepDoc(l, '')) }
}

// ------------------------------------------------------------------------------------------------ rows

export type Row =
  /** `head`: a search's flat list, a file's row heading its document-level matches (no folder to open or close) */
  | { k: 'folder'; n: FNode; depth: number; open: boolean; key: string; head?: boolean }
  /** a match of the content search, under its entry */
  | { k: 'hit'; h: DocHit; depth: number; key: string; parent: string }
  /** the matches of an entry not listed (the search's limit per entry): how many */
  | { k: 'more'; n: number; depth: number; key: string; parent: string }
  | { k: 'leaf'; l: Leaf; depth: number; key: string; parent?: string }
  /** the overview: the sidebar's first row (the document's own entry, its head and table) */
  | { k: 'overview'; depth: 0; key: string }

/** whether a folder starts open: a search opens every folder, a comparison those with changes, documentation the first level */
type OpenByDefault = boolean | ((n: FNode, depth: number) => boolean)

/** the folders open at the start: a search every folder, a comparison those with changes, documentation the first level */
export const defaultOpen = (diff: boolean, search: boolean): OpenByDefault =>
  search ? true : diff ? (n) => n.changed : (_n, depth) => depth === 0

/**
 * The rows drawn: folders (open or closed) and the entries of open folders, sub-folders first. A folder's state is
 * `open.get(id)`, else `openByDefault` (see `defaultOpen`).
 */
export function flatten(t: Filtered, open: ReadonlyMap<string, boolean>, openByDefault: OpenByDefault): Row[] {
  const rows: Row[] = []
  const byDefault = typeof openByDefault === 'function' ? openByDefault : () => openByDefault
  const add = (ns: FNode[], depth: number) => {
    for (const n of ns) {
      const o = open.get(n.f.id) ?? byDefault(n, depth)
      rows.push({ k: 'folder', n, depth, open: o, key: `f:${n.f.id}` })
      if (!o) continue
      add(n.folders, depth + 1)
      for (const l of n.leaves) rows.push({ k: 'leaf', l, depth: depth + 1, key: `e:${n.f.id}:${l.id}`, parent: n.f.id })
    }
  }
  add(t.roots, 0)
  for (const l of t.loose) rows.push({ k: 'leaf', l, depth: 0, key: `e::${l.id}` })
  return rows
}

/**
 * A search's results as a flat list: every entry kept, once, in the tree's order (a workspace: file by file), without
 * its folders; `files` the workspace's files whose document-level entries were kept (their rows head those matches).
 */
export function flatLeaves(t: Filtered): { files: { n: FNode; at: number }[]; leaves: Leaf[] } {
  const leaves: Leaf[] = []
  const files: { n: FNode; at: number }[] = []
  const seen = new Set<string>()
  const add = (l: Leaf) => {
    if (seen.has(l.id)) return
    seen.add(l.id)
    leaves.push(l)
  }
  const walk = (ns: FNode[]) => {
    for (const n of ns) {
      if (n.f.file && n.docs?.length) files.push({ n, at: leaves.length })
      walk(n.folders)
      for (const l of n.leaves) add(l)
    }
  }
  walk(t.roots)
  for (const l of t.loose) add(l)
  return { files, leaves }
}

/** the ids of the folders that hold an entry (its first place), outermost first; undefined: not in the tree */
export function foldersOf(t: Filtered, id: string): string[] | undefined {
  const path: string[] = []
  const walk = (ns: FNode[]): boolean =>
    ns.some((n) => {
      path.push(n.f.id)
      if (n.leaves.some((l) => l.id === id) || walk(n.folders)) return true
      path.pop()
      return false
    })
  if (walk(t.roots)) return path
  return t.loose.some((l) => l.id === id) ? [] : undefined
}

/** the most severe change of an entry under the severity filter (none: every type) */
export const topOf = (l: Leaf, severities: readonly DiffType[]): DiffType | undefined =>
  topType(l.summary ? distinctOf(l.summary) : undefined, severities.length ? new Set(severities) : undefined)
