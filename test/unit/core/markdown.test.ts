// Markdown descriptions come from untrusted API documents: link targets are limited to http(s), mailto, anchors and
// relative URLs whatever the spelling, the link pattern runs in linear time, and emphasis never reaches into a link.
import { describe, expect, it } from 'vite-plus/test'
import { markdownToText, safeUrl } from '../../../src/core/markdown'
import { renderMarkdown as render } from '../../../src/core/md-render'

// shared CI runners are about 2x slower: the time limits there get a 3x margin; they still catch super-linear blow-ups
const SLOW = process.env.CI ? 3 : 1

// marked separates blocks with newlines; these expectations are about tags, so the newlines between tags are dropped.
// The old converter's suite is kept; each expectation that differs because the new renderer is CommonMark is marked CM.
const renderMarkdown = (md: string) =>
  render(md)
    .replace(/>\s*\n\s*</g, '><')
    .trim()

const hrefOf = (md: string) => /href="([^"]*)"/.exec(renderMarkdown(md))?.[1]

describe('T-04 markdown links: safe targets only', () => {
  const unsafe = [
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    '\u0001javascript:alert(1)',
    '\u001fjavascript:alert(1)',
    'java\u0000script:alert(1)',
    'java\u0008script:alert(1)',
    ' javascript:alert(1)',
    '﻿javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'DATA:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '&#106;avascript:alert(1)',
    '&#x6A;avascript:alert(1)',
    'javascript&colon;alert(1)',
    'jav&#x09;ascript:alert(1)',
    'java&Tab;script:alert(1)',
  ]
  it.each(unsafe)('%j becomes #', (u) => {
    expect(hrefOf(`[x](${u})`) ?? '#').toBe('#')
    expect(safeUrl(u)).toBe('#')
  })

  it('whitespace inside a target is refused (java\\tscript:)', () => {
    expect(safeUrl('java\tscript:alert(1)')).toBe('#')
    expect(safeUrl('java\nscript:alert(1)')).toBe('#')
    expect(safeUrl(' javascript:alert(1)')).toBe('#')
    // the link pattern does not take whitespace in a target: no anchor at all
    expect(renderMarkdown('[x](java\tscript:alert(1))')).not.toContain('<a ')
  })

  const safe = [
    'https://example.com/a?b=1&c=2#d',
    'http://example.com',
    'HTTPS://EXAMPLE.COM/',
    'mailto:someone@example.com',
    '#section',
    '/relative/path',
    './sibling',
    '../parent',
    'page.html',
    '//cdn.example.com/x',
  ]
  it.each(safe)('%j stays as it is', (u) => {
    const escaped = u.replace(/&/g, '&amp;')
    expect(hrefOf(`[x](${u})`)).toBe(escaped)
  })

  it('a link renders with its attributes', () => {
    expect(renderMarkdown('see [the docs](https://example.com)')).toBe(
      '<p>see <a href="https://example.com" data-av-link target="_blank" rel="noopener noreferrer">the docs</a></p>',
    )
  })

  it('an external http(s) link opens in a new tab; a relative, `#` or mailto: link stays in the page', () => {
    const targetOf = (u: string) => /target="([^"]*)"/.exec(renderMarkdown(`[x](${u})`))?.[1]
    // a browser reads `\` as `/` there: `/\host` and `\\host` are other hosts. CM: `\\` in Markdown is an escaped
    // backslash, so the href `\\host` is written `\\\\host` (`\\host` in Markdown is the path `\host`, same host)
    for (const u of ['https://example.com', '//cdn.example.com/x', '/\\evil.example', '\\\\\\\\evil.example'])
      expect(targetOf(u)).toBe('_blank')
    for (const u of [
      '\\\\evil.example',
      '#section',
      '/relative/path',
      './sibling',
      '../parent',
      'page.html',
      'mailto:a@b.c',
      'javascript:alert(1)',
    ])
      expect(targetOf(u)).toBeUndefined()
  })
})

