/** Detail lines: the rules, values and examples under a field. (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { get, isObject, join, keysOf, parent } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import { EXTENDED_BY, type Pointer } from '../../../core/types'
import type { Line, Severity, Token } from '../../model'
import { type Ctx, oneLine, refShort, type Side, tagLine, type TNode, tok, type Whole, worst } from './context'
import { renumbered } from './phrases'
import { line, lineOf, push } from './tokens'
import { at, gone, sevBelow, sevUnder } from './values'
import { FORMAT_WORD, impossible, num, patternSample, plainWords, valueText } from './words'

type Vals = Record<string, unknown>

function detailValue(c: Ctx, r: Row, side: Side): unknown {
  const d = r.detail!
  if (gone(r, side)) return undefined
  if (d.kind === 'list') {
    if (d.key === 'directives' || !d.pointer) {
      const items = (d.items ?? []).filter((it) => {
        const m = it.pointer ? c.marks.get(it.pointer) : undefined
        return !((m?.action === 'add' && side === 'before') || (m?.action === 'remove' && side === 'after'))
      })
      return items.map((it) => {
        const m = it.pointer ? c.marks.get(it.pointer) : undefined
        return m?.action === 'replace' && side === 'before' ? valueText(m.replaced) : it.text
      })
    }
    const v = at(c, d.pointer, side)
    if (v === undefined) return undefined
    if (Array.isArray(v)) return v.map(valueText)
    if (isObject(v)) return keysOf(v).map((k) => valueText((v[k] as any)?.value ?? v[k]))
    return [valueText(v)]
  }
  // a detail of a converted schema (an Avro record read as fields) points where the document has no such value: its own
  // value then
  if (d.pointer && get(c.doc, d.pointer) !== undefined) return at(c, d.pointer, side)
  const own = (c.byId.get(r.id)?.value as any)?.[d.key]
  return d.pointer && own !== undefined ? own : d.value
}

const bound = (v: Vals, lo: string, hi: string, xlo?: string, xhi?: string): Token[] => {
  const out: Token[] = []
  const min = v[lo]
  const max = v[hi]
  const exMin = xlo ? v[xlo] : undefined
  const exMax = xhi ? v[xhi] : undefined
  if (typeof min === 'number' && min === max && exMin !== true && exMax !== true) return [tok('chip', `= ${num(min)}`)]
  if (typeof exMin === 'number') out.push(tok('chip', `> ${num(exMin)}`))
  else if (min !== undefined) out.push(tok('chip', `${exMin === true ? '>' : '≥'} ${num(min)}`))
  if (typeof exMax === 'number') out.push(tok('chip', `< ${num(exMax)}`))
  else if (max !== undefined) out.push(tok('chip', `${exMax === true ? '<' : '≤'} ${num(max)}`))
  return out
}

const count = (v: Vals, lo: string, hi: string, unique: string | undefined, unit: string): Token[] => {
  const u = (x: unknown) => `${num(x)} ${x === 1 ? unit : unit + 's'}`
  const min = v[lo]
  const max = v[hi]
  let s =
    min !== undefined && max !== undefined
      ? min === max
        ? `exactly ${u(min)}`
        : `${num(min)} to ${u(max)}`
      : min !== undefined
        ? `at least ${u(min)}`
        : max !== undefined
          ? `up to ${u(max)}`
          : ''
  if (unique && v[unique] === true) s = s ? s + ', no duplicates' : 'no duplicates'
  return s ? [tok('text', s)] : []
}

/** propertyNames: `1 to 40 characters` and the pattern */
function keyNames(v: unknown): Token[] {
  if (!isObject(v)) return []
  const len = count(v as Vals, 'minLength', 'maxLength', undefined, 'character')
  const out: Token[] = [...len]
  if (typeof v.pattern === 'string') out.push(tok('code', v.pattern))
  if (typeof v.format === 'string') out.push(tok('text', FORMAT_WORD[v.format] ?? v.format))
  if (Array.isArray(v.enum))
    append(
      out,
      v.enum.map((e: unknown) => tok('chip', valueText(e))),
    )
  return out
}

