/**
 * Examples panel: the examples of an entry (request and response bodies, message payloads and headers) gathered from its
 * example lines, for a panel beside the lines instead of inside them. Each example says where it belongs (the section
 * it is under), its title, whether it was generated from the schema, and its parts (Headers, Payload, Value, Sent as).
 */
import type { Line, Token } from './model'
import { esc, exampleOpen, hashKey, jsonHtml, prettyJson } from './render'
import { STATUS_RE } from './status'

export interface ExamplePart {
  /** Headers, Payload, Value, Sent as; empty for the example's only value */
  label: string
  /** the value as written (one-line JSON for objects) */
  value: string
  /** the value indented when it is JSON */
  pretty?: string
}

/** what an example belongs to: a request body, a response, a message (AsyncAPI), anything else */
export type ExampleKind = 'request' | 'response' | 'message' | 'other'

export interface ExampleItem {
  /**
   * where the example belongs: the section it is under, as its line reads (`Request body · application/json ·
   * required`, `200 OK`, `Message · Light measured · application/json`); the key of its place
   */
  where: string
  /** what the section is (absent in items given as data: read from `where`) */
  kind?: ExampleKind
  /** the section's title as examples are titled: `Request`, `200 OK`, `Message · Light measured` (no media type, no required) */
  label?: string
  /** a response's status: `200`, `4XX`, `default` */
  status?: string
  /** the media type, when the body has several (each its own examples) */
  media?: string
  /** the example's name and summary, when it has one */
  title?: string
  description?: string
  /** made from the schema: the document has no example */
  generated: boolean
  parts: ExamplePart[]
}

const text = (t: Token[], kind: string) =>
  t
    .filter((x) => x.kind === kind)
    .map((x) => x.text)
    .join(' ')

/** the examples in a list of lines, in order */
export function examplesOf(lines: readonly Line[]): ExampleItem[] {
  const c = new ExampleCollector()
  c.push(lines)
  return c.items
}

/** the examples of lines that arrive in chunks (the worker streams an entry's lines): `items` grows as they come */
export class ExampleCollector {
  private all: ExampleItem[] = []
  private where = ''
  private place: Partial<Place> = {}
  /** the option labels of each option strip (group) seen: an example under a media type's option names it */
  private strips = new Map<number, string[]>()
  private cur: ExampleItem | undefined
  private top = 0
  /** bumped when the items changed */
  version = 0

  /** the examples so far (with a value) */
  get items(): ExampleItem[] {
    return this.all.filter((x) => x.parts.length)
  }

  push(lines: readonly Line[]) {
    for (const l of lines) {
      if (l.kind === 'section') {
        this.where = [l.title, l.subtitle].filter(Boolean).join(' · ')
        this.place = sectionPlace(l.title ?? '', !!l.response)
        this.cur = undefined
        continue
      }
      if (l.kind === 'choices' && l.group !== undefined && l.choices)
        this.strips.set(
          l.group,
          l.choices.map((o) => o.label),
        )
      if (!l.example) {
        this.cur = undefined
        continue
      }
      this.version++
      const label = l.tokens[0]?.kind === 'detailLabel' ? l.tokens[0].text : ''
      const value = text(l.tokens, 'code')
      // a new example: an Example line, or the first example line after other lines
      if (label === 'Example' || !this.cur || l.depth < this.top) {
        const o = l.opts?.[l.opts.length - 1]
        const media = o ? this.strips.get(o[0])?.[o[1]] : undefined
        const cur: ExampleItem = {
          where: this.where,
          ...this.place,
          ...(media && MEDIA_RE.test(media) ? { media } : {}),
          generated: l.tokens.some((t) => t.kind === 'note' && t.text === 'generated'),
          parts: [],
        }
        const title = text(l.tokens, 'text')
        if (title) cur.title = title
        this.top = l.depth
        this.all.push(cur)
        this.cur = cur
        if (value) cur.parts.push(part(label === 'Example' ? '' : label, value))
        continue
      }
      if (l.tokens[0]?.kind === 'description') {
        this.cur.description = [this.cur.description, l.tokens[0].text].filter(Boolean).join(' ')
        continue
      }
      if (value) this.cur.parts.push(part(label, value))
    }
  }
}

