// Word diff in the lines (api-viewer-next#004 Phase 2), implementer's cases: a differ that throws draws today's display
// (design.md § Error handling), and a LinesView says so once.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { layout } from '../../../src/lines/layout'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { host } from '../../helpers/geometry'

const fail = vi.hoisted(() => ({ on: false }))
vi.mock('../../../src/core/word-diff', async (orig) => {
  const m: Record<string, unknown> & { wordDiffHtml: (b: string, a: string) => unknown } = await orig()
  return {
    ...m,
    wordDiffHtml: (b: string, a: string) => {
      if (fail.on) throw new Error('boom')
      return m.wordDiffHtml(b, a)
    },
  }
})

afterEach(() => {
  document.body.innerHTML = ''
  fail.on = false
  vi.restoreAllMocks()
})

const doc = parseLines(
  [
    '=_0 n:Event',
    '~a1 -q:Returns the pets of the current user. | +q:Returns the pets of the authenticated user.',
    '~a1 -q:One old text. | +q:One new text.',
  ].join('\n'),
)
const boom = () => {
  throw new Error('boom')
}

describe('a word diff that fails', () => {
  for (const view of ['inline', 'side-by-side'] as const)
    it(`${view}: a throwing differ draws exactly the option-off output`, () => {
      const base = { view, style: DEFAULT_STYLE, more: new Set<string>() } as RenderContext
      expect(Pane(layout(doc, view), { ...base, words: boom })).toBe(Pane(layout(doc, view), base))
    })
  it('a LinesView draws the whole texts and warns once', () => {
    fail.on = true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const h = host()
    const v = new LinesView(h, doc, { view: 'inline', wordDiff: true })
    expect(h.querySelector('.lb-wd')).toBeNull()
    expect(h.querySelectorAll('.lb-qrep')).toHaveLength(2)
    v.update({ view: 'side-by-side' })
    expect(warn).toHaveBeenCalledTimes(1)
    fail.on = false
    v.update({ view: 'inline' })
    expect(h.querySelectorAll('.lb-wd')).toHaveLength(2)
    v.destroy()
  })
})
