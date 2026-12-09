/**
 * Minimal Markdown to HTML for descriptions: paragraphs, headings (as bold lines), lists, tables (GitHub style), fenced
 * and inline code, emphasis, links. Everything is escaped first, so the output is safe without a sanitizer; links are limited to
 * http(s), mailto, anchors and relative URLs.
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:'])
const DECODE: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' }

/**
 * A link target a reader can follow: http(s), mailto, an anchor or a relative URL; anything else (javascript:, data:,
 * vbscript:, ...) becomes `#`. `url` is escaped text (as `inline` sees it) and comes back as it was when it is kept.
 * The decision is made on the scheme a browser would see: a control character or whitespace anywhere is refused (a
 * browser strips or ignores them, so `\u0001javascript:` and `java\tscript:` are javascript: URLs), and so is a
 * character reference (`&#106;avascript:`, `&colon;`); what is left is parsed, and its scheme decides.
 */
export function safeUrl(url: string): string {
  const u = url.replace(/&(amp|lt|gt|quot);/g, (_m, e: string) => DECODE[e]!)
  if (/[\u0000-\u0020\u007f-\u00a0\u1680\u180e\u2000-\u200f\u2028\u2029\u202f\u205f\u3000\ufeff]|&#|&[a-z][a-z0-9]*;/i.test(u)) return '#'
  let parsed: URL
  try {
    parsed = new URL(u, 'https://x.invalid/')
  } catch {
    return '#'
  }
  // no scheme of its own (an anchor, a path, `//host`): relative to the page, resolved as http(s)
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) return parsed.protocol === 'https:' ? url : '#'
  return SAFE_SCHEMES.has(parsed.protocol) ? url : '#'
}

/**
 * an http(s) link to another site: `https://…`, or `//host/…` (a browser reads `\` as `/` there: `/\host`, `\\host`);
 * `mailto:` opens the mail client, in no tab
 */
const EXTERNAL = /^(https?:|[\\/]{2})/i

/** a link: `[text](url)`, bounded (no backtracking over long runs of brackets) */
const LINK = /\[([^[\]]{1,1000})\]\(([^()\s]{1,2000})\)/g

/** bold and italic over escaped text */
const emphasis = (t: string) =>
  t
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*)_/g, '$1<em>$2</em>')

function inline(s: string): string {
  const parts = s.split(/(`[^`]+`)/g)
  return parts
    .map((p) => {
      if (p.startsWith('`') && p.endsWith('`') && p.length > 1) return `<code>${esc(p.slice(1, -1))}</code>`
      let t = esc(p.replace(/\u0000/g, ''))
      // links become placeholders while emphasis is applied, so `_` or `*` in a URL never lands inside an attribute
      const links: string[] = []
      t = t.replace(LINK, (_m, text: string, url: string) => {
        const href = safeUrl(url)
        // an external link opens in a new tab; a relative, `#` or `mailto:` link stays in the page that shows the viewer
        const opens = EXTERNAL.test(href) ? ' target="_blank" rel="noopener noreferrer"' : ''
        links.push(`<a href="${href}"${opens} data-av-link>${emphasis(text)}</a>`)
        return `\u0000${links.length - 1}\u0000`
      })
      t = emphasis(t)
      return links.length ? t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => links[+i]!) : t
    })
    .join('')
}

/** the cells of a table row: `| a | b |` or `a | b` (a `\\|` stays inside its cell) */
const cells = (line: string): string[] => {
  const t = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
}
const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) && line.includes('-')
const alignOf = (c: string) => (/^:-+:$/.test(c) ? 'center' : /-+:$/.test(c) ? 'right' : '')

/** a table: header, separator, rows; a cell's alignment comes from the separator's colons */
function table(head: string, sep: string, rows: string[]): string {
  const h = cells(head)
  const al = cells(sep).map(alignOf)
  const td = (tag: string, c: string, k: number) => `<${tag}${al[k] ? ` style="text-align:${al[k]}"` : ''}>${inline(c)}</${tag}>`
  const body = rows
    .map((r) => {
      const cs = cells(r)
      return `<tr>${h.map((_x, k) => td('td', cs[k] ?? '', k)).join('')}</tr>`
    })
    .join('')
  return `<div class="lb-md-tw"><table><thead><tr>${h.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${body}</tbody></table></div>`
}

export function markdownToHtml(src: string): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let para: string[] = []
  let list: string[] | undefined
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join(' '))}</p>`)
    para = []
    if (list) out.push(`<ul>${list.map((l) => `<li>${inline(l)}</li>`).join('')}</ul>`)
    list = undefined
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (/^\s*```/.test(line)) {
      flush()
      const code: string[] = []
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) code.push(lines[i]!)
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`)
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    // a table: a row with pipes, then a separator row of dashes
    if (line.includes('|') && i + 1 < lines.length && isSeparator(lines[i + 1]!)) {
      flush()
      const rows: string[] = []
      let j = i + 2
      for (; j < lines.length && lines[j]!.includes('|') && lines[j]!.trim(); j++) rows.push(lines[j]!)
      out.push(table(line, lines[i + 1]!, rows))
      i = j - 1
      continue
    }
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line)
    if (h) {
      flush()
      out.push(`<p><strong>${inline(h[1]!)}</strong></p>`)
      continue
    }
    const li = /^\s*(?:[-*+]|\d+\.)\s+(.*)$/.exec(line)
    if (li) {
      if (para.length) {
        out.push(`<p>${inline(para.join(' '))}</p>`)
        para = []
      }
      ;(list ??= []).push(li[1]!)
      continue
    }
    if (list) flush()
    para.push(line.trim())
  }
  flush()
  return out.join('')
}

/**
 * Markdown as the plain text a reader reads (one line: code fences, emphasis, links and HTML tags reduced to their
 * text), for a table cell or a tooltip.
 */
export function markdownToText(src: string): string {
  return src
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[([^[\]]{0,1000})\]\([^()]{0,2000}\)/g, '$1')
    .replace(/\[([^[\]]{1,1000})\]\([^()]{0,2000}\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=$|[^\w*])/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}
