// Which entries the outline, the overview and the stack list.
import { total } from '../../core/diff-types'
import type { Counts, DiffType, EntrySummary } from '../../core/types'

/** the entries that remain when schemas are hidden: what a client calls, and the document and its files */
export const CALLABLE = new Set(['operation', 'webhook', 'async-operation', 'rpc', 'graphql-field', 'document', 'file'])

/** whether an entry of this kind is listed (`hideSchemas` keeps only what a client calls) */
export const listed = (kind: string | undefined, hideSchemas: boolean | undefined): boolean => !hideSchemas || CALLABLE.has(kind ?? '')

/** whether an entry counts as changed under the severity filters (a change list of its own counts too) */
export const changedUnder = (s: EntrySummary | undefined, filters: ReadonlySet<DiffType>): boolean =>
  !!s && s.status !== 'unchanged' && (s.status !== 'changed' || total(s.counts, filters) > 0 || s.changes.length > 0)

/** an entry's changes per type as its change list holds them: each change once (every usage when not known) */
export const distinctOf = (s: EntrySummary): Counts => s.distinct ?? s.counts
