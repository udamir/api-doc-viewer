// Tree-style guides (frame/blocks "tree"): a field (or a fold) with following siblings in its object gets a tee, only the
// object's last field gets the elbow, and that holds on both sides of a comparison. A line missing on one side (a field
// removed inside an earlier sibling, or a removed sibling) cuts the run of the object's frame on that side; a field after
// the cut is still a following sibling, so the field before the cut is not the last one. Checked on layout() and on the
// store path, for every line and for a window that ends right after the row.
import { describe, expect, it } from 'vite-plus/test'
import { emptyState, layout, type LayoutState } from '../../../src/lines/layout'
import type { Frame, Line, LineView, ViewMode } from '../../../src/lines/model'
import { parseLines } from '../../helpers/dsl'
import { keyMap, mapState, mapViews, project, storeOf, variantOf } from '../../helpers/store-views'

// the shape of the huge-op-100k report: …, status5, score4 (an object, changed inside), a fold of 4 unchanged fields,
// region9 (an object), …
const CASES: Record<string, string> = {
  // a field removed inside score4: missing on the after side, between score4 and the fold
  'removed inside score4': `=_0 n:root | t:object
=_1 n:status5 | t:string
~n1 n:score4 | t:object
-b2 n:old2 | t:string
=_2 n:limit2 | t:integer
._1 4 fields unchanged
=_1 n:region9 | t:object
=_2 n:label2 | t:string`,
  // a field added inside score4: missing on the before side
  'added inside score4': `=_0 n:root | t:object
=_1 n:status5 | t:string
~n1 n:score4 | t:object
+n2 n:new2 | t:string
=_2 n:limit2 | t:integer
._1 4 fields unchanged
=_1 n:region9 | t:object
=_2 n:label2 | t:string`,
  // score4 unchanged, a removed sibling right after it (collapsed or not, the cut is next to score4)
  'removed sibling after score4': `=_0 n:root | t:object
=_1 n:status5 | t:string
=_1 n:score4 | t:object
=_2 n:limit2 | t:integer
-b1 n:gone | t:string
._1 4 fields unchanged
=_1 n:region9 | t:object
=_2 n:label2 | t:string`,
  // the last field of the object is removed: on the after side region9 is the last one, on the before side gone is
  'removed last sibling': `=_0 n:root | t:object
=_1 n:status5 | t:string
=_1 n:score4 | t:object
=_2 n:limit2 | t:integer
._1 4 fields unchanged
=_1 n:region9 | t:object
=_2 n:label2 | t:string
-b1 n:gone | t:string`,
}

/** the object's (root's) block frame of a line on a side: the outermost one */
const rootFrame = (v: LineView, c: number): Frame | undefined => v.cells[c]?.frames[0]

const nameOf = (v: LineView) => (v.role === 'fold' ? 'fold' : (v.cells.find((c) => c.tokens.length)?.tokens[0]?.text ?? ''))

/** per side: the root block's direct children drawn there, and what each draws at the root's frame */
function guides(views: LineView[], c: number) {
  const out: { name: string; elbow: boolean; end: boolean }[] = []
  for (const v of views) {
    const f = rootFrame(v, c)
    if (!f || v.depth !== 1 || (v.role !== 'field' && v.role !== 'fold')) continue
    out.push({ name: nameOf(v), elbow: !!f.elbow, end: !!f.end })
  }
  return out
}

/** the root's last child drawn on a side: the last field/fold at depth 1 present there */
function expectTree(views: LineView[], c: number, where: string) {
  const g = guides(views, c)
  expect(g.length, where).toBeGreaterThan(0)
  g.forEach((x, i) => {
    expect(x.elbow, `${where} · ${x.name} is a direct child`).toBe(true)
    expect(x.end, `${where} · ${x.name} ${i === g.length - 1 ? 'is' : 'is not'} the last child`).toBe(i === g.length - 1)
  })
  // no line of the root's frame below its last child is drawn as continuing past it before that child
  const lastName = g[g.length - 1]!.name
  let seenLast = false
  for (const v of views) {
    const f = rootFrame(v, c)
    if (!f) continue
    if (seenLast) expect(f.after, `${where} · below the last child (${nameOf(v)})`).toBe(true)
    else expect(f.after, `${where} · above the last child (${nameOf(v)})`).toBe(false)
    if (v.depth === 1 && nameOf(v) === lastName) seenLast = true
  }
}

type State = { name: string; state: (views: LineView[]) => LayoutState }
const STATES: State[] = [
  { name: 'expanded', state: () => emptyState() },
  {
    name: 'score4 collapsed',
    state: (views) => {
      const s = emptyState()
      const score = views.find((v) => nameOf(v) === 'score4')!
      s.open.set(score.key, false)
      return s
    },
  },
  {
    name: 'fold open',
    state: (views) => {
      const s = emptyState()
      const fold = views.find((v) => v.role === 'fold')!
      s.open.set(fold.key, true)
      return s
    },
  },
]

const VIEWS: ViewMode[] = ['side-by-side', 'inline']

describe('tree guides: the last child of an object, on every side', () => {
  for (const [name, dsl] of Object.entries(CASES)) {
    const lines: Line[] = parseLines(dsl)
    for (const view of VIEWS)
      for (const st of STATES) {
        const where = `${name} · ${view} · ${st.name}`
        it(where, () => {
          const state = st.state(layout(lines, view, emptyState(), {}))
          const want = layout(lines, view, state, {})
          const cells = want[0]!.cells.length
          for (let c = 0; c < cells; c++) expectTree(want, c, `layout · ${where} · cell ${c}`)
          if (view === 'side-by-side') {
            // a row drawn on both sides draws the same tee or elbow at the object's frame on both
            for (const v of want) {
              const [b, a] = [rootFrame(v, 0), rootFrame(v, 1)]
              if (!b || !a || v.depth !== 1) continue
              if (name === 'removed last sibling' && nameOf(v) === 'region9') continue // the last on the after side only
              expect({ elbow: a.elbow, end: a.end }, `${where} · ${nameOf(v)} both sides`).toEqual({ elbow: b.elbow, end: b.end })
            }
          }
          // the store path: all lines, and each line alone (a window cut right after it, nothing else drawn before)
          const map = keyMap(lines, {})
          const { store } = storeOf(lines, variantOf(view, {}))
          const exp = mapViews(want, map)
          expect(project(store, view, {}, mapState(state, map)).all(), where).toEqual(exp)
          for (let k = exp.length - 1; k >= 0; k--) {
            const p = project(store, view, {}, mapState(state, map))
            expect(p.viewAt(k), `${where} · window of line ${k} alone`).toEqual(exp[k])
          }
          for (let c = 0; c < cells; c++) {
            const p = project(store, view, {}, mapState(state, map))
            // a window that ends right after score4: score4's guides do not depend on the lines below being drawn
            const at = exp.findIndex((v) => nameOf(v) === 'score4')
            const win = Array.from({ length: at + 1 }, (_, k) => p.viewAt(k))
            expect(win, `${where} · window ending at score4`).toEqual(exp.slice(0, at + 1))
            expect(rootFrame(win[at]!, c)?.end, `${where} · score4 is not the last child`).toBe(false)
          }
        })
      }
  }
})
