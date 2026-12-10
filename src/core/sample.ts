/**
 * An example value made from a JSON Schema, for a body, a response or a message that documents none. It prefers what
 * the schema already says (example, examples, default, const, the first allowed value) and otherwise makes a plausible
 * value from the type and format: every property of an object, one item of an array, the first option of a choice.
 * References are resolved through `resolve`; a schema met again on the way down (a cycle) and anything deeper than
 * `maxDepth` stop the descent, and an example stops growing after `maxValues` values (mutually recursive types fan out
 * to thousands of lines within a few levels).
 */
interface SampleOptions {
  /** resolve a `$ref` object to its schema (or return the value unchanged) */
  resolve?: (v: unknown) => unknown
  /** how deep objects and arrays nest (default 6) */
  maxDepth?: number
  /** values in the whole example at most (default 200); the properties past it are left out */
  maxValues?: number
  /** keep read-only properties (a response) or write-only ones (a request); default: both */
  direction?: 'request' | 'response'
}

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** a member as data: a property named `__proto__` becomes an own member, never the sample's prototype */
const setOwn = (o: object, k: string, v: unknown) =>
  k === '__proto__' ? Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true }) : ((o as any)[k] = v)

const FORMAT_SAMPLE: Record<string, unknown> = {
  'date-time': '2024-01-15T09:30:00Z',
  date: '2024-01-15',
  time: '09:30:00Z',
  duration: 'PT1H',
  email: 'user@example.com',
  'idn-email': 'user@example.com',
  uri: 'https://example.com',
  url: 'https://example.com',
  iri: 'https://example.com',
  'uri-reference': '/path',
  hostname: 'example.com',
  ipv4: '192.0.2.1',
  ipv6: '2001:db8::1',
  uuid: '3fa85f64-5717-4562-b3fc-2c963f66afa6',
  byte: 'U3dhZ2dlciByb2Nrcw==',
  binary: '<binary>',
  password: '********',
  regex: '^.*$',
  'json-pointer': '/a/b',
  'relative-json-pointer': '0/a',
  int32: 0,
  int64: 0,
  float: 0,
  double: 0,
}

