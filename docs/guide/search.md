# Search

The sidebar's search field finds entries by their names, and — from two characters on — searches the **content** of every entry: field and parameter names, types, descriptions, enum and default values, examples. In a workspace of [several files](/guide/files) it searches every file.

<LiveViewer example="openapi" mode="changes" height="560px" />

Type `pet` in the sidebar above: the entries whose names match are listed as before, and under each entry its matches — what kind of text (`name`, `type`, `desc`, `value`, `example`) and the text around the match, the match marked. Entries found only by their content join the list. A line under the field says how many matches there are. A click on a match opens its entry at the match's line (a closed parent, an option or a response not chosen opens first) and marks the text in the lines; **Enter** in the field opens the next match, **Shift + Enter** the previous one. `/` or Ctrl / ⌘ F puts the focus in the field.

What is searched is each entry's own definition: a schema's property is found once, under the schema, not under every operation that uses it (a `$ref` gives its target's name as a type match, so `Pet` finds every place that uses `Pet`). In a comparison both versions are searched: a text the same in both is one match, a text of one version only says `was` (the earlier version) or `now`. The change filters apply to the matches as they do to the entries (Changed only lists only the entries with changes).

The search runs in the worker: the first search of a document builds an index of its texts (about a tenth of a second for 6,000 operations), each later query takes a few milliseconds; typing cancels the search in flight, and the lines of the entry being read keep coming meanwhile.

## From code

```ts
const hits = await viewer.session.search('petId', { mode: 'diff' })
for (const h of hits.hits) console.log(h.entry, h.path, h.snippet)
await viewer.controller.revealHit(hits.hits[0], 'petId')
```

`session.search` ([API](/api/session#search)) takes a query (`{ text, caseSensitive?, wholeWord?, in? }`) and returns the hits with their entry, the value's pointer, a snippet and, in a comparison, the version and the change. `controller.revealHit` opens one at its line and marks the query; `controller.setHighlight(query)` marks a text in the lines drawn. `createSidebar(el, { content: false })` keeps the entries search only.
