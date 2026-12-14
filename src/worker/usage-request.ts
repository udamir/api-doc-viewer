// The `usage` request (design 002 D-11, D-12, D-13, R-11): the links of one entry on one side of a document, in sections
// by kind of link, never mixed. An operation has one section, `uses`: the schema entries it reaches (each once, at its
// first use). A schema has three: `uses` (the schemas it references directly), `usedInOperations` and `usedInSchemas`
// (the entries that use it directly), each item with its first place and the number of places. In a comparison's
// `diff` mode each section of the before and after sides is diffed as a set on the entries it names, the before side's
// ids mapped to the merged document's through its renames. A workspace follows hoisted definitions to their home entries
// and references that leave a file to the files that declare them; it answers with entry keys. Labels are made for the
// returned items only.
import { entryKey, parseEntryKey } from '../core/files'
import { usageDirection } from '../core/usage-kinds'
import { isObject, join, META, segments } from '../core/pointer'
import type { HandlerSession } from './docs'
import type { DocKey, ErrorResponse, Request, UsageItem, UsageLink, UsageResponse, UsageSection } from './protocol'
import { reachOf, targetsOf, type UsageIndex, usageOf, usersOf } from './usage'
import { homeEntry, unitOf, workspaceUsers } from './usage-files'
import { placeOf } from './usage-labels'

type UsageRequest = Extract<Request, { type: 'usage' }>
type Files = ReadonlyMap<string, HandlerSession>
type Side = 'before' | 'after'

const UNLISTED = new Set(['document', 'file'])

/** an item before the compare marks: its entry (id, or a workspace's entry key), place and section, places */
type Item = Omit<UsageItem, 'change'>
/** the lists of one side, by kind of link */
type Lists = Partial<Record<UsageLink, Item[]>>

/** the sections of each kind of entry, in order */
const OPERATION: UsageLink[] = ['uses']
const SCHEMA: UsageLink[] = ['uses', 'usedInOperations', 'usedInSchemas']

/** the answer to a `usage` request; `files`: the sessions of a workspace by file id */
export async function handleUsage(req: UsageRequest, s: HandlerSession, files: Files): Promise<UsageResponse | ErrorResponse> {
  const t0 = performance.now()
  const done = (sections: UsageSection[]): UsageResponse => ({
    id: req.id,
    type: 'usage',
    sections,
    added: sections.reduce((n, x) => n + x.added, 0),
    removed: sections.reduce((n, x) => n + x.removed, 0),
    ms: performance.now() - t0,
  })
  const e = s.outlines[req.doc]?.entries.get(req.entry)
  if (!e) return done([])
  const direction = usageDirection(e.kind)
  if (direction === 'none') return done([])
  const links = direction === 'uses' ? OPERATION : SCHEMA
  const ws = req.file !== undefined ? files : undefined
  const file = req.file
  const lists = async (side: DocKey, id: string): Promise<Lists> =>
    direction === 'uses'
      ? { uses: await usesOf(s, side, id, ws, file) }
      : { uses: await targetsOfEntry(s, side, id, ws, file), ...(await usedByOf(s, side, id, ws, file)) }
  if (req.doc !== 'merged') {
    const l = await lists(req.doc, req.entry)
    return done(links.map((link) => ({ link, items: l[link] ?? [], added: 0, removed: 0 })))
  }
  // a comparison: each side's lists, their entries named as the merged document names them, diffed as sets (D-12)
  const sideLists = async (side: Side): Promise<Lists> => {
    const id = sideIdOf(s, side, req.entry)
    if (id === undefined || s.docs[side] === undefined) return {}
    const l = await lists(side, id)
    const out: Lists = {}
    for (const link of links) out[link] = (l[link] ?? []).map((it) => ({ ...it, entry: mergedKey(s, side, it.entry, ws) }))
    return out
  }
  const [before, after] = await Promise.all([sideLists('before'), sideLists('after')])
  return done(links.map((link) => diffed(link, before[link] ?? [], after[link] ?? [])))
}

