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
type SearchField = 'name' | 'type' | 'description' | 'value' | 'example' | 'extension' | 'other'
type SearchTab = 'all' | 'title' | 'schema' | 'annotation'
tabOfField(field: SearchField): 'schema' | 'annotation'   // 'schema' for name, type and value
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
  via?: string              // the text is in a definition the entry uses through a $ref: its name ('Pet');
                            // path then starts with it ('Pet › id') and pointer is in the definition
}
```

See [session.search](/api/session#search) (its options `{ mode?, limit?, perEntry? }` and its result `{ hits, total, entries, truncated, byField, more, ms }`).

## Entry keys and addresses

```ts
entryKey(file: string, entry: string): string                  // 'petstore:GET /pets'
parseEntryKey(key: string): { file?: string; entry: string }   // split at the first ':'
parseAddress(address: string, files?): { file?: string; pointer: string }  // 'petstore#/paths/~1pets/get'
```

In a workspace an entry is named by its file and its id (file ids hold no `:`), a pointer by its file and the pointer as a `$ref` writes it; `parseAddress` given the files also takes a file's path or its title where its id is expected (`common.yaml#/components/schemas/Pet`) and returns the id.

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
interface SetFile { path: string; title?: string; text?: string; content?: string; error?: { kind: 'forbidden' | 'too-large' | 'unavailable'; message: string } }
interface FileSet { files: readonly SetFile[]; root?: string; roots?: readonly string[]; complete?: boolean }
interface WorkspaceLimits { maxFiles?: number; maxBytes?: number; maxDepth?: number }   // DEFAULT_LIMITS: 200, 10,000,000, 32
type FileContent = string | { text: string; name?: string; content?: string }
interface FileReadContext { side: 'doc' | 'before' | 'after'; from?: string; ref?: string; signal: AbortSignal }
type FileReader = (path: string, ctx: FileReadContext) => Promise<FileContent | null>
class FileReadError extends Error { constructor(kind, message); kind: 'forbidden' | 'outside-scope' | 'remote' | 'too-large' | 'unavailable' }
interface SourceInfo { path: string; role: 'inline' | 'unused'; usedBy: string[]; side?: 'before' | 'after'; read?: boolean; error?: { kind: string; message: string } }
```

`DEFAULT_LIMITS` (exported) holds the defaults. Inputs: `{ set, read?, limits? }`, two sets `{ before, after, labels?, pairs?, read?: { before?, after? }, limits? }` and `{ entry, read, limits? }` (one file of a split spec). See [File sets](/guide/files#file-sets).

## Mode, Layout, Theme

```ts
type Mode = 'diff' | 'before' | 'after'
type Layout = 'side-by-side' | 'inline'
type Theme = 'light' | 'dark' | 'system'
```

## ViewerRoute, RouteAdapter

```ts
interface ViewerRoute { entry?: string; file?: string; mode?: Mode; history?: HistoryRoute }
interface RouteAdapter {
  read(): ViewerRoute                                        // the route each load starts at
  write(route: ViewerRoute, how: 'push' | 'replace'): void   // every move: 'push' when the entry, file or mode changed
  listen?(cb: (route: ViewerRoute) => void): () => void      // the router's back / forward moves; returns the unsubscribe
}
```

The viewer's `routing` option ([Routing](/guide/displays#routing)). `history` is [history mode](#history)'s route (the hash keys `history` and `historyFrom`), not the browser's back / forward history; an adapter that drops it keeps working, and only a reload in history mode then returns to the current version.

## History

The `history` option of the viewer, the embed, the controller and the element ([History](/guide/displays#history)).

```ts
interface HistoryProvider {
  list(ctx: HistoryListContext): Promise<HistoryPage | null>   // a target's versions, newest first, a page at a time; null: no history for it
  read(ctx: HistoryReadContext): Promise<HistoryContent>       // the whole document (or files) at a version
  pageSize?: number                                            // versions per page (default 30)
}
interface HistoryListContext { target: HistoryTarget; cursor?: string; limit: number; signal: AbortSignal }
interface HistoryReadContext { target: HistoryTarget; version: string; signal: AbortSignal }
interface HistoryTarget {
  kind: 'entry' | 'overview'
  entry?: { id: string; kind: string; title: string; pointer: string }   // kind 'entry': operation, schema, message, rpc, type…
  file?: string                                   // a workspace: the file's id (a file set: its path)
  address: string                                 // '#/paths/~1pets/get', 'specs/pets.yaml#/components/schemas/Pet'; the overview: '#' or 'file#'
}
interface HistoryPage { versions: HistoryVersion[]; next?: string }   // next: the cursor of the next page
interface HistoryVersion {
  id: string                                      // the host's id (commit sha, tag): what the route and read carry
  label: string                                   // what rows, pickers and the lines show
  date: string                                    // ISO 8601, shown as a medium date in the reader's locale
  author?: string
  message?: string
  current?: boolean                               // the version shown (one document), or a comparison's after
  before?: boolean                                // a comparison's before
}
type HistoryContent = ApiInput | ApiFile[] | FileSetInput
interface HistoryRoute { version?: string; from?: string }   // View: version; Diff: from (before) → version (after; none: the current one)
interface HistoryState extends HistoryRoute {
  mode: 'view' | 'diff'
  status: 'loading' | 'ready' | 'error'
  error?: { kind: string; message: string }
  changes: boolean                                // the document loaded is a comparison: the exit reads "Back to changes"
  absent?: boolean                                // the open entry is in neither version shown
}
```

The viewer aborts a request it no longer needs (`signal`) and ignores a late answer. A version marked `current` (or `before`) is never read: the viewer uses the side it has. A `read` should give the same kind of content as the document loaded (one document, a list of files, a file set); a Diff pairs two versions as the loaded comparison pairs its files. A minimal provider over a repository's API:

```ts
const cache = new Map<string, Promise<HistoryContent>>()
const history: HistoryProvider = {
  list: async ({ target, cursor, limit, signal }) => {
    const r = await fetch(`/repo/log?path=${encodeURIComponent(target.address)}&after=${cursor ?? ''}&n=${limit}`, { signal })
    return r.ok ? r.json() : null
  },
  read: ({ version }) => {
    if (!cache.has(version)) cache.set(version, fetch(`/repo/raw/${version}/openapi.yaml`).then(async (r) => ({ text: await r.text() })))
    return cache.get(version)!
  },
}
```

## EntryAction, EntryActionContext

```ts
interface EntryAction { id: string; label: string; icon?: 'link' | 'copy' | 'external' | 'more' }   // icon default 'more'
type EntryActions = readonly EntryAction[] | ((c: EntryActionContext) => readonly EntryAction[])
interface EntryActionContext {
  entry: EntryRef      // its id an entry key in a workspace
  file?: FileInfo      // a workspace: the entry's file
  mode: Mode
  pointer: string      // the entry's pointer in its file
  address: string      // '#/paths/~1orders/post'; a workspace: 'orders#/paths/~1orders/post'
}
type EntryActionEvent = EntryActionContext & { id: string; anchor: HTMLElement }   // the `action` event
```

## LinkContext, LinkOptions

```ts
interface LinkContext {
  href: string         // as written in the description ('../docs/auth.md', 'https://…'); '#' for a refused scheme;
                       // a schema link: its entry's route under hash routing ('#entry=…'), else '#'
  text: string
  entry?: string       // the entry whose description it is (an entry key in a workspace); none in an overview
  file?: string        // a workspace: that entry's file, or the file of the overview shown
  origin: 'text' | 'rule' | 'schema'   // written by the author, made by a link rule, or a schema link
  schema?: { entry: string; file?: string }   // a schema link: the entry it opens and its file
}
interface LinkOptions {
  target?: '_blank' | '_self'                              // external http(s) links (default '_blank'); relative links open in the page
  onClick?(c: LinkContext, e: MouseEvent): boolean         // true: the host handled the click
  rules?: LinkRule[]                                       // text such as ticket ids made into links, in order (default none)
  disableSchemaLinks?: boolean                             // code spans never link to schemas (explicit ref links still do)
}
interface LinkRule {
  pattern: string      // a RegExp source: '\\b[A-Z][A-Z0-9]+-\\d+\\b'
  flags?: string       // any of 'i', 'm', 's', 'u' ('g' and 'y' are ignored)
  href: string         // $0 the match, $1…$9 its groups (URL-encoded), $$ a dollar sign
  title?: string       // the tooltip, same substitutions (not encoded); default the href
}
```

## SessionNotice, WorkerFactory

```ts
interface SessionNotice { kind: 'worker-fallback'; message: string }   // the session's `notice` event
type WorkerFactory = () => Worker                                     // the `worker` option, setWorkerFactory
```
