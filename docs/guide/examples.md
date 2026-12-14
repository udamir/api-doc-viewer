# Examples

Request bodies, responses and message payloads show their examples; where a document has none, one is generated from
the schema and marked *generated* (in a comparison, each version's from its own schema, in every placement). The `examples` option says where they go, the same in documentation and in a
comparison:

| `examples` | Where | Default of |
| --- | --- | --- |
| `'sidebar'` | a column beside the lines: the request's examples and those of the response the lines show | the viewer |
| `'block'` | with each section: a column beside it, or a block after it | the embed, a lines view, a stack |
| `'tab'` | a **Schema \| Example** tab on each section's Body / Payload line | |

Set it on the viewer, the embed or the element (`examples="block"`), on a lines view (`LinesViewOptions.examples`), or
page-wide with the viewer style's `examples` (`writeStyle({ examples: 'tab' })`), which every component that does not set
its own follows. `'panel'`, the earlier name of `'sidebar'`, still works. Examples are no longer drawn in the lines: an
earlier `'inline'` is read as `'block'`.

The viewer opens with the sidebar: the lines stay as they are, one column holds every example of the entry, and a
comparison has room for Before | After | Diff. The embed opens with the block: an embed is one operation in a page,
usually without room for a second column, and the block keeps each example next to the fields it shows.

## Block

The embed of `GET /pets/{petId}` in the pet store with examples, inline changes:

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="block" layout="inline" height="560px" />

Beside documentation and inline changes, each section with examples (a request body, the response the lines show, an
AsyncAPI message's payload) gets a column on the right that starts at its Body line and is as tall as the section. A
section shorter than its example grows; a longer one keeps the example at the top of the view while the section passes
under it (it is pushed up by the section's end). An example taller than the view scrolls with the lines until its
end comes into view, then stays there (scrolling back up, until its top does), so all of it can be read. Drag the column's left edge to make it wider or narrower (25–60 % of
the lines, 40 % by default; focus it and use ← / →). The width is kept page-wide, in the viewer style's
`examplesColumn`, so every view on the page and the next visit open at it; a view's own `examplesColumn` option comes
first. Below 900 px of lines the column folds into a block after the section.

A block or column is laid out as an item of the examples sidebar: the **Examples** heading with the JSON | YAML toggle
on its right, the title row (its section's title, `Request` or `200 OK`, the name of its only example, and the
*generated* badge when it is made from the schema), the named examples' dropdown on a row of its own when the section
has several, then the code, all on one left edge, on a tinted surface rounded as the section bands; the code itself sits on the
lines' own background, inset from the card's edges (as in every placement). It shows the
response the lines show and has no response switch of its own.

Beside side-by-side changes, the example is a full-width block after the section's last line: its before half is under
the before column and its after half under the after column. The block is part of the document: it is as tall as its
code, never scrolls inside, and the lines' scrollbar and preview count it (the preview draws its rows as code rows).

A section with several named examples (an OpenAPI `examples` map, an AsyncAPI message's examples) has a dropdown of
their names under its title, the same control as the lines' dropdown switch: the name shown, how many more, and a list
of every name. In a comparison the changed ones carry a change dot (the shown one on the button, the others counted
beside it), and a renamed one reads `old → new`. Keyboard: Enter, Space or ↓ on the dropdown opens its list, ↑ / ↓ /
Home / End move in it, Enter chooses, Escape closes it. A closed Body line hides its example with its fields; the
response switch shows the examples of the response shown.

## JSON or YAML

Every example whose value is a JSON object or array has a small **JSON | YAML** toggle: on the right of the Examples
heading of a block or a column, on the control row under the heading (or the Examples | Links tabs) of the examples
sidebar, the stacked layout's examples columns and `createExamples` (one toggle for all their examples), at the end
of the title line of an Example tab's panel, and above a parameter's or a schema's object example in the
lines. YAML shows the same value as YAML: `key: value`, `- ` items (an item
that is an object starts on its dash line), indentation instead of braces. In a comparison it is the same value diff
drawn in YAML syntax — the rows, the add / remove / change marks, `old → new`, word marks and folds are those of the
JSON rows, not a diff of two YAML texts. Strings are plain where YAML cannot read them as anything else, else
double-quoted (`"2026-01-01"`, `"yes"`, `"a: b"`); a multiline string stays on its row, double-quoted with `\n`. Copy
copies the value in the format shown.

One parameter, `exampleFormat`, sets it for every placement (block, column, tab, sidebar,
`createExamples`, the viewer, the embed, `<api-viewer example-format="…">`, the viewer style):

| `exampleFormat` | Shows | Toggle |
| --- | --- | --- |
| `'json-yaml'` (default) | JSON until the reader picks YAML | yes |
| `'yaml-json'` | YAML until the reader picks JSON | yes |
| `'json'` | always JSON | no |
| `'yaml'` | always YAML | no |

It is taken from the component's option, else the viewer style's `exampleFormat`, else `'json-yaml'`. Where a toggle
shows, the reader's pick is page-wide and kept: it is the style's `exampleFormatPick`, so every toggle on the page
follows a click, the next visit opens on it, and it wins over where a toggle starts. It never overrides `'json'` or
`'yaml'`. A style stored by an earlier version kept the reader's pick as `exampleFormat: 'json' | 'yaml'`; it is read
as `exampleFormatPick` (the mode is stored under its own key since).

Examples that are not JSON have no toggle: text and XML, and an example of a YAML media type, which keeps its text as
written (its comments, anchors and key order are its own; a JSON view of it would lose them).

## Tab

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="tab" layout="side-by-side" height="560px" />

Each Body / Payload line has a **Schema | Example** tab list (ARIA tabs: Tab to it, ← / → / Home / End to move).
Example shows the same block in place of the section's fields; Schema shows the fields. The choice is kept per kind of
section — request, response, message — so switching from 200 to 404 keeps it. `examplesTab: 'schema'` opens every
section on its schema (the default is `'example'`; in a comparison a section whose examples are all made from the
schema opens on its schema, where its changes are). The Example panel, like a block, is part of the document: its whole
height, no scrolling inside. In a comparison the Example tab carries a dot in the colour of what changed in its
examples: green only additions, red only removals, amber a change.

## Sidebar

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="sidebar" layout="side-by-side" height="560px" />

One small **Examples** heading (or the Examples | Links tabs), then one control row for every example: a comparison's
**Before | After | Diff** on the left (when a changed example is shown; it opens on Diff, and the choice is kept for the
next entry) and the JSON | YAML toggle on the right (when an example has a JSON value). Then each example as:

1. its title row: the section's title (`Request`, `200 OK`, with the name of its only example: `200 OK · A dog`), the
   *generated* badge when it is made from the schema, and *added* or *removed* when it is on one side only;
2. the named examples' dropdown, on a row of its own (a section with several);
3. its code, on the lines' own background (`--lb-code-bg`, the main body's), in the light and the dark theme.

Before and After show that version as written, pretty-printed. Before | After | Diff does not change an unchanged, added or removed example; a renamed one reads
`old → new`. The sidebar has no response selector: it shows the examples of the response the lines show on their
switch (when the lines list every response, the one last chosen there, else the first). Copy is an icon in the code's
corner, on hover or focus. The examples fill the sidebar's height and its own scrollbar (shown on hover, no track)
scrolls them; code never scrolls inside. In the stacked pane each open entry has the same column beside its lines,
rounded as the section bands, with the titles of the examples of the section at the reading line in the accent colour.

The sidebar is 380 px wide; drag its inner (left) edge to make it wider or narrower (260–720 px; focus it and use ← /
→, a double click goes back to 380). The width is kept page-wide (the style's `examplesSidebar`): the view's own
sidebar, the viewer's examples column and the embed's panel all follow it.

## Schema examples

A schema entry has a generated example too: OpenAPI, AsyncAPI and JSON Schema schemas and Protobuf messages (a schema's own `example` first). It is made when the entry's lines are, in the worker, and costs about 0.02–0.07 ms per schema opened. It is marked *generated* and switches between JSON and YAML like the others. GraphQL types get none.

## Sizes at a glance

| What | Default | Range | Kept in the style as |
| --- | --- | --- | --- |
| the column beside a section | 40 % of the lines | 25–60 % | `examplesColumn` |
| the examples sidebar | 380 px | 260–720 px | `examplesSidebar` |
| JSON or YAML | a toggle, JSON | `'json'`, `'yaml'`, `'json-yaml'`, `'yaml-json'` | `exampleFormat` (the mode), `exampleFormatPick` (the reader's pick) |

## The value diff

A comparison shows what changed inside an example, not only that it changed:

- **The body follows the lines.** Inline changes draw the inline body: one column, a changed value as `old → new` on its
  row, added and removed members as `+` / `−` rows, a long string with its changed words marked and the old text on a
  *was* row under it, a moved array item as `↕ moved from [i]`. Side-by-side changes draw before | after a row per row,
  the side without a row hatched, a changed value tinted on both sides. The sidebar's Diff is always the inline body
  (the sidebar is narrow).
- **Unchanged runs fold** to three rows of context: `… 142 unchanged lines` (and where the next code is, `next:
  items[21]`); a click shows them. The lines' Show unchanged shows every row.
- **Matching.** Objects by key (key order is no change); arrays by an identity key (`id`, `key`, `name`, `code`,
  `uuid`; an item whose identity changed, its value or its type, is paired with the item most like it, so it shows as
  one changed item, not removed and added), else by their longest run of equal items, the items between paired by
  position (so an edited item shows its inner change); a value replaced by another type is a removed block and an added block. XML, YAML and text examples are
  compared line by line with word marks; a media type change compares the two as text without word marks; a change of
  whitespace or key order only says *formatting only*.
- **Never counted.** The comparison counts one *annotation* per changed example, as before: badges, totals, filters and
  previous / next change are the same whatever the option. With `'block'` and `'tab'`, previous / next stops at a
  section whose examples changed. An example made from the schema is never a change of its own (its value follows the
  schema, whose changes are counted): no marker, no dot, no stop; its value diff still shows what differs.
- **In the worker.** A value diff is computed when its example is drawn, in the session's worker (`session.valueDiffs`;
  a lines view without a session compares on the page), and kept. Over 256 KB of text, 20,000 values or 30,000 rows per
  example it is not computed (the two values are shown whole, *not compared: too large*); a list too long to match by
  equality is matched by position (*matched by position*).

Examples are paired across versions by section, media type, name and position; a named example renamed with the same
value is *renamed*, and one written in one version and generated in the other is *now documented* / *now generated*.

`diffExampleValues(pair)` and `session.valueDiffs(pairs)` give the value diff to a host; see
[Components](/api/components#generating-examples).
