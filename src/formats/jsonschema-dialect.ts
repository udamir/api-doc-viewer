import { isObject, join, keysOf, schemaRefOf } from '../core/pointer'
import type { ChildRef, Detail, Flag, NodeShape, Pointer, SchemaDialect, TypePart } from '../core/types'

export const fmt = (v: unknown): string => {
  if (v === undefined) return ''
  const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v)
  return s === undefined ? String(v) : s.length > 120 ? `${s.slice(0, 117)}…` : s
}
export const fmtType = (v: unknown): string => (Array.isArray(v) ? v.join(' | ') : String(v ?? ''))

const CONSTRAINTS: [string, string][] = [
  ['minLength', 'min length'],
  ['maxLength', 'max length'],
  ['pattern', 'pattern'],
  ['minimum', 'minimum'],
  ['exclusiveMinimum', 'exclusive minimum'],
  ['maximum', 'maximum'],
  ['exclusiveMaximum', 'exclusive maximum'],
  ['multipleOf', 'multiple of'],
  ['minItems', 'min items'],
  ['maxItems', 'max items'],
  ['uniqueItems', 'unique items'],
  ['minProperties', 'min properties'],
  ['maxProperties', 'max properties'],
  ['contentMediaType', 'content media type'],
]

const COMBINATORS = ['allOf', 'oneOf', 'anyOf'] as const

export function inferType(v: Record<string, any>): string {
  if (v.type !== undefined) return fmtType(v.type)
  if (v.properties || v.additionalProperties || v.patternProperties) return 'object'
  if (v.items || v.prefixItems) return 'array'
  for (const c of COMBINATORS) if (Array.isArray(v[c])) return c
  if (v.const !== undefined) return 'const'
  if (Array.isArray(v.enum)) return 'enum'
  if (v.not) return 'not'
  return 'any'
}

