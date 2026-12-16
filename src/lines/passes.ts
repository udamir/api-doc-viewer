/**
 * The per-line pieces of the line layout (docs/architecture/05 §5.3) and its metrics, shared by the structure step that
 * runs where lines are built (src/lines/store/structure.ts), the page's projection (src/lines/store/projection.ts) and
 * the reference layout of the tests (./layout.ts): line roles, type segments, badges, the compact rules, side tokens,
 * glyphs and hints, the indent metrics.
 */
import { append } from '../core/array'
import type { Change, Line, LineRole, Severity, Token, TokenMark, ViewToken } from './model'

/** a detail line that only annotates (no rule a client must follow) */
const ANNOTATION_LABELS = new Set(['Example', 'Examples', 'Item example', 'Docs', 'Sent as'])
export const isAnnotation = (l: Line): boolean => {
  const f = l.tokens[0]
  if (!f) return false
  if (f.kind === 'description') return true
  return f.kind === 'detailLabel' && (ANNOTATION_LABELS.has(f.text) || f.text.startsWith('x-'))
}

/** step of one depth level and the chevron column, in px (the stylesheet uses the same numbers) */
/** one level of nesting: the name of a child sits right of its parent's block line, with room for the elbow */
const STEP = 26
export const BASE = 12
/** a node's own details start at its name's text (inside the name's pill) */
export const DETAIL_ALIGN = 7
/** a block's line sits at its node's name text: chevron (10px), the gap after it (1px), the name's padding (6px) */
const FRAME_OFFSET = 17
/**
 * Per chevron look: the block line sits at the parent's name text (chevron box + gap + the name's padding) and the step
 * is that offset plus the 9px connector, so the child's chevron starts where its connector ends.
 */
export const METRICS = {
  triangle: { step: STEP, frame: FRAME_OFFSET },
  chevron: { step: 29, frame: 20 },
  round: { step: 33, frame: 24 },
} as const
export const OP_SHIFT = 24

const RANK: Severity[] = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified']
export const worse = (a: Severity | undefined, b: Severity | undefined) => (!a ? b : !b ? a : RANK.indexOf(a) <= RANK.indexOf(b) ? a : b)
const GLYPH = { same: '', add: '+', remove: '−', change: '~', rename: '→' } as const
const ACTION_WORD = { same: '', add: 'Added', remove: 'Removed', change: 'Changed', rename: 'Renamed' } as const
export const REQUEST_PARTS: Record<string, string> = {
  Path: 'Path parameters',
  Query: 'Query parameters',
  Header: 'Headers',
  Cookie: 'Cookies',
  'Request body': 'Body',
}
export const RESPONSE_PARTS = new Set(['Headers', 'Cookies', 'Body'])
const RIGHT = new Set(['pill', 'info'])

const isDetailTok = (t: ViewToken | undefined) => !!t && (t.kind === 'detailLabel' || t.kind === 'description')
export const isChoiceLine = (l: Line) =>
  l.kind === 'line' && l.tokens.length > 0 && l.tokens.every((t) => t.kind === 'choice' || t.kind === 'choiceOn')

export function roleOf(l: Line): LineRole {
  if (l.kind === 'fold') return 'fold'
  if (l.kind === 'section') return 'section'
  const f = l.tokens[0]
  if (f?.kind === 'method' && l.depth === 0) return 'operation'
  if (f?.kind === 'caption') return 'caption'
  if (isDetailTok(f)) return 'detail'
  return 'field'
}

/** what a response's description says after its name ("OK. Depending on…" does not repeat "OK") */
export function afterName(name: string, sub: string) {
  if (!name || sub.toLowerCase().indexOf(name.toLowerCase()) !== 0) return sub
  return sub.slice(name.length).replace(/^[\s.:,;–—-]+/, '')
}

/** insert a token after the field's words (name, type, label, notes), before right-hand badges */
export function insertAfterWords(tokens: ViewToken[], ...tok: ViewToken[]): ViewToken[] {
  let i = -1
  tokens.forEach((t, j) => {
    if (
      t.kind === 'name' ||
      t.kind === 'deprecatedName' ||
      t.kind === 'type' ||
      t.kind === 'label' ||
      t.kind === 'detailLabel' ||
      t.kind === 'note' ||
      t.kind === 'star' ||
      t.kind === 'argument'
    )
      i = j
  })
  return [...tokens.slice(0, i + 1), ...tok, ...tokens.slice(i + 1)]
}

