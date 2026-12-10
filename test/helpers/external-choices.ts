// File sets where only an externally referenced file changes, and the changes are reached 2+ references deep from a
// choice (OpenAPI oneOf / anyOf, AsyncAPI 2 message oneOf, AsyncAPI 3 payload oneOf, JSON Schema oneOf). Seven members:
// Auth, Closed, Metrics, Event, Ping, Done, Failure; only Event (2 non-breaking-or-less), Done (a type changed) and
// Failure (a field added) reach changes, all in data.yaml, a file no spec file names directly.
import type { FileSet } from '../../src/core/sets'

export const MEMBERS = ['Auth', 'Closed', 'Metrics', 'Event', 'Ping', 'Done', 'Failure'] as const

/** the data file: the declarations the members reach, `base` their pointer (`components/schemas` or `$defs`) */
const data = (v2: boolean, base: string) => {
  const at = (n: string) => `'#/${base}/${n}'`
  const lines = [
    `Window:`,
    `  type: object`,
    `  properties:`,
    `    start: { type: integer }`,
    `    rate: { $ref: ${at('Rate')} }`,
    `Rate:`,
    `  type: object`,
    `  description: ${v2 ? 'The rate in US dollars, rounded' : 'The rate in US dollars'}`,
    `  properties:`,
    `    usd: { type: number }`,
    ...(v2 ? [`    digits: { type: integer }`] : []),
    `Summary:`,
    `  type: object`,
    `  properties:`,
    `    total: { $ref: ${at('Total')} }`,
    `Total:`,
    `  type: ${v2 ? 'string' : 'integer'}`,
    `ErrorInfo:`,
    `  type: object`,
    `  properties:`,
    `    detail: { $ref: ${at('Detail')} }`,
    `Detail:`,
    `  type: object`,
    `  properties:`,
    `    text: { type: string }`,
    ...(v2 ? [`    code: { type: integer }`] : []),
    `Plain:`,
    `  type: object`,
    `  properties:`,
    `    note: { type: string }`,
  ]
  const ind = base.split('/').length
  return `${base
    .split('/')
    .map((s, i) => `${'  '.repeat(i)}${s}:`)
    .join('\n')}\n${lines.map((l) => '  '.repeat(ind) + l).join('\n')}\n`
}

/** the member schemas: each an object with one field whose type is a declaration of the data file */
const memberSchemas = (dataRef: (n: string) => string, indent: string, kind = false) => {
  const field: Record<(typeof MEMBERS)[number], [string, string]> = {
    Auth: ['token', 'Plain'],
    Closed: ['day', 'Plain'],
    Metrics: ['count', 'Plain'],
    Event: ['window', 'Window'],
    Ping: ['seq', 'Plain'],
    Done: ['summary', 'Summary'],
    Failure: ['info', 'ErrorInfo'],
  }
  return MEMBERS.map(
    (m) =>
      `${indent}${m}:\n${indent}  type: object\n${indent}  properties:\n` +
      (kind ? `${indent}    kind: { type: string }\n` : '') +
      `${indent}    ${field[m][0]}: { $ref: '${dataRef(field[m][1])}' }`,
  ).join('\n')
}

const set = (files: Record<string, string>, root = 'api'): FileSet => ({
  root,
  files: Object.entries(files).map(([p, text]) => ({ path: `${root}/${p}`, text })),
})

/** OpenAPI 3.1: a request body that is a oneOf (or anyOf) of the member schemas of members.yaml */
export const openapiSet = (v2: boolean, choice: 'oneOf' | 'anyOf' = 'oneOf'): FileSet =>
  set({
    'openapi.yaml': `openapi: 3.1.0
info: { title: Events, version: 1.0.0 }
paths:
  /events:
    post:
      operationId: publishEvent
      requestBody:
        content:
          application/json:
            schema:
              ${choice}:
${MEMBERS.map((m) => `                - $ref: './members.yaml#/components/schemas/${m}'`).join('\n')}
      responses:
        '202': { description: Accepted }
        '400': { description: Bad request }
        '401': { description: Not signed in }
        '403': { description: Not allowed }
        '404': { description: No such stream }
        '409':
          description: Already closed
          content:
            application/json:
              schema: { $ref: './members.yaml#/components/schemas/Done' }
        '422':
          description: Not valid
          content:
            application/json:
              schema: { $ref: './members.yaml#/components/schemas/Failure' }
`,
    'members.yaml': `components:\n  schemas:\n${memberSchemas((n) => `./data.yaml#/components/schemas/${n}`, '    ')}\n`,
    'data.yaml': data(v2, 'components/schemas'),
  })

export const OPENAPI_ENTRY = 'api/openapi.yaml:POST /events'

/**
 * OpenAPI 3.0: a request body whose schema is a schema of members.yaml, a oneOf of the member schemas with a
 * discriminator (the choice itself declared in the other file)
 */