describe('T-04 markdown: linear time on hostile input', () => {
  const time = (f: () => unknown) => {
    const t0 = performance.now()
    f()
    return performance.now() - t0
  }
  it.each([
    ['[a', '[a'.repeat(20000)],
    ['[a](b', '[a](b'.repeat(10000)],
    ['[a]', '[a]'.repeat(20000)],
    ['](', ']('.repeat(20000)],
  ])('%s repeated runs in < 50 ms', (_n, s) => {
    // warm up on the same input: the first, cold render pays for JIT and regex compilation, not for its length
    renderMarkdown(s)
    expect(time(() => renderMarkdown(s))).toBeLessThan(50 * SLOW)
    expect(time(() => markdownToText(s))).toBeLessThan(50 * SLOW)
  })
})

describe('T-04 markdown: emphasis next to links', () => {
  it('foo _bar [x](y) baz: a valid anchor', () => {
    const html = renderMarkdown('foo _bar [x](y) baz')
    expect(html).toContain('<a href="y" data-av-link>x</a>')
    expect(html).toBe('<p>foo _bar <a href="y" data-av-link>x</a> baz</p>')
  })

  it('underscores and stars in a URL stay in the URL', () => {
    expect(hrefOf('a _b [x](https://e.com/_c_/d) e_')).toBe('https://e.com/_c_/d')
    expect(hrefOf('**[x](https://e.com/**y**)**')).toBe('https://e.com/**y**')
    const html = renderMarkdown('a _b [x](https://e.com/_c_/d) e_')
    expect(html).not.toMatch(/href="[^"]*<em>/)
  })

  it('emphasis around and inside a link', () => {
    expect(renderMarkdown('**[x](y)**')).toBe('<p><strong><a href="y" data-av-link>x</a></strong></p>')
    expect(renderMarkdown('[**x**](y)')).toBe('<p><a href="y" data-av-link><strong>x</strong></a></p>')
  })

  it('a NUL in the text cannot forge a link placeholder', () => {
    const html = renderMarkdown('a \u00000\u0000 [x](y)')
    expect(html.match(/<a /g)).toHaveLength(1)
    expect(html).toContain('<a href="y" data-av-link>x</a>')
    expect(html).not.toContain('\u0000\u0000')
  })
})

describe('T-04 markdown blocks', () => {
  it('a table: header, aligned columns from the separator, an escaped pipe inside a cell, missing cells empty', () => {
    const html = renderMarkdown('| a | b | c |\n|:--|:--:|--:|\n| 1 | x \\| y |\n| **2** | `z` | 3 |')
    expect(html.replace(/ style="text-align:left"/g, '')).toBe(
      '<div class="lb-md-tw"><table><thead><tr><th>a</th><th style="text-align:center">b</th><th style="text-align:right">c</th></tr></thead>' +
        '<tbody><tr><td>1</td><td style="text-align:center">x | y</td><td style="text-align:right"></td></tr>' +
        '<tr><td><strong>2</strong></td><td style="text-align:center"><code>z</code></td><td style="text-align:right">3</td></tr></tbody></table></div>',
    )
  })

  it('headings as bold lines, lists after a paragraph, a paragraph after a list, fenced code escaped', () => {
    // CM: `2. two` after a bullet list starts an ol (start=2); `after` has no blank line before it, so it continues the
    // item (lazy continuation) instead of being a paragraph of its own
    expect(renderMarkdown('# Title\nsome *text*\n- one\n2. two\nafter\n\n```js\n<b>&\n```')).toBe(
      '<p><strong>Title</strong></p><p>some <em>text</em></p><ul><li>one</li></ul><ol start="2"><li>two\nafter</li></ol><pre><code>&lt;b&gt;&amp;\n</code></pre>',
    )
  })

  it('a paragraph after a list needs a blank line', () => {
    expect(renderMarkdown('- one\n- two\n\nafter')).toBe('<ul><li>one</li><li>two</li></ul><p>after</p>')
  })

  it('CRLF line ends and blank lines split paragraphs; a pipe without a separator is text', () => {
    // CM: a soft line break stays a newline in the text (the browser renders it as a space)
    expect(renderMarkdown('a | b\r\nc\r\n\r\nd')).toBe('<p>a | b\nc</p><p>d</p>')
  })

  it('relative links, anchors and mailto are kept; a protocol-relative link to another host too (it is http(s))', () => {
    expect(safeUrl('docs/auth.md')).toBe('docs/auth.md')
    expect(safeUrl('#section')).toBe('#section')
    expect(safeUrl('mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(safeUrl('//example.com/x')).toBe('//example.com/x')
    expect(safeUrl('&amp;#106;avascript:x')).toBe('#')
  })
})
