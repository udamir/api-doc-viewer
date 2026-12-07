import { get, isObject, join, keysOf, segments } from '../core/pointer'
import type {
  ChildRef,
  DialectContext,
  EntryRef,
  EntryView,
  Flag,
  FormatAdapter,
  Group,
  NodeShape,
  Outline,
  Pointer,
  SchemaDialect,
  Section,
  TypePart,
} from '../core/types'
import { fmt, schemaDetails } from './jsonschema-dialect'
import { memoOutline } from './memo'

const short = (fqn: string) => fqn.split('/').pop()!.split('.').pop()!
const refShort = (ref: unknown) => short(String(ref ?? ''))

/** `repeated Res`, `map<string, int32>`, `int64`, each part pointing at the keyword it comes from */
function fieldParts(f: any, ptr: Pointer): TypePart[] {
  if (!isObject(f)) return [{ text: '?' }]
  if (typeof f.$ref === 'string') return [{ text: refShort(f.$ref), pointer: join(ptr, '$ref'), format: refShort }]
  if (f.type === 'array')
    return [{ text: 'repeated', pointer: join(ptr, 'type'), format: String }, ...fieldParts(f.items, join(ptr, 'items'))]
  if (f.type === 'object' && isObject(f.additionalProperties))
    return [
      { text: 'map<' },
      ...fieldParts(f.propertyNames ?? { type: 'string' }, join(ptr, 'propertyNames')),
      { text: ',' },
      ...fieldParts(f.additionalProperties, join(ptr, 'additionalProperties')),
      { text: '>' },
    ]
  return [{ text: String(f.type ?? 'message'), pointer: join(ptr, 'type'), format: String }]
}

function valueRef(f: any): string | undefined {
  if (!isObject(f)) return undefined
  if (typeof f.$ref === 'string') return f.$ref
  if (f.type === 'array') return valueRef(f.items)
  if (isObject(f.additionalProperties)) return valueRef(f.additionalProperties)
  return undefined
}

function declChildren(def: any, ptr: Pointer): ChildRef[] {
  if (!isObject(def)) return []
  const out: ChildRef[] = []
  if (isObject(def.properties))
    for (const k of keysOf(def.properties))
      out.push({ key: `f:${k}`, label: k, pointer: join(join(ptr, 'properties'), k), value: def.properties[k], role: 'field' })
  if (isObject(def.values))
    for (const k of keysOf(def.values))
      out.push({ key: `v:${k}`, label: k, pointer: join(join(ptr, 'values'), k), value: def.values[k], role: 'enum-value' })
  return out
}

function flagsOf(f: any, ptr: Pointer): Flag[] {
  const out: Flag[] = []
  if (f.presence === 'explicit') out.push({ text: 'optional', pointer: join(ptr, 'presence'), tone: 'muted' })
  if (f.presence === 'required' || f.required)
    out.push({ text: 'required', pointer: join(ptr, f.required ? 'required' : 'presence'), tone: 'required' })
  if (f.oneof) out.push({ text: `oneof ${f.oneof}`, pointer: join(ptr, 'oneof'), tone: 'info' })
  if (isObject(f.deprecation)) out.push({ text: 'deprecated', pointer: join(ptr, 'deprecation'), tone: 'deprecated' })
  if (f.stream) out.push({ text: 'stream', pointer: join(ptr, 'stream'), tone: 'info' })
  return out
}

/** a well-known type (google.protobuf.*): it reads as a value in words, its declaration is not expanded */
export const isWellKnown = (ref: unknown) => typeof ref === 'string' && /[/.]google\.protobuf\.[A-Za-z0-9]+$/.test(ref)
/** declarations that come from the bundle of well-known types, not from the user's files */
const bundled = (def: any) => isObject(def) && typeof def.file === 'string' && def.file.startsWith('google/protobuf/')