export function sampleOf(schema: unknown, opts: SampleOptions = {}): unknown {
  const resolve = opts.resolve ?? ((v: unknown) => v)
  const maxDepth = opts.maxDepth ?? 6
  let budget = opts.maxValues ?? 200
  const seen = new Set<unknown>()
  const walk = (raw: unknown, depth: number): unknown => {
    // past the budget nothing more is added (an object keeps the properties it has)
    if (budget-- <= 0) return undefined
    const s = resolve(raw)
    if (s === true || s === undefined) return {}
    if (!isObj(s)) return null
    if (seen.has(s)) return undefined
    // what the schema already gives
    if (s.example !== undefined) return s.example
    if (Array.isArray(s.examples) && s.examples.length) return s.examples[0]
    if (s.const !== undefined) return s.const
    if (s.default !== undefined) return s.default
    if (Array.isArray(s.enum) && s.enum.length) return s.enum[0]
    seen.add(s)
    try {
      // allOf: the parts merged; oneOf / anyOf: the first option (with the schema's own properties beside it)
      if (Array.isArray(s.allOf) && s.allOf.length) {
        const parts = s.allOf.map((p: unknown) => walk(p, depth))
        const own = ownSample(s, depth)
        if (parts.every((p: unknown) => isObj(p) || p === undefined) && (own === undefined || isObj(own)))
          return [...parts, own].reduce((o: object, p: Record<string, unknown> | undefined) => {
            for (const k of Object.keys(p ?? {})) setOwn(o, k, p![k])
            return o
          }, {})
        return parts.find((p: unknown) => p !== undefined) ?? own
      }
      const choice = Array.isArray(s.oneOf) && s.oneOf.length ? s.oneOf : Array.isArray(s.anyOf) && s.anyOf.length ? s.anyOf : undefined
      if (choice) {
        const first = choice.map((x: unknown) => resolve(x)).find((x: unknown) => !(isObj(x) && x.type === 'null')) ?? choice[0]
        const v = walk(first, depth)
        const own = s.properties ? ownSample(s, depth) : undefined
        return isObj(v) && isObj(own) ? { ...own, ...v } : (v ?? own)
      }
      return ownSample(s, depth)
    } finally {
      seen.delete(s)
    }
  }
  const ownSample = (s: Record<string, any>, depth: number): unknown => {
    const types = Array.isArray(s.type) ? s.type.filter((t: unknown) => t !== 'null') : s.type !== undefined ? [s.type] : []
    const type =
      types[0] ??
      (s.properties || s.additionalProperties || s.patternProperties ? 'object' : s.items || s.prefixItems ? 'array' : undefined)
    switch (type) {
      case 'object': {
        if (depth >= maxDepth) return {}
        const out: Record<string, unknown> = {}
        for (const [k, p] of Object.entries(isObj(s.properties) ? s.properties : {})) {
          const ps = resolve(p)
          if (isObj(ps) && ((opts.direction === 'request' && ps.readOnly) || (opts.direction === 'response' && ps.writeOnly))) continue
          const v = walk(p, depth + 1)
          if (v !== undefined) setOwn(out, k, v)
        }
        // a map: one sample entry
        if (!Object.keys(out).length && isObj(s.additionalProperties)) {
          const v = walk(s.additionalProperties, depth + 1)
          if (v !== undefined) out.key = v
        }
        return out
      }
      case 'array': {
        if (depth >= maxDepth) return []
        if (Array.isArray(s.prefixItems))
          return s.prefixItems.map((p: unknown) => walk(p, depth + 1)).filter((v: unknown) => v !== undefined)
        const v = s.items !== undefined && s.items !== false ? walk(s.items, depth + 1) : undefined
        const n = Math.max(1, typeof s.minItems === 'number' ? Math.min(s.minItems, 3) : 1)
        return v === undefined ? [] : Array.from({ length: n }, () => v)
      }
      case 'string': {
        if (typeof s.format === 'string' && typeof FORMAT_SAMPLE[s.format] === 'string') return FORMAT_SAMPLE[s.format]
        const min = typeof s.minLength === 'number' ? s.minLength : 0
        const base = 'string'
        return min > base.length
          ? base.padEnd(Math.min(min, 64), 'x')
          : typeof s.maxLength === 'number' && s.maxLength < base.length
            ? base.slice(0, Math.max(s.maxLength, 0))
            : base
      }
      case 'integer':
      case 'number': {
        const lo =
          typeof s.exclusiveMinimum === 'number'
            ? s.exclusiveMinimum + (type === 'integer' ? 1 : 0.5)
            : typeof s.minimum === 'number'
              ? s.minimum
              : undefined
        const hi =
          typeof s.exclusiveMaximum === 'number'
            ? s.exclusiveMaximum - (type === 'integer' ? 1 : 0.5)
            : typeof s.maximum === 'number'
              ? s.maximum
              : undefined
        let v = lo ?? (hi !== undefined && hi < 0 ? hi : 0)
        if (typeof s.multipleOf === 'number' && s.multipleOf > 0) v = Math.ceil(v / s.multipleOf) * s.multipleOf
        return type === 'integer' ? Math.round(v) : v
      }
      case 'boolean':
        return true
      case 'null':
        return null
      default:
        return types.length === 0 && Array.isArray(s.type) ? null : undefined
    }
  }
  const v = walk(schema, 0)
  return v === undefined ? {} : v
}

/** well-known types in the Protobuf JSON mapping */
const WELL_KNOWN_SAMPLE: Record<string, unknown> = {
  Timestamp: '2024-01-15T09:30:00Z',
  Duration: '3.5s',
  FieldMask: 'name,displayName',
  Struct: {},
  Value: null,
  ListValue: [],
  Empty: {},
  Any: { '@type': 'type.googleapis.com/google.protobuf.Empty' },
  NullValue: null,
  DoubleValue: 0,
  FloatValue: 0,
  Int64Value: '0',
  UInt64Value: '0',
  Int32Value: 0,
  UInt32Value: 0,
  BoolValue: true,
  StringValue: 'string',
  BytesValue: 'U3dhZ2dlciByb2Nrcw==',
}
const PROTO_SCALAR: Record<string, unknown> = {
  double: 0,
  float: 0,
  int32: 0,
  uint32: 0,
  sint32: 0,
  fixed32: 0,
  sfixed32: 0,
  // 64-bit integers are strings in JSON
  int64: '0',
  uint64: '0',
  sint64: '0',
  fixed64: '0',
  sfixed64: '0',
  bool: true,
  string: 'string',
  bytes: 'U3dhZ2dlciByb2Nrcw==',
}
const lowerCamel = (s: string) => s.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase())

