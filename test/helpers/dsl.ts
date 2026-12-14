/**
 * Line DSL (docs/architecture/05 §5.6): the text form of `Line[]`, used for fixtures, stories, tests and bug reports.
 *
 *   <action><severity><depth> kind:text | +kind:text | -kind:text
 *   S<action><depth> Title :: sub          section (a status-code title makes it a response)
 *   R<action><severity> 200 OK :: sub      response
 *   .<severity><depth> 2 fields            fold
 *   T<action><depth> *A | B | -C | !b2 D   choice strip
 *   [ 1 … ]                               the lines of option 1 of the strip above (options nest)
 */
import type { ChoiceOption, Line, LineAction, Severity, Token, TokenKind, TokenMark } from '../../src/lines/model'
import { STATUS_RE } from '../../src/lines/status'
import { oneLine } from '../../src/lines/adapters/from-rows/context'
import { pairMarks } from '../../src/lines/adapters/from-rows/tokens'

const KIND: Record<string, TokenKind> = {
  n: 'name',
  N: 'deprecatedName',
  t: 'type',
  l: 'label',
  o: 'note',
  x: 'text',
  q: 'description',
  h: 'detailLabel',
  c: 'code',
  e: 'chip',
  v: 'choice',
  V: 'choiceOn',
  m: 'method',
  s: 'status',
  p: 'pill',
  P: 'required',
  w: 'deprecated',
  i: 'info',
  X: 'error',
  Y: 'warning',
  a: 'argument',
  C: 'caption',
  z: 'expander',
  f: 'note',
}
const LETTER: Record<TokenKind, string> = Object.fromEntries(
  Object.entries(KIND)
    .filter(([k]) => k !== 'f')
    .map(([k, v]) => [v, k]),
) as Record<TokenKind, string>
const SEV: Record<string, Severity> = { b: 'breaking', r: 'risky', n: 'non-breaking', d: 'deprecated', a: 'annotation', u: 'unclassified' }
const SEV_LETTER: Record<Severity, string> = {
  breaking: 'b',
  risky: 'r',
  'non-breaking': 'n',
  deprecated: 'd',
  annotation: 'a',
  unclassified: 'u',
}
const ACT: Record<string, LineAction> = { '=': 'same', '#': 'same', '+': 'add', '-': 'remove', '~': 'change', '>': 'rename' }
const ACT_LETTER: Record<LineAction, string> = { same: '=', add: '+', remove: '-', change: '~', rename: '>' }

const text = (s: string): string => s.replace(/\u0005/g, '|').replace(/\u0004/g, '\n')
const mark = (c: string): TokenMark | undefined => (c === '+' ? 'add' : c === '-' ? 'remove' : undefined)

export function parseToken(raw: string): Token {
  let s = raw
  const m = mark(s[0] ?? '')
  if (m) s = s.slice(1)
  const i = s.indexOf(':')
  const kind = KIND[s.slice(0, i)] ?? 'text'
  return m ? { kind, text: text(s.slice(i + 1)), mark: m } : { kind, text: text(s.slice(i + 1)) }
}

function sectionParts(rest: string) {
  const i = rest.indexOf(' :: ')
  return { title: text(i < 0 ? rest : rest.slice(0, i)), subtitle: text(i < 0 ? '' : rest.slice(i + 4)) }
}

function choicesOf(rest: string): ChoiceOption[] {
  return rest.split(' | ').map((raw) => {
    let s = raw
    const o: ChoiceOption = { label: '' }
    if (s[0] === '*') {
      o.selected = true
      s = s.slice(1)
    }
    const m = mark(s[0] ?? '')
    if (m) {
      o.mark = m
      s = s.slice(1)
    } else if (s[0] === '!') {
      const x = s.match(/^!(\w)(\d+) /)
      if (x) {
        o.severity = SEV[x[1]!]
        o.changes = Number(x[2])
        s = s.slice(x[0].length)
      }
    }
    o.label = s
    return o
  })
}

/** the head of a line ("~b12") and what follows its first space */
function split(l: string) {
  const sp = l.indexOf(' ')
  return { head: sp < 0 ? l : l.slice(0, sp), rest: sp < 0 ? '' : l.slice(sp + 1) }
}
const depthOf = (head: string) => Number(head.slice(2)) || 0
const escText = (s: string) => s.replace(/\|/g, '\u0005').replace(/\n/g, '\u0004')

/** one DSL line to a Line */
export function parseLine(l: string): Line {
  const a = l[0] ?? '='
  const { head, rest } = split(l)
  if (a === 'S' || a === 'R') {
    const act = ACT[l[1] === '_' ? '=' : (l[1] ?? '=')] ?? 'same'
    const sev = a === 'R' ? SEV[l[2] ?? ''] : undefined
    const { title, subtitle } = sectionParts(rest)
    return {
      kind: 'section',
      depth: 0,
      change: { action: act, severity: sev },
      tokens: [],
      title,
      subtitle,
      response: a === 'R' || STATUS_RE.test(title),
    }
  }
  if (a === '.') return { kind: 'fold', depth: depthOf(head), change: { action: 'same' }, tokens: [], folded: rest }
  if (a === 'T')
    return { kind: 'choices', depth: depthOf(head), change: { action: ACT[l[1] ?? '='] ?? 'same' }, tokens: [], choices: choicesOf(rest) }
  const action = ACT[a] ?? 'same'
  const sevc = l[1] ?? '_'
  const severity = SEV[sevc]
  const line: Line = {
    kind: 'line',
    depth: depthOf(head),
    change: {
      action,
      ...(severity ? { severity } : {}),
      ...((action === 'add' || action === 'remove') && sevc === '_' ? { inherited: true } : {}),
    },
    tokens: [],
  }
  if (a === '#') line.docOnly = true
  for (const t of rest.split(' | ')) {
    if (!t) continue
    const tok = parseToken(t)
    if (tok.kind === 'expander') {
      if (tok.text === '▸') line.closed = true
      if (tok.text === 'entity') line.entity = true
      if (tok.text === 'example') line.example = true
      continue
    }
    line.tokens.push(tok)
  }
  // a changed line's removed run next to its added run is one replaced value, as diffTokens marks it (#006)
  if (action === 'change' || action === 'rename') line.tokens = pairMarks(line.tokens)
  return line
}

