// Format adapters against every e2e spec: the outline, the entries every change is attributed to, and the entry views.
import { describe, expect, it } from 'vite-plus/test'
import { loadAdapter } from '../../../src/formats/registry'
import { debugIndex, handle } from '../../../src/worker/handle'
import { allSpecs } from '../../helpers/specs'

// Swagger 2.0 is refused on purpose (convert it to OpenAPI 3 first)
const refused = (id: string) => id.startsWith('openapi/2.0/')
const specs = allSpecs().filter((s) => !refused(s.id))

it('refuses Swagger 2.0 with an "unsupported" error', async () => {
  const swagger = allSpecs().find((s) => refused(s.id))!
  const res = await handle({ id: 1, type: 'load', input: swagger.after })
  expect(res).toMatchObject({ type: 'error', kind: 'unsupported' })
})

describe.each(specs.filter((s) => s.before))('changes of $id', ({ before, after }) => {
  it('attributes every change to entries that exist in an outline', async () => {
    const res = await handle({ id: 1, type: 'compare', before: before!, after })
    expect(res.type, res.type === 'error' ? res.message : '').toBe('compared')
    if (res.type !== 'compared') return
    const known = new Set([...Object.values(res.outlines)].flatMap((o) => [...o!.entries.keys()]))
    const unknown = debugIndex()!.changes.flatMap((c) => c.entries.filter((e) => !known.has(e)).map((e) => `${e} ← ${c.path}`))
    expect(unknown).toEqual([])
  })
})

describe.each(specs)('documentation of $id', ({ after }) => {
  it('outlines the document and opens every entry', async () => {
    const res = await handle({ id: 1, type: 'load', input: after })
    expect(res.type, res.type === 'error' ? res.message : '').toBe('loaded')
    if (res.type !== 'loaded') return
    const adapter = await loadAdapter(res.format)
    const outline = res.outlines.after!
    expect(outline.entries.size).toBeGreaterThan(0)
    for (const id of outline.entries.keys()) {
      const sl = await handle({ id: 2, type: 'slice', doc: 'after', entry: id })
      expect(sl.type).toBe('slice')
      if (sl.type === 'slice') expect(adapter.entry(sl.doc, id), id).toBeTruthy()
    }
    // every entry a group lists exists
    const walk = (gs: { entries: string[]; children: any[] }[]): string[] => gs.flatMap((g) => [...g.entries, ...walk(g.children)])
    const grouped = Object.values(outline.groups).flatMap((gs) => walk(gs))
    for (const id of grouped) expect(outline.entries.has(id), id).toBe(true)
  })
})
