# Search

The sidebar's search field finds entries by their names, and — from two characters on — searches the **content** of every entry: field and parameter names, types, descriptions, enum and default values, examples, extensions. It lists every match, in every file of a workspace of [several files](/guide/files) and in every kind of entry (operations, channels and messages, rpcs, types, schemas, the definitions of a library file), grouped by file and entry.

<LiveViewer example="openapi" mode="changes" height="560px" />

Type `pet` in the sidebar above: the entries whose names match are listed, and under each entry its matches — what kind of text (`name`, `type`, `desc`, `value`, `example`, `ext`) and the text around the match, the match marked. Entries found only by their content join the list; a document's own entry (its Info, a `.proto` file's imports and options) has its matches under the Overview row, or under its file's row in a workspace. A line under the field says how many matches there are in all. A click on a match opens its entry at the match's line (a closed parent, an option or a response not chosen opens first) and marks the text in the lines; **Enter** in the field opens the next match, **Shift + Enter** the previous one. `/` or Ctrl / ⌘ F puts the focus in the field.

## Tabs

While a query is typed, tabs under the field sort the matches, each with its count:

| Tab | Lists |
| --- | --- |
| **All** | everything below |
| **Title** | the entries whose names match: title, method and path, id, badge, signature (a click opens the entry) |
| **Schema** | the structure: names and types of fields, parameters, headers, properties and message fields, rpc request and response types; enum values, consts and defaults |
| **Annotation** | what explains it: descriptions and summaries, examples (keys and values), deprecation notes, extensions (`x-…`) |

A tab filters the matches already found (no new search) and stays while you type; ← → move between the tabs. Enter and Shift + Enter step through the matches of the tab shown (the Title tab: its entries). An entry with more matches than the list holds (50 per entry) ends with `N more`, which opens the entry; a tab with nothing says so (`No schema matches`).

What is searched is each entry's own definition: a schema's property is found once, under the schema, not under every operation that uses it (a `$ref` gives its target's name as a type match, so `Pet` finds every place that uses `Pet`). In a comparison both versions are searched: a text the same in both is one match, a text of one version only says `was` (the earlier version) or `now`. While a query is typed the change filters are left aside, so every match is listed (an entry without changes is grey); they apply again once the field is cleared.

The search runs in the worker: the first search of a document builds an index of its texts (about a tenth of a second for 6,000 operations), each later query takes a few milliseconds; typing cancels the search in flight, and the lines of the entry being read keep coming meanwhile.

## From code

```ts
const hits = await viewer.session.search('petId', { mode: 'diff' })
for (const h of hits.hits) console.log(h.entry, h.path, h.snippet)
await viewer.controller.revealHit(hits.hits[0], 'petId')
```

`session.search` ([API](/api/session#search)) takes a query (a string, or `{ text, caseSensitive?, wholeWord?, in? }`) and options (`{ mode?, limit?, perEntry? }`: the version searched, at most 2,000 hits, 50 per entry), and returns a search you can `cancel()`, which resolves with the hits with their entry, the value's pointer, the kind of text (`field`), a snippet and, in a comparison, the version and the change, with the matches per kind (`byField`) and the hits left out per entry (`more`); `tabOfField(field)` says which tab lists a kind. `controller.revealHit` opens one at its line and marks the query; `controller.setHighlight(query)` marks a text in the lines drawn. `createSidebar(el, { content: false })` keeps the entries search only.
