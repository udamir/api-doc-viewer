/** Type phrases: `string <UUID>`, `array[Pet]`, `map<string, int32>`, one of. (Part of the rows → lines converter, see ./index.ts.) */
import { get, isObject, join, keysOf, refToPointer } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import { type Pointer } from '../../../core/types'
import type { Line, Token } from '../../model'
import { type Ctx, keepTag, keyOf, refShort, roleOf, type Side, type TNode, tok } from './context'
import { arrayOf } from './tokens'
import { at, gone, sideOf } from './values'
import { baseWord, combinerRenamed, FORMAT_WORD, GQL_WORD, plainChoice, plainWords, positions, PROTO_WORD, valueText } from './words'

export const kid = (n: TNode, key: string) => n.kids.find((k) => k.row.kind === 'node' && keyOf(k.row) === key)

/** the JSON-Schema-like value a row describes on one side; parameters and headers carry their schema inside */
export function schemaOf(c: Ctx, r: Row, side: Side): { s: unknown; ref?: string } {
  const replaced = side === 'before' && r.mark?.action === 'replace'
  const base = r.dataPtr ?? r.ptr
  const v = replaced ? r.mark!.replaced : sideOf(c, r.value, base, side)
  const role = roleOf(r)
  if ((role !== 'parameter' && role !== 'header') || !isObject(v)) return { s: v }
  let s: unknown = v.schema
  if (s === undefined && isObject(v.content)) {
    const mt = keysOf(v.content)[0]
    if (mt) s = (v.content as any)[mt]?.schema
  }
  if (isObject(s) && typeof s.$ref === 'string') {
    const q = refToPointer(s.$ref)
    const target = q !== undefined ? get(c.doc, q) : undefined
    if (target !== undefined) return { s: replaced ? target : sideOf(c, target, q!, side), ref: refShort(s.$ref) }
    return { s, ref: refShort(s.$ref) }
  }
  return { s }
}

/** the schema label: the title, else the schema name */
export function labelOf(c: Ctx, r: Row, side: Side, s: unknown, ref?: string): string | undefined {
  if (isObject(s) && typeof s.title === 'string' && s.title) return s.title
  const hint = c.in.names?.[side]?.get(r.id)
  if (hint) return hint
  // no name for this side (the entry was renamed, so the before rows are missing): an unchanged reference keeps its name
  if (side === 'before' && !c.marks.has(join(r.ptr, '$ref')) && !c.marks.has(r.ptr)) {
    const other = c.in.names?.after?.get(r.id)
    if (other && !c.in.names?.before?.size) return other
  }
  if (side === 'before') {
    const m = c.marks.get(join(r.ptr, '$ref'))
    if (m?.action === 'replace') return refShort(m.replaced)
  }
  const role = roleOf(r)
  return role === 'parameter' || role === 'header' ? ref : (ref ?? r.refName)
}

