// The units of a document that the worker's indexes walk (search, usage): its entries (unit k: entry k), then the
// definitions hoisted from other files (a workspace: listed in their home file, used here). A walk of a unit stops at
// another unit's pointer: that definition is the other unit's.
import { join, lastKey, parent, unescape } from '../core/pointer'
import type { EntryRef } from '../core/types'
import type { HandlerSession } from './docs'
import type { DocKey } from './protocol'

export interface Units {
  entries: EntryRef[]
  /** each unit's pointer and its name (`Pet`): the entries, then the hoisted definitions */
  unitPtr: string[]
  unitName: string[]
  /** a unit by its pointer (an entry's own; members and the path item's parameters are not targets) */
  unitAt: Map<string, number>
  /** the pointers of every unit */
  owned: Set<string>
  /** the unit whose definition holds a pointer (the pointer's closest unit parent); undefined: none */
  ownerOf(p: string): number | undefined
  /** whether a pointer is inside an entry's (or a hoisted) definition */
  ownedAt(p: string): boolean
}

/** the units of one document of a session */
export function unitsOf(s: HandlerSession, doc: DocKey): Units {
  const o = s.outlines[doc]
  const entries = o ? [...o.entries.values()] : []
  const owned = new Set(entries.map((e) => e.pointer))
  const unitPtr = entries.map((e) => e.pointer)
  const unitName = entries.map((e) => e.title)
  for (const [h, home] of s.hoisted ?? []) {
    owned.add(h)
    unitPtr.push(h)
    const frag = home.slice(home.indexOf('#') + 1)
    unitName.push(frag ? unescape(lastKey(frag)) : home.slice(0, home.indexOf('#')))
  }
  const unitAt = new Map<string, number>()
  unitPtr.forEach((p, k) => {
    if (!unitAt.has(p)) unitAt.set(p, k)
  })
  const ownerOf = (p: string): number | undefined => {
    for (let q = p; ; q = parent(q)) {
      const u = unitAt.get(q)
      if (u !== undefined) return u
      if (!q) return undefined
    }
  }
  const ownedAt = (p: string): boolean => {
    for (let q = p; ; q = parent(q)) {
      if (owned.has(q)) return true
      if (!q) return false
    }
  }
  return { entries, unitPtr, unitName, unitAt, owned, ownerOf, ownedAt }
}

/** the roots of an entry's own definition: its pointer and members (an operation: its path item's parameters too) */
export function rootsOf(e: EntryRef): string[] {
  const roots = [e.pointer, ...(e.members ?? [])]
  if (e.kind === 'operation' || e.kind === 'webhook') roots.push(join(parent(e.pointer), 'parameters'))
  return roots
}
