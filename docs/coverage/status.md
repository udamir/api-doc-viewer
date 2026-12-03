# Status of the audit findings (2026-11-30)

Every engine finding of the five matrices, after the fixes of [fix-plan.md](fix-plan.md). **Fixed** means the e2e output now reads the way the showcase or the accepted ruling ([decisions.md](decisions.md)) says, with an expectation in `test/e2e/expect.json` where one is named. **Partly** says what is still missing. The matrix rows themselves keep the audit's wording (they record what was found); this file is the current state.

Checks (2026-11-30): `pnpm verify` with 129 of 129 expectations. Run as: `pnpm verify` (all fixtures and stories regenerated; `check`, `check:lines`, typecheck, and the expectations), and `pnpm test:ui` over a fresh Storybook build (it replaced the earlier story and interaction scripts).

## Shared by every format

| Finding | Status | Expectation |
| --- | --- | --- |
| Members out of source order (OA-E1, AS-18, GQ-1, PB-G3, JS-G8) | fixed | OA-E1 |
| Root slices empty (JS-G1) | fixed | JS-G1 |
| Whole added / removed entries show the other version (OA-E20, AS-10 part, GQ-9, PB-G4 part) | fixed | OA-E20, PB-G4, GQ-9 |
| Changes through a `$ref` do not change the entry (AS-13, AS-14, GQ, PB) | fixed: status, counts and change list. An entry inside another entry's value (a JSON Schema definition inside the root) counts toward the outer entry only through references, so a root no longer counts every definition; a Protobuf extension names its type (D9), so that type's changes are not the extension's | AS-13, PB-G9 |
| Line severity "unclassified" where api-smart-diff classified (OA-E21, JS-G7, PB-G6) | fixed | OA-E21, JS-G7 |
| Counted changes with no line | mostly fixed; `pnpm check:e2e --list` prints 12 remaining cases, none of them a change drawn nowhere by mistake: several changes of different severity on one line or chip (the line shows the worst: GraphQL `QUERY owner`, JSON Schema `DEF Settings`, `INPUT AddBookInput`), an added or removed choice tab, which the line DSL cannot give a severity (`DEF Carrier`, `DEF Payment`, `SCHEMA Appointment`, `SCHEMA Article`), deprecation or description of an enum value on an Allowed chip (no struck chip, GQ-D11: `INPUT BookFilter`, `MUTATION placeOrder`, `TYPE Order`), an object-valued schema example (not shown by design: `SCHEMA Price`), xml nodeType outside an XML body (`SCHEMA Article`), and an AsyncAPI channel message key renamed while the tab shows the message name (`RECEIVE orders/events`) | – |

## OpenAPI

| Finding | Status |
| --- | --- |
| E2 Swagger 2.0 | out of scope (decision) |
| E3 servers, E4 Access words, E5 empty security, E6 security changes, E8 component labels | fixed; in changes the document entry also shows the global Access when it changed, and scopes added to a flow (OA-E6) |
| E7 parameter serialization | fixed: notes on the line in documentation; in changes a serialization change reads as a `Sent as` detail line under an unchanged parameter line, as in the showcase (`~b1 h:Sent as \| -c:?status=open,paid \| +c:?status=open&status=paid`) |
| E9 media type level (examples, encoding, itemSchema, prefix / itemEncoding, components.mediaTypes) | fixed |
| E10 body behind a media type switch, E11 links and callbacks, E12 document and path item text | fixed |
| E13 discriminator, xml, schema externalDocs | fixed, including the schemas that extend a discriminator parent through allOf (`h:Chosen by \| n:type \| x:Checkup, Surgery`): the worker names them on the slice (`$extendedBy`, from `FormatAdapter.extendedBy`), since a slice does not hold the whole document |
| E14 path item `$ref`, E15 additionalOperations, E16 2020-12 keywords | fixed |
| E17 Reference Object description / summary | fixed for schemas (3.1 siblings apply) and for response headers behind a reference (3.1 kitchen sink `Location`, expectation OA-E17) |
| E18 status changes | fixed: a status folded into a range, and a replaced status (same description) as one response whose body is compared: changes behind a reference keep their marks, inline ones are diffed by value (unclassified: api-smart-diff compared them as a removed and an added response). A replaced status whose body lost members, or whose reference changed, still reads as one removed and one added response |
| E19 path parameter renamed, E20 removed entries, E21 severities, E22 response summary, E23 tags, E24 tuple body phrase, E25 enum with null, E26 no schema | fixed |
| E27 operationId severity | fixed in the viewer (src/core/classify.ts) |
| E28 moved parameters, E29 Always sent, E30 ignored headers, E31 shared path parameters | fixed |

