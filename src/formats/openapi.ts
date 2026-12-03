import { get, isObject, join, keysOf, parent, refToPointer, schemaRefOf, segments } from '../core/pointer'
import type {
  ChildRef,
  EntryRef,
  EntryView,
  FormatAdapter,
  Group,
  NodeShape,
  Outline,
  Pointer,
  SchemaDialect,
  Section,
} from '../core/types'
import { fmt, localRef, readSchema, refSiblings, schemaChildren, schemaDetails, schemaTypeParts } from './jsonschema-dialect'
import { entriesAt, entriesUnder, memoOutline } from './memo'
import { PROTO_FORMAT } from '../core/proto-parse'
import { schemaShape } from './shape'

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query']
const LOCATIONS: [string, string][] = [
  ['path', 'Path parameters'],
  ['query', 'Query parameters'],
  ['querystring', 'Query string'],
  ['header', 'Header parameters'],
  ['cookie', 'Cookie parameters'],
]
const OTHER_TAGS = 'Other tags'

const opId = (method: string, path: string) => `${method.toUpperCase()} ${path}`

/** the operations of a path item: the fixed methods, then 3.2 additionalOperations (LINK, PURGE, ...) */
export function opsOf(item: any, itemPtr: Pointer): { method: string; pointer: Pointer; op: any }[] {
  const out: { method: string; pointer: Pointer; op: any }[] = []
  if (!isObject(item)) return out
  for (const m of METHODS) if (isObject(item[m])) out.push({ method: m, pointer: join(itemPtr, m), op: item[m] })
  if (isObject(item.additionalOperations))
    for (const m of keysOf(item.additionalOperations))
      if (isObject(item.additionalOperations[m]))
        out.push({ method: m.toLowerCase(), pointer: join(join(itemPtr, 'additionalOperations'), m), op: item.additionalOperations[m] })
  return out
}
/** the path item that holds an operation pointer */
export const itemOf = (opPtr: Pointer) => (parent(opPtr).endsWith('/additionalOperations') ? parent(parent(opPtr)) : parent(opPtr))

function deref(doc: any, v: any): { value: any; pointer?: Pointer } {
  const ref = localRef(v)
  if (!ref) return { value: v }
  const p = refToPointer(ref)!
  return { value: get(doc, p), pointer: p }
}

/** parameters and headers: the slot object (name, in, required, description, schema) read as one node */
const paramDialect: SchemaDialect = {
  refOf: schemaRefOf,
  siblings: refSiblings,
  read(value, ptr, ctx, role): NodeShape {
    if ((role !== 'parameter' && role !== 'header') || !isObject(value)) return readSchema(value, ptr)
    const p = value
    let schema = p.schema
    let schemaPtr = join(ptr, 'schema')
    if (!schema && isObject(p.content)) {
      const mt = keysOf(p.content)[0]
      if (mt) {
        schema = p.content[mt].schema
        schemaPtr = join(join(join(ptr, 'content'), mt), 'schema')
      }
    }
    let refName: string | undefined
    const ref = localRef(schema)
    if (ref) {
      const r = ctx.resolve(ref)
      refName = ref.split('/').pop()
      if (r) {
        schema = r.value
        schemaPtr = r.pointer
      }
    }
    const s = isObject(schema) ? schema : {}
    const type = schema ? schemaTypeParts(s, schemaPtr) : [{ text: 'any' }]
    if (refName) type.push({ text: refName })
    const flags = []
    if (p.required) flags.push({ text: 'required', pointer: join(ptr, 'required'), tone: 'required' as const })
    if (p.deprecated) flags.push({ text: 'deprecated', pointer: join(ptr, 'deprecated'), tone: 'deprecated' as const })
    const details = []
    if (typeof p.description === 'string')
      details.push({
        key: 'description',
        label: '',
        kind: 'markdown' as const,
        value: p.description,
        pointer: join(ptr, 'description'),
        format: String,
      })
    details.push(...schemaDetails(s, schemaPtr, new Set(p.description ? ['description'] : [])))
    if (p.example !== undefined)
      details.push({
        key: 'p-example',
        label: 'example',
        kind: 'text' as const,
        value: fmt(p.example),
        pointer: join(ptr, 'example'),
        format: fmt,
      })
    if (isObject(p.examples)) {
      const names = keysOf(p.examples)
      if (names.length)
        details.push({
          key: 'p-examples',
          label: 'examples',
          kind: 'list' as const,
          items: names.map((n) => ({ text: `${n}: ${fmt(p.examples[n]?.value)}`, pointer: join(join(ptr, 'examples'), n) })),
          pointer: join(ptr, 'examples'),
        })
    }
    return { type, flags, details, children: isObject(schema) ? schemaChildren(s, schemaPtr) : [] }
  },
}

