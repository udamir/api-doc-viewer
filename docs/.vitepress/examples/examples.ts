import type { ApiInput } from '../../../src/core/types'
import { generatedText, generatedHugeText } from './gen-client'
import { cyclicSdl, dereference, generateCyclicPair } from './generate-cyclic'

export interface Example {
  id: string
  label: string
  group: string
  before?: () => ApiInput | Promise<ApiInput>
  after: () => ApiInput | Promise<ApiInput>
  labels?: [string, string]
}

const petsBefore = `openapi: 3.1.0
info:
  title: Pet store
  version: 1.4.0
  description: |
    Sample API for the **api-viewer** prototype. Pets, owners and a recursive \`Category\` tree.
tags:
  - name: pets
    description: Everything about pets
  - name: owners
  - name: pets/photos
paths:
  /pets:
    get:
      tags: [pets]
      summary: List pets
      operationId: listPets
      parameters:
        - name: limit
          in: query
          description: How many items to return at one time (max 100)
          schema: { type: integer, format: int32, maximum: 100 }
        - name: kind
          in: query
          schema: { $ref: '#/components/schemas/Kind' }
      responses:
        '200':
          description: A paged array of pets
          headers:
            x-next:
              description: A link to the next page of responses
              schema: { type: string }
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Pet' }
        '400': { $ref: '#/components/responses/BadRequest' }
        default: { $ref: '#/components/responses/UnexpectedError' }
    post:
      tags: [pets]
      summary: Create a pet
      operationId: createPet
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/NewPet' }
      responses:
        '201':
          description: Created
          headers:
            Location:
              description: The URL of the new pet
              schema: { type: string, format: uri }
        '400': { $ref: '#/components/responses/BadRequest' }
        '409':
          description: A pet with this name already exists
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
        '422':
          description: The pet failed validation
          content:
            application/json:
              schema: { $ref: '#/components/schemas/ValidationError' }
        default: { $ref: '#/components/responses/UnexpectedError' }
  /pets/{petId}:
    parameters:
      - name: petId
        in: path
        required: true
        schema: { type: string }
    get:
      tags: [pets]
      summary: Info for a specific pet
      operationId: showPetById
      responses:
        '200':
          description: Expected response to a valid request
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
        default: { $ref: '#/components/responses/UnexpectedError' }
    delete:
      tags: [pets]
      summary: Delete a pet
      operationId: deletePet
      responses:
        '204': { description: Deleted }
        '404': { $ref: '#/components/responses/NotFound' }
        default: { $ref: '#/components/responses/UnexpectedError' }
  /pets/{petId}/photos:
    get:
      tags: [pets/photos]
      summary: List photos of a pet
      parameters:
        - { name: petId, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: Photos
          content:
            application/json:
              schema: { type: array, items: { type: string, format: uri } }
        '404': { $ref: '#/components/responses/NotFound' }
  /owners/{ownerId}:
    get:
      tags: [owners]
      summary: Get an owner
      parameters:
        - { name: ownerId, in: path, required: true, schema: { type: integer } }
      responses:
        '200':
          description: The owner
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Owner' }
        '404': { $ref: '#/components/responses/NotFound' }
        default: { $ref: '#/components/responses/UnexpectedError' }
components:
  responses:
    BadRequest:
      description: The request is malformed
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
    NotFound:
      description: The resource was not found
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
    UnexpectedError:
      description: unexpected error
      headers:
        x-request-id: { $ref: '#/components/headers/RequestId' }
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
  headers:
    RequestId:
      description: The id of the request, for support
      schema: { type: string }
  schemas:
    Kind:
      type: string
      enum: [dog, cat, bird]
    Pet:
      type: object
      required: [id, name]
      properties:
        id: { type: integer, format: int64, readOnly: true }
        name: { type: string, maxLength: 100, description: The pet's name }
        kind: { $ref: '#/components/schemas/Kind' }
        tag: { type: string }
        category: { $ref: '#/components/schemas/Category' }
        owner: { $ref: '#/components/schemas/Owner' }
        vaccinated: { type: boolean, default: false }
    NewPet:
      type: object
      required: [name]
      properties:
        name: { type: string }
        kind: { $ref: '#/components/schemas/Kind' }
        tag: { type: string }
    Category:
      type: object
      description: A category tree (recursive)
      properties:
        name: { type: string }
        children:
          type: array
          items: { $ref: '#/components/schemas/Category' }
    Owner:
      type: object
      properties:
        id: { type: integer }
        email: { type: string, format: email }
        contact:
          oneOf:
            - { type: object, title: Phone, properties: { phone: { type: string, pattern: '^\\+[0-9]+$' } } }
            - { type: object, title: Address, properties: { street: { type: string }, city: { type: string } } }
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: integer, format: int32 }
        message: { type: string }
    ValidationError:
      type: object
      required: [message, fields]
      properties:
        message: { type: string }
        fields:
          type: array
          items:
            type: object
            properties:
              name: { type: string, description: The invalid field }
              reason: { type: string }
`

