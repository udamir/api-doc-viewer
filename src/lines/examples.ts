/**
 * Examples panel: the examples of an entry (request and response bodies, message payloads and headers) gathered from its
 * example lines, for a panel beside the lines instead of inside them. Each example says where it belongs (the section
 * it is under), its title, whether it was generated from the schema, and its parts (Headers, Payload, Value, Sent as).
 */
import type { Line, Token } from './model'
import { esc, exampleOpen, hashKey, jsonHtml, prettyJson } from './render'

export interface ExamplePart {
  /** Headers, Payload, Value, Sent as; empty for the example's only value */
  label: string
  /** the value as written (one-line JSON for objects) */
  value: string
  /** the value indented when it is JSON */
  pretty?: string
}

export interface ExampleItem {
  /** where the example belongs: the section it is under (`Request`, `200 OK · application/json`, `Message · Light measured`) */
  where: string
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
        this.cur = undefined
        continue
      }
      if (!l.example) {
        this.cur = undefined
        continue
      }
      this.version++
      const label = l.tokens[0]?.kind === 'detailLabel' ? l.tokens[0].text : ''
      const value = text(l.tokens, 'code')
      // a new example: an Example line, or the first example line after other lines
      if (label === 'Example' || !this.cur || l.depth < this.top) {
        const cur: ExampleItem = {
          where: this.where,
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

/** the panel's HTML; each value has a Copy button (data-act="copy-ex", data-i, data-p) and, when it can collapse, Show pretty (data-act="pretty-ex") */
export function ExamplesPanel(
  items: ExampleItem[],
  st: PartsState = { more: new Set(), expanded: false, uid: 'lb', act: 'pretty-ex' },
): string {
  if (!items.length)
    return `<aside class="lb-ex" aria-label="Examples"><div class="lb-ex-h">Examples</div><p class="lb-ex-none">No examples.</p></aside>`
  const body = items
    .map((x, i) => {
      const head = `<div class="lb-ex-w">${esc(x.where || 'Example')}</div>${x.title || x.generated ? `<div class="lb-ex-t">${x.title ? esc(x.title) : ''}${x.generated ? '<span class="lb-ex-g">generated</span>' : ''}</div>` : ''}${x.description ? `<p class="lb-ex-d">${esc(x.description)}</p>` : ''}`
      const parts = x.parts.map((p, k) => ExamplePartView(p, `ex:${i}:${k}`, ` data-i="${i}" data-p="${k}"`, st)).join('')
      return `<section class="lb-ex-i">${head}${parts}</section>`
    })
    .join('')
  return `<aside class="lb-ex" aria-label="Examples"><div class="lb-ex-h">Examples</div>${body}</aside>`
}
