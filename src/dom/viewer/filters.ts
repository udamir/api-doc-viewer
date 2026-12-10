// Which entries the outline, the overview and the stack list.
import type { Counts, EntrySummary } from '../../core/types'

/** the entries that remain when schemas are hidden: what a client calls, and the document and its files */
const CALLABLE = new Set(['operation', 'webhook', 'async-operation', 'rpc', 'graphql-field', 'document', 'file'])

/** the formats whose schemas are hidden when `showSchemas` is unset; Protobuf lists its messages by default */
const HIDDEN_BY_DEFAULT = new Set(['openapi', 'asyncapi', 'graphapi'])

/**
 * whether a format's schemas are hidden: as set (`showSchemas`, inverted here), else the format's default (hidden for
 * OpenAPI, AsyncAPI and GraphQL, listed for Protobuf). A JSON Schema's definitions are its entries, not schemas around
 * operations: never hidden.
 */
export const schemasHidden = (hideSchemas: boolean | undefined, format: string | undefined): boolean =>
  format !== 'jsonschema' && (hideSchemas ?? (format === undefined || HIDDEN_BY_DEFAULT.has(format)))

/** whether an entry of this kind of a format is listed (hidden schemas: only what a client calls) */
export const listed = (kind: string | undefined, hideSchemas: boolean | undefined, format: string | undefined): boolean =>
  !schemasHidden(hideSchemas, format) || CALLABLE.has(kind ?? '')

/** an entry's changes per type as its change list holds them: each change once (every usage when not known) */
export const distinctOf = (s: EntrySummary): Counts => s.distinct ?? s.counts
