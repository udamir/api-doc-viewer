# Session

```ts
function createSession(input?: SessionInput, options?: { worker?: boolean }): Session
type SessionInput =
  | ApiInput
  | { before: ApiInput; after: ApiInput; labels?: [string, string] }
  | { files: ApiFile[] }
  | { before: ApiFile[]; after: ApiFile[]; labels?: [string, string]; pairs?: FilePairing }
```

The headless part of the viewer: it parses and normalizes a document (or two, and compares them), builds the diff index and the outlines, and gives per entry a lines source streamed from its Web Worker (`worker: false`: the same work on the page, in short tasks). The shells ([`createViewer`](/api/), [`createEmbed`](/api/embed), [`<api-viewer>`](/api/element)) and the [components](/api/components) are fed by one; several of them can share one session — one worker, the document parsed once — and a page can use it to drive a [`LinesView`](/api/lines) directly.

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

`load(input)` loads (or reloads) and resolves with the `SessionInfo`; it rejects with a `SessionError` (`kind`: `parse`, `unsupported`, `compare`, `worker`, `superseded` when a newer load replaced it, `destroyed`). Every load bumps `info.generation`; the lines sources of an older generation are closed when the new one is ready. A shell that made its own session destroys it with itself; a session given to a shell is the page's to destroy.

## Session

| Member | Meaning |
| --- | --- |
| `state`, `info` | the state; the last successful load: `{ format, diff, labels, summary?, convertMs?, hydrateMs?, generation }`; a workspace adds `files` ([`FileInfo`](/api/types#fileinfo)`[]`) and `formats` |
| `load(input): Promise<SessionInfo>` | load or reload |
| `whenReady(): Promise<SessionInfo>` | the current load (at once when ready) |
| `defaultMode(): Mode` | `'diff'` for a comparison, else `'after'` |
| `outline(mode?, file?)`, `entry(id, mode?)` | the outline of a mode's document (`diff`: the merged one) and its entries; a workspace: every file's entries by entry key, each file a group at the top of every grouping (one file: its own outline), or one `file`'s |
| `file(id): FileInfo \| undefined` | a workspace's file (a comparison: a pair, by its id) |
| `lines(entry, { mode?, part?, opened?, hooks? }): LinesSource` | an entry's lines, streamed; `opened`: rows opened on demand, kept by the caller; `hooks`: `onGroups`, `onChunk`, `onDone`, `onError` |
| `entryInfo(entry, mode?)` | a document entry's parts and title, a Protobuf file's declarations |
| `examples(entry, mode?, opened?): Promise<EntryExamples>` | the entry's examples; in `diff` mode both sides' documentation examples and their pairs (`added`, `removed`, `changed`, `unchanged`); `opened`: rows opened on demand, as the entry's lines source has them |
| `valueDiffs(pairs, options?): Promise<ValueDiff[]>` | example values compared in the worker (`{ before, after, media? }` each: one-line JSON or text): what changed inside each changed example, display detail never counted; the same as [`diffExampleValues`](/api/components#generating-examples) on the page. Needs no loaded document |
| `resolve(pointer, mode?): Promise<Resolution>` | what a JSON pointer addresses (see [embed](/api/embed#pointers)); a workspace: an address (`petstore#/paths/~1pets/get`, `petstore#` that file), the resolution says its `file` |
| `locate(entry, pointers, { mode?, opened? }): Promise<Located>` | the line of a document pointer in an entry's lines (a change's merged pointers, tried in order): `{ key?, part?, how, exact, open?, pointer? }` — `key` the line (`L12`; a document entry: in its part `part`), `how` `'exact'` (the pointer's own line), `'container'` (its closest container drawn), `'inside'` (the first line drawn inside it, such as an added schema's first field), `'reference'` (the line that uses the type it is in, for a type the entry only names) or `'entry'` (the entry's first line); `open`: the line is a part not laid out with the pointer inside — open that row (`LinesView.openPart`) and ask again with it in `opened`. Lines know every value they were built from, in a comparison and in documentation (`mode: 'after'` locates a pointer of the after version) |
| `changes(entries): Promise<Map<string, ChangeGroup[]>>` | a comparison: the change lists of entries (what the entry head lists), without building their lines; kept per load |
| `facts(mode?): Promise<Map<string, EntryFacts>>` | what the overview's table shows of each entry: `{ d?, more?, q? }` — the description as plain text (up to 600 characters, `more` when it was longer) and the query parameters (`[name, required][]`; GraphQL: the arguments, required when non-null without a default); kept per load and mode |
| `on(event, cb): () => void` | `loading`, `ready`, `error`, `destroy` |

## Several files

`load({ files })` loads several documents into one session, one workspace ([Several files](/guide/files)); `load({ before, after, pairs? })` with two lists compares two sets of files, pair by pair. In a workspace every method that takes an entry takes an **entry key**, `fileId:entryId` (`petstore:GET /pets`, `events:op:onPetCreated`; [`entryKey`, `parseEntryKey`](/api/types#entry-keys-and-addresses)), and a pointer can name its file as a `$ref` does: `petstore#/paths/~1pets/get`. A file that cannot be read, parsed or compared is that file's error (`file(id).state === 'error'`, its `error`); the load rejects only when every file failed (`kind: 'input'` for a list it cannot take: no files, an id given twice). One document and one comparison of two documents load exactly as before: entry ids, outlines and `info` unchanged.
| `destroy()` | stop the worker and every source |