/**
 * An example of a Protobuf message in its JSON mapping, from a protoapi document: lowerCamelCase (or json_name) keys,
 * 64-bit integers as strings, enums by the name of their first value, well-known types as their JSON form, repeated
 * fields as one item, maps as one entry. A message met again on the way down (a cycle) is left out. A oneof sets its
 * first member, or, in the message itself, the member `pick` names (oneof name → field name).
 */
export function protoSampleOf(
  doc: unknown,
  messagePtr: string,
  maxDepth = 6,
  maxValues = 200,
  pick?: Readonly<Record<string, string>>,
): unknown {
  let budget = maxValues
  const get = (p: string): any =>
    p
      .split('/')
      .slice(1)
      .reduce((v: any, k) => (v == null ? undefined : v[k.replace(/~1/g, '/').replace(/~0/g, '~')]), doc)
  const seen = new Set<string>()
  const field = (f: any, depth: number): unknown => {
    // past the budget nothing more is added, as in sampleOf
    if (budget-- <= 0) return undefined
    if (!isObj(f)) return undefined
    if (f.default !== undefined) return f.default
    if (f.type === 'array') {
      const v = field(f.items, depth)
      return v === undefined ? [] : [v]
    }
    if (f.type === 'object' && isObj(f.additionalProperties)) {
      const v = field(f.additionalProperties, depth)
      return v === undefined ? {} : { key: v }
    }
    if (typeof f.type === 'string' && f.type in PROTO_SCALAR) return PROTO_SCALAR[f.type]
    if (typeof f.$ref === 'string') {
      const wk = f.$ref.match(/[/.]google\.protobuf\.([A-Za-z0-9]+)$/)
      if (wk && wk[1]! in WELL_KNOWN_SAMPLE) return WELL_KNOWN_SAMPLE[wk[1]!]
      const p = f.$ref.startsWith('#') ? f.$ref.slice(1) : f.$ref
      return message(p, depth + 1)
    }
    return undefined
  }
  const message = (p: string, depth: number): unknown => {
    const def = get(p)
    if (!isObj(def)) return undefined
    // an enum: the name of its first value
    if (isObj(def.values)) return Object.keys(def.values)[0]
    if (seen.has(p) || depth > maxDepth) return undefined
    seen.add(p)
    const out: Record<string, unknown> = {}
    const oneofs = new Set<string>()
    for (const [k, f] of Object.entries(isObj(def.properties) ? def.properties : {})) {
      // a oneof: only its first member is set (the one picked, in the message itself)
      if (isObj(f) && typeof f.oneof === 'string') {
        const want = depth === 0 ? pick?.[f.oneof] : undefined
        if (want !== undefined ? k !== want : oneofs.has(f.oneof)) continue
        oneofs.add(f.oneof)
      }
      const v = field(f, depth)
      if (v !== undefined) setOwn(out, isObj(f) && typeof f.jsonName === 'string' ? f.jsonName : lowerCamel(k), v)
    }
    seen.delete(p)
    return out
  }
  return message(messagePtr, 0) ?? {}
}

/** the oneofs of a Protobuf message in a protoapi document, in the order of their first member: each with its members' field names */
export function protoOneofs(doc: unknown, messagePtr: string): { name: string; members: string[] }[] {
  const def = messagePtr
    .split('/')
    .slice(1)
    .reduce((v: any, k) => (v == null ? undefined : v[k.replace(/~1/g, '/').replace(/~0/g, '~')]), doc)
  const out: { name: string; members: string[] }[] = []
  if (!isObj(def) || !isObj(def.properties)) return out
  for (const [k, f] of Object.entries(def.properties)) {
    if (!isObj(f) || typeof f.oneof !== 'string') continue
    const o = out.find((x) => x.name === f.oneof)
    if (o) o.members.push(k)
    else out.push({ name: f.oneof, members: [k] })
  }
  return out
}
