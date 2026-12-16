// renderMarkdown: Markdown descriptions on marked. T-01 structures, T-02 safety overrides, T-03 links around code,
// T-38 the output contract api-viewer-next#004 builds on (design.md § Cross-project contract).
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vite-plus/test'
import { compileLinkRules } from '../../../src/core/link-rules'
import { renderMarkdown, type SchemaTarget } from '../../../src/core/md-render'

/** marked separates blocks with newlines; the contract is about tags, so compare without them */
const compact = (html: string) => html.replace(/>\s*\n\s*</g, '><').trim()
const dom = (html: string) => {
  const doc = new Window().document
  const root = doc.createElement('div')
  root.innerHTML = html
  return root
}

const PET: SchemaTarget = { entry: 'pets.yaml:schemas/Pet', title: 'Pet' }
const resolve = (text: string): SchemaTarget | undefined => (text === 'Pet' || text === '#/components/schemas/Pet' ? PET : undefined)

describe('T-01 renderMarkdown: CommonMark and GFM structures', () => {
  it('t01 a nested list is a ul inside the li', () => {
    expect(compact(renderMarkdown('- a\n  - b\n- c'))).toBe('<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>')
  })
  it('t01 a numbered list is an ol', () => {
    expect(compact(renderMarkdown('1. one\n2. two'))).toBe('<ol><li>one</li><li>two</li></ol>')
  })
  it('t01 a quote is a blockquote', () => {
    expect(compact(renderMarkdown('> quoted'))).toBe('<blockquote><p>quoted</p></blockquote>')
  })
  it('t01 a heading is a bold line, never h1-h6', () => {
    expect(compact(renderMarkdown('## Head'))).toBe('<p><strong>Head</strong></p>')
  })
  it('t01 a table is wrapped in div.lb-md-tw and keeps the column alignment', () => {
    const html = compact(renderMarkdown('| a | b |\n|:-:|--:|\n| 1 | 2 |'))
    expect(html.startsWith('<div class="lb-md-tw"><table>')).toBe(true)
    expect(html.endsWith('</table></div>')).toBe(true)
    expect(html).toContain('<th style="text-align:center">a</th>')
    expect(html).toContain('<th style="text-align:right">b</th>')
    expect(html).toContain('<td style="text-align:center">1</td>')
  })
  it('t01 a fenced block is pre > code without a language class', () => {
    const html = compact(renderMarkdown('```js\nlet a = 1\n```'))
    expect(html).toBe('<pre><code>let a = 1\n</code></pre>')
    expect(html).not.toContain('class=')
  })
  it('t01 --- is an hr written without a slash', () => {
    expect(compact(renderMarkdown('a\n\n---\n\nb'))).toBe('<p>a</p><hr><p>b</p>')
  })
  it('t01 ~~x~~ is <s>, never <del>', () => {
    const html = renderMarkdown('~~x~~')
    expect(compact(html)).toBe('<p><s>x</s></p>')
    expect(html).not.toContain('<del')
  })
})

describe('T-02 renderMarkdown: safety overrides', () => {
  it('t02 raw HTML, block and inline, shows as escaped text', () => {
    const html = renderMarkdown('<script>x</script>\n\nsome <b>y</b> text')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;script&gt;x&lt;/script&gt;')
    expect(html).toContain('&lt;b&gt;y&lt;/b&gt;')
  })
  it('t02 a javascript: link target becomes #', () => {
    const a = dom(renderMarkdown('[a](javascript:alert)')).querySelector('a')!
    expect(a.getAttribute('href')).toBe('#')
    expect(a.hasAttribute('data-av-link')).toBe(true)
  })
  it('t02 an image is a link to the image with its alt text, and never an img', () => {
    const html = renderMarkdown('![alt](https://i/x.png)')
    expect(html).not.toContain('<img')
    const a = dom(html).querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://i/x.png')
    expect(a.hasAttribute('data-av-link')).toBe(true)
    expect(a.textContent).toBe('alt')
  })
  it('t02 task list boxes are text characters, never inputs', () => {
    const html = renderMarkdown('- [ ] todo\n- [x] done')
    expect(html).not.toContain('<input')
    expect(html).toContain('☐ todo')
    expect(html).toContain('☑ done')
  })
  it('t02 a bare URL is an autolink that opens in a new tab', () => {
    const a = dom(renderMarkdown('see https://ex.com/a now')).querySelector('a')!
    expect(a.getAttribute('href')).toBe('https://ex.com/a')
    expect(a.hasAttribute('data-av-link')).toBe(true)
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })
})

