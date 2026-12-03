# Design decisions (2026-11-29)

Every construct the audit listed under "Needs a design decision" in the five matrices is decided: **the proposed reading is accepted as written**, with the rulings below where a proposal offered alternatives or left room. Each accepted reading has a showcase case in the group **Design decisions** (documentation and changes) of `stories/fixtures/<family>.json`; that group also covers the rows the matrices marked "missing".

| Family | Proposals | Cases (docs + changes) |
| --- | --- | --- |
| OpenAPI | D1–D13, D15–D17 (D14, Swagger 2.0, out of scope) | 18 + 10 |
| AsyncAPI | D1–D16 | 28 + 22 |
| GraphQL | the 15 rows of the table | 14 + 13 |
| Protobuf | D1–D12 | 21 + 13 |
| JSON Schema | the 18 rows of the table | 2 parts, 35 in all |

## Rulings where a proposal left a choice

**All families**
- A section bar carries only a title and a subtitle. A change the bar would have to show (a body that became required, a content type replaced) is a marked line right under the bar.
- Severities follow api-smart-diff, except for Protobuf, where **protobuf.dev wins** when api-smart-diff, protobuf.dev and the showcase disagree. Examples: int32 → int64 and singular → repeated string are risky (conditionally compatible), a value added to an open enum is non-breaking, a rename with the same number is risky.

**GraphQL**
- Field directives: one labelled line per directive. Built-ins and known directives get a reading (`h:@auth | x:requires role | c:ADMIN`); an unknown one reads `h:@name` with its arguments as `arg: value` chips.
- The deprecation reason is `q:` under the struck name. `@deprecated` is never listed among directives.
- A non-null argument or input field with a default reads without Required, with `h:Default`.
- Nested lists spell each level (`list of lists of integer`, `p:inner items never null`). `items never null` is a pill everywhere.
- `@oneOf` added or removed reads as a note on the owner (`+o:exactly one field`), and the fields stay as lines.
- Type extensions are not shown.
- An entry whose referenced types changed is `changed`, and its change list holds those changes.
- Subscriptions read "a stream of" for every return type.

**AsyncAPI**
- Runtime expressions are written `payload.region` / `headers.correlationId`.
- An operation that flips direction (2.x), or whose key is renamed (3.0), is one entry when channel and message match, or when the operationId matches.
- Document-level things (info, servers, security schemes, default content type) live in a Document entry.

**Protobuf**
- D12: the zero value of an open enum and the first value of a closed enum carry `p:Default`.

**JSON Schema**
- `$ref` siblings, 2019-09 and later: they apply. Annotations replace the target's, constraints add details.
- `$ref` siblings, draft-04 to draft-07: they are not shown and their changes are not counted. In documentation the field carries `Y:Ignored next to $ref`.
- "When the value matches" (an `if` that is not a set of simple conditions) is followed by `o:Then` with the then-fields one step in.
- `$comment` is never shown and never counted.

## Limits of the line DSL (follow-ups, not blockers)

The agents that wrote the cases hit these. Each case uses the nearest existing form:

| Need | Used for now |
| --- | --- |
| Muted pill (Protobuf `closed`, `local`, `expanded`) | `p:`, the normal pill |
| Struck value chip and struck argument name (GraphQL deprecated enum values and arguments) | no case yet |
| Struck schema label (deprecated definition heading) | `N:` (a struck name) |
| Tooltip with the full option name (Protobuf custom options) | the short name only |
| Inherited tint on a changed line (fields affected by a file-level feature) | `o:changed with its file` note |
| Navigation-only readings (OpenAPI path-item summary, tag tree from `parent`) | the operation-line effects only |
