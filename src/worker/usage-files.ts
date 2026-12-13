// The workspace layer of the usage index (design 002 D-13). A definition hoisted from another file is listed in its home
// file: its home entry is the entry of that file whose pointer is the home pointer or its closest parent. Protobuf
// references that leave a file (the index's `ext` edges, an import in a separate file) resolve by pointer, which holds
// the fully-qualified name, over the entries of every file: a name declared in several files gives every home (Q-06).
// The maps are made once per load (the files' map) and document side, on first use.
import { entryKey, parseEntryKey } from '../core/files'
import { parent } from '../core/pointer'
import type { HandlerSession } from './docs'
import type { DocKey } from './protocol'
import { type UsageIndex, usageOf, usersOf } from './usage'

type Files = ReadonlyMap<string, HandlerSession>

/** a file's entries by pointer, per side */
const entryMaps = new WeakMap<HandlerSession, Map<DocKey, Map<string, string>>>()

function entriesByPointer(s: HandlerSession, doc: DocKey): Map<string, string> {
  let m = entryMaps.get(s)
  if (!m) entryMaps.set(s, (m = new Map()))
  let byPtr = m.get(doc)
  if (!byPtr) {
    byPtr = new Map()
    for (const e of s.outlines[doc]?.entries.values() ?? []) if (!byPtr.has(e.pointer)) byPtr.set(e.pointer, e.id)
    m.set(doc, byPtr)
  }
  return byPtr
}

/** the entry of a file that holds a pointer: the pointer's entry or its closest parent's (none: undefined) */
function entryHolding(s: HandlerSession, doc: DocKey, pointer: string): string | undefined {
  const byPtr = entriesByPointer(s, doc)
  for (let q = pointer; ; q = parent(q)) {
    const id = byPtr.get(q)
    if (id !== undefined) return id
    if (!q) return undefined
  }
}

/** the hoisted pointer a pointer is in (the pointer or a parent), if any */
function hoistedAt(s: HandlerSession, pointer: string): string | undefined {
  const h = s.hoisted
  if (!h?.size) return undefined
  for (let q = pointer; ; q = parent(q)) {
    if (h.has(q)) return q
    if (!q) return undefined
  }
}

/** the per-load maps: entries of every file by pointer (references that leave a file), hoisted copies by home entry */
interface Maps {
  /** pointer → the entry keys of the files that declare it there */
  byPointer: Map<string, string[]>
  /** a home entry key → the hoisted copies of it in other files: [file, hoisted pointer] */
  copies: Map<string, [string, string][]>
}

const mapsOf = new WeakMap<Files, Map<DocKey, Maps>>()

function maps(files: Files, doc: DocKey): Maps {
  let m = mapsOf.get(files)
  if (!m) mapsOf.set(files, (m = new Map()))
  let x = m.get(doc)
  if (x) return x
  x = { byPointer: new Map(), copies: new Map() }
  for (const [file, s] of files) {
    for (const [ptr, id] of entriesByPointer(s, doc)) {
      const keys = x.byPointer.get(ptr)
      if (keys) keys.push(entryKey(file, id))
      else x.byPointer.set(ptr, [entryKey(file, id)])
    }
  }
  for (const [file, s] of files)
    for (const h of s.hoisted?.keys() ?? [])
      for (const home of homeEntry(files, file, h, doc)) {
        const list = x.copies.get(home)
        if (list) list.push([file, h])
        else x.copies.set(home, [[file, h]])
      }
  m.set(doc, x)
  return x
}

/**
 * The entry keys (`file:entry`) that hold a pointer of a file's document: a hoisted definition's home entry; else the
 * file's own entry; else (a reference that leaves the file) the entries of the files that declare that pointer, several
 * on ambiguity. None: the home is no entry (a component parameter or response: transit only) or no file declares it.
 */