/** one section of a comparison: the after side's items, added ones marked, then the removed ones (D-12) */
function diffed(link: UsageLink, before: Item[], after: Item[]): UsageSection {
  const had = new Set(before.map((i) => i.entry))
  const has = new Set(after.map((i) => i.entry))
  const items: UsageItem[] = after.map((i) => (had.has(i.entry) ? i : { ...i, change: 'added' as const }))
  for (const i of before) if (!has.has(i.entry)) items.push({ ...i, change: 'removed' })
  const added = items.reduce((n, i) => n + (i.change === 'added' ? 1 : 0), 0)
  return { link, items, added, removed: items.length - after.length }
}

/** where a user of a schema is listed: operations, or schemas (every other kind that uses it) */
const userLink = (kind: string): UsageLink => (usageDirection(kind) === 'uses' ? 'usedInOperations' : 'usedInSchemas')

/** the schema entries an entry reaches, each once at its first use, in document order */
async function usesOf(s: HandlerSession, doc: DocKey, id: string, ws: Files | undefined, file: string | undefined): Promise<Item[]> {
  const ix = await usageOf(s, doc)
  const k = unitOf(ix, id)
  if (k === undefined) return []
  if (!ws || file === undefined) {
    // a nested item (reached through another schema) is grouped with the item that leads to it
    const groups = new Map<number, string>()
    return reachOf(ix, k).map((r) => {
      const p = placeAt(s, doc, ix, r.holder, r.site, r.holder === k)
      const section = (r.holder === k ? undefined : groups.get(r.holder)) ?? groupOf(p)
      groups.set(r.unit, section)
      return { entry: ix.units.entries[r.unit]!.id, place: p.place, section }
    })
  }
  return workspaceReach(ws, doc, file, s, ix, k)
}

/** the entries that use an entry directly, each with its first place and the number of places, by kind of user */
async function usedByOf(s: HandlerSession, doc: DocKey, id: string, ws: Files | undefined, file: string | undefined): Promise<Lists> {
  const out: Required<Pick<Lists, 'usedInOperations' | 'usedInSchemas'>> = { usedInOperations: [], usedInSchemas: [] }
  const put = (kind: string, it: Item) => out[userLink(kind) as 'usedInOperations' | 'usedInSchemas'].push(it)
  const places = (n: number) => (n > 1 ? { places: n } : {})
  if (!ws || file === undefined) {
    const ix = await usageOf(s, doc)
    const k = unitOf(ix, id)
    if (k === undefined) return out
    for (const u of usersOf(ix, k)) {
      const ent = ix.units.entries[u.unit]!
      const p = placeAt(s, doc, ix, u.unit, u.sites[0]!, true)
      put(ent.kind, { entry: ent.id, place: p.place, ...places(u.sites.length) })
    }
    return out
  }
  for (const u of await workspaceUsers(ws, file, id, doc)) {
    const k = parseEntryKey(u.entry)
    const us = ws.get(k.file!)!
    const ix = await usageOf(us, doc)
    const unit = unitOf(ix, k.entry)!
    const p = placeAt(us, doc, ix, unit, u.sites[0]!, true)
    put(ix.units.entries[unit]!.kind, { entry: u.entry, place: p.place, ...places(u.sites.length) })
  }
  return out
}

/**
 * The schemas a schema entry references directly (its `Uses schemas`, R-11), each once with its first place (inside the
 * viewed schema) and the number of places. A workspace reads a hoisted definition at its home entry (none: left out) and
 * a reference that leaves the file at every file that declares it.
 */
