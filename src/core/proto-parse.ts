/**
 * Protobuf text inside another document (an AsyncAPI payload with `schemaFormat: application/vnd.google.protobuf`),
 * parsed when it is drawn. The parser (protoapi) is loaded on demand with `loadProtoParser`, before lines are built
 * for an entry that has such a payload; parsing is then synchronous and remembered per text. The document itself is
 * never changed: the source stays the `.proto` text.
 */
import type { FormatAdapter } from './types'
import { loadAdapter } from '../formats/registry'

type Build = (
  files: Record<string, string>,
  opts: { imports: 'user' },
) => { document?: unknown; issues: { code: string; message: string }[] }

let core: Build | undefined
let full: Build | undefined
/** the Protobuf format adapter, loaded with the parser: embedded bodies are drawn with it (its own lazy chunk) */
let adapter: FormatAdapter | undefined
const parsed = new Map<string, unknown>()

/** a `.proto` that imports files only the full bundle carries (well-known types, googleapis, protovalidate) */
const NEEDS_FULL = /^\s*import\s+(public\s+|weak\s+)?"(google|buf|validate)\//m
export const PROTO_FORMAT = /protobuf/i

/** load the parser a text needs (the core bundle, or the full one for imports of well-known types) */
export async function loadProtoParser(texts: string[] = []): Promise<void> {
  if (texts.some((t) => NEEDS_FULL.test(t))) {
    if (!full) full = (await import('protoapi')).buildFromProto as unknown as Build
  } else if (!core && !full) core = (await import('protoapi/core')).buildFromProto as unknown as Build
  adapter ??= await loadAdapter('protoapi')
}

/** the Protobuf adapter once `loadProtoParser` ran; undefined before (no embedded Protobuf to draw) */
export const protoAdapter = (): FormatAdapter | undefined => adapter

/** the protoapi document of a `.proto` text; undefined when the parser is not loaded or the text does not parse */
export function protoDocOf(text: string): unknown {
  if (parsed.has(text)) return parsed.get(text)
  const build = NEEDS_FULL.test(text) ? full : (core ?? full)
  if (!build) return undefined
  let doc: unknown
  try {
    const r = build({ 'payload.proto': text }, { imports: 'user' })
    doc = r.issues.some((i) => i.code === 'syntax') ? undefined : r.document
  } catch {
    doc = undefined
  }
  parsed.set(text, doc)
  return doc
}

/** the `.proto` texts of the Protobuf payloads in a value (a document or a slice of one) */
export function protoTexts(v: unknown): string[] {
  const out: string[] = []
  const seen = new Set<object>()
  const walk = (x: any, d: number) => {
    if (d > 40 || typeof x !== 'object' || x === null || seen.has(x)) return
    seen.add(x)
    if (Array.isArray(x)) {
      for (const y of x) walk(y, d + 1)
      return
    }
    if (typeof x.schemaFormat === 'string' && PROTO_FORMAT.test(x.schemaFormat)) {
      // 3.0: a Multi Format Schema Object { schemaFormat, schema }; 2.x: the message { schemaFormat, payload }
      const t = typeof x.schema === 'string' ? x.schema : typeof x.payload === 'string' ? x.payload : undefined
      if (t) out.push(t)
    }
    for (const k of Object.keys(x)) walk(x[k], d + 1)
  }
  walk(v, 0)
  return out
}
