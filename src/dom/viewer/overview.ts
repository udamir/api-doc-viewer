// The overview page of a loaded document, or of one file of a workspace: its head (title, version, description and
// stats; a comparison's totals per severity and its issues; the document-level facts, a Protobuf file's syntax,
// package, imports and options) and the endpoints table (./overview-table.ts) whose rows this module computes: the
// sidebar's folders as group rows, every entry a row (name, method, path, description, its changes),
// an entry opened to its changes (and its whole description) as rows under it.
import type { SourceInfo } from '../../core/sets'
import { DIFF_LABEL, DIFF_TYPES, topType } from '../../core/diff-types'
import { renderMarkdown } from '../../core/md-render'
import { type FileInfo, fileVersion } from '../../core/files'
import type { ChangeGroup, DiffSummary, DiffType, FormatId, Outline } from '../../core/types'
import { FORMAT_LABEL } from '../../formats/registry'
import type { EntryFacts } from '../../worker/facts'
import { esc } from '../html'
import { type Filtered, type FNode, type Leaf, methodRank } from '../sidebar-tree'
import { distinctOf } from './filters'

/** comparison issues listed */
const ISSUES_MAX = 20
/** a description longer than this (characters) has a row of its own when its entry is opened */
export const SHORT_DESCRIPTION = 110

interface OverviewHeadInput {
  format: FormatId
  /** renders the description's Markdown (default `renderMarkdown`) */
  describe?: (markdown: string) => string
  outline: Outline
  /** a comparison (undefined: documentation) */
  summary?: DiffSummary
  /** the version label of the mode drawn (`before → after`, a side's label; none for one document) */
  label?: string
  convertMs?: number
  /**
   * a workspace of several files: its files, each with its outline in the mode drawn (a comparison: the pair's summary
   * is on the file); a row opens the file's overview
   */
  files?: { info: FileInfo; outline?: Outline }[]
  /** the mode drawn (a workspace: which version of each file) */
  mode?: 'diff' | 'before' | 'after'
  /** one file's overview: the file (`outline` and `summary` are its own) */
  file?: FileInfo
  /** a comparison drawn though `summary` is undefined (a file without changes of its own) */
  diff?: boolean
  /** the document-level facts the head lists (a Protobuf file's syntax, package, imports, options) */
  docs?: DocDetails[]
  /**
   * a comparison: the document-level entries that changed (the document's own entry, a Protobuf file's), with how many
   * changes; each opens at its lines (the table has no row for them)
   */
  docChanges?: { entry: string; title: string; changes: number }[]
  /** a file set: the files read but not shown, and whether its listing was complete */
  sources?: SourceInfo[]
  complete?: boolean
}

/** a document-level entry's facts: the version shown (`after`), and in a comparison the earlier one (`before`) */
export interface DocDetails {
  entry: string
  title: string
  before?: { key: string; value: string }[]
  after?: { key: string; value: string }[]
}

/** the head of the overview: what the document is, its stats, or a comparison's totals and issues */
export function overviewHeadHtml(v: OverviewHeadInput): string {
  return headHtml(v) + setNotesHtml(v)
}

/**
 * A file set's notes: a listing that stopped early (what is shown may be part of the folder) and the files that could
 * not be read
 */
function setNotesHtml(v: OverviewHeadInput): string {
  if (v.file) return ''
  let html = ''
  if (v.complete === false)
    html += `<div class="av-ov-errors av-ov-partial"><b>The list of files is incomplete</b>: the files shown may be part of the folder, and references to files not listed are reported missing.</div>`
  const bad = (v.sources ?? []).filter((x) => x.error)
  if (bad.length)
    html += `<div class="av-ov-errors"><b>${bad.length} file${bad.length === 1 ? '' : 's'} could not be read</b><ul>${bad
      .slice(0, ISSUES_MAX)
      .map((x) => `<li><code>${esc(x.path)}</code>: ${esc(x.error!.message)}</li>`)
      .join('')}</ul></div>`
  return html
}

