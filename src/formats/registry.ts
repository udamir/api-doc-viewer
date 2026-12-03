import { isObject } from '../core/pointer'
import type { FormatAdapter, FormatId } from '../core/types'

/**
 * Format registry: detection by document marker (same order as api-smart-diff) and one lazily imported chunk per
 * format, so a host that shows only OpenAPI never downloads the GraphQL or Protobuf adapters.
 */
const LOADERS: Record<FormatId, () => Promise<FormatAdapter>> = {
  openapi: () => import('./openapi').then((m) => m.openapi),
  asyncapi: () => import('./asyncapi').then((m) => m.asyncapi),
  graphapi: () => import('./graphapi').then((m) => m.graphapi),
  protoapi: () => import('./protoapi').then((m) => m.protoapi),
  jsonschema: () => import('./jsonschema').then((m) => m.jsonschema),
}

export const FORMAT_LABEL: Record<FormatId, string> = {
  openapi: 'OpenAPI',
  asyncapi: 'AsyncAPI',
  graphapi: 'GraphQL',
  protoapi: 'Protocol Buffers',
  jsonschema: 'JSON Schema',
}

/** a document the viewer recognises but does not read (Swagger 2.0): reported as an `unsupported` error */
export class UnsupportedDocumentError extends Error {
  override name = 'UnsupportedSpecError'
}

export function detectFormat(doc: unknown): FormatId {
  if (!isObject(doc)) return 'jsonschema'
  if (doc.protoapi !== undefined) return 'protoapi'
  if (doc.graphapi !== undefined) return 'graphapi'
  if (doc.asyncapi !== undefined) return 'asyncapi'
  if (doc.openapi !== undefined) return 'openapi'
  if (doc.swagger !== undefined) throw new UnsupportedDocumentError('Swagger 2.0 is not supported: convert it to OpenAPI 3 first')
  return 'jsonschema'
}

const cache = new Map<FormatId, Promise<FormatAdapter>>()

export function loadAdapter(id: FormatId): Promise<FormatAdapter> {
  let p = cache.get(id)
  if (!p) cache.set(id, (p = LOADERS[id]()))
  return p
}
