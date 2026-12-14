// Change marks (api-viewer-next#006): T-01 a replaced value is one pair, T-02 a lone list item stays added / removed,
// T-03 a flag switched is a change, T-04 the renderer's classes, T-05 the line store keeps the pair.
import { describe, expect, it } from 'vite-plus/test'
import { diffTokens } from '../../../src/lines/adapters/from-rows'
import { layout } from '../../../src/lines/layout'
import type { Token, ViewMode } from '../../../src/lines/model'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { parseLines, toDsl } from '../../helpers/dsl'
import { dom } from '../../helpers/word-diff'
import { storeOf, variantOf } from '../../helpers/store-views'

const tk = (kind: Token['kind'], text: string): Token => ({ kind, text })
const brief = (ts: Token[]) => ts.map((t) => [t.text, t.mark ?? '', !!t.replaced])

describe('T-01 a replaced value is a pair', () => {
  it('t01 a type replaced: the old and the new token are marked replaced', () => {
    const out = diffTokens([tk('name', 'id'), tk('type', 'integer')], [tk('name', 'id'), tk('type', 'string')])
    expect(brief(out)).toEqual([
      ['id', '', false],
      ['integer', 'remove', true],
      ['string', 'add', true],
    ])
  })
  it('t01 a limit replaced in the middle of a line', () => {
    const out = diffTokens(
      [tk('name', 'n'), tk('chip', '≤ 100 chars'), tk('description', 'x')],
      [tk('name', 'n'), tk('chip', '≤ 60 chars'), tk('description', 'x')],
    )
    expect(out.filter((t) => t.mark).every((t) => t.replaced)).toBe(true)
  })
  it('t01 the line DSL derives the same pairs (fixtures and stories), its text form is unchanged', () => {
    const src = '~b1 n:id | -t:integer | +t:string'
    const l = parseLines(src)
    expect(brief(l[0]!.tokens)).toEqual([
      ['id', '', false],
      ['integer', 'remove', true],
      ['string', 'add', true],
    ])
    expect(toDsl(l)).toBe(src)
  })
})

describe('T-02 a lone list item stays added or removed', () => {
  it('t02 an enum value added or removed alone keeps its mark, not replaced', () => {
    const added = diffTokens([tk('chip', 'cat'), tk('chip', 'dog')], [tk('chip', 'cat'), tk('chip', 'dog'), tk('chip', 'fish')])
    expect(brief(added)).toEqual([
      ['cat', '', false],
      ['dog', '', false],
      ['fish', 'add', false],
    ])
    const removed = diffTokens([tk('chip', 'cat'), tk('chip', 'bird'), tk('chip', 'dog')], [tk('chip', 'cat'), tk('chip', 'dog')])
    expect(brief(removed)).toEqual([
      ['cat', '', false],
      ['bird', 'remove', false],
      ['dog', '', false],
    ])
  })
  it('t02 whole added and removed lines carry no pair', () => {
    for (const l of parseLines('+n1 n:tag | t:string\n-n1 n:old | t:string')) expect(l.tokens.some((t) => t.replaced)).toBe(false)
  })
})

describe('T-03 a flag switched on or off is a change', () => {
  it('t03 required switched on, deprecated added: replaced', () => {
    const req = diffTokens([tk('name', 'id'), tk('type', 'string')], [tk('name', 'id'), tk('type', 'string'), tk('required', 'required')])
    expect(brief(req).at(-1)).toEqual(['required', 'add', true])
    const off = diffTokens([tk('name', 'id'), tk('required', 'required')], [tk('name', 'id')])
    expect(brief(off).at(-1)).toEqual(['required', 'remove', true])
    const dep = diffTokens([tk('name', 'id')], [tk('name', 'id'), tk('deprecated', 'Deprecated')])
    expect(brief(dep).at(-1)).toEqual(['Deprecated', 'add', true])
  })
})

const ctx = (view: ViewMode) => ({ view, style: DEFAULT_STYLE, more: new Set<string>() }) as RenderContext
const draw = (dsl: string, view: ViewMode) => {
  return dom(Pane(layout(parseLines(dsl), view), ctx(view), ['v1', 'v2']))
}

describe('T-04 the renderer: lb-was / lb-now beside lb-del / lb-ins', () => {
  const DOC = ['=_0 n:Pet', '~b1 n:id | -t:integer | +t:string', '~n1 n:kind | e:cat | +e:fish', '~r1 n:tag | t:string | +P:required'].join(
    '\n',
  )
  for (const view of ['side-by-side', 'inline'] as const) {
    it(`t04 ${view}: a replaced type is was / now, a lone enum value add, a required switched on now`, () => {
      const d = draw(DOC, view)
      const old = [...d.querySelectorAll('.lb-del')].find((e) => e.textContent === 'integer')!
      const now = [...d.querySelectorAll('.lb-ins')].find((e) => e.textContent === 'string')!
      expect(old.classList.contains('lb-was')).toBe(true)
      expect(now.classList.contains('lb-now')).toBe(true)
      const fish = [...d.querySelectorAll('.lb-ins')].find((e) => e.textContent === 'fish')!
      expect(fish.classList.contains('lb-now')).toBe(false)
      // the required switched on: its star and its word are a change
      const req = [...d.querySelectorAll('.lb-ins')].filter((e) => /required|\*/.test(e.textContent ?? ''))
      expect(req.length).toBeGreaterThan(0)
      for (const e of req) expect(e.classList.contains('lb-now')).toBe(true)
    })
  }
  it('t04 documentation draws no marks', () => {
    const d = draw(DOC, 'docs')
    expect(d.querySelector('.lb-was, .lb-now, .lb-ins, .lb-del')).toBeNull()
  })
})

describe('T-05 the line store keeps the pair', () => {
  it('t05 replaced survives the store and the wire; a lone add stays plain', () => {
    const lines = parseLines('=_0 n:Pet\n~b1 n:id | -t:integer | +t:string\n~n1 n:kind | e:cat | +e:fish')
    const { store } = storeOf(lines, variantOf('side-by-side', {}))
    const all: Token[] = []
    for (let i = 0; i < store.n; i++) all.push(...(store.tokens(i) as Token[]))
    const by = (text: string) => all.find((t) => t.text === text)!
    expect([by('integer').mark, !!by('integer').replaced]).toEqual(['remove', true])
    expect([by('string').mark, !!by('string').replaced]).toEqual(['add', true])
    expect([by('fish').mark, !!by('fish').replaced]).toEqual(['add', false])
  })
})