const petsAfter = `openapi: 3.1.0
info:
  title: Pet store
  version: 2.0.0
  description: |
    Sample API for the **api-viewer** prototype. Pets, owners and a recursive \`Category\` tree.

    Version 2 adds owners' pets and paging cursors.
tags:
  - name: pets
    description: Everything about pets
  - name: owners
  - name: pets/photos
paths:
  /pets:
    get:
      tags: [pets]
      summary: List pets
      operationId: listPets
      parameters:
        - name: limit
          in: query
          description: How many items to return at one time (max 50)
          schema: { type: integer, format: int32, maximum: 50 }
        - name: kind
          in: query
          required: true
          schema: { $ref: '#/components/schemas/Kind' }
        - name: cursor
          in: query
          schema: { type: string }
      responses:
        '200':
          description: A paged array of pets
          headers:
            x-next:
              description: A link to the next page of responses
              schema: { type: string, format: uri }
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Pet' }
        '400': { $ref: '#/components/responses/BadRequest' }
        default: { $ref: '#/components/responses/UnexpectedError' }
    post:
      tags: [pets]
      summary: Create a pet
      operationId: createPet
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/NewPet' }
      responses:
        '201':
          description: Created
          headers:
            Location:
              description: The URL of the new pet
              schema: { type: string, format: uri }
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
        '400': { $ref: '#/components/responses/BadRequest' }
        '409':
          description: A pet with this name already exists for this owner
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
        default: { $ref: '#/components/responses/UnexpectedError' }
  /pets/{petId}:
    parameters:
      - name: petId
        in: path
        required: true
        schema: { type: string, format: uuid }
    get:
      tags: [pets]
      summary: Info for a specific pet
      operationId: showPetById
      responses:
        '200':
          description: Expected response to a valid request
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
        '404': { $ref: '#/components/responses/NotFound' }
        default: { $ref: '#/components/responses/UnexpectedError' }
  /pets/{petId}/photos:
    get:
      tags: [pets/photos]
      summary: List photos of a pet
      deprecated: true
      parameters:
        - { name: petId, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: Photos
          content:
            application/json:
              schema: { type: array, items: { type: string, format: uri } }
        '404': { $ref: '#/components/responses/NotFound' }
  /owners/{ownerId}:
    get:
      tags: [owners]
      summary: Get an owner
      parameters:
        - { name: ownerId, in: path, required: true, schema: { type: integer } }
      responses:
        '200':
          description: The owner
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Owner' }
        '404': { $ref: '#/components/responses/NotFound' }
        default: { $ref: '#/components/responses/UnexpectedError' }
  /owners/{ownerId}/pets:
    get:
      tags: [owners]
      summary: List an owner's pets
      parameters:
        - { name: ownerId, in: path, required: true, schema: { type: integer } }
      responses:
        '200':
          description: Pets of the owner
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/Pet' } }
        '404': { $ref: '#/components/responses/NotFound' }
        default: { $ref: '#/components/responses/UnexpectedError' }
components:
  responses:
    BadRequest:
      description: The request is malformed or failed validation
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
    NotFound:
      description: The resource was not found
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
    UnexpectedError:
      description: unexpected error
      headers:
        x-request-id: { $ref: '#/components/headers/RequestId' }
        Retry-After:
          description: Seconds to wait before retrying
          schema: { type: integer }
      content:
        application/json:
          schema: { $ref: '#/components/schemas/Error' }
  headers:
    RequestId:
      description: The id of the request, for support
      schema: { type: string, format: uuid }
  schemas:
    Kind:
      type: string
      enum: [dog, cat, fish]
    Pet:
      type: object
      required: [id, name, kind]
      properties:
        id: { type: string, format: uuid, readOnly: true }
        name: { type: string, maxLength: 60, description: The pet's name, as shown on the collar }
        kind: { $ref: '#/components/schemas/Kind' }
        category: { $ref: '#/components/schemas/Category' }
        owner: { $ref: '#/components/schemas/Owner' }
        vaccinated: { type: boolean, default: false }
        birthDate: { type: string, format: date }
    NewPet:
      type: object
      required: [name, kind]
      properties:
        name: { type: string }
        kind: { $ref: '#/components/schemas/Kind' }
        tag: { type: string, deprecated: true }
    Category:
      type: object
      description: A category tree (recursive)
      properties:
        name: { type: string }
        children:
          type: array
          items: { $ref: '#/components/schemas/Category' }
    Owner:
      type: object
      properties:
        id: { type: integer }
        email: { type: string, format: email }
        contact:
          oneOf:
            - { type: object, title: Phone, properties: { phone: { type: string, pattern: '^\\+[0-9]{6,}$' } } }
            - { type: object, title: Address, properties: { street: { type: string }, city: { type: string }, zip: { type: string } } }
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: string, description: 'A machine-readable code, e.g. NOT_FOUND' }
        message: { type: string }
        details: { type: array, items: { type: string }, description: What was wrong, one line per field }
`

