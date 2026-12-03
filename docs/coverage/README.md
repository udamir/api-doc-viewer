# Storybook coverage of API specifications

> **Current state (2026-11-29):** the findings below were fixed as described in [fix-plan.md](fix-plan.md); the design questions were decided in [decisions.md](decisions.md); what each finding reads like now, and what is still open, is in [status.md](status.md). The tables below are the audit as it was found.

Each specification family was audited against its vendor documentation (every construct a documentation and diff viewer has to show, per version), mapped to the stories that show it, and given end-to-end documents that run through the real engine (`test/e2e/specs/<family>/<version>/<name>/`, `pnpm stories:e2e`). The per-family matrices, with spec links, the evidence for every row, the constructs that need a design decision (each with a proposed reading) and the engine gaps (each with the document and the observed output), are:

| Family | Versions | Matrix | E2E documents | E2E stories | Showcase cases added |
| --- | --- | --- | --- | --- | --- |
| OpenAPI | 2.0, 3.0, 3.1, 3.2 | [openapi.md](openapi.md) | 8 (2.0 unsupported by the engine) | 126 | 10 |
| AsyncAPI | 2.0, 2.6, 3.0 | [asyncapi.md](asyncapi.md) | 7 (Protobuf payload unsupported) | 102 | 16 |
| GraphQL | October 2021, September 2025 | [graphql.md](graphql.md) | 4 | 122 | 16 |
| Protobuf | proto2, proto3, editions 2023, editions 2024 | [protobuf.md](protobuf.md) | 11 (well-known types unsupported) | 148 | 10 |
| JSON Schema | draft-04, draft-06, draft-07, 2019-09, 2020-12 | [json-schema.md](json-schema.md) | 10 | 131 | 11 |

Storybook: 1,193 stories at the time of the review (35 component, 284 showcase, 89 edge cases, 3 whole operation, 153 real documents, 629 end-to-end; the 8 stories of a third-party API used then are local only now). Every story opens in Chrome without script errors, overflow or clipped switches; the only stories without lines are the Legend and the four "not supported by the engine" stories, by design.

## What the audit shows

Most constructs have a story; 36 rows have none yet (most of them Protobuf editions and proto2 constructs that need a design decision first). The larger gap is in the engine: constructs it does not read or reads wrongly, between the documents and the line model.

| Family | Covered | Partly | Missing in stories | Engine: unsupported | Engine: wrong |
| --- | --- | --- | --- | --- | --- |
| OpenAPI (3.0, 3.1, 3.2 rows; 2.0 is all unsupported) | 60 | 16 | 7 | 52 (+30 for 2.0) | 24 |
| AsyncAPI | 27 | 13 | 2 | 73 | 24 |
| GraphQL | 37 | 19 | 0 | 15 | 14 |
| Protobuf | 53 | 28 | 27 | 10 | 12 |
| JSON Schema (rows per draft, overlapping) | 99 | 54 | 0 | 37 | 11 |

## Engine issues shared by several families

| Issue | Families | Where |
| --- | --- | --- |
| Members out of source order: the slice copies scalar-only members first and attaches nested ones later | all | `src/core/slice.ts` `sliceDocument` (reserve the key when visited, before queueing) |
| A slice of the root pointer `''` is empty: no marks, no `$defs` | JSON Schema (root entries), any root slice | `src/core/slice.ts` `skeleton('')` |
| Changes counted in the summary but drawn as no line (the surrounding fields fold as unchanged) | all | keywords and fields the adapters do not read: see each matrix |
| Some changed lines get severity "unclassified" where api-smart-diff classified them | OpenAPI, JSON Schema, Protobuf, AsyncAPI | the converter's severity from row marks |
| Whole added or removed entries show the merged document (members of the other version) | GraphQL, Protobuf, OpenAPI | entry slices of the merged document |
| Changes reached through a `$ref` do not change the entry status ("unchanged" with changes shown) | AsyncAPI, GraphQL, Protobuf | diff index entry attribution |

## Versions or inputs the engine cannot read

- OpenAPI 2.0 (Swagger): refused by format detection ("convert it to OpenAPI 3 first").
- Protobuf well-known types and googleapis imports: `src/worker/convert.ts` uses `protoapi/core`, which does not ship them; the full `protoapi` entry resolves them.
- AsyncAPI documents with a Protobuf payload: the converter takes any document containing `syntax = "proto` for a .proto file.
