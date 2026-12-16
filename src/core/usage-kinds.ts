// What the links of an entry are, by its kind (design 002 D-11): the worker's `usage` request and the page's Links tab
// read the same table, so the tab shows only where the request lists something.

import { LINKABLE } from './schema-index'

/** kinds that list the schemas they reach */
const USES = new Set(['operation', 'webhook', 'async-operation', 'graphql-field', 'rpc'])
/** kinds that list the entries that use them directly: the kinds a type name links to (#001's `LINKABLE`), and extensions */
const USED_BY = new Set([...LINKABLE, 'extensions'])

/** the links an entry of a kind lists: what it reaches (`uses`), what uses it (`usedBy`), or none */
export function usageDirection(kind: string): 'uses' | 'usedBy' | 'none' {
  return USES.has(kind) ? 'uses' : USED_BY.has(kind) ? 'usedBy' : 'none'
}
