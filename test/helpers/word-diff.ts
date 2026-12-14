// Helpers for the word diff tests (api-viewer-next#004): DOM parsing, text views, a well-formedness checker and a
// seeded random source.
import { Window } from 'happy-dom'

export const ICON = '<span class="lb-ext" aria-hidden="true"></span>'
export const INS = 'ins.lb-wda'
export const DEL = 'del.lb-wdr'

export const dom = (html: string): Element => {
  const root = new Window().document.createElement('div')
  root.innerHTML = html
  return root as unknown as Element
}
/** the text of HTML with its tags removed, entities kept as written */
export const rawText = (html: string): string => html.replace(/<[^>]+>/g, '')
/** whitespace removed: where a diff puts spaces (D-17) is not part of a side's text */
export const squash = (s: string): string => s.replace(/\s+/g, '')
/** the HTML with the content of one kind of mark removed */
export const withoutDel = (html: string): string => html.replace(/<del class="lb-wdr(?: lb-wdc)?">[\s\S]*?<\/del>/g, '')
export const withoutIns = (html: string): string => html.replace(/<ins class="lb-wda(?: lb-wdc)?">[\s\S]*?<\/ins>/g, '')
/** an element's text outside every diff mark */
export const textOutsideMarks = (el: Element): string => {
  const c = el.cloneNode(true) as Element
  for (const m of [...c.querySelectorAll('ins,del')]) m.remove()
  return c.textContent ?? ''
}
export const textOf = (els: Iterable<Element>): string =>
  [...els]
    .map((e) => e.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

const BLOCK = new Set(['p', 'ul', 'ol', 'li', 'pre', 'blockquote', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'div', 'hr'])
const VOID = new Set(['br', 'hr', 'img'])
export const tagNames = (html: string): Set<string> =>
  new Set([...html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)/g)].map((m) => m[1]!.toLowerCase()))

/** problems of one word-diff output (empty = well formed); `inputs` are the two HTML strings it was made from */
export function problems(out: string, inputs: [string, string]): string[] {
  const bad: string[] = []
  const stack: string[] = []
  let markDepth = 0
  for (const m of out.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"]|"[^"]*")*)>/g)) {
    const [, close, rawName] = m
    const name = rawName!.toLowerCase()
    if (VOID.has(name)) {
      if (markDepth) bad.push(`void <${name}> inside a mark`)
      continue
    }
    const isMark = name === 'ins' || name === 'del'
    if (!close) {
      if (BLOCK.has(name) && markDepth) bad.push(`block <${name}> inside a mark`)
      if (isMark) {
        if (markDepth) bad.push('mark inside a mark')
        markDepth++
      }
      stack.push(name)
    } else {
      const top = stack.pop()
      if (top !== name) bad.push(`</${name}> closes <${top}>`)
      if (isMark) markDepth--
    }
  }
  if (stack.length) bad.push(`unclosed ${stack.join(',')}`)
  const allowed = new Set([...tagNames(inputs[0]), ...tagNames(inputs[1]), 'ins', 'del'])
  for (const n of tagNames(out)) if (!allowed.has(n)) bad.push(`new tag <${n}>`)
  // an empty mark
  for (const m of out.matchAll(/<(ins|del) class="lb-wd[ar](?: lb-wdc)?">([\s\S]*?)<\/\1>/g))
    if (!rawText(m[2]!).trim()) bad.push('empty mark')
  if (/<(ins|del)(?![^>]*class="lb-wd[ar](?: lb-wdc)?")/.test(out) && !inputs.some((i) => /<(ins|del)/.test(i))) bad.push('unclassed mark')
  // parses, and `innerHTML` after parsing equals the string: modulo the way happy-dom serialises entities (it writes
  // `'`, `"` and the author's `&copy;` as characters, and `>` unescaped in attribute values)
  if (dom(out).innerHTML !== canon(out)) bad.push('innerHTML round trip differs')
  // every rule-link icon is verbatim and the last child of its link
  for (const icon of out.matchAll(/<span\b[^>]*>/g))
    if (icon[0] !== '<span class="lb-ext" aria-hidden="true">') bad.push(`foreign span ${icon[0]}`)
  for (const s of dom(out).querySelectorAll('span.lb-ext')) {
    if (s.outerHTML !== ICON) bad.push('icon changed')
    if (s.parentElement?.tagName !== 'A' || s.parentElement.lastChild !== s) bad.push('icon not the last child of its link')
  }
  return bad
}

/** the string as happy-dom's `innerHTML` writes it back after parsing it */
export function canon(html: string): string {
  const chars = (t: string) =>
    t
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&copy;/g, '\u00a9')
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
  return html.replace(/<(?:[^>"]|"[^"]*")*>|[^<]+/g, (m) =>
    m[0] === '<'
      ? m
          .split(/("[^"]*")/)
          // quoted values: `>` unescaped; between them: a bare attribute (`data-av-link`) is written `data-av-link=""`
          .map((part, i) => (i % 2 ? part.replace(/&gt;/g, '>') : part.replace(/(\s[a-zA-Z][\w-]*)(?=[\s>])/g, '$1=""')))
          .join('')
      : chars(m),
  )
}

/** mulberry32: a seeded random source in [0, 1) */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
