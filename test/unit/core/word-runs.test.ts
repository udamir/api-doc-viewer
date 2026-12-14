// Word runs (api-viewer-next#006): T-06 an added run is one mark across spaces and a code span, T-07 a removed run is
// one mark, T-08 a removed part next to an added part is a replace (lb-wdc), T-09 a lone insert or delete is not,
// T-10 a run that meets a context opened before it stays well formed. Inputs are renderMarkdown output.
import { describe, expect, it } from 'vite-plus/test'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { plain } from '../../fixtures/word-diff/cases'
import { dom, problems } from '../../helpers/word-diff'

const diff = (a: string, b: string) => {
  const [ha, hb] = [plain(a), plain(b)]
  const d = wordDiffHtml(ha, hb)
  for (const side of ['inline', 'before', 'after'] as const) expect(problems(d.html(side), [ha, hb]), side).toEqual([])
  return d
}
const count = (html: string, re: RegExp) => html.match(re)?.length ?? 0

describe('T-06 an added run is one mark', () => {
  it('t06 "Use `intakeId` instead." added: one ins holding the words, the spaces and the code span', () => {
    const d = diff('The pet id.', 'The pet id. Use `intakeId` instead.')
    expect(d.fallback).toBe(false)
    for (const side of ['inline', 'after'] as const) {
      const html = d.html(side)
      expect(count(html, /<ins\b/g), side).toBe(1)
      const ins = dom(html).querySelector('ins')!
      expect(ins.querySelector('code')?.textContent).toBe('intakeId')
      expect(ins.textContent!.trim()).toBe('Use intakeId instead.')
      expect(ins.classList.contains('lb-wdc')).toBe(false)
    }
  })
  it('t06 several added words between unchanged ones: one mark per run', () => {
    const d = diff('Shown in the list.', 'Shown in the list and the clerk handbook.')
    expect(count(d.html('inline'), /<ins\b/g)).toBe(1)
    expect(dom(d.html('inline')).querySelector('ins')!.textContent!.trim()).toBe('and the clerk handbook')
  })
})

describe('T-07 a removed run is one mark', () => {
  it('t07 a deleted phrase with a code span: one del', () => {
    const d = diff('Shown in the list, and also shown on the `owner` portal.', 'Shown in the list.')
    for (const side of ['inline', 'before'] as const) {
      const html = d.html(side)
      expect(count(html, /<del\b/g), side).toBe(1)
      expect(dom(html).querySelector('del')!.querySelector('code')?.textContent).toBe('owner')
    }
  })
})

describe('T-08 a replace is tagged lb-wdc on both parts', () => {
  it('t08 "100" to "40": del and ins both lb-wdc, inline and each side', () => {
    const d = diff('Up to 100 pets per page.', 'Up to 40 pets per page.')
    const el = dom(d.html('inline'))
    expect(el.querySelector('del.lb-wdr.lb-wdc')?.textContent).toBe('100')
    expect(el.querySelector('ins.lb-wda.lb-wdc')?.textContent).toBe('40')
    expect(dom(d.html('before')).querySelector('del.lb-wdr.lb-wdc')?.textContent).toBe('100')
    expect(dom(d.html('after')).querySelector('ins.lb-wda.lb-wdc')?.textContent).toBe('40')
  })
  it('t08 a code span replaced: each side one mark around its code span', () => {
    const d = diff('Sent to `intake.v1` on every change.', 'Sent to `intake.v2` on every change.')
    const el = dom(d.html('inline'))
    expect(el.querySelector('del.lb-wdc code')?.textContent).toBe('intake.v1')
    expect(el.querySelector('ins.lb-wdc code')?.textContent).toBe('intake.v2')
  })
  it('t08 the whole-text fallback (little in common) is a replace too', () => {
    const d = wordDiffHtml(plain('Deletes the pet from the store permanently.'), plain('Lists every order placed by customers this month.'))
    expect(d.fallback).toBe(true)
    const el = dom(d.html('inline'))
    expect(el.querySelectorAll('del.lb-wdc').length).toBeGreaterThan(0)
    expect(el.querySelectorAll('ins.lb-wdc').length).toBeGreaterThan(0)
  })
})

describe('T-09 a lone insert or delete is not a replace', () => {
  it('t09 no lb-wdc on a pure insert or a pure delete', () => {
    expect(diff('Shown in the list.', 'Shown in the list and the clerk handbook.').html('inline')).not.toContain('lb-wdc')
    expect(diff('Shown in the list, and on the portal.', 'Shown in the list.').html('inline')).not.toContain('lb-wdc')
  })
  it('t09 an insert and a delete at different places stay apart', () => {
    const html = diff('A pet the owner keeps, shown in the list.', 'A pet the owner keeps at home, shown.').html('inline')
    const el = dom(html)
    expect(el.querySelector('ins:not(.lb-wdc)')?.textContent?.trim()).toBe('at home')
    expect(el.querySelector('del:not(.lb-wdc)')?.textContent?.trim()).toBe('in the list')
  })
})

describe('T-10 a run that meets a context opened before it', () => {
  it('t10 a word added inside a link: the link stays one element, the output well formed', () => {
    const d = diff('See [the guide](https://a.example.com/g) for details.', 'See [the new guide](https://a.example.com/g) for details.')
    const el = dom(d.html('inline'))
    expect(el.querySelectorAll('a')).toHaveLength(1)
    expect(el.querySelector('a ins')?.textContent?.trim()).toBe('new')
  })
  it('t10 an added run that ends inside bold text and goes on after it is well formed', () => {
    diff('Keep **this part** here.', 'Keep **this part and more** words here.')
  })
})
