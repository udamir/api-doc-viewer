# Inputs and formats

## Formats

| Format | Versions | Entries in the outline |
| --- | --- | --- |
| OpenAPI | 3.0, 3.1, 3.2 (Swagger 2.0 is refused: convert it first) | the document, operations, webhooks, schemas |
| AsyncAPI | 2.x, 3.0 | the document, operations, channels' messages, schemas |
| GraphQL | SDL (GraphQL 2021 / 2025 specifications) | the schema, root fields, types, directives |
| Protocol Buffers | proto2, proto3, editions 2023 and 2024 | files, rpcs, messages, enums, extensions |
| JSON Schema | draft-04, 06, 07, 2019-09, 2020-12 | definitions (`$defs`, `definitions`) and the root |

The format is detected from the document (`openapi`, `asyncapi`, a GraphQL or Protobuf input, otherwise JSON Schema). `detectFormat(doc)` gives the same answer for a parsed document.

## Inputs

Every method that takes a document takes an `ApiInput`:

```ts
type ApiInput =
  | { text: string; name?: string; files?: Record<string, string> } // YAML or JSON text
  | { document: unknown; files?: Record<string, string> }           // an object already parsed
  | { url: string }                                                  // fetched by the viewer
  | { graphql: string }                                              // GraphQL SDL
  | { proto: Record<string, string> }                                // .proto files by path
```

GraphQL with `worker: false` needs the `graphql` package installed (an optional peer dependency, `^16.11.0 || ^17.0.0`; the worker carries its own copy): see [Getting started](/guide/getting-started#install).

```ts
viewer.setSource({ graphql: sdl })
viewer.setSource({ proto: { 'shop/v1/shop.proto': shop, 'shop/v1/types.proto': types } })
viewer.setCompare({ text: v1 }, { text: v2 }, ['v1', 'v2'])
```

### Referenced files

A document can reference files beside it: a Protobuf schema (`$ref: ./stored.proto`) or a Markdown description (`description: { $ref: ./intro.md }`). Pass them in `files`, keyed by the path the document uses:

```ts
viewer.setSource({
  text: openapiYaml,
  name: 'openapi.yaml',
  files: { 'stored.proto': storedProto, 'intro.md': intro },
})
```

A document opened by `url` fetches the files it references relative to its own URL. Several documents at once (a list of files, a folder of a repository) are a workspace: see [Several files](/guide/files).

### Schemas in other formats

An AsyncAPI payload (or an OpenAPI body) written in Protobuf (`schemaFormat: application/vnd.google.protobuf`) is parsed when it is drawn and shown like any Protobuf message; Avro payloads are read as JSON Schema. The document itself keeps the original text.

## Problems in the document

What the converter finds (an unresolved reference, an unknown type, a syntax problem in a `.proto`) is shown on the line it is about, with an error or warning chip, and counted per entry. In a workspace a `$ref` to another file that cannot be followed is an error on its line too, with the reference, the path it resolves to and the file that holds it ([References between files](/guide/files#references-between-files)).

## Known limits

- Changes inside nominal types (GraphQL types, Protobuf messages) count toward the type's entry, not toward each field
  or rpc that uses it; they are visible when the type is opened under the field.
- The sidebar's tree has no `aria-setsize` / `aria-posinset` (its rows are virtual); there is no print view.
- AsyncAPI 2.x and channel-level entries are covered only through operations.