/** a media type (`application/json`, `text/event-stream`, any type): an option label that names one */
const MEDIA_RE = /^[\w.+*-]+\/[\w.+*-]+/

/** a section's place as examples name it: what it is, its title (`Request body` → `Request`), a response's status */
type Place = { kind: ExampleKind; label: string; status?: string }
function sectionPlace(title: string, response: boolean): Place {
  if (response) return { kind: 'response', label: title, status: (title.match(STATUS_RE) ?? [title])[0] }
  if (/^request( body)?\b/i.test(title)) return { kind: 'request', label: 'Request' }
  if (/^(message|messages|reply|replies)\b/i.test(title)) return { kind: 'message', label: title }
  return { kind: 'other', label: title }
}

/** what a place says beyond its title: a media type, required / optional, a shape in words (`one of 2`) */
const placeExtra = (p: string) => /^(required|optional)$/i.test(p) || MEDIA_RE.test(p) || /^(one|any|all) of\b/i.test(p)

/**
 * An example's kind, title and status: its own fields, or read from its place (items given as data, from `where`
 * alone: `Request body · application/json · required` → request, `Request`; `201 Created` → response, `201`).
 */
export function placeOf(x: ExampleItem): Place {
  if (x.kind && x.label !== undefined) return { kind: x.kind, label: x.label, ...(x.status !== undefined ? { status: x.status } : {}) }
  const parts = x.where.split(' · ')
  const head = parts[0] ?? ''
  if (STATUS_RE.test(head)) return sectionPlace(head, true)
  if (/^request( body)?$/i.test(head)) return sectionPlace(head, false)
  const kept = parts.filter((p, i) => i === 0 || !placeExtra(p))
  return sectionPlace(kept.join(' · '), false)
}

/** an example's title in a panel: its place's title, and the media type when its body has several (`200 OK · application/xml`) */
export function exampleTitle(x: ExampleItem): string {
  const t = placeOf(x).label || 'Example'
  return x.media ? `${t} · ${x.media}` : t
}

/** the sections of a panel, in this order; a section of other places has no heading */
const SECTION_ORDER: ExampleKind[] = ['request', 'response', 'message', 'other']
const SECTION_HEADING: Record<ExampleKind, string> = { request: 'Request', response: 'Responses', message: 'Messages', other: '' }

export interface ExampleSection<T> {
  kind: ExampleKind
  /** Request, Responses, Messages; empty for other places */
  heading: string
  /** the section's rows and their index in the list */
  rows: { row: T; i: number }[]
}

/** a panel's rows in sections: Request, Responses, Messages, the rest (each in the order of the list) */
export function exampleSections<T>(rows: readonly T[], item: (r: T) => ExampleItem): ExampleSection<T>[] {
  const by = new Map<ExampleKind, ExampleSection<T>>()
  rows.forEach((row, i) => {
    const kind = placeOf(item(row)).kind
    let s = by.get(kind)
    if (!s) by.set(kind, (s = { kind, heading: SECTION_HEADING[kind], rows: [] }))
    s.rows.push({ row, i })
  })
  return SECTION_ORDER.map((k) => by.get(k)).filter((s): s is ExampleSection<T> => !!s)
}

/** the responses that have examples, in order: their status and title */
export function responseChoices(items: readonly ExampleItem[]): { status: string; label: string }[] {
  const out: { status: string; label: string }[] = []
  for (const x of items) {
    const p = placeOf(x)
    if (p.kind !== 'response' || p.status === undefined || out.some((o) => o.status === p.status)) continue
    out.push({ status: p.status, label: p.label })
  }
  return out
}

/**
 * The response a panel shows: the one asked for (none when it has no examples: the panel says so), else the first
 * that has examples. Undefined: none.
 */
export function shownResponse(choices: readonly { status: string }[], wanted: string | undefined): string | undefined {
  if (wanted !== undefined) return choices.some((c) => c.status === wanted) ? wanted : undefined
  return choices[0]?.status
}

