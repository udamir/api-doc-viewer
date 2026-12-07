// Search over a whole document (design-search §6): an index of every entry's own texts (names, types, descriptions,
// values, examples; a `$ref` not followed, its target's name a `type` text), built in the worker on the first search of
// a document, in slices; a query tests each distinct text once and walks the rows. Hits name their entry and the
// pointer of the value, which `locate` turns into a line.
import { get, isObject, join, lastKey, parent, refToPointer, unescape } from '../core/pointer'
import { compileQuery, markdownText, type Matcher, type SearchField, type SearchQuery, snippetOf } from '../core/search'
import type { ActionType, DiffType, EntryRef } from '../core/types'
import type { HandlerSession } from './docs'
import { cancelled, pause } from './lines'
import type { DocKey } from './protocol'

/** a match in a document: its entry, the value's pointer, what kind of text, a snippet with the match ranges in it */
export interface DocHit {
  /** the entry (a workspace: its entry key) */
  entry: string
  /** where the value is (a comparison: in the version `side` says; `both`: the same text in both) */
  pointer: string
  field: SearchField
  /** a comparison: the version the text is in */
  side?: 'before' | 'after' | 'both'
  /** a comparison: the change at the value or its closest container inside the entry */
  change?: { action: ActionType; type: DiffType }
  /** up to 120 characters around the first match, and the match ranges in it */
  snippet: string
  ranges: [number, number][]
  /** where in the entry, for the reader (`responses › 200 › description`) */
  path: string
  /** matches in this text */
  count: number
  /** a workspace: the entry's file */
  file?: string
}

/** an index of one document: a row per text, distinct texts once */
interface DocIndex {
  entries: EntryRef[]
  rowEntry: number[]
  rowPtr: string[]
  rowField: SearchField[]
  rowText: number[]
  texts: string[]
  textId: Map<string, number>
  /** folded texts for the last fold asked (case, accents) */
  folded?: { key: string; list: string[] }
  ms: number
}

const indexes = new WeakMap<HandlerSession, Map<DocKey, Promise<DocIndex>>>()

/** keys whose members are named (their keys are names a reader looks for) */
const NAMED = new Set([
  'properties',
  'patternProperties',
  'headers',
  'responses',
  'parameters',
  'channels',
  'paths',
  'webhooks',
  'methods',
  'args',
  'values',
  'messages',
  'operations',
  'schemas',
  'fields',
  'variables',
])
const DESCRIPTION = new Set(['description', 'summary', 'title'])
const NAME = new Set(['name', 'operationId', 'address'])
const TYPE = new Set(['type', 'format', 'schemaFormat', 'contentType'])
const VALUE = new Set(['default', 'const'])
const EXAMPLE = new Set(['example', 'examples', 'x-example', 'x-examples'])
/** how long a text is kept (longer ones are cut) */
const MAX_TEXT = 10000
const MAX_EXAMPLE = 2000

const collapse = (s: string) => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s).replace(/\s+/g, ' ').trim()

/** the roots of an entry's own definition: its pointer and members (an operation: its path item's parameters too) */
function rootsOf(e: EntryRef): string[] {
  const roots = [e.pointer, ...(e.members ?? [])]
  if (e.kind === 'operation' || e.kind === 'webhook') roots.push(join(parent(e.pointer), 'parameters'))
  return roots
}

