/**
 * The example renderer: one example drawn the same way in every host — the block after a section, the column beside
 * it, the Example tab's panel (src/lines/view.ts), the sidebar (the view's panel, `createExamples`). Documentation:
 * the value pretty-printed. A comparison: the value diff (src/core/value-diff.ts) in one of two bodies, which follow
 * the lines' layout: inline (one column, `old → new` on a row, − / + rows) or side by side (before | after, a row per
 * row, the side without it hatched). Unchanged runs fold. Colours: add / remove / change only, never a severity.
 */
import { foldRows, type JsonDiffRow, parseJson, plainRows, plainTextRows, type Seg, type ValueDiff } from '../core/value-rows'
import { yamlKind, yamlRows, yamlText } from '../core/value-yaml'
import type { ExampleItem, ExamplePair } from './examples'
import type { Change, Severity } from './model'
import { glyphOf, hintOf, worse } from './passes'
import { esc, Gutter } from './render'

/** one value of an example (its only one, or Headers / Payload / Value / Sent as), on each side it has */
interface ExPart {
  label: string
  before?: string
  after?: string
  /** each side's media type (a change compares the two as text) */
  media?: [string | undefined, string | undefined]
}

/** an example as the hosts draw it: documentation (one side) or a pair of a comparison */
export interface ExView {
  /** unique in its host (fold and tab state, Copy) */
  id: string
  where: string
  /** the example's name; a rename: the before name in `renamedFrom` */
  title?: string
  renamedFrom?: string
  status: ExamplePair['status']
  /** generated from the schema: on both sides, or which way it went */
  generated?: 'both' | 'now-generated' | 'now-written'
  /** the media type its place names (`200 OK · application/xml`), when it names one */
  media?: string
  /** a comparison: the change type its lines have (the lines' mark from the diff on its pointer) */
  severity?: Severity
  parts: ExPart[]
}

/** a value diff of a part: known, being computed, or none (one side, documentation) */
export type DiffOf = (p: ExPart) => ValueDiff | 'pending' | undefined

/** the body of a comparison follows the lines: inline or side by side; `before` / `after`: one version pretty */
export type ExBody = 'inline' | 'sbs' | 'before' | 'after'

/** how a JSON value shows: as JSON, or as YAML (the same rows and marks) */
export type ExFormat = 'json' | 'yaml'

export interface ExDraw {
  docs: boolean
  body: ExBody
  /** every unchanged row shown (no folds) */
  showUnchanged: boolean
  /** a fold opened by the reader (`<example id>:<fold id>`) */
  open: ReadonlySet<string>
  diffOf: DiffOf
  /** a JSON value as JSON or as YAML (default 'json'); a value that is not JSON keeps its text */
  format?: ExFormat
  /** the JSON | YAML toggle shows (default true; the 'json' and 'yaml' modes have none) */
  toggle?: boolean
}

/** unchanged rows kept next to a change */
const CONTEXT = 3

/** an example of documentation */
export function docsView(x: ExampleItem, id: string): ExView {
  const media = x.media ?? mediaIn(x.where)
  return {
    id,
    where: x.where,
    ...(media ? { media } : {}),
    ...(x.title ? { title: x.title } : {}),
    status: 'unchanged',
    ...(x.generated ? { generated: 'both' as const } : {}),
    parts: x.parts.map((p) => ({ label: p.label, after: p.value, before: p.value })),
  }
}

/** an example of a comparison: its parts paired by label */
export function pairView(p: ExamplePair, id: string): ExView {
  const b = p.before
  const a = p.after
  const labels: string[] = []
  for (const x of [...(a?.parts ?? []), ...(b?.parts ?? [])]) if (!labels.includes(x.label)) labels.push(x.label)
  const parts = labels.map((label) => {
    const pb = b?.parts.find((x) => x.label === label)
    const pa = a?.parts.find((x) => x.label === label)
    return {
      label,
      ...(pb ? { before: pb.value } : {}),
      ...(pa ? { after: pa.value } : {}),
      ...(b?.media !== undefined || a?.media !== undefined
        ? { media: [b?.media, a?.media] as [string | undefined, string | undefined] }
        : {}),
    }
  })
  const generated = p.generated
    ? 'both'
    : p.documented === 'removed'
      ? 'now-generated'
      : p.documented === 'added'
        ? 'now-written'
        : a?.generated || b?.generated
          ? 'both'
          : undefined
  const media = a?.media ?? b?.media ?? mediaIn(p.where)
  const severity = worse(b?.severity, a?.severity)
  return {
    id,
    where: p.where,
    ...(media ? { media } : {}),
    ...(severity ? { severity } : {}),
    ...(p.title ? { title: p.title } : {}),
    ...(p.renamedFrom !== undefined ? { renamedFrom: p.renamedFrom } : {}),
    status: p.status,
    ...(generated ? { generated } : {}),
    parts,
  }
}

/** a media type a place names (`Request body · application/xml · required`) */
const mediaIn = (where: string): string | undefined => /(?:^|\s)([a-z]+\/[\w.+-]+)(?:\s|$)/i.exec(where)?.[1]

/** a media type whose value is JSON: none named, `application/json`, `+json`, `json` anywhere */
const jsonMedia = (m: string | undefined) => !m || /json/i.test(m)

