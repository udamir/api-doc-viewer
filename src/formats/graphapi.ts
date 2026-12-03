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
import { fmt } from './jsonschema-dialect'
import { memoOutline } from './memo'

const ROOTS = [
  ['queries', 'Queries', 'QUERY', 'query'],
  ['mutations', 'Mutations', 'MUTATION', 'mutation'],
  ['subscriptions', 'Subscriptions', 'SUB', 'subscription'],
] as const
const KINDS = [
  ['objects', 'Objects', 'TYPE'],
  ['interfaces', 'Interfaces', 'IFACE'],
  ['unions', 'Unions', 'UNION'],
  ['enums', 'Enums', 'ENUM'],
  ['inputObjects', 'Inputs', 'INPUT'],
  ['scalars', 'Scalars', 'SCALAR'],
  ['directives', 'Directives', 'DIRECTIVE'],
] as const

const refName = (ref: string) => ref.split('/').pop() ?? ref
/** directives every schema has: their definitions are not entries, their usages read as badges or notes */
export const BUILTIN_DIRECTIVES = new Set(['deprecated', 'oneOf', 'specifiedBy', 'include', 'skip'])

/** `[Book!]!` as parts, each with the pointer of the keyword it comes from (so a nonNull change highlights the `!`) */
function usageParts(u: any, ptr: Pointer): TypePart[] {
  if (!isObject(u)) return [{ text: 'unknown' }]
  const parts: TypePart[] = []
  if (u.type === 'list') parts.push({ text: '[' }, ...usageParts(u.items, join(ptr, 'items')), { text: ']' })
  else if (typeof u.$ref === 'string') parts.push({ text: refName(u.$ref), pointer: join(ptr, '$ref'), format: (v) => refName(String(v)) })
  else if (u.type !== undefined) parts.push({ text: String(u.type), pointer: join(ptr, 'type'), format: String })
  parts.push({ text: u.nonNull ? '!' : '', pointer: join(ptr, 'nonNull'), format: (v) => (v ? '!' : '') })
  return parts
}

/** the named type a usage ends in, through lists */
function namedRef(u: any): string | undefined {
  while (isObject(u) && u.type === 'list') u = u.items
  return isObject(u) && typeof u.$ref === 'string' ? u.$ref : undefined
}

function memberChildren(def: any, ptr: Pointer): ChildRef[] {
  if (!isObject(def)) return []
  const out: ChildRef[] = []
  if (isObject(def.methods))
    for (const k of keysOf(def.methods))
      out.push({ key: `f:${k}`, label: k, pointer: join(join(ptr, 'methods'), k), value: def.methods[k], role: 'field' })
  if (isObject(def.properties))
    for (const k of keysOf(def.properties))
      out.push({ key: `f:${k}`, label: k, pointer: join(join(ptr, 'properties'), k), value: def.properties[k], role: 'argument' })
  if (isObject(def.values))
    for (const k of keysOf(def.values))
      out.push({ key: `v:${k}`, label: k, pointer: join(join(ptr, 'values'), k), value: def.values[k], role: 'enum-value' })
  if (Array.isArray(def.oneOf))
    def.oneOf.forEach((m: any, i: number) =>
      out.push({
        key: `m:${i}`,
        label: isObject(m) && m.$ref ? refName(m.$ref) : `#${i + 1}`,
        pointer: join(join(ptr, 'oneOf'), i),
        value: m,
        role: 'member',
      }),
    )
  return out
}

function deprecationFlags(v: any, ptr: Pointer): Flag[] {
  return isObject(v?.deprecation) ? [{ text: 'deprecated', pointer: join(ptr, 'deprecation'), tone: 'deprecated' }] : []
}

