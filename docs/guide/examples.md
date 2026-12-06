# Examples

Request bodies, responses and message payloads show their examples; where a document has none, one is generated from
the schema and marked *generated*. The `examples` option says where they go, the same in documentation and in a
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
the lines; focus it and use ← / →, or set `examplesColumn`). Below 900 px of lines the column folds into a block after
the section.

Beside side-by-side changes, the example is a full-width block after the section's last line: its before half is under
the before column and its after half under the after column.

A section with several named examples has a small picker under the header (in a comparison the changed ones dotted,
and a renamed one reads `old → new`). A closed Body line hides its example with its fields; the response switch shows
the examples of the response shown.

## Tab

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="tab" layout="side-by-side" height="560px" />

Each Body / Payload line has a **Schema | Example** tab list (ARIA tabs: Tab to it, ← / → / Home / End to move).
Example shows the same block in place of the section's fields; Schema shows the fields. The choice is kept per kind of
section — request, response, message — so switching from 200 to 404 keeps it. `examplesTab: 'schema'` opens every
section on its schema (the default is `'example'`). In a comparison the Example tab carries a dot in the colour of what
changed in its examples: green only additions, red only removals, amber a change.

## Sidebar

<LiveViewer example="openapi-examples" mode="changes" pointer="#/paths/~1pets~1{petId}/get" examples="sidebar" layout="side-by-side" height="560px" />

One small **Examples** heading, then each example as a header row (`Request`, `200 OK · A dog`) and its code. In a
comparison a changed example has a **Before | After | Diff** control with a change dot on Diff; it opens on Diff.
Before and After show that version as written, pretty-printed. An unchanged example has no control; an added or removed
one says so; a renamed one reads `old → new`. The lines' response switch picks the response the sidebar shows (with the
options list, the sidebar has a selector of its own). Copy is an icon in the code's corner, on hover or focus.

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
  a lines view without a session compares on the page), and kept. Over 256 KB of text, 20,000 values or 10,000 rows per
  example it is not computed (the two values are shown whole, *not compared: too large*); a list too long to match by
  equality is matched by position (*matched by position*).

Examples are paired across versions by section, media type, name and position; a named example renamed with the same
value is *renamed*, and one written in one version and generated in the other is *now documented* / *now generated*.

`diffExampleValues(pair)` and `session.valueDiffs(pairs)` give the value diff to a host; see
[Components](/api/components#generating-examples).
