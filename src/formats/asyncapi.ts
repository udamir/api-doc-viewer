import { JSON_FORMATS, formatWord } from './format-word'
import { get, isObject, join, keysOf, refToPointer, schemaRefOf, segments, setOwn } from '../core/pointer'
import type { ChildRef, EntryRef, EntryView, FormatAdapter, Group, Outline, Pointer, SchemaDialect, Section } from '../core/types'
import { PROTO_FORMAT } from '../core/proto-parse'
import { jsonSchemaDialect, localRef, refSiblings } from './jsonschema-dialect'
import { entriesAt, entriesUnder, memoOutline } from './memo'
import { schemaShape } from './shape'

/** payloads in other schema formats (Avro, RAML, Protobuf) are shown as an opaque value */
const asyncDialect: SchemaDialect = {
  refOf: schemaRefOf,
  siblings: refSiblings,
  read(value, ptr, ctx, role) {
    // a Protobuf payload (its .proto text): the lines parse it and draw it with the Protobuf adapter
    if (role === 'proto') return { type: [], flags: [], details: [], children: [] }
    if (role === 'opaque')
      return {
        type: [{ text: 'opaque payload' }],
        flags: [],
        details: [
          {
            key: 'raw',
            label: 'schema',
            kind: 'code',
            value: JSON.stringify(value, (k, v) => (k === '$diff' ? undefined : v), 2),
            pointer: ptr,
          },
        ],
        children: [],
      }
    return jsonSchemaDialect.read(value, ptr, ctx, role)
  },
}

function deref(doc: any, v: any, ptr: Pointer): { value: any; pointer: Pointer } {
  for (let i = 0; i < 16; i++) {
    const ref = localRef(v)
    if (!ref) break
    ptr = refToPointer(ref)!
    v = get(doc, ptr)
  }
  return { value: v, pointer: ptr }
}

const v3 = (doc: any) => String(doc.asyncapi).startsWith('3')

const outline = (doc: any): Outline => memoized(doc)

function buildOutline(doc: any): Outline {
  const entries = new Map<string, EntryRef>()
  const groups: Group[] = []
  const ops: string[] = []
  if (v3(doc)) {
    for (const id of keysOf(doc.operations)) {
      const op = doc.operations[id]
      const ch = deref(doc, op?.channel, '').value
      const e: EntryRef = {
        id: `op:${id}`,
        kind: 'async-operation',
        title: op?.title || op?.summary || id,
        subtitle: ch?.address ?? '',
        channel: ch?.address ?? '',
        badge: { text: String(op?.action ?? 'op').toUpperCase(), tone: 'method', token: op?.action === 'send' ? 'send' : 'receive' },
        deprecated: !!op?.deprecated,
        pointer: join('/operations', id),
      }
      entries.set(e.id, e)
      ops.push(e.id)
    }
  } else {
    for (const name of keysOf(doc.channels)) {
      // a channel can be a reference (2.3+ components.channels): its operations live at the target
      const ch = deref(doc, doc.channels[name], join('/channels', name))
      for (const action of ['publish', 'subscribe']) {
        const op = ch.value?.[action]
        if (!isObject(op)) continue
        const e: EntryRef = {
          id: `${action}:${name}`,
          kind: 'async-operation',
          title: op.summary || op.operationId || name,
          subtitle: name,
          channel: name,
          badge: { text: action === 'publish' ? 'PUB' : 'SUB', tone: 'method', token: action === 'publish' ? 'receive' : 'send' },
          pointer: join(ch.pointer, action),
        }
        entries.set(e.id, e)
        ops.push(e.id)
      }
    }
  }
  entries.set('document', {
    id: 'document',
    kind: 'document',
    title: doc.info?.title ?? 'AsyncAPI',
    subtitle: doc.info?.version,
    badge: { text: 'API', tone: 'kind', token: 'document' },
    pointer: '/info',
  })
  groups.push({ id: 'document', label: 'Overview', entries: ['document'], children: [] })
  groups.push({ id: 'operations', label: 'Operations', entries: ops, children: [] })
  const msgs: string[] = []
  for (const m of keysOf(doc.components?.messages)) {
    const id = `message:${m}`
    entries.set(id, {
      id,
      kind: 'message',
      title: m,
      badge: { text: 'MSG', tone: 'kind', token: 'messages' },
      pointer: join('/components/messages', m),
    })
    msgs.push(id)
  }
  if (msgs.length) groups.push({ id: 'messages', label: 'Messages', entries: msgs, children: [] })
  const schemas: string[] = []
  for (const s of keysOf(doc.components?.schemas)) {
    const id = `schema:${s}`
    entries.set(id, {
      id,
      kind: 'schema',
      title: s,
      badge: { text: 'SCHEMA', tone: 'kind', token: 'schema' },
      pointer: join('/components/schemas', s),
      shape: schemaShape(doc.components.schemas[s]),
    })
    schemas.push(id)
  }
  if (schemas.length) groups.push({ id: 'schemas', label: 'Schemas', entries: schemas, children: [] })
  return {
    title: doc.info?.title ?? 'AsyncAPI',
    version: doc.info?.version,
    description: doc.info?.description,
    format: 'asyncapi',
    specVersion: `AsyncAPI ${doc.asyncapi}`,
    stats: [
      { label: 'Operations', value: ops.length },
      { label: 'Channels', value: keysOf(doc.channels).length },
      { label: 'Messages', value: msgs.length },
    ],
    groupings: ['kind'],
    groups: { kind: groups },
    entries,
  }
}

