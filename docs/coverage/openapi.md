# OpenAPI coverage

Which OpenAPI constructs the Storybook stories show, version by version, checked against the vendor specifications ([2.0](https://spec.openapis.org/oas/v2.0.html), [3.0.4](https://spec.openapis.org/oas/v3.0.4.html), [3.1.1](https://spec.openapis.org/oas/v3.1.1.html), [3.2.0](https://spec.openapis.org/oas/v3.2.0.html)) and against what the real engine produces for documents that use them. The reading rules are those of [05-line-design.md](../../../api-viewer/docs/architecture/05-line-design.md) §5.1.

## Summary

| Version | Constructs | covered | partly | missing | engine: unsupported | engine: wrong |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [2.0](#openapi-20-swagger) | 30 | 0 | 0 | 0 | 30 | 0 |
| [3.0](#openapi-30-304) documentation | 65 | 29 | 7 | 3 | 19 | 7 |
| [3.0](#changes-30) changes | 31 | 18 | 3 | 0 | 3 | 7 |
| [3.1](#openapi-31-311) (additions to 3.0) | 31 | 7 | 4 | 3 | 10 | 7 |
| [3.2](#openapi-32-320) (additions to 3.1) | 32 | 6 | 2 | 1 | 20 | 3 |

The 3.1 and 3.2 tables list only what the version adds or changes; every 3.0 row applies to them too and was re-checked with their documents (the same engine paths run). Schemas are in good shape for the classic keywords (the engine reads them the way the JSON Schema showcase does; the 2020-12 applicators of 3.1 are the exception, E16, and every engine story shows fields out of document order, E1). The biggest gaps are around the operation: servers, security wording and security changes, parameter serialization, everything at the media type level (examples, encoding, item schemas, media type references), links and callbacks, path item references and additionalOperations. Swagger 2.0 is refused by the engine as a whole.

Statuses:

| Status | Meaning |
| --- | --- |
| covered | A story shows how the construct reads (showcase, component, real or whole-operation story) and the engine's e2e output reads it that way. |
| partly | Shown, but only some forms of it, only in documentation or only in changes, or the engine's wording differs from the showcase. |
| missing | No story shows it and it is not an engine failure as such (constructs of the document overview and navigation, which the line stories do not render). |
| engine: unsupported | The engine drops the construct: the e2e story of a document that uses it shows nothing for it. |
| engine: wrong | The engine shows it, but against §5.1, the showcase or the specification. |

Story references: **SC** `OpenAPI/Documentation/<group>/<case>`, **SC±** `OpenAPI/Changes/<group>/<case>`, **EC** / **EC±** `Edge cases/Documentation|Changes/…`, **JS** / **JS±** `JSON Schema/…`, **CMP** `Components/…`, **WO** `Whole operation`, **REAL** `Real documents/OpenAPI/Pet store (OpenAPI 3.1)`, **E2E** `E2E/OpenAPI/<version>/<document>/Documentation|Changes/<entry>`. Engine findings are numbered **E1…** and listed in [Engine findings](#engine-findings); open readings are **D1…** in [Needs a design decision](#needs-a-design-decision).

## Documents added

| Path | Version | Entries | Docs cases | Change cases | Engine |
| --- | --- | ---: | ---: | ---: | --- |
| `test/e2e/specs/openapi/2.0/kitchen-sink/after/kennel.yaml` | 2.0 | — | — | — | unsupported (E2) |
| `test/e2e/specs/openapi/2.0/changes/{before,after}/kennel.yaml` | 2.0 | — | — | — | unsupported (E2) |
| `test/e2e/specs/openapi/3.0/kitchen-sink/after/clinic.yaml` | 3.0.4 | 24 | 24 | 0 | read |
| `test/e2e/specs/openapi/3.0/changes/{before,after}/clinic.yaml` | 3.0.4 | 15 | 13 | 15 | read |
| `test/e2e/specs/openapi/3.1/kitchen-sink/after/bookshop.yaml` | 3.1.1 | 15 | 15 | 0 | read (path item $ref entries missing, E14) |
| `test/e2e/specs/openapi/3.1/changes/{before,after}/bookshop.yaml` | 3.1.1 | 15 | 13 | 15 | read |
| `test/e2e/specs/openapi/3.2/kitchen-sink/after/newsroom.yaml` | 3.2.0 | 11 | 11 | 0 | read (additionalOperations missing, E15) |
| `test/e2e/specs/openapi/3.2/changes/{before,after}/newsroom.yaml` | 3.2.0 | 9 | 9 | 9 | read |

Stories: `E2E/OpenAPI/2.0/Kennel kitchen sink`, `E2E/OpenAPI/2.0/Kennel v2 to v3` (both "Not supported by the engine"), `E2E/OpenAPI/3.0/Pet clinic kitchen sink`, `E2E/OpenAPI/3.0/Pet clinic v1 to v2`, `E2E/OpenAPI/3.1/Bookshop kitchen sink`, `E2E/OpenAPI/3.1/Bookshop v4 to v5`, `E2E/OpenAPI/3.2/Newsroom kitchen sink`, `E2E/OpenAPI/3.2/Newsroom 1.0 to 1.1`: 126 stories in 11 files. Rebuild with `npx tsx test/fixtures/gen-e2e-fixtures.ts --family openapi` and `node stories/scripts/gen-e2e-stories.mjs --family openapi`.

Showcase cases added to `stories/fixtures/openapi.json`, group `Coverage additions`: documentation "Every other method", "Every kind of sign-in", "Cookie style", "Streaming item schema", "Media type from components", "XML node types"; changes "Sign-in needed together", "Operations on new methods", "Cookie style changed", "Streamed item changed".

## OpenAPI 2.0 (Swagger)

The registry refuses the document before any adapter runs: `detectFormat` throws `Swagger 2.0 is not supported: convert it to OpenAPI 3 first` (E2). Both 2.0 documents are kept as "Not supported by the engine" stories. The "3.0 reading" column names the showcase case that shows the construct's 3.0 equivalent; how 2.0 should read is D14.

| Construct | Spec | 3.0 reading | E2E | Status |
| --- | --- | --- | --- | --- |
| `swagger: '2.0'` version marker | [Swagger Object](https://spec.openapis.org/oas/v2.0.html#swagger-object) | — | KS, CH | engine: unsupported |
| info, contact, license, termsOfService | [Info Object](https://spec.openapis.org/oas/v2.0.html#info-object) | — (D1) | KS | engine: unsupported |
| host, basePath, schemes | [Swagger Object](https://spec.openapis.org/oas/v2.0.html#swagger-object) | SC "Method, path, summary, access" (Server) | KS, CH (basePath v2 to v3, http dropped) | engine: unsupported |
| consumes / produces, global and per operation | [Operation Object](https://spec.openapis.org/oas/v2.0.html#operation-object) | SC "Several media types" | KS | engine: unsupported |
| paths, path items, shared path parameters | [Path Item Object](https://spec.openapis.org/oas/v2.0.html#path-item-object) | EC "Shared by the path, overridden by the operation" | KS | engine: unsupported |
| get, put, post, delete, options, head, patch | [Path Item Object](https://spec.openapis.org/oas/v2.0.html#path-item-object) | SC "Every other method" | KS | engine: unsupported |
| operation tags, summary, description, operationId, deprecated | [Operation Object](https://spec.openapis.org/oas/v2.0.html#operation-object) | SC "Method, path, summary, access", "Deprecated operation" | KS, CH | engine: unsupported |
| operation externalDocs, document externalDocs | [External Documentation Object](https://spec.openapis.org/oas/v2.0.html#external-documentation-object) | — (D4) | KS | engine: unsupported |
| `in: body` parameter | [Parameter Object](https://spec.openapis.org/oas/v2.0.html#parameter-object) | SC "JSON body with example" | KS, CH (body became required) | engine: unsupported |
| `in: formData` parameters, `type: file` | [Parameter Object](https://spec.openapis.org/oas/v2.0.html#parameter-object) | SC "File upload", EC "Form with a nested object" | KS, CH (file made required, field added) | engine: unsupported |
| query, header, path parameters | [Parameter Object](https://spec.openapis.org/oas/v2.0.html#parameter-object) | SC "Path and query", "Header and cookie" | KS, CH | engine: unsupported |
| collectionFormat csv, ssv, tsv, pipes, multi | [Parameter Object](https://spec.openapis.org/oas/v2.0.html#parameter-object) | SC "Query styles" | KS, CH (string to multi list) | engine: unsupported |
| allowEmptyValue | [Parameter Object](https://spec.openapis.org/oas/v2.0.html#parameter-object) | EC "Empty value and reserved characters" | KS | engine: unsupported |
| Items Object (parameter and header arrays) | [Items Object](https://spec.openapis.org/oas/v2.0.html#items-object) | SC "Query styles" | KS | engine: unsupported |
| parameter validation keywords (minimum, maxLength, enum, default, format) | [Parameter Object](https://spec.openapis.org/oas/v2.0.html#parameter-object) | SC "Path and query" | KS, CH | engine: unsupported |
| responses, default, schema | [Response Object](https://spec.openapis.org/oas/v2.0.html#response-object) | SC "Success with headers and body", "Errors, ranges and default" | KS, CH (200 to 201) | engine: unsupported |
| response headers | [Header Object](https://spec.openapis.org/oas/v2.0.html#header-object) | SC "Success with headers and body" | KS, CH | engine: unsupported |
| response examples by media type | [Example Object](https://spec.openapis.org/oas/v2.0.html#example-object) | SC "Named examples" | KS | engine: unsupported |
| top-level parameters | [Parameters Definitions Object](https://spec.openapis.org/oas/v2.0.html#parameters-definitions-object) | SC "Path and query" | KS | engine: unsupported |
| top-level responses | [Responses Definitions Object](https://spec.openapis.org/oas/v2.0.html#responses-definitions-object) | SC "Errors, ranges and default" | KS | engine: unsupported |
| definitions | [Definitions Object](https://spec.openapis.org/oas/v2.0.html#definitions-object) | JS (every group) | KS, CH | engine: unsupported |
| schema discriminator (a property name) | [Schema Object](https://spec.openapis.org/oas/v2.0.html#schema-object) | JS "Exactly one of, with a discriminator" | KS | engine: unsupported |
| schema readOnly, xml, externalDocs, example | [XML Object](https://spec.openapis.org/oas/v2.0.html#xml-object) | JS "Response only, request only", EC "XML names, attributes and wrapped lists" | KS | engine: unsupported |
| allOf | [Schema Object](https://spec.openapis.org/oas/v2.0.html#schema-object) | JS "Combined from" | KS | engine: unsupported |
| securityDefinitions basic | [Security Scheme Object](https://spec.openapis.org/oas/v2.0.html#security-scheme-object) | SC "Every kind of sign-in" | KS | engine: unsupported |
| securityDefinitions apiKey (header, query) | [Security Scheme Object](https://spec.openapis.org/oas/v2.0.html#security-scheme-object) | SC "Every kind of sign-in" | KS | engine: unsupported |
| oauth2 flows implicit, password, application, accessCode | [Security Scheme Object](https://spec.openapis.org/oas/v2.0.html#security-scheme-object) | SC "Method, path, summary, access" | KS, CH (application flow added) | engine: unsupported |
| security (global, per operation, AND, empty) | [Security Requirement Object](https://spec.openapis.org/oas/v2.0.html#security-requirement-object) | SC "Access that needs everything together" | KS, CH | engine: unsupported |
| tags with description and externalDocs | [Tag Object](https://spec.openapis.org/oas/v2.0.html#tag-object) | — (navigation) | KS | engine: unsupported |
| vendor extensions | [Specification Extensions](https://spec.openapis.org/oas/v2.0.html#specification-extensions) | JS "Vendor extensions" | KS | engine: unsupported |

## OpenAPI 3.0 (3.0.4)

E2E KS = `E2E/OpenAPI/3.0/Pet clinic kitchen sink`.

| Construct | Spec | Stories | Status | Evidence |
| --- | --- | --- | --- | --- |
| `openapi` version | [OpenAPI Object](https://spec.openapis.org/oas/v3.0.4.html#openapi-object) | — | missing | Read into the outline (`specVersion: OpenAPI 3.0.4`); no story renders the outline (D1). |
| info title, version, description | [Info Object](https://spec.openapis.org/oas/v3.0.4.html#info-object) | — | missing | Outline title, version and description only (D1). |
| info termsOfService, contact, license | [Contact Object](https://spec.openapis.org/oas/v3.0.4.html#contact-object), [License Object](https://spec.openapis.org/oas/v3.0.4.html#license-object) | E2E KS (source) | engine: unsupported | Not read anywhere (E12, D1). |
| servers (document) | [Server Object](https://spec.openapis.org/oas/v3.0.4.html#server-object) | SC "Method, path, summary, access" (`h:Server`), SC± "Server changed", E2E KS | engine: unsupported | No Server line in any operation (E3). |
| server variables (enum, default, description) | [Server Variable Object](https://spec.openapis.org/oas/v3.0.4.html#server-variable-object) | E2E KS | engine: unsupported | E3; reading open (D2). |
| path item and operation servers | [Path Item Object](https://spec.openapis.org/oas/v3.0.4.html#path-item-object) | SC "Method, path, summary, access", E2E KS `GET /calendar/{day}/{view}` | engine: unsupported | E3. |
| paths, path templating | [Path Templating](https://spec.openapis.org/oas/v3.0.4.html#path-templating) | SC, REAL, E2E | covered | `m:GET \| n:/calendar/{day}/{view}`. |
| path item summary and description | [Path Item Object](https://spec.openapis.org/oas/v3.0.4.html#path-item-object) | E2E KS `/patients` | engine: unsupported | E12, D3. |
| path-level parameters | [Path Item Object](https://spec.openapis.org/oas/v3.0.4.html#path-item-object) | EC "Shared by the path, overridden by the operation", E2E KS `/patients/{patientId}` | partly | Merged into every method, but without the note "from the path, all methods" (E31). |
| get, put, post, delete, patch | [Path Item Object](https://spec.openapis.org/oas/v3.0.4.html#path-item-object) | SC, REAL, WO, E2E KS | covered | |
| head, options, trace | [Path Item Object](https://spec.openapis.org/oas/v3.0.4.html#path-item-object) | SC "Every other method", E2E KS `/health` | covered | `m:HEAD`, `m:OPTIONS`, `m:TRACE`. |
| operation summary, operationId, tags, description | [Operation Object](https://spec.openapis.org/oas/v3.0.4.html#operation-object) | SC "Method, path, summary, access", REAL, E2E KS | covered | Engine tags are chips (`h:Tags \| e:patients`), as §5.1 says; the showcase uses `v:`. |
| operation deprecated | [Operation Object](https://spec.openapis.org/oas/v3.0.4.html#operation-object) | SC "Deprecated operation", E2E KS `DELETE /patients/{patientId}` | covered | `N:/patients/{patientId} \| … \| w:Deprecated`. |
| externalDocs (document, operation, tag, schema) | [External Documentation Object](https://spec.openapis.org/oas/v3.0.4.html#external-documentation-object) | E2E KS | engine: unsupported | E12, D4. |
| security, alternatives and combinations | [Security Requirement Object](https://spec.openapis.org/oas/v3.0.4.html#security-requirement-object) | SC "Method, path, summary, access", "Access that needs everything together", "Every kind of sign-in", WO, E2E KS | engine: wrong | Scheme keys instead of words, `+` instead of `and`: `x:oauth (clinic:write) + mutualCert` (E4). |
| `security: []` (public) | [Operation Object](https://spec.openapis.org/oas/v3.0.4.html#operation-object) | SC "Access that needs everything together", E2E KS `GET /health` | engine: wrong | No Access line; showcase `x:public, no sign-in` (E5). |
| `security: [{}]` (optional) | [Security Requirement Object](https://spec.openapis.org/oas/v3.0.4.html#security-requirement-object) | SC "Every kind of sign-in", E2E KS `HEAD /health` | engine: wrong | `h:Access \| x:none` (E5). |
| security schemes apiKey (header, query, cookie), http basic and bearer, oauth2, openIdConnect | [Security Scheme Object](https://spec.openapis.org/oas/v3.0.4.html#security-scheme-object) | SC "Every kind of sign-in", "Method, path, summary, access", E2E KS | engine: wrong | Only the key: `x:basic \| o:or \| x:bearer \| o:or \| x:openId (invoices)` (E4). |
| OAuth flows (implicit, password, clientCredentials, authorizationCode), URLs, scope descriptions | [OAuth Flows Object](https://spec.openapis.org/oas/v3.0.4.html#oauth-flows-object) | E2E KS | engine: unsupported | Scopes appear in brackets, flows nowhere (D6). |
| path parameter | [Parameter Locations](https://spec.openapis.org/oas/v3.0.4.html#parameter-locations) | SC "Path and query", E2E KS | covered | `S_0 Path :: 1 parameter`. |
| query parameter | [Parameter Locations](https://spec.openapis.org/oas/v3.0.4.html#parameter-locations) | SC "Path and query", E2E KS | covered | |
| header parameter | [Parameter Locations](https://spec.openapis.org/oas/v3.0.4.html#parameter-locations) | SC "Header and cookie", E2E KS | covered | |
| cookie parameter | [Parameter Locations](https://spec.openapis.org/oas/v3.0.4.html#parameter-locations) | SC "Header and cookie", EC "Cookies", E2E KS | covered | |
| ignored headers (Accept, Content-Type, Authorization) | [Parameter Object](https://spec.openapis.org/oas/v3.0.4.html#parameter-object) | EC "Ignored headers", E2E KS `GET /invoices/{invoiceId}` | engine: wrong | `=_0 n:Accept \| t:string` as an ordinary header (E30). |
| parameter required, deprecated, description, example | [Parameter Object](https://spec.openapis.org/oas/v3.0.4.html#parameter-object) | SC "Path and query", EC "Deprecated and required, with examples", E2E KS | covered | `h:Example \| c:INV-000042`, `N:cursor \| … \| w:Deprecated`. |
| parameter examples (named) | [Parameter Object](https://spec.openapis.org/oas/v3.0.4.html#parameter-object) | EC "Deprecated and required, with examples" | partly | Read by the engine (`p-examples` detail); not used by the e2e documents. |
| style form, spaceDelimited, pipeDelimited, deepObject, explode | [Style Values](https://spec.openapis.org/oas/v3.0.4.html#style-values) | SC "Query styles", E2E KS `GET /patients` | engine: unsupported | `n:tag \| t:list of string` without `o:?tag=…` (E7). |
| style matrix, label | [Style Values](https://spec.openapis.org/oas/v3.0.4.html#style-values) | EC "Path styles", E2E KS `GET /calendar/{day}/{view}` | engine: unsupported | E7. |
| allowReserved, allowEmptyValue | [Parameter Object](https://spec.openapis.org/oas/v3.0.4.html#parameter-object) | EC "Empty value and reserved characters", E2E KS `q` | engine: unsupported | `=_0 n:q \| t:string` (E7). |
| content parameter | [Parameter Object](https://spec.openapis.org/oas/v3.0.4.html#parameter-object) | SC "Header and cookie", EC "JSON in a query parameter", E2E KS `where` | partly | Expanded (`n:where \| l:Filter`) without `o:sent as JSON` (E7). |
| components.parameters and components.headers by $ref | [Components Object](https://spec.openapis.org/oas/v3.0.4.html#components-object) | E2E KS | engine: wrong | The component name reads as a schema label: `n:limit \| t:integer \| l:Limit` (E8). |
| request body required, description | [Request Body Object](https://spec.openapis.org/oas/v3.0.4.html#request-body-object) | SC "JSON body with example", WO, E2E KS | covered | `S_0 Request body :: application/json · Patient · required`, `q:The patient to register`. |
| components.requestBodies by $ref | [Components Object](https://spec.openapis.org/oas/v3.0.4.html#components-object) | E2E KS `POST /patients` | covered | Expanded in place. |
| several media types | [Media Type Object](https://spec.openapis.org/oas/v3.0.4.html#media-type-object) | SC "Several media types", E2E KS | partly | Switch of raw media types `T=0 *application/json \| application/x-www-form-urlencoded`; the showcase reads JSON / Form / XML and notes identical shapes. |
| media type example | [Media Type Object](https://spec.openapis.org/oas/v3.0.4.html#media-type-object) | SC "JSON body with example", E2E KS | engine: unsupported | Only the schema's own example shows (E9). |
| media type examples (named, components.examples, externalValue) | [Example Object](https://spec.openapis.org/oas/v3.0.4.html#example-object) | SC "Named examples", E2E KS `GET /patients/{patientId}` | engine: unsupported | E9. |
| encoding contentType and headers (multipart) | [Encoding Object](https://spec.openapis.org/oas/v3.0.4.html#encoding-object) | SC "File upload", EC "Multipart with several files and JSON", E2E KS `PUT /patients/{patientId}/photo` | engine: unsupported | `n:photo \| t:file \| P:Required` without Accepts; `meta` without "sent as JSON part" (E9). |
| encoding style, explode (form) | [Encoding Object](https://spec.openapis.org/oas/v3.0.4.html#encoding-object) | EC "Form with a nested object", E2E KS `PUT /patients/{patientId}` | engine: unsupported | E9. |
| binary string as a file | [Media Type Object](https://spec.openapis.org/oas/v3.0.4.html#considerations-for-file-uploads) | SC "File upload", EC "Raw bytes", E2E KS | covered | `t:file`. |
| wildcard media types | [Media Type Object](https://spec.openapis.org/oas/v3.0.4.html#media-type-object) | EC "Wildcards", E2E KS `GET /patients/{patientId}/photo` | partly | `c:image/* \| t:file`; the showcase reads "any image". |
| responses by status code | [Responses Object](https://spec.openapis.org/oas/v3.0.4.html#responses-object) | SC "Success with headers and body", CMP "Request and responses", CMP "Switch", E2E KS | covered | `R=_ 200 OK :: One page of patients`. |
| status ranges | [Responses Object](https://spec.openapis.org/oas/v3.0.4.html#responses-object) | SC "Errors, ranges and default", E2E KS | covered | `4XX Any client error`, `3XX Any redirect`. |
| default response | [Responses Object](https://spec.openapis.org/oas/v3.0.4.html#responses-object) | SC "Errors, ranges and default", E2E KS | covered | `Any other status`. |
| response without content | [Response Object](https://spec.openapis.org/oas/v3.0.4.html#response-object) | SC "Created, no content", E2E KS | covered | `o:No body`. |
| response headers | [Header Object](https://spec.openapis.org/oas/v3.0.4.html#header-object) | SC "Success with headers and body", E2E KS | partly | A required header reads `P:Required`; the showcase reads `P:Always sent` (E29). |
| components.responses by $ref | [Components Object](https://spec.openapis.org/oas/v3.0.4.html#components-object) | E2E KS `Problem` | covered | |
| links (operationId, operationRef, parameters) | [Link Object](https://spec.openapis.org/oas/v3.0.4.html#link-object) | SC "Follow-up calls", E2E KS `GET /patients`, `POST /patients` | engine: unsupported | E11. |
| callbacks (inline and components.callbacks) | [Callback Object](https://spec.openapis.org/oas/v3.0.4.html#callback-object) | SC "Callbacks and webhooks", E2E KS `POST /appointments` | engine: unsupported | E11. |
| tags with description and externalDocs | [Tag Object](https://spec.openapis.org/oas/v3.0.4.html#tag-object) | — | missing | Used by the outline (tag groups with description); no story renders navigation. |
| specification extensions | [Specification Extensions](https://spec.openapis.org/oas/v3.0.4.html#specification-extensions) | JS "Vendor extensions", E2E KS `Owner.phone` | partly | Schema level `h:x-sensitive \| c:true`; operation and document level (`x-api-id`) not shown. |
| type, format | [Data Types](https://spec.openapis.org/oas/v3.0.4.html#data-types) | JS "Formats", "Number sizes", E2E KS | covered | `t:integer (64-bit)`, `t:number (single precision)`. |
| nullable | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Required, optional, nullable", E2E KS `PATCH`, `chip` | covered | `t:string or null`. |
| readOnly, writeOnly | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Response only, request only", E2E KS | covered | `i:Response only`, `i:Request only`. |
| deprecated property | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Deprecated", E2E KS `legacyCode` | covered | |
| enum, default, ranges, exclusive bounds (boolean), multipleOf, lengths, pattern, sizes | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Strings", "Numbers and booleans", E2E KS | covered | `h:Range \| e:> 0` from `exclusiveMinimum: true, minimum: 0`; `h:Size \| x:up to 10 items, no duplicates`. |
| additionalProperties (schema, false) | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Other properties", "Map", E2E KS | covered | `t:map of string → string`, `o:No other keys allowed`. |
| allOf | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Combined from", EC "allOf is always merged", E2E KS `Checkup` | covered | `o:from Visit`. |
| oneOf, anyOf | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Combinations", EC "Choices", CMP "Switch", E2E KS | covered | `T=2 *Checkup \| Surgery`, `T=2 *Card \| Cash`. |
| not | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Not", E2E KS `discount` | covered | `o:Must not match \| t:string`. |
| discriminator with mapping | [Discriminator Object](https://spec.openapis.org/oas/v3.0.4.html#discriminator-object) | JS "Exactly one of, with a discriminator", EC "Unnamed variants and discriminator labels", E2E KS `Appointment.kind` | engine: unsupported | No `h:Chosen by` line; mapping keys unused (E13). |
| discriminator on an allOf parent | [Discriminator Object](https://spec.openapis.org/oas/v3.0.4.html#discriminator-object) | E2E KS `Visit` | engine: unsupported | E13, D11. |
| xml name, attribute, wrapped | [XML Object](https://spec.openapis.org/oas/v3.0.4.html#xml-object) | EC "XML names, attributes and wrapped lists", E2E KS `Patient` | engine: unsupported | E13. |
| schema example | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | JS "Description and examples", E2E KS | covered | `h:Example`, `h:Item example`. |
| $ref expanded in place, labelled | [Reference Object](https://spec.openapis.org/oas/v3.0.4.html#reference-object) | JS "Reference, expanded in place", "Label: title first, then name", E2E KS | covered | `n:owner \| l:Owner` with its fields. |
| property order | [Schema Object](https://spec.openapis.org/oas/v3.0.4.html#schema-object) | every story through the engine | engine: wrong | Fields with nested values move to the end (E1). |

### Changes (3.0)

E2E CH = `E2E/OpenAPI/3.0/Pet clinic v1 to v2/Changes`.

| Change | Stories | Status | Evidence |
| --- | --- | --- | --- |
| operation added | SC± "Operation added", E2E CH `POST /patients/{patientId}/archive` | covered | `+n0 m:POST \| …` |
| operation removed | SC± "Operation removed", E2E CH `DELETE /patients/{patientId}` | engine: wrong | Shows the after path and after access (E20). |
| operation deprecated, with a reason | SC± "Operation deprecated", E2E CH `GET /patients/search` | covered | `~d0 … \| +w:Deprecated`, `+a1 q:Use …` |
| path parameter renamed | SC± "Path parameter renamed", E2E CH `GET /patients/{patientId}` | engine: wrong | Operation line unmarked, spurious `+l:Patient` (E19). |
| summary changed | SC± "Summary, id and tags", E2E CH `GET /patients` | covered | `-t:List patients \| +t:List all patients` |
| operationId changed | SC± "Summary, id and tags", E2E CH `POST /appointments` | partly | `~a1 h:Operation \| -c:book \| +c:bookAppointment`: annotation from api-smart-diff, risky in the showcase (E27). |
| optional parameter added | SC± "Optional and required added", E2E CH `cursor` | covered | `+n0 n:cursor` |
| required parameter added | SC± "Optional and required added", E2E CH `X-Clinic-Id` | covered | `+b0 … \| P:Required` |
| parameter removed | SC± "Removed", E2E CH `page` | covered | `-b0 n:page` with its Range |
| required toggled | SC± "Required toggled", E2E CH `species` | covered | `~n0 n:species \| t:string \| -P:Required` |
| parameter moved between locations | SC± "Moved from query to header", E2E CH `apiVersion` to `X-Api-Version` | partly | Removed and added, without "moved to / from" notes (E28). |
| parameter serialization changed | SC± "How the value is written changed" | engine: unsupported | E7. |
| default and range changed | SC± "Deprecated, described, defaulted", JS± "Constraints", E2E CH `limit` | covered | `~b1 h:Default \| -c:20 \| +c:50` |
| enum values added and removed | JS± "Allowed values", E2E CH `species` | covered | `-e:bird \| +e:reptile` |
| type replaced | JS± "Type replaced", E2E CH `Patient.id` | covered | `-t:integer \| +t:string (UUID)` |
| nullable added | JS± "Became nullable", E2E CH `Patient.chip` | covered | `+t:or null` |
| property added, removed | JS± "Properties", E2E CH `Patient` | covered | |
| required property added | JS± "Required property added to a request", E2E CH `NewPatient.species` | covered | |
| deprecated parameter and property | SC± "Deprecated, described, defaulted", E2E CH `q`, `legacyCode` | covered | `+w:Deprecated` |
| request body became required | SC± "Body became required", E2E CH `POST /patients` | engine: wrong | With several media types before, nothing shows it (E10). |
| media type removed | SC± "Media type added, removed, replaced", E2E CH `POST /patients` | engine: wrong | `T=0 *!b4 application/json \| !b4 application/xml` (E10). |
| response added | SC± "Response added and removed", E2E CH `429`, `409` | covered | `R+n 429 Too Many Requests` |
| response status replaced | SC± "Status replaced", E2E CH `POST /patients` 200 to 201 | partly | Removed 200 and added 201 sections (E18). |
| response header added and removed | SC± "Header added and removed", E2E CH | covered | `+n1 n:Link`, `-n1 n:X-Total-Count` |
| oneOf variant added | JS± "Variant added", EC± "Variant added, segments", E2E CH | covered | `T=1 Checkup \| *!b2 Surgery \| +Vaccination` |
| schema added, removed | E2E CH `Vaccination`, `LegacyTag` | covered | `-u0 l:LegacyTag` (api-smart-diff leaves the removal unclassified) |
| servers and server variables changed | SC± "Server changed", E2E CH | engine: unsupported | E3. |
| global security changed | SC± "Scope added, alternative added", E2E CH `GET /patients` | engine: wrong | Access line unmarked (E6a). |
| operation security overrides the global one | SC± "Access added to a public operation", E2E CH `POST /appointments` | engine: wrong | Access line unmarked (E6b). |
| public operation secured | SC± "Access added to a public operation", E2E CH `GET /health` | engine: wrong | No Access line on either side (E6d). |
| info version changed | E2E CH | engine: unsupported | `1.8.0` to `2.0.0` appears nowhere; part of the overview (D1). |

## OpenAPI 3.1 (3.1.1)

Only what 3.1 adds or changes. E2E KS = `E2E/OpenAPI/3.1/Bookshop kitchen sink`, CH = `E2E/OpenAPI/3.1/Bookshop v4 to v5`.

| Construct | Spec | Stories | Status | Evidence |
| --- | --- | --- | --- | --- |
| info summary | [Info Object](https://spec.openapis.org/oas/v3.1.1.html#info-object) | E2E KS, CH | missing | Not read by the outline (D1). |
| license identifier (SPDX) | [License Object](https://spec.openapis.org/oas/v3.1.1.html#license-object) | E2E KS, CH (MIT to Apache-2.0) | engine: unsupported | E12, D1. |
| jsonSchemaDialect | [OpenAPI Object](https://spec.openapis.org/oas/v3.1.1.html#openapi-object) | E2E KS | missing | Nothing to show for the default dialect (D17). |
| paths optional, webhooks | [OpenAPI Object](https://spec.openapis.org/oas/v3.1.1.html#openapi-object) | SC "Callbacks and webhooks" (callback only), E2E KS `stockLow` | partly | `m:POST \| n:stockLow \| o:webhook \| t:…`; the showcase has no webhook reading (D5). |
| webhook added, removed, changed | — | E2E CH `orderCancelled`, `priceChanged`, `stockLow` | partly | Read like operations; no showcase case (D5). Webhooks inherit the global Access (D5). |
| components.pathItems, path item $ref | [Path Item Object](https://spec.openapis.org/oas/v3.1.1.html#path-item-object) | E2E KS `/books/{isbn}`, webhook `orderCancelled` | engine: unsupported | The outline has 4 endpoints and 1 webhook; `GET` / `DELETE /books/{isbn}` and `orderCancelled` are missing (E14). |
| mutualTLS | [Security Scheme Object](https://spec.openapis.org/oas/v3.1.1.html#security-scheme-object) | SC "Access that needs everything together" (client certificate), E2E KS, CH | engine: wrong | `x:mtls` (E4). |
| roles on non-OAuth schemes | [Security Requirement Object](https://spec.openapis.org/oas/v3.1.1.html#security-requirement-object) | E2E KS `partnerKey` | partly | `x:partnerKey (partner)`; the showcase has scopes as chips only (D6). |
| http scheme other than basic / bearer | [Security Scheme Object](https://spec.openapis.org/oas/v3.1.1.html#security-scheme-object) | E2E KS webhook `hmac` | engine: wrong | `x:hmac` (E4). |
| type arrays with null | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Required, optional, nullable", E2E KS, CH | covered | `t:string or null`, `-t:string \| +t:string or null`. |
| type array change severity | — | E2E CH `subtitle`, `dimensions` | engine: wrong | `~u1` while api-smart-diff says breaking / non-breaking (E21). |
| const | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Always one value", E2E KS, CH | covered | `h:Always \| c:book`, `~b2 h:Always \| -c:book \| +c:printed-book` |
| examples (array) | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Description and examples", E2E KS, CH | covered | `h:Examples \| c:tolkien \| c:"null"` |
| exclusiveMinimum / exclusiveMaximum as numbers | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Exclusive bounds and step", E2E KS, CH | covered | `e:> 1450 \| e:< 2100`, `-e:> 1450 \| +e:> 1500` |
| prefixItems | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Tuple", JS± "Tuple position added", E2E KS, CH | covered | `t:list of 2 positions`, `+n2 o:#3 \| t:number \| l:Depth` |
| `items: false` after prefixItems | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | E2E KS `dimensions` | engine: unsupported | No "no further positions" line (E16). |
| contains, minContains, maxContains | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Contains", E2E KS reviews | engine: unsupported | E16. |
| patternProperties | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Key rules", E2E KS `labels` | covered | `o:Keys matching \| c:^x- \| t:string` |
| propertyNames | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Key rules", E2E KS `labels` | engine: unsupported | E16. |
| if, then, else | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "If, then, else", E2E KS `Book` | engine: unsupported | E16. |
| dependentRequired, dependentSchemas | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Depends on", E2E KS `Book`, `Person` | engine: unsupported | E16. |
| unevaluatedProperties | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | E2E KS `Book` | engine: unsupported | E16, reading D13. |
| boolean schemas | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | JS "Any value, nothing allowed", E2E KS | covered | `t:any value`, `t:nothing allowed` |
| $dynamicRef, $dynamicAnchor | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | E2E KS `Tree` | engine: wrong | `n:children \| t:list of any value` instead of the recursive Tree (E16). |
| $id, $anchor, $comment | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | E2E KS | missing | Not shown; nothing designed (D17). |
| contentMediaType, contentEncoding | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#working-with-binary-data) | E2E KS `Review.body`, cover upload | partly | `h:Media type \| c:text/markdown`; no showcase case. |
| contentSchema | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | SC "Streaming item schema" (sent as JSON), E2E KS cover `meta` | engine: unsupported | E16. |
| media type without a schema | [Media Type Object](https://spec.openapis.org/oas/v3.1.1.html#media-type-object) | EC "Media type without a schema", E2E KS cover `image/png: {}` | engine: wrong | The chosen tab has no line at all (E26). |
| enum with null | [Schema Object](https://spec.openapis.org/oas/v3.1.1.html#schema-object) | E2E CH `orderCancelled.reason` | engine: wrong | `n:reason \| t:string` with `e:null` (E25). |
| Reference Object summary and description | [Reference Object](https://spec.openapis.org/oas/v3.1.1.html#reference-object) | E2E KS `cheapest`, `Location` header | engine: unsupported | `=_1 n:cheapest \| l:Price` without the description (E17). |
| status folded into a range (changes) | — | SC± "Status folded into a range", E2E CH `POST /orders` 422 to 4XX | engine: wrong | `R=_ 4XX Any client error :: Invalid order` unmarked (E18). |

## OpenAPI 3.2 (3.2.0)

Only what 3.2 adds or changes. E2E KS = `E2E/OpenAPI/3.2/Newsroom kitchen sink`, CH = `E2E/OpenAPI/3.2/Newsroom 1.0 to 1.1`. api-smart-diff 2.0 knows the 3.2 fields (it reports additionalOperations, style cookie and defaultMapping changes); the viewer's engine does not.

| Construct | Spec | Stories | Status | Evidence |
| --- | --- | --- | --- | --- |
| $self | [OpenAPI Object](https://spec.openapis.org/oas/v3.2.0.html#openapi-object) | E2E KS, CH | missing | Only local references are resolved; nothing to show (D17). |
| server name | [Server Object](https://spec.openapis.org/oas/v3.2.0.html#server-object) | E2E KS, CH (production to primary) | engine: unsupported | E3, D2. |
| QUERY method | [Path Item Object](https://spec.openapis.org/oas/v3.2.0.html#path-item-object) | SC "Every other method", E2E KS | covered | `m:QUERY \| n:/articles \| t:Search articles with a query document` |
| QUERY operation added | — | SC± "Operations on new methods", E2E CH | covered | `+n0 m:QUERY \| n:/articles \| t:Search articles` |
| additionalOperations | [Path Item Object](https://spec.openapis.org/oas/v3.2.0.html#path-item-object) | SC "Every other method", E2E KS `LINK`, `PURGE` | engine: unsupported | No entries (E15). |
| additionalOperations changed | — | SC± "Operations on new methods", E2E CH `GET /articles/{id}` | engine: wrong | Their changes are listed under `GET /articles/{id}` with no line (E15). |
| querystring parameter | [Parameter Locations](https://spec.openapis.org/oas/v3.2.0.html#parameter-locations) | E2E KS `GET /articles` | partly | `S_0 Query string :: 1 parameter` with the form fields; reading not designed, encoding ignored (D8). |
| style cookie | [Style Values](https://spec.openapis.org/oas/v3.2.0.html#style-values) | SC "Cookie style", E2E KS `prefs` | engine: unsupported | E7. |
| style changed form to cookie | — | SC± "Cookie style changed", E2E CH `lang` | engine: unsupported | `=_0 n:lang \| t:string` unmarked; api-smart-diff: breaking (E7). |
| response summary | [Response Object](https://spec.openapis.org/oas/v3.2.0.html#response-object) | E2E KS, CH | engine: unsupported | `R=_ 200 OK` for summary "Articles" (E22, D7). |
| response description optional | [Response Object](https://spec.openapis.org/oas/v3.2.0.html#response-object) | E2E KS `404` | covered | `R=_ 404 Not Found` with no subtitle. |
| itemSchema (sequential media types) | [Media Type Object](https://spec.openapis.org/oas/v3.2.0.html#media-type-object) | SC "Streaming item schema", EC "Streams", E2E KS `GET /live/{channel}` | engine: unsupported | `T=1 *text/event-stream \| application/jsonl` and nothing under it (E9). |
| itemSchema changed | — | SC± "Streamed item changed", E2E CH | engine: unsupported | `=_0 t:Body \| c:text/event-stream \| t:any value`, no marks (E9). |
| prefixEncoding, itemEncoding (multipart/mixed) | [Encoding By Position](https://spec.openapis.org/oas/v3.2.0.html#encoding-by-position) | E2E KS `POST /bundles` | engine: wrong | `Request body :: multipart/mixed · list of string · required` (E24), encoding ignored (E9, D9). |
| nested encoding (encoding, prefixEncoding, itemEncoding on Encoding Object) | [Encoding Object](https://spec.openapis.org/oas/v3.2.0.html#encoding-object) | — | engine: unsupported | Encoding is not read at all (E9). |
| components.mediaTypes, media type $ref | [Components Object](https://spec.openapis.org/oas/v3.2.0.html#components-object) | SC "Media type from components", E2E KS `GET /articles/{id}` | engine: unsupported | The application/json tab has no fields (E9). |
| Example dataValue, serializedValue | [Example Object](https://spec.openapis.org/oas/v3.2.0.html#example-object) | E2E KS `GET /articles` | engine: unsupported | E9, D10. |
| tag summary | [Tag Object](https://spec.openapis.org/oas/v3.2.0.html#tag-object) | E2E KS | engine: unsupported | Navigation labels stay the names (E23, D16). |
| tag parent | [Tag Object](https://spec.openapis.org/oas/v3.2.0.html#tag-object) | E2E KS, CH | engine: unsupported | `articles` and `live` stay at the root, `news` disappears (E23). |
| tag kind | [Tag Object](https://spec.openapis.org/oas/v3.2.0.html#tag-object) | E2E KS `beta` | engine: unsupported | The badge tag becomes a navigation group (E23). |
| discriminator defaultMapping | [Discriminator Object](https://spec.openapis.org/oas/v3.2.0.html#discriminator-object) | E2E KS, CH | engine: unsupported | E13, D11. |
| xml nodeType element, attribute | [XML Object](https://spec.openapis.org/oas/v3.2.0.html#xml-object) | SC "XML node types", E2E KS, CH | engine: unsupported | E13. |
| xml nodeType text, cdata, none | [XML Node Types](https://spec.openapis.org/oas/v3.2.0.html#xml-node-types) | E2E KS `Article.body` | engine: unsupported | E13, D12. |
| oauth2MetadataUrl | [Security Scheme Object](https://spec.openapis.org/oas/v3.2.0.html#security-scheme-object) | E2E KS, CH | engine: unsupported | D6. |
| deviceAuthorization flow | [OAuth Flows Object](https://spec.openapis.org/oas/v3.2.0.html#oauth-flows-object) | E2E KS `POST /device-login`, CH | engine: unsupported | `x:device (news:read)` (E4, D6). |
| deprecated security scheme | [Security Scheme Object](https://spec.openapis.org/oas/v3.2.0.html#security-scheme-object) | E2E KS `legacyKey`, CH | engine: unsupported | `x:legacyKey` with no mark (E4, D6). |
| license identifier, info summary | [Info Object](https://spec.openapis.org/oas/v3.2.0.html#info-object) | E2E KS | engine: unsupported | As in 3.1 (D1). |
| operation security overriding global (changes) | — | SC± "Access added to a public operation", E2E CH `POST /articles` | engine: wrong | `=_1 h:Access \| x:oauth (news:write)` unmarked (E6b). |
| response replaced 400 to 422 (changes) | — | SC± "Status replaced", E2E CH `POST /articles` | partly | `R-n 400 Bad Request` and `R+n 422 Unprocessable Content` (E18). |
| response description added (changes) | — | SC± "Description and example", E2E CH `201` | covered | `+a0 q:The article is live` |
| operation deprecated (changes) | — | SC± "Operation deprecated", E2E CH `GET /articles` | covered | `~d0 … \| +w:Deprecated` |
| enum value removed (changes) | — | JS± "Value removed", E2E CH `section` | covered | `~b1 h:Allowed \| e:world \| e:sport \| -e:weather` for the query parameter and the request body, `~n2` in the responses. |

## Engine findings

Each finding names the e2e document and the observed line DSL. Paths are under `test/e2e/specs/openapi/`; stories are under `E2E/OpenAPI/`.

1. **E1 Slicing reorders object members (every format).** `src/core/slice.ts` `sliceDocument` copies scalars and small containers into the copy when it visits them, but assigns larger containers only when they leave the queue (`parent[key] = copy`), so every member that holds a nested object or a long array moves to the end. 3.0 KS `Patient` is written `id, name, species, birthDate, weightKg, chip, tags, owner, notes, legacyCode, attributes` and reads `name, birthDate, weightKg, chip, owner, notes, legacyCode, id, species, tags, attributes`; `Filter` reads `field, value, op`. The same happens in the real pet store stories. Reserving the key at visit time (`copy[k] = undefined` before `queue.push`) keeps the order.
2. **E2 Swagger 2.0 is refused.** `src/formats/registry.ts` `detectFormat` throws `Swagger 2.0 is not supported: convert it to OpenAPI 3 first` for `2.0/kitchen-sink` and `2.0/changes`.
3. **E3 Servers are never read.** Document, path item and operation `servers`, server variables and (3.2) server names have no line and no entry. 3.0 KS `GET /calendar/{day}/{view}` has an operation server and shows none; in 3.0 CH the URL change `v1` to `v2` and the new variable value `ap` appear nowhere.
4. **E4 Access shows scheme keys, not words.** `operationView` writes the requirement keys: `x:oauth (clinic:write) + mutualCert` (3.0 KS `POST /appointments`, showcase reading `x:OAuth 2 with | c:… | o:and | x:…`), `x:basic | o:or | x:bearer | o:or | x:openId (invoices)` (3.0 KS `GET /invoices/{invoiceId}`), `x:mtls`, `x:hmac` (3.1 KS), `x:device (news:read)` and a deprecated `x:legacyKey` (3.2 KS). The schemes in `components.securitySchemes` are never looked up.
5. **E5 Empty security.** `security: []` (3.0 KS `GET /health`) produces no Access line, because `op.security ?? doc.security` keeps the empty list and the section needs a non-empty one; the showcase reads `x:public, no sign-in`. `security: [{}]` (3.0 KS `HEAD /health`) reads `h:Access | x:none`.
6. **E6 Security changes are not marked.** (a) A change of the global `security` is not attributed to operations: 3.0 CH `GET /patients` reads `=_1 h:Access | x:apiKey | o:or | x:oauth (clinic:read)` with no mark and no change in the entry's list, same for 3.1 CH `GET /books` (`mtls` alternative added). (b) Operation security that replaces the global one: 3.0 CH `POST /appointments` reads `=_1 h:Access | x:oauth (clinic:write)` while api-smart-diff reports breaking "[Added] security requirements `oauth` to operation `POST /appointments`, overriding the global security requirements"; same for 3.2 CH `POST /articles`. (c) A scheme added to a requirement: 3.1 CH `POST /orders` reads `=_1 h:Access | x:oauth (orders:write) + mtls`, api-smart-diff: breaking. (d) A public operation secured: 3.0 CH `GET /health` has no Access line on either side (the merged document keeps the removed `security: []`, see E5), api-smart-diff: breaking.
7. **E7 Parameter serialization is ignored.** `paramDialect` reads neither `style`, `explode`, `allowReserved`, `allowEmptyValue` nor the media type of a `content` parameter: 3.0 KS `GET /patients` reads `n:tag | t:list of string`, `n:ids | t:list of integer`, `n:filter | t:object`, `n:q | t:string`, `n:where | l:Filter` without the URL examples and notes of SC "Query styles" and EC "Empty value and reserved characters"; 3.2 KS cookie `prefs` has no `lang=en; theme=dark`; 3.2 CH `lang` style form to cookie reads `=_0 n:lang | t:string` while api-smart-diff reports breaking "[Replaced] `style` of cookie parameter `lang` from `form` to `cookie`".
8. **E8 Parameter and header components read as schema labels.** `paramDialect` pushes the last segment of the parameter's `$ref` as a type part: `n:limit | t:integer | l:Limit`, `n:cursor | t:string | l:Cursor`, `n:X-Rate-Limit-Remaining | t:integer | l:RateLimit` (3.0 KS), `n:Location | t:string (URL reference) | l:Location` (3.1 KS). §5.1 labels a reference by the target schema; the parameter component name is not a schema.
9. **E9 The media type level is not read.** The request and response nodes are `content[mt].schema ?? {}`: media type `example` and `examples` (3.0 KS `GET /patients`, `GET /patients/{patientId}` named, `$ref` and `externalValue`; 3.2 KS `dataValue` / `serializedValue`), `encoding` (3.0 KS photo upload: `n:photo | t:file | P:Required` with no Accepts, `meta` with no "sent as JSON part"), 3.2 `itemSchema` (3.2 KS `GET /live/{channel}`: `T=1 *text/event-stream | application/jsonl` and nothing below; 3.2 CH: `=_0 t:Body | c:text/event-stream | t:any value` with four changes in the list and no mark), `prefixEncoding` / `itemEncoding` and a media type `$ref` to `components.mediaTypes` (3.2 KS `GET /articles/{id}`: the chosen `application/json` tab shows no fields).
10. **E10 Request body changes behind a media type switch.** 3.0 CH `POST /patients`: `application/xml` was removed and the body became required. Observed `S_0 Request body :: required` (no mark) and `T=0 *!b4 application/json | !b4 application/xml`: the removed tab carries the json tab's change count instead of `-`, and the required change is not shown (with one media type a `Body … +P:Required` line is added).
11. **E11 Links and callbacks are not read.** 3.0 KS `GET /patients` (link `first`), `POST /patients` (link with `operationRef`), `POST /appointments` (inline callback and `components.callbacks`) show none of them; SC "Follow-up calls" and "Callbacks and webhooks" define the reading.
12. **E12 Document and path item text is not read.** `info.contact`, `license`, `termsOfService`, (3.1) `info.summary` and `license.identifier`, `externalDocs` everywhere, path item `summary` / `description` (3.0 KS `/patients`), tag `externalDocs`.
13. **E13 Schema keywords specific to OpenAPI.** `discriminator` (propertyName, mapping, 3.2 defaultMapping), `xml` (name, attribute, wrapped, 3.2 nodeType) and schema `externalDocs` are not read: 3.0 KS `Appointment.kind` reads `n:kind | t:one of | P:Required` + `T=2 *Checkup | Surgery` without the EC "Chosen by" line; `Patient` has no `element <patient>` and `id` no `attribute`.
14. **E14 Path item `$ref` (3.1 `components.pathItems`).** `buildOutline` reads `items[path][method]` without resolving `$ref`: in 3.1 KS `/books/{isbn}` and the webhook `orderCancelled` are references, and the outline has 4 endpoints and 1 webhook instead of 6 and 2.
15. **E15 `additionalOperations` (3.2).** `METHODS` stops at `query`, so `LINK` and `PURGE` of 3.2 KS `/articles/{id}` are not entries. In 3.2 CH, `entryOf` maps `/paths/~1articles~1{id}/additionalOperations/…` to every method of the path, so `GET /articles/{id}` lists "[Added] operation `LINK /articles/{id}`", "[Replaced] annotation (summary) of operation `PURGE …`", "[Removed] Response 204", "[Added] Response 202" with no line for any of them.
16. **E16 JSON Schema 2020-12 keywords.** Not read: `contains` / `minContains` / `maxContains` (3.1 KS reviews), `propertyNames`, `if` / `then` / `else`, `dependentRequired`, `dependentSchemas`, `unevaluatedProperties` (3.1 KS `Book`, `Person`), `contentSchema`, `items: false` after `prefixItems`. `$dynamicRef: '#node'` (3.1 KS `Tree`) reads `n:children | t:list of any value` instead of the recursion `↻ same fields as Tree`.
17. **E17 Reference Object `description` / `summary` (3.1).** 3.1 KS `GET /books` `cheapest: { $ref: Price, description: … }` reads `=_1 n:cheapest | l:Price` with Price's own details; the overriding description is dropped. The response header `Location` with a `$ref` and a description loses it too.
18. **E18 Status changes.** 3.1 CH `POST /orders`: api-smart-diff reports breaking "[Renamed] Response `422` to `4XX`", the lines show `R=_ 4XX Any client error :: Invalid order` with no mark (SC± "Status folded into a range" reads `>r0 -s:404 Not Found | +s:4XX Any client error`). 3.0 CH `POST /patients` 200 to 201 and 3.2 CH 400 to 422 read as a removed and an added response (api-smart-diff reports them so), where SC± "Status replaced" reads one replaced row.
19. **E19 Path parameter renamed.** 3.0 CH `/patients/{id}` to `/patients/{patientId}`: `=_0 m:GET | n:/patients/{patientId} | t:Get a patient` unmarked (SC± "Path parameter renamed": `>n0 m:GET | -n:/pets/{id} | +n:/pets/{petId}`), `~b0 n:patientId | -t:integer | +t:string (UUID)` without the rename, and a spurious `~u0 t:Body | c:application/json | +l:Patient` (both versions point at Patient; the before-side names are keyed by row ids that changed with the path).
20. **E20 Removed entries read shared parts of the after version.** 3.0 CH `DELETE /patients/{patientId}` (removed) shows the after path `n:/patients/{patientId}` while its parameter is `n:id`, and the after global Access `x:apiKey | o:or | x:oauth (clinic:read)` (before: `apiKey` only). 3.1 CH `GET /books/{isbn}/price` (removed) shows `-_1 q:ISBN-13 without dashes`, the description the component parameter got in the after version, and the after Access with `mtls`.
21. **E21 Unclassified line severities.** 3.1 CH: `~u1 n:subtitle | -t:string | +t:string or null` (api-smart-diff: breaking), `~u1 n:dimensions | -t:list of 2 positions | +t:list of 3 positions` (non-breaking), webhook `stockLow` `~u0 o:Body | c:application/json | +P:Required` (non-breaking).
22. **E22 Response summary (3.2).** `response()` titles a response by its status and the `description`; 3.2 KS `GET /articles` `200` (summary "Articles", no description) reads `R=_ 200 OK`, `GET /articles/{id}` `404` (summary "Not found") reads `R=_ 404 Not Found`.
23. **E23 Tags (3.2) and webhook security.** `tagGroups` builds the tree from `/` in tag names only: 3.2 KS `articles` and `live` (both `parent: news`) are root groups, `news` (no operations of its own) disappears, labels ignore `summary`, and the `kind: badge` tag `beta` is a navigation group. Webhooks get the global Access (`x:oauth (books:read) | o:or | x:mtls` on 3.1 CH webhooks), see D5.
24. **E24 Body phrase of a tuple body.** 3.2 KS `POST /bundles` (`prefixItems` Article + JPEG, `items` PNG) reads `S_0 Request body :: multipart/mixed · list of string · required`; the phrase comes from `items` alone.
25. **E25 Enum with null.** 3.1 CH webhook `orderCancelled` `reason: { enum: [customer, stock, null] }` reads `n:reason | t:string` with `h:Allowed | e:customer | e:stock | e:null`; the type word comes from the first value only.
26. **E26 Media type without a schema.** 3.1 KS `PUT /books/{isbn}/cover` `image/png: {}` is the chosen tab and nothing follows the switch; EC "Media type without a schema" reads a Body line.
27. **E27 operationId severity.** api-smart-diff classifies an operationId change as an annotation (3.0 CH `~a1 h:Operation | -c:book | +c:bookAppointment`); SC± "Summary, id and tags" shows it as risky because generated clients use it.
28. **E28 Moved parameters.** 3.0 CH `apiVersion` (query) to `X-Api-Version` (header) reads `-b0 n:apiVersion` and `+n0 n:X-Api-Version` with no "moved to / moved from" notes of SC± "Moved from query to header".
29. **E29 Required response headers.** 3.0 KS `Location` reads `P:Required`; SC "Success with headers and body" and "Created, no content" read a required response header as `P:Always sent`.
30. **E30 Ignored headers.** 3.0 KS `GET /invoices/{invoiceId}` `Accept` header reads `=_0 n:Accept | t:string` like any header; EC "Ignored headers" fades it with the reason.
31. **E31 Shared path parameters.** 3.0 KS `/patients/{patientId}` parameters are merged into every method without the note `o:from the path, all methods` of EC "Shared by the path, overridden by the operation".

## Needs a design decision

Constructs whose reading §5.1 does not settle. Each has a proposal; none was added to the showcase.

1. **D1 Document overview** (`info` title, summary, description, version, contact, license with SPDX identifier, termsOfService; 2.0 host / basePath). Proposal: an overview entry before the first group: a heading line with the title and the version as a chip, the summary as a note, the description, then labelled details one step in (`h:Contact`, `h:License | c:Apache-2.0`, `h:Terms`, `h:Docs`). In changes the version reads as a token change on the heading.
2. **D2 Servers and server variables** (document, path item, operation; 3.2 `name`). Proposal: `h:Server | c:<url>` with alternatives joined by `o:or` as in Access, the name as a note, variables one step in as fields (`n:region | t:string`, `h:Allowed | e:eu | e:us`, `h:Default | c:eu`). Documentation shows document servers on the overview and only overriding servers on the operation block.
3. **D3 Path item summary and description.** Proposal: shown on the path group in navigation, and on each operation of the path as a description line only when the operation has no description of its own.
4. **D4 externalDocs** (document, tag, operation, schema). Proposal: `h:Docs | x:<description> | c:<url>` one step in under the owner line.
5. **D5 Webhooks (3.1).** Proposal: the engine's operation line `m:POST | n:stockLow | o:webhook | t:<summary>` plus a caption like callbacks ("we call the URL you registered"); global `security` does not apply to webhooks (the provider sends them), only webhook-level security is shown.
6. **D6 Security scheme details.** OAuth flows with their URLs, refresh URL, scope descriptions, 3.2 `deviceAuthorization` and `oauth2MetadataUrl`, scheme descriptions, 3.1 roles on non-OAuth schemes, 3.2 `deprecated` schemes. Proposal: the operation Access line stays short (words and scope chips, roles as chips like scopes, a deprecated scheme struck through with a Deprecated badge); the schemes get a section on the overview with one line per scheme and its flows as details (`h:Token URL | c:…`, `h:Scopes | e:…`).
7. **D7 Response summary (3.2).** Proposal: the summary is the short text after the status (`200 OK :: Articles`), the description becomes a description line under it when both are given.
8. **D8 querystring parameter (3.2).** Proposal: a bar `Query string` with the media type in words (`URL-encoded form`), the fields at the top level, and no parameter name (it is not serialized).
9. **D9 Positional multipart (3.2 prefixEncoding / itemEncoding, multipart/mixed).** Proposal: parts read as tuple positions with their part details: `o:#1 | l:Article | o:sent as JSON part`, `o:#2 | t:file | h:Accepts | c:image/jpeg`, `o:Each further part | t:file | h:Accepts | c:image/png`.
10. **D10 Example forms** (3.2 `dataValue`, `serializedValue`, `externalValue`). Proposal: named example tabs as in SC "Named examples"; `dataValue` reads like `value`; `serializedValue` is shown verbatim as code under "Sent as"; `externalValue` is a link "example at <url>".
11. **D11 Discriminator defaultMapping (3.2) and a discriminator on an allOf parent.** Proposal: `h:Chosen by | n:kind | o:otherwise Embed`; on a parent schema whose discriminator works through allOf, `h:Chosen by | n:type | x:Checkup, Surgery` naming the schemas that extend it.
12. **D12 XML nodeType text, cdata, none; namespace and prefix.** Proposal: notes `o:text content`, `o:CDATA`, nothing for `none`; namespace prefix in the element name `o:element <atom:entry>`.
13. **D13 unevaluatedProperties / unevaluatedItems.** Proposal: read like additionalProperties (`o:No other keys allowed`, `o:Other keys:`), noting that fields of every combined part count as known.
14. **D14 Swagger 2.0.** Proposal: read every 2.0 construct as its 3.0 equivalent (body parameter as Request body, formData as form or multipart body fields, consumes / produces as media types, collectionFormat as the produced URL like styles, host + basePath + schemes as Server, securityDefinitions as Access words); this needs the engine to accept 2.0 first (E2).
15. **D15 Link and callback details beyond the showcase** (link `operationRef`, `requestBody`, `server`; callback by `$ref`). Proposal: `operationRef` reads like `operationId` (the target's operation line), `requestBody` as `x:body = <expression>`, a link server as `h:Server`.
16. **D16 Tag hierarchy (3.2).** Proposal: `parent` builds the navigation tree (the slash convention stays for older documents), `summary` is the label, tags of kind `nav` (or without kind) form navigation, other kinds (`badge`, `audience`) become chips on the operation line.
17. **D17 Identifiers and comments** (`$self`, `jsonSchemaDialect`, `$id`, `$anchor`, `$comment`). Proposal: not shown, except a `jsonSchemaDialect` other than the OpenAPI default, which gets an overview detail `h:Schema dialect | c:<uri>`.
