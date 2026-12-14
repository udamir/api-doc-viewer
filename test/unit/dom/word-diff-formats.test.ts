// Word diff in every format and description kind (api-viewer-next#004 Phase 2, T-20): the e2e fixtures with replaced
// descriptions, both layouts, wordDiff on: each replaced description is drawn as .lb-wd, or as today's display when the
// diff falls back; every output is well formed.
import { describe, expect, it } from 'vite-plus/test'
import { renderMarkdown } from '../../../src/core/md-render'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { layout } from '../../../src/lines/layout'
import type { Line, ViewMode } from '../../../src/lines/model'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { fixtureCases, fixtureFiles } from '../../helpers/fixtures'
import { problems } from '../../helpers/word-diff'

/** the replaced descriptions of a line: its removed and added description tokens, k-th with k-th */
const pairsOf = (l: Pick<Line, 'tokens'>): [string, string][] => {
  const d = l.tokens.filter((t) => t.kind === 'description')
  const [rem, add] = [d.filter((t) => t.mark === 'remove'), d.filter((t) => t.mark === 'add')]
  return rem.slice(0, add.length).map((r, i) => [String(r.text), String(add[i]!.text)])
}
const draw = (lines: Line[], view: ViewMode) =>
  Pane(layout(lines, view), { view, style: DEFAULT_STYLE, more: new Set<string>(), words: (b, a) => wordDiffHtml(b, a) } as RenderContext, [
    'v1',
    'v2',
  ])

interface Found {
  file: string
  name: string
  lines: Line[]
  views: ViewMode[]
  pairs: [string, string][]
}
const found: Found[] = []
for (const file of fixtureFiles().filter((f) => !f.startsWith('private:')))
  for (const c of fixtureCases(file)) {
    const pairs = c.lines.flatMap(pairsOf)
    if (pairs.length && c.views.some((v) => v !== 'docs'))
      found.push({ file, name: c.name, lines: c.lines, views: c.views.filter((v) => v !== 'docs'), pairs })
  }
const byFile = (re: RegExp) => found.filter((f) => re.test(f.file))

describe('T-20 every format and description kind', () => {
  it('t20 the fixtures cover every format that has replaced descriptions, by name', () => {
    expect(byFile(/graphql-2021-10-before-after/).length).toBeGreaterThan(0)
    expect(byFile(/graphql-2025-09-before-after/).length).toBeGreaterThan(0)
    expect(byFile(/asyncapi-2\.6-changes/).length).toBeGreaterThan(0)
    expect(byFile(/json-schema-.*-changes/).length).toBeGreaterThan(3)
    expect(byFile(/openapi-3\.1-protobuf-body/).length).toBeGreaterThan(0)
    expect(byFile(/real\/openapi-openapi/).length).toBeGreaterThan(0)
    // a deprecation reason, an AsyncAPI summary, a GraphQL field description
    const texts = found.flatMap((f) => f.pairs.map((p) => `${f.file}: ${p[1]}`))
    expect(texts.some((t) => /graphql-2021.*Use `pageCount`/.test(t))).toBe(true)
    expect(texts.some((t) => /asyncapi-2\.6.*authorised payment/.test(t))).toBe(true)
    expect(texts.some((t) => /graphql.*Books in the catalog/.test(t))).toBe(true)
  })

  for (const view of ['inline', 'side-by-side'] as const)
    it(`t20 ${view}: every replaced description is .lb-wd or today's display, all output well formed`, () => {
      let wd = 0
      let whole = 0
      for (const f of found.filter((x) => x.views.includes(view))) {
        const html = draw(f.lines, view)
        const d = document.createElement('div')
        d.innerHTML = html
        // the pairs of the lines drawn (folded lines are not)
        const drawn = layout(f.lines, view).flatMap((l) => pairsOf({ tokens: l.cells.flatMap((c) => c.tokens) as Line['tokens'] }))
        const diffs = drawn.map(([o, n]) => wordDiffHtml(renderMarkdown(o), renderMarkdown(n)))
        const expectWd = diffs.filter((x) => !x.fallback).length
        const expectWhole = diffs.length - expectWd
        const ctxName = `${f.file} · ${f.name}`
        const marks = view === 'inline' ? d.querySelectorAll('.lb-wd') : d.querySelectorAll('.lb-ca .lb-wd')
        expect(marks.length, ctxName).toBe(expectWd)
        if (view === 'side-by-side') expect(d.querySelectorAll('.lb-cb .lb-wd').length, ctxName).toBe(expectWd)
        if (view === 'inline') expect(d.querySelectorAll('.lb-qrep').length, ctxName).toBe(expectWhole)
        for (const m of marks) {
          expect(m.classList.contains('lb-ins') || m.classList.contains('lb-del'), ctxName).toBe(false)
          expect(problems(m.innerHTML, [m.innerHTML, m.innerHTML]), ctxName).toEqual([])
        }
        wd += expectWd
        whole += expectWhole
      }
      expect(wd).toBeGreaterThan(20)
      // the corpus has both: small edits and rewrites or edge pairs that fall back
      expect(wd + whole).toBeGreaterThan(30)
    })

  it('t20 an enum value description and a protobuf comment drawn as detail lines (hand-written DSL, both layouts)', () => {
    // enum values and protobuf comments are description tokens on their own lines: the same path
    const lines = [
      '=_0 n:Status | t:enum',
      '~a1 n:PAID | -q:The order was paid. | +q:The order was paid in full.',
      '~a1 n:SHIPPED | -q:Left the warehouse. | +q:Left the warehouse, tracking number sent.',
    ].join('\n')
    return import('../../helpers/dsl').then(({ parseLines }) => {
      for (const view of ['inline', 'side-by-side'] as const) {
        const d = document.createElement('div')
        d.innerHTML = draw(parseLines(lines), view)
        expect(d.querySelectorAll('.lb-ca .lb-wd, .lb-r1 .lb-wd')).toHaveLength(2)
        expect(d.querySelectorAll('ins.lb-wda')).toHaveLength(2)
      }
    })
  })
})