async function targetsOfEntry(
  s: HandlerSession,
  doc: DocKey,
  id: string,
  ws: Files | undefined,
  file: string | undefined,
): Promise<Item[]> {
  const ix = await usageOf(s, doc)
  const k = unitOf(ix, id)
  if (k === undefined) return []
  const n = ix.units.entries.length
  const out: Item[] = []
  const at = new Map<string, Item>()
  const self = ws && file !== undefined ? entryKey(file, id) : id
  const add = (entry: string, site: string, count = 1) => {
    if (entry === self) return
    const have = at.get(entry)
    if (have) {
      have.places = (have.places ?? 1) + count
      return
    }
    const it: Item = { entry, place: placeAt(s, doc, ix, k, site, true).place, ...(count > 1 ? { places: count } : {}) }
    at.set(entry, it)
    out.push(it)
  }
  for (const t of targetsOf(ix, k)) {
    if (t.unit < n)
      add(
        ws && file !== undefined ? entryKey(file, ix.units.entries[t.unit]!.id) : ix.units.entries[t.unit]!.id,
        t.sites[0]!,
        t.sites.length,
      )
    else if (ws && file !== undefined)
      for (const key of homeEntry(ws, file, ix.units.unitPtr[t.unit]!, doc)) add(key, t.sites[0]!, t.sites.length)
  }
  if (ws && file !== undefined) {
    const { from, target, site } = ix.ext
    for (let i = 0; i < from.length; i++) if (from[i] === k) for (const key of homeEntry(ws, file, target[i]!, doc)) add(key, site[i]!)
  }
  return out
}

/**
 * The group of an item the viewed entry reaches at its own site (design 002 D-05, D-17): the section its head names
 * (`Parameters`), else the head of its place (`Response 200`, `Request body`)
 */
const groupOf = (p: Omit<Item, 'entry'>): string => p.section ?? p.place.split(' · ')[0]!

/** the place of a site in a holder unit */
function placeAt(s: HandlerSession, doc: DocKey, ix: UsageIndex, holder: number, site: string, viewed: boolean): Omit<Item, 'entry'> {
  const p = placeOf(s.format, s.docs[doc], ix.units.unitPtr[holder]!, ix.units.unitName[holder]!, site, viewed)
  return p.section !== undefined ? { section: p.section, place: p.place } : { place: p.place }
}

/**
 * The reach of an entry across the files of a workspace: depth first over (file, unit), a hoisted definition read at
 * its home entry (none: walked through, never listed), a reference that leaves a file at every file that declares it.
 */
async function workspaceReach(ws: Files, doc: DocKey, file: string, s: HandlerSession, ix: UsageIndex, k: number): Promise<Item[]> {
  interface Node {
    file: string
    s: HandlerSession
    ix: UsageIndex
    unit: number
  }
  const out: Item[] = []
  const seen = new Set<string>()
  const listed = new Set<string>()
  const start: Node = { file, s, ix, unit: k }
  seen.add(`${file}\n${k}`)
  /** the nodes a target pointer of a file leads to: its home entries (several on ambiguity) */
  const nodesAt = async (f: string, pointer: string): Promise<{ node: Node; key: string }[]> => {
    const res: { node: Node; key: string }[] = []
    for (const key of homeEntry(ws, f, pointer, doc)) {
      const p = parseEntryKey(key)
      const hs = ws.get(p.file!)
      if (!hs || hs.docs[doc] === undefined) continue
      const hx = await usageOf(hs, doc)
      const u = unitOf(hx, p.entry)
      if (u !== undefined) res.push({ node: { file: p.file!, s: hs, ix: hx, unit: u }, key })
    }
    return res
  }
  /** `group`: the group of the items found under `x` (unset at the viewed entry: each its own) */
  const visit = async (x: Node, group?: string): Promise<void> => {
    const steps: { to: { node: Node; key?: string }[]; site: string }[] = []
    const xi = x.ix
    for (let j = xi.fwdStart[x.unit]!; j < xi.fwdStart[x.unit + 1]!; j++) {
      const e = xi.fwdEdge[j]!
      const t = xi.to[e]!
      const site = xi.site[e]!
      if (t < xi.units.entries.length)
        steps.push({ to: [{ node: { ...x, unit: t }, key: entryKey(x.file, xi.units.entries[t]!.id) }], site })
      else {
        const homes = await nodesAt(x.file, xi.units.unitPtr[t]!)
        // a hoisted definition with no home entry: walked through here, not listed
        steps.push({ to: homes.length ? homes : [{ node: { ...x, unit: t } }], site })
      }
    }
    const { from, target, site } = xi.ext
    for (let i = 0; i < from.length; i++) if (from[i] === x.unit) steps.push({ to: await nodesAt(x.file, target[i]!), site: site[i]! })
    for (const step of steps)
      for (const { node, key } of step.to) {
        const id = `${node.file}\n${node.unit}`
        if (seen.has(id)) continue
        seen.add(id)
        const ent = node.ix.units.entries[node.unit]
        const listing = key !== undefined && !listed.has(key) && !(ent && UNLISTED.has(ent.kind))
        // labels for the listed items only, and at the viewed entry (its sites name the groups)
        const p =
          listing || group === undefined
            ? placeAt(x.s, doc, xi, x.unit, step.site, x.file === start.file && x.unit === start.unit)
            : undefined
        const g = group ?? groupOf(p!)
        if (listing) {
          listed.add(key!)
          out.push({ entry: key!, place: p!.place, section: g })
        }
        await visit(node, g)
      }
  }
  await visit(start)
  return out
}

