// Link rules: declarative patterns turn ids in descriptions into links (design.md D-13, D-16). T-05 to T-11.
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vite-plus/test'
import { compileLinkRules, type LinkRuleProblem } from '../../../src/core/link-rules'
import { renderMarkdown } from '../../../src/core/md-render'

const dom = (html: string) => {
  const root = new Window().document.createElement('div')
  root.innerHTML = html
  return root
}
const TICKET = { pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', href: 'https://yt.example.com/issue/$0' }
const render = (md: string, rules: readonly unknown[], o?: Parameters<typeof compileLinkRules>[1]) =>
  renderMarkdown(md, { rules: compileLinkRules(rules, o) })
const rl = (html: string) => [...dom(html).querySelectorAll('a.lb-rl')]

describe('T-05 a ticket rule, basic', () => {
  it.each(['BLR-11', '(BLR-11).', 'BLR-11,', 'see BLR-11'])('t05 %j is linked', (md) => {
    const links = rl(render(md, [TICKET]))
    expect(links).toHaveLength(1)
    const a = links[0]!
    expect(a.textContent).toBe('BLR-11')
    expect(a.getAttribute('href')).toBe('https://yt.example.com/issue/BLR-11')
    expect(a.hasAttribute('data-av-link')).toBe(true)
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    const icons = a.querySelectorAll('span.lb-ext')
    expect(icons).toHaveLength(1)
    expect(icons[0]!.getAttribute('aria-hidden')).toBe('true')
    expect(icons[0]!.childNodes.length).toBe(0)
    expect(a.lastChild).toBe(icons[0])
  })
  it.each(['blr-11', '_BLR-1', 'XBLR-11a'])('t05 %j is not linked', (md) => {
    expect(rl(render(md, [TICKET]))).toHaveLength(0)
  })
  it('t05 with no rules the output is the plain render', () => {
    expect(render('BLR-11', [])).toBe(renderMarkdown('BLR-11'))
    expect(renderMarkdown('BLR-11', { rules: compileLinkRules(undefined) })).toBe(renderMarkdown('BLR-11'))
  })
})

describe('T-06 never re-linked', () => {
  const cases: [string, string, number][] = [
    ['inside an author link', '[BLR-11 and **BLR-12**](u)', 1],
    ['inside a bare URL', 'see https://x/BLR-11 now', 1],
    ['inside an autolink', '<https://x/BLR-11>', 1],
    ['inside a code span', '`BLR-11`', 0],
    ['inside a fence', '```\nBLR-11\n```', 0],
    ['inside indented code', 'para\n\n    BLR-11\n', 0],
    ['inside an image alt', '![BLR-11](i.png)', 1],
  ]
  it.each(cases)('t06 %s', (_n, md, anchors) => {
    const html = render(md, [TICKET])
    expect(dom(html).querySelectorAll('a')).toHaveLength(anchors)
    expect(rl(html)).toHaveLength(0)
    expect(html).toContain('BLR-11')
  })
})

describe('T-07 linked in nested structures', () => {
  const text = (html: string, sel: string) => [...dom(html).querySelectorAll(sel)].map((a) => a.textContent)
  it('t07 inside strong and em', () => {
    const html = render('**bold *BLR-11* and __BLR-12__**', [TICKET])
    expect(text(html, 'strong em a.lb-rl')).toEqual(['BLR-11'])
    expect(text(html, 'strong a.lb-rl')).toEqual(['BLR-11', 'BLR-12'])
  })
  it('t07 in a table cell', () => {
    expect(text(render('| a |\n|---|\n| BLR-11 |', [TICKET]), 'td a.lb-rl')).toEqual(['BLR-11'])
  })
  it('t07 in a nested list item', () => {
    expect(text(render('- x\n  - BLR-11', [TICKET]), 'li li a.lb-rl')).toEqual(['BLR-11'])
  })
  it('t07 in a heading (a bold line)', () => {
    expect(text(render('## BLR-11 title', [TICKET]), 'p > strong > a.lb-rl')).toEqual(['BLR-11'])
  })
  it('t07 in a blockquote', () => {
    expect(text(render('> see BLR-11', [TICKET]), 'blockquote a.lb-rl')).toEqual(['BLR-11'])
  })
})

describe('T-08 template and ordering', () => {
  const hrefs = (html: string) => rl(html).map((a) => a.getAttribute('href'))
  it('t08 $1 is substituted from a group', () => {
    expect(hrefs(render('see #12', [{ pattern: '#(\\d+)', href: 'https://gh/o/r/pull/$1' }]))).toEqual(['https://gh/o/r/pull/12'])
  })
  it('t08 $$ is a literal dollar', () => {
    expect(hrefs(render('see #12', [{ pattern: '#(\\d+)', href: 'https://x/$$$1' }]))).toEqual(['https://x/$12'])
  })
  it('t08 a missing group is empty', () => {
    expect(hrefs(render('ac', [{ pattern: 'a(b)?c', href: 'https://x/$1/end/$7' }]))).toEqual(['https://x//end/'])
  })
  it('t08 a title template', () => {
    const [a] = rl(render('ADR-7', [{ pattern: 'ADR-(\\d+)', href: 'https://x/$1', title: 'ADR $1' }]))
    expect(a!.getAttribute('title')).toBe('ADR 7')
  })
  it('t08 flag i matches case-insensitively', () => {
    expect(rl(render('blr-11 and BLR-12', [{ pattern: 'blr-\\d+', flags: 'i', href: 'https://x/$0' }]))).toHaveLength(2)
  })
  it('t08 on overlap the earlier rule wins, wherever in the text the match starts', () => {
    const html = render('abbc', [
      { pattern: 'ab+', href: 'https://x/A' },
      { pattern: 'b+c', href: 'https://x/B' },
    ])
    expect(rl(html).map((a) => a.textContent)).toEqual(['abb'])
    expect(dom(html).textContent).toBe('abbc')
    const html2 = render('abc', [
      { pattern: 'bc', href: 'https://x/A' },
      { pattern: 'abc', href: 'https://x/B' },
    ])
    expect(hrefs(html2)).toEqual(['https://x/A'])
    expect(dom(html2).textContent).toBe('abc')
  })
  it('t08 independent matches of two rules both link, in text order', () => {
    const html = render('B-2 then A-1', [
      { pattern: 'A-\\d', href: 'https://x/a/$0' },
      { pattern: 'B-\\d', href: 'https://x/b/$0' },
    ])
    expect(hrefs(html)).toEqual(['https://x/b/B-2', 'https://x/a/A-1'])
  })
  it('t08 an empty match is skipped and does not loop', () => {
    const html = render('ab', [{ pattern: 'x*', href: 'https://x/$0' }])
    expect(rl(html)).toHaveLength(0)
    expect(dom(html).textContent).toBe('ab')
  })
  it('t08 flags g and y are ignored without a report', () => {
    const problems: LinkRuleProblem[] = []
    const html = render('BLR-1 and BLR-2', [{ ...TICKET, flags: 'gy' }], { report: (p) => problems.push(p) })
    expect(rl(html)).toHaveLength(2)
    expect(problems).toEqual([])
  })
})

describe('T-09 escaping and refused templates', () => {
  it('t09 a match with < & " is escaped text; the href gets encodeURIComponent', () => {
    const html = render('x<&"y', [{ pattern: '\\S+', href: 'https://x/$0' }])
    const [a] = rl(html)
    expect(a!.textContent).toBe('x<&"y')
    expect(a!.getAttribute('href')).toBe('https://x/' + encodeURIComponent('x<&"y'))
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/[<>]/)
  })
  it('t09 a capture with "><x cannot inject an attribute or an element', () => {
    const html = render('id:"><x', [{ pattern: 'id:(\\S+)', href: 'https://x/$1', title: 'id $1' }])
    const root = dom(html)
    const [a] = rl(html)
    expect(a!.getAttribute('href')).toBe('https://x/%22%3E%3Cx')
    expect(a!.getAttributeNames().sort()).toEqual(['class', 'data-av-link', 'href', 'rel', 'target', 'title'])
    expect(root.querySelector('x')).toBeNull()
    expect(a!.getAttribute('title')).toBe('id "><x')
    expect(html).toContain('title="id &quot;&gt;&lt;x"')
  })
  it('t09 the title carries the raw capture, escaped with esc, in one attribute', () => {
    const html = render('a"b>c<d&e', [{ pattern: 'a\\S+', href: 'https://x/$0', title: '$0 & more' }])
    expect(html).toContain('title="a&quot;b&gt;c&lt;d&amp;e &amp; more"')
    expect(rl(html)).toHaveLength(1)
  })
  it('t09 a refused href is reported once per rule', () => {
    const problems: LinkRuleProblem[] = []
    const rules = compileLinkRules([TICKET, { pattern: 'x\\d', href: 'javascript:$0' }], { report: (p) => problems.push(p) })
    renderMarkdown('x1 and x2 and BLR-1', { rules })
    renderMarkdown('x3', { rules })
    expect(problems.map((p) => p.rule)).toEqual([1])
    expect(problems[0]!.message).toContain('rule 1')
  })
  it('t09 a capture that cannot be URL-encoded (lone surrogate) skips that link only', () => {
    const problems: LinkRuleProblem[] = []
    const rules = compileLinkRules([{ pattern: '\\S+', href: 'https://x/$0' }], { report: (p) => problems.push(p) })
    const html = renderMarkdown('**a\uD800b** and ok', { rules })
    const root = dom(html)
    expect(root.querySelector('strong')).toBeTruthy()
    expect(rl(html).map((a) => a.textContent)).toEqual(['and', 'ok'])
    expect(root.textContent).toBe('a\uD800b and ok')
    expect(problems).toHaveLength(1)
  })
  it.each(['javascript:$0', 'data:text/html,$0'])('t09 a refused href %j leaves the match as plain text', (href) => {
    const html = render('x1 and x2', [{ pattern: 'x\\d', href }])
    expect(html).not.toContain('<a')
    expect(dom(html).textContent).toBe('x1 and x2')
  })
})

