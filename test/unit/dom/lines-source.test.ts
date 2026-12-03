// LinesView over a source: as tall as its lines ('auto' with no max height) it draws exactly what today's layout() gives
// drawn by the line components, and after a toggle, a pick and a fold opened (the reader's state applied on the page,
// no new structure).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { emptyState, layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { fitSwitches, LinesView } from '../../../src/lines/view'
import { fixtureCases } from '../../helpers/fixtures'
import { host as geometryHost } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

const style = { ...DEFAULT_STYLE }
const paneOf = (host: HTMLElement) => host.querySelector('.lb-pane')?.outerHTML
const same = (a: string | undefined, b: string, what: string) => {
  if (a !== b && process.env.DOM_DEBUG) {
    let i = 0
    while (i < b.length && a?.[i] === b[i]) i++
    console.log(what, '\n got', a?.slice(Math.max(0, i - 300), i + 200), '\nwant', b.slice(Math.max(0, i - 300), i + 200))
  }
  expect(a, what).toBe(b)
}
const reference = (lines: Parameters<typeof layout>[0], view: ViewMode, state = emptyState()) => {
  const ctx: RenderContext = { view, style, more: new Set() }
  const t = document.createElement('div')
  t.innerHTML = Pane(layout(lines, view, state, { annotations: true, chevron: style.chevron, examples: true }), ctx)
  document.body.append(t)
  fitSwitches(t)
  t.remove()
  return t.querySelector('.lb-pane')!.outerHTML
}

describe('LinesView over a source', () => {
  const cases = fixtureCases('e2e/openapi-3.1-changes.json')
  const pick = cases.filter((c) => c.views.includes('side-by-side')).slice(0, 6)
  it.each(pick.map((c, i) => [i, c] as const))('draws what layout() gives, after toggles, picks and folds (case %i)', (_i, c) => {
    const view: ViewMode = 'side-by-side'
    const host = geometryHost()
    const lv = new LinesView(host, c.lines, { view, style, height: 'auto', maxHeight: 'none' })
    const state = emptyState()
    same(paneOf(host), reference(c.lines, view, state), 'default')
    const toggle = host.querySelector<HTMLElement>('[data-act="toggle"][aria-expanded="true"]:not(.lb-fact)')
    if (toggle) {
      state.open.set(toggle.dataset.key!, false)
      toggle.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      same(paneOf(host), reference(c.lines, view, state), 'toggle')
    }
    const fold = host.querySelector<HTMLElement>('.lb-fact')
    if (fold) {
      state.open.set(fold.dataset.key!, true)
      fold.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      same(paneOf(host), reference(c.lines, view, state), 'fold')
    }
    const p = host.querySelector<HTMLElement>('.lb-swseg [data-act="pick"][aria-selected="false"]')
    if (p) {
      state.picks.set(p.dataset.key!, Number(p.dataset.i))
      p.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      same(paneOf(host), reference(c.lines, view, state), 'pick')
    }
    lv.destroy()
  })
})
