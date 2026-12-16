# Documentation and changes

## Two modes

A viewer shows either the **documentation** of one document (`source`, `setSource`) or the **changes** between two versions (`compare`, `setCompare`). In a comparison, `navigate({ mode: 'diff' | 'before' | 'after' })` switches between the changes and the documentation of each version; `viewer.info().modes` lists the modes with their labels for a host's switch (the `labels` of `compare` as the host gives them — commit ids, branch names — else `before` and `after`; the documents' own `info.version` is not a label), `viewer.state().mode` and the `state` event say which is shown.

## Severities

Changes are classified by [api-smart-diff](https://github.com/udamir/api-smart-diff):

| Severity | Meaning |
| --- | --- |
| breaking | an existing client can fail (a required field added to a request, a response field removed, a type narrowed) |
| risky | may break some clients (an enum value added to a response, a default changed) |
| non-breaking | safe for existing clients |
| deprecated | something was marked deprecated |
| annotation | descriptions, examples, titles |
| unclassified | a change the engine does not classify (opaque values) |

The overview shows the totals per severity and a table of the changed entries; each entry in the sidebar shows one mark (a dot in the colour of its worst change, or ADDED / REMOVED) and a closed folder a dot in the colour of the worst change inside; each changed line carries its severity in the gutter. `filters` (or `setFilters`) limits what counts and what the sidebar lists. The sidebar's filter button (beside its search field) opens the same setting as a dialog — the change types, plus Changed only (on at the start of a comparison) and the statuses (added, removed, changed), which narrow the sidebar and the overview's table — with each one's count; a status or change type the comparison does not have is not offered, and the overview's head, its table and the entry head show no counter for a type with no changes.

## Side by side or inline

```ts
createViewer(el, { compare, layout: 'inline' })
viewer.setLayout('side-by-side')
```

Side by side the lines have two columns, labelled with the versions (Before and After by default); `'inline'` (**Inline changes** in the demo's toolbar) draws one column, labelled Inline changes, each changed word marked in place. Documentation has one column and no label.

The same schema, side by side (the default):

<LiveViewer example="openapi" mode="changes" pointer="#/components/schemas/Pet" height="420px" />

and as inline changes:

<LiveViewer example="openapi" mode="changes" pointer="#/components/schemas/Pet" layout="inline" height="420px" />

A whole comparison with inline changes:

<LiveViewer example="asyncapi" mode="changes" layout="inline" height="560px" />

## Words that changed

Every line is computed for both versions and the two are compared word by word, so a change marks only what changed: `integer` → `string` on a type, `≤ 40` → `≤ 80` on a length, a value added to an allowed list. A renamed field, a moved parameter, a response status folded into a range (`422` → `4XX`) each read as one line.

## Colours of a change

A value replaced by another (a type, a bound, a format, a run of words) shows both in the changed colour (amber), the old one struck, and its line gets a light amber band; a value only added stays green, one only removed red. With the `changeMarks: 'added-removed'` option (`change-marks="added-removed"` on the element, `setChangeMarks` at run time) a replaced value shows old in red and new in green instead.

## Descriptions by words

A changed description shows only the words that changed, each run as one mark: removed words struck; a replaced run in the changed colour, a lone addition green, a lone removal red. Side by side, each column keeps its own text with its own marks; inline, one text holds both. Links, code spans, list items and lines of a code block are compared in place.

When the two texts share too little to read as an edit (a rewrite), they are shown whole: the old text struck in red, the new one in green. A long description keeps its Show more; the count beside it tells how many changes are below the fold. The **By words** button in the changes bar (pressed by default) switches every changed description to the whole old and new text and back; the `disableWordDiff` option (`disable-word-diff` on the element) starts with the whole texts, and `setWordDiff(on)` changes it at run time. It only applies to a comparison.

<LiveViewer example="word-diff" mode="changes" entry="pets:schema NewPet" hide-sidebar height="520px" />

## Navigating changes

`n` / `p` (or `viewer.nextChange(±1)`, or the ↑ ↓ buttons of the changes bar) step through the changes of the open entry, one change of its change list at a time and in the list's order (the position `3 / 13` counts the changes listed): each step shows the change's line as a click on the list does, opening what hides it. Changes that share a line (a field whose type and format changed) are each a step that highlights that line; a change drawn nowhere in the lines (an example shown in the examples column, a recursive type shown above) highlights the line that holds it. The **changes bar** above the entry's lines has the entry's status with the number of its changes (one badge, `CHANGED 4 ▸`, that opens and closes the change list, closed at the start) and a counter per change type — a click on a counter keeps that type only (in the change list, the outline and the scrollbar's marks; the same click again shows every type, Shift + click adds or removes one) — the side-by-side / inline switch, the position (`3 / 13`) and the change list, whose height you set with the handle under it (drag it or use the arrow keys; it is kept page-wide). Option `hideChangesBar: true` (`viewer.setChangesBar(false)`, the element's `hide-changes-bar`) leaves the bar out: the lines start right under the entry's title. The list groups the changes (one line for the same change at many usages, and its counts count each change once). Each change says where it is: its JSON path in the row's tooltip, in a workspace its address in the file that declares it (`common#/components/schemas/Pet/properties/tag`); with `changePath: 'inline'` (`viewer.setChangePath`) the path is also on the row, from the entry, in the changes bar and in the overview's change lists (`'none'`: nowhere); `c` on a row of the changes bar copies it (the viewer's `copyPath` event, `av-copy-path` on the element, says so too, for a frame without clipboard access). A click on a change of that list (or Enter on it) shows **that change's line**: what hides it opens (a closed parent, an option or a response not chosen, a type laid out above), it scrolls into the middle of the view and is highlighted, and `n` / `p` go on from it; a change seen at several usages goes to the next usage on each click. `viewer.revealChange(entry, change)` does the same from a host (a change of `session.changes(entries)`, or a merged document pointer). Unchanged fields fold behind "N fields unchanged"; **show unchanged** (option `showUnchanged`, `viewer.setShowUnchanged(show)`) opens the folds from the start. The change counts per type for filter chips are `viewer.info().counts`; `setFilters(types)` sets which types the outline, the overview and the entry head list.

## The overview

The overview (the sidebar's first row) has the document's head — its title, the version label of the mode shown (`before → after`, or one side's label; none for one document) and description (a Protobuf document: each file's syntax or edition, package, imports and options, in a comparison with the values that changed), its stats; in a comparison the totals per change type — and a table of the entries. The table has no row for the document level (OpenAPI and AsyncAPI Info, servers and tags, the GraphQL schema, the JSON Schema root, a Protobuf document's files): its facts are in the head, and in a comparison a **Document level** line under the totals names each such entry that changed with its number of changes; a click on it opens its lines (with `n` / `p`). The table lists the entries, grouped as the sidebar groups them (Tags, Paths or Flat, a folder per service…; Flat has no group rows) and under the sidebar's change filters: the name (a click opens the entry), the method or kind, the path with its `{parameters}` marked, the description as text (cut; the whole of it in the tooltip, and in a row of its own when the entry is opened), and in a comparison the entry's status or its counts per change type. The column headers stay at the top of the view while the table scrolls. A click on Name, Method, Path or (in a comparison) Changes sorts the entries of each group by that column — ascending, descending, then the sidebar's order again; Changes sorts from the most severe change; equal entries keep the sidebar's order (`aria-sort` says which). An entry opens (its ▸ button, a click on the row, → on the keyboard) to the changes it has, as the entry head lists them, with their severity, each change once (a change in a shared or recursive type reached through several usages is one row, and the counts count it once); a click on one opens the entry at that change's line. The table is a tree grid read by screen readers as one, and a virtual list: on a document of thousands of operations only the rows in view are drawn.

<LiveViewer example="openapi" mode="changes" height="560px" />
