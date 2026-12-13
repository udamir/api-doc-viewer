/**
 * Description Markdown to HTML on marked (CommonMark + GFM). marked's lexer and parser are used as they are; only
 * renderer methods are overridden, so the output stays inside a closed tag and attribute set (design.md
 * § Cross-project contract): raw HTML is escaped text, images are links to the image, headings are bold lines, task
 * boxes are characters, `~~x~~` is `<s>`, every link target passes `safeUrl`, and every attribute value is escaped.
 * Between lexing and parsing a token walk replaces code spans and ref links that name a schema with schema links.
 * Pure: no DOM and no globals, so it runs on the page, in a worker, in Node or for SSR.
 */
import { Marked, type Token, type Tokens } from 'marked'
import { safeUrl } from './markdown'

export interface SchemaTarget {
  /** the entry the link opens (its id) */
  entry: string
  /** the entry's title, for the link's tooltip */
  title: string
  /** the entry's file, when it is not the description's own */
  file?: string
  /** that file's title (default its id) */
  fileTitle?: string
}
export interface DescriptionLinks {
  /** a code span's text ('code') or a link's href ('href') → the entry it names */
  resolve?(text: string, from: 'code' | 'href'): SchemaTarget | undefined
}

/** an attribute value: `&` `<` `>` `"` escaped, so a `<[^>]+>` tokenizer is exact over the output */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** text content, escaped as marked escapes it (`'` too) */
const escText = (s: string) => esc(s).replace(/'/g, '&#39;')

/**
 * an http(s) link to another site: `https://…`, or `//host/…` (a browser reads `\` as `/` there: `/\host`, `\\host`);
 * `mailto:` opens the mail client, in no tab
 */
const EXTERNAL = /^(https?:|[\\/]{2})/i
const OPENS = ' target="_blank" rel="noopener noreferrer"'

/** a link token the walk marked as a schema link */
type AvLink = Tokens.Link & { avEntry?: SchemaTarget }

const md = new Marked({ gfm: true, breaks: false, async: false })
md.use({
  renderer: {
    // raw HTML, block or inline, is shown as text
    html({ text, block }) {
      const t = escText(block ? text.trim() : text)
      return block ? (t ? `<p>${t}</p>` : '') : t
    },
    link(token) {
      const { href, title, tokens } = token
      const inner = this.parser.parseInline(tokens)
      const target = (token as AvLink).avEntry
      if (target) {
        const where = target.file ? ` in ${target.fileTitle ?? target.file}` : ''
        return `<a href="#" class="lb-sl" data-av-link data-entry="${esc(target.entry)}" title="${esc(`Open ${target.title}${where}`)}">${inner}</a>`
      }
      const url = safeUrl(href)
      const opens = EXTERNAL.test(url) ? OPENS : ''
      return `<a href="${esc(url)}" data-av-link${opens}${title ? ` title="${esc(title)}"` : ''}>${inner}</a>`
    },
    // an image is a link to it with its alt text: no remote loads, no layout jumps
    image({ href, title, text }) {
      const url = safeUrl(href)
      const opens = EXTERNAL.test(url) ? OPENS : ''
      return `<a href="${esc(url)}" data-av-link${opens}${title ? ` title="${esc(title)}"` : ''}>${escText(text)}</a>`
    },
    // blocks are written without newlines between them: the HTML's text is the description's text, nothing more
    paragraph({ tokens }) {
      return `<p>${this.parser.parseInline(tokens)}</p>`
    },
    blockquote({ tokens }) {
      return `<blockquote>${this.parser.parse(tokens)}</blockquote>`
    },
    list({ ordered, start, items }) {
      const tag = ordered ? 'ol' : 'ul'
      const from = ordered && start !== '' && start !== 1 ? ` start="${start}"` : ''
      return `<${tag}${from}>${items.map((it) => this.listitem(it)).join('')}</${tag}>`
    },
    listitem({ tokens }) {
      return `<li>${this.parser.parse(tokens)}</li>`
    },
    hr() {
      return '<hr>'
    },
    // a heading is a bold line, so a description never outgrows its line
    heading({ tokens }) {
      return `<p><strong>${this.parser.parseInline(tokens)}</strong></p>`
    },
    table(token) {
      const cell = (c: Tokens.TableCell) => {
        const tag = c.header ? 'th' : 'td'
        return `<${tag}${c.align ? ` style="text-align:${c.align}"` : ''}>${this.parser.parseInline(c.tokens)}</${tag}>`
      }
      const head = `<tr>${token.header.map(cell).join('')}</tr>`
      const body = token.rows.map((r) => `<tr>${r.map(cell).join('')}</tr>`).join('')
      return `<div class="lb-md-tw"><table><thead>${head}</thead>${body ? `<tbody>${body}</tbody>` : ''}</table></div>`
    },
    code({ text }) {
      return `<pre><code>${escText(text ? `${text.replace(/\n$/, '')}\n` : '')}</code></pre>`
    },
    checkbox({ checked }) {
      return checked ? '☑ ' : '☐ '
    },
    // `<del>` and `<ins>` are left to the description diff as its marks
    del({ tokens }) {
      return `<s>${this.parser.parseInline(tokens)}</s>`
    },
  },
})

/** the walk's view of a token: its children, wherever marked keeps them */
type Node = Token & { tokens?: Token[]; items?: Token[]; header?: Tokens.TableCell[]; rows?: Tokens.TableCell[][] }

/**
 * Our own walk over the lexer's output (marked's `walkTokens` knows neither parents nor links): it never descends into
 * links, images, code or raw HTML; a code span or a link that names a schema becomes a schema link.
 */
function walk(tokens: Token[], links: DescriptionLinks): void {
  const resolve = links.resolve
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as Node
    switch (t.type) {
      case 'link': {
        const target = resolve?.(t.href as string, 'href')
        if (target) (t as AvLink).avEntry = target
        continue
      }
      case 'codespan': {
        const target = resolve?.(t.text as string, 'code')
        if (target) {
          const link: AvLink = { type: 'link', raw: t.raw, href: '#', text: t.text as string, tokens: [t], avEntry: target }
          tokens[i] = link
        }
        continue
      }
      case 'image':
      case 'code':
      case 'html':
      case 'escape':
        continue
    }
    if (t.tokens) walk(t.tokens, links)
    if (t.items) walk(t.items, links)
    if (t.header) for (const c of t.header) walk(c.tokens, links)
    if (t.rows) for (const r of t.rows) for (const c of r) walk(c.tokens, links)
  }
}

/** Markdown → HTML, safe without a sanitizer; `links` turns schema names into schema links */
export function renderMarkdown(src: string, links?: DescriptionLinks): string {
  try {
    const tokens = md.lexer(src)
    if (links) walk(tokens, links)
    return md.parser(tokens)
  } catch {
    // marked does not throw on any string; the guard keeps a description readable if it ever does
    return `<p>${escText(src)}</p>`
  }
}