/** a block of DSL text to lines (blank lines and surrounding spaces are ignored); `[ i` … `]` mark an option's lines */
export function parseLines(src: string): Line[] {
  const out: Line[] = []
  let groups = 0
  // the option chain the next lines belong to, and the last strip seen at each nesting level
  const chain: [number, number][] = []
  const lastStrip: number[] = []
  for (const raw of src.split('\n')) {
    const l = raw.trim()
    if (!l) continue
    const open = l.match(/^\[ (\d+)$/)
    if (open) {
      chain.push([lastStrip[chain.length] ?? 0, Number(open[1])])
      continue
    }
    if (l === ']') {
      chain.pop()
      continue
    }
    const line = parseLine(l)
    // an option strip: a T line, or a line of choice chips only (`=_1 V:Card | v:Bank`)
    const chips = line.kind === 'line' && line.tokens.length > 0 && line.tokens.every((t) => t.kind === 'choice' || t.kind === 'choiceOn')
    if (line.kind === 'choices' || chips) {
      line.group = ++groups
      lastStrip[chain.length] = line.group
    }
    if (chain.length) line.opts = chain.map((x) => [x[0], x[1]] as [number, number])
    out.push(line)
  }
  return out
}

/** lines back to DSL (fixtures, bug reports); an option's lines go between `[ i` and `]` */
export function toDsl(lines: Line[]): string {
  const out: string[] = []
  let chain: [number, number][] = []
  for (const l of lines) {
    const want = l.opts ?? []
    let k = 0
    while (k < chain.length && k < want.length && chain[k]![0] === want[k]![0] && chain[k]![1] === want[k]![1]) k++
    for (let j = chain.length; j > k; j--) out.push(']')
    for (let j = k; j < want.length; j++) out.push('[ ' + want[j]![1])
    chain = want
    out.push(lineDsl(l))
  }
  for (let j = chain.length; j > 0; j--) out.push(']')
  return out.join('\n')
}

function lineDsl(l: Line): string {
  return [l].map((l) => {
    const act = ACT_LETTER[l.change.action]
    if (l.kind === 'section')
      return (
        (l.response
          ? 'R' + (act === '=' ? '=' : act) + (l.change.severity ? SEV_LETTER[l.change.severity] : '_')
          : 'S' + (act === '=' ? '_' : act) + '0') +
        ' ' +
        escText(l.title ?? '') +
        (l.subtitle ? ' :: ' + escText(l.subtitle) : '')
      )
    if (l.kind === 'fold') return '._' + l.depth + ' ' + (l.folded ?? '')
    if (l.kind === 'choices')
      return (
        'T' +
        act +
        l.depth +
        ' ' +
        (l.choices ?? [])
          .map(
            (o) =>
              (o.selected ? '*' : '') +
              (o.mark === 'add'
                ? '+'
                : o.mark === 'remove'
                  ? '-'
                  : o.changes
                    ? '!' + (o.severity ? SEV_LETTER[o.severity] : 'u') + o.changes + ' '
                    : '') +
              o.label,
          )
          .join(' | ')
      )
    const head = (l.docOnly ? '#' : act) + (l.change.severity ? SEV_LETTER[l.change.severity] : '_') + l.depth
    const toks = [
      ...(l.closed ? [{ kind: 'expander' as const, text: '▸' }] : []),
      ...(l.entity ? [{ kind: 'expander' as const, text: 'entity' }] : []),
      ...(l.example ? [{ kind: 'expander' as const, text: 'example' }] : []),
      ...l.tokens,
    ]
    return (
      head +
      ' ' +
      toks.map((t) => (t.mark === 'add' ? '+' : t.mark === 'remove' ? '-' : '') + LETTER[t.kind] + ':' + escText(t.text)).join(' | ')
    )
  })[0]!
}

/** lines to DSL text: `|` and line breaks inside texts are escaped the way the DSL parser reads them back */
export function linesToDsl(lines: Line[]): string {
  const clean = (s: string) => s.replace(/\|/g, '\u0005').replace(/\r?\n/g, '\u0004').trim()
  return toDsl(
    lines.map((l) => ({
      ...l,
      tokens: l.tokens.map((t) => ({ ...t, text: clean(t.text) })),
      ...(l.title !== undefined ? { title: oneLine(l.title) } : {}),
      ...(l.subtitle !== undefined ? { subtitle: oneLine(l.subtitle).replace(/ :: /g, ' : ') } : {}),
      ...(l.choices ? { choices: l.choices.map((o) => ({ ...o, label: oneLine(o.label).replace(/\|/g, '∣') })) } : {}),
    })),
  )
}