// ---- pass 3b: alternative types read as fixed segments (`string or integer` → [string | integer]) ----------------------
/** split a phrase on its top-level ` or ` (not inside brackets: `array[string or null]` stays whole) */
function splitOr(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '[' || ch === '<' || ch === '(') depth++
    else if (ch === ']' || ch === '>' || ch === ')') depth--
    if (depth === 0 && text.startsWith(' or ', i)) {
      out.push(cur)
      cur = ''
      i += 3
      continue
    }
    cur += ch
  }
  out.push(cur)
  return out
}
export function typeSegments(tokens: ViewToken[]): ViewToken[] {
  const out: ViewToken[] = []
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i]!
    if (t.kind !== 'type') {
      out.push(t)
      i++
      continue
    }
    let j = i
    while (j < tokens.length && tokens[j]!.kind === 'type') j++
    const run = tokens.slice(i, j) as (Token & { switch?: undefined })[]
    const words = run.map((x) => x.text).join(' ')
    if (!/(^| )or /.test(words) || /^(one of|any of|combined from|a stream of)/.test(words)) {
      append(out, run)
      i = j
      continue
    }
    // each part keeps the mark of the token it comes from (`t:string | +t:or null` → string, +null); a token that does
    // not start with `or` continues the part before it
    const parts: { text: string; mark?: TokenMark; replaced?: boolean }[] = []
    for (const x of run) {
      const lead = /^or /.test(x.text)
      splitOr(lead ? x.text.slice(3) : x.text).forEach((p, k) => {
        const text = p.trim()
        if (!text) return
        if (k === 0 && !lead && parts.length) parts[parts.length - 1]!.text += ' ' + text
        else parts.push({ text, ...(x.mark ? { mark: x.mark } : {}), ...(x.replaced ? { replaced: true } : {}) })
      })
    }
    // several types: `one of [integer | string]` (the renderer writes `one of` when a side shows more than one)
    if (parts.length > 1) out.push({ kind: 'types', text: '', parts })
    else append(out, run)
    i = j
  }
  return out
}

// ---- pass 4: badges to the right end, * after the name ---------------------------------------------------------------
/** a token's change mark, to copy onto a token made from it */
export const markOf = (t: { mark?: TokenMark; replaced?: boolean }): { mark?: TokenMark; replaced?: boolean } =>
  t.mark ? (t.replaced ? { mark: t.mark, replaced: true } : { mark: t.mark }) : {}
export function badges(tokens: ViewToken[]): ViewToken[] {
  const req = tokens.filter((t) => t.kind === 'required')
  const dep = tokens.filter((t) => t.kind === 'deprecated')
  const pills = tokens.filter((t) => RIGHT.has(t.kind))
  if (!req.length && !dep.length && !pills.length) return tokens
  const rest = tokens.filter((t) => t.kind !== 'required' && t.kind !== 'deprecated' && !RIGHT.has(t.kind))
  if (req.length) {
    let ni = -1
    rest.forEach((t, i) => {
      if (t.kind === 'name' || t.kind === 'deprecatedName') ni = i
    })
    if (ni >= 0) rest.splice(ni + 1, 0, { kind: 'star', text: '*', ...markOf(req[0]!) })
  }
  return [
    ...rest,
    ...pills,
    ...dep,
    ...req.map((t): ViewToken => ({ kind: 'requiredText', text: String(t.text).toLowerCase(), ...markOf(t) })),
  ]
}

// ---- pass 5: compact details: no label where the value says it, small rules as badges on one line ----------------
/** labels dropped, the value kept as it is */
export const PLAIN_LABELS = new Set(['Summary'])
/** small rules: the label goes, each value becomes a badge that says what it is */
export const BADGE_LABELS: Record<string, (t: ViewToken) => string[]> = {
  Range: (t) => [String(t.text)],
  // `≥ 2` alone could be a value: the badge says characters
  Length: (t) => [String(t.text).replace(/^= /, '') + ' chars'],
  Size: (t) => String(t.text).split(', '),
  Keys: (t) => String(t.text).split(', '),
  Step: (t) => [String(t.text)],
}

// ---- view projection helpers ------------------------------------------------------------------------------------------
/**
 * A heading's tokens as drawn: a closed heading (Responses folded) shows its bar only, never the line after its break
 * (the chosen response's "OK The pet"), which belongs to the content it folds.
 */
export const headingTokens = (tokens: ViewToken[], closed: boolean): ViewToken[] => {
  if (!closed) return tokens
  const k = tokens.findIndex((t) => t.kind === 'break')
  return k < 0 ? tokens : tokens.slice(0, k)
}
export const sideTokens = (tokens: ViewToken[], side: 'docs' | 'before' | 'after' | 'inline'): ViewToken[] =>
  tokens
    .filter((t) => (side === 'docs' || side === 'after' ? t.mark !== 'remove' : side === 'before' ? t.mark !== 'add' : true))
    .map((t): ViewToken => {
      if (t.kind === 'types')
        return {
          ...t,
          parts: t.parts
            .filter((p) => (side === 'docs' || side === 'after' ? p.mark !== 'remove' : side === 'before' ? p.mark !== 'add' : true))
            .map((p) => (side === 'docs' ? { text: p.text } : p)),
        }
      if (t.kind === 'switch') {
        const opts = t.switch.options.filter((o) =>
          side === 'docs' || side === 'after' ? o.action !== 'remove' : side === 'before' ? o.action !== 'add' : true,
        )
        const shown = side === 'docs' ? opts.map((o) => ({ ...o, action: 'same' as const, changes: 0, severity: undefined })) : opts
        return { ...t, switch: { ...t.switch, options: shown } }
      }
      return side === 'docs' && t.mark ? ({ ...t, mark: undefined } as ViewToken) : t
    })

export const glyphOf = (c: Change) => GLYPH[c.action]
export const hintOf = (c: Change) =>
  c.action === 'same' ? '' : ACTION_WORD[c.action] + (c.severity ? ' · ' + c.severity : c.inherited ? ' with its parent' : '')
