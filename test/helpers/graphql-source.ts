// The SDL of a GraphQL entry, for the Source panel next to a documentation case: the definition as written (its
// description included) instead of the graphapi document the viewer reads.
//   root field  the field inside its root type (`type Query { products(...): [Product!]! }`)
//   type        the type, directive or scalar definition, followed by its `extend` definitions
//   schema      the schema definition (and its extensions); without one, the whole SDL
import { Kind, parse, type ASTNode, type DocumentNode } from 'graphql'
import type { EntryRef } from '../../src/core/types'

const DEF: Record<string, [string, string?]> = {
  objects: [Kind.OBJECT_TYPE_DEFINITION, Kind.OBJECT_TYPE_EXTENSION],
  interfaces: [Kind.INTERFACE_TYPE_DEFINITION, Kind.INTERFACE_TYPE_EXTENSION],
  unions: [Kind.UNION_TYPE_DEFINITION, Kind.UNION_TYPE_EXTENSION],
  enums: [Kind.ENUM_TYPE_DEFINITION, Kind.ENUM_TYPE_EXTENSION],
  inputObjects: [Kind.INPUT_OBJECT_TYPE_DEFINITION, Kind.INPUT_OBJECT_TYPE_EXTENSION],
  scalars: [Kind.SCALAR_TYPE_DEFINITION, Kind.SCALAR_TYPE_EXTENSION],
  directives: [Kind.DIRECTIVE_DEFINITION],
}
const ROOT: Record<string, 'query' | 'mutation' | 'subscription'> = {
  queries: 'query',
  mutations: 'mutation',
  subscriptions: 'subscription',
}

const cache = new Map<string, DocumentNode | null>()
const docOf = (sdl: string) => {
  if (!cache.has(sdl)) {
    try {
      cache.set(sdl, parse(sdl))
    } catch {
      cache.set(sdl, null)
    }
  }
  return cache.get(sdl)
}

const text = (sdl: string, n: ASTNode) => (n.loc ? sdl.slice(n.loc.start, n.loc.end) : '')

/** remove the indentation the lines after the first share (a field cut out of its type) */
function dedent(s: string, firstIndent: number): string {
  const lines = s.split('\n')
  const rest = lines.slice(1).filter((l) => l.trim())
  const ind = Math.min(firstIndent, ...rest.map((l) => l.match(/^\s*/)![0].length))
  return [lines[0], ...lines.slice(1).map((l) => l.slice(ind))].join('\n')
}

export function graphqlSource(sdl: string, e: EntryRef): string | undefined {
  const doc = docOf(sdl)
  if (!doc) return undefined
  const named = (n: any) => n.name?.value as string | undefined
  const parts = e.pointer.split('/').slice(1)
  if (e.kind === 'document' || parts[0] === 'description') {
    const own = doc.definitions.filter((d) => d.kind === Kind.SCHEMA_DEFINITION || d.kind === Kind.SCHEMA_EXTENSION)
    return own.length ? own.map((d) => text(sdl, d)).join('\n\n') : sdl.trimEnd()
  }
  if (ROOT[parts[0]!]) {
    // the root type's name: from the schema definition, else Query / Mutation / Subscription
    const op = ROOT[parts[0]!]!
    // the schema definition or an `extend schema` may name it
    const ops = doc.definitions.flatMap((d: any) =>
      d.kind === Kind.SCHEMA_DEFINITION || d.kind === Kind.SCHEMA_EXTENSION ? (d.operationTypes ?? []) : [],
    )
    const rootName = ops.find((t: any) => t.operation === op)?.type.name.value ?? op[0]!.toUpperCase() + op.slice(1)
    for (const d of doc.definitions as any[]) {
      if ((d.kind !== Kind.OBJECT_TYPE_DEFINITION && d.kind !== Kind.OBJECT_TYPE_EXTENSION) || named(d) !== rootName) continue
      const f = d.fields?.find((x: any) => x.name.value === parts[1])
      if (!f) continue
      const col = f.loc ? f.loc.start - sdl.lastIndexOf('\n', f.loc.start - 1) - 1 : 0
      const body = dedent(text(sdl, f), col)
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n')
      return `${d.kind === Kind.OBJECT_TYPE_EXTENSION ? 'extend ' : ''}type ${rootName} {\n${body}\n}`
    }
    return undefined
  }
  const kinds = DEF[parts[1] ?? '']
  if (parts[0] === 'components' && kinds) {
    const defs = doc.definitions.filter((d) => kinds.includes(d.kind) && named(d) === parts[2])
    return defs.length ? defs.map((d) => text(sdl, d)).join('\n\n') : undefined
  }
  return undefined
}
