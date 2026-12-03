# Types

## ApiInput

```ts
type ApiInput =
  | { text: string; name?: string; files?: Record<string, string> }
  | { document: unknown; files?: Record<string, string> }
  | { url: string }
  | { graphql: string }
  | { proto: Record<string, string> }
```

`files` holds files the document references by relative path (`.proto` schemas, `.md` descriptions). See [Inputs and formats](/guide/formats).

## DiffType

```ts
type DiffType = 'breaking' | 'risky' | 'non-breaking' | 'deprecated' | 'annotation' | 'unclassified'
```

`DIFF_TYPES` (exported) lists them in severity order, the order of a `Counts` tuple; `DIFF_LABEL[type]` is the label ("Breaking", "Non-breaking", …):

```ts
import { DIFF_LABEL, DIFF_TYPES } from 'api-doc-viewer'
const chips = DIFF_TYPES.map((t) => `${DIFF_LABEL[t]}: ${viewer.info()?.counts?.[t] ?? 0}`)
```

## FormatId

```ts
type FormatId = 'openapi' | 'asyncapi' | 'graphapi' | 'protoapi' | 'jsonschema'
```

## EntryRef

An entry of the outline: an operation, a schema, an rpc, a type, the document.

```ts
interface EntryRef {
  id: string           // stable id, also the route segment ('GET /pets', 'schema Pet')
  kind: string         // 'operation', 'webhook', 'schema', 'rpc', 'graphql-field', 'document', 'file', …
  title: string
  subtitle?: string
  badge?: Badge        // { text: 'GET', tone, token }
  deprecated?: boolean
  pointer: string      // where the entry is in the document
  shape?: SchemaShape  // a schema entry: 'object', 'array', 'enum', 'string', 'integer', 'oneOf', 'ref', …
  channel?: string     // an AsyncAPI operation: its channel's address (2.x: the channel's name)
}

type SchemaShape = 'object' | 'array' | 'enum' | 'string' | 'integer' | 'number' | 'boolean' | 'null'
  | 'oneOf' | 'anyOf' | 'allOf' | 'ref'   // an enum or a combination first, then a reference, then the type
```

## Outline, Group

```ts
interface Outline {
  title: string
  version?: string
  description?: string
  format: FormatId
  specVersion?: string
  stats: { label: string; value: number }[]
  groupings: string[]                // 'tag', 'kind', …
  groups: Record<string, Group[]>    // groups per grouping
  entries: Map<string, EntryRef>
}
interface Group { id: string; label: string; description?: string; entries: string[]; children: Group[] }
```

## EntrySummary, DiffSummary

```ts
interface EntrySummary {
  status: 'added' | 'removed' | 'renamed' | 'changed' | 'unchanged'
  counts: Counts      // per DiffType, in the order of DiffType; every usage of a change counted
  distinct?: Counts   // the same, each change once (what the entry's change list holds and the viewer shows)
  changes: number[]
}
```

## Problem

```ts
interface Problem { pointer: string; level: 'error' | 'warning'; message: string }
```

## Mode, Layout, Theme

```ts
type Mode = 'diff' | 'before' | 'after'
type Layout = 'side-by-side' | 'inline'
type Theme = 'light' | 'dark' | 'system'
```
