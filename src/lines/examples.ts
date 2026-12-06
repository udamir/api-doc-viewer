/**
 * Examples panel: the examples of an entry (request and response bodies, message payloads and headers) gathered from its
 * example lines, for a panel beside the lines instead of inside them. Each example says where it belongs (the section
 * it is under), its title, whether it was generated from the schema, and its parts (Headers, Payload, Value, Sent as).
 */
import type { Line, Severity, Token } from './model'
import { worse } from './passes'
import { esc, hashKey, jsonHtml, prettyJson } from './render'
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
  /**
   * collected from a comparison's lines: the side the item is (each example is collected once per side it is on; see
   * `exampleSides`); absent in documentation
   */
  side?: 'before' | 'after'
  /** collected from a comparison's lines: the same number on both sides' items of one example (the lines paired them) */
  pair?: number
  /**
   * collected from a comparison's lines: the change type of the example's changed lines (the worst; the lines' own
   * mark, from the diff on the example's pointer), as the lines' gutter shows it
   */
  severity?: Severity
}

const text = (t: Token[], kind: string) =>
  t
    .filter((x) => x.kind === kind)
    .map((x) => x.text)
    .join(' ')

/** the examples in a list of lines, in order (a comparison's lines: both sides, see `exampleSides`) */
export function examplesOf(lines: readonly Line[]): ExampleItem[] {
  const c = new ExampleCollector()
  c.push(lines)
  return c.items
}

/** a line as one side of a comparison has it: undefined when it is not on that side; its tokens of that side, unmarked */
function sideLine(l: Line, side: 'before' | 'after'): Line | undefined {
  if (l.kind === 'section') return l
  const act = l.change.action
  if ((act === 'add' && side === 'before') || (act === 'remove' && side === 'after')) return undefined
  if (!l.tokens.some((t) => t.mark)) return l
  const other = side === 'before' ? 'add' : 'remove'
  return { ...l, tokens: l.tokens.filter((t) => t.mark !== other).map((t) => (t.mark ? { kind: t.kind, text: t.text } : t)) }
}

/**
 * The examples of lines that arrive in chunks (the worker streams an entry's lines): `items` grows as they come. A
 * comparison's lines (a change or a mark seen) give each example once per side it is on, tagged with its side, the
 * after side's first; documentation lines give their examples untagged.
 */
export class ExampleCollector {
  private after = new SideCollector()
  private before = new SideCollector()
  private diff = false
  private pairs = 0
  /** bumped when the items changed */
  version = 0

  /** the examples so far (with a value) */
  get items(): ExampleItem[] {
    if (!this.diff) return this.after.items
    return [
      ...this.after.items.map((x) => ({ ...x, side: 'after' as const })),
      ...this.before.items.map((x) => ({ ...x, side: 'before' as const })),
    ]
  }

  push(lines: readonly Line[]) {
    for (const l of lines) {
      if (!this.diff && (l.change.action !== 'same' || l.tokens.some((t) => t.mark))) this.diff = true
      const a = sideLine(l, 'after')
      const b = sideLine(l, 'before')
      const ra = a ? this.after.line(a) : false
      const rb = b ? this.before.line(b) : false
      if (ra || rb) this.version++
      // one line starts the example on both sides: the lines paired its sides
      if (ra === 'new' && rb === 'new') {
        this.after.last!.pair = this.pairs
        this.before.last!.pair = this.pairs++
      }
    }
  }
}

/** the examples of one side's lines */
class SideCollector {
  private all: ExampleItem[] = []
  private where = ''
  private place: Partial<Place> = {}
  /** the option labels of each option strip (group) seen: an example under a media type's option names it */
  private strips = new Map<number, string[]>()
  private cur: ExampleItem | undefined
  private top = 0
  /** the option strips of named examples (an example line that is a switch of their names), by group */
  private exStrips = new Set<number>()
  /** the named example (`group:index`) the current example is */
  private curOpt: string | undefined

  get items(): ExampleItem[] {
    return this.all.filter((x) => x.parts.length)
  }

  get last(): ExampleItem | undefined {
    return this.all[this.all.length - 1]
  }