/**
 * A media type of a body or response: the schema it shows (`schema`, 3.2 `itemSchema` for streams) at its pointer, the
 * media type object behind a 3.2 `components.mediaTypes` reference. A media type without a schema points at where its
 * schema would be (the line converter reads the media type object as the parent of the node's pointer).
 */
function mediaNode(doc: any, contentPtr: Pointer, mt: string, raw: any): ChildRef {
  const { value: media, pointer: target } = deref(doc, raw)
  const base = target ?? join(contentPtr, mt)
  // a body in Protobuf: the schema is a Multi Format Schema Object { schemaFormat, schema: <.proto text> } (as in
  // AsyncAPI), inline or behind a $ref; the lines parse the text and draw it with the Protobuf adapter
  const sch = isObject(media) ? deref(doc, media.schema).value : undefined
  if (isObject(sch) && typeof sch.schemaFormat === 'string' && PROTO_FORMAT.test(sch.schemaFormat) && typeof sch.schema === 'string')
    return { key: `mt:${mt}`, label: mt, pointer: join(base, 'schema'), value: {}, role: 'media', prefix: 'proto' }
  if (isObject(media) && media.schema === undefined && media.itemSchema !== undefined)
    return { key: `mt:${mt}`, label: mt, pointer: join(base, 'itemSchema'), value: media.itemSchema, role: 'media', prefix: 'stream' }
  return {
    key: `mt:${mt}`,
    label: mt,
    pointer: join(base, 'schema'),
    value: isObject(media) ? (media.schema ?? {}) : {},
    role: 'media',
    ...(isObject(media) && media.schema === undefined ? { prefix: 'noschema' } : {}),
  }
}

/** tags that are not navigation (3.2 `kind` other than nav: badge, audience, …): chips on the operation line */
export const badgeTags = (doc: any): Set<string> =>
  new Set(
    (Array.isArray(doc?.tags) ? doc.tags : [])
      .filter((t: any) => isObject(t) && typeof t.kind === 'string' && t.kind !== 'nav')
      .map((t: any) => String(t.name)),
  )