async function build(s: HandlerSession, doc: DocKey, sliceMs = 12): Promise<DocIndex> {
  const t0 = performance.now()
  const o = s.outlines[doc]
  const d = s.docs[doc]
  const entries = o ? [...o.entries.values()] : []
  const owned = new Set(entries.map((e) => e.pointer))
  // definitions hoisted from another file are that file's
  for (const h of s.hoisted ?? []) owned.add(h)
  /** whether a pointer is inside an entry's (or a hoisted) definition */
  const ownedAt = (p: string): boolean => {
    for (let q = p; ; q = parent(q)) {
      if (owned.has(q)) return true
      if (!q) return false
    }
  }
  /** the targets of references this entry walked (a target no entry owns is read as part of the entry, once) */
  let seen = new Set<string>()
  const ix: DocIndex = { entries, rowEntry: [], rowPtr: [], rowField: [], rowText: [], texts: [], textId: new Map(), ms: 0 }
  const add = (k: number, ptr: string, field: SearchField, raw: string) => {
    const text = field === 'description' ? markdownText(raw) : collapse(raw)
    if (!text) return
    let id = ix.textId.get(text)
    if (id === undefined) {
      id = ix.texts.length
      ix.texts.push(text)
      ix.textId.set(text, id)
    }
    ix.rowEntry.push(k)
    ix.rowPtr.push(ptr)
    ix.rowField.push(field)
    ix.rowText.push(id)
  }
  const walk = (k: number, root: string, v: unknown, ptr: string, key: string, named: boolean, depth: number) => {
    if (depth > 48) return
    // another entry's definition is that entry's
    if (ptr !== root && owned.has(ptr)) return
    if (named) add(k, ptr, 'name', key)
    if (typeof v === 'string') {
      if (key.startsWith('x-') || ptr.includes('/x-')) return add(k, ptr, 'extension', v)
      // a deprecation's reason (GraphQL, Protobuf) explains, as a description does
      const field: SearchField =
        DESCRIPTION.has(key) || (key === 'reason' && lastKey(parent(ptr)) === 'deprecation')
          ? 'description'
          : NAME.has(key)
            ? 'name'
            : TYPE.has(key)
              ? 'type'
              : VALUE.has(key)
                ? 'value'
                : key === '$ref'
                  ? 'type'
                  : 'other'
      if (key === '$ref') {
        add(k, parent(ptr), 'type', unescape(v.slice(v.lastIndexOf('/') + 1)))
        // a target no entry owns (a channel of an AsyncAPI operation, an OpenAPI component response or parameter):
        // its texts are this entry's, as its lines draw them
        const t = v.startsWith('#') ? refToPointer(v) : undefined
        if (t !== undefined && t !== '' && !seen.has(t) && !ownedAt(t)) {
          seen.add(t)
          const tv = get(d, t)
          if (tv !== undefined) walk(k, t, tv, t, lastKey(t), false, depth + 1)
        }
        return
      }
      return add(k, ptr, field, v)
    }
    if (typeof v === 'number' || typeof v === 'boolean') {
      if (VALUE.has(key)) add(k, ptr, 'value', String(v))
      return
    }
    if (typeof v !== 'object' || v === null) return
    if (EXAMPLE.has(key)) {
      let json: string
      try {
        json = JSON.stringify(v, (kk, x) => (kk === '$diff' ? undefined : x))
      } catch {
        return
      }
      if (json) add(k, ptr, 'example', json.length > MAX_EXAMPLE ? json.slice(0, MAX_EXAMPLE) : json)
      return
    }
    if (Array.isArray(v)) {
      if (key === 'enum') {
        v.forEach((x, i) => add(k, `${ptr}/${i}`, 'value', typeof x === 'string' ? x : (JSON.stringify(x) ?? '')))
        return
      }
      v.forEach((x, i) => walk(k, root, x, `${ptr}/${i}`, String(i), false, depth + 1))
      return
    }
    const names = NAMED.has(key) && !isRefOnly(v)
    for (const [kk, x] of Object.entries(v)) {
      if (kk === '$diff') continue
      walk(k, root, x, join(ptr, kk), kk, names, depth + 1)
    }
  }
  let t = performance.now()
  for (let k = 0; k < entries.length; k++) {
    const e = entries[k]!
    seen = new Set()
    for (const root of rootsOf(e)) {
      const v = get(d, root)
      if (v !== undefined) walk(k, root, v, root, lastKey(root), false, 0)
    }
    if (performance.now() - t > sliceMs) {
      await pause()
      t = performance.now()
    }
  }
  ix.ms = performance.now() - t0
  return ix
}

const isRefOnly = (v: object) => isObject(v) && typeof v.$ref === 'string' && Object.keys(v).length === 1