function read(value: unknown, ptr: Pointer, ctx: DialectContext, role?: string): NodeShape {
  const f: any = value
  if (!isObject(f)) return { type: [{ text: fmt(f) }], flags: [], details: [], children: [] }
  if (role === 'enum-value')
    return { type: [], badge: `= ${f.number}`, flags: flagsOf(f, ptr), details: schemaDetails(f, ptr), children: [] }
  // an rpc side: { schema: { $ref }, stream? }
  const isSide = role === 'side'
  const typed = isSide ? f.schema : f
  const typedPtr = isSide ? join(ptr, 'schema') : ptr
  const type = fieldParts(typed, typedPtr)
  const details = schemaDetails(f, ptr).filter((d) => !['enum'].includes(d.key))
  if (f.jsonName)
    details.push({ key: 'jsonName', label: 'json name', kind: 'text', value: f.jsonName, pointer: join(ptr, 'jsonName'), format: String })
  let children: ChildRef[] = []
  let through: Pointer | undefined
  const ref = valueRef(typed)
  if (ref && !isWellKnown(ref)) {
    const r = ctx.resolve(ref)
    if (r) {
      through = r.pointer
      children = declChildren(r.value, r.pointer)
    }
  }
  return { type, flags: flagsOf(f, ptr), details, children, badge: typeof f.number === 'number' ? `= ${f.number}` : undefined, through }
}

export const protoapiDialect: SchemaDialect = { read, refOf: () => undefined }

const outline = (doc: any): Outline => memoized(doc)

function buildOutline(doc: any): Outline {
  const entries = new Map<string, EntryRef>()
  const groups: Group[] = []
  let rpcs = 0
  for (const svc of keysOf(doc.services)) {
    const s = doc.services[svc]
    const ids: string[] = []
    for (const m of keysOf(s?.methods)) {
      const meth = s.methods[m]
      const id = `rpc:${svc}/${m}`
      const req = `${meth?.request?.stream ? 'stream ' : ''}${refShort(meth?.request?.schema?.$ref)}`
      const res = `${meth?.response?.stream ? 'stream ' : ''}${refShort(meth?.response?.schema?.$ref)}`
      entries.set(id, {
        id,
        kind: 'rpc',
        title: m,
        subtitle: `(${req}) → ${res}`,
        badge: { text: 'RPC', tone: 'method', token: 'rpc' },
        deprecated: isObject(meth?.deprecation),
        pointer: join(join(join('/services', svc), 'methods'), m),
      })
      ids.push(id)
      rpcs++
    }
    groups.push({ id: `svc:${svc}`, label: svc, description: s?.description, entries: ids, children: [] })
  }
  // the file level (D1): syntax or edition, package, imports, options and features
  const fileIds: string[] = []
  for (const f of keysOf(doc.files)) {
    if (f.startsWith('google/')) continue
    const id = `file:${f}`
    entries.set(id, {
      id,
      kind: 'file',
      title: f,
      subtitle: doc.files[f]?.package,
      badge: { text: 'FILE', tone: 'kind', token: 'file' },
      pointer: join('/files', f),
      details: fileDetails(doc.files[f]),
    })
    fileIds.push(id)
  }
  // the files are the document level: the overview shows them (as OpenAPI's and AsyncAPI's Overview group)
  if (fileIds.length) groups.unshift({ id: 'files', label: 'Overview', entries: fileIds, children: [] })
  for (const [kind, label, badge] of [
    ['messages', 'Messages', 'MSG'],
    ['enums', 'Enums', 'ENUM'],
  ] as const) {
    const ids: string[] = []
    const defs = doc.components?.[kind]
    for (const fqn of keysOf(defs)) {
      if (bundled(defs[fqn])) continue
      const id = `${kind}:${fqn}`
      entries.set(id, {
        id,
        kind,
        title: short(fqn),
        subtitle: fqn,
        badge: { text: badge, tone: 'kind', token: kind },
        deprecated: isObject(defs[fqn]?.deprecation),
        pointer: join(join('/components', kind), fqn),
      })
      ids.push(id)
    }
    if (ids.length) groups.push({ id: kind, label, entries: ids, children: [] })
  }
  // extensions: one entry per `extend` block (its file, scope and extended message), listing all of its fields
  const blocks = new Map<string, { extendee: string; scope: string; file: string; fqns: string[] }>()
  const exts = doc.components?.extensions
  for (const fqn of keysOf(exts)) {
    if (bundled(exts[fqn])) continue
    const id = extendId(fqn, exts[fqn])
    const b = blocks.get(id) ?? {
      extendee: String(exts[fqn]?.extendee ?? ''),
      scope: fqn.slice(0, Math.max(0, fqn.lastIndexOf('.'))),
      file: String(exts[fqn]?.file ?? ''),
      fqns: [],
    }
    b.fqns.push(fqn)
    blocks.set(id, b)
  }
  for (const [id, b] of blocks) {
    const members = b.fqns.map((f) => join('/components/extensions', f))
    entries.set(id, {
      id,
      kind: 'extensions',
      title: refShort(b.extendee),
      subtitle: `extend ${b.extendee.replace(/^#\/components\/messages\//, '')}${b.scope ? ` in ${b.scope}` : ''}`,
      badge: { text: 'EXT', tone: 'kind', token: 'extensions' },
      deprecated: b.fqns.every((f) => isObject(exts[f]?.deprecation)),
      pointer: members[0]!,
      members,
    })
  }
  if (blocks.size) groups.push({ id: 'extensions', label: 'Extensions', entries: [...blocks.keys()], children: [] })
  const pkgs = new Set(
    keysOf(doc.files)
      .map((f) => doc.files[f]?.package)
      .filter(Boolean),
  )
  return {
    title: pkgs.size === 1 ? `${[...pkgs][0]}` : 'Protocol Buffers',
    format: 'protoapi',
    specVersion: `ProtoApi ${doc.protoapi}`,
    stats: [
      { label: 'Services', value: keysOf(doc.services).length },
      { label: 'RPCs', value: rpcs },
      { label: 'Messages', value: keysOf(doc.components?.messages).length },
      { label: 'Enums', value: keysOf(doc.components?.enums).length },
    ],
    groupings: ['service'],
    groups: { service: groups },
    entries,
  }
}