function tagGroups(doc: any, ops: EntryRef[], opTags: Map<string, string[]>): Group[] {
  const declared = new Map<string, { i: number; description?: string; summary?: string; parent?: string }>()
  ;(Array.isArray(doc.tags) ? doc.tags : []).forEach(
    (t: any, i: number) =>
      isObject(t) &&
      declared.set(String(t.name), {
        i,
        description: t.description,
        summary: t.summary,
        parent: typeof t.parent === 'string' ? t.parent : undefined,
      }),
  )
  const badges = badgeTags(doc)
  for (const b of badges) declared.delete(b)
  const nodes = new Map<string, Group>()
  const roots: Group[] = []
  const node = (full: string): Group => {
    let g = nodes.get(full)
    if (g) return g
    // 3.2 `parent` builds the tree; older documents use the slash convention in tag names
    const d = declared.get(full)
    const slash = full.lastIndexOf('/')
    g = {
      id: `tag:${full}`,
      label: d?.summary ?? (slash < 0 ? full : full.slice(slash + 1)),
      description: d?.description,
      entries: [],
      children: [],
    }
    nodes.set(full, g)
    if (d?.parent && d.parent !== full) node(d.parent).children.push(g)
    else if (slash > 0 && !d?.parent) node(full.slice(0, slash)).children.push(g)
    else roots.push(g)
    return g
  }
  const place = (t: string) =>
    declared.size && !declared.has(t) && !declared.has(t.split('/')[0]!) ? `${OTHER_TAGS}/${t.replace(/\//g, '∕')}` : t
  for (const t of declared.keys()) node(t)
  for (const op of ops) {
    const tags = (opTags.get(op.id) ?? ['default']).filter((t) => !badges.has(t))
    for (const t of tags.length ? tags : ['default']) node(place(t)).entries.push(op.id)
  }
  const rank = (g: Group) => declared.get(g.id.slice(4))?.i ?? Number.MAX_SAFE_INTEGER
  const count = (g: Group): number => g.entries.length + g.children.reduce((s, c) => s + count(c), 0)
  const finish = (list: Group[]): Group[] => {
    list.sort((a, b) => rank(a) - rank(b) || (a.id < b.id ? -1 : 1))
    for (const g of list) g.children = finish(g.children)
    return list.filter((g) => count(g) > 0)
  }
  return finish(roots)
}

function pathGroups(ops: EntryRef[]): Group[] {
  const split = (p: string) => p.split('/').filter(Boolean)
  const all = ops.map((o) => split(o.subtitle ?? ''))
  let common = 0
  while (all.length && all.every((s) => s.length > common + 1 && s[common] === all[0]![common] && !s[common]!.startsWith('{'))) common++
  const prefix = all.length && common ? `/${all[0]!.slice(0, common).join('/')}` : ''
  const groups = new Map<string, string[]>()
  for (const op of ops) {
    const g = `${prefix}/${split(op.subtitle ?? '').slice(common)[0] ?? ''}`
    ;(groups.get(g) ?? groups.set(g, []).get(g)!).push(op.id)
  }
  return [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([g, entries]) => ({ id: `path:${g}`, label: g, entries, children: [] }))
}

const outline = (doc: any): Outline => memoized(doc)

function buildOutline(doc: any): Outline {
  const entries = new Map<string, EntryRef>()
  const ops: EntryRef[] = []
  const opTags = new Map<string, string[]>()
  const webhooks: string[] = []
  for (const [section, isHook] of [
    ['paths', false],
    ['webhooks', true],
  ] as const) {
    const items = doc[section]
    for (const path of keysOf(items)) {
      // a path item can be a reference (3.1 components.pathItems): its operations live at the target
      const { value: item, pointer: target } = deref(doc, items[path])
      const itemPtr = target ?? join(`/${section}`, path)
      for (const { method: m, pointer: opPtr, op } of opsOf(item, itemPtr)) {
        const id = isHook ? `webhook ${path} ${m.toUpperCase()}` : opId(m, path)
        const e: EntryRef = {
          id,
          kind: isHook ? 'webhook' : 'operation',
          title: op.summary || op.operationId || (isHook ? path : path),
          subtitle: isHook ? `webhook ${path}` : path,
          badge: { text: m === 'delete' ? 'DEL' : m.toUpperCase(), tone: 'method', token: METHODS.includes(m) ? m : 'other' },
          deprecated: !!op.deprecated,
          pointer: opPtr,
        }
        entries.set(id, e)
        if (isHook) webhooks.push(id)
        else {
          ops.push(e)
          opTags.set(id, Array.isArray(op.tags) && op.tags.length ? op.tags.map(String) : ['default'])
        }
      }
    }
  }
  const schemas: string[] = []
  const comps = doc.components?.schemas
  for (const name of keysOf(comps)) {
    const id = `schema ${name}`
    entries.set(id, {
      id,
      kind: 'schema',
      title: name,
      subtitle: comps[name]?.title !== name ? comps[name]?.title : undefined,
      badge: { text: 'SCHEMA', tone: 'kind', token: 'schema' },
      deprecated: !!comps[name]?.deprecated,
      pointer: join('/components/schemas', name),
      shape: schemaShape(comps[name]),
    })
    schemas.push(id)
  }
  // the document itself: info, servers, sign-in schemes, external docs (an entry, so their changes have one)
  entries.set('document', {
    id: 'document',
    kind: 'document',
    title: doc.info?.title ?? 'API',
    subtitle: doc.info?.version,
    badge: { text: 'API', tone: 'kind', token: 'document' },
    pointer: '/info',
  })
  const tail: Group[] = []
  if (webhooks.length) tail.push({ id: 'webhooks', label: 'Webhooks', entries: webhooks, children: [] })
  if (schemas.length) tail.push({ id: 'schemas', label: 'Schemas', entries: schemas, children: [] })
  return {
    title: doc.info?.title ?? 'API',
    version: doc.info?.version,
    description: doc.info?.description,
    format: 'openapi',
    specVersion: `OpenAPI ${doc.openapi}`,
    stats: [
      { label: 'Endpoints', value: ops.length },
      { label: 'Webhooks', value: webhooks.length },
      { label: 'Schemas', value: schemas.length },
      { label: 'Deprecated', value: ops.filter((o) => o.deprecated).length },
    ],
    groupings: ['tag', 'path'],
    groups: {
      tag: [{ id: 'document', label: 'Overview', entries: ['document'], children: [] }, ...tagGroups(doc, ops, opTags), ...tail],
      path: [{ id: 'document', label: 'Overview', entries: ['document'], children: [] }, ...pathGroups(ops), ...tail],
    },
    entries,
  }
}

