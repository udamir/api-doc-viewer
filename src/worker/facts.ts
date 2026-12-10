/**
 * What the overview's table shows of each entry besides its outline: a short description (markdown read as text).
 * Read in the worker from the normalized document, once per document and mode; never the whole entry.
 */
import { markdownToText } from '../core/markdown'
import { get, isObject } from '../core/pointer'
import type { EntryRef, FormatId, Outline, Pointer } from '../core/types'

/** an entry's facts as the overview table shows them */
export interface EntryFacts {
  /** the description as plain text, cut at `DESCRIPTION_MAX` characters */
  d?: string
  /** the description was longer than `d` */
  more?: boolean
}

/** characters of a description sent at most (a cell shows its first line, an expanded row all of it) */
const DESCRIPTION_MAX = 600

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

function entryFacts(format: FormatId, doc: unknown, e: EntryRef): EntryFacts {
  const out: EntryFacts = {}
  const v = get(doc, e.pointer) as Record<string, any> | undefined
  if (!isObject(v)) return out
  // an OpenAPI operation without a description of its own: its path item's
  const item =
    format === 'openapi' && (e.kind === 'operation' || e.kind === 'webhook')
      ? (get(doc, itemOf(e.pointer)) as Record<string, any> | undefined)
      : undefined
  describe(out, typeof v.description === 'string' && v.description.trim() ? v.description : item?.description)
  return out
}

/** the facts of every entry of an outline (the document level left out: the document's own entry, a file's) */
export function outlineFacts(format: FormatId, doc: unknown, outline: Outline | undefined): [string, EntryFacts][] {
  const out: [string, EntryFacts][] = []
  for (const e of outline?.entries.values() ?? []) {
    if (e.kind === 'document' || e.kind === 'file') continue
    const f = entryFacts(format, doc, e)
    if (f.d !== undefined) out.push([e.id, f])
  }
  return out
}
