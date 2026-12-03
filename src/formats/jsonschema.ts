import { get, isObject, join, keysOf, segments } from '../core/pointer'
import type { EntryRef, FormatAdapter, Outline, Pointer } from '../core/types'
import { jsonSchemaDialect } from './jsonschema-dialect'
import { memoOutline } from './memo'
import { schemaShape } from './shape'

const outline = (doc: any): Outline => memoized(doc)

function buildOutline(doc: any): Outline {
  const entries = new Map<string, EntryRef>()
  const root: EntryRef = {
    id: 'root',
    kind: 'schema',
    title: doc?.title ?? 'Root schema',
    badge: { text: 'ROOT', tone: 'kind', token: 'schema' },
    pointer: '',
    shape: schemaShape(doc),
  }
  entries.set(root.id, root)
  const defs: string[] = []
  for (const kw of ['$defs', 'definitions']) {
    for (const k of keysOf(doc?.[kw])) {
      const id = `${kw}:${k}`
      entries.set(id, {
        id,
        kind: 'schema',
        title: k,
        badge: { text: 'DEF', tone: 'kind', token: 'schema' },
        pointer: join(`/${kw}`, k),
        shape: schemaShape(doc[kw][k]),
      })
      defs.push(id)
    }
  }
  return {
    title: doc?.title ?? 'JSON Schema',
    description: doc?.description,
    format: 'jsonschema',
    specVersion: typeof doc?.$schema === 'string' ? doc.$schema : 'JSON Schema',
    stats: [{ label: 'Definitions', value: defs.length }],
    groupings: ['kind'],
    groups: {
      kind: [
        { id: 'root', label: 'Schema', entries: ['root'], children: [] },
        ...(defs.length ? [{ id: 'defs', label: 'Definitions', entries: defs, children: [] }] : []),
      ],
    },
    entries,
  }
}

export const jsonschema: FormatAdapter = {
  id: 'jsonschema',
  label: 'JSON Schema',
  detect: (doc) => isObject(doc) || typeof doc === 'boolean',
  outline,
  entry(doc, id) {
    const e = outline(doc).entries.get(id)
    if (!e) return undefined
    return {
      ref: e,
      header: { title: e.title, path: e.pointer ? e.pointer.replace(/^\//, '#/') : '#' },
      sections: [
        {
          id: 'schema',
          title: 'Schema',
          kind: 'nodes',
          nodes: [{ key: 'schema', label: e.title, pointer: e.pointer, value: get(doc, e.pointer), role: 'schema' }],
        },
      ],
    }
  },
  dialect: jsonSchemaDialect,
  entryOf(pointer: Pointer) {
    const s = segments(pointer)
    if ((s[0] === '$defs' || s[0] === 'definitions') && s[1] !== undefined) return [`${s[0]}:${s[1]}`]
    return ['root']
  },
  identity: (_p, item) => (typeof item === 'string' || typeof item === 'number' ? String(item) : undefined),
}

const memoized = memoOutline(buildOutline)
