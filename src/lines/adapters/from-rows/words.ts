/** Words: values, keys and constraints as the reader reads them. (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { isObject, join, keysOf } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import { type Ctx } from './context'

/** inside an added parent a removed row exists on neither side (and the other way round) */
export const impossible = (r: Row) =>
  (r.inherited === 'add' && r.mark?.action === 'remove') || (r.inherited === 'remove' && r.mark?.action === 'add')

export const NUMBERISH = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/

/** a value as text: strings without quotes unless they would read as another type (number, true, false, null, empty, padded) */
export function valueText(v: unknown): string {
  if (isObject(v) && typeof (v as any).raw === 'string' && keysOf(v).length === 1) return (v as any).raw
  if (typeof v === 'string')
    return v === '' || v.trim() !== v || NUMBERISH.test(v) || v === 'true' || v === 'false' || v === 'null' ? JSON.stringify(v) : v
  if (v === undefined) return ''
  const s = JSON.stringify(v, (k, x) => (k === '$diff' ? undefined : x))
  return s === undefined ? String(v) : s
}

export const num = (n: unknown) =>
  typeof n === 'number' && Number.isInteger(n) && Math.abs(n) >= 10_000 ? n.toLocaleString('en-US').replace(/,/g, ' ') : String(n)

export const FORMAT_WORD: Record<string, string> = {
  uuid: 'UUID',
  'date-time': 'date and time',
  date: 'date',
  time: 'time',
  duration: 'duration',
  email: 'email address',
  'idn-email': 'email address',
  uri: 'URL',
  url: 'URL',
  iri: 'URL',
  'uri-reference': 'URL reference',
  hostname: 'host name',
  ipv4: 'IPv4 address',
  ipv6: 'IPv6 address',
  int32: '32-bit',
  int64: '64-bit',
  float: 'single precision',
  double: 'double precision',
  byte: 'base64',
  password: 'password',
  regex: 'regular expression',
  'uri-template': 'URL template',
  'json-pointer': 'JSON pointer',
  'relative-json-pointer': 'relative JSON pointer',
  'idn-hostname': 'host name',
  'iri-reference': 'URL reference',
}

export const TYPE_WORD: Record<string, string> = {
  string: 'string',
  integer: 'integer',
  number: 'number',
  boolean: 'yes / no',
  object: 'object',
  array: 'list',
  null: 'null',
}

export const GQL_WORD: Record<string, string> = { Int: 'integer', Float: 'number', String: 'string', Boolean: 'yes / no', ID: 'identifier' }

export const PROTO_WORD: Record<string, string> = {
  double: 'number <double precision>',
  float: 'number <single precision>',
  int32: 'integer <32-bit>',
  sint32: 'integer <32-bit>',
  sfixed32: 'integer <32-bit>',
  int64: 'integer <64-bit>',
  sint64: 'integer <64-bit>',
  sfixed64: 'integer <64-bit>',
  uint32: 'integer <32-bit, unsigned>',
  fixed32: 'integer <32-bit, unsigned>',
  uint64: 'integer <64-bit, unsigned>',
  fixed64: 'integer <64-bit, unsigned>',
  bool: 'yes / no',
  string: 'string',
  bytes: 'bytes',
}

export const STATUS_NAME: Record<string, string> = {
  100: 'Continue',
  101: 'Switching Protocols',
  200: 'OK',
  201: 'Created',
  202: 'Accepted',
  203: 'Non-Authoritative Information',
  204: 'No Content',
  205: 'Reset Content',
  206: 'Partial Content',
  300: 'Multiple Choices',
  301: 'Moved Permanently',
  302: 'Found',
  303: 'See Other',
  304: 'Not Modified',
  307: 'Temporary Redirect',
  308: 'Permanent Redirect',
  400: 'Bad Request',
  401: 'Unauthorized',
  402: 'Payment Required',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  412: 'Precondition Failed',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  428: 'Precondition Required',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
  '1XX': 'Any informational',
  '2XX': 'Any success',
  '3XX': 'Any redirect',
  '4XX': 'Any client error',
  '5XX': 'Any server error',
}

export const statusTitle = (code: string) =>
  code === 'default'
    ? 'Any other status'
    : `${code.toUpperCase()}${STATUS_NAME[code.toUpperCase()] ? ' ' + STATUS_NAME[code.toUpperCase()] : ''}`

export function valueWord(v: unknown): string {
  if (typeof v === 'string') return 'string'
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number'
  if (typeof v === 'boolean') return 'yes / no'
  if (v === null) return 'null'
  return Array.isArray(v) ? 'list' : 'object'
}

export function baseWord(s: Record<string, any>, withNull = true): string {
  const t = s.type
  if (Array.isArray(t))
    return t
      .filter((x) => withNull || x !== 'null')
      .map((x) => TYPE_WORD[x] ?? String(x))
      .join(' or ')
  if (typeof t === 'string') return TYPE_WORD[t] ?? t
  if (isObject(s.properties) || s.additionalProperties !== undefined || isObject(s.patternProperties)) return 'object'
  if (s.items !== undefined || s.prefixItems !== undefined) return 'list'
  if (s.const !== undefined) return valueWord(s.const)
  // the value types of the allowed values, joined like a type list (`low`, 1, null: string or integer or null)
  if (Array.isArray(s.enum) && s.enum.length) return [...new Set(s.enum.map(valueWord))].join(' or ')
  return 'any value'
}

