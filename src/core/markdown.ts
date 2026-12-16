/**
 * Markdown helpers without a Markdown parser, so the worker bundle stays small: `safeUrl` (the link targets a reader
 * may follow) and `markdownToText`. The HTML renderer, on marked, is `renderMarkdown` in `./md-render`.
 */
const SAFE_SCHEMES = new Set(['http:', 'https:', 'mailto:'])
const DECODE: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' }

/**
 * A link target a reader can follow: http(s), mailto, an anchor or a relative URL; anything else (javascript:, data:,
 * vbscript:, ...) becomes `#`. `url` is the target as written (an escaped form is accepted too) and comes back as it was when it is kept.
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
