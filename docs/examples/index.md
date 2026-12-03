# Examples

Every example on these pages is the live viewer, running the same code as the package (the comparison runs in a Web Worker in your browser). Open any of them full size in the [demo](/demo).

| Page | Shows |
| --- | --- |
| [OpenAPI](/examples/openapi) | a pet store: documentation, changes side by side and inline |
| [AsyncAPI](/examples/asyncapi) | account events: operations, messages, bindings |
| [GraphQL](/examples/graphql) | a library schema from SDL |
| [Protocol Buffers](/examples/protobuf) | a shop service from `.proto` files |
| [JSON Schema](/examples/json-schema) | pet shop schemas with validation keywords |
| [Embedding](/examples/embedding) | one operation, schema, field or the whole document by JSON pointer, lines only |
| [Large documents](/examples/large) | 6,000 operations, an entity of 100,000 schema nodes, mutually recursive types |

## A document written in the page

```vue
<LiveViewer :source="yaml" />
```

<LiveViewer height="420px" source="openapi: 3.1.0
info: { title: Notes, version: 1.0.0 }
paths:
  /notes/{id}:
    get:
      summary: Get a note
      parameters:
        - { name: id, in: path, required: true, schema: { type: string, format: uuid } }
      responses:
        '200':
          description: The note
          content:
            application/json:
              schema:
                type: object
                required: [id, text]
                properties:
                  id: { type: string, format: uuid }
                  text: { type: string, maxLength: 2000 }
                  tags: { type: array, items: { type: string }, maxItems: 10 }
" />