export function jsType(c: Ctx, n: TNode, side: Side, noLabel = false): Token[] {
  const r = n.row
  if (gone(r, side)) return []
  if (r.cycle) return [tok('label', r.cycle)]
  const { s, ref } = schemaOf(c, r, side)
  // a field of a then / else / dependent part only adds rules: it reads the owner's field's type
  const owned = ownerField(c, r, side)
  if (
    owned &&
    isObject(s) &&
    s.type === undefined &&
    typeof s.$ref !== 'string' &&
    !isObject(s.properties) &&
    s.items === undefined &&
    s.enum === undefined &&
    s.const === undefined
  )
    return owned
  if (s === true || s === undefined) return [tok('type', 'any value')]
  if (s === false) return [tok('type', 'nothing allowed')]
  if (!isObject(s)) return [tok('type', valueText(s))]
  if (typeof s.$ref === 'string') return [tok('label', refShort(s.$ref))]
  const label = noLabel ? undefined : labelOf(c, r, side, s, ref)
  const lab = label ? [tok('label', label)] : []
  const nul = s.nullable === true ? [tok('type', 'or null')] : []
  const items = kid(n, 'items')
  const tuple = Array.isArray(s.prefixItems) ? s.prefixItems : Array.isArray(s.items) ? s.items : undefined
  if (tuple) {
    // the rest after the positions: `items` after prefixItems, `additionalItems` after an items list
    const rest = Array.isArray(s.prefixItems) ? s.items : s.additionalItems
    const restKid = Array.isArray(s.prefixItems) ? items : kid(n, 'rest')
    const then = isObject(rest) && restKid ? jsType(c, restKid, side, true) : []
    return [
      ...lab,
      tok(
        'type',
        `array[${positions(tuple.length)}${
          then.length
            ? ', then ' +
              then
                .filter((t) => t.kind === 'type' || t.kind === 'label')
                .map((t) => t.text)
                .join(' ')
            : ''
        }]`,
      ),
      ...nul,
    ]
  }
  if (s.items === true) return [...lab, tok('type', 'array[any value]'), ...nul]
  if (s.items === false) return [...lab, tok('type', 'empty list'), ...nul]
  if (items && isObject(s.items)) return [...arrayOf(jsType(c, items, side)), ...nul]
  const ap = kid(n, 'ap')
  // a map: an object; its values are a key row under it (`any key | Money`)
  if (ap && isObject(s.additionalProperties) && !isObject(s.properties) && !isObject(s.patternProperties))
    return [...(lab.length ? lab : [tok('type', 'object')]), ...nul]
  const plain = combinerRenamed(c, r) ? undefined : plainChoice(s)
  if (plain) return [...lab, tok('type', plain.map(plainWords).join(' or ')), ...nul]
  if (s.type === undefined && !isObject(s.properties)) {
    if (Array.isArray(s.oneOf)) return [...lab, tok('type', 'one of')]
    if (Array.isArray(s.anyOf)) return [...lab, tok('type', 'any of')]
    if (Array.isArray(s.allOf)) {
      if (label) return lab
      const all = n.kids
        .filter((k) => k.row.prefix === 'allOf' && !gone(k.row, side))
        .map((k) => labelOf(c, k.row, side, schemaOf(c, k.row, side).s))
      // unnamed members add fields of their own ("from this schema"); the line names the members that have a name
      const parts = all.filter(Boolean) as string[]
      if (parts.length === 1 && all.length === 1) return [tok('label', parts[0]!)]
      if (parts.length >= 1)
        return [tok('type', 'combined from'), ...parts.flatMap((p, i) => [...(i ? [tok('type', 'and')] : []), tok('label', p)])]
      return [tok('type', 'object')]
    }
  }
  // a type list with null reads the format before it: `string (date and time) or null`
  const listNull = Array.isArray(s.type) && s.type.includes('null') && s.type.length > 1
  const base = baseWord(s, !listNull)
  const fmt = typeof s.format === 'string' ? s.format : undefined
  const words: Token[] =
    fmt === 'binary' && base === 'string'
      ? [tok('type', 'file')]
      : [tok('type', base), ...(fmt ? [tok('type', `<${FORMAT_WORD[fmt] ?? fmt}>`)] : [])]
  if (listNull) words.push(tok('type', 'or null'))
  if (label) return base === 'object' && !fmt ? [...lab, ...nul] : [...words, ...nul, ...lab]
  return [...words, ...nul]
}

/** the type words of the owner's field a conditional part's field refines (`then: { properties: { zip: { pattern } } }`) */
export function ownerField(c: Ctx, r: Row, side: Side): Token[] | undefined {
  const m = r.id.match(/\/(if-then|if-else|ds:[^/]+)\/p:([^/]+)$/)
  if (!m) return undefined
  const cond = c.byId.get(r.origin?.parentId ?? '')
  const owner = cond ? c.byId.get(cond.origin?.parentId ?? '') : undefined
  const ov = owner ? (sideOf(c, owner.value, owner.dataPtr ?? owner.ptr, side) as any) : undefined
  const prop = isObject(ov) && isObject(ov.properties) ? ov.properties[unescapeKey(m[2]!)] : undefined
  return isObject(prop) && prop.type !== undefined ? [tok('type', plainWords(prop))] : undefined
}

export const unescapeKey = (k: string) => k.replace(/~1/g, '/').replace(/~0/g, '~')

/** an input object marked @oneOf on one side */
export function oneOfInput(c: Ctx, typePtr: Pointer, s: Side): boolean {
  const d = at(c, join(typePtr, 'directives'), s)
  return Array.isArray(d) && d.some((x: any) => isObject(x) && typeof x.$ref === 'string' && refShort(x.$ref) === 'oneOf')
}

