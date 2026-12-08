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

Resolution is strict: a reference names exactly one path, resolved against the referencing file's `path`, and that path must be one of the files. Nothing is guessed: a `../` that climbs above the files' root is never re-rooted, and a file with the same name in another folder is not taken instead. A reference that cannot be followed stays a `$ref` and is an error on its line, with the reference as written, the path it resolves to and the file that holds it (`Problem.ref`: `missing`, `outside` the root, `remote` for a URL that is not one of the files, `unreadable` for a file that failed, and in a comparison the version it is in).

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

## Navigating

In a workspace an entry is named by an **entry key**, its file's id and its own id: `petstore:GET /pets`. `viewer.navigate({ entry: 'petstore:GET /pets' })` or `navigate({ file: 'petstore', entry: 'GET /pets' })` open it; `navigate({ file: 'petstore' })` opens the file's own **overview**, as a click on the file's row in the sidebar (or on its row in the overview's files table) does; the chevron only opens and closes the row. The file's overview is the overview of one document: its title, format and version, its status (added, removed, renamed, changed) and in a comparison its changes per type, then the table of that file's entries only, grouped as in the sidebar. Its first row is the file's document-level entry (OpenAPI and AsyncAPI Info, servers and tags; a GraphQL schema; a JSON Schema root; a `.proto` file, whose syntax or edition, package, imports and options the head lists, in a comparison with the values that changed): its changes are listed under it and counted in the file's totals, and a click on its name opens its lines, where `n` / `p` step through them. `state().file` says which file is open or whose overview is shown, and the address bar keeps it: `#file=petstore` (the overview), `#file=petstore&entry=GET%20%2Fpets`. The Overview row is the overview of every file.

A pointer names its file as a `$ref` does: `petstore#/paths/~1pets/get`. The [embed](/api/embed) takes such addresses (`petstore#` draws one file, `#` every file, each after a band with its name), and so does `session.resolve`.

## The custom element

```html
<api-viewer src="/specs/petstore.yaml /specs/events.yaml /specs/common.yaml"></api-viewer>
<api-viewer before="/v1/petstore.yaml /v1/common.yaml" after="/v2/petstore.yaml /v2/common.yaml"></api-viewer>
```

Several whitespace-separated URLs are several files.
