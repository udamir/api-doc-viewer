/**
 * What a search matches: a query (case, whole word, the kinds of text searched) compiled to a matcher, used in the
 * worker over the documents' texts and on the page over the lines drawn (their highlights). Pure.
 */

/**
 * the kind of text a match is in: a name (a field, a parameter, a path, an operation id), a type, a description (and a
 * summary, a title, a deprecation's reason), a value (enum, default, const), an example, an extension's text (`x-…`),
 * anything else
 */
export type SearchField = 'name' | 'type' | 'description' | 'value' | 'example' | 'extension' | 'other'

export const SEARCH_FIELDS: readonly SearchField[] = ['name', 'type', 'description', 'value', 'example', 'extension', 'other']

/**
 * The tabs of a search's results: 'title' the entries whose name, method, path, id or badge matched (the sidebar's
 * own search, on the page); 'schema' the structure (names and types of fields, parameters, headers, properties,
 * message fields, rpc types; enum values, consts, defaults); 'annotation' what explains it (descriptions, summaries,
 * examples, deprecation notes, extensions); 'all' everything.
 */
export type SearchTab = 'all' | 'title' | 'schema' | 'annotation'

export const SEARCH_TABS: readonly SearchTab[] = ['all', 'title', 'schema', 'annotation']

/** the tab a content match is listed under (never 'title': that is the entries' own names) */
export const tabOfField = (f: SearchField): 'schema' | 'annotation' =>
  f === 'name' || f === 'type' || f === 'value' ? 'schema' : 'annotation'

/** whether a tab lists the content matches of a kind of text */
export const tabHas = (tab: SearchTab, f: SearchField): boolean => tab === 'all' || (tab !== 'title' && tabOfField(f) === tab)

export interface SearchQuery {
  text: string
  /** default false: `pet` finds `Pet` */
  caseSensitive?: boolean
  /** the match starts and ends at a word boundary (letters, digits, `_`) */
  wholeWord?: boolean
  /** the kinds of text searched (default: all but 'other') */
  in?: SearchField[]
}

export interface Matcher {
  readonly empty: boolean
  /** a text folded as the query folds it (a cache of folded texts is valid while `foldKey` is the same) */
  fold(s: string): string
  readonly foldKey: string
  /** the matches in a text already folded (`folded`), as ranges of the original `s` */
  rangesFolded(folded: string, s: string, max?: number): [number, number][]
  /** how many matches in `s` (0: none) */
  count(s: string): number
  /** the matches in `s`, [start, end) in UTF-16 units, at most `max` */
  ranges(s: string, max?: number): [number, number][]
  /** the kinds of text searched */
  readonly fields: ReadonlySet<SearchField>
}

/** the default kinds of text searched: everything but 'other' (texts of no known kind: a style, a pattern, a URL) */
export const DEFAULT_FIELDS: readonly SearchField[] = ['name', 'type', 'description', 'value', 'example', 'extension']

const MARKS = /[̀-ͯ]/g
const hasMarks = (s: string) => s.normalize('NFD') !== s
/** a string folded as the query is: lower case, and accents dropped when the query has none (`cafe` finds `café`) */
function folder(q: SearchQuery): (s: string) => string {
  const accents = !hasMarks(q.text)
  if (q.caseSensitive)
    return accents ? (s) => (s.normalize('NFD').length === s.length ? s : s.normalize('NFD').replace(MARKS, '')) : (s) => s
  return accents
    ? (s) => {
        const l = s.toLowerCase()
        return /[^\u0000-\u007f]/.test(l) ? l.normalize('NFD').replace(MARKS, '') : l
      }
    : (s) => s.toLowerCase()
}

const WORD = /[\p{L}\p{N}_]/u

/**
 * A query as a matcher: the query's text is one literal (`pet id` finds `pet id`), case-insensitive unless asked,
 * accents folded when the query has none. Ranges are found on the folded text; folding keeps lengths for the texts
 * an API holds, and when it does not (a character that decomposes) the range is mapped back by position.
 */
export function compileQuery(q: SearchQuery): Matcher {
  const fold = folder(q)
  const needle = fold(q.text.trim())
  const fields = new Set<SearchField>(q.in?.length ? q.in : DEFAULT_FIELDS)
  const word = !!q.wholeWord
  const at = (s: string, i: number) => {
    if (!word) return true
    const before = i > 0 ? s[i - 1]! : ''
    const after = s[i + needle.length] ?? ''
    return !(before && WORD.test(before)) && !(after && WORD.test(after))
  }
  const scanFolded = (f: string, s: string, max: number): [number, number][] => {
    const out: [number, number][] = []
    if (!needle) return out
    // folding changed the length: map folded positions back by the ratio (rare: decomposed accents)
    const same = f.length === s.length
    for (let i = f.indexOf(needle); i >= 0 && out.length < max; i = f.indexOf(needle, i + needle.length)) {
      if (!at(f, i)) continue
      out.push(
        same ? [i, i + needle.length] : [Math.round((i * s.length) / f.length), Math.round(((i + needle.length) * s.length) / f.length)],
      )
    }
    return out
  }
  const scan = (s: string, max: number) => scanFolded(fold(s), s, max)
  return {
    empty: !needle,
    fields,
    fold,
    foldKey: `${q.caseSensitive ? 'c' : 'i'}${hasMarks(q.text) ? 'm' : 'f'}`,
    rangesFolded: (f, s, max = 64) => scanFolded(f, s, max),
    count: (s) => (needle ? scan(s, 65535).length : 0),
    ranges: (s, max = 64) => scan(s, max),
  }
}

/**
 * The text a reader sees of a markdown description: link targets, emphasis and code marks, heading and list markers
 * dropped, whitespace collapsed.
 */
export function markdownText(src: string): string {
  return src
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/^\s{0,3}(#{1,6}|[-*+]|\d+[.)]|>)\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~|`+)(?=\S)([^\n]*?\S)\1/g, '$2')
    .replace(/\s+/g, ' ')
    .trim()
}

/** a snippet of `text` (whitespace already collapsed) around its first match: up to `width` characters, the match ranges in it */
export function snippetOf(text: string, ranges: [number, number][], width = 120): { snippet: string; ranges: [number, number][] } {
  if (text.length <= width) return { snippet: text, ranges }
  const first = ranges[0]?.[0] ?? 0
  let start = Math.max(0, first - Math.floor(width / 3))
  const end = Math.min(text.length, start + width)
  if (end - start < width) start = Math.max(0, end - width)
  const pre = start > 0 ? '…' : ''
  const shift = pre.length - start
  return {
    snippet: pre + text.slice(start, end) + (end < text.length ? '…' : ''),
    ranges: ranges.filter((r) => r[0] >= start && r[1] <= end).map((r) => [r[0] + shift, r[1] + shift] as [number, number]),
  }
}