/** GraphQL: `[Book!]!` → `list of Book` with `never null` / `items never null` (output) or `Required` (input) */
export function gqlType(c: Ctx, n: TNode, side: Side): { type: Token[]; badges: Token[] } {
  const r = n.row
  if (gone(r, side)) return { type: [], badges: [] }
  const v = side === 'before' && r.mark?.action === 'replace' ? r.mark.replaced : sideOf(c, r.value, r.dataPtr ?? r.ptr, side)
  if (!isObject(v)) return { type: [tok('type', valueText(v))], badges: [] }
  const role = roleOf(r)
  if (role === 'member') return { type: [tok('label', refShort(v.$ref))], badges: [] }
  if (role === 'enum-value') return { type: [], badges: [] }
  const input = role === 'argument'
  const badges: Token[] = []
  const KIND: Record<string, string> = { interfaces: 'interface', unions: 'union', enums: 'enum', inputObjects: 'input', scalars: 'scalar' }
  // the kind of the named type, when it is not the same on both sides (an object became an interface)
  const kindOf = (ref: string) => ref.split('/').slice(-2)[0] ?? ''
  const kindChanged = (u: any) => {
    const m = c.marks.get(join(r.dataPtr ?? r.ptr, '$ref'))
    return (
      m?.action === 'replace' &&
      typeof m.replaced === 'string' &&
      typeof u.$ref === 'string' &&
      refShort(m.replaced) === refShort(u.$ref) &&
      kindOf(m.replaced) !== kindOf(u.$ref)
    )
  }
  const named = (u: any): Token[] => {
    if (typeof u.$ref === 'string')
      return [tok('label', refShort(u.$ref)), ...(kindChanged(v) ? [tok('type', KIND[kindOf(u.$ref)] ?? 'object')] : [])]
    return [tok('type', GQL_WORD[String(u.type)] ?? String(u.type ?? 'unknown'))]
  }
  const usage = (u: any, top: boolean): Token[] => {
    if (!isObject(u)) return []
    let t: Token[]
    if (u.type === 'list' && isObject(u.items) && (u.items as any).type === 'list') {
      // nested lists: each level spelled, the inner levels' nullability as pills
      const inner = (u.items as any).items
      t = [tok('type', `array[${arrayOf(isObject(inner) ? named(inner) : [])[0]!.text}]`)]
      if ((u.items as any).nonNull) badges.push(tok('pill', 'inner lists never null'))
      if (isObject(inner) && (inner as any).nonNull) badges.push(tok('pill', 'inner items never null'))
    } else if (u.type === 'list') {
      t = arrayOf(usage(u.items, false))
      if ((u.items as any)?.nonNull) badges.push(tok('pill', 'items never null'))
    } else t = named(u)
    // a non-null input with a default can be left out: no Required
    if (top && u.nonNull && !(input && v.default !== undefined))
      badges.unshift(input ? tok('required', 'Required') : tok('pill', 'never null'))
    return t
  }
  return { type: usage(v, true), badges }
}

/** well-known types read as the value they stand for (their JSON mapping), the type name as a note */
export const WELL_KNOWN: Record<string, [string, string]> = {
  Timestamp: ['date and time', 'Timestamp'],
  Duration: ['duration', 'e.g. "3.5s"'],
  FieldMask: ['array[field path]', 'FieldMask'],
  Struct: ['any JSON object', 'Struct'],
  Value: ['any JSON value', 'Value'],
  ListValue: ['array[any JSON value]', 'ListValue'],
  Any: ['any message', 'Any'],
  Empty: ['nothing', 'Empty'],
  NullValue: ['null', 'NullValue'],
  DoubleValue: ['number <double precision> or null', 'DoubleValue'],
  FloatValue: ['number <single precision> or null', 'FloatValue'],
  Int64Value: ['integer <64-bit> or null', 'Int64Value'],
  UInt64Value: ['integer <64-bit, unsigned> or null', 'UInt64Value'],
  Int32Value: ['integer <32-bit> or null', 'Int32Value'],
  UInt32Value: ['integer <32-bit, unsigned> or null', 'UInt32Value'],
  BoolValue: ['yes / no or null', 'BoolValue'],
  StringValue: ['string or null', 'StringValue'],
  BytesValue: ['bytes or null', 'BytesValue'],
}

