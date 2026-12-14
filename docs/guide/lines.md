# Reading the lines

Every format is drawn with one vocabulary of lines:

- **Fields** — a name, a type phrase (`string <UUID>`, `array[Pet]`, `map<string, int32>`, `one of [Card | Bank]`), `required` / `optional`, badges for rules (`read only`, `deprecated`, `recursive`).
- **Details** under a field — description (Markdown, clamped with *Show more*), allowed values, ranges, lengths, patterns, defaults, examples.
- **Parts** of an operation — parameters by location, the request body, responses as tabs (or an inline list), headers, links, callbacks; AsyncAPI messages with headers, payload and bindings; GraphQL arguments and results; Protobuf requests and replies.
- **Choices** — `oneOf` / `anyOf` / GraphQL unions as switches: pick an option to see its fields.
- **Problems** — errors and warnings of the document on the line they are about.

## Opening and closing

Lines with children open and close with their chevron (keyboard: Enter or Space). **Expand all** / **Collapse all** (`e` / `E`) apply to the open entry or the stack.

Selecting text is not a click: dragging over a line, a bar, a response switch, Show more, a fold, a stacked entry's bar or a sidebar or overview row to select its text, or a double or triple click that selects a word or the line, leaves it open or closed as it was (a double click acts twice, so a toggle ends where it began). A plain click and the keyboard work as before.

Nothing is cut: a type that contains itself is marked `recursive`, a type already shown above says so, and a level deeper than the first eight is closed — each opens in place on click, laid out one more level, as often as the reader asks.

## Examples

Bodies, responses and messages show their examples; when a document has none, one is generated from the schema (Protobuf messages too) and marked *generated*. A body whose document gives an example in one of its media types gets no generated one for the others: the document's is its example. Where they go — beside or after each section, behind a tab, or in a sidebar; never in the lines — and how a comparison shows what changed inside them is in [Examples](/guide/examples).

The sidebar (the viewer's column, each open entry's column in a stack, the embed's panel, a lines view's own sidebar) shows the request's examples and one response's: when the lines show the responses one at a time (segments or a dropdown) it is the response the lines show; when the options list shows every response, it is the one last chosen on the switch, else the first (the sidebar has no selector of its own). Examples are titled by their section — `Request`, `200 OK` — and their name; the media type is named only when the body has several (`200 OK · application/xml`).

Every example value is **pretty-printed** (a block, a column, a tab's panel, the sidebar and the [examples block](/api/components#examples)): JSON indented and coloured (keys, strings, numbers, `true` / `false` / `null`), a text value (YAML, XML) as written, on as many lines as it has; no value scrolls inside its box: a block, a column and a tab's panel are as tall as their code (part of the document), and the sidebar scrolls as a whole. Each example has a **Copy** icon in its code's corner that copies the pretty value.

A parameter's or a schema's own example (`Example: dog`) stays on its field, among its details. An object or a list is pretty-printed there too, with its **JSON | YAML** toggle above it; a long or multi-line text is shown whole, on as many lines as it has.

## Links in descriptions

Descriptions are Markdown: CommonMark with GitHub's tables, strikethrough, task lists and bare URLs as links. Raw HTML shows as text, an image as a link to it, and a heading as a bold line.

**Schema links.** A schema, type or message named in a code span opens its entry:

- a name, `` `Pet` ``, when its own file declares exactly one entry of that name;
- a qualified name, `` `shop.v1.Order` `` (a Protobuf full name, or a name after its workspace file's prefix: `` `common.Pet` ``), in any file of the workspace;
- a ref, in a code span or as a link: `` `#/components/schemas/Pet` ``, `[Pet](#/components/schemas/Pet)`, `[Order](orders.yaml#/components/schemas/Order)`.

A name of another file links only in its qualified or ref form. A name that no entry or several entries have stays code: a link is never a guess. Plain words are never linked. `disableSchemaLinks` (`disable-schema-links` on the element) turns code spans off; ref links still open. In the viewer a click opens the entry (with hash routing, Ctrl or ⌘ opens it in a new tab); the embed reports it as `link` with `kind: 'type'`.

**Link rules.** The host turns text such as ticket ids into links:

```ts
createViewer(host, {
  links: {
    rules: [{ pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', href: 'https://tracker.example.com/issue/$0', title: 'Issue $0' }],
  },
})
```

`$0` is the match, `$1`–`$9` its groups (URL-encoded in `href`), `$$` a dollar sign. Rules apply in order, and a match that overlaps an earlier one is dropped. Text inside links, code and URLs is never matched, and a match never spans markup (`AV-**1**` holds no id). A link to another site opens in a new tab and shows an external icon. A rule whose `href` is not a safe link (`javascript:`, `data:`) leaves the text as it is. `setLinks` changes the rules later.

**Limits.** Rules are trusted configuration of the host page, never read from a document. At most 32 rules, a pattern of up to 500 characters, an `href` or `title` of up to 2,000. A text run over 100,000 characters is not matched, a description gets at most 1,000 rule links, and a rule that takes over 20 ms in one description is turned off. Each problem is reported once, as an `error` event (`av-error` on the element) with `kind: 'link-rule'`. A single match of a pathological pattern (catastrophic backtracking) cannot be interrupted, so keep patterns simple.

Overview rows, search results and tooltips show descriptions as text, without links.

## The preview scrollbar

Beside the lines, the default scrollbar is a preview of them: a miniature of every visible line (its tokens as small
blocks, changed lines coloured as in the lines), with a box over the part in view. A severity gutter on its left marks
each change in its severity's colour, so the breaking ones stand out at any length.

- **It zooms by itself.** A short entry is drawn large (up to 6 px per line) to fill the bar; a long one is fitted
  whole, every line aggregated into the bar's pixel rows (each row the most severe change of its lines), so you see
  where all the changes are and jump there with one click.
- **Zoom it yourself** (with `zoomControls: true`, or the element's `scroll-zoom-controls`; off by default). Hover the
  bar for **Auto**, **Fit**, **2px**, **−** and **+** (the label says the scale:
  `4.6px`, or `1:143` when many lines share a pixel row), use Ctrl, Alt or ⌘ with the wheel over it, or `+`, `−` and
  `0` on the focused bar. Zoomed in past the bar's height, the miniature scrolls itself and the box drags like a
  scrollbar thumb, as in VS Code.
- **Click, drag, wheel.** A click centres that line; dragging the box scrolls; the wheel over the bar scrolls the
  lines; the arrow keys, Page Up / Down and Home / End work on the focused bar.

The zoom, width and controls are options (`scroll: { mode: 'preview', zoom, width, zoomControls }`, the element's
`scroll-zoom`, `scroll-width` and `scroll-zoom-controls`) and page-wide [style](/guide/styling#viewer-style) parameters (`scrollZoom`,
`scrollWidth`); see [Scrolling and the scrollbar](/api/lines#scrolling-and-the-scrollbar).