function headHtml(v: OverviewHeadInput): string {
  if (v.files && v.files.length > 1) return workspaceHeadHtml(v, v.files)
  const o = v.outline
  const idx = v.summary
  const f = v.file
  // a library file is read with its referrer's format: the format, and that it holds shared definitions
  const spec = o.specVersion ? ` · ${esc(o.specVersion)}` : ''
  let html = `<div class="av-ov-kicker">${esc(FORMAT_LABEL[v.format])}${spec}${f?.role === 'library' ? ' · shared definitions' : ''}</div><h1>${esc(o.title)}</h1>`
  if (f) html += fileLineHtml(f, v)
  // the version label as the host gave it (the document's own version is not shown as one)
  else if (v.label) html += `<div class="av-ov-sub">${esc(v.label)}</div>`
  const docs = docsHtml(v.docs ?? [], !!idx || !!v.diff)
  if (!idx && !v.diff) {
    if (o.description) html += `<div class="av-md av-ov-desc">${(v.describe ?? renderMarkdown)(o.description)}</div>`
    html += docs
    html += `<div class="av-ov-stats">${o.stats.map((s) => `<div class="av-ov-stat"><b>${s.value}</b><span>${esc(s.label)}</span></div>`).join('')}</div>`
    return html
  }
  html += docs
  if (!idx) return `${html}<div class="av-ov-none">No changes</div>`
  const t = idx.totals
  // each change once (a change in a shared or recursive type, reported at every usage, counts once)
  const u = idx.totalsDeduped
  // no counter for a change type the comparison does not have
  const stats = DIFF_TYPES.map((d, i) =>
    u[i]
      ? `<div class="av-ov-stat"${u[i] !== t[i] ? ` title="${t[i]} with repeated usages"` : ''}><b><span class="av-dot av-t-${d}"></span>${u[i]}</b><span>${DIFF_LABEL[d]}</span></div>`
      : '',
  ).join('')
  html += stats ? `<div class="av-ov-stats">${stats}</div>` : '<div class="av-ov-none">No changes</div>'
  html += docChangesHtml(v.docChanges)
  html += `<div class="av-ov-meta">${idx.stats.diffs} diffs · ${idx.stats.marks} marks in the merged document · compare ${idx.stats.compareMs.toFixed(0)} ms · index ${idx.stats.indexMs.toFixed(0)} ms${v.convertMs ? ` · convert ${v.convertMs.toFixed(0)} ms` : ''}${idx.stats.unresolved ? ` · ${idx.stats.unresolved} diff(s) not located` : ''}</div>`
  return html + issuesHtml(idx.errors)
}

/** the document-level entries that changed, each a link to its lines */
function docChangesHtml(list: OverviewHeadInput['docChanges']): string {
  if (!list?.length) return ''
  const links = list
    .map(
      (d) =>
        `<a href="#" class="av-ov-docopen" data-entry="${esc(d.entry)}" tabindex="0" title="Show ${esc(d.title)} at its lines">${esc(d.title)}</a> <span class="av-ov-docn">${d.changes} change${d.changes === 1 ? '' : 's'}</span>`,
    )
    .join(' · ')
  return `<div class="av-ov-docchg">Document level: ${links}</div>`
}

/** a comparison's issues (the first ISSUES_MAX), or nothing */
function issuesHtml(errors: readonly { kind: string; message: string; path: string }[] | undefined): string {
  if (!errors?.length) return ''
  const items = errors
    .slice(0, ISSUES_MAX)
    .map((e) => `<li>${esc(e.kind)}: ${esc(e.message)} <code>${esc(e.path)}</code></li>`)
    .join('')
  return `<div class="av-ov-errors"><b>${errors.length} comparison issue(s)</b><ul>${items}</ul></div>`
}

