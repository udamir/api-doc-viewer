// The entry-lines pipeline with the worker handler as its source (what the fixture scripts do).
import { describe, expect, it } from 'vite-plus/test'
import { hydrateEntryDiff, hydrateSummary } from '../../../src/core/diff-index'
import type { ApiInput, EntryRef } from '../../../src/core/types'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines, type EntrySource } from '../../../src/lines/entry-lines'
import { handle } from '../../../src/worker/handle'

/** compare two documents and return a source over the worker handler's session */
async function compared(before: ApiInput, after: ApiInput): Promise<EntrySource> {
  const res = await handle({ id: 1, type: 'compare', before, after })
  if (res.type !== 'compared') throw new Error(res.type === 'error' ? res.message : res.type)
  return {
    format: res.format,
    adapter: await loadAdapter(res.format),
    outlines: res.outlines,
    summary: hydrateSummary(res.summary),
    slice: async (key, id) => {
      const sl = await handle({ id: 2, type: 'slice', doc: key, entry: id, full: true })
      if (sl.type !== 'slice') throw new Error('no slice')
      return { doc: sl.doc, diff: sl.diff ? hydrateEntryDiff(sl.diff) : undefined, problems: sl.problems }
    },
    subtree: async (key, pointers) => {
      const sl = await handle({ id: 3, type: 'subtree', doc: key, pointers })
      return sl.type === 'slice' ? sl : undefined
    },
  }
}

const doc = (paths: string) => ({ text: `openapi: 3.1.0\ninfo: { title: t, version: '1' }\npaths:\n${paths}`, name: 'openapi.yaml' })
const protoOp = `  /readings:
    post:
      requestBody:
        content:
          application/x-protobuf:
            schema:
              schemaFormat: application/vnd.google.protobuf;version=3
              schema: |
                syntax = "proto3";
                message Reading { string sensor_id = 1; double celsius = 2; }
      responses:
        "200":
          description: Stored
          content:
            application/json:
              schema: { type: object, properties: { id: { type: string }, at: { type: string, format: date-time } } }
`
const other = `  /health:\n    get:\n      responses:\n        "200": { description: OK }\n`

describe('an added operation with a Protobuf body', () => {
  it('draws every line, after the embedded body too, as added only', async () => {
    const src = await compared(doc(other), doc(other + protoOp))
    const entry = [...src.outlines.merged!.entries.values()].find(
      (e: EntryRef) => e.subtitle?.includes('/readings') || e.title.includes('/readings'),
    )!
    const built = await buildEntryLines(src, entry, { key: 'merged' })
    expect(built).toBeDefined()
    const lines = built!.lines.filter((l) => l.kind === 'line')
    expect(lines.length).toBeGreaterThan(5)
    // the lines of the response come after the embedded Protobuf body: they must not lose the added-only rule
    const response = lines.findIndex((l) => l.tokens.some((t) => t.text === 'at'))
    expect(response).toBeGreaterThan(0)
    for (const l of lines)
      expect(
        l.tokens.every((t) => t.mark !== 'remove'),
        JSON.stringify(l.tokens),
      ).toBe(true)
    expect(lines.every((l) => l.change.action === 'add' || l.change.action === 'same')).toBe(true)
  })
})
