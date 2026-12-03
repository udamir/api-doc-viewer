# Plan: fix every issue found by the coverage audit

> Done: phases 0 to 6 are committed (one commit per phase, Phase 4 one per format). The result per finding, and what is left, is in [status.md](status.md). Phase 5 was applied in the viewer (`src/core/classify.ts`) instead of releasing api-smart-diff.

Source: the five matrices in this folder (audit of 2026-11-28). Every item below names the finding it closes, so the matrices can be updated row by row as work lands.

Finding IDs used here:

| Prefix | Source |
| --- | --- |
| `OA-E1…E31`, `OA-D1…D17` | [openapi.md](openapi.md) Engine findings / Needs a design decision |
| `AS-1…20`, `AS-D1…D16` | [asyncapi.md](asyncapi.md) Engine gaps and bugs / Needs a design decision |
| `GQ-1…11`, `GQ-D1…D15` | [graphql.md](graphql.md) Engine gaps table rows and design table rows, numbered top to bottom |
| `PB-G1…G14`, `PB-D1…D12` | [protobuf.md](protobuf.md) |
| `JS-G1…G18`, `JS-D1…D18` | [json-schema.md](json-schema.md) Engine gaps / design table rows numbered top to bottom |

Sizes are relative: **S** a local change in one function, **M** a new reading in one adapter, **L** a new section or input path across converter, adapter and layout.

## Phase 0. Safety net (before any engine change)

1. **Put the project under git** and commit the current state. It is not a repository today, so there is no way back from a bad change and Storybook cannot detect changed stories.
2. **Expected output for every finding.** Add `test/e2e/expect/<family>.json`: for each finding, the e2e story, the entry and the DSL lines the fix must produce (taken from the showcase reading the matrix quotes). Add `pnpm check:e2e` that runs the e2e documents through the engine (as `gen-e2e-fixtures.ts` does) and compares. All expectations fail at first; each fix turns some green. This prevents a fix in one family from breaking another.
3. **Invariant: no counted change without a line.** Extend `pnpm check` so that every change api-smart-diff reports for an entry is drawn as a marked line in that entry or in a named fold that says it contains changes. Today this is the root of OA-E6/E9/E15, AS-6/11/13, JS-G3, PB-G7/G8. Report violations as a list first; make it fail the check once Phase 1 is done.

## Phase 1. Shared engine fixes (every family)

These six touch `src/core/*` and the converter, affect all formats and change most e2e fixtures, so they go first and alone.

| # | Fix | Closes | Where | Size |
| --- | --- | --- | --- | --- |
| 1.1 | Keep member order: reserve the key when a member is visited (`copy[k] = undefined` before `queue.push`), assign the copy later | OA-E1, AS-18, GQ-1, PB-G3, JS-G8 | `src/core/slice.ts` `sliceDocument` (lines 92, 108, 128) | S |
| 1.2 | Slice of the root pointer `''`: make `skeleton('')` return the root, so the root is queued, its `$ref` targets and `$defs` / `definitions` are copied and `copied` carries the root for diff marks | JS-G1 (every ROOT entry, every draft) | `src/core/slice.ts` `skeleton`, `addRoot` | S |
| 1.3 | Whole added or removed entries show only their own side: filter the merged document to the before side (removed) or after side (added) before building lines | OA-E20, AS-10, GQ-9, PB-G4 (added / removed RPCs) | entry slice of the merged document / `from-rows.ts` entry status path | M |
| 1.4 | Entry status follows changes reached through a `$ref`: attribute a change to every entry whose slice copies the changed pointer | AS-13, AS-14, GQ-D13 (needs ruling: "changed through X"), PB matrix | `src/core/diff-index.ts` entry attribution | M |
| 1.5 | Line severity from api-smart-diff, not from the row's own marks: carry the diff's classification onto the line that draws the replaced value | OA-E21, JS-G7, PB-G6 (map line `u`), AS-20 (line side) | `src/lines/adapters/from-rows.ts` severity of a changed line | M |
| 1.6 | Token marks on section bars and entry heading lines (bars and headings take part in changes like any line) | AS-11, JS-G14, GQ-5 (whole key/value section), OA-E10 (Request body bar) | `from-rows.ts` bar / heading construction, `src/lines/layout.ts` | M |