  /** one line: `new` when it starts an example, `part` when it adds to one, false when it is no example's */
  line(l: Line): 'new' | 'part' | false {
    if (l.kind === 'section') {
      this.where = [l.title, l.subtitle].filter(Boolean).join(' · ')
      this.place = sectionPlace(l.title ?? '', !!l.response)
      this.cur = undefined
      return false
    }
    if (l.kind === 'choices' && l.group !== undefined && l.choices)
      this.strips.set(
        l.group,
        l.choices.map((o) => o.label),
      )
    if (!l.example || l.kind === 'choices') {
      if (l.example && l.group !== undefined) this.exStrips.add(l.group)
      else this.cur = undefined
      return false
    }
    const label = l.tokens[0]?.kind === 'detailLabel' ? l.tokens[0].text : ''
    const value = text(l.tokens, 'code')
    // a named example of a switch of names: its option (a new one starts a new example, titled by its name)
    const opt = l.opts?.find((o) => this.exStrips.has(o[0]))
    const optKey = opt ? `${opt[0]}:${opt[1]}` : undefined
    // a new example: an Example line, a named example of a switch, or the first example line after other lines
    if (label === 'Example' || (optKey !== undefined && optKey !== this.curOpt) || !this.cur || l.depth < this.top) {
      this.curOpt = optKey
      // the media type of its body: the option of a media types' switch it is under
      const media = l.opts?.map((o) => this.strips.get(o[0])?.[o[1]]).find((m) => m !== undefined && MEDIA_RE.test(m))
      const name = opt ? this.strips.get(opt[0])?.[opt[1]] : undefined
      const cur: ExampleItem = {
        where: this.where,
        ...this.place,
        ...(media && MEDIA_RE.test(media) ? { media } : {}),
        generated: l.tokens.some((t) => t.kind === 'note' && t.text === 'generated'),
        parts: [],
      }
      const title = name ?? text(l.tokens, 'text')
      if (title) cur.title = title
      this.top = l.depth
      this.all.push(cur)
      this.cur = cur
      if (value) cur.parts.push(part(label === 'Example' ? '' : label, value))
      this.mark(l)
      return 'new'
    }
    this.mark(l)
    if (l.tokens[0]?.kind === 'description') {
      this.cur.description = [this.cur.description, l.tokens[0].text].filter(Boolean).join(' ')
      return 'part'
    }
    if (value) this.cur.parts.push(part(label, value))
    return 'part'
  }

  /** the change type of a changed line of the current example */
  private mark(l: Line) {
    const cur = this.cur
    if (!cur || l.change.action === 'same' || !l.change.severity) return
    const s = worse(cur.severity, l.change.severity)
    if (s) cur.severity = s
  }
}

/**
 * Both sides of collected examples: a comparison's items split by their side (each without its tag); documentation
 * items (untagged) are both sides. `diff`: the items came from a comparison.
 */