function operationView(doc: any, e: EntryRef): EntryView | undefined {
  const isHook = e.kind === 'webhook'
  const path = String(e.subtitle ?? '').replace(/^webhook /, '')
  const itemPtr = itemOf(e.pointer)
  const item = get(doc, itemPtr) as any
  const op = get(doc, e.pointer) as any
  if (!isObject(op)) return undefined
  const sections: Section[] = []
  // operation-level fields as key/value rows, so their changes are rows (and navigation stops) like everything else
  const kv: { key: string; value: string; pointer?: Pointer }[] = []
  if (op.operationId !== undefined) kv.push({ key: 'operationId', value: String(op.operationId), pointer: join(e.pointer, 'operationId') })
  if (op.summary !== undefined) kv.push({ key: 'summary', value: String(op.summary), pointer: join(e.pointer, 'summary') })
  if (op.deprecated !== undefined) kv.push({ key: 'deprecated', value: String(op.deprecated), pointer: join(e.pointer, 'deprecated') })
  if (Array.isArray(op.tags) && op.tags.length) kv.push({ key: 'tags', value: op.tags.join(', '), pointer: join(e.pointer, 'tags') })
  if (kv.length) sections.push({ id: 'operation', title: 'Operation', kind: 'keyvalues', keyvalues: kv })
  if (typeof op.description === 'string' && op.description.trim())
    sections.push({
      id: 'description',
      title: 'Description',
      kind: 'markdown',
      markdown: op.description,
      pointer: join(e.pointer, 'description'),
    })
  else if (typeof item?.description === 'string' && item.description.trim())
    sections.push({
      id: 'description',
      title: 'Description',
      kind: 'markdown',
      markdown: item.description,
      pointer: join(itemPtr, 'description'),
    })

  const security = op.security ?? (isHook ? undefined : doc.security)
  if (Array.isArray(security)) {
    const secPtr = op.security ? join(e.pointer, 'security') : '/security'
    sections.push({
      id: 'security',
      title: 'Security',
      kind: 'keyvalues',
      pointer: secPtr,
      keyvalues: security.length
        ? security.map((req: any, i: number) => ({
            key: `#${i + 1}`,
            value:
              keysOf(req)
                .map((k) => (req[k]?.length ? `${k} (${req[k].join(', ')})` : k))
                .join(' + ') || 'none',
            pointer: join(secPtr, i),
          }))
        : [{ key: 'public', value: 'public, no sign-in', pointer: secPtr }],
    })
  }

  // path-level parameters apply unless the operation overrides them (api-smart-diff moves them into changed operations)
  const params: { p: any; ptr: Pointer }[] = []
  const seen = new Set<string>()
  const add = (list: unknown, base: Pointer) => {
    if (!Array.isArray(list)) return
    list.forEach((raw, i) => {
      const { value } = deref(doc, raw)
      if (!isObject(value)) return
      const k = `${value.in}:${value.name}`
      if (seen.has(k)) return
      seen.add(k)
      params.push({ p: raw, ptr: join(base, i) })
    })
  }
  add(op.parameters, join(e.pointer, 'parameters'))
  add(item.parameters, join(itemPtr, 'parameters'))
  for (const [loc, title] of LOCATIONS) {
    const nodes: ChildRef[] = params
      .filter(({ p }) => deref(doc, p).value?.in === loc)
      .sort((a, b) => Number(!!deref(doc, b.p).value?.required) - Number(!!deref(doc, a.p).value?.required))
      .map(({ p, ptr }) => {
        const v = deref(doc, p).value
        return { key: `${loc}:${v.name}`, label: String(v.name), pointer: ptr, value: p, role: 'parameter' }
      })
    if (nodes.length) sections.push({ id: `params-${loc}`, title, kind: 'nodes', nodes, dialect: paramDialect })
  }

  if (op.requestBody) {
    const rbPtr = join(e.pointer, 'requestBody')
    const { value: rb, pointer: rbTarget } = deref(doc, op.requestBody)
    const base = rbTarget ?? rbPtr
    const content = rb?.content
    const nodes: ChildRef[] = keysOf(content).map((mt) => mediaNode(doc, join(base, 'content'), mt, content[mt]))
    sections.push({
      id: 'request',
      title: 'Request body',
      subtitle: [rb?.required ? 'required' : '', rb?.description ?? ''].filter(Boolean).join(' · '),
      kind: 'nodes',
      nodes,
      pointer: rbPtr,
    })
  }

  const responses = op.responses
  for (const code of keysOf(responses)) {
    const rPtr = join(join(e.pointer, 'responses'), code)
    const { value: r, pointer: rTarget } = deref(doc, responses[code])
    const base = rTarget ?? rPtr
    const nodes: ChildRef[] = []
    for (const h of keysOf(r?.headers))
      nodes.push({
        key: `h:${h}`,
        label: h,
        pointer: join(join(base, 'headers'), h),
        value: r.headers[h],
        role: 'header',
        prefix: 'header',
      })
    for (const mt of keysOf(r?.content)) nodes.push(mediaNode(doc, join(base, 'content'), mt, r.content[mt]))
    sections.push({
      id: `response-${code}`,
      title: `Response ${code}`,
      subtitle: r?.description,
      kind: 'nodes',
      nodes,
      pointer: rPtr,
      dialect: paramDialect,
    })
  }
  // callbacks: one section per callback operation, its request body as media nodes
  for (const name of keysOf(op.callbacks)) {
    const cbPtr = join(join(e.pointer, 'callbacks'), name)
    const { value: cb, pointer: cbTarget } = deref(doc, op.callbacks[name])
    const cbBase = cbTarget ?? cbPtr
    for (const expr of keysOf(cb)) {
      const { value: pi, pointer: piTarget } = deref(doc, cb[expr])
      const piBase = piTarget ?? join(cbBase, expr)
      for (const o of opsOf(pi, piBase)) {
        const { value: rb, pointer: rbTarget } = deref(doc, o.op.requestBody)
        const rbBase = rbTarget ?? join(o.pointer, 'requestBody')
        const nodes: ChildRef[] = keysOf(rb?.content).map((mt) => mediaNode(doc, join(rbBase, 'content'), mt, rb.content[mt]))
        sections.push({ id: `callback-${name}-${o.method}-${expr}`, title: name, subtitle: expr, kind: 'nodes', nodes, pointer: o.pointer })
      }
    }
  }
  return {
    ref: e,
    header: { title: e.title, path: isHook ? `webhook ${path}` : path, description: op.operationId, tags: op.tags },
    sections,
  }
}