const asyncBefore = `asyncapi: 3.0.0
info:
  title: Account service
  version: 1.0.0
  description: Events of user accounts.
channels:
  userSignedUp:
    address: user/signedup
    messages:
      UserSignedUp: { $ref: '#/components/messages/UserSignedUp' }
  userDeleted:
    address: user/deleted
    messages:
      UserDeleted: { $ref: '#/components/messages/UserDeleted' }
operations:
  onUserSignedUp:
    action: receive
    summary: A user signed up
    channel: { $ref: '#/channels/userSignedUp' }
  sendUserDeleted:
    action: send
    channel: { $ref: '#/channels/userDeleted' }
components:
  messages:
    UserSignedUp:
      name: UserSignedUp
      contentType: application/json
      payload:
        type: object
        required: [id]
        properties:
          id: { type: string }
          displayName: { type: string }
          email: { type: string, format: email }
    UserDeleted:
      payload:
        type: object
        properties:
          id: { type: string }
`
const asyncAfter = `asyncapi: 3.0.0
info:
  title: Account service
  version: 1.1.0
  description: Events of user accounts.
channels:
  userSignedUp:
    address: user/signed-up
    messages:
      UserSignedUp: { $ref: '#/components/messages/UserSignedUp' }
  userDeleted:
    address: user/deleted
    messages:
      UserDeleted: { $ref: '#/components/messages/UserDeleted' }
operations:
  onUserSignedUp:
    action: receive
    summary: A user signed up
    channel: { $ref: '#/channels/userSignedUp' }
  sendUserDeleted:
    action: send
    channel: { $ref: '#/channels/userDeleted' }
components:
  messages:
    UserSignedUp:
      name: UserSignedUp
      contentType: application/json
      headers:
        type: object
        properties:
          correlationId: { type: string }
      payload:
        type: object
        required: [id, email]
        properties:
          id: { type: string, format: uuid }
          displayName: { type: string }
          email: { type: string, format: email }
          locale: { type: string, enum: [en, de, fr] }
    UserDeleted:
      payload:
        type: object
        properties:
          id: { type: string }
          reason: { type: string }
`