/** an Avro schema as the JSON-Schema-like value the rows read: records become objects, unions with null nullable */
export function avroToSchema(a: unknown, named = new Map<string, unknown>()): unknown {
  if (typeof a === 'string') {
    const P: Record<string, any> = {
      string: { type: 'string' },
      int: { type: 'integer', format: 'int32' },
      long: { type: 'integer', format: 'int64' },
      float: { type: 'number', format: 'float' },
      double: { type: 'number', format: 'double' },
      boolean: { type: 'boolean' },
      bytes: { type: 'string', format: 'byte' },
      null: { type: 'null' },
    }
    return P[a] ?? (named.has(a) ? { title: a.split('.').pop() } : { title: a })
  }
  if (Array.isArray(a)) {
    const rest = a.filter((x) => x !== 'null')
    const one = rest.length === 1 ? (avroToSchema(rest[0], named) as any) : { oneOf: rest.map((x) => avroToSchema(x, named)) }
    return a.includes('null') && isObject(one) && typeof one.type === 'string'
      ? { ...one, type: [one.type, 'null'] }
      : a.includes('null')
        ? { ...one, nullable: true }
        : one
  }
  if (!isObject(a)) return {}
  if (a.type === 'record') {
    if (typeof a.name === 'string') named.set(a.name, a)
    const properties: Record<string, unknown> = {}
    const required: string[] = []
    for (const f of Array.isArray(a.fields) ? a.fields : []) {
      if (!isObject(f) || typeof f.name !== 'string') continue
      const t = avroToSchema(f.type, named) as any
      setOwn(properties, f.name, {
        ...t,
        ...(f.doc ? { description: f.doc } : {}),
        ...(f.default !== undefined ? { default: f.default } : {}),
      })
      if (f.default === undefined && !(Array.isArray(f.type) && f.type.includes('null'))) required.push(f.name)
    }
    return { type: 'object', title: a.name, ...(a.doc ? { description: a.doc } : {}), properties, ...(required.length ? { required } : {}) }
  }
  if (a.type === 'enum') return { type: 'string', enum: a.symbols, ...(a.doc ? { description: a.doc } : {}) }
  if (a.type === 'array') return { type: 'array', items: avroToSchema(a.items, named) }
  if (a.type === 'map') return { type: 'object', additionalProperties: avroToSchema(a.values, named) }
  if (a.type === 'fixed') return { type: 'string', format: 'byte' }
  if (typeof a.type === 'string' || Array.isArray(a.type))
    return { ...(avroToSchema(a.type, named) as object), ...(a.logicalType === 'timestamp-millis' ? { format: 'date-time' } : {}) }
  return {}
}

