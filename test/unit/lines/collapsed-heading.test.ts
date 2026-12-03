// A collapsed Responses section shows nothing of its content: the chosen response's title line ("OK The pet", drawn
// under the bar after the heading's break) belongs to what the bar folds, so it goes with the rest and comes back when
// the section opens. The layout() reference and the store path (StructureBuilder → EntryStore → Projection) agree.
import { describe, expect, it } from 'vite-plus/test'
import { emptyState, layout, type LayoutOptions } from '../../../src/lines/layout'
import type { LineView, ViewMode } from '../../../src/lines/model'
import { Pane } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { parseLines } from '../../helpers/dsl'
import { keyMap, mapState, mapViews, project, storeOf, variantOf } from '../../helpers/store-views'

const DSL = [
  'S_0 Request body :: application/json',
  '=_0 n:name | t:string',
  'S_0 200 OK :: The pet',
  '=_0 n:id | t:integer',
  '+n0 n:tag | t:string',
  'S+0 429 Too Many Requests',
  '=_0 n:retry | t:integer',
].join('\n')
const lines = parseLines(DSL)

const heading = (vs: LineView[]) => vs.find((v) => v.role === 'heading' && v.cells[0]!.tokens.some((t) => t.kind === 'switch'))!
const kinds = (v: LineView) => v.cells.map((c) => c.tokens.map((t) => t.kind))
const closedState = (view: ViewMode, opts: LayoutOptions = {}) => {
  const s = emptyState()
  s.open.set(heading(layout(lines, view, s, opts)).key, false)
  return s
}

describe('a collapsed Responses section', () => {
  for (const view of ['docs', 'side-by-side', 'inline'] as ViewMode[]) {
    it(`${view}: open, the bar goes on with the chosen response's name; closed, the bar alone`, () => {
      const open = heading(layout(lines, view))
      expect(open.expanded).toBe(true)
      for (const k of kinds(open)) expect(k).toEqual(['heading', 'switch', 'break', 'responseName', 'note'])
      const closed = layout(lines, view, closedState(view))
      const h = heading(closed)
      expect(h.expanded).toBe(false)
      for (const k of kinds(h)) expect(k).toEqual(['heading', 'switch'])
      // and nothing of the content: the heading is the last line
      expect(closed[closed.length - 1]).toBe(h)
    })

    it(`${view}: the store path draws the same lines, open and closed`, () => {
      const map = keyMap(lines, {})
      const { store } = storeOf(lines, variantOf(view, {}))
      for (const state of [emptyState(), closedState(view)]) {
        const want = mapViews(layout(lines, view, state, {}), map)
        expect(project(store, view, {}, mapState(state, map)).all()).toEqual(want)
      }
    })
  }

  it('the pane draws no title line under a closed Responses bar, and draws it again when it opens', () => {
    const draw = (vs: LineView[]) => Pane(vs, { view: 'docs', style: DEFAULT_STYLE, more: new Set() })
    const open = draw(layout(lines, 'docs'))
    expect(open).toContain('lb-rhsub')
    expect(open).toContain('The pet')
    const closed = draw(layout(lines, 'docs', closedState('docs')))
    expect(closed).not.toContain('lb-rhsub')
    expect(closed).not.toContain('The pet')
  })

  it('a listed Responses section (every response under its own line) folds those lines too', () => {
    const opts: LayoutOptions = { optionsList: true }
    const open = layout(lines, 'docs', emptyState(), opts)
    expect(open.some((v) => v.key.endsWith(':rh'))).toBe(true)
    const closed = layout(lines, 'docs', closedState('docs', opts), opts)
    expect(closed.some((v) => v.key.endsWith(':rh'))).toBe(false)
  })
})