const FILE_ICON =
  '<svg class="av-ov-fi" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3h7.5l4.5 4.5v12a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-15a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3v5h5"/></svg>'

/** a file's overview: its name (a renamed file: the earlier one), its own version, in a comparison its status */
function fileLineHtml(f: FileInfo, v: OverviewHeadInput): string {
  const mode = v.mode ?? 'after'
  const diff = mode === 'diff' && !!f.diff
  const was =
    diff && f.diff?.status === 'renamed' && f.diff.before && f.diff.before.title !== f.title
      ? ` <span class="av-ovf-was">← ${esc(f.diff.before.title)}</span>`
      : ''
  const st = diff ? f.diff!.status : undefined
  const status = st && st !== 'unchanged' ? `<span class="av-ovf-st av-ovf-${esc(st)}">${esc(st)}</span>` : ''
  const version = fileVersion(f, mode) ?? v.label
  const path = f.path && f.path !== f.title ? ` <span class="av-ovf-was">${esc(f.path)}</span>` : ''
  return `<div class="av-ov-file">${FILE_ICON}<span class="av-ovf-name">${esc(f.title)}</span>${was}${path}${status}${version ? `<span class="av-ov-ver">${esc(version)}</span>` : ''}</div>`
}

/**
 * The document-level facts (a Protobuf file's syntax, package, imports, options) as a list of keys and values; in a
 * comparison a value changed shows both, one only the earlier version has is struck out, one only the later is marked
 * added. Each file's name above its facts when there are several.
 */
function docsHtml(docs: readonly DocDetails[], diff: boolean): string {
  if (!docs.length) return ''
  const one = (d: DocDetails) => {
    const keys: string[] = []
    const by = (list: DocDetails['after']) => {
      const m = new Map<string, string[]>()
      for (const x of list ?? []) {
        if (!keys.includes(x.key)) keys.push(x.key)
        m.set(x.key, [...(m.get(x.key) ?? []), x.value])
      }
      return m
    }
    const b = diff ? by(d.before) : new Map<string, string[]>()
    const a = by(d.after)
    const rows: string[] = []
    for (const k of keys) {
      const bv = b.get(k) ?? []
      const av = a.get(k) ?? []
      const cell = (x: string, cls = '') => `<code${cls ? ` class="${cls}"` : ''}>${esc(x)}</code>`
      if (!diff) for (const x of av) rows.push(`<dt>${esc(k)}</dt><dd>${cell(x)}</dd>`)
      else if (bv.length === 1 && av.length === 1 && bv[0] !== av[0])
        rows.push(`<dt>${esc(k)}</dt><dd>${cell(bv[0]!, 'av-ov-del')} → ${cell(av[0]!, 'av-ov-ins')}</dd>`)
      else {
        for (const x of av) rows.push(`<dt>${esc(k)}</dt><dd>${cell(x, bv.includes(x) ? '' : 'av-ov-ins')}</dd>`)
        for (const x of bv) if (!av.includes(x)) rows.push(`<dt>${esc(k)}</dt><dd>${cell(x, 'av-ov-del')}</dd>`)
      }
    }
    if (!rows.length) return ''
    return `<div class="av-ov-doc">${docs.length > 1 ? `<div class="av-ov-doch">${esc(d.title)}</div>` : ''}<dl class="av-ov-kv">${rows.join('')}</dl></div>`
  }
  const html = docs.map(one).join('')
  return html ? `<div class="av-ov-docs">${html}</div>` : ''
}

const FORMAT_SHORT: Record<FormatId, string> = {
  openapi: 'OpenAPI',
  asyncapi: 'AsyncAPI',
  graphapi: 'GraphQL',
  protoapi: 'Protobuf',
  jsonschema: 'JSON Schema',
}

/**
 * A workspace's head: how many files, the version labels, a comparison's totals over every file (a change of a shared
 * file once) and issues, then the files table: one row per file (its format, version, entries; a comparison its
 * status and changes per type; a file that failed its message), a click opens the file's own overview.
 */
