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

Bodies, responses and messages show their examples; when a document has none, one is generated from the schema (Protobuf messages too) and marked *generated*. The style option `examples: 'panel'` moves them beside the lines in the documentation.
