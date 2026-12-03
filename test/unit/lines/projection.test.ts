// The release gate of the store path: for every line fixture, view, option set
// and state (default, lines closed, everything open, parents closed, folds opened, every switch's other options
// picked), the LineViews the store path draws (StructureBuilder → wire → EntryStore → Projection) equal today's
// layout() output, keys mapped (layout() numbers lines after the view's filter, the store by production index).
import { afterAll, describe, expect, it } from 'vite-plus/test'
import { emptyState, layout, type LayoutOptions, type LayoutState } from '../../../src/lines/layout'
import type { LineView } from '../../../src/lines/model'
import { fixtureCases, fixtureFiles } from '../../helpers/fixtures'
import { keyMap, mapState, mapViews, project, storeOf, variantOf } from '../../helpers/store-views'

const OPTION_SETS: LayoutOptions[] = [
  {},
  { annotations: false },
  { optionsList: true },
  { examples: false },
  { cycles: true },
  { unchanged: true, chevron: 'round' },
  { chevron: 'chevron', problemSummary: false },
]

let total = 0
const divergences = new Set<string>()
afterAll(() => {
  console.log(`projection parity: ${total} line views compared`)
  if (divergences.size) console.log(`structure divergences (${divergences.size}):\n  ${[...divergences].slice(0, 20).join('\n  ')}`)
})

// the largest fixtures take seconds (more under coverage)
describe('projection parity (store path vs layout())', { timeout: 60_000 }, () => {
  it.each(fixtureFiles())('%s', (f) => {
    let compared = 0
    for (const c of fixtureCases(f))
      for (const view of c.views)
        for (const opts of OPTION_SETS) {
          const map = keyMap(c.lines, opts)
          const { store, builder } = storeOf(c.lines, variantOf(view, opts))
          for (const d of builder.divergences) divergences.add(`${f} · ${c.name}: ${d}`)
          const check = (state: LayoutState, what: string): LineView[] => {
            const want = layout(c.lines, view, state, opts)
            const p = project(store, view, opts, mapState(state, map))
            const got = p.all()
            const where = `${c.name} · ${view} · ${JSON.stringify(opts)} · ${what}`
            const exp = mapViews(want, map)
            if (process.env.PARITY_DEBUG && JSON.stringify(got) !== JSON.stringify(exp)) {
              const k = got.findIndex((g, i) => JSON.stringify(g) !== JSON.stringify(exp[i]))
              console.log(where, 'first differing view', k, '\n got', JSON.stringify(got[k]), '\nwant', JSON.stringify(exp[k]))
            }
            expect(got, where).toEqual(exp)
            compared += want.length
            return want
          }
          const state = emptyState()
          const first = check(state, 'default')
          for (const v of first.filter((v) => v.expandable && v.expanded && v.role !== 'fold').slice(0, 3)) {
            state.open.set(v.key, false)
            check(state, 'closed ' + v.key)
          }
          for (let pass = 0; pass < 24; pass++) {
            const closed = layout(c.lines, view, state, opts).filter((v) => v.expandable && !v.expanded && !v.cycle && v.role !== 'fold')
            if (!closed.length) break
            for (const v of closed) state.open.set(v.key, true)
          }
          const all = check(state, 'expanded')
          for (const v of all.filter((v) => v.parent).slice(0, 10)) state.open.set(v.key, false)
          check(state, 'ten parents closed')
          const folds = all.filter((v) => v.role === 'fold' && v.expandable)
          for (const fold of folds.slice(0, 2)) {
            state.open.set(fold.key, true)
            check(state, 'fold ' + fold.key)
          }
          for (const v of all)
            for (const t of v.cells[0]!.tokens)
              if (t.kind === 'switch' && t.switch.options.filter((o) => !o.fixed).length > 1)
                for (const o of t.switch.options.filter((o) => !o.fixed).slice(1)) {
                  state.picks.set(t.switch.key, o.index)
                  check(state, `pick ${t.switch.key}=${o.index}`)
                }
        }
    total += compared
  })
})
