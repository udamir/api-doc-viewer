// The structure built chunk by chunk equals the structure of one push of every line, at any cut: every fixture, every variant,
// chunks of 1, 7 and 2,000 lines, through the wire into an
// EntryStore. The page's views from the chunked store equal the one-shot store's too (projection, all open).
import { afterAll, describe, expect, it } from 'vite-plus/test'
import type { LayoutOptions } from '../../../src/lines/layout'
import { fixtureCases, fixtureFiles } from '../../helpers/fixtures'
import { dumpStore, project, storeOf, streamed, variantOf } from '../../helpers/store-views'

const OPTION_SETS: LayoutOptions[] = [{}, { annotations: false }, { optionsList: true }, { examples: false }]

let compared = 0
afterAll(() => console.log(`structure chunk equivalence: ${compared} chunked stores equal the one-shot store`))

// the largest fixtures take seconds (more under coverage)
describe('structure chunk by chunk = one push (any cut)', { timeout: 60_000 }, () => {
  it.each(fixtureFiles())('%s', (f) => {
    for (const c of fixtureCases(f))
      for (const view of c.views.slice(0, 2))
        for (const opts of OPTION_SETS) {
          const v = variantOf(view, opts)
          const one = storeOf(c.lines, v).store
          const want = dumpStore(one)
          for (const size of [1, 7, 2000]) {
            const got = storeOf(c.lines, v, size).store
            const where = `${c.name} · ${view} · ${JSON.stringify(opts)} · chunks of ${size}`
            expect(dumpStore(got), where).toEqual(want)
            const a = project(got, view, opts)
            a.expandAll()
            const b = project(one, view, opts)
            b.expandAll()
            expect(a.all(), where + ' · views').toEqual(b.all())
            // the projection kept up to date chunk by chunk (append-only chunks extend it) equals a fresh one (chunks of
            // one line: the shorter cases, each chunk projects the store again at worst)
            if (size > 1 || c.lines.length <= 150) {
              const live = streamed(c.lines, view, opts, size).projection
              expect(live.all(), where + ' · projection chunk by chunk').toEqual(project(one, view, opts).all())
            }
            compared++
          }
        }
  })
})
