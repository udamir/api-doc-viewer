// A worker HandlerSession read from a fixture file of test/unit/fixtures/usage/ (the usage index tests call the
// worker's modules on it directly, as the handler does after a load).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { detectFormat, loadAdapter } from '../../src/formats/registry'
import { toDocument } from '../../src/worker/convert'
import { docSession, type HandlerSession } from '../../src/worker/docs'

export const FIXTURES = join(import.meta.dirname, '../unit/fixtures/usage')

let gen = 9000

/** a document of one input, as a `load` request makes it */
export async function sessionOf(input: Parameters<typeof toDocument>[0]): Promise<HandlerSession> {
  const document = await toDocument(input)
  const format = detectFormat(document)
  return docSession(document, format, await loadAdapter(format), ++gen)
}

/** a fixture file (`ops.yaml`, `books.graphql`, `shop.proto`, `person.schema.json`) loaded by its name */
export async function fixtureSession(name: string): Promise<HandlerSession> {
  return sessionOf({ text: readFileSync(join(FIXTURES, name), 'utf8'), name })
}

// ---- what the usage request does with the index (labels for the returned items only), for the index tests ----
import type { DocKey } from '../../src/worker/protocol'
import { reachOf, targetsOf, usageOf, usersOf } from '../../src/worker/usage'
import { placeOf } from '../../src/worker/usage-labels'

export interface UsesRow {
  id: string
  section?: string
  place: string
}
export interface UsersRow {
  id: string
  place: string
  places: number
}

const unitOfEntry = (ix: Awaited<ReturnType<typeof usageOf>>, id: string): number => {
  const k = ix.units.entries.findIndex((e) => e.id === id)
  if (k < 0) throw new Error(`no entry ${id}`)
  return k
}

/** the schemas an entry reaches (operation side), each with the place of its first use, in document order */
export async function usesOf(s: HandlerSession, id: string, doc: DocKey = 'after'): Promise<UsesRow[]> {
  const ix = await usageOf(s, doc)
  const k = unitOfEntry(ix, id)
  return reachOf(ix, k).map((r) => {
    const p = placeOf(s.format, s.docs[doc], ix.units.unitPtr[r.holder]!, ix.units.unitName[r.holder]!, r.site, r.holder === k)
    return { id: ix.units.entries[r.unit]!.id, ...(p.section !== undefined ? { section: p.section } : {}), place: p.place }
  })
}

/** the entries that use an entry directly (schema side): the place is read inside the user, as the item shows it */
export async function usedByOf(s: HandlerSession, id: string, doc: DocKey = 'after'): Promise<UsersRow[]> {
  const ix = await usageOf(s, doc)
  const k = unitOfEntry(ix, id)
  return usersOf(ix, k).map((u) => ({
    id: ix.units.entries[u.unit]!.id,
    place: placeOf(s.format, s.docs[doc], ix.units.unitPtr[u.unit]!, ix.units.unitName[u.unit]!, u.sites[0]!, true).place,
    places: u.sites.length,
  }))
}

/** the schemas a schema entry references directly (its `Uses schemas`): the place is read inside the viewed schema */
export async function usesDirectOf(s: HandlerSession, id: string, doc: DocKey = 'after'): Promise<UsersRow[]> {
  const ix = await usageOf(s, doc)
  const k = unitOfEntry(ix, id)
  return targetsOf(ix, k).map((t) => ({
    id: ix.units.entries[t.unit]!.id,
    place: placeOf(s.format, s.docs[doc], ix.units.unitPtr[k]!, ix.units.unitName[k]!, t.sites[0]!, true).place,
    places: t.sites.length,
  }))
}
