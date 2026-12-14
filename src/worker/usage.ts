// The usage index of a document (design 002 D-08, D-09): one walk of each unit (an entry or a hoisted definition)
// records every `$ref` into another unit as an edge (from, to, site). The site is the pointer of the object holding the
// `$ref`, on the unit's side: a target no unit owns (an OpenAPI component response or parameter, an AsyncAPI channel) is
// walked as part of the unit, once per unit, and the edges found in it get the unit-side site plus the inner tail. The
// forward and reverse edges are kept as CSR arrays. Built in the worker on the first usage request of a document, in
// slices; labels are made only for the items a request returns (usage-labels.ts).
import { get, join, refToPointer } from '../core/pointer'
import type { HandlerSession } from './docs'
import { pause } from './lines'
import type { DocKey } from './protocol'
import { rootsOf, type Units, unitsOf } from './units'

export interface UsageIndex {
  units: Units
  /** edge i: unit from[i] uses unit to[i] at site[i] (the unit-side pointer of the object holding the `$ref`) */
  from: Int32Array
  to: Int32Array
  site: string[]
  /** the edges of unit k: fwdEdge[fwdStart[k]..fwdStart[k+1]) (from k), revEdge[revStart[k]..revStart[k+1]) (to k) */
  fwdStart: Int32Array
  fwdEdge: Int32Array
  revStart: Int32Array
  revEdge: Int32Array
  /** `#` references whose target is in no unit and not in this document (Protobuf imports in separate files, D-13) */
  ext: { from: Int32Array; target: string[]; site: string[] }
  /**
   * per unit: 1 for a hoisted definition that is no entry where it is hoisted from (a component parameter or response of
   * another file): walked as part of the units that use it, never a target (D-13)
   */
  transit: Uint8Array
  /** references skipped: not `#` (left unresolved by the bundler) */
  unresolved: number
  ms: number
}

/** how deep a walk goes (as search's) */
const MAX_DEPTH = 48
/** units walked between two pauses (documents with 20k+ entries exist) */
const SLICE_UNITS = 2000

const indexes = new WeakMap<HandlerSession, Map<DocKey, Promise<UsageIndex>>>()

async function build(s: HandlerSession, doc: DocKey): Promise<UsageIndex> {
  const t0 = performance.now()
  const d = s.docs[doc]
  const units = unitsOf(s, doc)
  const { entries, unitPtr, owned, ownerOf } = units
  const eFrom: number[] = []
  const eTo: number[] = []
  const eSite: string[] = []
  const xFrom: number[] = []
  const xTarget: string[] = []
  const xSite: string[] = []
  let unresolved = 0
  const N = unitPtr.length
  // a hoisted definition is a target only where the document's own outline makes it an entry (a schema, a message)
  const transit = new Uint8Array(N)
  if (N > entries.length) {
    const entryAt = new Set<string>()
    for (const e of s.adapter.outline(d).entries.values()) entryAt.add(e.pointer)
    for (let k = entries.length; k < N; k++) if (!entryAt.has(unitPtr[k]!)) transit[k] = 1
  }
  /** the transit targets this unit walked */
  let seen = new Set<string>()
  /** walk a value at `ptr` (its real pointer) whose unit-side pointer is `at` */
  const walk = (k: number, root: string, v: unknown, ptr: string, at: string, depth: number) => {
    if (depth > MAX_DEPTH || typeof v !== 'object' || v === null) return
    // another unit's definition is that unit's
    if (ptr !== root && owned.has(ptr)) return
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) walk(k, root, v[i], `${ptr}/${i}`, `${at}/${i}`, depth + 1)
      return
    }
    for (const kk in v) {
      if (kk === '$diff') continue
      const x = (v as Record<string, unknown>)[kk]
      if (kk === '$ref') {
        if (typeof x !== 'string') continue
        const t = x.startsWith('#') ? refToPointer(x) : undefined
        if (t === undefined) {
          unresolved++
          continue
        }
        const u = ownerOf(t)
        if (u !== undefined && !transit[u]) {
          // a self-reference is no edge
          if (u !== k) {
            eFrom.push(k)
            eTo.push(u)
            eSite.push(at)
          }
        } else if (t !== '' && !seen.has(t)) {
          // a target no unit owns: read as part of this unit, once, its sites mapped to this use
          seen.add(t)
          const tv = get(d, t)
          if (tv !== undefined) walk(k, t, tv, t, at, depth + 1)
          else {
            xFrom.push(k)
            xTarget.push(t)
            xSite.push(at)
          }
        }
        continue
      }
      if (typeof x === 'object' && x !== null) walk(k, root, x, join(ptr, kk), join(at, kk), depth + 1)
    }
  }
  for (let k = 0; k < N; k++) {
    if (transit[k]) continue
    seen = new Set()
    // an entry's pointer can be one of its members (a Protobuf `extend` block): each root once
    for (const r of k < entries.length ? new Set(rootsOf(entries[k]!)) : [unitPtr[k]!]) {
      const v = get(d, r)
      if (v !== undefined) walk(k, r, v, r, r, 0)
    }
    if ((k + 1) % SLICE_UNITS === 0) await pause()
  }
  const E = eFrom.length
  const from = Int32Array.from(eFrom)
  const to = Int32Array.from(eTo)
  const fwdStart = new Int32Array(N + 1)
  const revStart = new Int32Array(N + 1)
  for (let i = 0; i < E; i++) {
    fwdStart[from[i]! + 1]!++
    revStart[to[i]! + 1]!++
  }
  for (let k = 0; k < N; k++) {
    fwdStart[k + 1]! += fwdStart[k]!
    revStart[k + 1]! += revStart[k]!
  }
  const fwdEdge = new Int32Array(E)
  const revEdge = new Int32Array(E)
  const fp = fwdStart.slice(0, N)
  const rp = revStart.slice(0, N)
  // edges are in unit order, so each unit's forward and reverse lists stay in document order
  for (let i = 0; i < E; i++) {
    fwdEdge[fp[from[i]!]!++] = i
    revEdge[rp[to[i]!]!++] = i
  }
  return {
    units,
    from,
    to,
    site: eSite,
    fwdStart,
    fwdEdge,
    revStart,
    revEdge,
    ext: { from: Int32Array.from(xFrom), target: xTarget, site: xSite },
    transit,
    unresolved,
    ms: performance.now() - t0,
  }
}