// ---------------------------------------------------------------------------------- the entry ids of a comparison

/** per session: each side's entry ids as the merged document names them, and back */
const idMaps = new WeakMap<HandlerSession, Record<Side, { toMerged: Map<string, string>; fromMerged: Map<string, string> }>>()

/** a before pointer in the merged document: renamed keys followed through the merged document's rename marks */
function mergedPointer(merged: unknown, p: string): string | undefined {
  let cur: unknown = merged
  let out = ''
  for (const seg of segments(p)) {
    if (Array.isArray(cur)) {
      cur = cur[Number(seg)]
      out = join(out, seg)
      continue
    }
    if (!isObject(cur)) return undefined
    let key = seg
    if (!(seg in cur)) {
      const meta = cur[META]
      const renamed = isObject(meta)
        ? Object.entries(meta).find(([, m]) => isObject(m) && m.action === 'rename' && m.replaced === seg)?.[0]
        : undefined
      if (renamed === undefined) return undefined
      key = renamed
    }
    cur = cur[key]
    out = join(out, key)
  }
  return out
}

function idsOf(s: HandlerSession) {
  let m = idMaps.get(s)
  if (m) return m
  const merged = s.outlines.merged
  const byPtr = new Map<string, string>()
  for (const e of merged?.entries.values() ?? []) if (!byPtr.has(e.pointer)) byPtr.set(e.pointer, e.id)
  const side = (k: Side) => {
    const toMerged = new Map<string, string>()
    const fromMerged = new Map<string, string>()
    for (const e of s.outlines[k]?.entries.values() ?? []) {
      const p = k === 'before' ? mergedPointer(s.docs.merged, e.pointer) : e.pointer
      const id = (p !== undefined ? byPtr.get(p) : undefined) ?? (merged?.entries.has(e.id) ? e.id : undefined)
      if (id === undefined) continue
      toMerged.set(e.id, id)
      if (!fromMerged.has(id)) fromMerged.set(id, e.id)
    }
    return { toMerged, fromMerged }
  }
  m = { before: side('before'), after: side('after') }
  idMaps.set(s, m)
  return m
}

/** the id a side gives a merged entry (none: the entry is not on that side) */
const sideIdOf = (s: HandlerSession, side: Side, merged: string): string | undefined => idsOf(s)[side].fromMerged.get(merged)

/** an item's entry (an id, or a workspace's entry key) as the merged document names it */
function mergedKey(s: HandlerSession, side: Side, entry: string, ws: Files | undefined): string {
  if (!ws) return idsOf(s)[side].toMerged.get(entry) ?? entry
  const k = parseEntryKey(entry)
  const fs = k.file !== undefined ? ws.get(k.file) : undefined
  if (!fs) return entry
  const id = idsOf(fs)[side].toMerged.get(k.entry)
  return id !== undefined ? entryKey(k.file!, id) : entry
}