/** contains with its bounds: `at least 1 item equal to | c:owner`, `1 to 2 items matching | t:string` */
function containsWords(v: Vals): Token[] {
  const cs = v.contains as any
  if (cs === undefined) return []
  const min = typeof v.minContains === 'number' ? v.minContains : 1
  const max = typeof v.maxContains === 'number' ? v.maxContains : undefined
  const items = (n: number) => `${num(n)} item${n === 1 ? '' : 's'}`
  const range =
    max !== undefined
      ? min === max
        ? `exactly ${items(min)}`
        : min > 0 && v.minContains !== undefined
          ? `${num(min)} to ${items(max)}`
          : `at most ${items(max)}`
      : `at least ${items(min)}`
  const parsed =
    typeof cs === 'string'
      ? (() => {
          try {
            return JSON.parse(cs)
          } catch {
            return undefined
          }
        })()
      : cs
  if (isObject(parsed) && parsed.const !== undefined) return [tok('text', `${range} equal to`), tok('code', valueText(parsed.const))]
  if (isObject(parsed) && Array.isArray(parsed.enum))
    return [tok('text', `${range} equal to one of`), ...parsed.enum.map((e: unknown) => tok('chip', valueText(e)))]
  return [tok('text', `${range} matching`), tok('type', isObject(parsed) ? plainWords(parsed) : 'any value')]
}

interface Spec {
  keys: string[]
  build: (v: Vals) => Token[]
}

