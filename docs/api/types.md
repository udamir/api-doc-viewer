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

## ApiFile

A document of a workspace of several files ([Several files](/guide/files)).

```ts
interface ApiFile {
  id?: string        // a repository path works (no ':', '#', '?', whitespace, '..'); default: the path without directory and extension
  title?: string     // the name shown; default: the path's last segment
  path?: string      // where it sits: $refs between files resolve against it; default: url, else source.name
  source?: ApiInput  // the content, as one document is given
  url?: string       // shorthand for source: { url }
  format?: FormatId  // a file no format detects (shared definitions only, without `openapi:`)
}
```

## FilePairing

```ts
type FilePairing =
  | 'auto'                                       // by id, then path, then base name (the default)
  | 'path'                                       // by id, then path: no base-name guess
  | [before: string, after: string][]            // these pairs (file ids) first, the rest 'auto'
  | ((before: ApiFile[], after: ApiFile[]) => [string | undefined, string | undefined][])
```

How the files of two sets are paired. A file without a pair was added or removed as a whole; a pair whose id, path or title differ was renamed.

## FileInfo

A file of a workspace as the session has it (`session.info.files`, `session.file(id)`, `viewer.info().files`).

```ts
interface FileInfo {
  id: string                       // a comparison: the pair's id (the after file's, else the before file's)
  title: string
  path?: string
  role: 'api' | 'library'          // library: shared definitions only, read with the format of a file that uses it
  state: 'ready' | 'error'
  error?: { kind: string; message: string }
  format?: FormatId
  specVersion?: string
  version?: string | { before?: string; after?: string }   // the document's own info.version
  apiTitle?: string
  refs: string[]                   // ids of the files it references with $ref
  usedBy: string[]                 // ids of the files that reference it
  diff?: {                         // a comparison
    before?: { id: string; title: string; path?: string }
    after?: { id: string; title: string; path?: string }
    status: 'added' | 'removed' | 'renamed' | 'changed' | 'unchanged'
    summary?: DiffSummary          // the pair's own summary (entries by entry key)
  }
  convertMs?: number
}
```

## SearchQuery, DocHit

```ts
type SearchField = 'name' | 'type' | 'description' | 'value' | 'example' | 'other'
interface SearchQuery {
  text: string
  caseSensitive?: boolean   // default false
  wholeWord?: boolean       // the match starts and ends at a word boundary
  in?: SearchField[]        // default: every kind but 'other'
}
interface DocHit {
  entry: string             // a workspace: an entry key
  file?: string             // a workspace: the entry's file
  pointer: string           // the value's pointer in the document (a comparison: of the version `side` says)
  field: SearchField
  side?: 'before' | 'after' | 'both'
  change?: { action: 'add' | 'remove' | 'replace' | 'rename'; type: DiffType }
  snippet: string           // the text around the first match (up to 120 characters)
  ranges: [number, number][] // the matches in the snippet
  path: string              // where in the entry: 'responses › 200 › description'
  count: number             // matches in the text
}
```

See [session.search](/api/session#search).

## Entry keys and addresses

```ts
entryKey(file: string, entry: string): string                  // 'petstore:GET /pets'
parseEntryKey(key: string): { file?: string; entry: string }   // split at the first ':'
parseAddress(address: string, files?): { file?: string; pointer: string }  // 'petstore#/paths/~1pets/get'
```

In a workspace an entry is named by its file and its id (file ids hold no `:`), a pointer by its file and the pointer as a `$ref` writes it; a file's path or its last segment works where its id is expected (`common.yaml#/components/schemas/Pet`).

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
  file?: string        // a workspace: the entry's file (its id is then an entry key, 'petstore:GET /pets')
  details?: { key: string; value: string }[]   // a Protobuf file entry: syntax or edition, package, imports, options (its overview's head)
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
interface Problem { pointer: string; level: 'error' | 'warning'; message: string; ref?: RefProblem }
interface RefProblem {
  kind: 'missing' | 'outside' | 'remote' | 'unreadable' | 'limit'
  ref: string      // as written
  path: string     // the file it resolves to
  from: string     // the file that holds it
  side?: 'before' | 'after'
  reason?: string  // a reader's message
}
```

## FileSet, SetFile, FileReader

```ts
interface SetFile { path: string; text?: string; content?: string; error?: { kind: 'forbidden' | 'too-large' | 'unavailable'; message: string } }
interface FileSet { files: readonly SetFile[]; root?: string; roots?: readonly string[]; complete?: boolean }
interface WorkspaceLimits { maxFiles?: number; maxBytes?: number; maxDepth?: number }   // DEFAULT_LIMITS: 200, 10,000,000, 32
type FileContent = string | { text: string; name?: string; content?: string }
interface FileReadContext { side: 'doc' | 'before' | 'after'; from?: string; ref?: string; signal: AbortSignal }
type FileReader = (path: string, ctx: FileReadContext) => Promise<FileContent | null>
class FileReadError extends Error { kind: 'forbidden' | 'outside-scope' | 'remote' | 'too-large' | 'unavailable' }
interface SourceInfo { path: string; role: 'inline' | 'unused'; usedBy: string[]; side?: 'before' | 'after'; read?: boolean; error?: { kind: string; message: string } }
```

See [File sets](/guide/files#file-sets).

## Mode, Layout, Theme

```ts
type Mode = 'diff' | 'before' | 'after'
type Layout = 'side-by-side' | 'inline'
type Theme = 'light' | 'dark' | 'system'
```