function read(value: unknown, ptr: Pointer, ctx: DialectContext, role?: string): NodeShape {
  const v: any = value
  if (!isObject(v)) return { type: [{ text: fmt(v) }], flags: [], details: [], children: [] }
  const details = []
  if (typeof v.description === 'string')
    details.push({
      key: 'description',
      label: '',
      kind: 'markdown' as const,
      value: v.description,
      pointer: join(ptr, 'description'),
      format: String,
    })
  if (isObject(v.deprecation) && v.deprecation.reason)
    details.push({
      key: 'deprecation',
      label: 'deprecated',
      kind: 'text' as const,
      value: String(v.deprecation.reason),
      pointer: join(join(ptr, 'deprecation'), 'reason'),
      format: String,
    })
  if (v.default !== undefined)
    details.push({
      key: 'default',
      label: 'default',
      kind: 'text' as const,
      value: fmt(v.default),
      pointer: join(ptr, 'default'),
      format: fmt,
    })
  if (Array.isArray(v.directives) && v.directives.length)
    details.push({
      key: 'directives',
      label: 'directives',
      kind: 'list' as const,
      items: v.directives.map((d: any, i: number) => ({
        text: `@${refName(String(d?.$ref ?? ''))}${
          d?.meta
            ? `(${Object.entries(d.meta)
                .map(([k, x]) => `${k}: ${fmt(x)}`)
                .join(', ')})`
            : ''
        }`,
        pointer: join(join(ptr, 'directives'), i),
      })),
      pointer: join(ptr, 'directives'),
    })
  if (role === 'enum-value') return { type: [], flags: deprecationFlags(v, ptr), details, children: [] }

  const children: ChildRef[] = []
  if (role === 'field' && isObject(v.args))
    for (const a of keysOf(v.args))
      children.push({ key: `a:${a}`, label: a, prefix: 'arg', pointer: join(join(ptr, 'args'), a), value: v.args[a], role: 'argument' })
  const ref = role === 'member' ? v.$ref : namedRef(v)
  let through: Pointer | undefined
  let name: string | undefined
  if (typeof ref === 'string') {
    const r = ctx.resolve(ref)
    name = refName(ref)
    if (r) {
      through = r.pointer
      // nominal reference: the type's members are shown inline, read from the type declaration
      children.push(...memberChildren(r.value, r.pointer))
    }
  }
  const type =
    role === 'member' ? [{ text: name ?? '?', pointer: join(ptr, '$ref'), format: (x: unknown) => refName(String(x)) }] : usageParts(v, ptr)
  return { type, flags: deprecationFlags(v, ptr), details, children, through, refName: undefined }
}

export const graphapiDialect: SchemaDialect = { read, refOf: () => undefined }

const fieldEntry = (root: string, name: string, op: any, badge: string, token: string): EntryRef => ({
  id: `${root}:${name}`,
  kind: 'graphql-field',
  title: name,
  subtitle: usageParts(op, '')
    .map((p) => p.text)
    .join(''),
  badge: { text: badge, tone: 'method', token },
  deprecated: isObject(op?.deprecation),
  pointer: join(`/${root}`, name),
})

const outline = (doc: any): Outline => memoized(doc)

function buildOutline(doc: any): Outline {
  const entries = new Map<string, EntryRef>()
  const groups: Group[] = []
  for (const [root, label, badge, token] of ROOTS) {
    const ids: string[] = []
    for (const name of keysOf(doc[root])) {
      const e = fieldEntry(root, name, doc[root][name], badge, token)
      entries.set(e.id, e)
      ids.push(e.id)
    }
    if (ids.length) groups.push({ id: root, label, entries: ids, children: [] })
  }
  const typeGroups: Group[] = []
  for (const [kind, label, badge] of KINDS) {
    const ids: string[] = []
    const defs = doc.components?.[kind]
    for (const name of keysOf(defs)) {
      if (kind === 'directives' && BUILTIN_DIRECTIVES.has(name)) continue
      const id = `type:${kind}/${name}`
      entries.set(id, {
        id,
        kind: 'type',
        title: name,
        badge: { text: badge, tone: 'kind', token: kind },
        deprecated: isObject(defs[name]?.deprecation),
        pointer: join(join('/components', kind), name),
      })
      ids.push(id)
    }
    if (ids.length) typeGroups.push({ id: kind, label, entries: ids, children: [] })
  }
  // the schema itself: root type names, description, directives
  const custom =
    (doc.queryTypeName && doc.queryTypeName !== 'Query') ||
    (doc.mutationTypeName && doc.mutationTypeName !== 'Mutation') ||
    (doc.subscriptionTypeName && doc.subscriptionTypeName !== 'Subscription')
  if (custom || doc.description || (Array.isArray(doc.directives) && doc.directives.length)) {
    entries.set('schema', {
      id: 'schema',
      kind: 'document',
      title: 'Schema',
      badge: { text: 'SCHEMA', tone: 'kind', token: 'document' },
      pointer: '/description',
    })
    groups.unshift({ id: 'schema', label: 'Schema', entries: ['schema'], children: [] })
  }
  const count = (k: string) => keysOf(doc[k]).length
  return {
    title: 'GraphQL schema',
    description: doc.description,
    format: 'graphapi',
    specVersion: `GraphApi ${doc.graphapi}`,
    stats: [
      { label: 'Queries', value: count('queries') },
      { label: 'Mutations', value: count('mutations') },
      { label: 'Subscriptions', value: count('subscriptions') },
      { label: 'Types', value: KINDS.reduce((s, [k]) => s + keysOf(doc.components?.[k]).length, 0) },
    ],
    groupings: ['kind'],
    groups: { kind: [...groups, ...typeGroups] },
    entries,
  }
}