const gqlBefore = `"""A library API"""
type Query {
  "Books in the catalog"
  books(limit: Int = 20, after: String): [Book!]!
  book(id: ID!): Book
  author(id: ID!): Author
}
type Mutation {
  addBook(input: BookInput!): Book!
}
type Book {
  id: ID!
  title: String
  genre: Genre
  author: Author!
  pages: Int @deprecated(reason: "use pageCount")
}
type Author {
  id: ID!
  name: String!
  books: [Book!]!
}
enum Genre { FICTION SCIENCE HISTORY }
input BookInput {
  title: String!
  authorId: ID!
}
union SearchResult = Book | Author
`
const gqlAfter = `"""A library API"""
type Query {
  "Books in the catalog"
  books(limit: Int = 20, after: String, genre: Genre!): [Book!]!
  book(id: ID!): Book
  author(id: ID!): Author
  search(text: String!): [SearchResult!]!
}
type Mutation {
  addBook(input: BookInput!): Book!
}
type Book {
  id: ID!
  title: String!
  genre: Genre
  author: Author!
  pageCount: Int
  publishedAt: String
}
type Author {
  id: ID!
  name: String!
  books(first: Int): [Book!]!
}
enum Genre { FICTION SCIENCE POETRY }
input BookInput {
  title: String!
  authorId: ID!
  genre: Genre
}
union SearchResult = Book | Author
`

const protoBefore = `syntax = "proto3";
package shop.v1;

// The shop service.
service Shop {
  // Get one order.
  rpc GetOrder(GetOrderRequest) returns (Order);
  rpc ListOrders(ListOrdersRequest) returns (ListOrdersResponse);
}

message GetOrderRequest {
  string id = 1;
}

message ListOrdersRequest {
  int32 page_size = 1;
  string page_token = 2;
}

message ListOrdersResponse {
  repeated Order orders = 1;
  string next_page_token = 2;
}

// An order.
message Order {
  string id = 1;
  string customer = 2;
  int32 total_cents = 3;
  Status status = 4;
  map<string, string> labels = 5;
  repeated Item items = 6;
}

message Item {
  string sku = 1;
  int32 quantity = 2;
}

enum Status {
  STATUS_UNSPECIFIED = 0;
  STATUS_OPEN = 1;
  STATUS_SHIPPED = 2;
}
`
const protoAfter = `syntax = "proto3";
package shop.v1;

// The shop service.
service Shop {
  // Get one order.
  rpc GetOrder(GetOrderRequest) returns (Order);
  rpc ListOrders(ListOrdersRequest) returns (stream ListOrdersResponse);
  rpc CancelOrder(CancelOrderRequest) returns (Order);
}

message GetOrderRequest {
  string id = 1;
  bool include_items = 2;
}

message ListOrdersRequest {
  int32 page_size = 1;
  string page_token = 2;
}

message ListOrdersResponse {
  repeated Order orders = 1;
  string next_page_token = 2;
}

message CancelOrderRequest {
  string id = 1;
  string reason = 2;
}

// An order.
message Order {
  string id = 1;
  string customer_id = 2;
  int64 total_cents = 3;
  Status status = 4;
  map<string, string> labels = 5;
  repeated Item items = 6;
}

message Item {
  string sku = 1;
  int32 quantity = 2;
  optional string note = 3;
}

enum Status {
  STATUS_UNSPECIFIED = 0;
  STATUS_OPEN = 1;
  STATUS_SHIPPED = 2;
  STATUS_CANCELLED = 3;
}
`