function workspaceHeadHtml(v: OverviewHeadInput, files: NonNullable<OverviewHeadInput['files']>): string {
  const idx = v.summary
  const apis = files.filter((f) => f.info.role === 'api').length
  const libs = files.length - apis
  const what = `${apis} API file${apis === 1 ? '' : 's'}${libs ? ` and ${libs} librar${libs === 1 ? 'y' : 'ies'}` : ''}`
  const formats = [...new Set(files.flatMap((f) => (f.info.format ? [FORMAT_LABEL[f.info.format]] : [])))]
  let html = `<div class="av-ov-kicker">${esc(formats.join(' · '))}</div><h1>${esc(what)}</h1>`
  if (v.label) html += `<div class="av-ov-sub">${esc(v.label)}</div>`
  if (idx) {
    const t = idx.totals
    const u = idx.totalsDeduped
    const stats = DIFF_TYPES.map((d, i) =>
      u[i]
        ? `<div class="av-ov-stat" title="${t[i]} counted in each file that uses a shared definition"><b><span class="av-dot av-t-${d}"></span>${u[i]}</b><span>${DIFF_LABEL[d]}</span></div>`
        : '',
    ).join('')
    html += stats ? `<div class="av-ov-stats">${stats}</div>` : '<div class="av-ov-none">No changes</div>'
  }
  const diff = !!idx
  const head = `<tr><th>File</th><th>Format</th><th>Version</th><th class="av-ovf-n">Entries</th>${
    diff
      ? `<th>Status</th>${DIFF_TYPES.map((d) => `<th class="av-ovf-n" title="${DIFF_LABEL[d]}"><span class="av-dot av-t-${d}"></span><span class="av-hidden">${DIFF_LABEL[d]}</span></th>`).join('')}`
      : ''
  }</tr>`
  const rows = files
    .map(({ info: f, outline }) => {
      const was =
        diff && f.diff?.status === 'renamed' && f.diff.before && f.diff.before.title !== f.title
          ? ` <span class="av-ovf-was">← ${esc(f.diff.before.title)}</span>`
          : ''
      const name = `<span class="av-ovf-name">${esc(f.title)}</span>${was}`
      // the spec version of OpenAPI, AsyncAPI, JSON Schema (GraphQL and Protobuf name the viewer's own model)
      const spec = f.format === 'graphapi' || f.format === 'protoapi' ? undefined : f.specVersion
      const fmt = f.format ? `${esc(spec ?? FORMAT_SHORT[f.format])}${f.role === 'library' ? ' (lib)' : ''}` : '—'
      const version = fileVersion(f, v.mode ?? (diff ? 'diff' : 'after')) ?? ''
      // the entries besides the document level (the document's own entry, a Protobuf file's)
      const entries = outline ? [...outline.entries.values()].filter((e) => e.kind !== 'document' && e.kind !== 'file').length : undefined
      // a file that opens: a stop of the Tab order too (Enter or Space opens it, as a click does)
      const attr = f.state === 'ready' ? ` data-file="${esc(f.id)}" class="av-ovf-open" tabindex="0"` : ''
      if (f.state === 'error')
        return `<tr class="av-ovf-failed"><td>${name}</td><td>${fmt}</td><td></td><td></td><td colspan="${diff ? 7 : 1}" class="av-ovf-err">${esc(f.error?.message ?? 'could not be read')}</td></tr>`
      const counts = f.diff?.summary?.totalsDeduped
      const changes = diff
        ? `<td><span class="av-ovf-st av-ovf-${esc(f.diff?.status ?? 'unchanged')}">${esc(f.diff?.status ?? '')}</span></td>${DIFF_TYPES.map((_d, i) => `<td class="av-ovf-n">${counts?.[i] ? counts[i] : ''}</td>`).join('')}`
        : ''
      return `<tr${attr}><td>${name}</td><td>${fmt}</td><td>${esc(version)}</td><td class="av-ovf-n">${entries ?? ''}</td>${changes}</tr>`
    })
    .join('')
  html += `<div class="av-ovf-wrap" role="region" aria-label="Files" tabindex="0"><table class="av-ovf">${head}${rows}</table></div>`
  if (diff && files.some((f) => f.info.usedBy.length))
    html += `<div class="av-ov-meta">A change in a file other files use counts in each of their rows and once in the totals above.</div>`
  return html + issuesHtml(idx?.errors)
}

