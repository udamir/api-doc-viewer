/**
 * Shared pieces of the columnar stores: enums for the small string unions, a string
 * table, a side table, token columns (kind, mark, text or side-table index) and the wire form (one ArrayBuffer per
 * column, transferable; strings and side tables go through structured clone).
 */
import type { LineAction, LineKind, LineRole, Severity, TokenMark, ViewToken } from '../model'

const LINE_KINDS: readonly LineKind[] = ['line', 'section', 'fold', 'choices']
export const ACTIONS: readonly LineAction[] = ['same', 'add', 'remove', 'change', 'rename']
/** index 0: no severity */
export const SEVERITIES: readonly (Severity | undefined)[] = [
  undefined,
  'breaking',
  'risky',
  'non-breaking',
  'deprecated',
  'annotation',
  'unclassified',
]
export const ROLES: readonly LineRole[] = ['field', 'detail', 'operation', 'heading', 'part', 'caption', 'section', 'fold']
/** Token kinds, then the kinds only layout adds (view tokens) */
export const TOKEN_KINDS = [
  'name',
  'deprecatedName',
  'type',
  'label',
  'note',
  'text',
  'description',
  'detailLabel',
  'code',
  'chip',
  'choice',
  'choiceOn',
  'method',
  'status',
  'pill',
  'required',
  'deprecated',
  'info',
  'error',
  'warning',
  'argument',
  'caption',
  'expander',
  'switch',
  'star',
  'requiredText',
  'heading',
  'responseName',
  'break',
  'badge',
  'types',
  'errorCount',
  'warningCount',
] as const
export const MARKS: readonly (TokenMark | undefined)[] = [undefined, 'add', 'remove']
/** the mark column's bit for a replaced token (one side of a replaced value, api-viewer-next#006); the low bits index MARKS */
export const REPLACED_BIT = 4

export const SWITCH_KIND = TOKEN_KINDS.indexOf('switch')
export const TYPES_KIND = TOKEN_KINDS.indexOf('types')

const index = <T>(list: readonly T[]): Map<T, number> => new Map(list.map((x, i) => [x, i]))
export const LINE_KIND_IX = index(LINE_KINDS)
export const ACTION_IX = index(ACTIONS)
export const SEVERITY_IX = index(SEVERITIES)
export const ROLE_IX = index(ROLES)
export const TOKEN_KIND_IX = index<string>(TOKEN_KINDS)
const MARK_IX = index(MARKS)

export function ix<T>(map: Map<T, number>, v: T, what: string): number {
  const i = map.get(v)
  if (i === undefined) throw new Error(`line store: unknown ${what} ${String(v)}`)
  return i
}

/** distinct strings: index 0 means "absent" (undefined), every string present has an index ≥ 1 */
export class StringTable {
  readonly list: string[] = ['']
  private map = new Map<string, number>()
  id(s: string | undefined): number {
    if (s === undefined) return 0
    let i = this.map.get(s)
    if (i === undefined) {
      i = this.list.length
      this.list.push(s)
      this.map.set(s, i)
    }
    return i
  }
}

/** side tables: rare structured data, index 0 means none */
export class SideTable {
  readonly list: unknown[] = [null]
  add(v: unknown): number {
    this.list.push(v)
    return this.list.length - 1
  }
}

/** the token columns of a store */
export interface TokenColumns {
  tKind: Uint8Array
  tMark: Uint8Array
  /** string index; a switch's or a type list's side table index */
  tText: Uint32Array
}

export function tokenColumns(count: number): TokenColumns {
  return { tKind: new Uint8Array(count), tMark: new Uint8Array(count), tText: new Uint32Array(count) }
}

/** write one token (a Token or a view token) at `j` */
export function writeToken(c: TokenColumns, j: number, t: ViewToken, strings: StringTable, side: SideTable) {
  const k = ix(TOKEN_KIND_IX, t.kind, 'token kind')
  c.tKind[j] = k
  c.tMark[j] = ix(MARK_IX, t.mark, 'mark') | (t.mark && (t as { replaced?: boolean }).replaced ? REPLACED_BIT : 0)
  c.tText[j] = t.kind === 'switch' ? side.add(t.switch) : t.kind === 'types' ? side.add(t.parts) : strings.id(t.text)
}

// ---- wire form ----------------------------------------------------------------------------------------------------

type Typed = Uint8Array | Uint16Array | Uint32Array | Int32Array
const CTORS = { u8: Uint8Array, u16: Uint16Array, u32: Uint32Array, i32: Int32Array } as const
const TAG = (a: Typed): keyof typeof CTORS =>
  a instanceof Uint8Array ? 'u8' : a instanceof Uint16Array ? 'u16' : a instanceof Uint32Array ? 'u32' : 'i32'

/** columns as transferable buffers, with their element types */
export interface WireColumns {
  [name: string]: { type: keyof typeof CTORS; buffer: ArrayBuffer }
}

/**
 * The columns of a store as buffers to transfer. Each column owns its buffer (sized exactly), so the transfer moves it
 * without a copy; the sender's arrays are detached afterwards.
 */
export function toWire(cols: Record<string, Typed>): { columns: WireColumns; transfer: ArrayBuffer[]; bytes: number } {
  const columns: WireColumns = {}
  const transfer: ArrayBuffer[] = []
  let bytes = 0
  for (const [name, a] of Object.entries(cols)) {
    const buffer =
      a.byteOffset === 0 && a.byteLength === a.buffer.byteLength ? (a.buffer as ArrayBuffer) : (a.slice().buffer as ArrayBuffer)
    columns[name] = { type: TAG(a), buffer }
    transfer.push(buffer)
    bytes += buffer.byteLength
  }
  return { columns, transfer, bytes }
}

/** typed-array views over received buffers (no copy) */
export function fromWire(columns: WireColumns): Record<string, Typed> {
  const out: Record<string, Typed> = {}
  for (const [name, c] of Object.entries(columns)) out[name] = new CTORS[c.type](c.buffer)
  return out
}