/** schema details (description, defaults, enum, constraints, extensions) shared by every JSON-Schema-like dialect */
export function schemaDetails(v: Record<string, any>, ptr: Pointer, skip: ReadonlySet<string> = new Set()): Detail[] {
  const out: Detail[] = []
  if (typeof v.description === 'string' && !skip.has('description'))
    out.push({
      key: 'description',
      label: '',
      kind: 'markdown',
      value: v.description,
      pointer: join(ptr, 'description'),
      format: (x) => String(x ?? ''),
    })
  if (v.const !== undefined)
    out.push({ key: 'const', label: 'const', kind: 'text', value: fmt(v.const), pointer: join(ptr, 'const'), format: fmt })
  if (Array.isArray(v.enum) && !skip.has('enum'))
    out.push({
      key: 'enum',
      label: 'allowed',
      kind: 'list',
      items: v.enum.map((e: unknown, i: number) => ({ text: fmt(e), pointer: join(join(ptr, 'enum'), i) })),
      pointer: join(ptr, 'enum'),
    })
  if (v.default !== undefined)
    out.push({ key: 'default', label: 'default', kind: 'text', value: fmt(v.default), pointer: join(ptr, 'default'), format: fmt })
  for (const [k, label] of CONSTRAINTS)
    if (v[k] !== undefined)
      out.push({
        key: k,
        label,
        kind: 'text',
        value: k === 'pattern' ? String(v[k]) : fmt(v[k]),
        pointer: join(ptr, k),
        format: k === 'pattern' ? String : fmt,
      })
  if (v.additionalProperties === false)
    out.push({
      key: 'additionalProperties',
      label: 'additional properties',
      kind: 'text',
      value: 'not allowed',
      pointer: join(ptr, 'additionalProperties'),
      format: (x) => (x === false ? 'not allowed' : 'schema'),
    })
  // unevaluatedProperties: false reads like additionalProperties: false (fields of every combined part count as known)
  else if (v.unevaluatedProperties === false)
    out.push({
      key: 'additionalProperties',
      label: 'additional properties',
      kind: 'text',
      value: 'not allowed',
      pointer: join(ptr, 'unevaluatedProperties'),
      format: (x) => (x === false ? 'not allowed' : 'schema'),
    })
  // the end of a tuple: items: false after prefixItems, additionalItems: false after an items list, unevaluatedItems: false
  const closed =
    Array.isArray(v.prefixItems) && v.items === false
      ? 'items'
      : Array.isArray(v.items) && v.additionalItems === false
        ? 'additionalItems'
        : v.unevaluatedItems === false
          ? 'unevaluatedItems'
          : undefined
  if (closed)
    out.push({ key: 'closedItems', label: 'no more items', kind: 'text', value: 'false', pointer: join(ptr, closed), format: String })
  if (isObject(v.propertyNames))
    out.push({
      key: 'propertyNames',
      label: 'key names',
      kind: 'code',
      value: JSON.stringify(v.propertyNames),
      pointer: join(ptr, 'propertyNames'),
    })
  if (v.contains !== undefined)
    out.push({ key: 'contains', label: 'must contain', kind: 'code', value: JSON.stringify(v.contains), pointer: join(ptr, 'contains') })
  for (const k of ['minContains', 'maxContains'])
    if (v[k] !== undefined) out.push({ key: k, label: k, kind: 'text', value: fmt(v[k]), pointer: join(ptr, k), format: fmt })
  if (Array.isArray(v.examples) && v.examples.length)
    out.push({
      key: 'examples',
      label: 'examples',
      kind: 'list',
      items: v.examples.map((e: unknown, i: number) => ({ text: fmt(e), pointer: join(join(ptr, 'examples'), i) })),
      pointer: join(ptr, 'examples'),
    })
  else if (v.example !== undefined)
    out.push({ key: 'example', label: 'example', kind: 'text', value: fmt(v.example), pointer: join(ptr, 'example'), format: fmt })
  // OpenAPI schema keywords: the discriminator, XML names, external docs
  if (isObject(v.discriminator))
    out.push({
      key: 'discriminator',
      label: 'chosen by',
      kind: 'code',
      value: JSON.stringify(v.discriminator),
      pointer: join(ptr, 'discriminator'),
    })
  if (isObject(v.xml)) out.push({ key: 'xml', label: 'xml', kind: 'code', value: JSON.stringify(v.xml), pointer: join(ptr, 'xml') })
  if (isObject(v.externalDocs))
    out.push({
      key: 'externalDocs',
      label: 'docs',
      kind: 'code',
      value: JSON.stringify(v.externalDocs),
      pointer: join(ptr, 'externalDocs'),
    })
  for (const k of keysOf(v))
    if (k.startsWith('x-')) out.push({ key: k, label: k, kind: 'text', value: fmt(v[k]), pointer: join(ptr, k), format: fmt })
  return out
}

export function schemaTypeParts(v: Record<string, any>, ptr: Pointer): TypePart[] {
  const parts: TypePart[] = [{ text: inferType(v), pointer: v.type !== undefined ? join(ptr, 'type') : undefined, format: fmtType }]
  if (v.format !== undefined) parts.push({ text: `<${v.format}>`, pointer: join(ptr, 'format'), format: (x) => `<${String(x)}>` })
  else if (typeof v.contentEncoding === 'string')
    parts.push({ text: `<${v.contentEncoding}>`, pointer: join(ptr, 'contentEncoding'), format: (x) => `<${String(x)}>` })
  if (v.nullable === true) parts.push({ text: '| null', pointer: join(ptr, 'nullable'), format: (x) => (x ? '| null' : '') })
  return parts
}

export function schemaFlags(v: Record<string, any>, ptr: Pointer): Flag[] {
  const f: Flag[] = []
  if (v.deprecated) f.push({ text: 'deprecated', pointer: join(ptr, 'deprecated'), tone: 'deprecated' })
  if (v.readOnly) f.push({ text: 'read-only', pointer: join(ptr, 'readOnly'), tone: 'muted' })
  if (v.writeOnly) f.push({ text: 'write-only', pointer: join(ptr, 'writeOnly'), tone: 'muted' })
  return f
}