/** the schema language of a payload in words: `Avro 1.9.0`, `RAML 1.0`, `OpenAPI 3.0`, `Protobuf 3` */

/** the traits of an operation or message, resolved, with the pointer each one lives at (applied in order) */
export function traitsOf(doc: any, v: any, base: Pointer): { value: any; pointer: Pointer }[] {
  if (!isObject(v) || !Array.isArray(v.traits)) return []
  return v.traits.map((t: unknown, i: number) => deref(doc, t, join(join(base, 'traits'), i))).filter((t: any) => isObject(t.value))
}

/** a Multi Format Schema Object (3.0 `{ schemaFormat, schema }` in components.schemas or a payload) */
const isMultiFormat = (v: any) => isObject(v) && typeof v.schemaFormat === 'string' && 'schema' in v

function messageNodes(msg: any, base: Pointer, doc?: any): ChildRef[] {
  const nodes: ChildRef[] = []
  if (!isObject(msg)) return nodes
  const opaque = typeof msg.payload?.schemaFormat === 'string' && !JSON_FORMATS.test(msg.payload.schemaFormat)
  const payload = isObject(msg.payload) && 'schema' in msg.payload && msg.payload.schemaFormat ? msg.payload.schema : msg.payload
  const payloadPtr = payload === msg.payload ? join(base, 'payload') : join(join(base, 'payload'), 'schema')
  // headers from the message, else from its traits (the last trait that has some wins, as a merge would)
  let headers: { value: any; pointer: Pointer } | undefined = msg.headers
    ? { value: msg.headers, pointer: join(base, 'headers') }
    : undefined
  if (!headers && doc)
    for (const t of traitsOf(doc, msg, base)) if (t.value.headers) headers = { value: t.value.headers, pointer: join(t.pointer, 'headers') }
  if (headers) nodes.push({ key: 'headers', label: 'headers', pointer: headers.pointer, value: headers.value, role: 'schema' })
  const fmtName = isObject(msg.payload) && typeof msg.payload.schemaFormat === 'string' ? msg.payload.schemaFormat : msg.schemaFormat
  const avro = typeof fmtName === 'string' && /avro/.test(fmtName)
  // an OpenAPI 3.0 schema reads like JSON Schema; Avro records are read as fields; other languages stay one code value
  // a Protobuf payload: its .proto text, which the lines parse and draw with the Protobuf adapter
  if (typeof fmtName === 'string' && PROTO_FORMAT.test(fmtName) && typeof payload === 'string') {
    nodes.push({
      key: 'payload',
      label: 'payload',
      pointer: payloadPtr,
      value: payload,
      role: 'proto',
      ...(formatWord(fmtName) ? { prefix: formatWord(fmtName) } : {}),
    })
    return nodes
  }
  if (payload !== undefined)
    nodes.push({
      key: 'payload',
      label: 'payload',
      pointer: payloadPtr,
      value: avro ? avroToSchema(payload) : payload,
      role:
        avro || /openapi/.test(String(fmtName ?? '')) || !(opaque || (msg.schemaFormat && !JSON_FORMATS.test(msg.schemaFormat)))
          ? 'schema'
          : 'opaque',
      ...(formatWord(fmtName) ? { prefix: formatWord(fmtName) } : {}),
    })
  // message bindings whose settings are schemas (Kafka key, Anypoint MQ / IBM MQ headers): fields like the payload's
  if (doc && msg.bindings) {
    const b = deref(doc, msg.bindings, join(base, 'bindings'))
    for (const proto of keysOf(b.value))
      for (const key of ['key', 'headers']) {
        const sv = b.value[proto]?.[key]
        if (isObject(sv) && (sv.type !== undefined || isObject(sv.properties) || typeof sv.$ref === 'string'))
          nodes.push({
            key: `bind:${proto}:${key}`,
            label: `${proto} ${key}`,
            pointer: join(join(b.pointer, proto), key),
            value: sv,
            role: 'schema',
          })
      }
  }
  return nodes
}

