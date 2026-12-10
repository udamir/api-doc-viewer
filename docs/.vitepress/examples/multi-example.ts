// A workspace of several files in two versions (the multi-file example, its tests and stories): two OpenAPI files
// that share a library of schemas by `$ref`, an AsyncAPI file that uses it too (renamed between the versions), a
// Protobuf file, a file removed and a file added.
import type { ApiFile } from '../../../src/core/files'

const petstoreV1 = `openapi: 3.1.0
info:
  title: Pet store
  version: 1.4.0
tags:
  - name: pets
paths:
  /pets:
    get:
      tags: [pets]
      summary: List pets
      parameters:
        - name: limit
          in: query
          description: How many pets to return (at most 100)
          schema: { type: integer, maximum: 100 }
      responses:
        '200':
          description: A page of pets
          content:
            application/json:
              schema:
                type: array
                items: { $ref: 'common.yaml#/components/schemas/Pet' }
        default:
          description: Unexpected error
          content:
            application/json:
              schema: { $ref: 'common.yaml#/components/schemas/Error' }
  /pets/{petId}:
    parameters:
      - { name: petId, in: path, required: true, schema: { type: string } }
    get:
      tags: [pets]
      summary: Find a pet
      responses:
        '200':
          description: The pet
          content:
            application/json:
              schema: { $ref: 'common.yaml#/components/schemas/Pet' }
    delete:
      tags: [pets]
      summary: Delete a pet
      responses:
        '204': { description: Deleted }
`

const petstoreV2 = `openapi: 3.1.0
info:
  title: Pet store
  version: 1.5.0
tags:
  - name: pets
paths:
  /pets:
    get:
      tags: [pets]
      summary: List pets
      parameters:
        - name: limit
          in: query
          description: How many pets to return (at most 100)
          schema: { type: integer, maximum: 100 }
      responses:
        '200':
          description: A page of pets
          content:
            application/json:
              schema:
                type: array
                items: { $ref: 'common.yaml#/components/schemas/Pet' }
        default:
          description: Unexpected error
          content:
            application/json:
              schema: { $ref: 'common.yaml#/components/schemas/Error' }
    post:
      tags: [pets]
      summary: Create a pet
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: 'common.yaml#/components/schemas/Pet' }
      responses:
        '201': { description: Created }
  /pets/{petId}:
    parameters:
      - { name: petId, in: path, required: true, schema: { type: string } }
    get:
      tags: [pets]
      summary: Find a pet
      responses:
        '200':
          description: The pet
          content:
            application/json:
              schema: { $ref: 'common.yaml#/components/schemas/Pet' }
`

const commonV1 = `components:
  schemas:
    Pet:
      type: object
      required: [name]
      properties:
        id: { type: integer, format: int64, readOnly: true }
        name: { type: string, description: The pet's name }
        tag: { type: string, description: A free label }
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: integer }
        message: { type: string }
`

const commonV2 = `components:
  schemas:
    Pet:
      type: object
      required: [name]
      properties:
        id: { type: integer, format: int64, readOnly: true }
        name: { type: string, description: The pet's name }
        category: { type: string, enum: [dog, cat, bird], description: What kind of pet it is }
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: integer }
        message: { type: string }
`

const notifyV1 = `asyncapi: 3.0.0
info:
  title: Pet events
  version: 2.0.0
channels:
  petCreated:
    address: pet.created
    messages:
      petCreated:
        name: petCreated
        payload: { $ref: 'common.yaml#/components/schemas/Pet' }
  petAdopted:
    address: pet.adopted
    messages:
      petAdopted:
        name: petAdopted
        payload:
          type: object
          properties:
            petId: { type: string }
            owner: { type: string }
operations:
  onPetCreated:
    action: send
    summary: A pet was added to the store
    channel: { $ref: '#/channels/petCreated' }
  onPetAdopted:
    action: send
    summary: A pet found a home
    channel: { $ref: '#/channels/petAdopted' }
`

const eventsV2 = `asyncapi: 3.0.0
info:
  title: Pet events
  version: 2.1.0
channels:
  petCreated:
    address: pet.created
    messages:
      petCreated:
        name: petCreated
        payload: { $ref: 'common.yaml#/components/schemas/Pet' }
  petAdopted:
    address: pet.adopted
    messages:
      petAdopted:
        name: petAdopted
        payload:
          type: object
          required: [petId]
          properties:
            petId: { type: string }
            owner: { type: string, format: email }
operations:
  onPetCreated:
    action: send
    summary: A pet was added to the store
    channel: { $ref: '#/channels/petCreated' }
  onPetAdopted:
    action: send
    summary: A pet found a home
    channel: { $ref: '#/channels/petAdopted' }
`

const ordersV1 = `openapi: 3.0.3
info:
  title: Orders
  version: 0.9.0
paths:
  /orders:
    get:
      summary: List orders
      responses:
        '200': { description: Orders }
  /orders/{orderId}:
    get:
      summary: Find an order
      parameters:
        - { name: orderId, in: path, required: true, schema: { type: string } }
      responses:
        '200': { description: The order }
`

const billingV2 = `openapi: 3.0.3
info:
  title: Billing
  version: 1.0.0
paths:
  /invoices:
    get:
      summary: List invoices
      responses:
        '200':
          description: Invoices
          content:
            application/json:
              schema:
                type: array
                items: { $ref: '#/components/schemas/Invoice' }
    post:
      summary: Create an invoice
      requestBody:
        content:
          application/json:
            schema: { $ref: '#/components/schemas/Invoice' }
      responses:
        '201': { description: Created }
components:
  schemas:
    Invoice:
      type: object
      properties:
        id: { type: string }
        amount: { type: number, description: Total in the invoice's currency }
        currency: { type: string, enum: [EUR, USD] }
`

const shopProto = `syntax = "proto3";
package shop.v1;

// The shop's inventory service
service Inventory {
  // Count the pets of a kind in stock
  rpc CountPets(CountRequest) returns (CountReply);
}

message CountRequest {
  // dog, cat or bird
  string kind = 1;
}

message CountReply {
  int32 count = 1;
}
`

const text = (path: string, t: string): ApiFile => ({ path, source: { text: t, name: path } })

/** the first version: petstore, common, notify (AsyncAPI), orders, shop.proto */
export const MULTI_BEFORE = (): ApiFile[] => [
  text('petstore.yaml', petstoreV1),
  text('notify.yaml', notifyV1),
  text('orders.yaml', ordersV1),
  { path: 'shop.proto', source: { proto: { 'shop.proto': shopProto } } },
  text('common.yaml', commonV1),
]

/** the second version: notify.yaml renamed to events.yaml, orders.yaml removed, billing.yaml added */
export const MULTI_AFTER = (): ApiFile[] => [
  text('petstore.yaml', petstoreV2),
  text('events.yaml', eventsV2),
  text('billing.yaml', billingV2),
  { path: 'shop.proto', source: { proto: { 'shop.proto': shopProto } } },
  text('common.yaml', commonV2),
]

/** notify.yaml became events.yaml: the pairing says so (by name they would be a removed and an added file) */
export const MULTI_PAIRS: [string, string][] = [['notify', 'events']]
