/**
 * Description Markdown to HTML on marked (CommonMark + GFM). marked's lexer and parser are used as they are; only
 * renderer methods are overridden, so the output stays inside a closed tag and attribute set (design.md
 * § Cross-project contract): raw HTML is escaped text, images are links to the image, headings are bold lines, task
 * boxes are characters, `~~x~~` is `<s>`, every link target passes `safeUrl`, and every attribute value is escaped.
 * Between lexing and parsing a token walk replaces code spans and ref links that name a schema with schema links.
 * Pure: no DOM and no globals, so it runs on the page, in a worker, in Node or for SSR.
 */
import { Marked, type Token, type Tokens } from 'marked'
import { type CompiledRules, matchRules, newRuleRun, type RuleRun } from './link-rules'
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
  /** link rules (`compileLinkRules`), applied to text outside links and code */
  rules?: CompiledRules
  /** a code span's text ('code') or a link's href ('href') → the entry it names */
  resolve?(text: string, from: 'code' | 'href'): SchemaTarget | undefined
}

/** an attribute value: `&` `<` `>` `"` escaped, so a `<[^>]+>` tokenizer is exact over the output */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** text content, escaped as marked escapes it (`'` too) */
const escText = (s: string) => esc(s).replace(/'/g, '&#39;')
/**
 * inline text, escaped as marked escapes text, keeping the character references the author wrote (`&copy;`); always,
 * whatever marked's `escaped` flag says (marked sets it after an inline `<code>`, `<pre>`, `<kbd>` or `<script>` and then
 * leaves the text raw, while this renderer shows those tags as text)
 */
const escInline = (s: string) =>
  s.replace(/[<>"']|&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g, (c) =>
    c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : c === "'" ? '&#39;' : '&amp;',
  )

/**
 * an http(s) link to another site: `https://…`, or `//host/…` (a browser reads `\` as `/` there: `/\host`, `\\host`);
 * `mailto:` opens the mail client, in no tab
 */
const EXTERNAL = /^(https?:|[\\/]{2})/i
const OPENS = ' target="_blank" rel="noopener noreferrer"'

/** a link token the walk made: a schema link (`avEntry`) or a rule link (`avRule`, its href and title final) */
type AvLink = Tokens.Link & { avEntry?: SchemaTarget; avRule?: { href: string; title: string } }

const md = new Marked({ gfm: true, breaks: false, async: false })
md.use({
  renderer: {
    // text and escapes are always escaped: no token's `escaped` flag is trusted
    text(token) {
      return 'tokens' in token && token.tokens ? this.parser.parseInline(token.tokens) : escInline(token.text)
    },
    // raw HTML, block or inline, is shown as text
    html({ text, block }) {
      const t = escText(block ? text.trim() : text)
      return block ? (t ? `<p>${t}</p>` : '') : t
    },
    link(token) {
      const { href, title, tokens } = token
      const inner = this.parser.parseInline(tokens)
      const rule = (token as AvLink).avRule
      if (rule) {
        // D-16: the href was checked by safeUrl when the match was taken; an external one gets the icon
        const ext = EXTERNAL.test(rule.href)
        const icon = ext ? '<span class="lb-ext" aria-hidden="true"></span>' : ''
        return `<a href="${esc(rule.href)}" class="lb-rl" data-av-link${ext ? OPENS : ''} title="${esc(rule.title)}">${inner}${icon}</a>`
      }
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
function walk(tokens: Token[], links: DescriptionLinks, run: RuleRun): void {
  const resolve = links.resolve
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i] as Node
    switch (t.type) {
      case 'text': {
        if (t.tokens || !links.rules) break
        const pieces = ruleLinks(t as Tokens.Text, links.rules, run)
        if (pieces) {
          tokens.splice(i, 1, ...pieces)
          i += pieces.length - 1
        }
        continue
      }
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
    if (t.tokens) walk(t.tokens, links, run)
    if (t.items) walk(t.items, links, run)
    if (t.header) for (const c of t.header) walk(c.tokens, links, run)
    if (t.rows) for (const r of t.rows) for (const c of r) walk(c.tokens, links, run)
  }
}

/** a text token split at the rules' matches into text and rule links; undefined when nothing matched */
function ruleLinks(t: Tokens.Text, rules: CompiledRules, run: RuleRun): Token[] | undefined {
  const found = matchRules(rules, t.text, run)
  if (!found.length) return undefined
  const text = (s: string): Tokens.Text => ({ type: 'text', raw: s, text: s })
  const out: Token[] = []
  let at = 0
  for (const m of found) {
    if (m.start > at) out.push(text(t.text.slice(at, m.start)))
    const s = t.text.slice(m.start, m.end)
    const link: AvLink = { type: 'link', raw: s, href: m.href, text: s, tokens: [text(s)], avRule: { href: m.href, title: m.title } }
    out.push(link)
    at = m.end
  }
  if (at < t.text.length) out.push(text(t.text.slice(at)))
  return out
}

/** Markdown → HTML, safe without a sanitizer; `links` turns schema names into schema links */
export function renderMarkdown(src: string, links?: DescriptionLinks): string {
  try {
    const tokens = md.lexer(src)
    if (links) walk(tokens, links, newRuleRun())
    return md.parser(tokens)
  } catch {
    // marked does not throw on any string; the guard keeps a description readable if it ever does
    return `<p>${escText(src)}</p>`
  }
}
