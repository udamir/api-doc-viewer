# Examples

Request bodies, responses and message payloads show their examples; where a document has none, one is generated from
the schema and marked *generated* (in a comparison, each version's from its own schema, in every placement). The `examples` option says where they go, the same in documentation and in a
comparison:

| `examples` | Where | Default of |
| --- | --- | --- |
| `'sidebar'` | a column beside the lines: the request's examples and those of the response the lines show | the viewer |
| `'block'` | with each section: a column beside it, or a block after it | the embed |
| `'tab'` | a **Schema \| Example** tab on each section's Body / Payload line | |
| `'inline'` | in the lines, as lines (one line each, Show pretty to indent it) | a lines view, a stack |

Set it on the viewer, the embed or the element (`examples="block"`), on a lines view (`LinesViewOptions.examples`), or
page-wide with the viewer style's `examples` (`writeStyle({ examples: 'tab' })`), which every component that does not set
its own follows. `'panel'`, the earlier name of `'sidebar'`, still works.

The viewer opens with the sidebar: the lines stay as they are, one column holds every example of the entry, and a
comparison has room for Before | After | Diff. The embed opens with the block: an embed is one operation in a page,
usually without room for a second column, and the block keeps each example next to the fields it shows.

## Block

The embed of `GET /pets/{petId}` in the pet store with examples, inline changes:

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="block" layout="inline" height="560px" />

Beside documentation and inline changes, each section with examples (a request body, the response the lines show, an
AsyncAPI message's payload) gets a column on the right that starts at its Body line and is as tall as the section. A
section shorter than its example grows; a longer one keeps the example at the top of the view while the section passes
under it (it is pushed up by the section's end). Drag the column's left edge to make it wider or narrower (25–60 % of
the lines, 40 % by default; focus it and use ← / →). The width is kept page-wide, in the viewer style's
`examplesColumn`, so every view on the page and the next visit open at it; a view's own `examplesColumn` option comes
first. Below 900 px of lines the column folds into a block after the section.

A block or column looks like the examples sidebar: the **Examples** heading with the JSON | YAML toggle on its right,
then the example's title line (its section's title, `Request` or `200 OK`, and the name of its only example) and its
code, all on one left edge, on a tinted surface rounded as the section bands. It shows the response the lines show and
has no response switch of its own.

Beside side-by-side changes, the example is a full-width block after the section's last line: its before half is under
the before column and its after half under the after column. The block is as tall as its code up to 480 px; taller
code scrolls inside the block. A handle on its bottom edge sets that height (drag it, or focus it and use ↑ / ↓,
Shift for bigger steps, Home / End; a double click goes back to *auto*), from 120 px up, for every block and Example
tab panel on the page (the style's `examplesHeight`). A wheel gesture over code that can scroll scrolls the code; once
it is at its top or bottom, the next gesture scrolls the lines (as the stacked entries' examples column does).

A section with several named examples (an OpenAPI `examples` map, an AsyncAPI message's examples) has a segmented
picker in its title line, the same control as the lines' response switch: a segment per name; the names that do not
fit go behind **+N more**, which opens a list of them (fitted again when the width changes). In a comparison the
changed ones carry a change dot (on *+N more* too, with how many), and a renamed one reads `old → new`. Keyboard: ← /
→ / Home / End move over the segments and *+N more* and show the example reached; Enter, Space or ↓ on *+N more* opens
the list, ↑ / ↓ move in it, Enter chooses, Escape closes it. A closed Body line hides its example with its fields; the
response switch shows the examples of the response shown.

## JSON or YAML

Every example whose value is a JSON object or array has a small **JSON | YAML** toggle: on the right of the Examples
heading of a block, a column, the examples sidebar and `createExamples` (one toggle for all their examples), at the end
of the title line of an Example tab's panel, and beside an example's Collapse in the lines (`examples: 'inline'`) once
its value is open. YAML shows the same value as YAML: `key: value`, `- ` items (an item
that is an object starts on its dash line), indentation instead of braces. In a comparison it is the same value diff
drawn in YAML syntax — the rows, the add / remove / change marks, `old → new`, word marks and folds are those of the
JSON rows, not a diff of two YAML texts. Strings are plain where YAML cannot read them as anything else, else
double-quoted (`"2026-01-01"`, `"yes"`, `"a: b"`); a multiline string stays on its row, double-quoted with `\n`. Copy
copies the value in the format shown.

One parameter, `exampleFormat`, sets it for every placement (in the lines, block, column, tab, sidebar,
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
section on its schema (the default is `'example'`). In a comparison the Example tab carries a dot in the colour of what
changed in its examples: green only additions, red only removals, amber a change.

## Sidebar

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="sidebar" layout="side-by-side" height="560px" />

One small **Examples** heading, then each example as a header row (`Request`, `200 OK · A dog`) and its code; a
section with several named examples is one item with the picker on its title line, after the title. In a
comparison a changed example has a **Before | After | Diff** control with a change dot on Diff; it opens on Diff.
Before and After show that version as written, pretty-printed. An unchanged example has no control; an added or removed
one says so; a renamed one reads `old → new`. The lines' response switch picks the response the sidebar shows (with the
options list, the sidebar has a selector of its own). Copy is an icon in the code's corner, on hover or focus. In the
stacked pane each open entry has the same column beside its lines, rounded as the section bands, with the examples of
the section at the reading line marked.

The sidebar is 380 px wide; drag its inner (left) edge to make it wider or narrower (260–720 px; focus it and use ← /
→, a double click goes back to 380). The width is kept page-wide (the style's `examplesSidebar`): the view's own
sidebar, the viewer's examples column and the embed's panel all follow it.

## Sizes at a glance

| What | Default | Range | Kept in the style as |
| --- | --- | --- | --- |
| the column beside a section | 40 % of the lines | 25–60 % | `examplesColumn` |
| a block after a section, an Example tab's panel | *auto*: its code, up to 480 px | 120–2000 px | `examplesHeight` (unset: auto) |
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
  `uuid`), else by their longest run of equal items, the items between paired by position (so an edited item shows its
  inner change); a value replaced by another type is a removed block and an added block. XML, YAML and text examples are
  compared line by line with word marks; a media type change compares the two as text without word marks; a change of
  whitespace or key order only says *formatting only*.
- **Never counted.** The comparison counts one *annotation* per changed example, as before: badges, totals, filters and
  previous / next change are the same whatever the option. With `'block'` and `'tab'`, previous / next stops at a
  section whose examples changed.
- **In the worker.** A value diff is computed when its example is drawn, in the session's worker (`session.valueDiffs`;
  a lines view without a session compares on the page), and kept. Over 256 KB of text, 20,000 values or 30,000 rows per
  example it is not computed (the two values are shown whole, *not compared: too large*); a list too long to match by
  equality is matched by position (*matched by position*).

Examples are paired across versions by section, media type, name and position; a named example renamed with the same
value is *renamed*, and one written in one version and generated in the other is *now documented* / *now generated*.

`diffExampleValues(pair)` and `session.valueDiffs(pairs)` give the value diff to a host; see
[Components](/api/components#generating-examples).