export function homeEntry(files: Files, file: string, pointer: string, doc: DocKey = 'after'): string[] {
  const s = files.get(file)
  if (!s) return []
  const h = hoistedAt(s, pointer)
  if (h !== undefined) {
    const home = s.hoisted!.get(h)!
    const i = home.indexOf('#')
    const hf = home.slice(0, i)
    const hs = files.get(hf)
    const id = hs ? entryHolding(hs, doc, home.slice(i + 1) + pointer.slice(h.length)) : undefined
    return id !== undefined ? [entryKey(hf, id)] : []
  }
  const own = entryHolding(s, doc, pointer)
  if (own !== undefined && s.docs[doc] !== undefined) return [entryKey(file, own)]
  return (maps(files, doc).byPointer.get(pointer) ?? []).filter((k) => parseEntryKey(k).file !== file)
}

const unitMaps = new WeakMap<UsageIndex, Map<string, number>>()

/** the unit of an entry id in an index */
export function unitOf(ix: UsageIndex, id: string): number | undefined {
  let m = unitMaps.get(ix)
  if (!m) {
    m = new Map()
    ix.units.entries.forEach((e, k) => {
      if (!m!.has(e.id)) m!.set(e.id, k)
    })
    unitMaps.set(ix, m)
  }
  return m.get(id)
}

/** the users of each entry key through references that leave a file: [user file, user unit, site] */
const extUsersOf = new WeakMap<Files, Map<DocKey, Promise<Map<string, [string, number, string][]>>>>()

/** the entry keys the external references of the files' documents point at, with the user of each */
export function externalTargets(files: Files, doc: DocKey): Promise<Map<string, [string, number, string][]>> {
  let m = extUsersOf.get(files)
  if (!m) extUsersOf.set(files, (m = new Map()))
  let p = m.get(doc)
  if (!p) {
    p = (async () => {
      const out = new Map<string, [string, number, string][]>()
      const byPointer = maps(files, doc).byPointer
      for (const [file, s] of files) {
        if (s.docs[doc] === undefined) continue
        const ix = await usageOf(s, doc)
        const { from, target, site } = ix.ext
        for (let i = 0; i < from.length; i++) {
          const u = from[i]!
          const ent = ix.units.entries[u]
          if (!ent || ent.kind === 'document' || ent.kind === 'file') continue
          for (const home of byPointer.get(target[i]!) ?? []) {
            if (parseEntryKey(home).file === file) continue
            const list = out.get(home)
            if (list) list.push([file, u, site[i]!])
            else out.set(home, [[file, u, site[i]!]])
          }
        }
      }
      return out
    })()
    m.set(doc, p)
  }
  return p
}

/**
 * The users of an entry of a file across the files of the workspace, by entry key, each with the sites of its uses: the
 * file's own users, the users of its hoisted copies in other files, the users through references that leave a file.
 */
export async function workspaceUsers(
  files: Files,
  file: string,
  entry: string,
  doc: DocKey,
): Promise<{ entry: string; sites: string[] }[]> {
  const s = files.get(file)
  if (!s || s.docs[doc] === undefined) return []
  const out = new Map<string, string[]>()
  const add = (key: string, sites: string[]) => {
    const have = out.get(key)
    if (have) have.push(...sites)
    else out.set(key, [...sites])
  }
  const ix = await usageOf(s, doc)
  const k = unitOf(ix, entry)
  if (k !== undefined) for (const u of usersOf(ix, k)) add(entryKey(file, ix.units.entries[u.unit]!.id), u.sites)
  const key = entryKey(file, entry)
  for (const [g, h] of maps(files, doc).copies.get(key) ?? []) {
    const gs = files.get(g)!
    const gx = await usageOf(gs, doc)
    const u = gx.units.unitAt.get(h)
    if (u === undefined) continue
    for (const x of usersOf(gx, u)) add(entryKey(g, gx.units.entries[x.unit]!.id), x.sites)
  }
  for (const [g, u, site] of (await externalTargets(files, doc)).get(key) ?? []) {
    const gx = await usageOf(files.get(g)!, doc)
    add(entryKey(g, gx.units.entries[u]!.id), [site])
  }
  return [...out].map(([e, sites]) => ({ entry: e, sites }))
}
