// api-smart-diff reports an annotation change of a declaration (a schema's description) at the declaration only, not at
// the usages where it compares the declaration's content, and its merged document inlines such a usage (the usage has
// other changes): the inlined usage no longer reaches the declaration through a `$ref`. The entry that shows the usage
// still lists the change, and the line of the usage carries its mark.
import { describe, expect, it } from 'vite-plus/test'
import { hydrateSummary } from '../../../src/core/diff-index'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines } from '../../../src/lines/entry-lines'
import type { Line } from '../../../src/lines/model'
import { handle } from '../../../src/worker/handle'
import { dropProductions } from '../../../src/worker/lines'
import { sessionSource } from '../../helpers/fixture-lines'

const B = (v2: boolean) => ({
  type: 'object',
  description: v2 ? 'new' : 'old',
  properties: { a: { type: 'string' }, ...(v2 ? { b: { type: 'integer' } } : {}) },
})
const A = (v2: boolean) => ({
  type: 'object',
  description: v2 ? 'A, new' : 'A',
  properties: { inner: { $ref: '#/components/schemas/B' } },
})
const openapi = (v2: boolean) => ({
  openapi: '3.1.0',
  info: { title: 't', version: '1' },
  paths: {
    '/x': { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/A' } } } }, responses: {} } },
  },
  components: { schemas: { A: A(v2), B: B(v2) } },
})
const asyncapi = (v2: boolean) => ({
  asyncapi: '3.0.0',
  info: { title: 't', version: '1' },
  channels: { c: { address: 'c', messages: { M: { payload: { $ref: '#/components/schemas/A' } } } } },
  operations: { o: { action: 'receive', channel: { $ref: '#/channels/c' } } },
  components: { schemas: { A: A(v2), B: B(v2) } },
})

async function compared(mk: (v2: boolean) => unknown, entry: string) {
  dropProductions()
  const res = await handle({ id: 1, type: 'compare', before: { document: mk(false) }, after: { document: mk(true) } } as any)
  if (res.type !== 'compared') throw new Error(res.type === 'error' ? res.message : res.type)
  const adapter = await loadAdapter(res.format)
  const summary = hydrateSummary(res.summary)
  const src = sessionSource(res.format, adapter, res.outlines, summary)
  const out = await buildEntryLines(src, res.outlines.merged!.entries.get(entry)!, { key: 'merged' })
  return { summary, lines: out!.lines }
}

const text = (l: Line) => l.tokens.map((t) => t.text).join(' ')

describe('annotation changes of a declaration used inline', () => {
  it.each([
    ['OpenAPI', openapi, 'POST /x', 'schema A'],
    ['AsyncAPI', asyncapi, 'op:o', 'schema:A'],
  ])('%s: the entry that uses it counts them, and its lines mark them', async (_, mk, entry, decl) => {
    const { summary, lines } = await compared(mk, entry)
    const e = summary.entries.get(entry)!
    // the field added under B and the descriptions of A and B: as the declaration's own entry counts them
    expect(e.changes).toHaveLength(3)
    expect(e.counts).toEqual(summary.entries.get(decl)!.counts)
    const changed = lines.filter((l) => l.change.action !== 'same' && !l.change.inherited)
    expect(changed.map((l) => [l.change.action, l.change.severity])).toEqual([
      ['change', 'annotation'],
      ['change', 'annotation'],
      ['add', 'non-breaking'],
    ])
    expect(changed.map(text).join(' | ')).toMatch(/A, new.*new.*b/)
  })
})