/**
 * The Responses section's head: its heading and a selector of the responses that have examples (two or more; each
 * button `data-act="ex-resp"` with `data-status`). `wanted`: the response asked for (one without examples is named,
 * with none selected).
 */
export function responsesHead(
  choices: readonly { status: string; label: string }[],
  shown: string | undefined,
  wanted?: string,
  picker = true,
): string {
  const sel =
    picker && choices.length > 1
      ? `<div class="lb-ex-rs" role="tablist" aria-label="Response">${choices
          .map(
            (c) =>
              `<button type="button" role="tab" class="lb-ex-rb${c.status === shown ? ' lb-on' : ''}" data-act="ex-resp" data-status="${esc(c.status)}" aria-selected="${c.status === shown}" title="${esc(c.label)}">${esc(c.status)}</button>`,
          )
          .join('')}</div>`
      : ''
  const none = wanted !== undefined && wanted !== shown ? `<p class="lb-ex-none">${esc(wanted)}: no examples.</p>` : ''
  return `<div class="lb-ex-sh"><span class="lb-ex-sn">Responses</span>${sel}</div>${none}`
}

/** an example's title line: its title with the generated badge after it, then its own name (a named example) */
export function exampleHeadHtml(x: ExampleItem, o: { go?: boolean; i?: number; status?: string } = {}): string {
  const t = esc(exampleTitle(x))
  const badge = x.generated ? ' <span class="lb-ex-g">generated</span>' : ''
  const st = o.status ?? ''
  const w = o.go
    ? `<div class="lb-ex-w"><button type="button" class="lb-ex-go" data-act="go-ex" data-i="${o.i ?? 0}" title="Show in the lines">${t}</button>${badge}${st}</div>`
    : `<div class="lb-ex-w">${t}${badge}${st}</div>`
  return `${w}${x.title ? `<div class="lb-ex-t">${esc(x.title)}</div>` : ''}${x.description ? `<p class="lb-ex-d">${esc(x.description)}</p>` : ''}`
}

/** an example of a comparison: the same place and title on both sides, or on one only */
export interface ExamplePair {
  where: string
  title?: string
  status: 'added' | 'removed' | 'changed' | 'unchanged'
  before?: ExampleItem
  after?: ExampleItem
}

/** the key that pairs an example with its counterpart: its place, its title, and which of that place and title it is */
function pairKeys(items: readonly ExampleItem[]): string[] {
  const n = new Map<string, number>()
  return items.map((x) => {
    const base = `${x.where}\u0000${x.title ?? ''}`
    const k = n.get(base) ?? 0
    n.set(base, k + 1)
    return `${base}\u0000${k}`
  })
}

const sameParts = (a: ExampleItem, b: ExampleItem) =>
  a.parts.length === b.parts.length && a.parts.every((p, i) => p.label === b.parts[i]!.label && p.value === b.parts[i]!.value)

/**
 * Both sides' examples paired by place and title, in the after side's order (what only the before side has comes
 * after the example that precedes it there): only after → added, only before → removed, different values → changed.
 */
export function pairExamples(before: readonly ExampleItem[], after: readonly ExampleItem[]): ExamplePair[] {
  const bk = pairKeys(before)
  const ak = pairKeys(after)
  const byKey = new Map(bk.map((k, i) => [k, before[i]!]))
  const inAfter = new Set(ak)
  const out: ExamplePair[] = []
  const removedAfter = new Map<number, ExamplePair[]>()
  // a removed example goes after the last example before it that the after side has (or first)
  let anchor = -1
  bk.forEach((k, i) => {
    if (inAfter.has(k)) {
      anchor = ak.indexOf(k)
      return
    }
    const b = before[i]!
    const list = removedAfter.get(anchor) ?? []
    list.push({ where: b.where, ...(b.title ? { title: b.title } : {}), status: 'removed', before: b })
    removedAfter.set(anchor, list)
  })
  out.push(...(removedAfter.get(-1) ?? []))
  ak.forEach((k, i) => {
    const a = after[i]!
    const b = byKey.get(k)
    const status = !b ? 'added' : sameParts(a, b) ? 'unchanged' : 'changed'
    out.push({ where: a.where, ...(a.title ? { title: a.title } : {}), status, ...(b ? { before: b } : {}), after: a })
    out.push(...(removedAfter.get(i) ?? []))
  })
  return out
}

