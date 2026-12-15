# Several files

A viewer can show several documents at once — several OpenAPI files, an AsyncAPI one beside them, a Protobuf package, a GraphQL schema — as one **workspace**: each file is a group in the sidebar, in the stacked pane and in the overview, and `$ref`s from one file to another resolve. Two sets of files compare file by file.

```ts
import { createViewer } from 'api-doc-viewer'

createViewer(el, {
  files: [
    { url: '/specs/petstore.yaml' },
    { url: '/specs/events.yaml' },
    { url: '/specs/common.yaml' },
    { path: 'shop.proto', source: { proto: { 'shop.proto': protoText } } },
  ],
})
```

<LiveViewer example="multi" height="600px" />

## Files

Each file is an [`ApiFile`](/api/types#apifile): its content (`source`, any [input](/guide/formats) one document takes, or `url`), and optionally its `id`, the `title` shown and the `path` other files reference it by. The id defaults to the path without directory and extension (`specs/petstore.yaml` → `petstore`), the title to the path's last segment. A repository path is a valid id too (`specs/petstore.yaml`: entry keys `specs/petstore.yaml:GET /pets`, addresses `specs/petstore.yaml#/paths/~1pets/get`); an id never holds `:`, `#`, `?` or whitespace, a leading or trailing `/`, or an empty, `.` or `..` segment. Formats can be mixed freely; a Protobuf package with several `.proto` files is one file (`source: { proto: { … } }`).

A file that cannot be fetched, parsed or compared is shown with its message (a mark on its row in the sidebar, a row in the overview's files table); the other files work. With one file in the list the viewer looks exactly as it does for one document.

## References between files

A `$ref` to another file of the list (`common.yaml#/components/schemas/Pet`, resolved against the referencing file's `path`) is read in place: what an operation uses of a shared file is drawn in its lines as any schema of its own file is (named `common.Pet` there: the file id's last segment without its extension; two files with the same stem are told apart as `common`, `common-2` in the order of their ids), and a change in the shared file shows in every entry that uses it. The shared definitions are listed once, in their own file. A file that holds only definitions (`components:` without `openapi:`) is a **library**: it is read with the format of a file that uses it, listed after the API files, and its row says `LIB`; `format` on its `ApiFile` sets the format when nothing references it.

Resolution is strict: a reference names exactly one path, resolved against the referencing file's `path`, and that path must be one of the files. Nothing is guessed: a `../` that climbs above the files' root is never re-rooted, and a file with the same name in another folder is not taken instead. A reference that cannot be followed stays a `$ref` and is an error on its line, with the reference as written, the path it resolves to and the file that holds it (`Problem.ref`: `missing`, `outside` the root, `remote` for a URL that is not one of the files, `unreadable` for a file that failed or a reader could not read, `limit` past a workspace limit, and in a comparison the version it is in).

## Comparing two sets of files

```ts
createViewer(el, {
  compare: {
    before: [{ url: '/v1/petstore.yaml' }, { url: '/v1/notify.yaml' }, { url: '/v1/common.yaml' }],
    after: [{ url: '/v2/petstore.yaml' }, { url: '/v2/events.yaml' }, { url: '/v2/common.yaml' }],
    labels: ['v1', 'v2'],
    pairs: [['notify', 'events']],
  },
})
```

Files are paired by id, then by path, then by base name (`pairs: 'path'`: by id and path only, so `v1/orders.yaml` never pairs with `v2/orders.yaml`); `pairs` names pairs the names cannot tell (a renamed file), or is a function that pairs them itself. A file without a pair was **added** or **removed** as a whole: its entries are added or removed entries, classified as such (a removed operation is breaking). A pair whose names differ is **renamed** (its row shows the earlier name). Each file row and band shows its status, the most severe change of its entries and how many entries changed; Changed only hides the files with no changes.

The overview's totals count each change once: a change of a shared file counts in the row of every file that uses it, and once in the totals.

<LiveViewer example="multi" mode="changes" height="640px" />

## File sets

A host that reads a repository (a documentation portal, a code review tool) has every file of a folder at one version: paths, texts, and an id of each text (a git blob id). It gives them as a **file set**, the files by path, and the viewer works out which ones are specs:

```ts
createViewer(el, {
  set: {
    root: 'specs',
    files: [
      { path: 'specs/openapi.yaml', text: rootText, content: 'a1b2c3…' },
      { path: 'specs/paths/pets.yaml', text: petsText, content: 'd4e5f6…' },
      { path: 'specs/schemas/pet.yaml', text: petText, content: '789abc…' },
      { path: 'specs/README.md', text: readmeText, content: 'def012…' },
    ],
  },
})
```

- **Ids are paths.** A file's id is its `path` (`specs/openapi.yaml:GET /pets`, `specs/openapi.yaml#/paths/~1pets/get`), so links and routes are the repository's.
- **Names are the host's.** A file is shown under its `title` exactly as given, wherever the viewer names it (the sidebar, the overview's files table and its group rows, the stack's bands, search hits, a file's overview, a comparison's rows); without one, under its full `path` (`protos/v1/orders.proto`), so files of the same name in different folders stay apart.
- **Spec files are shown, the files they use are not.** A file with a format marker (`openapi:`, `asyncapi:`, a GraphQL schema, a `.proto` file, a JSON Schema with `$schema`) that no other such file references is a **root**: a group in the sidebar, a row in the files table. A file a root references (a paths file, a folder of schemas) is drawn **inline** where it is used: its definitions are listed in each root that uses them, its changes count in each root and once in the totals. A file of shared definitions that nothing references is shown as a library. `roots: [...]` names the roots instead. Other files (a `.md` description) are read only where a document references them.
- **Protobuf files are files of their own.** Each `.proto` file is built with its import path (its path under `root`, or under the first of `proto: { importRoots: [...] }` that holds it, as protoc's `-I`): its own declarations in full, and of the files it imports only what it uses. A `.proto` file that declares a service, or that no other one imports, is a root; an imported one is inline. An import that is not one of the set's files is read through the reader under each import root in turn (the well-known types and the common googleapis files are bundled, never read). A change in a shared import counts in each file that uses it and once in the totals, and a file whose build has the same contents on both sides is unchanged without a diff.
- **Strict and bounded.** Paths are validated (`..` segments and leading `/` are errors), every file must be under `root`, `roots` must be files of the set. A reference that leaves `root` is `outside` unless a reader reads it. Limits (`limits: { maxFiles, maxBytes, maxDepth }`, default `DEFAULT_LIMITS`: 200 files, 10,000,000 characters and 32 levels of references) reject a larger set with a `too-large` error; a root whose references nest deeper fails on its own.
- **Reused by content.** Equal `content` ids mean equal texts: the worker keeps parsed documents and bundles by content id across loads, the page sends each content to the worker once, and in a comparison a root whose files all have the same contents on both sides is unchanged without being diffed. Loading version B after A, or comparing A with B after viewing A, does again only what changed. A [history provider](/guide/displays#history) whose `read` returns file sets with content ids gets the same reuse when the reader switches versions: on a 200-file set a switch takes 7–37 ms with content ids and 1–2 s without.
- `complete: false` says the host's listing stopped early: the overview says the list may be incomplete. `session.info.sources` lists the files read but not shown (inline or unused, with their errors).

Two sets compare with `compare: { before: set, after: set, labels }` (or `setCompare({ before, after, labels })`); files pair by path (`pairs: 'path'` is the default for sets). In a comparison a side's `roots` may name a path that only the other side has: that side shows nothing for it, so a file added or removed as a whole is compared with an empty document (`roots: ['specs/orders.yaml']` on both sides shows one article's diff whether it was added, removed or changed); a root of neither side is an input error.

### Reading on demand

A reader reads a file by its repository path: `read(path, { side, from, ref, signal })` returns the text (or `{ text, content }`), `null` for no such file, or throws a `FileReadError` (`forbidden`, `outside-scope`, `remote`, `too-large`, `unavailable`) whose message is shown on the reference's line. With a set it reads the references that leave the set. Without a set it lets an embed show one operation of a large folder without loading the folder (the entry file and the files its references reach are read, the whole file's closure, not only what that operation uses):

```ts
import { createEmbed, FileReadError } from 'api-doc-viewer'

createEmbed(el, {
  entry: 'specs/openapi.yaml',
  pointer: '#/paths/~1pets/get',
  read: async (path, { signal }) => {
    const r = await fetch(`/raw/${path}`, { signal })
    if (r.status === 404) return null
    if (!r.ok) throw new FileReadError('unavailable', `${path}: HTTP ${r.status}`)
    return r.text()
  },
})
```

The entry is read first, then the files its references need, each path once, in the worker's order (in parallel where it can); a new load or `destroy()` aborts the reads in flight (`signal`). Paths are named as api-ref-bundler names documents: `.` and `..` resolved and `%` escapes decoded (a reference to `a%20b.yaml` reads `a b.yaml`); a path with `?`, `#`, `:` or `\` is not a repository path, so the reader is never asked for it and the reference is `unreadable`, with the path named. A file whose reference has a malformed `%` escape (`100%.yaml`) is an error naming it; a reference to that file is `unreadable`, and so is a file read on demand that has one. A file read on demand hoists its definitions under its stem as the listed files do, told apart from theirs (`common-2.Pet`), within its version in a comparison.

### Detecting API files without a session

`api-doc-viewer/detect` decides which files are API documents with the same rules, without a session, a worker or the DOM: plain ECMAScript that runs in Node (an index build in CI), in a browser and in a sandboxed host without Node APIs.

```ts
import { apiRoots, closureOf, describeFile } from 'api-doc-viewer/detect'

const facts = await Promise.all(files.map((f) => describeFile(f.path, f.text, { protoRoot: 'proto' })))
for (const root of apiRoots(facts)) {
  const f = facts.find((x) => x.path === root)!
  console.log(root, f.format, f.title, closureOf(root, facts)) // the files a set for this root needs
}
```

`describeFile(path, text, { protoRoot })` parses the file once and returns its `format` (`openapi`, `asyncapi`, `protoapi`, `graphapi`, or undefined for anything else, a JSON Schema or a `$schema` config included), `specVersion`, `title` (`info.title`; a `.proto` file's single service, else its package), `version`, `unsupported` (Swagger 2.0), `refs` (the files it references as repository paths: `$ref` targets, `.proto` imports under `protoRoot`, without the imports protoapi bundles), `standalone` (a `.proto` file that declares a service, a GraphQL file that builds a schema on its own) and parse `problems`. `apiRoots(facts)` is the rule a set uses without `roots`: OpenAPI and AsyncAPI documents no other API document references, `.proto` files that declare a service or that no other `.proto` file imports, GraphQL files that build alone. `closureOf(root, facts)` is the root and every path its references reach, read or not.

## Navigating

In a workspace an entry is named by an **entry key**, its file's id and its own id: `petstore:GET /pets`. `viewer.navigate({ entry: 'petstore:GET /pets' })` or `navigate({ file: 'petstore', entry: 'GET /pets' })` open it; `navigate({ file: 'petstore' })` opens the file's own **overview**, as a click on the file's row in the sidebar (or on its row in the overview's files table) does; the chevron only opens and closes the row. The file's overview is the overview of one document: its title, format and version, its status (added, removed, renamed, changed) and in a comparison its changes per type, then the table of that file's entries only, grouped as in the sidebar. Its first row is the file's document-level entry (OpenAPI and AsyncAPI Info, servers and tags; a GraphQL schema; a JSON Schema root; a `.proto` file, whose syntax or edition, package, imports and options the head lists, in a comparison with the values that changed): its changes are listed under it and counted in the file's totals, and a click on its name opens its lines, where `n` / `p` step through them. `state().file` says which file is open or whose overview is shown, and the address bar keeps it: `#file=petstore` (the overview), `#file=petstore&entry=GET%20%2Fpets`. The Overview row is the overview of every file.

A pointer names its file as a `$ref` does: `petstore#/paths/~1pets/get`. The [embed](/api/embed) takes such addresses (`petstore#` draws one file, `#` every file, each after a band with its name), and so does `session.resolve`.

## The custom element

```html
<api-viewer src="/specs/petstore.yaml /specs/events.yaml /specs/common.yaml"></api-viewer>
<api-viewer before="/v1/petstore.yaml /v1/common.yaml" after="/v2/petstore.yaml /v2/common.yaml"></api-viewer>
```

Several whitespace-separated URLs are several files.
