/**
 * The example renderer: one example drawn the same way in every host — the block after a section, the column beside
 * it, the Example tab's panel (src/lines/view.ts), the sidebar (the view's panel, `createExamples`). Documentation:
 * the value pretty-printed. A comparison: the value diff (src/core/value-diff.ts) in one of two bodies, which follow
 * the lines' layout: inline (one column, `old → new` on a row, − / + rows) or side by side (before | after, a row per
 * row, the side without it hatched). Unchanged runs fold. Colours: add / remove / change only, never a severity.
 */
import { foldRows, type JsonDiffRow, parseJson, plainRows, plainTextRows, type Seg, type ValueDiff } from '../core/value-rows'
import type { ExampleItem, ExamplePair } from './examples'
import { esc } from './render'

/** one value of an example (its only one, or Headers / Payload / Value / Sent as), on each side it has */
export interface ExPart {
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
  parts: ExPart[]
}

/** a value diff of a part: known, being computed, or none (one side, documentation) */
export type DiffOf = (p: ExPart) => ValueDiff | 'pending' | undefined

/** the body of a comparison follows the lines: inline or side by side; `before` / `after`: one version pretty */
export type ExBody = 'inline' | 'sbs' | 'before' | 'after'

export interface ExDraw {
  docs: boolean
  body: ExBody
  /** every unchanged row shown (no folds) */
  showUnchanged: boolean
  /** a fold opened by the reader (`<example id>:<fold id>`) */
  open: ReadonlySet<string>
  diffOf: DiffOf
}

/** unchanged rows kept next to a change */
const CONTEXT = 3

