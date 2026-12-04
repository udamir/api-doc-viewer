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

Bodies, responses and messages show their examples; when a document has none, one is generated from the schema (Protobuf messages too) and marked *generated*. A body whose document gives an example in one of its media types gets no generated one for the others: the document's is its example. The style option `examples: 'panel'` moves them beside the lines in the documentation.

The examples panel (the viewer's column, each open entry's column in a stack, the embed's panel, a lines view's own panel) is in two sections, **Request** and **Responses** (and **Messages** for AsyncAPI). The Responses section shows one response's examples: when the lines show the responses one at a time (segments or a dropdown) it is the response the lines show, and picking a status code in the panel picks it in the lines too; when the options list shows every response, the panel has its own selector of the responses that have examples (`200`, `400`, …). Examples are titled by their section — `Request`, `200 OK` — with the *generated* badge after the title; the media type is named only when the body has several (`200 OK · application/xml`). A comparison keeps its examples in the lines, one block per section.

In the examples panel and columns (the viewer's column, each open entry's column in a stack, the embed's panel, a lines view's own panel and the [examples block](/api/components#examples)) every value is always **pretty-printed**: JSON indented and coloured (keys, strings, numbers, `true` / `false` / `null`), a text value (YAML, XML) as written, on as many lines as it has; a very long value scrolls inside its box. There is no one-line state there, and each value has a **Copy** button that copies the pretty value.

In the lines (`examples: 'inline'`: bodies, responses, messages, a parameter's or a schema's example; and a comparison's examples) every example starts **collapsed**: one line, the value as written (an object or a list as one-line JSON), cut with an ellipsis where the room ends, so an example takes one line among the fields like any other. **Show pretty** beside it draws the value indented and coloured; a very long value scrolls inside its box, so a line never grows taller than about a screen. **Collapse** goes back to one line. A text value that has more than one line or is long collapses the same way and opens as written; a short value has no action. In a comparison the collapsed row shows the one-line before and after values with the example's status, and Show pretty opens both sides of the row at once.

Each example in the lines keeps its own state while you read: it survives scrolling it out of view and back, a style change and the lines being drawn again (a new document starts collapsed again). The action is a button (`aria-expanded`, `aria-controls` naming the value), reachable with Tab and switched with Enter or Space; the focus stays on it. Opening or closing an example keeps its line where it is on the screen (the lines below it move), and the scrollbar's preview follows. **Expand all** opens lines, not example bodies: it leaves each example as it is. To start every example in the lines pretty, set the style's `examplesExpanded` (the demo's Style menu: **Pretty inline examples**; Storybook's toolbar: **Example values**); each example still has its own Collapse.

## The preview scrollbar

Beside the lines, the default scrollbar is a preview of them: a miniature of every visible line (its tokens as small
blocks, changed lines coloured as in the lines), with a box over the part in view. A severity gutter on its left marks
each change in its severity's colour, so the breaking ones stand out at any length.

- **It zooms by itself.** A short entry is drawn large (up to 6 px per line) to fill the bar; a long one is fitted
  whole, every line aggregated into the bar's pixel rows (each row the most severe change of its lines), so you see
  where all the changes are and jump there with one click.
- **Zoom it yourself.** Hover the bar for **Auto**, **Fit**, **2px**, **−** and **+** (the label says the scale:
  `4.6px`, or `1:143` when many lines share a pixel row), use Ctrl, Alt or ⌘ with the wheel over it, or `+`, `−` and
  `0` on the focused bar. Zoomed in past the bar's height, the miniature scrolls itself and the box drags like a
  scrollbar thumb, as in VS Code.
- **Click, drag, wheel.** A click centres that line; dragging the box scrolls; the wheel over the bar scrolls the
  lines; the arrow keys, Page Up / Down and Home / End work on the focused bar.

The zoom, width and controls are options (`scroll: { mode: 'preview', zoom, width, zoomControls }`, the element's
`scroll-zoom` and `scroll-width`) and page-wide [style](/guide/styling#viewer-style) parameters (`scrollZoom`,
`scrollWidth`); see [Scrolling and the scrollbar](/api/lines#scrolling-and-the-scrollbar).
