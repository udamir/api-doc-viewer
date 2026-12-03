// The cached layout structure gives exactly the lines a fresh layout gives, before and after lines open and close.
import fs from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { parseLines } from '../../helpers/dsl'
import { emptyState, layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'

const dir = new URL('../../../stories/fixtures/e2e/', import.meta.url)
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .slice(0, 12)

describe.each(files)('%s', (f) => {
  const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))
  const cases: { dsl: string; views: ViewMode[] }[] = [
    ...j.docs.map((c: any) => ({ dsl: c.dsl, views: ['docs'] })),
    ...j.changes.map((c: any) => ({ dsl: c.dsl, views: ['side-by-side', 'inline'] })),
  ]
  it('matches a fresh layout after toggles', () => {
    for (const c of cases) {
      const lines = parseLines(c.dsl)
      for (const view of c.views) {
        for (const opts of [{}, { annotations: false }, { optionsList: true }]) {
          const state = emptyState()
          const first = layout(lines, view, state, opts)
          expect(first).toEqual(layout([...lines], view, state, opts))
          // close the first two lines that can close, then compare again
          for (const v of first.filter((v) => v.expandable && v.expanded).slice(0, 2)) state.open.set(v.key, false)
          expect(layout(lines, view, state, opts)).toEqual(layout([...lines], view, state, opts))
        }
      }
    }
  })
})
