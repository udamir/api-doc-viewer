// Descriptions compared by words (the demo's `word-diff` example, the word-diff stories): an OpenAPI file and a
// Protobuf file whose descriptions change a little (a number, a few words, a link and a code span, a list item, a line
// of a code block), one long text with a change below its fold, one near-total rewrite and enum value descriptions.
import type { ApiFile } from '../../../src/core/files'

const pets = (v2: boolean) => `openapi: 3.1.0
info:
  title: Pet store
  version: ${v2 ? '2.0.0' : '1.4.0'}
paths:
  /pets:
    post:
      operationId: createPet
      summary: Create a pet
      tags: [pets]
      description: >-
        Registers a new pet in the store. The pet starts in the \`pending\` state until a clerk confirms the intake
        form. Names are matched case-insensitively against existing pets of the same owner, so a duplicate is rejected
        with a conflict. Photos are uploaded separately and linked afterwards. Requests are limited to ${v2 ? '60' : '30'}
        per minute for each API key, and the limit is reset every full minute. Contact the support desk${v2 ? ' or your account manager' : ''}
        if a registration is stuck.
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
          description: The pet is invalid${v2 ? ', for example a name longer than 40 characters' : ''}.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
        '409':
          description: >-
            ${v2 ? 'A pet with the same name is already registered for this owner. Pick another name or update the existing pet.' : 'A pet with the same name already exists for this owner. Pick another name.'}
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Error' }
        '429':
          description: Too many requests; wait for the limit to reset.
          headers:
            Retry-After:
              description: Seconds until the limit resets${v2 ? ', at most 60' : ''}.
              schema: { type: integer }
components:
  schemas:
    NewPet:
      type: object
      required: [name]
      properties:
        name:
          type: string
          description: ${JSON.stringify(`The pet's name as the owner calls it${v2 ? ' (max 40 chars)' : ''}.`)}
        orderId:
          type: string
          description: ${JSON.stringify(`The order that bought the pet, see the [order guide](https://docs.example.com/orders/${v2 ? 'v2' : 'v1'}) and \`shop.${v2 ? 'v2' : 'v1'}.Order\`.`)}
        status:
          type: string
          description: ${JSON.stringify(v2 ? 'Where the pet is in the adoption flow: pending, available, reserved or adopted. Only clerks may move it forward.' : 'Lifecycle state of the pet. Set on creation, never changed by the client.')}
        kind:
          type: string
          enum: [dog, cat, bird]
          description: The kind of pet.
    Error:
      type: object
      required: [code, message]
      properties:
        code: { type: string, description: A machine-readable code. }
        message: { type: string, description: ${JSON.stringify(`A readable reason${v2 ? ', in the language of the request' : ''}.`)} }
    Pet:
      type: object
      required: [id]
      properties:
        id:
          type: string
          description: |-
            Unique id, assigned by the store.

            - stable for the pet's life
            - ${v2 ? 'never reused, even after the pet is removed' : 'never reused'}
            - opaque to clients
        tag:
          type: string
          description: |-
            A free label. Filter by it:

            \`\`\`
            GET /pets?tag=puppy
            GET /pets?tag=${v2 ? 'senior&limit=20' : 'senior'}
            \`\`\`
`

const status = (v2: boolean) => `syntax = "proto3";
package shop.v1;

// Where a pet is in the adoption flow.
enum PetStatus {
  // Not set; never sent by a client.
  PET_STATUS_UNSPECIFIED = 0;
  // ${v2 ? 'Waiting for a clerk or a vet to confirm the intake form within two days.' : 'Waiting for a clerk to confirm the intake form.'}
  PET_STATUS_PENDING = 1;
  // ${v2 ? 'Can be reserved or adopted by anyone.' : 'Open for adoption.'}
  PET_STATUS_AVAILABLE = 2;
}
`

const files = (v2: boolean): ApiFile[] => [
  { path: 'pets.yaml', source: { text: pets(v2), name: 'pets.yaml' } },
  { path: 'status.proto', source: { text: status(v2), name: 'status.proto' } },
]

export const WORD_DIFF = {
  id: 'word-diff',
  label: 'Descriptions compared by words (2 files)',
  before: () => files(false),
  after: () => files(true),
}
