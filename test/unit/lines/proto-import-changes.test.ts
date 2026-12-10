// Changes of messages declared in an imported .proto file, seen from an rpc of the file that imports them: a oneof
// member reaches them through a chain of references (a field's message, whose fields use the changed messages). The
// member reads as changed (its count, picked first), as the entry counts them; the lines under it show every change.
import { describe, expect, it } from 'vite-plus/test'
import { hydrateSummary } from '../../../src/core/diff-index'
import { loadAdapter } from '../../../src/formats/registry'
import { buildEntryLines } from '../../../src/lines/entry-lines'
import type { Line } from '../../../src/lines/model'
import { handle } from '../../../src/worker/handle'
import { dropProductions } from '../../../src/worker/lines'
import { sessionSource } from '../../helpers/fixture-lines'
import { importFiles, RPC } from '../../helpers/proto-imports'

async function rpcLines(): Promise<Line[]> {
  dropProductions()
  const res = await handle({ id: 1, type: 'compare', before: { proto: importFiles(false) }, after: { proto: importFiles(true) } })
  if (res.type !== 'compared') throw new Error(res.type === 'error' ? res.message : res.type)
  const adapter = await loadAdapter(res.format)
  const summary = hydrateSummary(res.summary)
  expect(summary.entries.get(RPC)!.changes).toHaveLength(5)
  const src = sessionSource(res.format, adapter, res.outlines, summary)
  const out = await buildEntryLines(src, res.outlines.merged!.entries.get(RPC)!, { key: 'merged' })
  return out!.lines
}

const text = (l: Line) => l.tokens.map((t) => t.text).join(' ')

describe('changes in imported messages, reached through a oneof member', () => {
  it('the member that reaches them is marked with their count and picked; the others are unchanged', async () => {
    const lines = await rpcLines()
    const strip = lines.find((l) => l.kind === 'choices' && l.choices?.some((o) => o.label.startsWith('metrics_event')))!
    const by = Object.fromEntries(strip.choices!.map((o) => [o.label, o]))
    expect(by['metrics_event · #5']).toMatchObject({ changes: 5, selected: true })
    for (const k of ['auth · #2', 'trading_day_closed · #3', 'metrics · #4', 'metrics_done · #6', 'error · #7']) {
      expect(by[k]!.changes).toBeUndefined()
      expect(by[k]!.selected).toBeUndefined()
    }
  })

  it('every change of the imported messages has a line under the member', async () => {
    const lines = await rpcLines()
    const changed = lines.filter((l) => l.change.action !== 'same' && !l.change.inherited).map(text)
    for (const name of ['usd_rate', 'usd_rate_digits', 'window_notional_deposit']) expect(changed.some((t) => t.includes(name))).toBe(true)
    expect(lines.some((l) => l.tokens.some((t) => t.mark) && text(l).includes('symbol currencies'))).toBe(true)
    expect(lines.some((l) => l.tokens.some((t) => t.mark) && text(l).includes('profit currency'))).toBe(true)
  })
})