// ------------------------------------------------------------------------------------------------ the table's rows

interface TableInput {
  /** the sidebar's tree under its change filters (its search left out) */
  filtered: Filtered
  /** a comparison: a column of changes, entries open to their changes */
  diff: boolean
  /** the keys of the entry rows opened */
  open: ReadonlySet<string>
  /** the change lists received so far, by entry */
  changes: ReadonlyMap<string, ChangeGroup[]>
  /** the entries' descriptions, once received */
  facts?: ReadonlyMap<string, EntryFacts>
  /** the change types listed (the viewer's filters) */
  types: ReadonlySet<DiffType>
  /** the entries of each folder sorted by a column (default: the sidebar's order) */
  sort?: TableSort
}

/** the columns the table sorts by (`changes`: a comparison's, by the most severe change) */
export type SortColumn = 'name' | 'method' | 'path' | 'changes'
export interface TableSort {
  col: SortColumn
  dir: 'asc' | 'desc'
}

const text = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })

/**
 * The order of a column, ascending: names and paths alphabetically, methods as a path item lists them, changes from
 * the most severe (added and removed by their severity, unchanged
 * last, then by how many changes).
 */
function sortKeyCompare(col: SortColumn, t: Pick<TableInput, 'facts' | 'types'>): (a: Leaf, b: Leaf) => number {
  switch (col) {
    case 'name':
      return (a, b) => text(a.e.title, b.e.title)
    case 'method':
      return (a, b) => methodRank(a) - methodRank(b) || text(a.badge, b.badge)
    case 'path':
      return (a, b) => text(a.path, b.path)
    case 'changes': {
      const rank = (l: Leaf) => {
        if (l.status === 'unchanged') return DIFF_TYPES.length + 1
        const top = topType(l.summary ? distinctOf(l.summary) : undefined, t.types)
        return top ? DIFF_TYPES.indexOf(top) : DIFF_TYPES.length
      }
      const n = (l: Leaf) => (l.summary ? distinctOf(l.summary) : []).reduce((s, c, i) => s + (t.types.has(DIFF_TYPES[i]!) ? c : 0), 0)
      return (a, b) => rank(a) - rank(b) || n(b) - n(a)
    }
  }
}

/** a folder's entries in the order asked (a stable sort: equal ones keep the sidebar's order) */
function sortedLeaves(leaves: readonly Leaf[], t: Pick<TableInput, 'facts' | 'types' | 'sort'>): readonly Leaf[] {
  if (!t.sort) return leaves
  const cmp = sortKeyCompare(t.sort.col, t)
  const sign = t.sort.dir === 'asc' ? 1 : -1
  return leaves
    .map((l, i) => ({ l, i }))
    .sort((a, b) => sign * cmp(a.l, b.l) || a.i - b.i)
    .map((x) => x.l)
}

export type TableRow =
  | { k: 'head'; key: string }
  | { k: 'cols'; key: string }
  /** `count`: the entries listed under it */
  | { k: 'group'; key: string; n: FNode; depth: number; count: number }
  | { k: 'entry'; key: string; l: Leaf; depth: number; open: boolean; expandable: boolean }
  | { k: 'desc'; key: string; l: Leaf; depth: number; text: string; parent: string }
  | { k: 'change'; key: string; l: Leaf; depth: number; g: ChangeGroup; parent: string }
  | { k: 'note'; key: string; depth: number; text: string; parent?: string }