/** a file's own declarations as an overview lists them: syntax or edition, package, imports, options */
function fileDetails(f: any): { key: string; value: string }[] {
  if (!isObject(f)) return []
  const out: { key: string; value: string }[] = []
  // an edition is read into `syntax` as its year
  const syntax = f.syntax === undefined ? '' : String(f.syntax)
  if (syntax) out.push(/^\d/.test(syntax) ? { key: 'edition', value: syntax } : { key: 'syntax', value: syntax })
  if (f.package) out.push({ key: 'package', value: String(f.package) })
  for (const x of (Array.isArray(f.imports) ? f.imports : []) as unknown[]) out.push({ key: 'import', value: String(x) })
  // a message-valued option (features) a fact per field, as the file's lines show it
  if (isObject(f.options))
    for (const k of keysOf(f.options)) {
      const v = f.options[k]
      if (isObject(v)) for (const x of keysOf(v)) out.push({ key: `option ${optionLabel(k)}.${x}`, value: optionValue(v[x]) })
      else out.push({ key: `option ${optionLabel(k)}`, value: optionValue(v) })
    }
  return out
}

function entry(doc: any, id: string): EntryView | undefined {
  const e = outline(doc).entries.get(id)
  if (!e) return undefined
  if (e.members) {
    // an `extend` block: its fields, as a message's
    const nodes: ChildRef[] = e.members.map((p) => ({
      key: `f:${p.split('/').pop()}`,
      label: short(p.split('/').pop()!.replace(/~1/g, '/')),
      pointer: p,
      value: get(doc, p),
      role: 'field',
    }))
    const first = get(doc, e.members[0]!) as any
    return {
      ref: e,
      header: { title: e.title, path: e.subtitle, source: first?.file },
      sections: [{ id: 'members', title: 'Fields', kind: 'nodes', nodes, pointer: '/components/extensions' }],
    }
  }
  if (e.kind === 'file') {
    const f = get(doc, e.pointer) as any
    return {
      ref: e,
      header: { title: e.title, path: e.subtitle },
      sections: [
        {
          id: 'file',
          title: 'File',
          kind: 'keyvalues',
          pointer: e.pointer,
          keyvalues: [
            { key: 'syntax', value: String(f?.syntax ?? ''), pointer: join(e.pointer, 'syntax') },
            { key: 'package', value: String(f?.package ?? ''), pointer: join(e.pointer, 'package') },
            ...((f?.imports ?? []) as string[]).map((x, i) => ({ key: 'import', value: x, pointer: join(join(e.pointer, 'imports'), i) })),
          ],
        },
      ],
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
  if (e.kind === 'rpc') {
    sections.push({
      id: 'request',
      title: 'Request',
      kind: 'nodes',
      pointer: join(e.pointer, 'request'),
      nodes: [{ key: 'request', label: 'request', pointer: join(e.pointer, 'request'), value: v.request, role: 'side' }],
    })
    sections.push({
      id: 'response',
      title: 'Response',
      kind: 'nodes',
      pointer: join(e.pointer, 'response'),
      nodes: [{ key: 'response', label: 'response', pointer: join(e.pointer, 'response'), value: v.response, role: 'side' }],
    })
    if (isObject(v.http)) {
      const hp = join(e.pointer, 'http')
      sections.push({
        id: 'http',
        title: 'HTTP binding',
        kind: 'keyvalues',
        pointer: hp,
        keyvalues: keysOf(v.http)
          .filter((k) => typeof v.http[k] !== 'object')
          .map((k) => ({ key: k, value: String(v.http[k]), pointer: join(hp, k) })),
      })
    }
    if (v.idempotency)
      sections.push({
        id: 'idem',
        title: 'Idempotency',
        kind: 'keyvalues',
        keyvalues: [{ key: 'level', value: v.idempotency, pointer: join(e.pointer, 'idempotency') }],
      })
  } else {
    const members = declChildren(v, e.pointer)
    if (members.length)
      sections.push({
        id: 'members',
        title: e.kind === 'enums' ? 'Values' : 'Fields',
        kind: 'nodes',
        nodes: members,
        pointer: join(e.pointer, e.kind === 'enums' ? 'values' : 'properties'),
      })
    if (isObject(v.reserved)) {
      const rp = join(e.pointer, 'reserved')
      const kv = [
        ...(v.reserved.numbers ?? []).map((r: [number, number], i: number) => ({
          key: `numbers`,
          value: r[0] === r[1] ? `${r[0]}` : `${r[0]} to ${r[1]}`,
          pointer: join(join(rp, 'numbers'), i),
        })),
        ...(v.reserved.names ?? []).map((n: string, i: number) => ({ key: 'name', value: n, pointer: join(join(rp, 'names'), i) })),
      ]
      if (kv.length) sections.push({ id: 'reserved', title: 'Reserved', kind: 'keyvalues', pointer: rp, keyvalues: kv })
    }
  }
  // option values as written (no quotes), custom options by their short name in parentheses
  if (isObject(v.options) && keysOf(v.options).length) {
    const op = join(e.pointer, 'options')
    sections.push({
      id: 'options',
      title: 'Options',
      kind: 'keyvalues',
      pointer: op,
      keyvalues: keysOf(v.options).map((k) => ({ key: optionLabel(k), value: optionValue(v.options[k]), pointer: join(op, k) })),
    })
  }
  return { ref: e, header: { title: e.title, path: e.subtitle, source: v.file }, sections }
}

/** an option as written in source: built-ins plain, custom ones by their short name in parentheses */
export const optionLabel = (k: string) => (k.includes('.') ? `(${k.split('.').pop()})` : k)
/** an option value without quotes; message-valued options as `k = v` pairs */
export const optionValue = (v: unknown): string =>
  typeof v === 'string'
    ? v
    : isObject(v)
      ? keysOf(v)
          .map((k) => `${k} = ${optionValue(v[k])}`)
          .join(', ')
      : JSON.stringify(v)

function entryOf(pointer: Pointer, doc?: any): string[] {
  const s = segments(pointer)
  if (s[0] === 'components' && s[1] === 'extensions' && s[2] !== undefined) return [extendId(s[2], doc?.components?.extensions?.[s[2]])]
  if (s[0] === 'files' && s[1] !== undefined) return [`file:${s[1]}`]
  if (s[0] === 'services' && s[1] && s[2] === 'methods' && s[3] !== undefined) return [`rpc:${s[1]}/${s[3]}`]
  if (s[0] === 'components' && s[1] && s[2] !== undefined) return [`${s[1]}:${s[2]}`]
  return []
}

export const protoapi: FormatAdapter = {
  id: 'protoapi',
  label: 'Protocol Buffers',
  detect: (doc) => isObject(doc) && doc.protoapi !== undefined,
  outline,
  entry,
  dialect: protoapiDialect,
  foldsDiffs: true,
  // every entry reads its file's syntax (proto2 / proto3 / edition defaults decide what is worth saying)
  // a file entry also lists what the file declares
  slicePointers: (e) => (e.kind === 'file' ? [e.pointer, '/files', '/services', '/components'] : [...(e.members ?? [e.pointer]), '/files']),
  // an extension entry names its message type (D9: it reads like a field, `l:Book`), so that type's changes are not its own
  nameOnlyRefKeys: ['extensions'],
  entryOf,
  identity: (_p, item) => (Array.isArray(item) ? item.join('-') : typeof item === 'string' ? item : undefined),
}

const memoized = memoOutline(buildOutline)

/** the entry of an `extend` block: the extension's file, scope (package or enclosing message) and extended message */
export function extendId(fqn: string, def: any): string {
  const scope = fqn.slice(0, Math.max(0, fqn.lastIndexOf('.')))
  return `extend:${def?.file ?? ''}|${scope}|${String(def?.extendee ?? '').replace(/^#\/components\/messages\//, '')}`
}

/**
 * What a .proto file declares, as entries in the order a file entry stacks them: the rpcs of each service (under the
 * service's name), then its messages, enums and extensions. `heading` starts a group.
 */
export function fileDeclarations(doc: any, file: string): { id: string; heading?: string }[] {
  const out: { id: string; heading?: string }[] = []
  const services = isObject(doc?.services) ? doc.services : {}
  for (const sk of keysOf(services)) {
    const sv = services[sk] as any
    if (sv?.file !== file) continue
    keysOf(sv.methods).forEach((m, i) => out.push({ id: `rpc:${sk}/${m}`, ...(i ? {} : { heading: `Service ${sv.title ?? short(sk)}` }) }))
  }
  for (const [coll, word] of [
    ['messages', 'Messages'],
    ['enums', 'Enums'],
  ] as const) {
    const all = isObject(doc?.components?.[coll]) ? doc.components[coll] : {}
    keysOf(all)
      .filter((k) => (all[k] as any)?.file === file)
      .forEach((k, i) => out.push({ id: `${coll}:${k}`, ...(i ? {} : { heading: word }) }))
  }
  // extensions: one entry per `extend` block
  const exts = isObject(doc?.components?.extensions) ? doc.components.extensions : {}
  const ids = [
    ...new Set(
      keysOf(exts)
        .filter((k) => (exts[k] as any)?.file === file)
        .map((k) => extendId(k, exts[k])),
    ),
  ]
  ids.forEach((id, i) => out.push({ id, ...(i ? {} : { heading: 'Extensions' }) }))
  return out
}