// ---- gRPC streams: a bidirectional stream whose messages carry a top-level oneof (examples per member)
const grpcBefore = `syntax = "proto3";
package transport.v1;

import "google/protobuf/timestamp.proto";
import "google/protobuf/duration.proto";

// The transport between a client and the bridge.
service TransportService {
  // One stream each way: the client's requests, the server's replies and events.
  rpc DeliveryMessage(stream ClientMessage) returns (stream ServerMessage);
  // Read a session.
  rpc GetSession(GetSessionRequest) returns (Session);
}

message ClientMessage {
  // required; max len 40; unique (like UUID)
  string request_id = 1;
  oneof payload {
    AuthReq auth = 2;
    PingReq ping = 3;
    SubscribeReq subscribe = 4;
  }
}

message AuthReq {
  string client_id = 1;
  string client_secret = 2;
  bool require_trading = 3;
}

message PingReq {
  google.protobuf.Timestamp sent_at = 1;
}

message SubscribeReq {
  repeated string symbols = 1;
  Depth depth = 2;
}

enum Depth {
  DEPTH_TOP = 0;
  DEPTH_FULL = 1;
}

message ServerMessage {
  string request_id = 1;
  oneof payload {
    AuthRes auth = 2;
    Quote quote = 3;
    Error error = 4;
  }
}

message AuthRes {
  bool trading_enabled = 1;
  google.protobuf.Duration expires_in = 2;
}

message Quote {
  string symbol = 1;
  double bid = 2;
  double ask = 3;
  int64 volume = 4;
  bytes raw = 5;
}

message Error {
  int32 code = 1;
  string message = 2;
}

message GetSessionRequest {
  string id = 1;
}

message Session {
  string id = 1;
  map<string, string> labels = 2;
  repeated Session children = 3;
}
`
const grpcAfter = grpcBefore
  .replace('    SubscribeReq subscribe = 4;\n', '    SubscribeReq subscribe = 4;\n    CancelReq cancel = 5;\n')
  .replace('message AuthReq {', 'message CancelReq {\n  string subscription_id = 1;\n}\n\nmessage AuthReq {')
  .replace('  int64 volume = 4;\n', '  int64 volume = 4;\n  google.protobuf.Timestamp at = 6;\n')

// ---- the pet store with examples: the same two versions, with a request example, response examples and named
// examples that change between them (a value edited, a property added, an item moved, a named example renamed), on
// the success responses and the error responses alike
const GET_PET = `      summary: Info for a specific pet
      operationId: showPetById
      responses:
        '200':
          description: Expected response to a valid request
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }`
const POST_PET = `            schema: { $ref: '#/components/schemas/NewPet' }`
const LIST_PETS = `              schema:
                type: array
                items: { $ref: '#/components/schemas/Pet' }
        default:`
const withExamples = (text: string, add: [string, string][]) => add.reduce((t, [at, more]) => t.replace(at, at + more), text)
/** adds `yaml` (an example or named examples) under the JSON body's `schema:` that follows `header`, at that schema's indent */
const withResponseExamples = (text: string, add: [string, string][]) =>
  add.reduce((t, [header, yaml]) => {
    const h = t.indexOf(header)
    if (h < 0) throw new Error(`no ${header}`)
    const s = t.indexOf('schema:', t.indexOf('application/json:', h))
    const pad = ' '.repeat(s - t.lastIndexOf('\n', s) - 1)
    const e = t.indexOf('\n', s)
    return (
      t.slice(0, e) +
      yaml
        .split('\n')
        .map((l) => `\n${pad}${l}`)
        .join('') +
      t.slice(e)
    )
  }, text)