/**
 * whether an entry is a row of the table: not the document level (the document's own entry, a file: their facts and
 * changes are in the overview's head, the entry itself opens from the sidebar's search, a link or `navigate`)
 */
const listed = (l: Leaf): boolean => l.e.kind !== 'document' && l.e.kind !== 'file'

/** whether an entry row opens: a comparison's entry with changes, or a description longer than its cell shows */
function expandable(l: Leaf, diff: boolean, facts?: ReadonlyMap<string, EntryFacts>): boolean {
  if (diff && l.status !== 'unchanged') return true
  const f = facts?.get(l.id)
  return !!f?.d && (!!f.more || f.d.length > SHORT_DESCRIPTION)
}

/**
 * The rows of the endpoints table: the document's head, the column headers, then the folders of the sidebar's tree
 * as group rows (in its order, sub-folders first) with their entries; an opened entry has its whole description and
 * its changes (of the types listed) under it. Entries outside any folder come last.
 */
export function tableRows(t: TableInput): TableRow[] {
  const rows: TableRow[] = [
    { k: 'head', key: 'head' },
    { k: 'cols', key: 'cols' },
  ]
  const entry = (l: Leaf, depth: number, folder: string) => {
    const key = `e:${folder}:${l.id}`
    const can = expandable(l, t.diff, t.facts)
    const open = can && t.open.has(key)
    rows.push({ k: 'entry', key, l, depth, open, expandable: can })
    if (!open) return
    const f = t.facts?.get(l.id)
    if (f?.d && (f.more || f.d.length > SHORT_DESCRIPTION))
      rows.push({ k: 'desc', key: `${key}|d`, l, depth: depth + 1, text: f.more ? `${f.d}…` : f.d, parent: key })
    if (!t.diff || l.status === 'unchanged') return
    const list = t.changes.get(l.id)
    if (!list) {
      rows.push({ k: 'note', key: `${key}|wait`, depth: depth + 1, text: 'Loading changes…', parent: key })
      return
    }
    const shown = list.filter((g) => t.types.has(g.type))
    for (const g of shown) rows.push({ k: 'change', key: `${key}|${g.key}`, l, depth: depth + 1, g, parent: key })
    if (!shown.length)
      rows.push({
        k: 'note',
        key: `${key}|none`,
        depth: depth + 1,
        text: list.length ? 'No changes of the types shown' : 'No change records',
        parent: key,
      })
  }
  // the entries listed under a folder; one with none is left out
  const counts = new Map<FNode, number>()
  const count = (n: FNode): number => {
    let c = counts.get(n)
    if (c === undefined) {
      c = n.leaves.filter(listed).length + n.folders.reduce((s, x) => s + count(x), 0)
      counts.set(n, c)
    }
    return c
  }
  const walk = (ns: FNode[], depth: number) => {
    for (const n of ns) {
      const c = count(n)
      if (!c) continue
      rows.push({ k: 'group', key: `g:${n.f.id}`, n, depth, count: c })
      walk(n.folders, depth + 1)
      for (const l of sortedLeaves(n.leaves.filter(listed), t)) entry(l, depth + 1, n.f.id)
    }
  }
  walk(t.filtered.roots, 0)
  for (const l of sortedLeaves(t.filtered.loose.filter(listed), t)) entry(l, 0, '')
  if (rows.length === 2)
    rows.push({ k: 'note', key: 'empty', depth: 0, text: t.diff ? 'No differences under the filters.' : 'Nothing listed.' })
  return rows
}

/** a path with its parameters marked (`/pets/{petId}`, `orders.{id}`, `:id`) */
export const pathHtml = (path: string): string =>
  esc(path).replace(/\{[^}]*\}|(?<=\/):[A-Za-z_][\w-]*/g, (m) => `<span class="av-ovt-param">${m}</span>`)