function part(label: string, value: string): ExamplePart {
  const pretty = prettyJson(value, true)
  return pretty && pretty !== value ? { label, value, pretty } : { label, value }
}

/** a value long enough to collapse: JSON, more than one line, or longer than a short value */
export const foldable = (p: ExamplePart): boolean => !!p.pretty || p.value.includes('\n') || p.value.length > 80

/** how a panel draws its parts: the reader's choices (see exampleOpen), the default, the ids' prefix, the action's name */
export interface PartsState {
  more: ReadonlySet<string>
  /** pretty unless the reader collapsed it (the style's examplesExpanded) */
  expanded: boolean
  uid: string
  act: string
}

/**
 * One part of an example in a panel: its label, Show pretty / Collapse (a value that can collapse), Copy (always the
 * pretty value) and the value: one line cut with an ellipsis, or indented and coloured (JSON) or as written.
 */
export function ExamplePartView(p: ExamplePart, key: string, attrs: string, st: PartsState, idSuffix = ''): string {
  const fold = foldable(p)
  const open = !fold || exampleOpen(st.more, key, st.expanded)
  const id = `${st.uid}-e${hashKey(key)}${idSuffix}`
  const tg = fold
    ? `<button type="button" class="lb-ex-tg" data-act="${esc(st.act)}" data-key="${esc(key)}"${attrs} aria-expanded="${open}" aria-controls="${esc(id)}">${open ? 'Collapse' : 'Show pretty'}</button>`
    : ''
  const value = open ? (p.pretty ? jsonHtml(p.pretty) : esc(p.value)) : esc(p.value.trim())
  return `<div class="lb-ex-p"><div class="lb-ex-ph">${p.label ? `<span class="lb-ex-l">${esc(p.label)}</span>` : ''}${tg}<button type="button" class="lb-ex-cp" data-act="copy-ex"${attrs}>Copy</button></div><pre class="lb-ex-v${open ? '' : ' lb-ex-v1'}" id="${esc(id)}"><code>${value}</code></pre></div>`
}

/**
 * The panel's HTML: the examples in sections (Request, Responses, Messages), the Responses section with the examples
 * of one response and a selector of the responses that have examples (`data-act="ex-resp"`); each value has a Copy
 * button (data-act="copy-ex", data-i, data-p) and, when it can collapse, Show pretty (data-act="pretty-ex").
 * `response`: the response asked for (the lines' chosen one, or the reader's pick in the panel).
 */
export function ExamplesPanel(
  items: ExampleItem[],
  st: PartsState = { more: new Set(), expanded: false, uid: 'lb', act: 'pretty-ex' },
  response?: string,
): string {
  if (!items.length)
    return `<aside class="lb-ex" aria-label="Examples"><div class="lb-ex-h">Examples</div><p class="lb-ex-none">No examples.</p></aside>`
  const choices = responseChoices(items)
  const shown = shownResponse(choices, response)
  const body = exampleSections(items, (x) => x)
    .map((sec) => {
      const head =
        sec.kind === 'response'
          ? responsesHead(choices, shown, response)
          : sec.heading
            ? `<div class="lb-ex-sh"><span class="lb-ex-sn">${esc(sec.heading)}</span></div>`
            : ''
      const rows = sec.rows
        .filter(({ row }) => sec.kind !== 'response' || placeOf(row).status === shown)
        .map(({ row: x, i }) => {
          const parts = x.parts.map((p, k) => ExamplePartView(p, `ex:${i}:${k}`, ` data-i="${i}" data-p="${k}"`, st)).join('')
          return `<section class="lb-ex-i">${exampleHeadHtml(x)}${parts}</section>`
        })
        .join('')
      return `<div class="lb-ex-sec" data-sec="${sec.kind}">${head}${rows}</div>`
    })
    .join('')
  return `<aside class="lb-ex" aria-label="Examples"><div class="lb-ex-h">Examples</div>${body}</aside>`
}