export function exampleSides(items: readonly ExampleItem[]): { before: ExampleItem[]; after: ExampleItem[]; diff: boolean } {
  if (!items.some((x) => x.side)) return { before: [...items], after: [...items], diff: false }
  const strip = ({ side: _s, ...x }: ExampleItem): ExampleItem => x
  return {
    before: items.filter((x) => x.side === 'before').map(strip),
    after: items.filter((x) => x.side === 'after').map(strip),
    diff: true,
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
  /** as a whole: only after, only before, different values, the same values (a rename alone keeps `unchanged`) */
  status: 'added' | 'removed' | 'changed' | 'unchanged'
  before?: ExampleItem
  after?: ExampleItem
  /** paired across names (a named example renamed, `example` moved to `examples`): the before side's title */
  renamedFrom?: string
  /** one side generated from the schema, the other written in the document: `added` the after side is written now */
  documented?: 'added' | 'removed'
  /** both sides generated: the change follows the schema's (already counted there) */
  generated?: true
}

/** where an example is, for pairing: what its section is, a response's status (or the title), its media type */
function placeKey(x: ExampleItem): string {
  const p = placeOf(x)
  return `${p.kind}\u0000${p.status ?? p.label}\u0000${x.media ?? ''}`
}

const sameParts = (a: ExampleItem, b: ExampleItem) =>
  a.parts.length === b.parts.length && a.parts.every((p, i) => p.label === b.parts[i]!.label && sameValue(p.value, b.parts[i]!.value))

/** two values the same: as written, or as JSON (key order and spacing aside) */
function sameValue(a: string, b: string): boolean {
  if (a === b) return true
  try {
    return canon(JSON.parse(a)) === canon(JSON.parse(b))
  } catch {
    return false
  }
}
const canon = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .map((k) => JSON.stringify(k) + ':' + canon((v as Record<string, unknown>)[k]))
          .join(',')}}`
      : JSON.stringify(v)

/**
 * Both sides' examples paired, in the after side's order (what only the before side has comes after the example that
 * precedes it there). By place (the section's kind, a response's status, the media type), then title (the example's
 * name), then position among the same title; then, among what is left in a place, equal values (a renamed example)
 * and, when exactly one is left on each side, those two (renamed and edited, `example` moved to `examples`). A
 * generated example pairs like a written one (`documented` says which way it went; `generated` when both are).
 */
export function pairExamples(before: readonly ExampleItem[], after: readonly ExampleItem[]): ExamplePair[] {
  const bOf = new Map<number, number>() // after index → before index
  const usedB = new Set<number>()
  // 0: the sides of one example in a comparison's lines
  const byPair = new Map<number, number>()
  before.forEach((x, i) => {
    if (x.pair !== undefined) byPair.set(x.pair, i)
  })
  after.forEach((x, j) => {
    const i = x.pair !== undefined ? byPair.get(x.pair) : undefined
    if (i === undefined) return
    bOf.set(j, i)
    usedB.add(i)
  })
  // 1: place, title, n-th of that title
  const nth = (xs: readonly ExampleItem[]) => {
    const n = new Map<string, number>()
    return xs.map((x) => {
      const base = `${placeKey(x)}\u0000${x.title ?? ''}`
      const k = n.get(base) ?? 0
      n.set(base, k + 1)
      return `${base}\u0000${k}`
    })
  }
  const bk = nth(before)
  const ak = nth(after)
  const byKey = new Map(bk.map((k, i) => [k, i]))
  ak.forEach((k, j) => {
    const i = byKey.get(k)
    if (i !== undefined && !bOf.has(j) && !usedB.has(i)) {
      bOf.set(j, i)
      usedB.add(i)
    }
  })
  // 2 and 3, per place: equal values, then one left on each side
  const places = new Set(after.map(placeKey))
  for (const pk of places) {
    const la = after.map((_x, j) => j).filter((j) => !bOf.has(j) && placeKey(after[j]!) === pk)
    const lb = () => before.map((_x, i) => i).filter((i) => !usedB.has(i) && placeKey(before[i]!) === pk)
    for (const j of la) {
      const i = lb().find((i) => sameParts(before[i]!, after[j]!))
      if (i === undefined) continue
      bOf.set(j, i)
      usedB.add(i)
    }
    const ra = la.filter((j) => !bOf.has(j))
    const rb = lb()
    if (ra.length === 1 && rb.length === 1) {
      bOf.set(ra[0]!, rb[0]!)
      usedB.add(rb[0]!)
    }
  }
  const pairOf = (j: number): ExamplePair => {
    const a = after[j]!
    const i = bOf.get(j)
    if (i === undefined) return { where: a.where, ...(a.title ? { title: a.title } : {}), status: 'added', after: a }
    const b = before[i]!
    const p: ExamplePair = {
      where: a.where,
      ...(a.title ? { title: a.title } : {}),
      status: sameParts(a, b) ? 'unchanged' : 'changed',
      before: b,
      after: a,
    }
    if ((b.title ?? '') !== (a.title ?? '')) p.renamedFrom = b.title ?? ''
    if (a.generated && b.generated) p.generated = true
    else if (a.generated !== b.generated) p.documented = a.generated ? 'removed' : 'added'
    return p
  }
  // a removed example goes after the last example before it that the after side has (or first)
  const removedAfter = new Map<number, ExamplePair[]>()
  const aOf = new Map([...bOf].map(([j, i]) => [i, j]))
  let anchor = -1
  before.forEach((b, i) => {
    const j = aOf.get(i)
    if (j !== undefined) {
      anchor = j
      return
    }
    // past the examples added in the anchor's place (when the removed one is in another place)
    let at = anchor
    const pk = placeKey(b)
    while (
      at >= 0 &&
      at + 1 < after.length &&
      !bOf.has(at + 1) &&
      placeKey(after[at + 1]!) !== pk &&
      placeKey(after[at + 1]!) === placeKey(after[anchor]!)
    )
      at++
    const list = removedAfter.get(at) ?? []
    list.push({ where: b.where, ...(b.title ? { title: b.title } : {}), status: 'removed', before: b })
    removedAfter.set(at, list)
  })
  const out: ExamplePair[] = [...(removedAfter.get(-1) ?? [])]
  after.forEach((_a, j) => {
    out.push(pairOf(j))
    out.push(...(removedAfter.get(j) ?? []))
  })
  return out
}

function part(label: string, value: string): ExamplePart {
  const pretty = prettyJson(value, true)
  return pretty && pretty !== value ? { label, value, pretty } : { label, value }
}

/**
 * One part of an example in a panel: its label, Copy (the pretty value) and the value, always pretty: indented and
 * coloured (JSON) or as written (YAML, XML, text), on as many lines as it has. `uid`: the prefix of the value's id.
 */
export function ExamplePartView(p: ExamplePart, key: string, attrs: string, uid: string, idSuffix = ''): string {
  const id = `${uid}-e${hashKey(key)}${idSuffix}`
  const value = p.pretty ? jsonHtml(p.pretty) : esc(p.value)
  return `<div class="lb-ex-p"><div class="lb-ex-ph">${p.label ? `<span class="lb-ex-l">${esc(p.label)}</span>` : ''}<button type="button" class="lb-ex-cp" data-act="copy-ex"${attrs}>Copy</button></div><pre class="lb-ex-v" id="${esc(id)}"><code>${value}</code></pre></div>`
}

/**
 * The panel's HTML: the examples in sections (Request, Responses, Messages), the Responses section with the examples
 * of one response and a selector of the responses that have examples (`data-act="ex-resp"`); each value has a Copy
 * button (data-act="copy-ex", data-i, data-p); values are always pretty-printed.
 * `response`: the response asked for (the lines' chosen one, or the reader's pick in the panel).
 */
export function ExamplesPanel(items: ExampleItem[], uid = 'lb', response?: string): string {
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
          const parts = x.parts.map((p, k) => ExamplePartView(p, `ex:${i}:${k}`, ` data-i="${i}" data-p="${k}"`, uid)).join('')
          return `<section class="lb-ex-i">${exampleHeadHtml(x)}${parts}</section>`
        })
        .join('')
      return `<div class="lb-ex-sec" data-sec="${sec.kind}">${head}${rows}</div>`
    })
    .join('')
  return `<aside class="lb-ex" aria-label="Examples"><div class="lb-ex-h">Examples</div>${body}</aside>`
}