function entry(doc: any, id: string): EntryView | undefined {
  const e = outline(doc).entries.get(id)
  if (!e) return undefined
  if (e.kind === 'document')
    return {
      ref: e,
      header: { title: 'Schema' },
      sections: [
        {
          id: 'schema',
          title: 'Schema',
          kind: 'keyvalues',
          keyvalues: [
            ['query', 'queryTypeName'],
            ['mutation', 'mutationTypeName'],
            ['subscription', 'subscriptionTypeName'],
          ]
            .filter(([, k]) => doc[k!])
            .map(([key, k]) => ({ key: key!, value: String(doc[k!]), pointer: `/${k}` })),
        },
      ],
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
  if (e.kind === 'graphql-field') {
    const args = keysOf(v.args).map((a) => ({
      key: `a:${a}`,
      label: a,
      pointer: join(join(e.pointer, 'args'), a),
      value: v.args[a],
      role: 'argument',
    }))
    if (args.length) sections.push({ id: 'args', title: 'Arguments', kind: 'nodes', nodes: args, pointer: join(e.pointer, 'args') })
    sections.push({
      id: 'output',
      title: 'Returns',
      kind: 'nodes',
      nodes: [{ key: 'output', label: 'returns', pointer: e.pointer, value: v, role: 'output' }],
    })
  } else {
    const [, kind] = segments(e.pointer)
    const members = memberChildren(v, e.pointer)
    const title = kind === 'enums' ? 'Values' : kind === 'unions' ? 'Members' : 'Fields'
    if (Array.isArray(v.interfaces) && v.interfaces.length)
      sections.push({
        id: 'interfaces',
        title: 'Implements',
        kind: 'keyvalues',
        pointer: join(e.pointer, 'interfaces'),
        keyvalues: v.interfaces.map((r: any, i: number) => ({
          key: `#${i + 1}`,
          value: refName(String(r?.$ref)),
          pointer: join(join(e.pointer, 'interfaces'), i),
        })),
      })
    if (kind === 'directives') {
      sections.push({
        id: 'locations',
        title: 'Locations',
        kind: 'keyvalues',
        pointer: join(e.pointer, 'locations'),
        keyvalues: (v.locations ?? []).map((l: string, i: number) => ({
          key: `#${i + 1}`,
          value: l,
          pointer: join(join(e.pointer, 'locations'), i),
        })),
      })
      const args = keysOf(v.args).map((a) => ({
        key: `a:${a}`,
        label: a,
        pointer: join(join(e.pointer, 'args'), a),
        value: v.args[a],
        role: 'argument',
      }))
      if (args.length) sections.push({ id: 'args', title: 'Arguments', kind: 'nodes', nodes: args })
    }
    if (members.length)
      sections.push({
        id: 'members',
        title,
        kind: 'nodes',
        nodes: members,
        pointer: join(
          e.pointer,
          kind === 'enums' ? 'values' : kind === 'unions' ? 'oneOf' : kind === 'inputObjects' ? 'properties' : 'methods',
        ),
      })
    if (v.specifiedByURL)
      sections.push({
        id: 'spec',
        title: 'Specified by',
        kind: 'keyvalues',
        keyvalues: [{ key: 'url', value: v.specifiedByURL, pointer: join(e.pointer, 'specifiedByURL') }],
      })
  }
  return { ref: e, header: { title: e.title, path: e.kind === 'type' ? e.pointer.replace(/^\//, '#/') : e.subtitle }, sections }
}

function entryOf(pointer: Pointer): string[] {
  const s = segments(pointer)
  if (['description', 'directives', 'queryTypeName', 'mutationTypeName', 'subscriptionTypeName'].includes(s[0] ?? '')) return ['schema']
  if (ROOTS.some(([r]) => r === s[0]) && s[1] !== undefined) return [`${s[0]}:${s[1]}`]
  if (s[0] === 'components' && s[1] && s[2] !== undefined) return [`type:${s[1]}/${s[2]}`]
  return []
}

function identity(_arrayPtr: Pointer, item: unknown): string | undefined {
  if (!isObject(item)) return typeof item === 'string' ? item : undefined
  if (typeof item.$ref === 'string') return `${item.$ref}${item.meta ? JSON.stringify(item.meta) : ''}`
  return undefined
}

export const graphapi: FormatAdapter = {
  id: 'graphapi',
  label: 'GraphQL',
  detect: (doc) => isObject(doc) && doc.graphapi !== undefined,
  outline,
  entry,
  dialect: graphapiDialect,
  entryOf,
  identity,
  nameOnlyRefKeys: ['implementedBy', 'interfaces', 'directives'],
}

const memoized = memoOutline(buildOutline)
