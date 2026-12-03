import { parent } from '../core/pointer'
import type { Outline, Pointer } from '../core/types'

/** outline() is called for every entry() and by the diff index: memoize it per document object */
export function memoOutline(build: (doc: any) => Outline): (doc: any) => Outline {
  const memo = new WeakMap<object, Outline>()
  return (doc) => {
    if (typeof doc !== 'object' || doc === null) return build(doc)
    let o = memo.get(doc)
    if (!o) memo.set(doc, (o = build(doc)))
    return o
  }
}

const byPointer = new WeakMap<Outline, Map<Pointer, string[]>>()

/**
 * Entries whose value holds `pointer`, found by walking up the pointer: entries that live outside the usual maps (a
 * path item or a channel behind a `$ref`) get their changes without a rule per location.
 */
export function entriesAt(o: Outline, pointer: Pointer): string[] {
  let m = byPointer.get(o)
  if (!m) {
    m = new Map()
    for (const e of o.entries.values()) (m.get(e.pointer) ?? m.set(e.pointer, []).get(e.pointer)!).push(e.id)
    byPointer.set(o, m)
  }
  for (let p = pointer; ; p = parent(p)) {
    const ids = m.get(p)
    if (ids) return ids
    if (!p) return []
  }
}

/** entries that live under a container pointer (every operation of a referenced path item or channel) */
export function entriesUnder(o: Outline, container: Pointer): string[] {
  const out: string[] = []
  for (const e of o.entries.values()) if (e.pointer.startsWith(container + '/')) out.push(e.id)
  return out
}
