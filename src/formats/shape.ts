// The shape of a schema entry (OpenAPI and AsyncAPI component schemas, JSON Schema definitions): what the sidebar shows
// as its badge (OBJ, ARR, ENUM, STR…). Read where the outline is built (the worker), so the page never reads documents.
import { isObject } from '../core/pointer'
import type { SchemaShape } from '../core/types'

/** a schema's shape: an enum or a combination first, then a reference, then its type (object when nothing says) */
export function schemaShape(s: unknown): SchemaShape {
  if (!isObject(s)) return 'object'
  const v = s as Record<string, any>
  // an AsyncAPI Multi Format Schema Object: its `schema` is the schema
  if (typeof v.schemaFormat === 'string' && isObject(v.schema)) return schemaShape(v.schema)
  if (Array.isArray(v.enum)) return 'enum'
  if (v.const !== undefined) return 'enum'
  if (Array.isArray(v.oneOf)) return 'oneOf'
  if (Array.isArray(v.anyOf)) return 'anyOf'
  if (Array.isArray(v.allOf)) return 'allOf'
  if (typeof v.$ref === 'string') return 'ref'
  const t = Array.isArray(v.type) ? v.type.find((x: unknown) => x !== 'null') : v.type
  if (t === 'array' || v.items !== undefined) return 'array'
  if (t === 'string') return 'string'
  if (t === 'integer') return 'integer'
  if (t === 'number') return 'number'
  if (t === 'boolean') return 'boolean'
  if (t === 'null') return 'null'
  return 'object'
}