export const wellKnown = (ref: string): Token[] | undefined => {
  const m = ref.match(/[/.]google\.protobuf\.([A-Za-z0-9]+)$/)
  const w = m ? WELL_KNOWN[m[1]!] : undefined
  return w ? [tok('type', w[0]), tok('note', w[1])] : undefined
}

export function protoField(f: unknown): Token[] {
  if (typeof f === 'string') {
    const map = f.match(/^map<\s*([\w.]+)\s*,\s*([\w.]+)\s*>$/)
    if (map) return [tok('type', 'map')]
    const rep = f.match(/^repeated\s+([\w.]+)$/)
    if (rep) return arrayOf(protoField(PROTO_WORD[rep[1]!] ? { type: rep[1] } : { $ref: rep[1] }))
    return protoField(PROTO_WORD[f] ? { type: f } : { $ref: f })
  }
  if (!isObject(f)) return [tok('type', '?')]
  if (typeof f.type === 'string' && /^(map<|repeated )/.test(f.type)) return protoField(f.type)
  if (typeof f.$ref === 'string') return wellKnown(f.$ref) ?? [tok('label', refShort(f.$ref))]
  if (f.type === 'array') return arrayOf(protoField(f.items))
  if (f.type === 'object' && isObject(f.additionalProperties)) return [tok('type', 'map')]
  return [tok('type', PROTO_WORD[String(f.type)] ?? String(f.type ?? 'message'))]
}

/** a map field's lines: its own details, then the key row, then the value's fields one level under the key row */
export function mapBody(body: Line[], keyRow: Line[], depth: number): Line[] {
  if (!keyRow.length) return body
  const isDetail = (l: Line) =>
    l.depth === depth && l.kind === 'line' && (l.tokens[0]?.kind === 'detailLabel' || l.tokens[0]?.kind === 'description')
  let i = 0
  while (i < body.length && (isDetail(body[i]!) || body[i]!.depth > depth)) {
    // a detail's own deeper lines go with it; stop at the first field of the value
    if (body[i]!.depth === depth && !isDetail(body[i]!)) break
    i++
  }
  const own = body.slice(0, i)
  const value = body.slice(i).map((l) => keepTag(l, { ...l, depth: l.depth + 1 }))
  return [...own, ...keyRow, ...value]
}

/** a map field's key row: `key: string | Money` (undefined when the field is not a map) */
export function protoMapRow(f: unknown): Token[] | undefined {
  if (!isObject(f)) return undefined
  const t = typeof f.type === 'string' ? f.type.match(/^map<\s*([\w.]+)\s*,\s*([\w.]+)\s*>$/) : null
  if (t)
    return [
      tok(
        'chip',
        'key: ' +
          protoField({ type: t[1] })
            .map((x) => x.text)
            .join(' '),
      ),
      ...protoField(PROTO_WORD[t[2]!] ? { type: t[2] } : { $ref: t[2] }),
    ]
  if (f.type === 'object' && isObject(f.additionalProperties))
    return [
      tok(
        'chip',
        'key: ' +
          protoField(f.propertyNames ?? { type: 'string' })
            .map((x) => x.text)
            .join(' '),
      ),
      ...protoField(f.additionalProperties),
    ]
  return undefined
}

/** the syntax of the file an entry or field comes from: proto2, proto3, or an edition year */
export function syntaxOf(c: Ctx, def: unknown, s: Side): string {
  const file = isObject(def) && typeof def.file === 'string' ? def.file : (at(c, c.in.view.ref.pointer, s) as any)?.file
  return String((file ? (at(c, join('/files', file), s) as any) : undefined)?.syntax ?? 'proto3')
}

/** the declaration a field row's value belongs to (its message), for the file syntax */
export const ownerDef = (c: Ctx, r: Row): unknown => {
  const p = r.ptr.match(/^(\/components\/messages\/[^/]+)/)?.[1]
  return p ? get(c.doc, p) : undefined
}

export const ZIGZAG = new Set(['sint32', 'sint64'])

export const FIXED = new Set(['fixed32', 'fixed64', 'sfixed32', 'sfixed64'])

export const JSON_STRING = new Set(['int64', 'uint64', 'sint64', 'fixed64', 'sfixed64'])