Exit: `pnpm check`, `pnpm check:lines`, `pnpm stories:e2e`, `check-stories.cjs`, `check-interactions.cjs` all pass; the matrices' "out of source order" and root rows move to covered.

## Phase 2. Inputs the engine cannot read

| # | Fix | Closes | Where | Size |
| --- | --- | --- | --- | --- |
| 2.1 | AsyncAPI with a Protobuf payload: test YAML / JSON (by file name or a leading `asyncapi:` / `{`) before the `.proto` sniff | AS-16 | `src/worker/convert.ts` line 41 | S |
| 2.2 | Protobuf well-known types and googleapis: import the full `protoapi` entry (lazily, only when an import of `google/…` is present, to keep the core path small) | PB-G1 | `src/worker/convert.ts` line 23 | S |
| 2.3 | Non-fatal Protobuf issues as problem chips instead of dropped; an unresolved import a problem chip instead of a rejected document (§5.5) | PB-G2 | `convert.ts` `FATAL`, `protoapi.ts`, problem tokens in `from-rows.ts` | M |
| 2.4 | `$ref` to a path item (3.1 `components.pathItems`, webhooks) and to a channel (AsyncAPI 2.3+) resolved in the outline | OA-E14, AS-4 | `openapi.ts` / `asyncapi.ts` `buildOutline` | S |
| 2.5 | AsyncAPI traits applied (operation and message, 2.x and 3.0) before conversion | AS-6 | `asyncapi.ts` (pre-merge of traits) | M |
| 2.6 | AsyncAPI Multi Format Schema Object unwrapped | AS-17 | `asyncapi.ts` | S |

**Out of scope: OpenAPI 2.0 (Swagger).** Not supported by decision; OA-E2, OA-D14 and the 30 rows of the 2.0 table are closed as "won't do". The refusal message in `detectFormat` stays, and the 2.0 e2e stories stay as "not supported" stories. In the matrix, mark the 2.0 rows "out of scope" instead of "engine: unsupported".

## Phase 3. Design decisions (blocking gate)

About 78 constructs have a proposed reading and no ruling. Engine work in Phase 4 that depends on one is marked **(D)** there. Many are the same question in several families, so they are decided once:

| Cross-family question | Items | Proposal in the matrices |
| --- | --- | --- |
| Document / file / schema overview entry | OA-D1, AS-D1, AS-D5…D11 (partly), GQ-D1, GQ-D2, PB-D1 | An overview entry before the first group with Info, Servers, Access / file header sections |
| Servers and server variables | OA-D2, AS-D2 | `h:Server \| c:<url>`, variables as fields one step in |
| Security scheme words | OA-D6, AS-D3 | Phrase table per scheme type; schemes listed on the overview |
| externalDocs | OA-D4, AS-D4 | `h:Docs \| x:<description> \| c:<url>`, last detail |
| Directive / option / custom annotation details | GQ-D3, GQ-D5, PB-D3, PB-D10 | One labelled detail per item as written in source |
| Deprecation reason and badges | GQ-D6, GQ-D11, JS-D12 | Reason as `q:` under the struck name; badge on entry headings |
| Rest of a tuple, unevaluated* | JS-D1, JS-D6, OA-D13 | `Other items:` / `Other keys:` / `No more items` |
| `$ref` siblings per draft | JS-D7, JS-D8, OA-E17 | 2019-09+: siblings override / add; draft-04…07: hidden and not counted |
| Mixed-type enums, format words | JS-D14, JS-D18, OA-E25 | Types joined like a type list; the listed words |
| Change pairing (renames, moves) | AS-D16, OA-E18/E19/E28, PB-G12 (renamed rpc) | Pair by key + content; one replaced row |

Format-only questions: OA-D3, D5, D7…D12, D15…D17; AS-D12…D15; GQ-D4, D7…D10, D12, D14, D15; PB-D2, D4…D9, D11, D12; JS-D2…D5, D9…D11, D13, D15…D17.

Process: accept or amend each proposal (in bulk where you agree), then add a showcase case per accepted reading to `stories/fixtures/<family>.json` (`pnpm stories:gen`). That also closes the **36 "missing in stories" rows** (27 Protobuf, 7 OpenAPI, 2 AsyncAPI), which wait only for these rulings.

## Phase 4. Engine work per family

Order: JSON Schema first, because OpenAPI and AsyncAPI payloads go through the same dialect, and some OpenAPI findings (E16, E24, E25) close with it.

