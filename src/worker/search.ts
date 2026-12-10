// Search over a whole document (design-search §6): an index of every entry's own texts (names, types, descriptions,
// values, examples; a `$ref` gives its target's name as a `type` text), built in the worker on the first search of a
// document, in slices; a query tests each distinct text once and walks the rows. A `$ref` to another entry (or to a
// definition hoisted from another file) is an edge: an entry's matches are its own and those of every definition it
// uses, directly or through others (each definition once per entry, its texts indexed once). Hits name their entry and
// the pointer of the value, which `locate` turns into a line.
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
  /**
   * the text is in a definition the entry uses through a `$ref` (directly or through other definitions): its name
   * (`Pet`); `path` then starts with it (`Pet › id`) and `pointer` is in the definition
   */
  via?: string
}

/**
 * an index of one document: a row per text, distinct texts once. Its units are the entries (unit k: entry k) and the
 * definitions hoisted from other files (after them); a unit's rows are contiguous, `refs` the units each one uses.
 */
interface DocIndex {
  entries: EntryRef[]
  /** each unit's pointer and the name a hit through it gives (`Pet`) */
  unitPtr: string[]
  unitName: string[]
  /** the first row of each unit (and the rows' end last) */
  rowStart: number[]
  rowPtr: string[]
  rowField: SearchField[]
  rowText: number[]
  texts: string[]
  textId: Map<string, number>
  /** the units each unit uses by `$ref` (itself left out), in document order */
  refs: number[][]
  /** the units each unit uses, directly or through others (made on first use) */
  closure: (Int32Array | undefined)[]
  /** a unit by its key across versions (an entry's id; a hoisted definition: a newline and its pointer) */
  byKey: Map<string, number>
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
  // the units: the entries, then the definitions hoisted from another file (theirs: listed there, used here)
  const unitPtr = entries.map((e) => e.pointer)
  const unitName = entries.map((e) => e.title)
  for (const [h, home] of s.hoisted ?? []) {
    owned.add(h)
    unitPtr.push(h)
    const frag = home.slice(home.indexOf('#') + 1)
    unitName.push(frag ? unescape(lastKey(frag)) : home.slice(0, home.indexOf('#')))
  }
  /** a unit by its pointer (an entry's own; members and the path item's parameters are not targets) */
  const unitAt = new Map<string, number>()
  unitPtr.forEach((p, k) => {
    if (!unitAt.has(p)) unitAt.set(p, k)
  })
  /** whether a pointer is inside an entry's (or a hoisted) definition */
  const ownedAt = (p: string): boolean => {
    for (let q = p; ; q = parent(q)) {
      if (owned.has(q)) return true
      if (!q) return false
    }
  }
  /** the targets of references this unit walked (a target no entry owns is read as part of the unit, once) */
  let seen = new Set<string>()
  /** the units this unit uses */
  let uses: number[] = []
  const ix: DocIndex = {
    entries,
    unitPtr,
    unitName,
    rowStart: [],
    rowPtr: [],
    rowField: [],
    rowText: [],
    texts: [],
    textId: new Map(),
    refs: [],
    closure: [],
    byKey: new Map(),
    ms: 0,
  }
  const add = (ptr: string, field: SearchField, raw: string) => {
    const text = field === 'description' ? markdownText(raw) : collapse(raw)
    if (!text) return
    let id = ix.textId.get(text)
    if (id === undefined) {
      id = ix.texts.length
      ix.texts.push(text)
      ix.textId.set(text, id)
    }
    ix.rowPtr.push(ptr)
    ix.rowField.push(field)
    ix.rowText.push(id)
  }
  const walk = (k: number, root: string, v: unknown, ptr: string, key: string, named: boolean, depth: number) => {
    if (depth > 48) return
    // another entry's definition is that entry's
    if (ptr !== root && owned.has(ptr)) return
    if (named) add(ptr, 'name', key)
    if (typeof v === 'string') {
      if (key.startsWith('x-') || ptr.includes('/x-')) return add(ptr, 'extension', v)
      if (key === '$ref') {
        add(parent(ptr), 'type', unescape(v.slice(v.lastIndexOf('/') + 1)))
        const t = v.startsWith('#') ? refToPointer(v) : undefined
        if (t === undefined || seen.has(t)) return
        seen.add(t)
        // another entry or a hoisted definition: used (its matches are this unit's too, through it)
        const u = unitAt.get(t)
        if (u !== undefined) {
          if (u !== k && !uses.includes(u)) uses.push(u)
          return
        }
        // a target no entry owns (a channel of an AsyncAPI operation, an OpenAPI component response or parameter):
        // its texts are this entry's, as its lines draw them
        if (t !== '' && !ownedAt(t)) {
          const tv = get(d, t)
          if (tv !== undefined) walk(k, t, tv, t, lastKey(t), false, depth + 1)
        }
        return
      }
      return add(ptr, fieldOf(key, ptr), v)
    }
    if (typeof v === 'number' || typeof v === 'boolean') {
      if (VALUE.has(key)) add(ptr, 'value', String(v))
      return
    }
    if (typeof v !== 'object' || v === null) return
    if (EXAMPLE.has(key)) {
      const json = exampleText(v)
      if (json) add(ptr, 'example', json)
      return
    }
    if (Array.isArray(v)) {
      if (key === 'enum') {
        v.forEach((x, i) => add(`${ptr}/${i}`, 'value', typeof x === 'string' ? x : (JSON.stringify(x) ?? '')))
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
  for (let k = 0; k < unitPtr.length; k++) {
    seen = new Set()
    uses = []
    ix.rowStart.push(ix.rowPtr.length)
    for (const root of k < entries.length ? rootsOf(entries[k]!) : [unitPtr[k]!]) {
      const v = get(d, root)
      if (v !== undefined) walk(k, root, v, root, lastKey(root), false, 0)
    }
    ix.refs.push(uses)
    if (performance.now() - t > sliceMs) {
      await pause()
      t = performance.now()
    }
  }
  ix.rowStart.push(ix.rowPtr.length)
  for (let k = 0; k < unitPtr.length; k++) ix.byKey.set(unitKey(ix, k), k)
  ix.ms = performance.now() - t0
  return ix
}

/** a unit's key across the versions of a comparison: an entry by its id, a hoisted definition by its pointer */
const unitKey = (ix: DocIndex, k: number) => (k < ix.entries.length ? ix.entries[k]!.id : `\n${ix.unitPtr[k]}`)

/** the units a unit uses, directly or through others, each once (itself left out), depth first in document order */
function closureOf(ix: DocIndex, k: number): Int32Array {
  let c = ix.closure[k]
  if (c) return c
  const out: number[] = []
  const on = new Set<number>([k])
  const stack = [...ix.refs[k]!].reverse()
  while (stack.length) {
    const u = stack.pop()!
    if (on.has(u)) continue
    on.add(u)
    out.push(u)
    const r = ix.refs[u]!
    for (let i = r.length - 1; i >= 0; i--) if (!on.has(r[i]!)) stack.push(r[i]!)
  }
  c = ix.closure[k] = Int32Array.from(out)
  return c
}

/** the field a string member's text is found in, by its key (`$ref` and other keys are handled before) */
function fieldOf(key: string, ptr: string): SearchField {
  // a deprecation's reason (GraphQL, Protobuf) explains, as a description does
  if (DESCRIPTION.has(key) || (key === 'reason' && lastKey(parent(ptr)) === 'deprecation')) return 'description'
  if (NAME.has(key)) return 'name'
  if (TYPE.has(key)) return 'type'
  if (VALUE.has(key)) return 'value'
  return 'other'
}

/** an example's text as JSON (the diff's own marks left out), at most MAX_EXAMPLE characters; undefined: not JSON */
function exampleText(v: object): string | undefined {
  try {
    const json = JSON.stringify(v, (kk, x) => (kk === '$diff' ? undefined : x))
    return json && json.length > MAX_EXAMPLE ? json.slice(0, MAX_EXAMPLE) : json
  } catch {
    return undefined
  }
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
  ptr: string
  field: SearchField
  text: number
  count: number
}

/** the rows that match, per unit (in document order; undefined: none), cancelled between slices */
async function query(ix: DocIndex, m: Matcher, isCancelled: () => boolean): Promise<(Found[] | undefined)[] | undefined> {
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
  const out: (Found[] | undefined)[] = new Array(ix.unitPtr.length)
  for (let k = 0; k < ix.unitPtr.length; k++)
    for (let r = ix.rowStart[k]!; r < ix.rowStart[k + 1]!; r++) {
      const c = counts[ix.rowText[r]!]!
      if (!c || !m.fields.has(ix.rowField[r]!)) continue
      ;(out[k] ??= []).push({ ptr: ix.rowPtr[r]!, field: ix.rowField[r]!, text: ix.rowText[r]!, count: c })
    }
  return out
}

interface SearchOptions {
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

/** a unit's matches, both versions joined: the hits it gives (to its own entry, or to an entry that uses it) */
interface UnitHits {
  ptr: string
  name: string
  items: { ptr: string; field: SearchField; side: 'before' | 'after' | 'both' | undefined; text: string; count: number }[]
  /** per kind of text: the matches and the hits */
  matches: [SearchField, number][]
  hits: [SearchField, number][]
}

/**
 * Search the documents of a session: each side's index (built on first use), the matches joined by unit, pointer and
 * kind (a comparison: the same text in both versions is one hit `both`), each entry's own hits then those of the
 * definitions it uses (each once), the change at each hit, at most `perEntry` hits per entry and `limit` in all (the
 * totals exact).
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
  const found: (Found[] | undefined)[][] = []
  for (let i = 0; i < sides.length; i++) {
    const f = await query(ixs[i]!, m, isCancelled)
    if (!f) return { ...empty, cancelled: true }
    found.push(f)
  }
  const diff = sides.length > 1
  // each unit's matches, the versions joined (by pointer and kind), made when an entry first needs them
  const units = new Map<string, UnitHits | null>()
  const at = ixs.map((ix) => ix.byKey)
  // the units with matches, per version (an entry's uses without any are skipped without a lookup)
  const matched = found.map((f) => Uint8Array.from(f, (x) => (x ? 1 : 0)))
  if (matched.every((x) => !x.includes(1))) return { ...empty, ms: { index: t1 - t0, query: performance.now() - t1 } }
  const unitHits = (key: string): UnitHits | null => {
    let u = units.get(key)
    if (u !== undefined) return u
    type Joined = { ptr: string; field: SearchField; texts: Partial<Record<'before' | 'after', { text: string; count: number }>> }
    const byPtr = new Map<string, Joined>()
    let ptr = ''
    let name = ''
    for (let i = 0; i < sides.length; i++) {
      const k = at[i]!.get(key)
      if (k === undefined) continue
      const ix = ixs[i]!
      ptr ||= ix.unitPtr[k]!
      name ||= ix.unitName[k]!
      const side = sides[i] === 'before' ? 'before' : 'after'
      for (const x of found[i]![k] ?? []) {
        const jk = `${x.ptr}\n${x.field}`
        let j = byPtr.get(jk)
        if (!j) byPtr.set(jk, (j = { ptr: x.ptr, field: x.field, texts: {} }))
        j.texts[side] = { text: ix.texts[x.text]!, count: x.count }
      }
    }
    if (!byPtr.size) {
      units.set(key, null)
      return null
    }
    const items: UnitHits['items'] = []
    const matches: Partial<Record<SearchField, number>> = {}
    const hitsOf: Partial<Record<SearchField, number>> = {}
    const item = (j: Joined, side: 'before' | 'after' | 'both' | undefined, t: { text: string; count: number }) => {
      items.push({ ptr: j.ptr, field: j.field, side, text: t.text, count: t.count })
      matches[j.field] = (matches[j.field] ?? 0) + t.count
      hitsOf[j.field] = (hitsOf[j.field] ?? 0) + 1
    }
    for (const j of byPtr.values()) {
      const a = j.texts.after
      const b = j.texts.before
      if (!diff) item(j, undefined, (a ?? b)!)
      else if (a && b && a.text === b.text) item(j, 'both', a)
      else {
        if (a) item(j, 'after', a)
        if (b) item(j, 'before', b)
      }
    }
    u = {
      ptr,
      name,
      items,
      matches: Object.entries(matches) as [SearchField, number][],
      hits: Object.entries(hitsOf) as [SearchField, number][],
    }
    units.set(key, u)
    return u
  }
  // the entries in the order of the merged (else the first) outline, then those of the other version
  const order = new Map<string, number>()
  const main = s.outlines.merged ?? s.outlines[sides[0] ?? 'after']
  let n = 0
  for (const e of main?.entries.values() ?? []) order.set(e.id, n++)
  const list = new Map<string, EntryRef>()
  for (const ix of ixs) for (const e of ix.entries) if (!list.has(e.id)) list.set(e.id, e)
  const rank = (e: EntryRef) => order.get(e.id) ?? Number.MAX_SAFE_INTEGER
  const ordered = [...list.values()].sort((a, b) => rank(a) - rank(b))

  const hits: DocHit[] = []
  const marks = diff ? s.diff?.marks : undefined
  let total = 0
  let possible = 0
  let entries = 0
  const byField: Partial<Record<SearchField, number>> = {}
  const more: [string, Partial<Record<SearchField, number>>][] = []
  for (const e of ordered) {
    // its own matches, then those of every definition it uses (the union of both versions' uses), each once
    const used: string[] = [e.id]
    const seenUnits = diff ? new Set(used) : undefined
    for (let i = 0; i < sides.length; i++) {
      const k = at[i]!.get(e.id)
      if (k === undefined) continue
      const ix = ixs[i]!
      const has = matched[i]!
      for (const u of closureOf(ix, k)) {
        if (!has[u]) continue
        const key = unitKey(ix, u)
        // one version: a closure lists each unit once
        if (!seenUnits) used.push(key)
        else if (!seenUnits.has(key)) {
          seenUnits.add(key)
          used.push(key)
        }
      }
    }
    let shown = 0
    let any = false
    let left: Partial<Record<SearchField, number>> | undefined
    for (const key of used) {
      const u = unitHits(key)
      if (!u) continue
      any = true
      for (const [f, c] of u.matches) {
        total += c
        byField[f] = (byField[f] ?? 0) + c
      }
      possible += u.items.length
      const own = key === e.id
      // the entry's room is used up: the unit's hits left out, counted per kind
      if (shown >= perEntry || hits.length >= limit) {
        left ??= {}
        for (const [f, c] of u.hits) left[f] = (left[f] ?? 0) + c
        continue
      }
      for (const it of u.items) {
        if (shown >= perEntry || hits.length >= limit) {
          left ??= {}
          left[it.field] = (left[it.field] ?? 0) + 1
          continue
        }
        shown++
        const r = m.ranges(it.text, 16)
        const sn = snippetOf(it.text, r)
        let change: DocHit['change']
        const stop = own ? e.pointer : u.ptr
        if (marks)
          for (let p = it.ptr; ; p = parent(p)) {
            const mk = marks.at(p)
            if (mk) {
              change = { action: mk.action, type: mk.type }
              break
            }
            if (p === stop || !p) break
          }
        const path = own ? pathOf(it.ptr, e.pointer) : [u.name, pathOf(it.ptr, u.ptr)].filter(Boolean).join(' › ')
        hits.push({
          entry: e.id,
          pointer: it.ptr,
          field: it.field,
          ...(it.side ? { side: it.side } : {}),
          ...(change ? { change } : {}),
          snippet: sn.snippet,
          ranges: sn.ranges,
          path,
          count: it.count,
          ...(own ? {} : { via: u.name }),
        })
      }
    }
    if (any) entries++
    if (left) more.push([e.id, left])
  }
  return {
    hits,
    total,
    entries,
    byField,
    more,
    truncated: hits.length < possible,
    ms: { index: t1 - t0, query: performance.now() - t1 },
  }
}
