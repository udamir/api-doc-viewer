/**
 * Splitting an entry's lines into parts (a document entry draws as a stack: Info, Security, Servers, …) and counting
 * an entry's problems. Plain data, so the worker runs it where the lines are built.
 */
import { keepTag } from './adapters/from-rows/context'
import type { Line } from './model'

export interface LinesPart {
  /** its place among the entry's sections (parts without lines are left out: the numbers can skip) */
  n: number
  /** the part's bar: its section's title and subtitle (empty for lines before the first section) */
  title: string
  subtitle?: string
  lines: Line[]
}

/**
 * The parts of an entry's lines, one per top-level section (Info, Security, Servers): the section's title and subtitle
 * go on the stack bar, its lines inside. Lines before the first section are their own untitled part.
 */
export function sectionParts(lines: readonly Line[]): LinesPart[] {
  const out: LinesPart[] = []
  let cur: LinesPart | undefined
  for (const l of lines) {
    if (l.kind === 'section') {
      cur = { n: out.length, title: l.title ?? '', ...(l.subtitle ? { subtitle: l.subtitle } : {}), lines: [] }
      out.push(cur)
      continue
    }
    if (!cur) {
      cur = { n: out.length, title: '', lines: [] }
      out.push(cur)
    }
    cur.lines.push(l)
  }
  return out.filter((x) => x.lines.length)
}

/**
 * A document's title and version, taken out of its first part: the title line of OpenAPI's Info (`Name 1.0.0`, its
 * other lines move one level up) or the subtitle of AsyncAPI's Info bar (`Name · 1.0.0`). Changes the first part.
 */
export function documentTitle(parts: LinesPart[]): { text: string; version?: string } | undefined {
  const first = parts[0]
  if (!first?.lines.length) return undefined
  const l = first.lines[0]!
  if (l.depth === 0 && l.kind === 'line' && (l.tokens[0]?.kind === 'name' || l.tokens[0]?.kind === 'label')) {
    const version = l.tokens.find((t) => t.kind === 'chip')?.text
    first.lines = first.lines.slice(1).map((x) => keepTag(x, { ...x, depth: Math.max(0, x.depth - 1) }))
    return { text: l.tokens[0]!.text, ...(version ? { version } : {}) }
  }
  const sub = first.subtitle
  if (sub && /^info$/i.test(first.title)) {
    const [text, ...rest] = sub.split(' · ')
    delete first.subtitle
    return { text: text!, ...(rest.length ? { version: rest.join(' · ') } : {}) }
  }
  return undefined
}

export interface ProblemCounts {
  errors: number
  warnings: number
}

/** the errors and warnings of lines (removed words are not counted: the document says what the new version says) */
export function problemCounts(lines: readonly Line[], into: ProblemCounts = { errors: 0, warnings: 0 }): ProblemCounts {
  for (const l of lines)
    for (const t of l.tokens) {
      if (t.mark === 'remove') continue
      if (t.kind === 'error') into.errors++
      else if (t.kind === 'warning') into.warnings++
    }
  return into
}