### 4.1 JSON Schema (`src/formats/jsonschema-dialect.ts`, `from-rows.ts`)

| Fix | Closes | Size |
| --- | --- | --- |
| Read `$ref` siblings per draft **(D)** | JS-G2, OA-E17 | M |
| Read `if/then/else`, `dependencies`, `dependentRequired`, `dependentSchemas`, `propertyNames`, `contains`/`min`/`maxContains`, `unevaluated*`, `additionalItems`, `items: false`, `contentSchema` **(D for the readings)**; that also gives the counted changes of JS-G3 a line | JS-G4, JS-G3, OA-E16 | L |
| Resolve `$anchor`, `$recursiveRef`, `$dynamicRef` to a recursion | JS-G5, OA-E16 (`$dynamicRef`) | M |
| Tuple phrases: singular "position", rest after a tuple, label on a `$ref` tuple, boolean `items` | JS-G6, OA-E24 | S |
| Format after `or null` (`string (date and time) or null`) | JS-G9 | S |
| Mixed-type enum type phrase **(D)** | JS-G10, OA-E25 | S |
| Scalar-only oneOf / anyOf inline (`string or list of string`) | JS-G11 | S |
| allOf with an unnamed member (`combined from`, `from this schema`) | JS-G12 | S |
| `not` as `Must not be` | JS-G13 | S |
| `deprecated` on a definition heading | JS-G14 (with 1.6) | S |
| Do not count `$comment` changes (filter in the converter until upstream, 5.x) | JS-G15 | S |
| Format words (`uri-template`, …) **(D)** | JS-G16 | S |
| Pattern sample match, Range before Default | JS-G18 | S |
| Variant replaced at the same position | JS-G17 → Phase 5 (api-smart-diff matches oneOf by position) | – |

### 4.2 OpenAPI (`src/formats/openapi.ts`, `from-rows.ts`)

| Fix | Closes | Size |
| --- | --- | --- |
| Servers on document / path / operation **(D)** | OA-E3 | M |
| Access words from `components.securitySchemes`; `security: []` and `[{}]`; webhooks without global security **(D)** | OA-E4, OA-E5, OA-E23 (webhooks) | M |
| Security changes: global change attributed to operations, override, scheme added, public → secured | OA-E6 (needs 1.4) | M |
| Parameter serialization (`style`, `explode`, `allowReserved`, `allowEmptyValue`, `content` parameters) | OA-E7 | M |
| Parameter / header component name is not a schema label | OA-E8 | S |
| Media type level: examples, encoding, `itemSchema`, `prefix`/`itemEncoding`, `components.mediaTypes` **(D for 3.2 forms)** | OA-E9, OA-E26 | L |
| Request body behind a media type switch: removed tab `-`, required change on the bar | OA-E10 (with 1.6) | S |
| Links and callbacks | OA-E11 | M |
| Document and path item text (with the overview entry) **(D)** | OA-E12 | M |
| `discriminator`, `xml`, schema `externalDocs` | OA-E13 | M |
| `additionalOperations` (3.2) as entries and correct `entryOf` | OA-E15 | S |
| Status range / replaced status as one row | OA-E18 (with Phase 5 pairing) | M |
| Path parameter rename; no spurious body change after a path rename | OA-E19 | M |
| Response summary (3.2) **(D7)** | OA-E22 | S |
| Tag hierarchy `parent`, `summary`, `kind` **(D16)** | OA-E23 | M |
| Moved parameters notes | OA-E28 | S |
| Required response header reads `Always sent` | OA-E29 | S |
| Ignored headers (`Accept`, `Content-Type`, `Authorization`) faded | OA-E30 | S |
| Shared path parameters note | OA-E31 | S |

### 4.3 AsyncAPI (`src/formats/asyncapi.ts`, `from-rows.ts`)

| Fix | Closes | Size |
| --- | --- | --- |
| 2.x header words `RECEIVE` / `SEND`, Operation line shows operationId | AS-1, AS-2 | S |
| 2.x `entryOf` for channel-level changes | AS-3 | S |
| Message choices as `one of` with a switch, options marked, named by message name | AS-5, AS-19 | M |
| Read servers, security, channel parameters, bindings, correlationId, examples, externalDocs, messageId, defaultContentType, titles / descriptions **(D for most)** | AS-7 | L |
| Reply: messages, address, `$ref`, attribution of reply-only channels | AS-8 | M |
| 3.0 action change marked; operation rename pairing **(AS-D16)** | AS-9, AS-10 | S / M |
| Message subtitle shows the content type even with a summary | AS-11 (with 1.6) | S |
| Keep message `$ref` labels in merged operations | AS-12 | M |
| Avro / RAML payload readings **(AS-D14)** | AS-15 | M |