/** a choice whose options are plain types (no fields, names or titles): it reads inline, `string or list of string` */
export function plainChoice(s: unknown): unknown[] | undefined {
  if (!isObject(s) || s.type !== undefined || isObject(s.properties)) return undefined
  const list = Array.isArray(s.oneOf) ? s.oneOf : Array.isArray(s.anyOf) ? s.anyOf : undefined
  if (!list || list.length < 2) return undefined
  const plain = (v: unknown): boolean =>
    isObject(v) &&
    typeof v.$ref !== 'string' &&
    !v.title &&
    !isObject(v.properties) &&
    !Array.isArray(v.oneOf) &&
    !Array.isArray(v.anyOf) &&
    !Array.isArray(v.allOf) &&
    v.type !== 'object' &&
    !Array.isArray(v.prefixItems) &&
    (v.items === undefined || plain(v.items)) &&
    (typeof v.type === 'string' || Array.isArray(v.type))
  // only a nullable value reads inline (`string or null`); any other choice of plain types gets options like any choice
  const nulls = list.filter((v) => isObject(v) && v.type === 'null').length
  return list.length === 2 && nulls === 1 && list.every(plain) ? list : undefined
}

/** the words of a plain type (used for inline choices) */
export function plainWords(v: any): string {
  if (v.type === 'array') return v.items !== undefined ? `array[${plainWords(v.items)}]` : 'array'
  const fmt = typeof v.format === 'string' ? ` <${FORMAT_WORD[v.format] ?? v.format}>` : ''
  if (Array.isArray(v.type) && v.type.includes('null')) return `${baseWord(v, false)}${fmt} or null`
  return `${baseWord(v)}${fmt}`
}

/** anyOf became oneOf (or the reverse): the choice keeps its strip so the change has a line */
export function combinerRenamed(c: Ctx, r: Row): boolean {
  if (!c.diff) return false
  const base = r.dataPtr ?? r.ptr
  return ['oneOf', 'anyOf'].some((k) => c.marks.get(join(base, k))?.action === 'rename')
}

/** a tuple's length: `array[2]` */
export const positions = (n: number) => String(n)

/** a sample value that matches a simple pattern (character classes, escapes, groups, quantifiers), or undefined */
export function patternSample(pattern: string): string | undefined {
  if (/\\[1-9bBkpP]|\(\?[=!<]/.test(pattern)) return undefined
  const DIGITS = '10423'
  let pos = 0
  let di = 0
  const re = pattern
  const out: string[] = []
  // a tiny recursive descent: sequence of atoms with quantifiers; alternation takes the first branch
  const atom = (): (() => string) | undefined => {
    const ch = re[pos]
    if (ch === undefined) return undefined
    if (ch === '(') {
      pos++
      if (re.startsWith('?:', pos)) pos += 2
      const start = pos
      let depth = 1
      while (pos < re.length && depth) {
        if (re[pos] === '\\') pos++
        else if (re[pos] === '(') depth++
        else if (re[pos] === ')') depth--
        pos++
      }
      const body = re.slice(start, pos - 1)
      let d = 0,
        cut = body.length
      for (let i = 0; i < body.length; i++) {
        if (body[i] === '\\') i++
        else if (body[i] === '(') d++
        else if (body[i] === ')') d--
        else if (body[i] === '|' && d === 0) {
          cut = i
          break
        }
      }
      const inner = patternSample('^' + body.slice(0, cut) + '$')
      return inner === undefined ? undefined : () => inner
    }
    if (ch === '[') {
      const end = re.indexOf(']', pos + 2)
      if (end < 0) return undefined
      const body = re.slice(pos + 1, end)
      pos = end + 1
      if (body.startsWith('^')) return () => 'x'
      const chars: string[] = []
      for (let i = 0; i < body.length; i++) {
        const c = body[i]!
        if (c === '\\') {
          const e = body[++i]!
          append(chars, e === 'd' ? ['1', '0', '4', '2'] : e === 'w' ? ['a'] : e === 's' ? [' '] : [e])
          continue
        }
        if (body[i + 1] === '-' && body[i + 2] !== undefined && body[i + 2] !== ']') {
          const a = c.charCodeAt(0),
            b = body.charCodeAt(i + 2)
          for (let k = a; k <= b && chars.length < 26; k++) chars.push(String.fromCharCode(k))
          i += 2
          continue
        }
        chars.push(c)
      }
      if (!chars.length) return undefined
      let k = 0
      return () => chars[k++ % chars.length]!
    }
    if (ch === '\\') {
      const e = re[pos + 1]
      pos += 2
      if (e === 'd') return () => DIGITS[di++ % DIGITS.length]!
      if (e === 'w') return () => 'a'
      if (e === 's') return () => ' '
      if (e === undefined) return undefined
      return () => e
    }
    if (ch === '.') {
      pos++
      return () => 'a'
    }
    if ('*+?{|)'.includes(ch)) return undefined
    pos++
    return () => ch
  }
  if (re[pos] === '^') pos++
  while (pos < re.length) {
    if (re[pos] === '$' && pos === re.length - 1) break
    if (re[pos] === '|') break
    const a = atom()
    if (!a) return undefined
    let n = 1
    const q = re[pos]
    if (q === '?') {
      n = 1
      pos++
    } else if (q === '*') {
      n = 2
      pos++
    } else if (q === '+') {
      n = 4
      pos++
    } else if (q === '{') {
      const m = re.slice(pos).match(/^\{(\d+)(,(\d*))?\}/)
      if (!m) return undefined
      pos += m[0].length
      n = Number(m[1]) || (m[3] ? Math.min(Number(m[3]), 1) : 1)
    }
    for (let i = 0; i < n; i++) out.push(a())
  }
  const sample = out.join('')
  try {
    return sample && new RegExp(pattern).test(sample) ? sample : undefined
  } catch {
    return undefined
  }
}
