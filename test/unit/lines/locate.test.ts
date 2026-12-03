// The worker's `locate` request (src/worker/lines.ts): a change's merged pointer → the line of the entry that draws it.
// Every change of every e2e comparison is located; how each lands is counted, and the share that lands on a line of
// its own (not the entry's first line) is kept from going down.
import { describe, expect, it } from 'vite-plus/test'
import type { ApiInput, ChangeGroup } from '../../../src/core/types'
import { hydrateSummary } from '../../../src/core/diff-index'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines } from '../../../src/lines/entry-lines'
import type { Line } from '../../../src/lines/model'
import { handle } from '../../../src/worker/handle'
import { sessionSource } from '../../helpers/fixture-lines'
import { dropProductions } from '../../../src/worker/lines'
import type { LocatedResponse, Request } from '../../../src/worker/protocol'
import { allSpecs } from '../../helpers/specs'

let seq = 1000
const ask = async <T>(req: Omit<Request, 'id'> | Record<string, unknown>): Promise<T> =>
  (await handle({ ...req, id: ++seq } as Request)) as T

type How = NonNullable<LocatedResponse['how']>
interface Tally {
  changes: number
  how: Record<How, number>
  /** found after opening a part not laid out (the first such change) */
  opened: number
  openedAt?: string
  none: string[]
  /** changes that land on the entry's first line only */
  entryOnly: string[]
  /** changes of a named property (`property \`x\``) located on a line of their own, and those whose line names it */
  named: number
  namedRight: number
  wrong: string[]
}