/** a value written as a JSON object or array (the cheap test: its first character) */
const structured = (t: string | undefined) => t !== undefined && /^\s*[[{]/.test(t)

/**
 * Whether an example offers JSON | YAML: a JSON object or array on a side, under no media type or a JSON one. Text,
 * XML and an example already in YAML (a YAML media type: the value keeps its text, as written) do not.
 */
export function formatsOf(x: ExView): boolean {
  if (!jsonMedia(x.media)) return false
  return x.parts.some(
    (p) => (structured(p.before) || structured(p.after)) && (!p.media || (jsonMedia(p.media[0]) && jsonMedia(p.media[1]))),
  )
}

/** a part that differs between its sides (a value diff to ask for) */
export const comparable = (p: ExPart): p is ExPart & { before: string; after: string } =>
  p.before !== undefined && p.after !== undefined && p.before !== p.after

// ---- rows ------------------------------------------------------------------------------------------------------------

/** a body's syntax: JSON, YAML (rows of ./value-yaml.ts), or text lines */
type Lang = 'json' | 'yaml' | 'text'

/** JSON rows in the format asked for (YAML: the same rows laid out as YAML) */
const inFormat = (rows: readonly JsonDiffRow[], format: ExFormat | undefined): { rows: readonly JsonDiffRow[]; lang: Lang } =>
  format === 'yaml' ? { rows: yamlRows(rows), lang: 'yaml' } : { rows, lang: 'json' }

/** a value's rows: pretty JSON (or YAML), or its lines as written */
function valueRows(
  text: string,
  side: JsonDiffRow['side'],
  mark?: 'add' | 'remove',
  format?: ExFormat,
): { rows: readonly JsonDiffRow[]; lang: Lang } {
  const v = parseJson(text)
  return v ? inFormat(plainRows(v.value, side, mark), format) : { rows: plainTextRows(text, side, mark), lang: 'text' }
}

const punct = (t: string) => `<span class="lb-xj-p">${esc(t)}</span>`

/** syntax classes of a scalar or punctuation text */
function val(text: string, lang: Lang): string {
  if (lang === 'text') return esc(text)
  if (lang === 'yaml') {
    if (!text) return ''
    const k = yamlKind(text)
    return k === 'p' ? punct(text) : `<span class="lb-xj-${k}">${esc(text)}</span>`
  }
  if (text === '{' || text === '}' || text === '[' || text === ']' || text === '{}' || text === '[]') return punct(text)
  if (text[0] === '"') return `<span class="lb-xj-s">${esc(text)}</span>`
  if (text === 'true' || text === 'false' || text === 'null') return `<span class="lb-xj-l">${text}</span>`
  return `<span class="lb-xj-n">${esc(text)}</span>`
}
const segs = (s: Seg[], cls: string) => s.map((x) => (x.x ? `<span class="${cls}">${esc(x.t)}</span>` : esc(x.t))).join('')
/** a row's indent and its YAML item dashes */
const ind = (r: JsonDiffRow) => '  '.repeat(r.depth) + (r.lead ? punct(r.lead) : '')
const key = (r: JsonDiffRow) => (r.key ? `<span class="lb-xj-k">${esc(r.key)}</span>` : '')
const comma = (r: JsonDiffRow, side: 0 | 1, lang: Lang) => (lang === 'json' && r.comma[side] ? '<span class="lb-xj-p">,</span>' : '')

/** a row's code on one side; `tok`: the value marked as the old or the new one */
function code(r: JsonDiffRow, side: 0 | 1, lang: Lang, tok?: 'was' | 'now'): string {
  let v = r.words
    ? segs(side === 0 ? r.words.b : r.words.a, side === 0 ? 'lb-xd-wr' : 'lb-xd-wa')
    : val(side === 0 && r.was !== undefined ? r.was : r.text, lang)
  if (tok) v = `<span class="lb-xd-${tok}${r.words ? ' lb-xd-soft' : ''}">${v}</span>`
  return ind(r) + '<span class="lb-xd-t">' + key(r) + v + comma(r, side, lang) + '</span>'
}

const moved = (r: JsonDiffRow) =>
  r.moved !== undefined
    ? `<span class="lb-xd-mv" title="Kept its identity, moved from index ${r.moved}">↕ moved from [${r.moved}]</span>`
    : ''

function foldHtml(f: { from: number; to: number; id: string; at?: string }, exId: string, span = false): string {
  const n = f.to - f.from
  return `<button type="button" class="lb-xd-fold"${span ? ' style="grid-column:1/-1"' : ''} data-act="ex-fold" data-key="${esc(exId + ':' + f.id)}" title="Show these lines"><span class="lb-xd-fold-i" aria-hidden="true">⋯</span> ${n} unchanged line${n === 1 ? '' : 's'}${f.at ? `<span class="lb-xd-fold-at">${esc(f.at)}</span>` : ''}</button>`
}

/** side by side: before | after, one grid row per row, the missing side hatched */
function sbsBody(rows: readonly JsonDiffRow[], lang: Lang, exId: string, d: Pick<ExDraw, 'showUnchanged' | 'open'>): string {
  const cell = (r: JsonDiffRow | undefined, s: 0 | 1) => {
    const right = s === 1 ? ' lb-xd-cr' : ''
    if (!r || r.side === (s === 0 ? 'after' : 'before')) return `<div class="lb-xd-c${right} lb-xd-hatch" aria-hidden="true"></div>`
    const own = s === 0 ? 'remove' : 'add'
    const cls = r.mark === own ? (s === 0 ? ' lb-xd-rem' : ' lb-xd-add') : r.mark === 'replace' ? ' lb-xd-chg' : ''
    const sign = r.mark === own ? (s === 0 ? '−' : '+') : r.mark === 'replace' ? '~' : ''
    return `<div class="lb-xd-c${right}${cls}"><span class="lb-xd-s" aria-hidden="true">${sign}</span><span class="lb-xd-code">${code(r, s, lang, r.mark === 'replace' ? (s === 0 ? 'was' : 'now') : undefined)}${s === 1 ? moved(r) : ''}</span></div>`
  }
  const list = foldRows(rows, CONTEXT, (id) => d.open.has(exId + ':' + id), d.showUnchanged)
  let h = '<div class="lb-xd lb-xd-sbs" role="group" aria-label="Before and after">'
  for (let k = 0; k < list.length; k++) {
    const it = list[k]!
    if ('fold' in it) {
      h += foldHtml(it.fold, exId, true)
      continue
    }
    const r = it.row
    // a run of removed rows then added rows (a value replaced by another type): side by side, row for row
    if (r.side === 'before') {
      const b: JsonDiffRow[] = []
      const a: JsonDiffRow[] = []
      let j = k
      const rowAt = (q: number) => {
        const x = list[q]
        return x && !('fold' in x) ? x.row : undefined
      }
      while (rowAt(j)?.side === 'before') b.push(rowAt(j++)!)
      while (rowAt(j)?.side === 'after') a.push(rowAt(j++)!)
      for (let n = 0; n < Math.max(b.length, a.length); n++) h += cell(b[n], 0) + cell(a[n], 1)
      k = j - 1
      continue
    }
    h += cell(r, 0) + cell(r, 1)
  }
  return h + '</div>'
}

/** inline: one column, `old → new` on one row (a long string: its words marked and the old text on a row under it) */
function inlineBody(rows: readonly JsonDiffRow[], lang: Lang, exId: string, d: Pick<ExDraw, 'showUnchanged' | 'open'>): string {
  let h = '<div class="lb-xd lb-xd-u">'
  const line = (cls: string, sign: string, body: string) =>
    `<div class="lb-xd-l${cls}"><span class="lb-xd-s" aria-hidden="true">${sign}</span><span class="lb-xd-code">${body}</span></div>`
  for (const it of foldRows(rows, CONTEXT, (id) => d.open.has(exId + ':' + id), d.showUnchanged)) {
    if ('fold' in it) {
      h += foldHtml(it.fold, exId)
      continue
    }
    const r = it.row
    if (r.mark === 'replace') {
      const was = r.words ? segs(r.words.b, 'lb-xd-wr') : val(r.was ?? '', lang)
      const now = r.words ? segs(r.words.a, 'lb-xd-wa') : val(r.text, lang)
      const body = r.words
        ? `${ind(r)}${key(r)}<span class="lb-xd-now lb-xd-soft">${now}</span>${comma(r, 1, lang)}`
        : `${ind(r)}${key(r)}<span class="lb-xd-was">${was}</span><span class="lb-xd-arr" aria-hidden="true"> → </span><span class="lb-xd-now">${now}</span>${comma(r, 1, lang)}`
      h += line(' lb-xd-chg', '~', body + moved(r))
      if (r.words)
        h += line(
          ' lb-xd-chg lb-xd-wasline',
          '',
          `${'  '.repeat(r.depth)}<span class="lb-xd-wasl">was</span> <span class="lb-xd-was lb-xd-soft">${was}</span>`,
        )
    } else if (r.side === 'before') h += line(r.mark ? ' lb-xd-rem' : '', r.mark ? '−' : '', code(r, 0, lang))
    else if (r.side === 'after' && r.mark) h += line(' lb-xd-add', '+', code(r, 1, lang))
    else h += line('', '', code(r, 1, lang) + moved(r))
  }
  return h + '</div>'
}

/** rows pretty-printed, no marks */
const prettyRowsHtml = (rows: readonly JsonDiffRow[], lang: Lang): string =>
  `<div class="lb-xd lb-xd-u lb-xd-pre">${rows.map((r) => `<div class="lb-xd-l"><span class="lb-xd-code">${code(r, 1, lang)}</span></div>`).join('')}</div>`

/** one version pretty-printed, no marks (documentation; the sidebar's Before / After) */
export function prettyBody(text: string, format?: ExFormat): string {
  const { rows, lang } = valueRows(text, 'both', undefined, format)
  return prettyRowsHtml(rows, lang)
}

/** the rows of one part of an example as the body shows them: one version pretty (`pretty`), or a comparison's rows */
function partRows(
  x: ExView,
  p: ExPart,
  i: number,
  d: ExDraw,
): { id: string; rows: readonly JsonDiffRow[]; lang: Lang; pretty: boolean } | undefined {
  // YAML: its folds have ids of their own (the rows are others)
  const fmt = d.format === 'yaml' && formatsOf(x) ? 'yaml' : undefined
  const id = `${x.id}:${i}${fmt ? ':y' : ''}`
  if (d.docs || d.body === 'after' || d.body === 'before') {
    const t = d.body === 'before' ? p.before : (p.after ?? p.before)
    return t === undefined ? undefined : { id, ...valueRows(t, 'both', undefined, fmt), pretty: true }
  }
  const of = (r: { rows: readonly JsonDiffRow[]; lang: Lang }) => ({ id, ...r, pretty: false })
  if (p.after === undefined && p.before !== undefined) return of(valueRows(p.before, 'before', 'remove', fmt))
  if (p.before === undefined && p.after !== undefined) return of(valueRows(p.after, 'after', 'add', fmt))
  const diff = comparable(p) ? d.diffOf(p) : undefined
  if (diff && diff !== 'pending' && diff.kind === 'diff')
    return of(diff.format === 'json' ? inFormat(diff.rows, fmt) : { rows: diff.rows, lang: 'text' })
  if (diff && diff !== 'pending' && diff.kind === 'skip') {
    // not compared (too large): the two values whole
    const b = valueRows(p.before!, 'before', 'remove', fmt)
    const a = valueRows(p.after!, 'after', 'add', fmt)
    return of({ rows: [...b.rows, ...a.rows], lang: b.lang === a.lang ? b.lang : 'text' })
  }
  // the same, formatting only, or being compared: the after value
  return of(valueRows(p.after!, 'both', undefined, fmt))
}

/** one part of an example as the body shows it */
function partBody(x: ExView, p: ExPart, i: number, d: ExDraw): string {
  const r = partRows(x, p, i, d)
  if (!r) return ''
  if (r.pretty) return prettyRowsHtml(r.rows, r.lang)
  return d.body === 'sbs' ? sbsBody(r.rows, r.lang, r.id, d) : inlineBody(r.rows, r.lang, r.id, d)
}

/** the parts an example's body shows */
const shownParts = (x: ExView, d: ExDraw): ExPart[] =>
  x.parts.filter((p) => (d.docs || d.body === 'after' ? p.after !== undefined : d.body === 'before' ? p.before !== undefined : true))

/** the body of an example: each part (with its label when there are several) */
function exampleBody(x: ExView, d: ExDraw): string {
  const parts = shownParts(x, d)
  // one value: no label (a named example's `Value` is its value)
  if (parts.length === 1) return partBody(x, parts[0]!, x.parts.indexOf(parts[0]!), d)
  return parts
    .map(
      (p) =>
        `<div class="lb-xpart">${p.label ? `<div class="lb-xpart-l">${esc(p.label)}</div>` : ''}${partBody(x, p, x.parts.indexOf(p), d)}</div>`,
    )
    .join('')
}

/** a row of an example's body as a preview draws it: depth, the key's and the value's length (chars), mark and side */
export interface MiniRow {
  depth: number
  key: number
  text: number
  mark?: 'add' | 'remove' | 'replace'
  side: 'both' | 'before' | 'after'
}

/**
 * The rows an example's body shows, for a preview (src/lines/preview.ts): a part's label, each row (a fold: one row),
 * side by side a removed run beside the added run that follows it (one row each pair), as the bodies draw them
 */
export function miniRows(x: ExView, d: ExDraw): MiniRow[] {
  const out: MiniRow[] = []
  const parts = shownParts(x, d)
  const mini = (r: JsonDiffRow): MiniRow => ({
    depth: r.depth,
    key: (r.lead?.length ?? 0) + (r.key?.length ?? 0),
    text: r.text.length,
    ...(r.mark ? { mark: r.mark } : {}),
    side: r.side,
  })
  for (const p of parts) {
    if (parts.length > 1 && p.label) out.push({ depth: 0, key: 0, text: p.label.length, side: 'both' })
    const r = partRows(x, p, x.parts.indexOf(p), d)
    if (!r) continue
    if (r.pretty) {
      for (const row of r.rows) out.push(mini(row))
      continue
    }
    const list = foldRows(r.rows, CONTEXT, (id) => d.open.has(r.id + ':' + id), d.showUnchanged)
    for (let k = 0; k < list.length; k++) {
      const it = list[k]!
      if ('fold' in it) {
        out.push({ depth: 0, key: 0, text: 18, side: 'both' })
        continue
      }
      if (d.body !== 'sbs' || it.row.side !== 'before') {
        out.push(mini(it.row))
        continue
      }
      // side by side: a run of removed rows beside the added run after it
      let b = 0
      let a = 0
      while (k < list.length && !('fold' in list[k]!) && (list[k] as { row: JsonDiffRow }).row.side === 'before') {
        out.push(mini((list[k++] as { row: JsonDiffRow }).row))
        b++
      }
      const at = out.length - b
      while (k < list.length && !('fold' in list[k]!) && (list[k] as { row: JsonDiffRow }).row.side === 'after') {
        const m = mini((list[k++] as { row: JsonDiffRow }).row)
        if (a < b) out[at + a] = { ...out[at + a]!, side: 'both', mark: 'replace' }
        else out.push(m)
        a++
      }
      k--
    }
  }
  return out
}

// ---- state words -----------------------------------------------------------------------------------------------------

/** what changed in an example, over its parts: counts (undefined while one is being compared) */
export function changeCounts(
  x: ExView,
  diffOf: DiffOf,
): { add: number; remove: number; replace: number; move: number; formatting: boolean } | undefined {
  const c = { add: 0, remove: 0, replace: 0, move: 0, formatting: false }
  for (const p of x.parts) {
    if (p.before === undefined && p.after !== undefined) c.add++
    else if (p.after === undefined && p.before !== undefined) c.remove++
    else if (comparable(p)) {
      const d = diffOf(p)
      if (d === 'pending' || d === undefined) return undefined
      if (d.kind === 'diff') {
        c.add += d.counts.add
        c.remove += d.counts.remove
        c.replace += d.counts.replace
        c.move += d.counts.move
      } else if (d.kind === 'same') c.formatting ||= d.formatting
      else c.replace++
    }
  }
  return c
}

/** whether an example of a comparison has something to compare (a Diff to show) */
/** a comparison's example that changed (it has a Before, an After and a Diff) */
export const hasDiff = (x: ExView): boolean => x.status === 'changed'

/**
 * Whether an example's change is a change of its own: never for one made from the schema on both sides (its value
 * follows the schema, whose change the lines count; its diff still shows as information)
 */
export const ownChange = (x: ExView): boolean => x.status !== 'unchanged' && x.generated !== 'both'

/** the colour of a change: only additions, only removals, else a change (no severity); none when not its own change */
export function changeKind(x: ExView, diffOf: DiffOf): 'add' | 'rem' | 'chg' | undefined {
  if (!ownChange(x)) return undefined
  if (x.status === 'added') return 'add'
  if (x.status === 'removed') return 'rem'
  const c = changeCounts(x, diffOf)
  if (!c) return 'chg'
  return c.replace || c.move || (c.add && c.remove) ? 'chg' : c.add ? 'add' : c.remove ? 'rem' : 'chg'
}

/** the change, in words (a dot's tooltip) */
function changeTitle(x: ExView, diffOf: DiffOf): string {
  const c = changeCounts(x, diffOf)
  if (!c) return 'Changed'
  const t = [c.replace && `${c.replace} changed`, c.add && `${c.add} added`, c.remove && `${c.remove} removed`, c.move && `${c.move} moved`]
    .filter(Boolean)
    .join(', ')
  return t ? `Changed: ${t}` : c.formatting ? 'Formatting only' : 'Changed'
}

/**
 * An example's change as the lines have it: the action of its status, the change type of its lines (a changed example
 * without one is unclassified, as the lines' filters count it; an added or removed one without one is inside an added
 * or removed parent and takes its tint, as its lines do); undefined when unchanged or made from the schema (not a
 * change of its own: see `ownChange`)
 */
function exampleChange(x: ExView): Change | undefined {
  if (!ownChange(x)) return undefined
  if (x.status === 'added' || x.status === 'removed')
    return x.severity
      ? { action: x.status === 'added' ? 'add' : 'remove', severity: x.severity }
      : { action: x.status === 'added' ? 'add' : 'remove', inherited: true }
  return { action: 'change', severity: x.severity ?? 'unclassified' }
}

/** whether the change-type filters keep an example's change (one inside an added or removed parent follows it) */
export const exampleKept = (x: ExView, keeps: (s: Severity) => boolean): boolean => {
  const c = exampleChange(x)
  return !!c && (!c.severity || keeps(c.severity))
}

/**
 * The lines' left marker of an example (the block, the column, the tab panel): the lines' gutter (its strip in the
 * change type's colour, `~` / `+` / `−`, the hint `Changed · annotation`); nothing when unchanged or of a change type
 * the filters leave out (`keeps`)
 */
export function exampleGutter(x: ExView | undefined, keeps: (s: Severity) => boolean): string {
  const c = x && exampleChange(x)
  if (!c || !exampleKept(x, keeps)) return ''
  return Gutter({ change: c, glyph: glyphOf(c), hint: hintOf(c) })
}

/** a change dot (add / remove / change colour) */
const dot = (k: 'add' | 'rem' | 'chg') => `<span class="lb-xdot lb-xdot-${k}" aria-hidden="true"></span>`

/**
 * What the code cannot say: made from the schema (a badge), renamed, formatting only in quiet words (no media type:
 * the reader does not need it)
 */
function notesHtml(x: ExView, diffOf: DiffOf, o: { rename?: boolean; docs?: boolean } = {}): string {
  const n: string[] = []
  const w = (t: string, title = '', cls = '') => `<span class="lb-xw${cls}"${title ? ` title="${esc(title)}"` : ''}>${esc(t)}</span>`
  // made from the schema: a badge
  const g = (t: string, title: string) => w(t, title, ' lb-xgen')
  if (o.docs) return x.generated ? g('generated', 'Made from the schema: the document has no example') : ''
  if (x.generated === 'both') n.push(g('generated', "Made from the schema on both sides: not a change of its own, it follows the schema's"))
  if (x.generated === 'now-generated')
    n.push(g('now generated', 'The document no longer has an example: the after side is made from the schema'))
  if (x.generated === 'now-written')
    n.push(g('now documented', 'The before side was made from the schema; the document now has an example'))
  if (o.rename !== false && x.renamedFrom !== undefined) n.push(w(`renamed from ${x.renamedFrom || 'unnamed'}`))
  for (const p of x.parts) {
    const d = comparable(p) ? diffOf(p) : undefined
    if (!d || d === 'pending') continue
    if (d.kind === 'same' && d.formatting) n.push(w('formatting only', 'The texts differ but the values are equal'))
    else if (d.kind === 'diff' && d.approximate) n.push(w('matched by position', 'A long list: its items are paired by position'))
    else if (d.kind === 'skip') n.push(w('not compared: too large'))
  }
  return [...new Set(n)].join('')
}

/** an example's state in a header: a dot (changed), a word (added / removed), nothing (unchanged) */
function stateHtml(x: ExView, diffOf: DiffOf): string {
  if (x.status === 'added') return `<span class="lb-xw lb-xw-add">added</span>`
  if (x.status === 'removed') return `<span class="lb-xw lb-xw-rem">removed</span>`
  const k = changeKind(x, diffOf)
  if (!k) return ''
  const t = esc(changeTitle(x, diffOf))
  return `<span class="lb-xdotw" role="img" title="${t}" aria-label="${t}">${dot(k)}</span>`
}

// ---- code surface ----------------------------------------------------------------------------------------------------

const COPY_SVG =
  '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M10.5 3.5v-.5A1.5 1.5 0 0 0 9 1.5H4A1.5 1.5 0 0 0 2.5 3v5A1.5 1.5 0 0 0 4 9.5h.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>'

/** the side Copy copies: the value shown; a diff copies the after value (a removed example: its before) */
const copySide = (x: ExView, body: ExBody): 'before' | 'after' =>
  body === 'before' || x.parts.every((p) => p.after === undefined) ? 'before' : 'after'

/** the code on its surface, a hover / focus Copy in its top-right corner (it copies in the format shown) */
function codeHtml(x: ExView, inner: string, side: 'before' | 'after', format?: ExFormat): string {
  const as = format === 'yaml' && formatsOf(x) ? ' as YAML' : ''
  const t = (side === 'before' ? 'Copy the before value' : 'Copy the value') + as
  return `<div class="lb-xcode"><button type="button" class="lb-xcp" data-act="ex-copy" data-ex="${esc(x.id)}" data-side="${side}" title="${t}" aria-label="${t}">${COPY_SVG}</button><div class="lb-xbody">${inner}</div></div>`
}

/** the text Copy copies: each part's value of that side (JSON pretty-printed, or as YAML) */
export function copyText(x: ExView, side: 'before' | 'after', format?: ExFormat): string {
  const yaml = format === 'yaml' && formatsOf(x)
  return x.parts
    .map((p) => {
      const t = side === 'before' ? p.before : p.after
      if (t === undefined) return ''
      const v = parseJson(t)
      const s = v && v.value !== null && typeof v.value === 'object' ? (yaml ? yamlText(v.value) : JSON.stringify(v.value, null, 2)) : t
      return x.parts.length > 1 && p.label ? `${p.label}:\n${s}` : s
    })
    .filter(Boolean)
    .join('\n\n')
}

/** a copied action: a check for a moment */
export function copied(btn: HTMLElement): void {
  btn.dataset.done = 'true'
  btn.setAttribute('aria-label', 'Copied')
  setTimeout(() => {
    delete btn.dataset.done
    btn.setAttribute('aria-label', btn.title)
  }, 1200)
}

// ---- a section's example (block, column, tab panel) ----------------------------------------------------------------

/** an example's name for a picker or a title: its name, a rename `old → new` */
export function nameOf(x: ExView, docs: boolean): string | undefined {
  if (!docs && x.renamedFrom !== undefined && x.title !== undefined && x.renamedFrom !== x.title)
    return `${x.renamedFrom || 'unnamed'} → ${x.title}`
  return x.title
}

/**
 * The named examples of a section: a dropdown (the lines' dropdown switch: the name shown, "N more", a list of every
 * name opened in the layer above the page; Enter, Space or ↓ opens it, ↑ / ↓ / Enter / Escape in it). A comparison
 * dots the changed ones (the shown one's dot on the button, the others' count beside it); a renamed one reads
 * `old → new`.
 */
function pickerHtml(xs: readonly ExView[], cur: ExView, where: string, d: Pick<ExDraw, 'docs' | 'diffOf'>): string {
  if (xs.length < 2) return ''
  let opts = ''
  const others: ('add' | 'rem' | 'chg')[] = []
  xs.forEach((x, i) => {
    const k = d.docs ? undefined : changeKind(x, d.diffOf)
    const name = esc(nameOf(x, d.docs) ?? `Example ${i + 1}`)
    const on = x === cur
    if (k && !on) others.push(k)
    const tip = d.docs ? name : `${name} · ${esc(k ? changeTitle(x, d.diffOf) : x.status)}`
    opts += `<div role="option" tabindex="-1" class="lb-swo${on ? ' lb-on' : ''}" aria-selected="${on}" title="${tip}" data-i="${i}" data-act="ex-pick" data-key="${esc(where)}" data-ex="${esc(x.id)}"><span class="lb-ck">${on ? '✓' : ''}</span><span class="lb-label">${name}</span>${k ? dot(k) : ''}</div>`
  })
  const i = xs.indexOf(cur)
  const name = esc(nameOf(cur, d.docs) ?? `Example ${i + 1}`)
  const k = d.docs ? undefined : changeKind(cur, d.diffOf)
  const kinds = new Set(others)
  const mk = others.length
    ? `<span class="lb-mk lb-xmk" title="${others.length} other${others.length === 1 ? '' : 's'} changed">${dot(kinds.size === 1 ? others[0]! : 'chg')}${others.length}</span>`
    : ''
  return `<span class="lb-tk-sw lb-swdd lb-xpick" data-key="${esc(where)}"><span class="lb-swdd-b" role="button" tabindex="0" aria-haspopup="listbox" aria-expanded="false" data-act="pop"><span class="lb-sr">Example: </span><span class="lb-label">${name}</span>${k ? dot(k) : ''}<span class="lb-sr">, </span><span class="lb-swn">${xs.length - 1} more</span>${mk}<span class="lb-cv" aria-hidden="true"></span></span><div class="lb-swpop" role="listbox" aria-label="Examples" hidden>${opts}</div></span>`
}

/**
 * JSON | YAML: how an example shows its value (a radio group, ← / → to move), quiet in its header; nothing for an
 * example that is not a JSON value (text, XML, an example in YAML)
 */
export function formatHtml(x: ExView, format: ExFormat | undefined, toggle = true): string {
  if (!toggle || !formatsOf(x)) return ''
  const on = format === 'yaml' ? 'yaml' : 'json'
  const b = (f: ExFormat, t: string) =>
    `<button type="button" role="radio" class="lb-xfm" aria-checked="${on === f}" tabindex="${on === f ? 0 : -1}" data-act="ex-fmt" data-ex="${esc(x.id)}" data-fmt="${f}">${t}</button>`
  return `<span class="lb-xfmt" role="radiogroup" aria-label="Show the value as">${b('json', 'JSON')}${b('yaml', 'YAML')}</span>`
}

/**
 * A section's example on the block surface (the block after a section, the column beside it, the Example tab's
 * panel), laid out as a sidebar item: the `Examples` heading with the one JSON | YAML (`heading`; the tab panel has
 * none, its tab says it: JSON | YAML ends its title row), the title row (`place`, the section's title, with the name of
 * its only example; the `generated` badge, its state and notes), the named examples' dropdown on a row of its own,
 * then the code. No response switch: the block follows the lines' response.
 */
export function sectionCardHtml(
  xs: readonly ExView[],
  cur: ExView | undefined,
  where: string,
  d: ExDraw,
  place: string,
  heading: boolean,
): string {
  const fmt = cur ? formatHtml(cur, d.format, d.toggle) : ''
  const hd = heading ? `<div class="lb-xs-hd lb-xhd"><span>Examples</span>${fmt}</div>` : ''
  if (!cur) return `${hd}<div class="lb-xnone">No example${d.docs ? '' : ' in either version'}.</div>`
  // one example: its name in the title (a rename `old → new`); several: the dropdown names them
  const name = xs.length > 1 ? undefined : nameOf(cur, d.docs)
  const named = xs.length > 1 || name !== undefined
  const words = d.docs
    ? notesHtml(cur, d.diffOf, { docs: true })
    : notesHtml(cur, d.diffOf, { rename: !named }) +
      (heading || cur.status === 'added' || cur.status === 'removed' ? stateHtml(cur, d.diffOf) : '')
  const tail = !heading && fmt ? `<span class="lb-xgap"></span>${fmt}` : ''
  const title = `<span class="lb-xs-t">${esc(place + (name ? ` · ${name}` : ''))}</span>`
  const pick = pickerHtml(xs, cur, where, d)
  const ctl = pick ? `<div class="lb-xs-c lb-xc">${pick}</div>` : ''
  return `${hd}<div class="lb-xs-h lb-xh">${title}${words}${tail}</div>${ctl}${codeHtml(cur, exampleBody(cur, d), d.docs ? 'after' : copySide(cur, d.body), d.format)}`
}

// ---- the sidebar's items ---------------------------------------------------------------------------------------------

export type SideTab = 'before' | 'after' | 'diff'

/** the tab an example of the sidebar shows: the reader's, else Diff when it changed, else After */
function sideTabOf(x: ExView, picked: SideTab | undefined): SideTab {
  const t = picked ?? (hasDiff(x) ? 'diff' : 'after')
  return t === 'before' && x.parts.every((p) => p.before === undefined)
    ? 'diff'
    : t === 'after' && x.parts.every((p) => p.after === undefined)
      ? 'diff'
      : t
}

/**
 * One example in the sidebar: its title row (`title`: the place and the name of its only example, `Request`,
 * `200 OK · cat`; the `generated` badge, its notes, its state word when it is on one side only), its control row when
 * it has one (the named examples' dropdown on the left; a comparison's Before | After | Diff on the right, Diff with a
 * change dot), then its code. Diff is always the inline body (the sidebar is narrow). `uid`: the prefix of its ids.
 */
export function sidebarItemHtml(
  x: ExView,
  title: string,
  tab: SideTab | undefined,
  d: Omit<ExDraw, 'body'>,
  uid: string,
  o: {
    cls?: string
    attrs?: string
    go?: boolean
    /** the section's named examples, `x` the one shown: a dropdown on the control row */
    picker?: { xs: readonly ExView[]; where: string }
    /**
     * one Before | After | Diff for every example (the examples block's control row, `sideHtml`): no tabs of its own,
     * `tab` is that choice
     */
    shared?: boolean
  } = {},
): string {
  const fmt = formatHtml(x, d.format, d.toggle)
  const pick = o.picker ? pickerHtml(o.picker.xs, x, o.picker.where, d) : ''
  const t = o.go
    ? `<button type="button" class="lb-xs-t lb-ex-go" data-act="go-ex" title="Show in the lines">${esc(title)}</button>`
    : `<span class="lb-xs-t">${esc(title)}</span>`
  const tail = fmt ? `<span class="lb-xgap"></span>${fmt}` : ''
  const item = (words: string, tabs: string, body: string) =>
    `<div class="lb-xs-i${o.cls ?? ''}" data-ex="${esc(x.id)}"${o.attrs ?? ''}><div class="lb-xs-h">${t}${words}${tail}</div>${
      pick || tabs ? `<div class="lb-xs-c">${pick}<span class="lb-xgap"></span>${tabs}</div>` : ''
    }${body}</div>`
  if (d.docs)
    return item(notesHtml(x, d.diffOf, { docs: true }), '', codeHtml(x, exampleBody(x, { ...d, body: 'after' }), 'after', d.format))
  if (x.status === 'added' || x.status === 'removed') {
    const body: ExBody = x.status === 'added' ? 'after' : 'before'
    return item(
      notesHtml(x, d.diffOf, { rename: false }) + stateHtml(x, d.diffOf),
      '',
      codeHtml(x, exampleBody(x, { ...d, body }), body, d.format),
    )
  }
  if (!hasDiff(x))
    return item(notesHtml(x, d.diffOf, { rename: false }), '', codeHtml(x, exampleBody(x, { ...d, body: 'after' }), 'after', d.format))
  const on = sideTabOf(x, tab)
  if (o.shared) {
    const body: ExBody = on === 'diff' ? 'inline' : on
    return item(
      notesHtml(x, d.diffOf, { rename: false }),
      '',
      `<div class="lb-xs-p">${codeHtml(x, exampleBody(x, { ...d, body }), on === 'before' ? 'before' : 'after', d.format)}</div>`,
    )
  }
  const id = (s: SideTab) => `${uid}-${x.id.replace(/[^\w-]/g, '_')}-${s}`
  const k = changeKind(x, d.diffOf)
  const tip = esc(k ? changeTitle(x, d.diffOf) : 'What differs')
  const seg = (s: SideTab, text: string) =>
    `<button type="button" role="tab" class="lb-xsg" id="${id(s)}" aria-selected="${on === s}" aria-controls="${id(on)}-p" tabindex="${on === s ? 0 : -1}" data-act="ex-side" data-ex="${esc(x.id)}" data-tab="${s}"${s === 'diff' ? ` title="${tip}"` : ''}>${text}${s === 'diff' && k ? dot(k) : ''}</button>`
  const tabs = `<div class="lb-xseg" role="tablist" aria-label="${esc(title)}: before, after or diff">${seg('before', 'Before')}${seg('after', 'After')}${seg('diff', 'Diff')}</div>`
  const body: ExBody = on === 'diff' ? 'inline' : on
  return item(
    notesHtml(x, d.diffOf, { rename: false }),
    tabs,
    `<div role="tabpanel" id="${id(on)}-p" aria-labelledby="${id(on)}">${codeHtml(x, exampleBody(x, { ...d, body }), on === 'before' ? 'before' : 'after', d.format)}</div>`,
  )
}

/**
 * One Before | After | Diff for every example of a sidebar (a radio group, ← / → to move): what each changed example
 * shows (`on`); an example on one side only shows that side, one that did not change its value
 */
export function sideHtml(on: SideTab): string {
  const b = (s: SideTab, t: string) =>
    `<button type="button" role="radio" class="lb-xsg" aria-checked="${on === s}" tabindex="${on === s ? 0 : -1}" data-act="ex-side" data-tab="${s}">${t}</button>`
  return `<span class="lb-xseg lb-xside" role="radiogroup" aria-label="Show each example">${b('before', 'Before')}${b('after', 'After')}${b('diff', 'Diff')}</span>`
}

/**
 * A sidebar's control row, at the top of its examples (under its heading or tabs): one Before | After | Diff (`side`,
 * a comparison with a changed example shown) and one JSON | YAML (`toggle`, an example shown with a JSON value) for
 * every example; nothing when neither shows
 */
export function exampleBarHtml(xs: readonly ExView[], format: ExFormat, toggle: boolean, side: SideTab | undefined): string {
  const sides = side !== undefined && xs.some(hasDiff) ? sideHtml(side) : ''
  const x = toggle ? xs.find(formatsOf) : undefined
  const fmt = x ? formatHtml(x, format) : ''
  if (!sides && !fmt) return ''
  return `<div class="lb-xs-c lb-xbar" role="group" aria-label="Examples view">${sides}<span class="lb-xgap"></span>${fmt}</div>`
}

/**
 * The arrow keys of a tab list (the sidebar's control, the Schema | Example strip) or a radio group (JSON | YAML): the
 * tab or radio to go to, or undefined
 */
export function tabKey(e: KeyboardEvent, tab: HTMLElement): HTMLElement | undefined {
  const radio = tab.getAttribute('role') === 'radio'
  const list = tab.closest(radio ? '[role="radiogroup"]' : '[role="tablist"]')
  if (!list) return undefined
  const tabs = [...list.querySelectorAll<HTMLElement>(radio ? '[role="radio"]:not([disabled])' : '[role="tab"]:not([disabled])')]
  const i = tabs.indexOf(tab)
  if (i < 0) return undefined
  if (e.key === 'ArrowRight' || (radio && e.key === 'ArrowDown')) return tabs[(i + 1) % tabs.length]
  if (e.key === 'ArrowLeft' || (radio && e.key === 'ArrowUp')) return tabs[(i - 1 + tabs.length) % tabs.length]
  if (e.key === 'Home') return tabs[0]
  if (e.key === 'End') return tabs[tabs.length - 1]
  return undefined
}