/** a scalar example (a string, number, boolean or null, or its text): objects and lists are not inline examples */
export const isScalarExample = (x: unknown) => (typeof x === 'string' ? !/^\s*[[{]/.test(x) : x === null || typeof x !== 'object')

const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : v === undefined ? [] : [String(v)])

export const labelled = (label: string, values: Token[]) => (values.length ? [tok('detailLabel', label), ...values] : [])

/** the details a field shows, in reading order; several keywords can share one line (Range, Length, Size) */
const SPECS: Spec[] = [
  {
    keys: ['description'],
    build: (v) => (typeof v.description === 'string' && v.description.trim() ? [tok('description', v.description.trim())] : []),
  },
  { keys: ['deprecation'], build: (v) => (v.deprecation !== undefined ? [tok('description', String(v.deprecation))] : []) },
  { keys: ['const'], build: (v) => labelled('Always', v.const !== undefined ? [tok('code', valueText(v.const))] : []) },
  {
    keys: ['enum'],
    build: (v) =>
      labelled(
        'Allowed',
        list(v.enum).map((e) => tok('chip', e)),
      ),
  },
  {
    keys: ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum'],
    build: (v) => labelled('Range', bound(v, 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum')),
  },
  { keys: ['minLength', 'maxLength'], build: (v) => labelled('Length', bound(v, 'minLength', 'maxLength')) },
  {
    keys: ['minItems', 'maxItems', 'uniqueItems'],
    build: (v) => labelled('Size', count(v, 'minItems', 'maxItems', 'uniqueItems', 'item')),
  },
  {
    keys: ['minProperties', 'maxProperties'],
    build: (v) => labelled('Keys', count(v, 'minProperties', 'maxProperties', undefined, 'key')),
  },
  {
    keys: ['multipleOf'],
    build: (v) => labelled('Step', v.multipleOf !== undefined ? [tok('text', `multiple of ${num(v.multipleOf)}`)] : []),
  },
  {
    keys: ['pattern'],
    build: (v) => {
      const e = v.pattern !== undefined ? patternSample(String(v.pattern)) : undefined
      return labelled(
        'Pattern',
        v.pattern !== undefined ? [tok('code', String(v.pattern)), ...(e !== undefined ? [tok('note', 'e.g. ' + e)] : [])] : [],
      )
    },
  },
  {
    keys: ['default'],
    build: (v) =>
      labelled('Default', v.default !== undefined ? [tok('code', v['gql-default'] ? gqlLiteral(v.default) : valueText(v.default))] : []),
  },
  {
    keys: ['discriminator'],
    build: (v) => {
      const d = v.discriminator as any
      if (!isObject(d)) return []
      const def = d.defaultMapping ?? d['x-defaultMapping']
      const map = isObject(d.mapping) ? keysOf(d.mapping) : []
      const ext = Array.isArray(v.extendedBy) ? (v.extendedBy as string[]) : []
      return labelled('Chosen by', [
        tok('name', String(d.propertyName ?? '')),
        ...(map.length && !def ? [] : []),
        ...(def ? [tok('note', `otherwise ${refShort(def)}`)] : []),
        ...(ext.length ? [tok('text', ext.join(', '))] : []),
      ])
    },
  },
  {
    keys: ['externalDocs'],
    build: (v) => {
      const d = v.externalDocs as any
      return isObject(d) && d.url
        ? labelled('Docs', [...(d.description ? [tok('text', oneLine(d.description))] : []), tok('code', String(d.url))])
        : []
    },
  },
  { keys: ['propertyNames'], build: (v) => labelled('Key names', keyNames(v.propertyNames)) },
  { keys: ['contains', 'minContains', 'maxContains'], build: (v) => labelled('Must contain', containsWords(v)) },
  {
    keys: ['dependentRequired'],
    build: (v) =>
      labelled(
        'Then also',
        v.dependentRequired !== undefined
          ? [
              tok(
                'text',
                Array.isArray(v.dependentRequired)
                  ? `${v.dependentRequired.join(', ')} ${v.dependentRequired.length === 1 ? 'becomes' : 'become'} required`
                  : String(v.dependentRequired),
              ),
            ]
          : [],
      ),
  },
  {
    keys: ['contentMediaType'],
    build: (v) => labelled('Media type', v.contentMediaType !== undefined ? [tok('code', String(v.contentMediaType))] : []),
  },
  // inline examples only for scalar values: an object or a list example is not shown inline
  {
    keys: ['example', 'p-example'],
    build: (v) =>
      labelled(
        'Example',
        [v.example, v['p-example']].filter((x) => x !== undefined && isScalarExample(x)).map((x) => tok('code', valueText(x))),
      ),
  },
  {
    keys: ['examples', 'p-examples'],
    build: (v) =>
      labelled(
        'Examples',
        [...list(v.examples), ...list(v['p-examples'])].filter(isScalarExample).map((x) => tok('code', x)),
      ),
  },
  { keys: ['jsonName'], build: (v) => labelled('JSON name', v.jsonName !== undefined ? [tok('code', String(v.jsonName))] : []) },

  { keys: ['raw'], build: (v) => labelled('Schema', v.raw !== undefined ? [tok('code', valueText(v.raw))] : []) },
]

const KNOWN = new Set([...SPECS.flatMap((s) => s.keys), 'additionalProperties', 'closedItems', 'xml'])

export const capital = (s: string) => (s.startsWith('x-') ? s : s.charAt(0).toUpperCase() + s.slice(1))

/** a bytes default (canonical base64) as the escaped string it was written as: `"\x89PNG"` */
function protoBytes(b64: string): RawText {
  try {
    const bin = atob(b64)
    return rawText(
      '"' +
        [...bin]
          .map((ch) => {
            const x = ch.charCodeAt(0)
            return x >= 32 && x < 127 && ch !== '"' && ch !== '\\' ? ch : '\\x' + x.toString(16).padStart(2, '0')
          })
          .join('') +
        '"',
    )
  } catch {
    return rawText(b64)
  }
}

/** text shown as is in a code chip (not quoted by valueText) */
interface RawText {
  raw: string
}

const rawText = (raw: string): RawText => ({ raw })

const rawNumber = (d: string): RawText => ({ raw: d })

/** a GraphQL value literal: `{formats: [PRINT]}`, `[PRINT, EBOOK]`, enum values bare */
function gqlLiteral(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(gqlLiteral).join(', ')}]`
  if (isObject(v))
    return `{${keysOf(v)
      .map((k) => `${k}: ${gqlLiteral(v[k])}`)
      .join(', ')}}`
  if (typeof v === 'string' && /^[A-Z][A-Z0-9_]*$/.test(v)) return v
  return valueText(v)
}

/** a directive usage as a line: `h:@auth | x:requires role | c:READER`, unknown ones `h:@cost | c:weight: 3` */
function directiveTokens(d: any): Token[] {
  if (!isObject(d) || typeof d.$ref !== 'string') return []
  const name = refShort(d.$ref)
  const meta = isObject(d.meta) ? Object.fromEntries(keysOf(d.meta).map((k) => [k, (d.meta as any)[k]])) : {}
  if ((name === 'auth' || name === 'hasRole') && keysOf(meta).length === 1)
    return [tok('detailLabel', '@' + name), tok('text', 'requires role'), tok('code', gqlLiteral(Object.values(meta)[0]))]
  return [tok('detailLabel', '@' + name), ...keysOf(meta).map((k) => tok('code', `${k}: ${gqlLiteral(meta[k])}`))]
}

/** one line per directive usage at a pointer (built-ins left out: @deprecated is a badge, @oneOf a note) */
export function directiveLines(c: Ctx, ptr: Pointer, depth: number, inh: Whole | undefined): Line[] {
  const out: Line[] = []
  const list = (s: Side) => {
    const v = at(c, ptr, s)
    return Array.isArray(v) ? v : []
  }
  const n = Math.max(list('before').length, list('after').length)
  for (let i = 0; i < n; i++) {
    const ip = join(ptr, i)
    const builtin = (s: Side) => {
      const d = list(s)[i] as any
      return isObject(d) && typeof d.$ref === 'string' && ['deprecated', 'oneOf', 'specifiedBy'].includes(refShort(d.$ref))
    }
    if (builtin('after') || builtin('before')) continue
    const m = c.marks.get(ip)
    push(
      out,
      tagLine(
        lineOf(depth, (s) => directiveTokens(list(s)[i]), { inh, own: m && m.action !== 'replace' ? m : undefined, sev: sevUnder(c, ip) }),
        ip,
      ),
    )
  }
  return out
}

/** the detail lines of a field; `item` marks the details of list items shown on the list's own field */
export function detailLines(c: Ctx, details: Row[], depth: number, inh: Whole | undefined, item = false): Line[] {
  if (!details.length) return []
  const vals: Record<Side, Vals> = { before: {}, after: {} }
  const sev: Record<string, Severity | undefined> = {}
  const extra: Row[] = []
  const directives: Line[] = []
  /** the pointer of each detail key (what its line stands for) */
  const ptrOf: Record<string, Pointer | undefined> = {}
  for (const r of details) {
    const k = r.detail!.key
    ptrOf[k] = r.detail!.pointer ?? r.ptr
    if (k === 'directives' && r.detail!.pointer) {
      append(directives, directiveLines(c, r.detail!.pointer, depth, inh))
      continue
    }
    if (!KNOWN.has(k)) extra.push(r)
    // marks inside the detail's value (a value added to contains, a field of propertyNames)
    const dp = r.detail!.pointer
    const inner = c.diff && dp ? sevBelow(c, dp) : undefined
    sev[k] = worst(r.change, r.mark?.type, inner)
    for (const s of ['before', 'after'] as Side[]) {
      const v = detailValue(c, r, s)
      if (v !== undefined) vals[s][k] = v
      // the schemas that extend a discriminator parent through allOf (the worker names them: the slice lacks them)
      const ext = k === 'discriminator' && dp ? ((c.doc as any)?.[EXTENDED_BY]?.[s]?.[parent(dp)] as string[] | undefined) : undefined
      if (v !== undefined && ext?.length) vals[s].extendedBy = ext
    }
  }
  const rename = (tokens: Token[]) =>
    item
      ? tokens.map((t, i) =>
          i === 0 && t.kind === 'detailLabel' && t.text !== 'Allowed' && !t.text.startsWith('x-')
            ? tok('detailLabel', 'Item ' + t.text.toLowerCase())
            : t,
        )
      : tokens
  const out: Line[] = []
  if (c.family === 'graphql') for (const sd of ['before', 'after'] as Side[]) vals[sd]['gql-default'] = true
  if (c.family === 'proto')
    for (const sd of ['before', 'after'] as Side[]) {
      const d = vals[sd].default
      const owner = details[0] ? c.byId.get(details[0].id) : undefined
      const t = String((owner?.value as any)?.type ?? '')
      if (typeof d === 'string' && t === 'bytes') vals[sd].default = protoBytes(d)
      else if (typeof d === 'string' && /int64|fixed64/.test(t) && /^-?\d+$/.test(d))
        vals[sd].default = Number.isSafeInteger(Number(d)) ? Number(d) : rawNumber(d)
    }
  for (const spec of SPECS) {
    if (!spec.keys.some((k) => k in vals.before || k in vals.after)) continue
    const s = worst(...spec.keys.map((k) => sev[k]))
    push(
      out,
      tagLine(
        line(depth, rename(spec.build(vals.before)), rename(spec.build(vals.after)), { inh, sev: s }),
        ...spec.keys.filter((k) => k in vals.before || k in vals.after).map((k) => ptrOf[k]),
      ),
    )
  }
  append(out, directives)
  for (const r of extra) {
    const k = r.detail!.key
    const label = r.detail!.label || k
    const build = (s: Side): Token[] =>
      k in vals[s]
        ? [
            tok('detailLabel', capital(label)),
            r.detail!.kind === 'markdown'
              ? tok('description', String(vals[s][k]))
              : tok('code', typeof vals[s][k] === 'string' ? String(vals[s][k]) : valueText(vals[s][k])),
          ]
        : []
    push(out, tagLine(line(depth, rename(build('before')), rename(build('after')), { inh, sev: sev[k] }), ptrOf[k]))
  }
  return out
}

/** `additionalProperties: false`: a line after the object's fields */
export function closedLine(c: Ctx, nodes: TNode[], depth: number, inh: Whole | undefined): Line[] {
  const out: Line[] = []
  for (const [key, words] of [
    ['closedItems', 'No more items'],
    ['additionalProperties', 'No other keys allowed'],
  ] as const) {
    const r = nodes.flatMap((n) => n.details).find((d) => d.detail!.key === key)
    if (r)
      push(
        out,
        lineOf(depth, (s) => (detailValue(c, r, s) === false ? [tok('note', words)] : []), { inh, sev: worst(r.change, r.mark?.type) }),
      )
  }
  return out
}

/** enum values a field refers to (GraphQL, Protobuf) read as its Allowed line */
export function allowedLine(c: Ctx, kids: TNode[], depth: number, inh: Whole | undefined): Line | undefined {
  const side = (s: Side) =>
    labelled(
      'Allowed',
      kids
        .filter((k) => (!gone(k.row, s) || (c.family === 'proto' && renumbered(c, k.row) !== undefined)) && !impossible(k.row))
        .map((k) => tok('chip', k.row.mark?.action === 'rename' && s === 'before' ? String(k.row.mark.replaced) : k.row.label)),
    )
  // it stands for each value (a value added or removed is shown here)
  return tagLine(
    lineOf(depth, side, { inh, sev: worst(...kids.map((k) => worst(k.row.change, k.row.mark?.type))) }),
    ...kids.map((k) => k.row.ptr),
  )
}