/** an example of documentation */
export function docsView(x: ExampleItem, id: string): ExView {
  return {
    id,
    where: x.where,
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
  return {
    id,
    where: p.where,
    ...(p.title ? { title: p.title } : {}),
    ...(p.renamedFrom !== undefined ? { renamedFrom: p.renamedFrom } : {}),
    status: p.status,
    ...(generated ? { generated } : {}),
    parts,
  }
}

/** a part that differs between its sides (a value diff to ask for) */
export const comparable = (p: ExPart): p is ExPart & { before: string; after: string } =>
  p.before !== undefined && p.after !== undefined && p.before !== p.after

// ---- rows ------------------------------------------------------------------------------------------------------------

/** a value's rows: pretty JSON, or its lines as written */
function valueRows(text: string, side: JsonDiffRow['side'], mark?: 'add' | 'remove'): { rows: JsonDiffRow[]; json: boolean } {
  const v = parseJson(text)
  return v ? { rows: plainRows(v.value, side, mark), json: true } : { rows: plainTextRows(text, side, mark), json: false }
}

/** syntax classes of a JSON scalar or punctuation text */
function val(text: string, json: boolean): string {
  if (!json) return esc(text)
  if (text === '{' || text === '}' || text === '[' || text === ']' || text === '{}' || text === '[]')
    return `<span class="lb-xj-p">${esc(text)}</span>`
  if (text[0] === '"') return `<span class="lb-xj-s">${esc(text)}</span>`
  if (text === 'true' || text === 'false' || text === 'null') return `<span class="lb-xj-l">${text}</span>`
  return `<span class="lb-xj-n">${esc(text)}</span>`
}
const segs = (s: Seg[], cls: string) => s.map((x) => (x.x ? `<span class="${cls}">${esc(x.t)}</span>` : esc(x.t))).join('')
const ind = (r: JsonDiffRow) => '  '.repeat(r.depth)
const key = (r: JsonDiffRow) => (r.key ? `<span class="lb-xj-k">${esc(r.key)}</span>` : '')
const comma = (r: JsonDiffRow, side: 0 | 1, json: boolean) => (json && r.comma[side] ? '<span class="lb-xj-p">,</span>' : '')

/** a row's code on one side; `tok`: the value marked as the old or the new one */
function code(r: JsonDiffRow, side: 0 | 1, json: boolean, tok?: 'was' | 'now'): string {
  let v = r.words
    ? segs(side === 0 ? r.words.b : r.words.a, side === 0 ? 'lb-xd-wr' : 'lb-xd-wa')
    : val(side === 0 && r.was !== undefined ? r.was : r.text, json)
  if (tok) v = `<span class="lb-xd-${tok}${r.words ? ' lb-xd-soft' : ''}">${v}</span>`
  return ind(r) + '<span class="lb-xd-t">' + key(r) + v + comma(r, side, json) + '</span>'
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
export function sbsBody(rows: readonly JsonDiffRow[], json: boolean, exId: string, d: Pick<ExDraw, 'showUnchanged' | 'open'>): string {
  const cell = (r: JsonDiffRow | undefined, s: 0 | 1) => {
    const right = s === 1 ? ' lb-xd-cr' : ''
    if (!r || r.side === (s === 0 ? 'after' : 'before')) return `<div class="lb-xd-c${right} lb-xd-hatch" aria-hidden="true"></div>`
    const own = s === 0 ? 'remove' : 'add'
    const cls = r.mark === own ? (s === 0 ? ' lb-xd-rem' : ' lb-xd-add') : r.mark === 'replace' ? ' lb-xd-chg' : ''
    const sign = r.mark === own ? (s === 0 ? '−' : '+') : r.mark === 'replace' ? '~' : ''
    return `<div class="lb-xd-c${right}${cls}"><span class="lb-xd-s" aria-hidden="true">${sign}</span><span class="lb-xd-code">${code(r, s, json, r.mark === 'replace' ? (s === 0 ? 'was' : 'now') : undefined)}${s === 1 ? moved(r) : ''}</span></div>`
  }
  const list = foldRows(rows, CONTEXT, (id) => d.open.has(exId + ':' + id), d.showUnchanged)
  let h = '<div class="lb-xd lb-xd-sbs" role="table" aria-label="Before and after">'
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
export function inlineBody(rows: readonly JsonDiffRow[], json: boolean, exId: string, d: Pick<ExDraw, 'showUnchanged' | 'open'>): string {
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
      const was = r.words ? segs(r.words.b, 'lb-xd-wr') : val(r.was ?? '', json)
      const now = r.words ? segs(r.words.a, 'lb-xd-wa') : val(r.text, json)
      const body = r.words
        ? `${ind(r)}${key(r)}<span class="lb-xd-now lb-xd-soft">${now}</span>${comma(r, 1, json)}`
        : `${ind(r)}${key(r)}<span class="lb-xd-was">${was}</span><span class="lb-xd-arr" aria-hidden="true"> → </span><span class="lb-xd-now">${now}</span>${comma(r, 1, json)}`
      h += line(' lb-xd-chg', '~', body + moved(r))
      if (r.words)
        h += line(
          ' lb-xd-chg lb-xd-wasline',
          '',
          `${ind(r)}<span class="lb-xd-wasl">was</span> <span class="lb-xd-was lb-xd-soft">${was}</span>`,
        )
    } else if (r.side === 'before') h += line(r.mark ? ' lb-xd-rem' : '', r.mark ? '−' : '', code(r, 0, json))
    else if (r.side === 'after' && r.mark) h += line(' lb-xd-add', '+', code(r, 1, json))
    else h += line('', '', code(r, 1, json) + moved(r))
  }
  return h + '</div>'
}

/** one version pretty-printed, no marks (documentation; the sidebar's Before / After) */
export function prettyBody(text: string): string {
  const { rows, json } = valueRows(text, 'both')
  return `<div class="lb-xd lb-xd-u lb-xd-pre">${rows.map((r) => `<div class="lb-xd-l"><span class="lb-xd-code">${code(r, 1, json)}</span></div>`).join('')}</div>`
}

/** one part of an example as the body shows it */
function partBody(x: ExView, p: ExPart, i: number, d: ExDraw): string {
  const id = `${x.id}:${i}`
  if (d.docs || d.body === 'after' || d.body === 'before') {
    const t = d.body === 'before' ? p.before : (p.after ?? p.before)
    return t === undefined ? '' : prettyBody(t)
  }
  const draw = (rows: JsonDiffRow[], json: boolean) => (d.body === 'sbs' ? sbsBody(rows, json, id, d) : inlineBody(rows, json, id, d))
  if (p.after === undefined && p.before !== undefined) {
    const r = valueRows(p.before, 'before', 'remove')
    return draw(r.rows, r.json)
  }
  if (p.before === undefined && p.after !== undefined) {
    const r = valueRows(p.after, 'after', 'add')
    return draw(r.rows, r.json)
  }
  const diff = comparable(p) ? d.diffOf(p) : undefined
  if (diff && diff !== 'pending' && diff.kind === 'diff') return draw(diff.rows, diff.format === 'json')
  if (diff && diff !== 'pending' && diff.kind === 'skip') {
    // not compared (too large): the two values whole
    const b = valueRows(p.before!, 'before', 'remove')
    const a = valueRows(p.after!, 'after', 'add')
    return draw([...b.rows, ...a.rows], b.json && a.json)
  }
  // the same, formatting only, or being compared: the after value
  const r = valueRows(p.after!, 'both')
  return draw(r.rows, r.json)
}

/** the body of an example: each part (with its label when there are several) */
export function exampleBody(x: ExView, d: ExDraw): string {
  const parts = x.parts.filter((p) =>
    d.docs || d.body === 'after' ? p.after !== undefined : d.body === 'before' ? p.before !== undefined : true,
  )
  // one value: no label (a named example's `Value` is its value)
  if (parts.length === 1) return partBody(x, parts[0]!, x.parts.indexOf(parts[0]!), d)
  return parts
    .map(
      (p) =>
        `<div class="lb-xpart">${p.label ? `<div class="lb-xpart-l">${esc(p.label)}</div>` : ''}${partBody(x, p, x.parts.indexOf(p), d)}</div>`,
    )
    .join('')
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
export const hasDiff = (x: ExView): boolean => x.status === 'changed'

/** the colour of a change: only additions, only removals, else a change (no severity) */
export function changeKind(x: ExView, diffOf: DiffOf): 'add' | 'rem' | 'chg' | undefined {
  if (x.status === 'unchanged') return undefined
  if (x.status === 'added') return 'add'
  if (x.status === 'removed') return 'rem'
  const c = changeCounts(x, diffOf)
  if (!c) return 'chg'
  return c.replace || c.move || (c.add && c.remove) ? 'chg' : c.add ? 'add' : c.remove ? 'rem' : 'chg'
}

/** the change, in words (a dot's tooltip) */
export function changeTitle(x: ExView, diffOf: DiffOf): string {
  const c = changeCounts(x, diffOf)
  if (!c) return 'Changed'
  const t = [c.replace && `${c.replace} changed`, c.add && `${c.add} added`, c.remove && `${c.remove} removed`, c.move && `${c.move} moved`]
    .filter(Boolean)
    .join(', ')
  return t ? `Changed: ${t}` : c.formatting ? 'Formatting only' : 'Changed'
}

/** a change dot (add / remove / change colour) */
export const dot = (k: 'add' | 'rem' | 'chg') => `<span class="lb-xdot lb-xdot-${k}" aria-hidden="true"></span>`

/** what the code cannot say, in quiet words: generated, renamed, formatting only, compared as text */
export function notesHtml(x: ExView, diffOf: DiffOf, o: { rename?: boolean; docs?: boolean } = {}): string {
  const n: string[] = []
  const w = (t: string, title = '') => `<span class="lb-xw"${title ? ` title="${esc(title)}"` : ''}>${esc(t)}</span>`
  if (o.docs) return x.generated ? w('generated', 'Made from the schema: the document has no example') : ''
  if (x.generated === 'both') n.push(w('generated', "Both sides are made from the schema: the change follows the schema's"))
  if (x.generated === 'now-generated')
    n.push(w('now generated', 'The document no longer has an example: the after side is made from the schema'))
  if (x.generated === 'now-written')
    n.push(w('now documented', 'The before side was made from the schema; the document now has an example'))
  if (o.rename !== false && x.renamedFrom !== undefined) n.push(w(`renamed from ${x.renamedFrom || 'unnamed'}`))
  for (const p of x.parts) {
    const d = comparable(p) ? diffOf(p) : undefined
    if (!d || d === 'pending') continue
    if (d.kind === 'same' && d.formatting) n.push(w('formatting only', 'The texts differ but the values are equal'))
    else if (d.kind === 'diff' && d.note === 'media') n.push(w(`media type ${p.media?.[0]} → ${p.media?.[1]}: compared as text`))
    else if (d.kind === 'diff' && d.note === 'text') n.push(w('compared line by line'))
    else if (d.kind === 'diff' && d.approximate) n.push(w('matched by position', 'A long list: its items are paired by position'))
    else if (d.kind === 'skip') n.push(w('not compared: too large'))
  }
  return [...new Set(n)].join('')
}

/** an example's state in a header: a dot (changed), a word (added / removed), nothing (unchanged) */
export function stateHtml(x: ExView, diffOf: DiffOf): string {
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
export const copySide = (x: ExView, body: ExBody): 'before' | 'after' =>
  body === 'before' || x.parts.every((p) => p.after === undefined) ? 'before' : 'after'

/** the code on its surface, a hover / focus Copy in its top-right corner */
export function codeHtml(x: ExView, inner: string, side: 'before' | 'after'): string {
  const t = side === 'before' ? 'Copy the before value' : 'Copy the value'
  return `<div class="lb-xcode"><button type="button" class="lb-xcp" data-act="ex-copy" data-ex="${esc(x.id)}" data-side="${side}" title="${t}" aria-label="${t}">${COPY_SVG}</button><div class="lb-xbody">${inner}</div></div>`
}

/** the text Copy copies: each part's value of that side (JSON pretty-printed) */
export function copyText(x: ExView, side: 'before' | 'after'): string {
  return x.parts
    .map((p) => {
      const t = side === 'before' ? p.before : p.after
      if (t === undefined) return ''
      const v = parseJson(t)
      const s = v && v.value !== null && typeof v.value === 'object' ? JSON.stringify(v.value, null, 2) : t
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

/** the named examples of a section: a small picker; a comparison dots the changed ones */
function pickerHtml(xs: readonly ExView[], cur: ExView, where: string, d: ExDraw): string {
  if (xs.length < 2) return ''
  let h = `<div class="lb-xpicks"><span class="lb-xpick" role="group" aria-label="Examples">`
  xs.forEach((x, i) => {
    const k = d.docs ? undefined : changeKind(x, d.diffOf)
    const name = nameOf(x, d.docs) ?? `Example ${i + 1}`
    h += `<button type="button" class="lb-xpk" aria-pressed="${x === cur}" data-act="ex-pick" data-key="${esc(where)}" data-ex="${esc(x.id)}"${d.docs ? '' : ` title="${x.status}"`}>${esc(name)}${k ? dot(k) : ''}</button>`
  })
  return h + '</span></div>'
}

/**
 * A section's example on the block surface: a header (`EXAMPLE` unless a tab says it, the state, the notes), the
 * named examples' picker, the code. `label`: the header's label; false: no header label (the tab panel).
 */
export function sectionCardHtml(xs: readonly ExView[], cur: ExView | undefined, where: string, d: ExDraw, label: boolean): string {
  const t = label ? '<span class="lb-xh-t">Example</span>' : ''
  if (!cur) return `${t ? `<div class="lb-xh">${t}</div>` : ''}<div class="lb-xnone">No example${d.docs ? '' : ' in either version'}.</div>`
  const words = d.docs
    ? notesHtml(cur, d.diffOf, { docs: true })
    : (label || cur.status === 'added' || cur.status === 'removed' ? stateHtml(cur, d.diffOf) : '') + notesHtml(cur, d.diffOf)
  const head = t || words ? `<div class="lb-xh">${t}${words}</div>` : ''
  return `${head}${pickerHtml(xs, cur, where, d)}${codeHtml(cur, exampleBody(cur, d), d.docs ? 'after' : copySide(cur, d.body))}`
}

// ---- the sidebar's items ---------------------------------------------------------------------------------------------

export type SideTab = 'before' | 'after' | 'diff'

/** the tab an example of the sidebar shows: the reader's, else Diff when it changed, else After */
export function sideTabOf(x: ExView, picked: SideTab | undefined): SideTab {
  const t = picked ?? (hasDiff(x) ? 'diff' : 'after')
  return t === 'before' && x.parts.every((p) => p.before === undefined)
    ? 'diff'
    : t === 'after' && x.parts.every((p) => p.after === undefined)
      ? 'diff'
      : t
}

/**
 * One example in the sidebar: one header row (its title; a comparison: a Before | After | Diff control with a change
 * dot when it changed, a word when it is on one side only) and its code. Diff is always the inline body (the sidebar
 * is narrow). `title`: the place and name (`Request`, `200 OK · cat`); `uid`: the prefix of its ids.
 */
export function sidebarItemHtml(
  x: ExView,
  title: string,
  tab: SideTab | undefined,
  d: Omit<ExDraw, 'body'>,
  uid: string,
  o: { cls?: string; attrs?: string; go?: boolean } = {},
): string {
  const head = o.go
    ? `<button type="button" class="lb-xs-t lb-ex-go" data-act="go-ex" title="Show in the lines">${esc(title)}</button>`
    : `<span class="lb-xs-t">${esc(title)}</span>`
  const item = (h: string, body: string) =>
    `<div class="lb-xs-i${o.cls ?? ''}" data-ex="${esc(x.id)}"${o.attrs ?? ''}><div class="lb-xs-h">${h}</div>${body}</div>`
  if (d.docs) return item(head + notesHtml(x, d.diffOf, { docs: true }), codeHtml(x, exampleBody(x, { ...d, body: 'after' }), 'after'))
  if (x.status === 'added' || x.status === 'removed') {
    const body: ExBody = x.status === 'added' ? 'after' : 'before'
    return item(
      head + stateHtml(x, d.diffOf) + notesHtml(x, d.diffOf, { rename: false }),
      codeHtml(x, exampleBody(x, { ...d, body }), body),
    )
  }
  if (!hasDiff(x))
    return item(head + notesHtml(x, d.diffOf, { rename: false }), codeHtml(x, exampleBody(x, { ...d, body: 'after' }), 'after'))
  const on = sideTabOf(x, tab)
  const id = (t: SideTab) => `${uid}-${x.id.replace(/[^\w-]/g, '_')}-${t}`
  const k = changeKind(x, d.diffOf)
  const tip = esc(changeTitle(x, d.diffOf))
  const seg = (t: SideTab, text: string) =>
    `<button type="button" role="tab" class="lb-xsg" id="${id(t)}" aria-selected="${on === t}" aria-controls="${id(on)}-p" tabindex="${on === t ? 0 : -1}" data-act="ex-side" data-ex="${esc(x.id)}" data-tab="${t}"${t === 'diff' ? ` title="${tip}"` : ''}>${text}${t === 'diff' && k ? dot(k) : ''}</button>`
  const tabs = `<div class="lb-xseg" role="tablist" aria-label="${esc(title)}: before, after or diff">${seg('before', 'Before')}${seg('after', 'After')}${seg('diff', 'Diff')}</div>`
  const body: ExBody = on === 'diff' ? 'inline' : on
  return item(
    `${head}${notesHtml(x, d.diffOf, { rename: false })}<span class="lb-xgap"></span>${tabs}`,
    `<div role="tabpanel" id="${id(on)}-p" aria-labelledby="${id(on)}">${codeHtml(x, exampleBody(x, { ...d, body }), on === 'before' ? 'before' : 'after')}</div>`,
  )
}

/** the arrow keys of a tab list (the sidebar's control, the Schema | Example strip): the tab to go to, or undefined */
export function tabKey(e: KeyboardEvent, tab: HTMLElement): HTMLElement | undefined {
  const list = tab.closest('[role="tablist"]')
  if (!list) return undefined
  const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]:not([disabled])')]
  const i = tabs.indexOf(tab)
  if (i < 0) return undefined
  if (e.key === 'ArrowRight') return tabs[(i + 1) % tabs.length]
  if (e.key === 'ArrowLeft') return tabs[(i - 1 + tabs.length) % tabs.length]
  if (e.key === 'Home') return tabs[0]
  if (e.key === 'End') return tabs[tabs.length - 1]
  return undefined
}
