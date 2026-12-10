// Which entries the outline, the overview and the stack list.
import type { Counts, EntrySummary } from '../../core/types'

/** the entries that remain when schemas are hidden: what a client calls, and the document and its files */
const CALLABLE = new Set(['operation', 'webhook', 'async-operation', 'rpc', 'graphql-field', 'document', 'file'])

/**
 * whether a format's schemas are hidden: as set (`showSchemas`, inverted here), else hidden. A JSON Schema's
 * definitions are its entries, not schemas around operations: never hidden.
 */
export const schemasHidden = (hideSchemas: boolean | undefined, format: string | undefined): boolean =>
  format !== 'jsonschema' && (hideSchemas ?? true)

/** whether an entry of this kind of a format is listed (hidden schemas: only what a client calls) */
export const listed = (kind: string | undefined, hideSchemas: boolean | undefined, format: string | undefined): boolean =>
  !schemasHidden(hideSchemas, format) || CALLABLE.has(kind ?? '')

/** an entry's changes per type as its change list holds them: each change once (every usage when not known) */
export const distinctOf = (s: EntrySummary): Counts => s.distinct ?? s.counts
