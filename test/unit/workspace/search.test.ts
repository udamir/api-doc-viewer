// Search over the whole document (src/worker/search.ts) through the session: what is indexed per entry and kind of
// text, entries owning their definitions, a comparison's two versions joined, limits, cancel, a workspace's files.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { MULTI_AFTER, MULTI_BEFORE, MULTI_PAIRS } from '../../../docs/.vitepress/examples/multi-example'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createSession, type Session } from '../../../src/session/session'

const sessions: Session[] = []
const open = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  sessions.push(s)
  await s.whenReady()
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})
const pets = async () => open(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
const petsDiff = async () => {
  const e = EXAMPLES.find((x) => x.id === 'openapi')!
  return open({ before: await e.before!(), after: await e.after() })
}

describe('the index', () => {
  it('names, types, descriptions, values; a field found once, under the schema that has it', async () => {
    const s = await pets()
    const r = await s.search('vaccinated')
    expect(r.hits.map((h) => [h.entry, h.field, h.pointer])).toEqual([
      ['schema Pet', 'name', '/components/schemas/Pet/properties/vaccinated'],
    ])
    const d = await s.search('A paged array')
    expect(d.hits[0]).toMatchObject({ entry: 'GET /pets', field: 'description', path: 'responses › 200 › description' })
    const v = await s.search('fish')
    expect(v.hits.map((h) => [h.entry, h.field])).toContainEqual(['schema Kind', 'value'])
  })

  it('a $ref names its target: a type hit at the reference', async () => {
    const s = await pets()
    const r = await s.search({ text: 'NewPet', in: ['type'] })
    expect(r.hits.map((h) => h.entry)).toContain('POST /pets')
  })

  it('the kinds searched, whole words, case', async () => {
    const s = await pets()
    const all = await s.search('pet')
    const names = await s.search({ text: 'pet', in: ['name'] })
    expect(names.total).toBeLessThan(all.total)
    expect(names.hits.every((h) => h.field === 'name')).toBe(true)
    const whole = await s.search({ text: 'pet', wholeWord: true })
    expect(whole.total).toBeLessThan(all.total)
    expect((await s.search({ text: 'PET', caseSensitive: true })).total).toBe(0)
  })

  it('limits: per entry and in all, the totals exact', async () => {
    const s = await pets()
    const all = await s.search('e')
    expect(all.total).toBeGreaterThan(0)
    const few = await s.search('pe', { limit: 3, perEntry: 1 })
    expect(few.hits.length).toBeLessThanOrEqual(3)
    expect(few.truncated).toBe(true)
    expect(new Set(few.hits.map((h) => h.entry)).size).toBe(few.hits.length)
    expect(few.total).toBe((await s.search('pe')).total)
  })

  it('a search is cancelled', async () => {
    const s = await pets()
    const q = s.search('pet')
    q.cancel()
    await expect(q).rejects.toMatchObject({ kind: 'cancelled' })
    // the next one runs
    expect((await s.search('pet')).total).toBeGreaterThan(0)
  })
})

describe('a comparison', () => {
  it('both versions joined: the same text once (both), a text of one version with its side and change', async () => {
    const s = await petsDiff()
    const r = await s.search('pet')
    expect(r.hits.some((h) => h.side === 'both')).toBe(true)
    const sides = new Set(r.hits.map((h) => h.side))
    expect(sides.has('before') || sides.has('after')).toBe(true)
    const changed = r.hits.find((h) => h.change)
    expect(changed?.change?.type).toBeDefined()
    // one version only
    const after = await s.search('pet', { mode: 'after' })
    expect(after.hits.every((h) => h.side === undefined)).toBe(true)
  })
})

describe('a workspace', () => {
  it('every file searched; hits by entry key with their file; a shared definition found in its own file only', async () => {
    const s = await open({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const r = await s.search('category')
    expect(r.hits.map((h) => [h.entry, h.file, h.side])).toEqual([['common:schema Pet', 'common', 'after']])
    const e = await s.search('email')
    // a channel no entry owns: its texts are the operation's that uses it
    expect(e.hits.map((h) => h.entry)).toEqual(['events:op:onPetAdopted'])
    const k = await s.search('kind')
    expect(new Set(k.hits.map((h) => h.file))).toEqual(new Set(['shop', 'common']))
    // a hit's pointer is located in its entry's lines
    const at = await s.locate(r.hits[0]!.entry, r.hits[0]!.pointer)
    expect(at.key).toMatch(/^L\d+$/)
  })
})