const petsExBefore = withResponseExamples(
  withExamples(petsBefore, [
    [POST_PET, `\n            example: { name: Rex, kind: dog, tag: good boy }`],
    [
      GET_PET,
      `
              examples:
                dog:
                  summary: A dog
                  value: { id: 10, name: Rex, kind: dog, tag: good boy, vaccinated: false, owner: { id: 7, email: ann@example.com } }
                bird:
                  value: { id: 11, name: Tweety, kind: bird, vaccinated: true }`,
    ],
    [
      LIST_PETS.replace('\n        default:', ''),
      `
              example:
                - { id: 10, name: Rex, kind: dog }
                - { id: 11, name: Tweety, kind: bird }
                - { id: 12, name: Tom, kind: cat }`,
    ],
  ]),
  [
    ["        '409':", 'example: { code: 409, message: A pet named Rex already exists }'],
    [
      "        '422':",
      `example:
  message: The pet failed validation
  fields:
    - { name: name, reason: must not be empty }
    - { name: kind, reason: must be one of dog, cat, bird }`,
    ],
    ['    BadRequest:', "example: { code: 400, message: 'limit must be at most 100' }"],
    ['    NotFound:', 'example: { code: 404, message: Pet 42 not found }'],
    [
      '    UnexpectedError:',
      `examples:
  timeout:
    summary: The database timed out
    value: { code: 503, message: Try again later }
  internal:
    value: { code: 500, message: Internal error }`,
    ],
  ],
)
const petsExAfter = withResponseExamples(
  withExamples(petsAfter, [
    [POST_PET, `\n            example: { name: Rex, kind: dog }`],
    [
      GET_PET,
      `
              examples:
                dog:
                  summary: A dog
                  value: { id: 3fa85f64-5717-4562-b3fc-2c963f66afa6, name: Rex, kind: dog, vaccinated: true, owner: { id: 7, email: ann@example.org }, birthDate: '2021-04-01' }
                parrot:
                  value: { id: 11, name: Tweety, kind: bird, vaccinated: true }`,
    ],
    [
      LIST_PETS.replace('\n        default:', ''),
      `
              example:
                - { id: 12, name: Tom, kind: cat }
                - { id: 10, name: Rex, kind: dog, vaccinated: true }
                - { id: 13, name: Nemo, kind: fish }`,
    ],
  ]),
  [
    ["        '201':", 'example: { id: 3fa85f64-5717-4562-b3fc-2c963f66afa6, name: Rex, kind: dog, vaccinated: false }'],
    ["        '409':", 'example: { code: NAME_TAKEN, message: A pet named Rex already exists for owner 7 }'],
    [
      '    BadRequest:',
      `example:
  code: BAD_REQUEST
  message: The request failed validation
  details: ['limit: must be at most 50', 'kind: required']`,
    ],
    ['    NotFound:', 'example: { code: NOT_FOUND, message: Pet 3fa85f64-5717-4562-b3fc-2c963f66afa6 not found }'],
    [
      '    UnexpectedError:',
      `examples:
  unavailable:
    summary: The database timed out
    value: { code: UNAVAILABLE, message: Try again later, details: [retry after 30 s] }
  internal:
    value: { code: INTERNAL, message: Internal error }`,
    ],
  ],
)

