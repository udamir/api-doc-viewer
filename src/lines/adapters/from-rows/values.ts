/** Values per side: a merged value as the before or after version saw it. (Part of the rows → lines converter, see ./index.ts.) */
import { get, isObject, join, keysOf } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import { type MarkMeta, type Pointer } from '../../../core/types'
import type { Severity } from '../../model'
import { type Ctx, type Side, worst } from './context'

/** containers that rows already walk: never copied per side */
export const STRUCT = new Set(['properties', 'patternProperties', '$defs', 'definitions', 'methods', 'values', 'args'])

/**
 * A replaced response status (a removed response paired with an added one) is drawn as one response: while its lines
 * are built, the before side of everything under the added response is read from the removed one. Set by
 * openapiOperation.
 */
/**
 * State of the current conversion that the line helpers read without a context: the one-side rule of a wholly added or
 * removed entry, the response remap of a renamed status, the choice group counter. Set and restored by `fromRows`.
 */
export const shared: {
  remap?: { from: Pointer; to: Pointer }
  onlySide?: Side
  groupSeq: number
  /**
   * the pointers read (values, marks) since the last line was made: what that line stands for (`LINE_PTRS`); recorded
   * while `fromRows` converts (undefined: not converting)
   */
  reads: Pointer[] | undefined
} = { groupSeq: 0, reads: undefined }

/** a pointer read for the line being made (the latest reads: what was read long before the line is not its) */
export const read = (p: Pointer) => {
  const r = shared.reads
  if (!r || r[r.length - 1] === p) return
  if (r.length >= 64) r.splice(0, 32)
  r.push(p)
}

export const remapped = (p: Pointer): Pointer | undefined =>
  shared.remap && (p === shared.remap.from || p.startsWith(shared.remap.from + '/'))
    ? shared.remap.to + p.slice(shared.remap.from.length)
    : undefined

/** a merged value as one side saw it (marks of its members applied, a few levels deep) */
export function sideOf(c: Ctx, v: unknown, p: Pointer, side: Side, depth = 0): unknown {
  if (!c.diff || depth > 3) return v
  if (depth === 0 && side === 'before' && shared.remap) {
    const q = remapped(p)
    if (q !== undefined) return at(c, q, 'before')
  }
  if (Array.isArray(v)) {
    const out: unknown[] = []
    v.forEach((x, i) => {
      const q = join(p, i)
      const m = c.marks.get(q)
      if ((m?.action === 'add' && side === 'before') || (m?.action === 'remove' && side === 'after')) return
      out.push(m?.action === 'replace' && side === 'before' ? m.replaced : sideOf(c, x, q, side, depth + 1))
    })
    return out
  }
  if (!isObject(v)) return v
  const out: Record<string, unknown> = {}
  for (const k of keysOf(v)) {
    const q = join(p, k)
    const m = c.marks.get(q)
    if ((m?.action === 'add' && side === 'before') || (m?.action === 'remove' && side === 'after')) continue
    const key = m?.action === 'rename' && side === 'before' ? String(m.replaced) : k
    out[key] =
      m?.action === 'replace' && side === 'before' ? m.replaced : depth === 0 && STRUCT.has(k) ? v[k] : sideOf(c, v[k], q, side, depth + 1)
  }
  return out
}

/** the value at a pointer on one side, with its own mark */
export function at(c: Ctx, p: Pointer | undefined, side: Side): unknown {
  if (p === undefined) return undefined
  read(p)
  if (side === 'before' && shared.remap) p = remapped(p) ?? p
  const m = c.marks.get(p)
  if ((m?.action === 'add' && side === 'before') || (m?.action === 'remove' && side === 'after')) return undefined
  if (m?.action === 'replace' && side === 'before') return m.replaced
  return sideOf(c, get(c.doc, p), p, side)
}

/** marks by pointer, sorted, so the marks at and below a pointer are one binary-searched range */
export const sortedMarks = new WeakMap<Map<Pointer, MarkMeta>, Pointer[]>()

export function marksFrom(c: Ctx, prefix: string): Pointer[] {
  let keys = sortedMarks.get(c.marks)
  if (!keys) sortedMarks.set(c.marks, (keys = [...c.marks.keys()].sort()))
  let lo = 0,
    hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (keys[mid]! < prefix) lo = mid + 1
    else hi = mid
  }
  const out: Pointer[] = []
  for (let i = lo; i < keys.length && keys[i]!.startsWith(prefix); i++) out.push(keys[i]!)
  return out
}

/** the worst mark strictly below a pointer */
export const sevBelow = (c: Ctx, ptr: Pointer): Severity | undefined => {
  read(ptr)
  return c.diff ? worst(...marksFrom(c, ptr + '/').map((p) => c.marks.get(p)!.type)) : undefined
}

/** the worst mark at or below a pointer */
export const sevUnder = (c: Ctx, ptr: Pointer): Severity | undefined =>
  c.diff ? worst(c.marks.get(ptr)?.type, sevBelow(c, ptr)) : undefined

export const sevAt = (c: Ctx, ...ps: (Pointer | undefined)[]): Severity | undefined =>
  worst(
    ...ps.map((p) => {
      if (p === undefined) return undefined
      read(p)
      return c.marks.get(p)?.type
    }),
  )

/** the row does not exist on this side */
export const gone = (r: Row, side: Side) =>
  side === 'before' ? r.mark?.action === 'add' || r.inherited === 'add' : r.mark?.action === 'remove' || r.inherited === 'remove'
