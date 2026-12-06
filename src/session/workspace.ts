// The page's side of a workspace (several files in one session): the files' outlines keyed by entry keys, one
// workspace outline over all of them (a file a group of its own), the comparison's summary over every pair.
import { hydrateSummary } from '../core/diff-index'
import { type ApiFile, entryKey, type FileInfo, type FilePairing, type NamedFile, parseEntryKey } from '../core/files'
import type { Counts, DiffSummary, DiffSummaryData, EntryRef, FormatId, Group, Outline } from '../core/types'
import type { DocKey, WorkspaceFileResult, WorkspaceResponse } from '../worker/protocol'

/** several documents: a workspace of files */
export interface FilesInput {
  files: ApiFile[]
}

/** two sets of documents compared, file by file */
export interface FilesCompareInput {
  before: ApiFile[]
  after: ApiFile[]
  labels?: [string, string]
  /** how before and after files are paired (default 'auto': id, then path, then base name) */
  pairs?: FilePairing
}

/** a workspace as the session holds it */
export interface Workspace {
  files: FileInfo[]
  byId: Map<string, FileInfo>
  /** the named files (both sides in a comparison), for addresses by path */
  named: NamedFile[]
  /** each file's outlines, keyed by entry keys */
  outlines: Map<string, Partial<Record<DocKey, Outline>>>
  /** the outline over every file, per document */
  combined: Partial<Record<DocKey, Outline>>
}

export const isFilesInput = (x: unknown): x is FilesInput =>
  typeof x === 'object' && x !== null && Array.isArray((x as FilesInput).files) && !('text' in x) && !('document' in x)

export const isFilesCompare = (x: unknown): x is FilesCompareInput =>
  typeof x === 'object' && x !== null && Array.isArray((x as FilesCompareInput).before) && Array.isArray((x as FilesCompareInput).after)

/** an entry's id in its file (an entry key's part after the file) */
export const localId = (e: Pick<EntryRef, 'id' | 'file'>): string => (e.file !== undefined ? e.id.slice(e.file.length + 1) : e.id)

/** a file's outline with entry keys: its entries' ids and its groups' entries */
export function keyOutline(o: Outline, file: string): Outline {
  const entries = new Map<string, EntryRef>()
  for (const e of o.entries.values()) {
    const k = entryKey(file, e.id)
    entries.set(k, { ...e, id: k, file })
  }
  const groups = (gs: Group[]): Group[] =>
    gs.map((g) => ({ ...g, entries: g.entries.map((id) => entryKey(file, id)), children: groups(g.children) }))
  return { ...o, entries, groups: Object.fromEntries(Object.entries(o.groups).map(([k, gs]) => [k, groups(gs)])) }
}

/**
 * The outline over every file of a workspace: every file's entries (by entry key), its groupings (each file grouped
 * by the grouping when it has it, else by its own first), each file one group at the top (`F:<id>`), the stats
 * summed by label.
 */
export function combineOutlines(
  files: readonly FileInfo[],
  outlines: ReadonlyMap<string, Partial<Record<DocKey, Outline>>>,
  doc: DocKey,
): Outline | undefined {
  const parts: { f: FileInfo; o: Outline }[] = []
  for (const f of files) {
    const o = outlines.get(f.id)?.[doc]
    if (o) parts.push({ f, o })
  }
  if (!parts.length) return undefined
  // one file: its own outline, no file level
  if (files.length === 1) return parts[0]!.o
  const entries = new Map<string, EntryRef>()
  const groupings: string[] = []
  const stats = new Map<string, number>()
  for (const { o } of parts) {
    for (const [k, e] of o.entries) entries.set(k, e)
    for (const g of o.groupings) if (!groupings.includes(g)) groupings.push(g)
    for (const s of o.stats) stats.set(s.label, (stats.get(s.label) ?? 0) + s.value)
  }
  const groups: Record<string, Group[]> = {}
  for (const g of groupings)
    groups[g] = parts.map(({ f, o }) => ({
      id: `F:${f.id}`,
      label: f.title,
      entries: [],
      children: o.groups[o.groupings.includes(g) ? g : (o.groupings[0] ?? '')] ?? [],
    }))
  const first = parts[0]!.o
  return {
    title: `${files.length} files`,
    format: first.format,
    stats: [...stats].map(([label, value]) => ({ label, value })),
    groupings,
    groups,
    entries,
  }
}

const sum = (a: Counts, b: Counts): Counts => a.map((n, i) => n + b[i]!) as Counts

/** a pair's summary with entry keys */
export function keySummary(s: DiffSummaryData, file: string): DiffSummary {
  return hydrateSummary({ ...s, entries: s.entries.map(([id, e]) => [entryKey(file, id), e]) })
}

