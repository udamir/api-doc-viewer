// Named examples of one place (a request body, a response, a message) are one example with a switch of their names: in
// the lines an `Example` line and an option strip (the lines' switch: "+N more" when the names do not fit), then the
// chosen one's lines; out of the lines one item per example, titled by its name, its body's media type kept.
import { describe, expect, it } from 'vite-plus/test'
import { hydrateEntryDiff, hydrateSummary } from '../../../src/core/diff-index'
import type { ApiInput, EntryRef } from '../../../src/core/types'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines, type EntrySource } from '../../../src/lines/entry-lines'
import { examplesOf, exampleSides, pairExamples } from '../../../src/lines/examples'
import type { Line } from '../../../src/lines/model'
import { handle } from '../../../src/worker/handle'

async function source(before: ApiInput, after: ApiInput | undefined): Promise<EntrySource> {
  const res = await handle({ id: 1, type: 'compare', before, after: after ?? before })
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

const LONG = [
  'a-very-long-example-name-number-one',
  'another-quite-long-example-name',
  'third-example-with-a-long-name',
  'fourth-example-with-a-long-name',
  'fifth-example-with-a-long-name',
  'sixth',
]
const doc = (dogName: string) => ({
  name: 'openapi.yaml',
  text: `openapi: 3.1.0
info: { title: t, version: '1' }
paths:
  /pets:
    post:
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { name: { type: string } } }
            examples:
              cat: { value: { name: Tom } }
              dog: { value: { name: ${dogName} } }
              parrot: { summary: A parrot, value: { name: Polly } }
      responses:
        "200":
          description: OK
          content:
            application/json:
              schema: { type: object, properties: { id: { type: integer } } }
              examples:
${LONG.map((n, i) => `                ${n}: { value: { id: ${i} } }`).join('\n')}
`,
})

async function lines(before: string, after?: string): Promise<Line[]> {
  const src = await source(doc(before), after === undefined ? undefined : doc(after))
  const key = after === undefined ? 'after' : 'merged'
  const outline = after === undefined ? src.outlines.after! : src.outlines.merged!
  const entry = [...outline.entries.values()].find((e: EntryRef) => (e.subtitle ?? e.title).includes('/pets'))!
  const built = await buildEntryLines(src, entry, { key: key as 'after' })
  return built!.lines
}

describe('named examples in the lines', () => {
  it('documentation: one Example line, a switch of the names, each example its own lines', async () => {
    const ls = await lines('Rex')
    const strips = ls.filter((l) => l.kind === 'choices' && l.example)
    expect(strips.map((s) => s.choices!.map((o) => o.label))).toEqual([['cat', 'dog', 'parrot'], LONG])
    // the first is chosen
    expect(strips.map((s) => s.choices!.findIndex((o) => o.selected))).toEqual([0, 0])
    // each value line belongs to its name's option
    const values = ls.filter((l) => l.example && l.tokens[0]?.text === 'Value')
    expect(values.slice(0, 3).map((l) => l.opts?.find((o) => o[0] === strips[0]!.group)?.[1])).toEqual([0, 1, 2])
  })

  it('out of the lines: one item per named example, titled by its name; a place keeps them together', async () => {
    const items = examplesOf(await lines('Rex'))
    expect(items.map((x) => x.title)).toEqual(['cat', 'dog', 'parrot', ...LONG])
    expect(new Set(items.slice(0, 3).map((x) => x.where)).size).toBe(1)
    expect(new Set(items.slice(3).map((x) => x.where)).size).toBe(1)
    expect(items[1]!.parts[0]!.value).toBe('{"name":"Rex"}')
  })

  it('a comparison: the changed one is chosen and counted on its option; the pairs keep their names', async () => {
    const ls = await lines('Rex', 'Max')
    const strip = ls.find((l) => l.kind === 'choices' && l.example)!
    expect(strip.choices!.map((o) => [o.label, !!o.selected, o.changes ?? 0])).toEqual([
      ['cat', false, 0],
      ['dog', true, 1],
      ['parrot', false, 0],
    ])
    expect(strip.choices![1]!.severity).toBe('annotation')
    const { before, after } = exampleSides(examplesOf(ls))
    const pairs = pairExamples(before, after)
    expect(pairs.filter((p) => p.where.startsWith('Request')).map((p) => [p.title, p.status])).toEqual([
      ['cat', 'unchanged'],
      ['dog', 'changed'],
      ['parrot', 'unchanged'],
    ])
  })
})