export function schemaChildren(v: Record<string, any>, ptr: Pointer): ChildRef[] {
  const out: ChildRef[] = []
  const required: unknown[] = Array.isArray(v.required) ? v.required : []
  if (isObject(v.properties)) {
    const base = join(ptr, 'properties')
    for (const k of keysOf(v.properties)) {
      const ri = required.indexOf(k)
      const deps = requiredBy(v, ptr, k)
      out.push({
        key: `p:${k}`,
        label: k,
        pointer: join(base, k),
        value: v.properties[k],
        role: 'property',
        flags: ri >= 0 ? [{ text: 'required', pointer: join(join(ptr, 'required'), ri), tone: 'required' }] : undefined,
        ...(deps.length ? { details: deps } : {}),
      })
    }
  }
  if (isObject(v.patternProperties)) {
    const base = join(ptr, 'patternProperties')
    for (const k of keysOf(v.patternProperties))
      out.push({ key: `pp:${k}`, label: `/${k}/`, pointer: join(base, k), value: v.patternProperties[k], role: 'pattern' })
  }
  if (isObject(v.additionalProperties))
    out.push({ key: 'ap', label: '{key}', pointer: join(ptr, 'additionalProperties'), value: v.additionalProperties, role: 'additional' })
  if (Array.isArray(v.prefixItems))
    v.prefixItems.forEach((it: unknown, i: number) =>
      out.push({ key: `pi:${i}`, label: `[${i}]`, pointer: join(join(ptr, 'prefixItems'), i), value: it, role: 'item' }),
    )
  if (isObject(v.items)) out.push({ key: 'items', label: '[]', pointer: join(ptr, 'items'), value: v.items, role: 'item' })
  else if (Array.isArray(v.items))
    v.items.forEach((it: unknown, i: number) =>
      out.push({ key: `i:${i}`, label: `[${i}]`, pointer: join(join(ptr, 'items'), i), value: it, role: 'item' }),
    )
  for (const c of COMBINATORS) {
    if (!Array.isArray(v[c])) continue
    v[c].forEach((it: unknown, i: number) =>
      out.push({ key: `${c}:${i}`, label: `#${i + 1}`, prefix: c, pointer: join(join(ptr, c), i), value: it, role: 'variant' }),
    )
  }
  if (isObject(v.not)) out.push({ key: 'not', label: 'not', pointer: join(ptr, 'not'), value: v.not, role: 'not' })
  // the rest of a tuple: additionalItems after an items list, unevaluatedItems as a schema
  if (Array.isArray(v.items) && isObject(v.additionalItems))
    out.push({ key: 'rest', label: 'rest', pointer: join(ptr, 'additionalItems'), value: v.additionalItems, role: 'item' })
  else if (isObject(v.unevaluatedItems))
    out.push({ key: 'rest', label: 'rest', pointer: join(ptr, 'unevaluatedItems'), value: v.unevaluatedItems, role: 'item' })
  if (isObject(v.unevaluatedProperties) && !isObject(v.additionalProperties))
    out.push({
      key: 'uep',
      label: '{key}',
      pointer: join(ptr, 'unevaluatedProperties'),
      value: v.unevaluatedProperties,
      role: 'additional',
    })
  // conditional parts: if / then / else, dependentSchemas and the schema form of dependencies
  if (isObject(v.if) && (v.then !== undefined || v.else !== undefined)) {
    if (v.then !== undefined) out.push({ key: 'if-then', label: 'then', pointer: join(ptr, 'then'), value: v.then, role: 'conditional' })
    if (v.else !== undefined) out.push({ key: 'if-else', label: 'else', pointer: join(ptr, 'else'), value: v.else, role: 'conditional' })
  }
  for (const [kw, map] of [
    ['dependentSchemas', v.dependentSchemas],
    ['dependencies', v.dependencies],
  ] as const)
    if (isObject(map))
      for (const k of keysOf(map))
        if (isObject(map[k])) out.push({ key: `ds:${k}`, label: k, pointer: join(join(ptr, kw), k), value: map[k], role: 'conditional' })
  // contentSchema: the schema of the decoded content of a string
  if (isObject(v.contentSchema))
    out.push({ key: 'content', label: 'content', pointer: join(ptr, 'contentSchema'), value: v.contentSchema, role: 'content' })
  return out
}