describe('T-10 compile-time problems, reported once', () => {
  const bad = [
    { pattern: '(', href: 'https://x/$0' },
    { pattern: 'x', flags: 'zz', href: 'https://x/$0' },
    { pattern: 5, href: 'https://x/$0' },
    { pattern: 'x' },
    { pattern: 'a'.repeat(501), href: 'https://x/$0' },
    { href: 'h'.repeat(2001) },
  ]
  it('t10 each bad rule is reported once with its index; the valid rule still links', () => {
    const problems: LinkRuleProblem[] = []
    const compiled = compileLinkRules([...bad, TICKET], { report: (p) => problems.push(p) })
    expect(problems.map((p) => p.rule)).toEqual([0, 1, 2, 3, 4, 5])
    for (const p of problems) {
      expect(p.message.length).toBeGreaterThan(0)
      expect(p.message).toContain(String(p.rule))
    }
    expect(compiled.size).toBe(1)
    expect(rl(renderMarkdown('BLR-11', { rules: compiled }))).toHaveLength(1)
  })
  it('t10 a title over 2,000 characters is reported', () => {
    const problems: LinkRuleProblem[] = []
    compileLinkRules([{ pattern: 'x', href: 'h', title: 't'.repeat(2001) }], { report: (p) => problems.push(p) })
    expect(problems.map((p) => p.rule)).toEqual([0])
  })
  it('t10 the 33rd rule is reported and dropped', () => {
    const problems: LinkRuleProblem[] = []
    const rules = Array.from({ length: 33 }, (_, i) => ({ pattern: `r${i}x`, href: `https://x/${i}` }))
    const compiled = compileLinkRules(rules, { report: (p) => problems.push(p) })
    expect(problems.map((p) => p.rule)).toEqual([32])
    expect(compiled.size).toBe(32)
    expect(rl(renderMarkdown('r31x r32x', { rules: compiled }))).toHaveLength(1)
  })
  it('t10 nothing throws on any input', () => {
    const inputs = [undefined, [], [null], [undefined], ['x'], [[]], [{}], [{ pattern: {} }], [{ pattern: 'x', href: 5 }]]
    for (const r of inputs) expect(() => renderMarkdown('x', { rules: compileLinkRules(r as any) })).not.toThrow()
  })
})