### 4.4 GraphQL (`src/formats/graphapi.ts`, `from-rows.ts`)

| Fix | Closes | Size |
| --- | --- | --- |
| Type-level directives, `implementedBy`, `repeatable`, schema entry **(GQ-D1…D4)** | GQ-2 | M |
| Directive usage text from the side's own value (no `$diff`), enum arguments without quotes | GQ-3 | S |
| `@oneOf` input as one of **(GQ-D12)** | GQ-4 | M |
| `gqlType`: non-null with default, nested lists, `ID` **(GQ-D7, D9, D10)** | GQ-5 | S |
| Signature on repeats, union return, enum return | GQ-6 | S |
| Root field directives, "a stream of" for subscriptions **(GQ-D15)** | GQ-7 | S |
| Deprecation reason once, with marks **(GQ-D6)** | GQ-8 | S |
| Whole key/value section added → marked | GQ-9 (with 1.6) | S |
| Return type kind change at the usage site | GQ-11 | S |

### 4.5 Protobuf (`src/formats/protoapi.ts`, `from-rows.ts`)

| Fix | Closes | Size |
| --- | --- | --- |
| Renumbered fields / values: both numbers, change marked | PB-G4 (rest of it after 1.3) | M |
| Distinct scalar encodings readable **(PB-D4)** | PB-G5 | S |
| Map / repeated type changes in words on both sides | PB-G6 | S |
| Wire-required label: own flag, marked on change **(PB-D2)** | PB-G7 | S |
| Read options and resolved features **(PB-D3, D5, D6, D10)** | PB-G8 | L |
| Extension entries **(PB-D9)** | PB-G9 | M |
| oneof as a choice with a switch | PB-G10 | M |
| Option values unquoted on both sides | PB-G11 | S |
| Zero value Default, JSON notes on 64-bit and bytes, idempotency words, "number not reserved" note **(PB-D12)** | PB-G12 | M |
| Default literals (bytes, uint64) | PB-G13 | S |

## Phase 5. Upstream: api-smart-diff (`../api-smart-diff`, 2.0.2)

Some findings are classification or matching rules in api-smart-diff, not in the viewer. Fix there, release 2.0.3, bump the dependency.

| Rule | Closes |
| --- | --- |
| `operationId` change: risky, not annotation | OA-E27 |
| Response `422` → `4XX` and status replaced as one change; moved parameters; path parameter rename | OA-E18, OA-E19, OA-E28 |
| oneOf variants matched by content, not position | JS-G17, AS-5 (2.x oneOf by index) |
| `$comment` never counted | JS-G15 |
| AsyncAPI tag change severity in line with the line reading | AS-20 |
| Protobuf severities vs protobuf.dev and the showcase (int32 → int64, singular → repeated, rename with same number, request type replaced, value added to an open enum) | PB-G14 (needs your ruling on which side is right) |

## Phase 6. Close the loop

1. `pnpm stories:e2e` and `pnpm stories:gen`; all `check:e2e` expectations green.
2. `check-stories.cjs` and `check-interactions.cjs` over a fresh `build-storybook`.
3. Update each matrix: flip rows to covered, remove closed findings, recompute the summary tables and the README totals.
4. The Protobuf well-known types and AsyncAPI Protobuf payload "not supported by the engine" stories become normal e2e stories. The OpenAPI 2.0 ones stay "not supported" (out of scope).

## Order and dependencies

```
Phase 0 ─▶ Phase 1 ─▶ Phase 2 ─┐
            │                   ├─▶ Phase 4 (4.1 → 4.2 → 4.3; 4.4 and 4.5 in parallel) ─▶ Phase 6
            └─▶ Phase 3 (rulings, can start now) ─┘
Phase 5 (api-smart-diff) in parallel with Phase 4; OA-E18/E19/E28, JS-G17 wait for it.
```

Work that needs no ruling (all of Phases 0–2, and the items in Phase 4 not marked (D)) can start right away: roughly half of the engine findings.