## AsyncAPI

| Finding | Status |
| --- | --- |
| 1 header words, 2 Operation line, 3 2.x channel changes, 4 channel `$ref`, 5 message choices | fixed |
| 6 traits | fixed: headers, tags and bindings from operation and message traits, each line with `o:from trait <name>` (`from a trait` where the merged document inlined a changed trait); operation trait bindings merge under the operation's own in 3.0 and over them in 2.x (JSON Merge Patch) |
| 7 servers, security, parameters, bindings, correlationId, examples, docs, messageId, defaultContentType, titles | fixed; binding settings without a known word read under their key name; a renamed security scheme is one line, and a replaced defaultContentType is marked on the document and on messages that use it |
| 8 reply, 9 action change, 11 content type on the bar, 13 / 14 changes through references, 16 Protobuf payload document, 17 multi-format schema, 18 order, 19 unnamed messages | fixed |
| 10 operation key rename and direction flip pairing (AS-D16) | not done: still a removed and an added entry |
| 12 merged messages lose `$ref` labels | partly: labels come from the other side when the reference did not change |
| 15 Avro and RAML payloads | Avro reads as fields in documentation; Avro changes are not marked per field; RAML stays one code value (by decision) |
| 20 tag change severity | follows api-smart-diff (annotation) |

## GraphQL

| Finding | Status |
| --- | --- |
| type-level directives, implementedBy, repeatable, schema entry; directive text with `$diff`; `@oneOf`; ID, nested lists, non-null with default; root field directives, stream; deprecation reason; whole key/value sections; return kind change | fixed; union members whose types changed show their counts on the tab, and the first changed one is open |
| signature on repeats, union return before captions, enum return listed as a definition (GQ-6) | not changed |
| struck chips for deprecated enum values and arguments (GQ-D11) | not done: the line DSL has no struck chip token (decisions.md, limits) |

## Protobuf

| Finding | Status |
| --- | --- |
| G1 well-known types, G2 problems, G3 order, G4 renumbering, G5 encodings, G6 map / repeated words, G7 wire-required, G9 extensions, G10 oneof, G11 option values, G13 defaults | fixed |
| G8 options and resolved features | fixed for custom options, packed / expanded (proto2 `[packed = true]` too), group / delimited, closed enums, utf8_validation, json_format, string_type (`features.(pb.cpp).string_type` on a field), extension ranges, visibility (D11); in changes, an option of a field's enum that changed (`allow_alias`) is a line under its Allowed values |
| G12 readings | fixed: zero / first value Default, JSON notes, idempotency words, number not reserved; renamed rpcs are not paired |
| G14 severities | protobuf.dev rules applied in the viewer (src/core/classify.ts) |

## JSON Schema

| Finding | Status |
| --- | --- |
| G1 to G18 | fixed (G15 `$comment` and G2 ignored siblings are left out of the counts; G17 variant replaced at the same position reads one out, one in; a value added to an `if` condition marks the When line) |

## Left for the owner

- **api-smart-diff:** the rules in `src/core/classify.ts` (operationId, the Protobuf severities, variant matching) belong in api-smart-diff; that change and a release were not made.
- **Line DSL limits:** muted pills, struck chips, tooltips, inherited tint on changed lines, and a severity on an added or removed choice tab (see decisions.md).