describe('T-11 runtime caps', () => {
  it('t11 a text run over 100,000 characters skips the rules, reported once', () => {
    const problems: LinkRuleProblem[] = []
    const rules = compileLinkRules([TICKET], { report: (p) => problems.push(p) })
    const long = 'BLR-11 ' + 'x'.repeat(100_001)
    expect(rl(renderMarkdown(long, { rules }))).toHaveLength(0)
    expect(rl(renderMarkdown(long, { rules }))).toHaveLength(0)
    expect(problems).toHaveLength(1)
    expect(problems[0]!.rule).toBe(0)
    // a text run just under the cap still links
    expect(rl(renderMarkdown('BLR-11 ' + 'x'.repeat(99_000), { rules }))).toHaveLength(1)
  })
  it('t11 after 1,000 matches the rest stays text, reported once', () => {
    const problems: LinkRuleProblem[] = []
    const rules = compileLinkRules([TICKET], { report: (p) => problems.push(p) })
    const md = Array.from({ length: 1001 }, (_, i) => `BLR-${i}`).join(' ')
    const html = renderMarkdown(md, { rules })
    expect(rl(html)).toHaveLength(1000)
    expect(dom(html).textContent).toBe(md)
    expect(html).not.toContain('>BLR-1000</a>')
    expect(problems).toHaveLength(1)
  })
  it('t11 a rule over the 20 ms budget is turned off, reported once, and stays off for the next description', () => {
    const problems: LinkRuleProblem[] = []
    let t = 0
    const rules = compileLinkRules([TICKET], { report: (p) => problems.push(p), now: () => (t += 25) })
    const first = rl(renderMarkdown('BLR-1 and BLR-2 and BLR-3', { rules }))
    // the exec that crosses the budget has found BLR-1: that match is kept, then the rule is off
    expect(first.map((a) => a.textContent)).toEqual(['BLR-1'])
    expect(problems).toHaveLength(1)
    expect(problems[0]!.rule).toBe(0)
    expect(rl(renderMarkdown('BLR-9', { rules }))).toHaveLength(0)
    expect(problems).toHaveLength(1)
  })
})
