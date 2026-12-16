// Links in descriptions (the demo's `docs-links` example, the description-links stories): an OpenAPI file and a
// Protobuf file whose descriptions name ticket ids (`AV-12`, linked by DOCS_LINK_RULES) and schemas in code spans,
// in their own file and across files (`shop.v1.Order`), with names that stay plain (unknown, ambiguous, inside code).
import type { ApiFile } from '../../../src/core/files'
import type { LinkRule } from '../../../src'

/** the demo's rule: `AV-123` opens that issue of the project's repository */
export const DOCS_LINK_RULES: LinkRule[] = [
  { pattern: '\\bAV-(\\d+)\\b', href: 'https://github.com/udamir/api-doc-viewer/issues/$1', title: 'Issue $1' },
]

const pets = (v2: boolean) => `openapi: 3.1.0
info:
  title: Pet store
  version: ${v2 ? '2.0.0' : '1.4.0'}
  description: |
    Pets and the orders that bought them (AV-3). A pet is a \`Pet\`; its order a \`shop.v1.Order\` in orders.proto.
paths:
  /pets:
    post:
      operationId: createPet
      summary: Create a pet
      tags: [pets]
      description: Registers a new pet. Tracked in ${v2 ? 'AV-11 and AV-207' : 'AV-11'}; see \`Pet\` for the stored shape.
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/NewPet' }
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
        '400':
          description: The pet is invalid; the body is an \`Error\` (AV-58).
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
        '409':
          description: A pet with this name exists already. ${v2 ? 'Rename it or update the existing `Pet` (AV-212).' : 'Rename it.'}
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
  /pets/{petId}:
    get:
      operationId: getPet
      summary: Get a pet
      tags: [pets]
      description: |
        Kinds of links: plain code \`limit\`, a schema \`Pet\`, a ticket AV-42 and a [web link](https://example.com/pets).
      parameters:
        - name: petId
          in: path
          required: true
          description: The pet's id. Never linked inside code \`AV-42\`, inside a link [AV-43](https://example.com/AV-43) or in a URL https://example.com/AV-44.
          schema: { type: string }
      responses:
        '200':
          description: The pet
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
        '404':
          description: No pet with this id; the body is an \`Error\` (AV-42).
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
        default:
          description: An unexpected \`Error\`.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
components:
  schemas:
    NewPet:
      type: object
      required: [name]
      properties:
        name:
          type: string
          description: The pet's name as the owner calls it${v2 ? ' (max 40 chars, AV-310)' : ''}.
        orderId:
          type: string
          description: The order that bought the pet. Stored as \`shop.v1.Order\`; see AV-11.
        status:
          type: string
          description: Lifecycle state. Set \`PetStatus\` on creation, never \`Unknown\`.
        address:
          type: string
          description: Where the pet lives, an \`Address\` of this file. \`OrderItem\` is only in orders.proto, so it stays plain; \`shop.v1.OrderItem\` links.
    Pet:
      type: object
      required: [id, name]
      properties:
        id:
          type: string
          description: Unique id, assigned by the server (AV-142).
        name:
          type: string
          description: The pet's name.
        status:
          $ref: '#/components/schemas/PetStatus'
    Error:
      type: object
      description: Why a request failed. Codes are listed in AV-58.
      required: [code, message]
      properties:
        code:
          type: string
          description: A machine-readable code, such as \`NOT_FOUND\`.
        message:
          type: string
          description: A readable reason.
    PetStatus:
      type: string
      description: Where the pet is in its life. See [the pet](#/components/schemas/Pet).
      enum: [available, pending, sold]
    Address:
      type: object
      description: A postal address of the owner.
      properties:
        city:
          type: string
          description: The city.
`

const orders = (v2: boolean) => `syntax = "proto3";
package shop.v1;

// A customer order (AV-11): items are \`OrderItem\`; the buyer, \`Pet\`, is in another file and stays plain.
message Order {
  // Unique order id, assigned by the shop (AV-142).
  string id = 1;
  // What was bought: see \`OrderItem\`${v2 ? ' (AV-207)' : ''}.
  repeated OrderItem items = 2;
  // Where it goes: an \`Address\` of this file.
  Address ship_to = 3;
}

// One line of an order.
message OrderItem {
  // Catalogue number of the product.
  string sku = 1;
  // How many were bought.
  int32 quantity = 2;
}

// A delivery address.
message Address {
  // The city.
  string city = 1;
}
`

const files = (v2: boolean): ApiFile[] => [
  { path: 'pets.yaml', source: { text: pets(v2), name: 'pets.yaml' } },
  { path: 'orders.proto', source: { text: orders(v2), name: 'orders.proto' } },
]

export const DOCS_LINKS = {
  id: 'docs-links',
  label: 'Links in descriptions: tickets and schemas (2 files)',
  before: () => files(false),
  after: () => files(true),
}
