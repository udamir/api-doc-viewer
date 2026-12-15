# Session

```ts
function createSession(input?: SessionInput, options?: { worker?: boolean | 'auto' | (() => Worker) }): Session
function setWorkerFactory(factory: (() => Worker) | undefined): void
type SessionInput =
  | ApiInput
  | { before: ApiInput; after: ApiInput; labels?: [string, string] }
  | { files: ApiFile[] }
  | { before: ApiFile[]; after: ApiFile[]; labels?: [string, string]; pairs?: FilePairing }
  | { set: FileSet; read?: FileReader; limits?: WorkspaceLimits }
  | { before: FileSet; after: FileSet; labels?: [string, string]; pairs?: FilePairing; read?: { before?: FileReader; after?: FileReader }; limits?: WorkspaceLimits }
  | { entry: string; read: FileReader; limits?: WorkspaceLimits }
```

The headless part of the viewer: it parses and normalizes a document (or two, and compares them), builds the diff index and the outlines, and gives per entry a lines source streamed from its Web Worker (`worker: false`: the same work on the page, in short tasks; a function: the worker it makes; `'auto'`: the worker, and the page when it cannot start, see [Sandboxed frames](/guide/getting-started#sandboxed-frames-and-other-worker-rules)). `setWorkerFactory` sets the factory of every session made without its own. The shells ([`createViewer`](/api/), [`createEmbed`](/api/embed), [`<api-viewer>`](/api/element)) and the [components](/api/components) are fed by one; several of them can share one session — one worker, the document parsed once — and a page can use it to drive a [`LinesView`](/api/lines) directly.

```ts
import { createSession, LinesView } from 'api-doc-viewer'

const session = createSession({ before: { url: '/v1.yaml' }, after: { url: '/v2.yaml' } })
await session.whenReady()
new LinesView(el, session.lines('GET /pets', { mode: 'diff' }), { view: 'side-by-side' })
```

## Lifecycle

| State | Meaning |
| --- | --- |
| `empty` | made without an input |
| `loading` | a load runs (`loading` event); `info` still describes the last load |
| `ready` | loaded (`ready` event with the `SessionInfo`) |
| `error` | the last load failed (`error` event); `info` still describes the last load that succeeded |
| `destroyed` | `destroy()` was called: the worker is stopped, every source given out is closed |

`load(input)` loads (or reloads) and resolves with the `SessionInfo`; it rejects with a `SessionError` (`kind`: `parse`, `unsupported`, `compare`, `worker`, `input` for an input it cannot take, `too-large` over the `limits`, `missing` for an `entry` the reader does not have, `superseded` when a newer load replaced it, `destroyed`). Every load bumps `info.generation`; the lines sources of an older generation are closed when the new one is ready. A shell that made its own session destroys it with itself; a session given to a shell is the page's to destroy.

## Session

| Member | Meaning |
| --- | --- |
| `state`, `info` | the state; the last successful load: `{ format, diff, labels, summary?, convertMs?, hydrateMs?, generation }`; a workspace adds `files` ([`FileInfo`](/api/types#fileinfo)`[]`) and `formats`; a file set `sources` ([`SourceInfo`](/api/types#fileset-setfile-filereader)`[]`: the files read but not shown) and `complete` |
| `load(input): Promise<SessionInfo>` | load or reload |
| `input` | the input of the last successful load (kept after a failed reload, as `info` is); history mode saves it to put the document back |
| `whenReady(): Promise<SessionInfo>` | the current load (at once when ready) |
| `defaultMode(): Mode` | `'diff'` for a comparison, else `'after'` |
| `outline(mode?, file?)`, `entry(id, mode?)` | the outline of a mode's document (`diff`: the merged one) and its entries; a workspace: every file's entries by entry key, each file a group at the top of every grouping (one file: its own outline), or one `file`'s |
| `file(id): FileInfo \| undefined` | a workspace's file (a comparison: a pair, by its id) |
| `lines(entry, { mode?, part?, opened?, hooks? }): LinesSource` | an entry's lines, streamed (a schema's lines include its generated example line); `opened`: rows opened on demand, kept by the caller; `hooks`: `onGroups`, `onChunk`, `onDone`, `onError` |
| `entryInfo(entry, mode?)` | a document entry's parts and title, a Protobuf file's declarations |
| `usage(entry, mode?): Promise<EntryUsage>` | an entry's links, built in the worker on the first call (kept per load and mode): `{ entry, mode, sections, added, removed, ms }` — `sections` one `UsageSection` `{ link, items, added, removed }` per kind of link (`UsageLink`): an operation, webhook, rpc or root field has `'uses'` (every schema it reaches, once, at its first use); a schema, type or message has `'uses'` (the schemas it references directly), `'usedInOperations'` and `'usedInSchemas'` (what uses it directly); other entries none. Each `UsageItem` is `{ entry, place, section?, places?, change? }` (`section` an operation's group, `places` how often the link occurs, `change` `'added'` / `'removed'` in `diff` mode); `added` / `removed` count every section's marks; a workspace gives entry keys and follows references across files |
| `examples(entry, mode?, opened?): Promise<EntryExamples>` | the entry's examples; in `diff` mode both sides' documentation examples and their pairs (`added`, `removed`, `changed`, `unchanged`); `opened`: rows opened on demand, as the entry's lines source has them |
| `valueDiffs(pairs, options?): Promise<ValueDiff[]>` | example values compared in the worker (`{ before, after, media? }` each: one-line JSON or text): what changed inside each changed example, display detail never counted; the same as [`diffExampleValues`](/api/components#generating-examples) on the page. Needs no loaded document |
| `resolve(pointer, mode?): Promise<Resolution>` | what a JSON pointer addresses (see [embed](/api/embed#pointers)); a workspace: an address (`petstore#/paths/~1pets/get`, `petstore#` that file), the resolution says its `file` |
| `locate(entry, pointers, { mode?, opened? }): Promise<Located>` | the line of a document pointer in an entry's lines (a change's merged pointers, tried in order): `{ key?, part?, how, exact, open?, pointer? }` — `key` the line (`L12`; a document entry: in its part `part`), `how` `'exact'` (the pointer's own line), `'container'` (its closest container drawn), `'inside'` (the first line drawn inside it, such as an added schema's first field), `'reference'` (the line that uses the type it is in, for a type the entry only names) or `'entry'` (the entry's first line); `open`: the line is a part not laid out with the pointer inside — open that row (`LinesView.openPart`) and ask again with it in `opened`. Lines know every value they were built from, in a comparison and in documentation (`mode: 'after'` locates a pointer of the after version) |
| `search(query, { mode?, limit?, perEntry? }): DocSearch` | [search](#search) the whole document (a workspace: every file) in the worker |
| `changes(entries): Promise<Map<string, ChangeGroup[]>>` | a comparison: the change lists of entries (what the entry head lists), without building their lines; kept per load |
| `facts(mode?): Promise<Map<string, EntryFacts>>` | what the overview's table shows of each entry: `{ d?, more? }` — the description as plain text (up to 600 characters, `more` when it was longer); kept per load and mode |
| `on(event, cb): () => void` | `loading`, `ready`, `error`, `destroy`, `notice` (`{ kind: 'worker-fallback', message }`: the worker could not start, the page runs the requests) |
| `destroy()` | stop the worker and every source |

## Search

```ts
const s = session.search('petId')            // or { text, caseSensitive?, wholeWord?, in?: SearchField[] }
const { hits, total, entries, truncated, byField, more } = await s
s.cancel()                                    // a newer search cancels the one before: s rejects with SessionError 'cancelled'
```

The text of each entry's own definition is searched in the worker: names (fields, parameters, responses, operation ids), types (a `$ref` gives its target's name), descriptions (as read, markdown marks left out), values (enum, default, const) and examples; a property is found under the schema that has it and under every entry that uses that schema through a `$ref` (directly or through other definitions, in any file of a workspace; once per entry and place, a cycle walked once): such a hit has `via`, the definition's name, a `path` starting with it (`Pet › id`) and the `pointer` in the definition; a target no entry owns (an AsyncAPI channel, an OpenAPI component response) is with the entry that uses it. The kinds searched are `in` (default every kind but `other`, texts of no known kind): `name`, `type`, `description` (summaries, titles, deprecation reasons too), `value`, `example`, `extension` (the texts of `x-…` extensions). The result has `byField`, the matches per kind (exact, as `total`), and `more`, the entries whose hits were cut by `perEntry` or `limit` with how many were left out per kind. The sidebar's tabs group the kinds: `tabOfField(field)` is `'schema'` for `name`, `type` and `value`, else `'annotation'` (`SearchTab`: `'all' | 'title' | 'schema' | 'annotation'`). The matching is case-insensitive unless asked, accents folded when the query has none, the query one literal. The first search of a document builds its index (about 0.1 s for 6,000 operations), later ones from one to a few tens of milliseconds; it runs in slices beside the worker's other requests, so the lines of the entry being read keep coming.

Each `DocHit` has its `entry` (a workspace: an entry key, and its `file`), the `pointer` of the value, its `field` (`'name' | 'type' | 'description' | 'value' | 'example' | 'extension' | 'other'`), the `snippet` around the first match with the match `ranges` in it, a reader's `path` in the entry (`responses › 200 › description`) and `count`; in a comparison (`mode: 'diff'`, both versions) `side` (`'both'`: the same text in both versions, else `'before'` or `'after'`) and the `change` at the value or its closest container. `controller.revealHit(hit)` opens it at its line. `mode` (default the session's default mode) says which document is searched: `'diff'` both versions, `'before'` / `'after'` one. `limit` (default 2,000) and `perEntry` (default 50) bound the hits (`truncated`: some were left out); `total` and `entries` count every match (an entry's matches include those through its `$ref`s, so a schema's text counts once for the schema and once for each entry that uses it); `ms` is `{ index, query }`, the time to build the index (the first search) and to run the query.

## Several files

`load({ files })` loads several documents into one session, one workspace ([Several files](/guide/files)); `load({ before, after, pairs? })` with two lists compares two sets of files, pair by pair. In a workspace every method that takes an entry takes an **entry key**, `fileId:entryId` (`petstore:GET /pets`, `events:op:onPetCreated`; [`entryKey`, `parseEntryKey`](/api/types#entry-keys-and-addresses)), and a pointer can name its file as a `$ref` does: `petstore#/paths/~1pets/get`. A file that cannot be read, parsed or compared is that file's error (`file(id).state === 'error'`, its `error`); the load rejects only when every file failed (`kind: 'input'` for a list it cannot take: no files, an id given twice). One document and one comparison of two documents load exactly as before: entry ids, outlines and `info` unchanged.

`load({ set })` loads a [file set](/guide/files#file-sets): its roots shown, the files they reference inline (`info.sources`), contents reused by their `content` id; `load({ before: set, after: set })` compares two; `load({ entry, read })` opens one file of a split spec and reads what it references on demand ([Reading on demand](/guide/files#reading-on-demand)). A set the session cannot take rejects with `kind: 'input'` (a bad path, a file outside `root`, an unknown root) or `'too-large'` (more than `limits.maxFiles` files or `limits.maxBytes` characters); an entry the reader does not have rejects with `'missing'`. `info.complete` is `false` when the host said its listing was incomplete.