function entry(doc: any, id: string): EntryView | undefined {
  const e = outline(doc).entries.get(id)
  if (!e) return undefined
  if (e.kind === 'document') {
    const kv: { key: string; value: string; pointer?: Pointer }[] = []
    const flat = (v: unknown, base: Pointer, prefix: string) => {
      if (isObject(v)) for (const k of keysOf(v)) flat(v[k], join(base, k), prefix ? `${prefix}.${k}` : k)
      else if (Array.isArray(v)) v.forEach((x, i) => flat(x, join(base, i), `${prefix}[${i}]`))
      else if (v !== undefined) kv.push({ key: prefix, value: String(v), pointer: base })
    }
    flat(doc.info, '/info', 'info')
    flat(doc.servers, '/servers', 'servers')
    if (doc.defaultContentType !== undefined) flat(doc.defaultContentType, '/defaultContentType', 'defaultContentType')
    return {
      ref: e,
      header: { title: e.title, path: e.subtitle },
      sections: [{ id: 'info', title: 'Info', kind: 'keyvalues', pointer: '/info', keyvalues: kv }],
    }
  }
  const v = get(doc, e.pointer) as any
  if (!isObject(v)) return undefined
  const sections: Section[] = []
  if (typeof v.description === 'string' && v.description.trim())
    sections.push({
      id: 'description',
      title: 'Description',
      kind: 'markdown',
      markdown: v.description,
      pointer: join(e.pointer, 'description'),
    })
  if (e.kind === 'async-operation') {
    let messages: { value: any; pointer: Pointer; name: string }[] = []
    if (v3(doc)) {
      const ch = deref(doc, v.channel, join(e.pointer, 'channel'))
      if (isObject(ch.value))
        sections.push({
          id: 'channel',
          title: 'Channel',
          kind: 'keyvalues',
          pointer: ch.pointer,
          keyvalues: [
            { key: 'address', value: String(ch.value.address ?? ''), pointer: join(ch.pointer, 'address') },
            { key: 'id', value: segments(ch.pointer).pop() ?? '' },
          ],
        })
      const list =
        Array.isArray(v.messages) && v.messages.length
          ? v.messages.map((m: any, i: number) => ({ raw: m, ptr: join(join(e.pointer, 'messages'), i) }))
          : keysOf(ch.value?.messages).map((k) => ({ raw: ch.value.messages[k], ptr: join(join(ch.pointer, 'messages'), k) }))
      messages = list.map(({ raw, ptr }: any) => ({ ...deref(doc, raw, ptr), name: segments(localRef(raw) ?? ptr).pop() ?? 'message' }))
    } else {
      const m = v.message
      const list =
        isObject(m) && Array.isArray(m.oneOf)
          ? m.oneOf.map((x: any, i: number) => ({ raw: x, ptr: join(join(join(e.pointer, 'message'), 'oneOf'), i) }))
          : [{ raw: m, ptr: join(e.pointer, 'message') }]
      messages = list.map(({ raw, ptr }: any, i: number) => ({
        ...deref(doc, raw, ptr),
        name: localRef(raw) ? segments(localRef(raw)!).pop()! : list.length > 1 ? `#${i + 1}` : '',
      }))
    }
    for (const m of messages)
      sections.push({
        id: `msg-${m.name || 'message'}`,
        title: `Message ${m.value?.name ?? m.value?.title ?? m.name}`.trim(),
        subtitle: m.value?.summary ?? m.value?.contentType,
        kind: 'nodes',
        pointer: m.pointer,
        nodes: messageNodes(m.value, m.pointer, doc),
      })
    if (isObject(v.reply)) {
      const rp = deref(doc, v.reply, join(e.pointer, 'reply'))
      const r = rp.value
      sections.push({
        id: 'reply',
        title: 'Reply',
        kind: 'keyvalues',
        pointer: rp.pointer,
        keyvalues: [{ key: 'channel', value: String(localRef(r?.channel) ?? ''), pointer: join(rp.pointer, 'channel') }],
      })
      // the reply's messages: its own list, else the messages of its channel
      const rch = deref(doc, r?.channel, join(rp.pointer, 'channel'))
      const list =
        Array.isArray(r?.messages) && r.messages.length
          ? r.messages.map((m: any, i: number) => ({ raw: m, ptr: join(join(rp.pointer, 'messages'), i) }))
          : keysOf(rch.value?.messages).map((k) => ({ raw: rch.value.messages[k], ptr: join(join(rch.pointer, 'messages'), k) }))
      for (const { raw, ptr } of list) {
        const m = deref(doc, raw, ptr)
        const name = segments(localRef(raw) ?? ptr).pop() ?? 'message'
        sections.push({
          id: `reply-${name}`,
          title: String(m.value?.name ?? name),
          kind: 'nodes',
          pointer: m.pointer,
          nodes: messageNodes(m.value, m.pointer, doc),
        })
      }
    }
    // channel parameters: 3.0 parameter objects (enum, default, location), 2.x ones with a schema
    const chv = v3(doc)
      ? deref(doc, v.channel, join(e.pointer, 'channel'))
      : { value: get(doc, e.pointer.slice(0, e.pointer.lastIndexOf('/'))), pointer: e.pointer.slice(0, e.pointer.lastIndexOf('/')) }
    const params: ChildRef[] = keysOf(chv.value?.parameters).map((k) => {
      const pp = deref(doc, chv.value.parameters[k], join(join(chv.pointer, 'parameters'), k))
      // 2.x: the schema, with the parameter's description; 3.0: the parameter object reads like a string schema
      const val = isObject(pp.value?.schema)
        ? { ...pp.value.schema, ...(pp.value.description && !pp.value.schema.description ? { description: pp.value.description } : {}) }
        : isObject(pp.value)
          ? { type: 'string', ...pp.value }
          : pp.value
      const ptr = isObject(pp.value?.schema) ? join(pp.pointer, 'schema') : pp.pointer
      return {
        key: `cp:${k}`,
        label: k,
        pointer: ptr,
        value: val,
        role: 'property',
        flags: [{ text: 'required', tone: 'required' as const }],
      }
    })
    if (params.length)
      sections.push({ id: 'params', title: 'Channel parameters', kind: 'nodes', nodes: params, pointer: join(chv.pointer, 'parameters') })
    // bindings whose settings are schemas (WebSocket / HTTP query and headers, Kafka key, Anypoint MQ headers)
    for (const [where, base] of [
      ['op', e.pointer],
      ['channel', chv.pointer],
    ] as const) {
      const b = deref(doc, get(doc, join(base, 'bindings')), join(base, 'bindings'))
      for (const proto of keysOf(b.value))
        for (const key of ['query', 'headers', 'key']) {
          const sv = b.value[proto]?.[key]
          if (isObject(sv) && (sv.type !== undefined || isObject(sv.properties) || typeof sv.$ref === 'string'))
            sections.push({
              id: `bind-${where}-${proto}-${key}`,
              title: proto,
              subtitle: key,
              kind: 'nodes',
              nodes: [{ key, label: key, pointer: join(join(b.pointer, proto), key), value: sv, role: 'schema' }],
            })
        }
    }
  } else if (e.kind === 'message') {
    sections.push({ id: 'message', title: 'Message', kind: 'nodes', pointer: e.pointer, nodes: messageNodes(v, e.pointer, doc) })
  } else if (isMultiFormat(v)) {
    // a schema in another format kept in components.schemas: its `schema` is the schema, its format decides the reading
    const json = JSON_FORMATS.test(v.schemaFormat)
    const proto = PROTO_FORMAT.test(String(v.schemaFormat)) && typeof v.schema === 'string'
    sections.push({
      id: 'schema',
      title: 'Schema',
      kind: 'nodes',
      nodes: [
        proto
          ? {
              key: 'schema',
              label: e.title,
              pointer: join(e.pointer, 'schema'),
              value: v.schema,
              role: 'proto',
              ...(formatWord(v.schemaFormat) ? { prefix: formatWord(v.schemaFormat) } : {}),
            }
          : { key: 'schema', label: e.title, pointer: join(e.pointer, 'schema'), value: v.schema, role: json ? 'schema' : 'opaque' },
      ],
    })
  } else {
    sections.push({
      id: 'schema',
      title: 'Schema',
      kind: 'nodes',
      nodes: [{ key: 'schema', label: e.title, pointer: e.pointer, value: v, role: 'schema' }],
    })
  }
  return { ref: e, header: { title: e.title, path: e.subtitle }, sections }
}

