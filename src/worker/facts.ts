/**
 * What the overview's table shows of each entry besides its outline: a short description (markdown read as text) and
 * the parameters a caller puts in the query (OpenAPI query parameters, GraphQL arguments). Read in the worker from the
 * normalized document, once per document and mode; never the whole entry.
 */
import { markdownToText } from '../core/markdown'
import { get, isObject, keysOf, refToPointer } from '../core/pointer'
import type { EntryRef, FormatId, Outline, Pointer } from '../core/types'

/** an entry's facts as the overview table shows them */
export interface EntryFacts {
  /** the description as plain text, cut at `DESCRIPTION_MAX` characters */
  d?: string
  /** the description was longer than `d` */
  more?: boolean
  /** query parameters (OpenAPI) or arguments (GraphQL): name, and whether it is required */
  q?: [name: string, required: boolean][]
}

/** characters of a description sent at most (a cell shows its first line, an expanded row all of it) */
export const DESCRIPTION_MAX = 600

const deref = (doc: unknown, v: unknown): unknown => {
  if (!isObject(v) || typeof v.$ref !== 'string') return v
  const p = refToPointer(v.$ref)
  return p === undefined ? v : get(doc, p)
}

/** the path item of an OpenAPI operation pointer (`.../additionalOperations/LINK` too) */
const itemOf = (p: Pointer): Pointer => {
  const up = p.slice(0, p.lastIndexOf('/'))
  return up.endsWith('/additionalOperations') ? up.slice(0, up.lastIndexOf('/')) : up
}

function describe(out: EntryFacts, md: unknown): void {
  if (typeof md !== 'string' || !md.trim()) return
  const t = markdownToText(md)
  if (!t) return
  if (t.length > DESCRIPTION_MAX) {
    out.d = t.slice(0, DESCRIPTION_MAX)
    out.more = true
  } else out.d = t
}

export function entryFacts(format: FormatId, doc: unknown, e: EntryRef): EntryFacts {
  const out: EntryFacts = {}
  const v = get(doc, e.pointer) as Record<string, any> | undefined
  if (!isObject(v)) return out
  if (format === 'openapi' && (e.kind === 'operation' || e.kind === 'webhook')) {
    const item = get(doc, itemOf(e.pointer)) as Record<string, any> | undefined
    describe(out, typeof v.description === 'string' && v.description.trim() ? v.description : item?.description)
    // the operation's parameters, then the path item's ones it does not override
    const seen = new Set<string>()
    const q: [string, boolean][] = []
    for (const list of [v.parameters, item?.parameters]) {
      if (!Array.isArray(list)) continue
      for (const raw of list) {
        const p = deref(doc, raw) as Record<string, any> | undefined
        if (!isObject(p) || typeof p.name !== 'string') continue
        const k = `${p.in}:${p.name}`
        if (seen.has(k)) continue
        seen.add(k)
        if (p.in === 'query' || p.in === 'querystring') q.push([p.name, p.required === true])
      }
    }
    // required first, as the entry lists them
    q.sort((a, b) => Number(b[1]) - Number(a[1]))
    if (q.length) out.q = q
    return out
  }
  describe(out, v.description)
  if (format === 'graphapi' && e.kind === 'graphql-field' && isObject(v.args)) {
    const q = keysOf(v.args).map((a): [string, boolean] => {
      const u = v.args[a]
      return [a, isObject(u) && u.nonNull === true && u.default === undefined]
    })
    if (q.length) out.q = q
  }
  return out
}

/** the facts of every entry of an outline (the document's own entry left out) */
export function outlineFacts(format: FormatId, doc: unknown, outline: Outline | undefined): [string, EntryFacts][] {
  const out: [string, EntryFacts][] = []
  for (const e of outline?.entries.values() ?? []) {
    if (e.kind === 'document') continue
    const f = entryFacts(format, doc, e)
    if (f.d !== undefined || f.q) out.push([e.id, f])
  }
  return out
}
