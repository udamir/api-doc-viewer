import fs from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { capLines, diffTokens } from '../../../src/lines/adapters/from-rows'
import { linesToDsl, parseLines, toDsl } from '../../helpers/dsl'
import type { Line } from '../../../src/lines/model'
import { breakable, prettyJson } from '../../../src/lines/render'

const fixtures = new URL('../../../stories/fixtures/e2e/', import.meta.url)

describe('line DSL', () => {
  const files = fs.readdirSync(fixtures).filter((f) => f.endsWith('.json'))
  it.each(files)('round-trips every case of %s', (f) => {
    const j = JSON.parse(fs.readFileSync(new URL(f, fixtures), 'utf8'))
    for (const c of [...j.docs, ...j.changes]) {
      const parsed = parseLines(c.dsl)
      expect(parseLines(toDsl(parsed))).toEqual(parsed)
      expect(linesToDsl(parsed)).toBe(toDsl(parsed))
    }
  })
  it('keeps depths above 9', () => {
    const l = parseLines('=_12 n:deep | t:string')
    expect(l[0]!.depth).toBe(12)
    expect(toDsl(l)).toBe('=_12 n:deep | t:string')
  })
})

describe('token diff', () => {
  it('marks the removed and added words, keeps the common ones', () => {
    const t = (text: string) => ({ kind: 'type' as const, text })
    const out = diffTokens([t('array'), t('string')], [t('array'), t('integer')])
    expect(out.map((x) => [x.text, x.mark])).toEqual([
      ['array', undefined],
      ['string', 'remove'],
      ['integer', 'add'],
    ])
  })
})

describe('line cap', () => {
  const line = (depth: number, text: string): Line => ({
    kind: 'line',
    depth,
    change: { action: 'same' },
    tokens: [{ kind: 'name', text }],
  })
  const section = (title: string): Line => ({ kind: 'section', depth: 0, change: { action: 'same' }, tokens: [], title })
  it('keeps every section and gives each a fair share', () => {
    const lines = [
      section('Request body'),
      ...Array.from({ length: 1000 }, (_, i) => line(1, 'b' + i)),
      section('200 OK'),
      line(1, 'r1'),
      line(1, 'r2'),
    ]
    const out = capLines(lines, 50)
    expect(out.filter((l) => l.kind === 'section').map((l) => l.title)).toEqual(['Request body', '200 OK'])
    expect(out.some((l) => l.tokens[0]?.text === 'r2')).toBe(true)
    expect(out.length).toBeLessThanOrEqual(52)
  })
  it('returns short lists unchanged', () => {
    const lines = [line(0, 'a')]
    expect(capLines(lines, 10)).toBe(lines)
  })
})

describe('examples', () => {
  it('prettifies JSON and leaves other text alone', () => {
    expect(prettyJson('{"a":1}', true)).toBe('{\n  "a": 1\n}')
    expect(prettyJson('not json', true)).toBeUndefined()
  })
})

describe('long values', () => {
  it('break after _ . / - : and between camelCase words, never inside a word', () => {
    expect(breakable('PROTO_BLOTTER_FILTER_UPDATE_EVENT')).toBe('PROTO_<wbr>BLOTTER_<wbr>FILTER_<wbr>UPDATE_<wbr>EVENT')
    expect(breakable('orderEventKindCamelCase')).toBe('order<wbr>Event<wbr>Kind<wbr>Camel<wbr>Case')
    expect(breakable('example.com/a-b<c>/d')).toBe('example.<wbr>com/<wbr>a-<wbr>b&lt;c&gt;/<wbr>d')
    expect(breakable('SHORT_VALUE')).toBe('SHORT_VALUE')
  })
})