// marked leaves text raw (escaped: true) after an inline <code>, <pre>, <kbd> or <script>; the renderer escapes it anyway
describe('T-02 renderMarkdown: text after a raw inline tag is still escaped (verify phase 2, F1)', () => {
  const payloads = [
    '<code><img src=x onerror=alert(1)//',
    '<kbd><svg onload=alert(1)',
    '<pre><img src=x onerror=alert(1)>',
    '<script><img src=x onerror=alert(1)//',
    '<code>a < b "q" \'s\'</code>',
    '<pre>a < b "q"',
    'text <code>x <b>y</b> z',
    '- <code><img src=x onerror=1//\n- two',
    '| a |\n|---|\n| <kbd><svg onload=1 |',
    '> <code><img src=x onerror=1//',
  ]
  it.each(payloads)('t02 %j: no element from the payload, no raw < > " outside tags', (md) => {
    const html = renderMarkdown(md)
    const root = dom(html)
    for (const tag of ['img', 'svg', 'script', 'b', 'kbd', 'pre', 'code']) {
      // only the renderer's own code/pre tags could exist, and these payloads have no code spans or fences
      expect(root.querySelector(tag), `${tag} in ${html}`).toBeNull()
    }
    for (const el of root.querySelectorAll('*'))
      expect(
        el.getAttributeNames().filter((a) => a.startsWith('on')),
        el.outerHTML,
      ).toEqual([])
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/[<>"]/)
    for (const t of html.match(/<[^>]*>/g) ?? []) expect(t).toMatch(/^<\/?[a-z][a-z0-9]*(?:\s+[a-z][a-z-]*(?:="[^"<>]*")?)*\s*>$/)
  })
  it('t02 the text after the raw tag reads as written', () => {
    expect(dom(renderMarkdown('<code>a < b "q"</code>')).textContent).toBe('<code>a < b "q"</code>')
  })
})

describe('T-03 renderMarkdown: links around code', () => {
  it('t03 an external link around a code span is one a with the code inside', () => {
    const root = dom(renderMarkdown('[`Pet`](https://x)', { resolve }))
    const links = root.querySelectorAll('a')
    expect(links.length).toBe(1)
    expect(links[0]!.getAttribute('href')).toBe('https://x')
    expect(links[0]!.classList.contains('lb-sl')).toBe(false)
    expect(links[0]!.innerHTML).toBe('<code>Pet</code>')
  })
  it('t03 a ref link around a code span is one schema link with the code inside', () => {
    const html = renderMarkdown('[`Pet`](#/components/schemas/Pet)', { resolve })
    const links = dom(html).querySelectorAll('a')
    expect(links.length).toBe(1)
    const a = links[0]!
    expect(a.classList.contains('lb-sl')).toBe(true)
    expect(a.getAttribute('href')).toBe('#')
    expect(a.getAttribute('data-entry')).toBe(PET.entry)
    expect(a.hasAttribute('data-av-link')).toBe(true)
    expect(a.innerHTML).toBe('<code>Pet</code>')
    expect(html).not.toMatch(/<a[^>]*><a/)
  })
  it('t03 a lone code span the resolver knows becomes one schema link', () => {
    const a = dom(renderMarkdown('see `Pet` here', { resolve })).querySelector('a.lb-sl')!
    expect(a.getAttribute('data-entry')).toBe(PET.entry)
    expect(a.getAttribute('title')).toBe('Open Pet')
    expect(a.innerHTML).toBe('<code>Pet</code>')
  })
  it('t03 without a resolver a code span stays plain code', () => {
    expect(renderMarkdown('see `Pet` here')).not.toContain('<a')
  })
})

// The contract of api-viewer-next#004: a closed tag and attribute set, strict quoting, stable output.
describe('T-38 renderMarkdown: the output contract', () => {
  const TAGS = new Set([
    'p',
    'ul',
    'ol',
    'li',
    'blockquote',
    'pre',
    'code',
    'hr',
    'div',
    'table',
    'thead',
    'tbody',
    'tr',
    'th',
    'td',
    'strong',
    'em',
    's',
    'a',
    'br',
    'span',
  ])
  const ATTRS: Record<string, string[]> = {
    a: ['href', 'class', 'data-av-link', 'data-entry', 'target', 'rel', 'title'],
    ol: ['start'],
    th: ['style'],
    td: ['style'],
    div: ['class'],
    span: ['class', 'aria-hidden'],
  }
  const CORPUS = [
    '- a\n  - b\n- c',
    '3. three\n4. four',
    '> quote with **bold** and *em*',
    '## Head',
    '| a | b | c |\n|:--|:-:|--:|\n| 1 | `x` | 3 |',
    '```js\nlet a = "<b>" > 1\n```',
    '---',
    '~~gone~~ and line  \nbreak',
    'raw <b>bold</b> and <script>x</script> and <img src=x onerror=y>',
    'an entity &copy; and &#169; and & alone and 1 < 2 > 0',
    '[author](https://example.com/a?b=1&c=2) and [rel](docs/auth.md) and [bad](javascript:alert(1))',
    '[gt](https://e.com/?q=a>b "ti>tle") and [quote](https://e.com/?q="a" \'t"x\') and [lt](<https://e.com/a<b>)',
    'bare https://ex.com/a?x=1&y=2 url',
    '![alt "q" <i>](https://i/x.png)',
    '- [ ] todo\n- [x] done',
    'raw <code>a < b "q" \' and <kbd><svg onload=alert(1)',
    'a code span `Pet` and `Unknown` and a ref [`Pet`](#/components/schemas/Pet) and [text](#/components/schemas/Pet)',
  ].join('\n\n')
  const rules = compileLinkRules([
    { pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', href: 'https://yt.example.com/issue/$0', title: 'Issue $0 "x" <y> & z' },
    { pattern: '#(\\d+)', href: '/pull/$1' },
  ])
  const SRC = CORPUS + '\n\nsee BLR-11, #12 and BLR-12.'
  const html = renderMarkdown(SRC, { resolve, rules })

  it('t38 every element is in the contract tag set; no svg, img, input, ins, del', () => {
    const names = [...html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)/g)].map((m) => m[1]!.toLowerCase())
    expect(names.length).toBeGreaterThan(20)
    for (const n of names) expect(TAGS.has(n), `tag <${n}>`).toBe(true)
    for (const n of ['svg', 'img', 'input', 'ins', 'del']) expect(names).not.toContain(n)
    expect(html).not.toContain('<!--')
  })

  it('t38 every attribute is in the contract attribute set', () => {
    for (const el of dom(html).querySelectorAll('*')) {
      const allowed = ATTRS[el.tagName.toLowerCase()] ?? []
      for (const a of el.getAttributeNames()) expect(allowed, `${el.tagName} ${a}`).toContain(a)
    }
  })

  it('t38 values are double-quoted with no raw ", < or >, and every tag matches <[^>]+> exactly (review F20)', () => {
    const tag = /^<\/?[a-z][a-z0-9]*(?:\s+[a-z][a-z-]*(?:="[^"<>]*")?)*\s*>$/
    const tags = html.match(/<[^>]*>/g) ?? []
    expect(tags.length).toBeGreaterThan(20)
    for (const t of tags) expect(t, t).toMatch(tag)
    // outside tags nothing is raw either: text is escaped
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/[<>]/)
    // the hostile attribute values arrived escaped, not dropped
    expect(html).toContain('a&gt;b')
    expect(html).toContain('&quot;')
    expect(html).not.toMatch(/\/>/)
  })

  it('t38 entities the author wrote pass through; raw HTML is escaped text', () => {
    expect(html).toContain('&copy;')
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;')
    expect(html).not.toMatch(/<b>|<script|<img/)
  })

  it('t38 a schema link has href "#" and data-entry; a ref link and a code span give the same entry', () => {
    const links = [...dom(html).querySelectorAll('a.lb-sl')]
    expect(links.length).toBeGreaterThanOrEqual(2)
    for (const a of links) {
      expect(a.getAttribute('href')).toBe('#')
      expect(a.getAttribute('data-entry')).toBe(PET.entry)
      expect(a.hasAttribute('data-av-link')).toBe(true)
    }
  })

  it('t38 an author link carries href and data-av-link and no lb-sl / lb-rl class', () => {
    const a = dom(html).querySelector('a[href="https://example.com/a?b=1&c=2"]')!
    expect(a).toBeTruthy()
    expect(a.hasAttribute('data-av-link')).toBe(true)
    expect(a.getAttribute('class')).toBeNull()
  })

  it('t38 an external rule link ends with exactly one empty .lb-ext; a relative one has none', () => {
    const root = dom(html)
    const ext = [...root.querySelectorAll('a.lb-rl[href^="https://"]')]
    expect(ext).toHaveLength(2)
    for (const a of ext) {
      expect(a.hasAttribute('data-av-link')).toBe(true)
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
      expect(a.getAttribute('title')).toBe(`Issue ${a.textContent} "x" <y> & z`)
      expect(a.querySelectorAll('span.lb-ext')).toHaveLength(1)
      const s = a.lastChild as unknown as Element
      expect(s.tagName.toLowerCase()).toBe('span')
      expect(s.getAttribute('class')).toBe('lb-ext')
      expect(s.getAttribute('aria-hidden')).toBe('true')
      expect(s.childNodes.length).toBe(0)
    }
    const rel = root.querySelector('a.lb-rl[href="/pull/12"]')!
    expect(rel).toBeTruthy()
    expect(rel.querySelector('.lb-ext')).toBeNull()
    expect(rel.hasAttribute('target')).toBe(false)
    expect(root.querySelectorAll('span.lb-ext')).toHaveLength(2)
  })

  it('t38 strikethrough is <s>', () => {
    expect(html).toContain('<s>gone</s>')
  })

  it('t38 the same input rendered twice is byte-equal', () => {
    expect(renderMarkdown(SRC, { resolve, rules })).toBe(html)
  })
})