function entryOf(pointer: Pointer, doc: any): string[] {
  const s = segments(pointer)
  if (s[0] === 'operations' && s[1] !== undefined) return [`op:${s[1]}`]
  if (['info', 'servers', 'defaultContentType', 'id', 'tags', 'externalDocs'].includes(s[0] ?? '')) return ['document']
  if (s[0] === 'components' && s[1] === 'securitySchemes') return ['document']
  if (s[0] === 'channels' && s[1] !== undefined) {
    if (s[2] === 'publish' || s[2] === 'subscribe') return [`${s[2]}:${s[1]}`]
    // 2.x: a change of the channel itself (added, removed, parameters, bindings, servers) belongs to its operations
    if (!v3(doc)) {
      const ch = get(doc, join('/channels', s[1]))
      const ids = ['publish', 'subscribe'].filter((a) => isObject((ch as any)?.[a])).map((a) => `${a}:${s[1]}`)
      if (ids.length) return ids
    }
    // a 3.0 channel change belongs to every operation on that channel
    return keysOf(doc?.operations)
      .filter((id) => localRef(doc.operations[id]?.channel) === `#/channels/${s[1]}`)
      .map((id) => `op:${id}`)
  }
  if (s[0] === 'components' && s[1] === 'channels' && s[2] !== undefined) {
    const o = outline(doc)
    const at = entriesAt(o, pointer)
    return at.length ? at : entriesUnder(o, join('/components/channels', s[2]))
  }
  if (s[0] === 'components' && s[1] === 'messages' && s[2] !== undefined) return [`message:${s[2]}`]
  if (s[0] === 'components' && s[1] === 'schemas' && s[2] !== undefined) return [`schema:${s[2]}`]
  return []
}

export const asyncapi: FormatAdapter = {
  id: 'asyncapi',
  label: 'AsyncAPI',
  detect: (doc) => isObject(doc) && doc.asyncapi !== undefined,
  outline,
  entry,
  dialect: asyncDialect,
  entryOf,
  // an operation of a referenced channel also needs the reference itself (the outline of the slice finds it there)
  slicePointers: (e) =>
    e.kind === 'document'
      ? [e.pointer, '/components/securitySchemes']
      : e.kind === 'async-operation'
        ? [
            e.pointer,
            '/components/securitySchemes',
            '/components/servers',
            ...(e.pointer.startsWith('/channels/') && e.id.match(/^(publish|subscribe):/)
              ? [e.pointer.slice(0, e.pointer.lastIndexOf('/'))]
              : []),
            ...(e.pointer.startsWith('/components/') ? [join('/channels', String(e.subtitle))] : []),
          ]
        : [e.pointer],
  identity: (p, item) =>
    isObject(item) && p.endsWith('/tags') && item.name
      ? `tag:${item.name}`
      : isObject(item) && typeof item.$ref === 'string'
        ? item.$ref
        : undefined,
}

const memoized = memoOutline(buildOutline)