/** the properties another property makes required (dependentRequired, and the list form of dependencies) */
function requiredBy(v: Record<string, any>, ptr: Pointer, prop: string): Detail[] {
  for (const kw of ['dependentRequired', 'dependencies']) {
    const list = isObject(v[kw]) ? v[kw][prop] : undefined
    if (Array.isArray(list) && list.length)
      return [
        {
          key: 'dependentRequired',
          label: 'then also',
          kind: 'text',
          value: `${list.join(', ')} ${list.length === 1 ? 'becomes' : 'become'} required`,
          pointer: join(join(ptr, kw), prop),
          format: (x) => (Array.isArray(x) ? `${x.join(', ')} ${x.length === 1 ? 'becomes' : 'become'} required` : String(x)),
        },
      ]
  }
  return []
}

export function readSchema(value: unknown, ptr: Pointer): NodeShape {
  if (value === true) return { type: [{ text: 'any' }], flags: [], details: [], children: [] }
  if (value === false) return { type: [{ text: 'never' }], flags: [], details: [], children: [] }
  if (!isObject(value)) return { type: [{ text: fmt(value) }], flags: [], details: [], children: [] }
  if (typeof value.$ref === 'string')
    return { type: [{ text: `$ref ${value.$ref}`, pointer: join(ptr, '$ref') }], flags: [], details: [], children: [] }
  return {
    type: schemaTypeParts(value, ptr),
    flags: schemaFlags(value, ptr),
    details: schemaDetails(value, ptr),
    children: schemaChildren(value, ptr),
  }
}

export const localRef = (v: unknown): string | undefined =>
  isObject(v) && typeof v.$ref === 'string' && v.$ref.startsWith('#') ? v.$ref : undefined

/** whether keywords next to `$ref` apply: 2019-09 and later, OpenAPI 3.1+, AsyncAPI 3 (draft-07 based: no) */
export function siblingsApply(root: unknown): boolean {
  if (!isObject(root)) return true
  if (typeof root.openapi === 'string') return !root.openapi.startsWith('3.0')
  if (root.asyncapi !== undefined) return false
  const s = typeof root.$schema === 'string' ? root.$schema : ''
  return !/draft-0[3-7]/.test(s)
}

const ANNOTATIONS = new Set(['description', 'default', 'examples', 'example', 'title'])

/** `$ref` with siblings: applied (annotations replace the target's, constraints add details) or flagged as ignored */
export function refSiblings(refValue: unknown, refPtr: Pointer, target: NodeShape, ctx: { root: unknown }): NodeShape {
  if (!isObject(refValue)) return target
  const keys = keysOf(refValue).filter((k) => k !== '$ref' && k !== '$dynamicRef' && k !== '$recursiveRef' && k !== '$comment')
  if (!keys.length) return target
  if (!siblingsApply(ctx.root)) return { ...target, flags: [...target.flags, { text: 'ignored-siblings', tone: 'info' }] }
  const own = schemaDetails(refValue, refPtr)
  const ownKeys = new Set(own.map((d) => d.key))
  const details = [
    ...own.filter((d) => ANNOTATIONS.has(d.key)),
    ...target.details.filter((d) => !ownKeys.has(d.key) || !ANNOTATIONS.has(d.key)),
    ...own.filter((d) => !ANNOTATIONS.has(d.key)),
  ]
  const flags = [...target.flags, ...schemaFlags(refValue, refPtr).filter((f) => !target.flags.some((t) => t.text === f.text))]
  // a required list next to the reference makes the target's fields required
  const req: unknown[] = Array.isArray(refValue.required) ? refValue.required : []
  const children = req.length
    ? target.children.map((ch) => {
        const i = ch.key.startsWith('p:') ? req.indexOf(ch.key.slice(2)) : -1
        return i >= 0 && !(ch.flags ?? []).some((f) => f.text === 'required')
          ? {
              ...ch,
              flags: [...(ch.flags ?? []), { text: 'required', pointer: join(join(refPtr, 'required'), i), tone: 'required' as const }],
            }
          : ch
      })
    : target.children
  return { ...target, details, flags, children }
}

export const jsonSchemaDialect: SchemaDialect = {
  read: (value, ptr) => readSchema(value, ptr),
  refOf: schemaRefOf,
  siblings: refSiblings,
}
