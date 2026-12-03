// Option C: the lines of an entry streamed in document order. The concatenation of
// the chunks must be today's one-shot Line[] (buildEntryLines), and so must the layout of it.
import { describe, expect, it } from 'vite-plus/test'
import { hydrateSummary } from '../../../src/core/diff-index'
import type { ApiInput, EntryRef } from '../../../src/core/types'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines, type DocKey, type EntrySource, streamEntryLines } from '../../../src/lines/entry-lines'
import { emptyState, layout } from '../../../src/lines/layout'
import type { Line } from '../../../src/lines/model'
import { handle } from '../../../src/worker/handle'
import { sessionSource } from '../../helpers/fixture-lines'
import { generateHugeOperationPair } from '../../../docs/.vitepress/examples/generate-huge'
import { allSpecs } from '../../helpers/specs'

/** option strip numbers are global to the converter (each conversion takes the next ones): compared by order of appearance */
function normalized(lines: Line[]): Line[] {
  const ids = new Map<number, number>()
  const id = (g: number) => {
    if (!ids.has(g)) ids.set(g, ids.size + 1)
    return ids.get(g)!
  }
  return lines.map((l) => {
    const x: Line = { ...l }
    if (x.group !== undefined) x.group = id(x.group)
    if (x.opts) x.opts = x.opts.map(([g, i]) => [id(g), i] as [number, number])
    return x
  })
}

async function session(before: ApiInput | undefined, after: ApiInput): Promise<{ src: EntrySource; keys: DocKey[] }> {
  const res = before ? await handle({ id: 1, type: 'compare', before, after }) : await handle({ id: 1, type: 'load', input: after })
  if (res.type !== 'compared' && res.type !== 'loaded') throw new Error(res.type === 'error' ? res.message : res.type)
  const adapter = await loadAdapter(res.format)
  const summary = res.type === 'compared' ? hydrateSummary(res.summary) : undefined
  const keys: DocKey[] = res.type === 'compared' ? ['merged', 'after'] : ['after']
  return { src: sessionSource(res.format, adapter, res.outlines, summary), keys }
}

/** the one-shot lines and the streamed chunks of one entry, built from the same session */
async function both(src: EntrySource, key: DocKey, e: EntryRef, chunk: number) {
  const one = await buildEntryLines(src, e, { key })
  const st = await streamEntryLines(src, e, { key, chunk })
  const chunks = [...st!.chunks]
  return { one: one!.lines, chunks, streamed: st!.streamed }
}

function expectSameLayout(a: Line[], b: Line[], view: 'docs' | 'side-by-side') {
  const opts = { annotations: true, chevron: 'triangle' as const }
  expect(layout(normalized(b), view, emptyState(), opts)).toEqual(layout(normalized(a), view, emptyState(), opts))
}

describe('streamed lines equal the one-shot lines', () => {
  for (const [name, size] of [
    ['huge {60,4,8}', { breadth: 60, depth: 4, fanout: 8 }],
    ['huge {150,5,9}', { breadth: 150, depth: 5, fanout: 9 }],
    ['huge {300,5,12}', { breadth: 300, depth: 5, fanout: 12 }],
  ] as const)
    it(`${name}: PUT /entities/{id}, changes and documentation`, { timeout: 120_000 }, async () => {
      const pair = generateHugeOperationPair(size)
      const { src, keys } = await session({ document: pair.before }, { document: pair.after })
      for (const key of keys) {
        const e = [...src.outlines[key]!.entries.values()].find((x) => x.kind === 'operation' && /PUT/.test(x.badge?.text ?? ''))!
        const { one, chunks, streamed } = await both(src, key, e, 2000)
        expect(streamed).toBe(true)
        expect(chunks.length).toBeGreaterThan(1)
        // chunks are cut at node boundaries once they hold 2,000 lines: only the last may be smaller
        for (const ch of chunks.slice(0, -1)) expect(ch.length).toBeGreaterThanOrEqual(2000)
        const all = chunks.flat()
        expect(all.length).toBe(one.length)
        expect(normalized(all)).toEqual(normalized(one))
        if (size.breadth <= 150) expectSameLayout(one, all, key === 'merged' ? 'side-by-side' : 'docs')
      }
    })

  // every format's producer (Swagger 2.0 is not loaded by the viewer: it asks for a conversion first)
  const specs = allSpecs().filter((s) => !s.id.startsWith('openapi/2.0/'))
  for (const spec of specs)
    it(`e2e ${spec.id}: every entry, chunks of 1, 7 and 2,000 lines`, { timeout: 60_000 }, async () => {
      const { src, keys } = await session(spec.before, spec.after)
      let streamedEntries = 0
      let pieces = 0
      for (const key of keys)
        for (const e of src.outlines[key]!.entries.values()) {
          for (const chunk of [1, 7, 2000]) {
            const { one, chunks, streamed } = await both(src, key, e, chunk)
            if (streamed) streamedEntries++
            if (chunk === 1) pieces += chunks.length
            const all = chunks.flat()
            expect(normalized(all), `${key} ${e.id} chunk ${chunk}`).toEqual(normalized(one))
            if (chunk === 7) expectSameLayout(one, all, key === 'merged' ? 'side-by-side' : 'docs')
          }
        }
      expect(streamedEntries).toBeGreaterThan(0)
      // chunks of one line: every entry comes in pieces cut at node boundaries
      expect(pieces).toBeGreaterThanOrEqual(streamedEntries / 3)
    })
})