function entry(doc: any, id: string): EntryView | undefined {
  const e = outline(doc).entries.get(id)
  if (!e) return undefined
  if (e.kind === 'document') {
    // key / value rows for the row-based viewer (the line converter reads the document itself)
    const flat = (v: unknown, base: Pointer, prefix: string, out: { key: string; value: string; pointer?: Pointer }[]) => {
      if (isObject(v)) for (const k of keysOf(v)) flat(v[k], join(base, k), prefix ? `${prefix}.${k}` : k, out)
      else if (Array.isArray(v)) v.forEach((x, i) => flat(x, join(base, i), `${prefix}[${i}]`, out))
      else if (v !== undefined) out.push({ key: prefix, value: String(v), pointer: base })
      return out
    }
    const sections: Section[] = [
      { id: 'info', title: 'Info', kind: 'keyvalues', pointer: '/info', keyvalues: flat(doc.info, '/info', '', []) },
    ]
    if (Array.isArray(doc.servers))
      sections.push({
        id: 'servers',
        title: 'Servers',
        kind: 'keyvalues',
        pointer: '/servers',
        keyvalues: flat(doc.servers, '/servers', 'servers', []),
      })
    if (isObject(doc.externalDocs))
      sections.push({
        id: 'docs',
        title: 'Docs',
        kind: 'keyvalues',
        pointer: '/externalDocs',
        keyvalues: flat(doc.externalDocs, '/externalDocs', 'externalDocs', []),
      })
    if (isObject(doc.components?.securitySchemes))
      sections.push({
        id: 'schemes',
        title: 'Sign-in',
        kind: 'keyvalues',
        pointer: '/components/securitySchemes',
        keyvalues: flat(doc.components.securitySchemes, '/components/securitySchemes', '', []),
      })
    return { ref: e, header: { title: e.title, path: e.subtitle }, sections }
  }
  if (e.kind === 'schema') {
    const value = get(doc, e.pointer)
    // a schema written in Protobuf (a Multi Format Schema Object): the lines parse its text and draw the message
    const proto =
      isObject(value) && typeof value.schemaFormat === 'string' && PROTO_FORMAT.test(value.schemaFormat) && typeof value.schema === 'string'
    return {
      ref: e,
      header: { title: e.title, path: e.pointer.replace(/^\//, '#/') },
      sections: [
        {
          id: 'schema',
          title: 'Schema',
          kind: 'nodes',
          nodes: [
            proto
              ? {
                  key: 'schema',
                  label: e.title,
                  pointer: e.pointer,
                  value: {},
                  role: 'proto',
                  prefix:
                    'Protobuf' +
                    ((value as any).schemaFormat.match(/version=([\w.]+)/)?.[1]
                      ? ' ' + (value as any).schemaFormat.match(/version=([\w.]+)/)[1]
                      : ''),
                }
              : { key: 'schema', label: e.title, pointer: e.pointer, value, role: 'schema' },
          ],
        },
      ],
    }
  }
  return operationView(doc, e)
}

function entryOf(pointer: Pointer, doc: any): string[] {
  const s = segments(pointer)
  if ((s[0] === 'paths' || s[0] === 'webhooks') && s[1] !== undefined) {
    const item = doc[s[0]]?.[s[1]]
    const id = (m: string) => (s[0] === 'paths' ? opId(m, s[1]!) : `webhook ${s[1]} ${m.toUpperCase()}`)
    if (s[2] && METHODS.includes(s[2])) return [id(s[2])]
    if (s[2] === 'additionalOperations' && s[3]) return [id(s[3])]
    return opsOf(item, '').map((o) => id(o.method))
  }
  if (s[0] === 'security') {
    // the global requirements: the document and every operation that does not set its own (webhooks never)
    const ids = ['document']
    for (const e of outline(doc).entries.values())
      if (e.kind === 'operation' && isObject(get(doc, e.pointer)) && (get(doc, e.pointer) as any).security === undefined) ids.push(e.id)
    return ids
  }
  if (s[0] === 'components' && s[1] === 'securitySchemes') return ['document']
  if (['info', 'servers', 'externalDocs', 'tags', 'jsonSchemaDialect', 'openapi'].includes(s[0] ?? '')) return ['document']
  if (s[0] === 'components' && s[1] === 'schemas' && s[2] !== undefined) return [`schema ${s[2]}`]
  // a referenced path item: its operations (one method, or all of them for a change of the item itself)
  if (s[0] === 'components' && s[1] === 'pathItems' && s[2] !== undefined) {
    const o = outline(doc)
    const at = entriesAt(o, pointer)
    return at.length ? at : entriesUnder(o, join('/components/pathItems', s[2]))
  }
  return []
}

function identity(arrayPtr: Pointer, item: unknown): string | undefined {
  if (!isObject(item)) return undefined
  if (arrayPtr.endsWith('/parameters')) {
    if (typeof item.$ref === 'string') return `ref:${item.$ref}`
    if (item.name !== undefined && item.in !== undefined)
      return `${item.in}:${item.in === 'header' ? String(item.name).toLowerCase() : item.name}`
  }
  if (arrayPtr === '/tags' && item.name !== undefined) return `tag:${item.name}`
  if (arrayPtr.endsWith('/servers') && item.url !== undefined) return `url:${item.url}`
  return undefined
}

export const openapi: FormatAdapter = {
  id: 'openapi',
  label: 'OpenAPI',
  detect: (doc) => (isObject(doc) && typeof doc.openapi === 'string') || typeof (doc as any)?.openapi === 'number',
  outline,
  entry,
  dialect: paramDialect,
  entryOf,
  identity,
  extendedBy,
  // an operation of a referenced path item also needs the reference itself (the outline of the slice finds it there)
  // operations also need the sign-in schemes (Access in words) and, behind a $ref, the reference itself
  slicePointers: (e) =>
    e.kind === 'schema'
      ? [e.pointer]
      : e.kind === 'document'
        ? [e.pointer, '/components/securitySchemes']
        : [
            e.pointer,
            join(itemOf(e.pointer), 'parameters'),
            join(itemOf(e.pointer), 'servers'),
            join(itemOf(e.pointer), 'description'),
            '/components/securitySchemes',
            ...(e.pointer.startsWith('/components/')
              ? [join(e.kind === 'webhook' ? '/webhooks' : '/paths', String(e.subtitle).replace(/^webhook /, ''))]
              : []),
          ],
}

/** a discriminator on a schema without oneOf / anyOf works through allOf: the component schemas that extend it */
function extendedBy(doc: unknown, slice: unknown): Record<Pointer, string[]> {
  const out: Record<Pointer, string[]> = {}
  const mine = (get(slice, '/components/schemas') ?? {}) as Record<string, any>
  const all = (get(doc, '/components/schemas') ?? {}) as Record<string, any>
  if (!isObject(mine) || !isObject(all)) return out
  for (const name of keysOf(mine)) {
    const s = mine[name]
    if (!isObject(s) || !isObject(s.discriminator) || Array.isArray(s.oneOf) || Array.isArray(s.anyOf)) continue
    const ptr = join('/components/schemas', name)
    const names = keysOf(all).filter((k) => {
      const x = all[k] as any
      return (
        isObject(x) &&
        Array.isArray(x.allOf) &&
        x.allOf.some((m: any) => isObject(m) && typeof m.$ref === 'string' && refToPointer(m.$ref) === ptr)
      )
    })
    if (names.length) out[ptr] = names
  }
  return out
}

const memoized = memoOutline(buildOutline)
