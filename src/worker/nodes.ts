/**
 * Pointers into the normalized document: what a pointer addresses (the whole
 * document, an entry, any other node) and the synthetic entry of a node (`node:<pointer>`), drawn as a type (its view:
 * src/lines/entry-lines.ts, one `schema` section whose only node is the value at the pointer).
 */
import { get, isObject, lastKey } from '../core/pointer'
import type { EntryRef, Outline, Pointer } from '../core/types'
import type { Resolution } from './protocol'

export const NODE_PREFIX = 'node:'
export const NODE_KIND = 'node'

export const isNodeId = (id: string): boolean => id.startsWith(NODE_PREFIX)
export const nodeId = (p: Pointer): string => NODE_PREFIX + p

/** `''`, `#`, `/a/b`, `#/a/b` (percent-decoded) → an RFC 6901 pointer (`''` for the root) */
export function normalizePointer(p: string): Pointer {
  let s = p.trim()
  if (s.startsWith('#')) {
    s = s.slice(1)
    try {
      s = decodeURIComponent(s)
    } catch {
      /* kept as written */
    }
  }
  if (s === '/') return ''
  if (s && !s.startsWith('/')) s = `/${s}`
  return s
}

/** a node's title: the last segment (a Protobuf full name keeps its short name) */
const titleOf = (p: Pointer): string => {
  const k = lastKey(p)
  return k.includes('.') && /\/components\/(messages|enums|extensions)\//.test(p) ? k.slice(k.lastIndexOf('.') + 1) : k
}

/** the synthetic entry of a node id */
export function nodeEntry(id: string): EntryRef {
  const pointer = id.slice(NODE_PREFIX.length)
  return { id, kind: NODE_KIND, title: titleOf(pointer) || '#', pointer }
}

/** the entry of an outline at a pointer (its own pointer, or one of its members); the document entry last */
function entryAt(o: Outline | undefined, p: Pointer): EntryRef | undefined {
  if (!o) return undefined
  let doc: EntryRef | undefined
  for (const e of o.entries.values()) {
    if (e.pointer !== p && !e.members?.includes(p)) continue
    if (e.kind !== 'document') return e
    doc ??= e
  }
  return doc
}

/** the entry a pointer is in: the longest entry pointer that is a prefix of it */
function entryWithin(o: Outline | undefined, p: Pointer): EntryRef | undefined {
  if (!o) return undefined
  let best: EntryRef | undefined
  for (const e of o.entries.values()) {
    const ps = [e.pointer, ...(e.members ?? [])]
    for (const q of ps)
      if (q && (p === q || p.startsWith(`${q}/`)) && (!best || q.length > best.pointer.length)) {
        best = e
        break
      }
  }
  return best
}

export interface ResolveSide {
  side?: 'before' | 'after'
  doc: unknown
  outline: Outline | undefined
}

/**
 * What a pointer addresses, looked up in the sides in order (a comparison: after, then before for what was removed);
 * `drawn`: the outline of the document drawn (the merged one in a comparison), which must have the entry.
 */
export function resolvePointer(pointer: string, sides: ResolveSide[], drawn: Outline | undefined): Resolution {
  const p = normalizePointer(pointer)
  if (p === '') return { kind: 'document', pointer: '' }
  for (const s of sides) {
    const e = entryAt(s.outline, p)
    if (e && (!drawn || drawn.entries.has(e.id))) return { kind: 'entry', pointer: p, entry: e.id, ...(s.side ? { side: s.side } : {}) }
  }
  for (const s of sides) {
    const v = get(s.doc, p)
    if (v === undefined || !(isObject(v) || Array.isArray(v) || typeof v === 'boolean')) continue
    const within = entryWithin(s.outline, p)
    return {
      kind: 'node',
      pointer: p,
      entry: nodeId(p),
      title: titleOf(p),
      ...(within ? { within: within.id } : {}),
      ...(s.side ? { side: s.side } : {}),
    }
  }
  return { kind: 'missing', pointer: p }
}