/** the usage index of a document, built once per load on first use */
export function usageOf(s: HandlerSession, doc: DocKey): Promise<UsageIndex> {
  let m = indexes.get(s)
  if (!m) indexes.set(s, (m = new Map()))
  let p = m.get(doc)
  if (!p) m.set(doc, (p = build(s, doc)))
  return p
}

/** whether the usage index of a document was asked for (a test hook: it must stay unbuilt while the option is off) */
export const usageBuilt = (s: HandlerSession, doc: DocKey): boolean => indexes.get(s)?.has(doc) ?? false

/** entries that are never listed: they only carry transit sites */
const UNLISTED = new Set(['document', 'file'])

/**
 * Every unit k reaches through references, directly or through others, each once (k left out), depth first in
 * document order: the unit, the unit whose edge reached it first (`holder`) and that edge's site.
 */
export function reachOf(ix: UsageIndex, k: number): { unit: number; holder: number; site: string }[] {
  const out: { unit: number; holder: number; site: string }[] = []
  const entries = ix.units.entries
  const on = new Uint8Array(ix.units.unitPtr.length)
  on[k] = 1
  // a stack of [unit, next forward-edge position]
  const units: number[] = [k]
  const next: number[] = [ix.fwdStart[k]!]
  while (units.length) {
    const top = units.length - 1
    const x = units[top]!
    const j = next[top]!
    if (j >= ix.fwdStart[x + 1]!) {
      units.pop()
      next.pop()
      continue
    }
    next[top] = j + 1
    const e = ix.fwdEdge[j]!
    const t = ix.to[e]!
    if (on[t]) continue
    on[t] = 1
    const ent = entries[t]
    if (!ent || !UNLISTED.has(ent.kind)) out.push({ unit: t, holder: x, site: ix.site[e]! })
    units.push(t)
    next.push(ix.fwdStart[t]!)
  }
  return out
}

/**
 * The entries that use unit k directly, each once with the sites of its uses, in document order. Entries that only
 * carry transit sites (the document, a file) and hoisted definitions (listed in their home file) are left out.
 */
export function usersOf(ix: UsageIndex, k: number): { unit: number; sites: string[] }[] {
  const out: { unit: number; sites: string[] }[] = []
  const entries = ix.units.entries
  const at = new Map<number, string[]>()
  for (let j = ix.revStart[k]!; j < ix.revStart[k + 1]!; j++) {
    const e = ix.revEdge[j]!
    const u = ix.from[e]!
    const ent = entries[u]
    if (!ent || UNLISTED.has(ent.kind)) continue
    let sites = at.get(u)
    if (!sites) {
      at.set(u, (sites = []))
      out.push({ unit: u, sites })
    }
    sites.push(ix.site[e]!)
  }
  return out
}

/**
 * The units k uses directly (design 002 R-11: a schema's `Uses schemas`), each once with the sites of its uses, in
 * document order. Entries that only carry transit sites (the document, a file) are left out; hoisted units are kept (a
 * workspace reads them at their home entry).
 */
export function targetsOf(ix: UsageIndex, k: number): { unit: number; sites: string[] }[] {
  const out: { unit: number; sites: string[] }[] = []
  const entries = ix.units.entries
  const at = new Map<number, string[]>()
  for (let j = ix.fwdStart[k]!; j < ix.fwdStart[k + 1]!; j++) {
    const e = ix.fwdEdge[j]!
    const t = ix.to[e]!
    const ent = entries[t]
    if (ent && UNLISTED.has(ent.kind)) continue
    let sites = at.get(t)
    if (!sites) {
      at.set(t, (sites = []))
      out.push({ unit: t, sites })
    }
    sites.push(ix.site[e]!)
  }
  return out
}