/** the index of a document, built once per load (the first search builds it) */
function indexOf(s: HandlerSession, doc: DocKey): Promise<DocIndex> {
  let m = indexes.get(s)
  if (!m) indexes.set(s, (m = new Map()))
  let p = m.get(doc)
  if (!p) m.set(doc, (p = build(s, doc)))
  return p
}

/** the reader's path of a value inside its entry: its keys after the entry's pointer, `properties` left out */
function pathOf(ptr: string, entry: string): string {
  const rest = ptr.startsWith(entry) ? ptr.slice(entry.length) : ptr
  const segs = rest
    .split('/')
    .filter(Boolean)
    .map(unescape)
    .filter((s) => s !== 'properties' && s !== 'content' && s !== 'schema')
  return (segs.length > 5 ? ['…', ...segs.slice(-5)] : segs).join(' › ')
}

interface Found {
  entry: number
  ptr: string
  field: SearchField
  text: number
  count: number
}

/** the rows that match, in document order (entries in outline order), cancelled between slices */
async function query(ix: DocIndex, m: Matcher, isCancelled: () => boolean): Promise<Found[] | undefined> {
  if (!ix.folded || ix.folded.key !== m.foldKey) ix.folded = { key: m.foldKey, list: ix.texts.map((t) => m.fold(t)) }
  const folded = ix.folded.list
  const counts = new Int32Array(ix.texts.length)
  let t = performance.now()
  for (let i = 0; i < folded.length; i++) {
    counts[i] = m.rangesFolded(folded[i]!, ix.texts[i]!, 1000).length
    if ((i & 1023) === 0 && performance.now() - t > 12) {
      await pause()
      if (isCancelled()) return undefined
      t = performance.now()
    }
  }
  const out: Found[] = []
  for (let r = 0; r < ix.rowText.length; r++) {
    const c = counts[ix.rowText[r]!]!
    if (!c || !m.fields.has(ix.rowField[r]!)) continue
    out.push({ entry: ix.rowEntry[r]!, ptr: ix.rowPtr[r]!, field: ix.rowField[r]!, text: ix.rowText[r]!, count: c })
  }
  return out
}

export interface SearchOptions {
  /** the documents searched: one side, or both sides of a comparison (joined) */
  docs: DocKey[]
  limit?: number
  perEntry?: number
  /** the request's id (a cancel stops it between slices) */
  id: number
}

export interface SearchResult {
  hits: DocHit[]
  total: number
  entries: number
  truncated: boolean
  /** the matches per kind of text (exact, as `total`) */
  byField: Partial<Record<SearchField, number>>
  /** the entries whose hits were cut (`perEntry`, `limit`): the hits left out, per kind of text */
  more: [entry: string, left: Partial<Record<SearchField, number>>][]
  ms: { index: number; query: number }
  cancelled?: boolean
}

/**
 * Search the documents of a session: each side's index (built on first use), the matches joined by entry, pointer and
 * kind (a comparison: the same text in both versions is one hit `both`), the change at each hit, at most `perEntry`
 * hits per entry and `limit` in all (the totals exact).
 */