export const openapiEnvelopeSet = (v2: boolean): FileSet =>
  set({
    'openapi.yaml': `openapi: 3.0.3
info: { title: Events, version: 1.0.0 }
paths:
  /events:
    post:
      operationId: publishEvent
      requestBody:
        content:
          application/json:
            schema: { $ref: './members.yaml#/components/schemas/Envelope' }
      responses:
        '202': { description: Accepted }
`,
    'members.yaml': `components:
  schemas:
    Envelope:
      oneOf:
${MEMBERS.map((m) => `        - $ref: '#/components/schemas/${m}'`).join('\n')}
      discriminator:
        propertyName: kind
        mapping:
${MEMBERS.map((m) => `          ${m.toLowerCase()}: '#/components/schemas/${m}'`).join('\n')}
${memberSchemas((n) => `./data.yaml#/components/schemas/${n}`, '    ', true)}
`,
    'data.yaml': data(v2, 'components/schemas'),
  })

/** AsyncAPI 2.6: an operation's message is a oneOf of messages of messages.yaml, whose payloads are member schemas */
export const asyncapi2Set = (v2: boolean): FileSet =>
  set({
    'asyncapi.yaml': `asyncapi: 2.6.0
info: { title: Events, version: 1.0.0 }
channels:
  events:
    subscribe:
      operationId: onEvent
      message:
        oneOf:
${MEMBERS.map((m) => `          - $ref: './messages.yaml#/components/messages/${m}'`).join('\n')}
`,
    'messages.yaml': `components:\n  messages:\n${MEMBERS.map((m) => `    ${m}:\n      name: ${m}\n      payload: { $ref: './members.yaml#/components/schemas/${m}' }`).join('\n')}\n`,
    'members.yaml': `components:\n  schemas:\n${memberSchemas((n) => `./data.yaml#/components/schemas/${n}`, '    ')}\n`,
    'data.yaml': data(v2, 'components/schemas'),
  })

/** AsyncAPI 3.0: one message whose payload is a oneOf of the member schemas of members.yaml */
export const asyncapi3Set = (v2: boolean): FileSet =>
  set({
    'asyncapi.yaml': `asyncapi: 3.0.0
info: { title: Events, version: 1.0.0 }
channels:
  events:
    address: events
    messages:
      envelope:
        name: Envelope
        payload:
          oneOf:
${MEMBERS.map((m) => `            - $ref: './members.yaml#/components/schemas/${m}'`).join('\n')}
operations:
  onEvent:
    action: receive
    channel: { $ref: '#/channels/events' }
`,
    'members.yaml': `components:\n  schemas:\n${memberSchemas((n) => `./data.yaml#/components/schemas/${n}`, '    ')}\n`,
    'data.yaml': data(v2, 'components/schemas'),
  })

/** JSON Schema 2020-12: a property that is a oneOf of the member schemas of members.yaml */
export const jsonschemaSet = (v2: boolean): FileSet =>
  set({
    'envelope.yaml': `$schema: https://json-schema.org/draft/2020-12/schema
title: Envelope
type: object
properties:
  body:
    oneOf:
${MEMBERS.map((m) => `      - $ref: './members.yaml#/$defs/${m}'`).join('\n')}
`,
    'members.yaml': `$defs:\n${memberSchemas((n) => `./data.yaml#/$defs/${n}`, '  ')}\n`,
    'data.yaml': data(v2, '$defs'),
  })

/**
 * AsyncAPI 3.0: a channel whose messages are the messages of messages.yaml (payloads the member schemas); the operation
 * sends them all, and its reply, on another channel, is one of them too
 */
export const asyncapi3MessagesSet = (v2: boolean): FileSet =>
  set({
    'asyncapi.yaml': `asyncapi: 3.0.0
info: { title: Events, version: 1.0.0 }
channels:
  events:
    address: events
    messages:
${MEMBERS.map((m) => `      ${m}: { $ref: './messages.yaml#/components/messages/${m}' }`).join('\n')}
  replies:
    address: replies
    messages:
${MEMBERS.map((m) => `      ${m}: { $ref: './messages.yaml#/components/messages/${m}' }`).join('\n')}
operations:
  onEvent:
    action: receive
    channel: { $ref: '#/channels/events' }
    reply:
      channel: { $ref: '#/channels/replies' }
`,
    'messages.yaml': `components:\n  messages:\n${MEMBERS.map((m) => `    ${m}:\n      name: ${m}\n      payload: { $ref: './members.yaml#/components/schemas/${m}' }`).join('\n')}\n`,
    'members.yaml': `components:\n  schemas:\n${memberSchemas((n) => `./data.yaml#/components/schemas/${n}`, '    ')}\n`,
    'data.yaml': data(v2, 'components/schemas'),
  })
