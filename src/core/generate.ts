/**
 * Example generation, public: the values the lines draw as "generated" examples
 * (src/core/sample.ts), for a host that wants one without a viewer.
 */
import { get, isObject, refToPointer } from './pointer'
import { protoSampleOf, sampleOf } from './sample'

export interface GenerateExampleOptions {
  /** the document the schema's local `$ref`s point into (default: the schema itself) */
  document?: unknown
  /** keep read-only properties (a response) or write-only ones (a request); default both */
  direction?: 'request' | 'response'
  /** how deep objects and arrays nest (default 6) */
  maxDepth?: number
  /** values in the whole example at most (default 200) */
  maxValues?: number
}

/**
 * An example value for a JSON Schema (OpenAPI and AsyncAPI schemas too): what the schema gives (example, examples,
 * default, const, the first enum value), else a plausible value from its type and format; local `$ref`s are resolved
 * in `options.document`, cycles and depth stop the descent.
 */
export function generateExample(schema: unknown, options: GenerateExampleOptions = {}): unknown {
  const root = options.document ?? schema
  const resolve = (v: unknown): unknown => {
    let cur = v
    // a chain of references, at most a few links (a reference to a reference)
    for (let i = 0; i < 8 && isObject(cur) && typeof cur.$ref === 'string'; i++) {
      const p = refToPointer(cur.$ref)
      if (p === undefined) return cur
      const next = get(root, p)
      if (next === undefined) return cur
      cur = next
    }
    return cur
  }
  return sampleOf(schema, {
    resolve,
    ...(options.direction ? { direction: options.direction } : {}),
    ...(options.maxDepth !== undefined ? { maxDepth: options.maxDepth } : {}),
    ...(options.maxValues !== undefined ? { maxValues: options.maxValues } : {}),
  })
}

/**
 * An example of a Protobuf message in its JSON mapping, from a protoapi document (the normalized form of `.proto`
 * files): lowerCamelCase or json_name keys, 64-bit integers as strings, enums by their first value's name. A oneof
 * sets its first member; `options.oneofs` picks another one in the message itself (oneof name → field name).
 */
export function generateProtoExample(
  document: unknown,
  messagePointer: string,
  options: { maxDepth?: number; maxValues?: number; oneofs?: Readonly<Record<string, string>> } = {},
): unknown {
  const p = messagePointer.startsWith('#') ? messagePointer.slice(1) : messagePointer
  return protoSampleOf(document, p, options.maxDepth, options.maxValues, options.oneofs)
}
