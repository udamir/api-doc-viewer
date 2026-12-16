// wordDiffHtml (api-viewer-next#004 Phase 1), implementer's cases beside T-01–T-13: block and inline shapes the
// fixtures do not reach (rules, line breaks, opaque elements, a list item that gains a nested list), the edit guard at
// each level (D-14), and HTML outside #001's contract (never thrown: today's display instead, design.md § Error handling).
import { describe, expect, it } from 'vite-plus/test'
import { WORD_DIFF_MAX_EDITS, wordDiffHtml } from '../../../src/core/word-diff'
import { plain } from '../../fixtures/word-diff/cases'
import { DEL, INS, dom, problems } from '../../helpers/word-diff'

const SIDES = ['inline', 'before', 'after'] as const
const words = (n: number, prefix: string) => Array.from({ length: n }, (_, i) => `${prefix}${i}`).join(' ')

describe('block and inline shapes', () => {
  it('a rule is its own block: kept when equal, shown as is when added', () => {
    const d = wordDiffHtml(plain('Intro text here.\n\n---\n\nOne two three.'), plain('Intro text here.\n\n---\n\nOne two four.'))
    expect(d.html('inline')).toContain('<hr>')
    const added = wordDiffHtml(plain('Intro text here for all.'), plain('Intro text here for all.\n\n---\n\nMore.'))
    expect(added.fallback).toBe(false)
    expect(added.html('inline')).toBe('<p>Intro text here for all.</p><hr><p><ins class="lb-wda">More.</ins></p>')
    expect(added.html('before')).toBe('<p>Intro text here for all.</p>')
  })
  it('a line break is never inside a mark', () => {
    const [a, b] = [plain('First line  \nsecond line of text'), plain('First line  \nsecond row of text')]
    const d = wordDiffHtml(a, b)
    expect(d.html('inline')).toContain('<br>')
    for (const side of SIDES) expect(problems(d.html(side), [a, b])).toEqual([])
    const whole = wordDiffHtml(plain('Kept words here.'), plain('Kept words here.\n\nnew  \nlines'))
    expect(whole.html('inline')).toBe('<p>Kept words here.</p><p><ins class="lb-wda">new</ins><br><ins class="lb-wda">lines</ins></p>')
  })
  it('an element outside the tag set is one opaque atom, kept verbatim', () => {
    const d = wordDiffHtml(
      '<p>Use <span class="x">this</span> value for the call.</p>',
      '<p>Use <span class="x">that</span> value for the call.</p>',
    )
    expect(d.html('inline')).toBe(
      '<p>Use <del class="lb-wdr lb-wdc"><span class="x">this</span></del> <ins class="lb-wda lb-wdc"><span class="x">that</span></ins> value for the call.</p>',
    )
  })
  it('a list item that gains or loses a nested list is diffed inside', () => {
    const [a, b] = [plain('- alpha one\n- beta two'), plain('- alpha one\n- beta two\n  - gamma three')]
    for (const [x, y, mark] of [
      [a, b, INS],
      [b, a, DEL],
    ] as const) {
      const d = wordDiffHtml(x, y)
      expect(d.fallback).toBe(false)
      const el = dom(d.html('inline'))
      expect(el.querySelectorAll('li')).toHaveLength(3)
      expect(el.querySelector('li li')!.querySelector(mark)?.textContent).toBe('gamma three')
      expect([...el.querySelectorAll('ins,del')].map((m) => m.textContent)).toEqual(['gamma three'])
    }
  })
  it('code block whitespace: a removed space before added text and a removed trailing space are not marked', () => {
    const d = wordDiffHtml('<pre><code>a. b\n</code></pre>', '<pre><code>a.+b\n</code></pre>')
    expect(d.html('inline')).toBe('<pre><code>a.<ins class="lb-wda">+</ins>b\n</code></pre>')
    expect(d.html('before')).toBe('<pre><code>a. b\n</code></pre>')
    const t = wordDiffHtml('<pre><code>x = a </code></pre>', '<pre><code>x = a</code></pre>')
    expect(t.html('inline')).toBe('<pre><code>x = a </code></pre>')
    expect(t.html('after')).toBe('<pre><code>x = a</code></pre>')
  })
  it('two empty texts are equal', () => {
    const d = wordDiffHtml('', '')
    expect([d.fallback, d.similarity, d.html('inline')]).toEqual([false, 1, ''])
  })
})

describe('the edit guard (D-14)', () => {
  it('a list item replaced in place by unrelated long text stays whole', () => {
    const [a, b] = [plain(`- kept item\n- ${words(WORD_DIFF_MAX_EDITS, 'x')}`), plain(`- kept item\n- ${words(WORD_DIFF_MAX_EDITS, 'y')}`)]
    const d = wordDiffHtml(a, b)
    expect(d.fallback).toBe(true)
    expect(d.similarity).toBeLessThan(0.3)
  })
  it('a long paragraph with its words reversed passes the guard inside jsdiff and stays whole', () => {
    const w = words(WORD_DIFF_MAX_EDITS + 100, 'w')
    const d = wordDiffHtml(plain(w), plain(w.split(' ').reverse().join(' ')))
    expect(d.fallback).toBe(true)
  })
  it('more changed top-level blocks than the guard allows fall back', () => {
    const paras = (p: string) => Array.from({ length: WORD_DIFF_MAX_EDITS }, (_, i) => `${p} ${i}`).join('\n\n')
    const d = wordDiffHtml(plain(paras('old')), plain(paras('new')))
    expect([d.fallback, d.similarity]).toEqual([true, 0])
  })
})

describe('HTML outside the contract falls back and never throws', () => {
  const cases: [string, string][] = [
    ['<p>unclosed', '<p>unclosed text</p>'],
    ['stray</strong> close', 'stray close'],
    ['open <strong>inline', 'open inline'],
    ['<p>a <!-- c --> b</p>', '<p>a b c</p>'],
    ['<p>Some <strong>crossed</em> tags here</p>', '<p>Some <strong>crossed</em> words here</p>'],
  ]
  for (const [a, b] of cases) {
    it(`falls back: ${a}`, () => {
      const d = wordDiffHtml(a, b)
      expect(d.fallback).toBe(true)
      expect(d.similarity).toBe(0)
      expect(d.html('before')).toBe(a)
      expect(d.html('after')).toBe(b)
      expect(d.html('inline')).toBe(a + b)
    })
  }
  it('a malformed block that is only drawn whole draws each side as it is', () => {
    const [a, b] = ['<p>Kept words here.</p>', '<p>Kept words here.</p><ul><li><strong>x</em></li></ul>']
    const d = wordDiffHtml(a, b)
    expect(d.fallback).toBe(false)
    expect(SIDES.map((s) => d.html(s))).toEqual([a + b, a, b])
    // memoized
    expect(d.html('inline')).toBe(a + b)
    const r = wordDiffHtml(b, a)
    expect(SIDES.map((s) => r.html(s))).toEqual([b + a, b, a])
  })
})