/** the after number of a field or value that was renumbered (removed under its old number, added under a new one) */
export function renumbered(c: Ctx, r: Row): number | undefined {
  if (r.mark?.action !== 'remove' || c.whole) return undefined
  const after = c.in.names?.afterValues?.get(r.id) as any
  const before = at(c, join(r.dataPtr ?? r.ptr, 'number'), 'before')
  return isObject(after) && typeof after.number === 'number' && after.number !== before ? after.number : undefined
}

/** notes and pills a Protobuf field line carries */
export function protoNotes(c: Ctx, n: TNode, s: Side): { notes: Token[]; pills: Token[] } {
  const r = n.row
  const v = (s === 'before' && r.mark?.action === 'replace' ? r.mark.replaced : sideOf(c, r.value, r.dataPtr ?? r.ptr, s)) as any
  if (!isObject(v) || roleOf(r) === 'enum-value' || roleOf(r) === 'side') return { notes: [], pills: [] }
  const notes: Token[] = []
  const pills: Token[] = []
  const base = v.type === 'array' && isObject(v.items) ? (v.items as any) : v
  const t = String(base.type ?? '')
  if (ZIGZAG.has(t)) notes.push(tok('note', 'zigzag'))
  if (FIXED.has(t)) notes.push(tok('note', 'fixed width'))
  if (JSON_STRING.has(t)) notes.push(tok('note', 'string in JSON'))
  if (t === 'bytes') notes.push(tok('note', 'base64 in JSON'))
  const syntax = syntaxOf(c, ownerDef(c, r), s)
  if (v.type === 'array' && v.packed === false && syntax !== 'proto2') notes.push(tok('note', 'expanded'))
  // proto2 lists are expanded by default: protoapi writes `packed: false` on those and nothing on a `[packed = true]` one
  const packable =
    /^(u?int|sint|s?fixed)(32|64)$|^(double|float|bool)$/.test(t) ||
    (typeof base.$ref === 'string' && String(refToPointer(base.$ref) ?? '').startsWith('/components/enums/'))
  if (v.type === 'array' && packable && v.packed !== false && syntax === 'proto2') notes.push(tok('note', 'packed'))
  if (v.delimited === true) notes.push(tok('note', syntax === 'proto2' ? 'group' : 'delimited'))
  // a field of a closed enum type
  const ref = typeof base.$ref === 'string' ? refToPointer(base.$ref) : undefined
  if (ref && ref.startsWith('/components/enums/') && (at(c, ref, s) as any)?.closed === true) pills.push(tok('pill', 'closed'))
  return { notes, pills }
}

/** flags of a Protobuf field: a wire-level required says so; the before side reads its own presence */
export function protoFlags(c: Ctx, r: Row, flags: Token[], s: Side): Token[] {
  const pp = join(r.dataPtr ?? r.ptr, 'presence')
  const m = c.marks.get(pp)
  const presence =
    m?.action === 'replace' && s === 'before'
      ? m.replaced
      : m?.action === 'add' && s === 'before'
        ? undefined
        : m?.action === 'remove' && s === 'after'
          ? undefined
          : at(c, pp, s)
  const out = flags.filter((t) => !(t.kind === 'required' || (t.kind === 'pill' && t.text === 'may be unset')))
  const annotated = flags.some((t) => t.kind === 'required') && presence !== 'required'
  if (presence === 'explicit') out.unshift(tok('pill', 'may be unset'))
  if (presence === 'required') out.push(tok('required', 'Required'), tok('note', 'on the wire'))
  else if (annotated) out.push(tok('required', 'Required'))
  return out
}

export function protoType(c: Ctx, n: TNode, side: Side): Token[] {
  const r = n.row
  if (gone(r, side)) return []
  const v = side === 'before' && r.mark?.action === 'replace' ? r.mark.replaced : sideOf(c, r.value, r.dataPtr ?? r.ptr, side)
  if (!isObject(v)) return []
  if (roleOf(r) === 'enum-value') return []
  if (roleOf(r) === 'side') return [...(v.stream ? [tok('type', 'a stream of')] : []), ...protoField(v.schema)]
  return protoField(v)
}

export function typeOf(c: Ctx, n: TNode, side: Side, noLabel = false): Token[] {
  if (c.family === 'graphql') {
    const g = gqlType(c, n, side)
    return [...g.type, ...g.badges]
  }
  return c.family === 'proto' ? protoType(c, n, side) : jsType(c, n, side, noLabel)
}