export async function searchSession(s: HandlerSession, q: SearchQuery, o: SearchOptions): Promise<SearchResult> {
  const t0 = performance.now()
  const isCancelled = () => cancelled.has(o.id)
  const m = compileQuery(q)
  const limit = o.limit ?? 2000
  const perEntry = o.perEntry ?? 50
  const empty: SearchResult = { hits: [], total: 0, entries: 0, truncated: false, byField: {}, more: [], ms: { index: 0, query: 0 } }
  if (m.empty) return empty
  const sides = o.docs.filter((d) => s.docs[d] !== undefined && s.outlines[d])
  const ixs = await Promise.all(sides.map((d) => indexOf(s, d)))
  const t1 = performance.now()
  if (isCancelled()) return { ...empty, cancelled: true }
  const found: { side: DocKey; ix: DocIndex; f: Found[] }[] = []
  for (let i = 0; i < sides.length; i++) {
    const f = await query(ixs[i]!, m, isCancelled)
    if (!f) return { ...empty, cancelled: true }
    found.push({ side: sides[i]!, ix: ixs[i]!, f })
  }
  // joined by entry id, pointer and kind; entries in the order of the merged (else the first) outline
  const order = new Map<string, number>()
  const main = s.outlines.merged ?? s.outlines[sides[0] ?? 'after']
  let n = 0
  for (const e of main?.entries.values() ?? []) order.set(e.id, n++)
  type Joined = {
    e: EntryRef
    ptr: string
    field: SearchField
    texts: Partial<Record<'before' | 'after', { text: string; count: number }>>
  }
  const byKey = new Map<string, Joined>()
  const diff = sides.length > 1
  for (const { side, ix, f } of found) {
    for (const x of f) {
      const e = ix.entries[x.entry]!
      const k = `${e.id}\n${x.ptr}\n${x.field}`
      let j = byKey.get(k)
      if (!j) byKey.set(k, (j = { e, ptr: x.ptr, field: x.field, texts: {} }))
      j.texts[side === 'before' ? 'before' : 'after'] = { text: ix.texts[x.text]!, count: x.count }
    }
  }
  const rank = (j: Joined) => order.get(j.e.id) ?? Number.MAX_SAFE_INTEGER
  const all = [...byKey.values()].sort((a, b) => rank(a) - rank(b))
  const hits: DocHit[] = []
  const perEntryCount = new Map<string, number>()
  const marks = diff ? s.diff?.marks : undefined
  let total = 0
  const entries = new Set<string>()
  const byField: Partial<Record<SearchField, number>> = {}
  const left = new Map<string, Partial<Record<SearchField, number>>>()
  const push = (j: Joined, side: 'before' | 'after' | 'both' | undefined, t: { text: string; count: number }) => {
    total += t.count
    byField[j.field] = (byField[j.field] ?? 0) + t.count
    entries.add(j.e.id)
    const k = perEntryCount.get(j.e.id) ?? 0
    if (k >= perEntry || hits.length >= limit) {
      const l = left.get(j.e.id) ?? {}
      l[j.field] = (l[j.field] ?? 0) + 1
      left.set(j.e.id, l)
      return
    }
    perEntryCount.set(j.e.id, k + 1)
    const r = m.ranges(t.text, 16)
    const sn = snippetOf(t.text, r)
    let change: DocHit['change']
    if (marks)
      for (let p = j.ptr; ; p = parent(p)) {
        const mk = marks.at(p)
        if (mk) {
          change = { action: mk.action, type: mk.type }
          break
        }
        if (p === j.e.pointer || !p) break
      }
    hits.push({
      entry: j.e.id,
      pointer: j.ptr,
      field: j.field,
      ...(side ? { side } : {}),
      ...(change ? { change } : {}),
      snippet: sn.snippet,
      ranges: sn.ranges,
      path: pathOf(j.ptr, j.e.pointer),
      count: t.count,
    })
  }
  for (const j of all) {
    const a = j.texts.after
    const b = j.texts.before
    if (!diff) push(j, undefined, (a ?? b)!)
    else if (a && b && a.text === b.text) push(j, 'both', a)
    else {
      if (a) push(j, 'after', a)
      if (b) push(j, 'before', b)
    }
  }
  return {
    hits,
    total,
    entries: entries.size,
    byField,
    more: [...left],
    truncated:
      hits.length <
      [...byKey.values()].reduce(
        (x, j) => x + (diff && j.texts.after && j.texts.before && j.texts.after.text !== j.texts.before.text ? 2 : 1),
        0,
      ),
    ms: { index: t1 - t0, query: performance.now() - t1 },
  }
}

/** a session's index of a document built now (perf scripts: index time apart from a query) */
export async function buildIndex(s: HandlerSession, doc: DocKey): Promise<{ rows: number; texts: number; ms: number }> {
  const ix = await indexOf(s, doc)
  return { rows: ix.rowText.length, texts: ix.texts.length, ms: ix.ms }
}