/** locate every change of every changed entry of a comparison, as the viewer does (opening the parts it is told to) */
async function locateAll(before: ApiInput, after: ApiInput, t: Tally, id: string): Promise<void> {
  dropProductions()
  const res = await handle({ id: ++seq, type: 'compare', before, after })
  if (res.type !== 'compared') return
  const src = sessionSource(res.format, await loadAdapter(res.format), res.outlines, hydrateSummary(res.summary))
  const linesOf = new Map<string, Line[]>()
  for (const [entry, s] of res.summary.entries) {
    if (!s.changes.length || !res.outlines.merged?.entries.has(entry)) continue
    const g = await ask<{ groups: [string, ChangeGroup[]][] }>({ type: 'changes', entries: [entry] })
    const opened: string[] = []
    for (const grp of g.groups[0]![1]) {
      if (!grp.pointers.length) continue
      t.changes++
      const req = () => ask<LocatedResponse>({ type: 'locate', doc: 'merged', entry, opened: [...opened], pointers: grp.pointers })
      let r = await req()
      let n = 0
      for (; r.open && n < 8; n++) {
        opened.push(r.open)
        r = await req()
      }
      if (!r.key || !r.how) {
        t.none.push(`${id} ${entry}: ${grp.description} @ ${grp.pointers[0]}`)
        continue
      }
      t.how[r.how]++
      if (n) {
        t.opened++
        t.openedAt ??= `${id} ${entry} ${grp.description}`
      }
      // precision: a change of a named property lands on a line that names it (entries without parts opened)
      const prop = /property `([^`]+)`/.exec(grp.description)?.[1]?.split('.').pop()
      const e = res.outlines.merged!.entries.get(entry)!
      if (prop && !n && !opened.length && r.part === undefined && (r.how === 'exact' || r.how === 'container')) {
        if (!linesOf.has(entry)) linesOf.set(entry, (await buildEntryLines(src, e, { key: 'merged' }))?.lines ?? [])
        const l = linesOf.get(entry)![Number(r.key.slice(1))]
        t.named++
        if (l?.tokens.some((x) => x.text === prop || x.text.includes(prop))) t.namedRight++
        else t.wrong.push(`${id} ${entry}: ${grp.description} → ${l?.tokens.map((x) => x.text).join(' ')}`)
      }
      if (r.how === 'entry') t.entryOnly.push(`${id} ${entry}: ${grp.description} @ ${grp.pointers[0]}`)
    }
  }
}

describe('locate: a change → its line', () => {
  it('every change of the e2e comparisons lands on a line', { timeout: 300_000 }, async () => {
    const t: Tally = {
      changes: 0,
      how: { exact: 0, container: 0, inside: 0, reference: 0, entry: 0 },
      opened: 0,
      none: [],
      entryOnly: [],
      named: 0,
      namedRight: 0,
      wrong: [],
    }
    for (const spec of allSpecs()) if (spec.before) await locateAll(spec.before, spec.after, t, spec.id)
    const own = t.changes - t.how.entry - t.none.length
    const line = `locate: ${t.changes} changes · ${Object.entries(t.how)
      .map(([k, v]) => `${v} ${k}`)
      .join(
        ' · ',
      )} · ${t.none.length} not found · ${t.opened} after opening a part · ${((own / t.changes) * 100).toFixed(1)} % on a line of their own · named properties: ${t.namedRight} of ${t.named} on a line that names them`
    if (process.env.LOCATE_REPORT) {
      const fs = await import('node:fs')
      fs.writeFileSync(
        process.env.LOCATE_REPORT,
        [
          line,
          `first opened: ${t.openedAt}`,
          '',
          'entry line only:',
          ...t.entryOnly,
          '',
          'not found:',
          ...t.none,
          '',
          'named property elsewhere:',
          ...t.wrong,
        ].join('\n'),
      )
    }
    expect(t.changes).toBeGreaterThan(1000)
    // every change lands on a line; at least 97 % on a line of their own
    expect(t.none).toEqual([])
    expect(own / t.changes).toBeGreaterThan(0.97)
    expect(t.named).toBeGreaterThan(100)
    // the rest land on the line that holds them: a type shown above, a payload drawn closed
    expect(t.namedRight / t.named).toBeGreaterThan(0.88)
  })
})

describe('locate in documentation', () => {
  it(
    "the changes of the e2e comparisons that the after version has, located in the after version's lines",
    { timeout: 300_000 },
    async () => {
      const how: Record<string, number> = { exact: 0, container: 0, inside: 0, reference: 0, entry: 0 }
      let n = 0
      let none = 0
      let opened = 0
      const entryOnly: string[] = []
      for (const spec of allSpecs()) {
        if (!spec.before) continue
        dropProductions()
        const res = await handle({ id: ++seq, type: 'compare', before: spec.before, after: spec.after })
        if (res.type !== 'compared') continue
        for (const [entry, s] of res.summary.entries) {
          // documentation of the after version: entries it has, changes that are in it (not removals)
          if (!s.changes.length || s.status === 'removed' || !res.outlines.after?.entries.has(entry)) continue
          const g = await ask<{ groups: [string, ChangeGroup[]][] }>({ type: 'changes', entries: [entry] })
          const open: string[] = []
          for (const grp of g.groups[0]![1]) {
            if (!grp.pointers.length || grp.action === 'remove') continue
            n++
            const req = () => ask<LocatedResponse>({ type: 'locate', doc: 'after', entry, opened: [...open], pointers: grp.pointers })
            let r = await req()
            let k = 0
            for (; r.open && k < 8; k++) {
              open.push(r.open)
              r = await req()
            }
            if (k) opened++
            if (!r.key || !r.how) none++
            else how[r.how]!++
            if (r.how === 'entry') entryOnly.push(`${spec.id} ${entry}: ${grp.description}`)
          }
        }
      }
      const own = n - how.entry! - none
      const line = `locate (documentation): ${n} changes · ${Object.entries(how)
        .map(([k, v]) => `${v} ${k}`)
        .join(' · ')} · ${none} not found · ${opened} after opening a part · ${((own / n) * 100).toFixed(1)} % on a line of their own`
      if (process.env.LOCATE_REPORT)
        (await import('node:fs')).writeFileSync(process.env.LOCATE_REPORT + '.docs', [line, ...entryOnly].join('\n'))
      expect(n).toBeGreaterThan(800)
      expect(none).toBe(0)
      expect(own / n).toBeGreaterThan(0.95)
    },
  )
})

describe("the overview table's requests", () => {
  const doc = {
    openapi: '3.1.0',
    info: { title: 'Facts', version: '1' },
    paths: {
      '/items/{id}': {
        description: 'The path item says *this*.',
        parameters: [{ name: 'trace', in: 'query' }],
        get: {
          summary: 'Get item',
          description: 'Reads **one** item, see [the docs](https://example.com).\n\n```\nGET /items/1\n```',
          parameters: [
            { name: 'id', in: 'path', required: true },
            { name: 'fields', in: 'query' },
            { $ref: '#/components/parameters/Expand' },
          ],
        },
        put: { summary: 'Put item', parameters: [{ name: 'trace', in: 'header' }] },
      },
    },
    components: { parameters: { Expand: { name: 'expand', in: 'query', required: true } } },
  }

  it("facts: a description as text, the query parameters (required first, references followed, the path item's too)", async () => {
    await handle({ id: ++seq, type: 'load', input: { document: doc } })
    const r = await ask<{ facts: [string, { d?: string; q?: [string, boolean][] }][] }>({ type: 'facts', doc: 'after' })
    const f = new Map(r.facts)
    expect(f.get('GET /items/{id}')).toEqual({
      d: 'Reads one item, see the docs. GET /items/1',
      q: [
        ['expand', true],
        ['fields', false],
        ['trace', false],
      ],
    })
    // no description of its own: the path item's; its own header `trace` is another parameter than the query `trace`
    expect(f.get('PUT /items/{id}')).toEqual({ d: 'The path item says this.', q: [['trace', false]] })
  })

  it('facts: GraphQL arguments (non-null without a default are required)', async () => {
    await handle({
      id: ++seq,
      type: 'load',
      input: { graphql: 'type Query {\n  "Find books"\n  books(first: Int!, after: String, sort: String! = "title"): [String]\n}' },
    })
    const r = await ask<{ facts: [string, { d?: string; q?: [string, boolean][] }][] }>({ type: 'facts', doc: 'after' })
    const books = r.facts.find(([id]) => id.endsWith('books'))![1]
    expect(books.d).toBe('Find books')
    expect(books.q).toEqual([
      ['first', true],
      ['after', false],
      ['sort', false],
    ])
  })

  it('changes: the change list of entries without building their lines', async () => {
    const after = structuredClone(doc) as any
    after.paths['/items/{id}'].get.parameters[1].required = true
    await handle({ id: ++seq, type: 'compare', before: { document: doc }, after: { document: after } })
    const r = await ask<{ groups: [string, ChangeGroup[]][] }>({ type: 'changes', entries: ['GET /items/{id}', 'PUT /items/{id}'] })
    expect(r.groups.map(([id, g]) => [id, g.length])).toEqual([
      ['GET /items/{id}', 1],
      ['PUT /items/{id}', 0],
    ])
    const g = r.groups[0]![1][0]!
    expect(g.type).toBe('breaking')
    // and locate puts it on the parameter's line
    const res = await handle({ id: ++seq, type: 'compare', before: { document: doc }, after: { document: after } })
    if (res.type !== 'compared') throw new Error(res.type)
    const at = await ask<LocatedResponse>({ type: 'locate', doc: 'merged', entry: 'GET /items/{id}', opened: [], pointers: g.pointers })
    expect(['exact', 'container']).toContain(at.how)
    const src = sessionSource(res.format, await loadAdapter(res.format), res.outlines, hydrateSummary(res.summary))
    const lines = (await buildEntryLines(src, res.outlines.merged!.entries.get('GET /items/{id}')!, { key: 'merged' }))!.lines
    expect(lines[Number(at.key!.slice(1))]!.tokens[0]!.text).toBe('fields')
  })
})