export const EXAMPLES: Example[] = [
  {
    id: 'openapi',
    label: 'Pet store (OpenAPI 3.1)',
    group: 'Changes',
    before: () => ({ text: petsBefore, name: 'pets-v1.yaml' }),
    after: () => ({ text: petsAfter, name: 'pets-v2.yaml' }),
    labels: ['v1.4.0', 'v2.0.0'],
  },
  {
    id: 'openapi-examples',
    label: 'Pet store with examples (OpenAPI 3.1)',
    group: 'Changes',
    before: () => ({ text: petsExBefore, name: 'pets-v1.yaml' }),
    after: () => ({ text: petsExAfter, name: 'pets-v2.yaml' }),
    labels: ['v1.4.0', 'v2.0.0'],
  },
  {
    id: 'asyncapi',
    label: 'Account events (AsyncAPI 3.0)',
    group: 'Changes',
    before: () => ({ text: asyncBefore }),
    after: () => ({ text: asyncAfter }),
    labels: ['1.0.0', '1.1.0'],
  },
  {
    id: 'graphql',
    label: 'Library (GraphQL SDL)',
    group: 'Changes',
    before: () => ({ graphql: gqlBefore }),
    after: () => ({ graphql: gqlAfter }),
    labels: ['main', 'feature'],
  },
  {
    id: 'proto',
    label: 'Shop (Protocol Buffers)',
    group: 'Changes',
    before: () => ({ proto: { 'shop/v1/shop.proto': protoBefore } }),
    after: () => ({ proto: { 'shop/v1/shop.proto': protoAfter } }),
    labels: ['v1', 'v1-next'],
  },
  {
    id: 'grpc',
    label: 'Transport (gRPC streams)',
    group: 'Changes',
    before: () => ({ proto: { 'transport/v1/transport.proto': grpcBefore } }),
    after: () => ({ proto: { 'transport/v1/transport.proto': grpcAfter } }),
    labels: ['v1', 'v1-next'],
  },
  ...[300, 2000, 6000].map((n) => ({
    id: `big-${n}`,
    label: `Generated OpenAPI, ${n.toLocaleString()} operations`,
    group: 'Performance',
    before: async () => ({ text: (await generatedText(n)).before, name: 'base.json' }),
    after: async () => ({ text: (await generatedText(n)).after, name: 'changed.json' }),
    labels: ['base', 'changed'] as [string, string],
  })),
  ...[
    { id: 'huge-op-20k', label: 'One huge PUT, entity of ~19k schema nodes', size: { breadth: 150, depth: 5, fanout: 9 } },
    { id: 'huge-op-100k', label: 'One huge PUT, entity of ~100k schema nodes', size: { breadth: 300, depth: 5, fanout: 12 } },
  ].map(({ id, label, size }) => ({
    id,
    label,
    group: 'Huge operation',
    before: async () => ({ text: (await generatedHugeText(size)).before, name: 'entity-v1.json' }),
    after: async () => ({ text: (await generatedHugeText(size)).after, name: 'entity-v2.json' }),
    labels: ['v1', 'v2'] as [string, string],
  })),
  {
    id: 'cyclic',
    label: '30 mutually recursive schemas ($ref)',
    group: 'Cycles',
    before: () => ({ document: generateCyclicPair().before }),
    after: () => ({ document: generateCyclicPair().after }),
    labels: ['v1', 'v2'],
  },
  {
    id: 'cyclic-deref',
    label: 'Same, dereferenced (real object cycles)',
    group: 'Cycles',
    before: () => ({ document: dereference(generateCyclicPair().before) }),
    after: () => ({ document: dereference(generateCyclicPair().after) }),
    labels: ['v1', 'v2'],
  },
  {
    id: 'cyclic-graphql',
    label: '30 mutually recursive GraphQL types',
    group: 'Cycles',
    before: () => ({ graphql: cyclicSdl() }),
    after: () => ({ graphql: cyclicSdl(30, 4, true) }),
    labels: ['v1', 'v2'],
  },
  { id: 'docs-openapi', label: 'Pet store, docs only', group: 'Documentation', after: () => ({ text: petsAfter }) },
  { id: 'docs-graphql', label: 'Library, docs only', group: 'Documentation', after: () => ({ graphql: gqlAfter }) },
  { id: 'docs-proto', label: 'Shop, docs only', group: 'Documentation', after: () => ({ proto: { 'shop/v1/shop.proto': protoAfter } }) },
  {
    id: 'docs-grpc',
    label: 'Transport (gRPC streams), docs only',
    group: 'Documentation',
    after: () => ({ proto: { 'transport/v1/transport.proto': grpcAfter } }),
  },
  {
    id: 'docs-big',
    label: 'Generated OpenAPI 6,000 operations, docs only',
    group: 'Documentation',
    after: async () => ({ text: (await generatedText(6000)).after, name: 'changed.json' }),
  },
]