/** the comparison's summary over every pair (entries by entry key, the totals the worker counted) */
export function combineSummaries(files: readonly FileInfo[], res: WorkspaceResponse): DiffSummary {
  const entries = new Map()
  const errors: DiffSummary['errors'] = []
  const stats = { compareMs: 0, indexMs: 0, marks: 0, diffs: 0, unresolved: 0 }
  let totals: Counts = [0, 0, 0, 0, 0, 0]
  for (const f of files) {
    const s = f.diff?.summary
    if (!s) continue
    for (const [k, e] of s.entries) entries.set(k, e)
    for (const e of s.errors) errors.push({ ...e, message: `${f.title}: ${e.message}` })
    for (const k of Object.keys(stats) as (keyof typeof stats)[]) stats[k] += s.stats[k]
    totals = sum(totals, s.totals)
  }
  return { entries, totals: res.totals ?? totals, totalsDeduped: res.totalsDeduped ?? totals, errors, stats }
}

/** a file's info from the worker's result (a comparison: with the pair's files) */
export function fileInfo(
  r: WorkspaceFileResult,
  f: { title: string; path?: string },
  pair?: { before?: NamedFile; after?: NamedFile },
): FileInfo {
  const base: FileInfo = {
    id: r.id,
    title: f.title,
    ...(f.path !== undefined ? { path: f.path } : {}),
    role: r.ok ? r.role : 'api',
    state: r.ok ? 'ready' : 'error',
    refs: r.ok ? r.refs : [],
    usedBy: [],
  }
  if (pair) {
    const side = (x: NamedFile | undefined) => (x ? { id: x.id, title: x.title, path: x.path } : undefined)
    base.diff = {
      ...(pair.before ? { before: side(pair.before) } : {}),
      ...(pair.after ? { after: side(pair.after) } : {}),
      status: r.ok ? (r.status ?? 'unchanged') : pair.before && !pair.after ? 'removed' : !pair.before ? 'added' : 'changed',
    }
  }
  if (!r.ok) return { ...base, error: { kind: r.kind, message: r.message } }
  return {
    ...base,
    format: r.format,
    ...(r.specVersion ? { specVersion: r.specVersion } : {}),
    ...(r.version !== undefined ? { version: r.version } : {}),
    ...(r.apiTitle ? { apiTitle: r.apiTitle } : {}),
    convertMs: r.convertMs,
  }
}

/** the workspace of a worker's answer: files, their keyed outlines and the combined outlines */
export function buildWorkspace(
  res: WorkspaceResponse,
  named: NamedFile[],
  meta: Map<string, { title: string; path?: string; before?: NamedFile; after?: NamedFile }>,
  diff: boolean,
): Workspace {
  const files: FileInfo[] = []
  const outlines = new Map<string, Partial<Record<DocKey, Outline>>>()
  for (const r of res.files) {
    const m = meta.get(r.id) ?? { title: r.id }
    const info = fileInfo(r, m, diff ? { before: m.before, after: m.after } : undefined)
    if (r.ok) {
      const keyed: Partial<Record<DocKey, Outline>> = {}
      for (const [k, o] of Object.entries(r.outlines) as [DocKey, Outline | undefined][]) if (o) keyed[k] = keyOutline(o, r.id)
      outlines.set(r.id, keyed)
      if (r.summary && info.diff) info.diff.summary = keySummary(r.summary, r.id)
    }
    files.push(info)
  }
  const byId = new Map(files.map((f) => [f.id, f]))
  for (const f of files) for (const r of f.refs) byId.get(r)?.usedBy.push(f.id)
  // library files after the APIs (in list order within each role)
  files.sort((a, b) => (a.role === b.role ? 0 : a.role === 'library' ? 1 : -1))
  const docs: DocKey[] = diff ? ['merged', 'before', 'after'] : ['after']
  const combined: Partial<Record<DocKey, Outline>> = {}
  for (const d of docs) {
    const o = combineOutlines(files, outlines, d)
    if (o) combined[d] = o
  }
  return { files, byId, named, outlines, combined }
}

/** the formats of a workspace's files, in order, each once */
export const formatsOf = (files: readonly FileInfo[]): FormatId[] => [...new Set(files.flatMap((f) => (f.format ? [f.format] : [])))]

/** an entry key's file in a workspace (undefined: not a key of one of its files) */
export function routeKey(ws: Workspace | undefined, key: string): { file?: string; entry: string } {
  if (!ws) return { entry: key }
  const k = parseEntryKey(key)
  return k.file !== undefined && ws.byId.has(k.file) ? { file: k.file, entry: k.entry } : { entry: key }
}
