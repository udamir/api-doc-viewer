// The JSON Schema example of the stories: examples.ts has none, so the pet store's schemas become one
import { parse } from 'yaml'
import type { ApiInput } from '../../../src/core/types'
import { EXAMPLES, type Example } from './examples'

/** with an Order schema that uses the validation keywords the pet store does not (ranges, lengths, sizes, const, allOf, anyOf, closed objects) */
async function petSchemas(side: 'before' | 'after'): Promise<Record<string, any>> {
  const ex = EXAMPLES.find((e) => e.id === 'openapi')!
  const input = (await (side === 'before' ? ex.before!() : ex.after())) as { text: string }
  const doc = parse(input.text)
  return JSON.parse(JSON.stringify(doc.components.schemas).replace(/#\/components\/schemas\//g, '#/$defs/'))
}

function orderSchemas(v2: boolean): Record<string, any> {
  return {
    Order: {
      title: 'Order',
      type: 'object',
      description: 'An order of the pet shop. Written for the line stories: it uses the validation keywords the pet store does not.',
      required: v2 ? ['id', 'lines', 'payment'] : ['id', 'lines'],
      additionalProperties: false,
      properties: {
        id: { type: 'string', format: 'uuid', readOnly: true },
        status: { type: 'string', enum: v2 ? ['open', 'paid', 'shipped', 'refunded'] : ['open', 'paid', 'shipped'], default: 'open' },
        total: { type: 'number', exclusiveMinimum: 0, maximum: v2 ? 100000 : 10000, multipleOf: 0.01 },
        quantity: { type: 'integer', minimum: 1, maximum: v2 ? 500 : 100, default: 1 },
        code: { type: 'string', minLength: 3, maxLength: v2 ? 40 : 32, pattern: v2 ? '^[A-Z]{3}-\\d{4,}$' : '^[A-Z]{3}-\\d+$' },
        note: { type: ['string', 'null'], maxLength: 500, examples: ['Leave at the door', 'Call on arrival'] },
        apiVersion: { const: v2 ? '2026-11-01' : '2025-06-01' },
        password: { type: 'string', writeOnly: true, minLength: 12 },
        reference: { type: 'string', default: '20', description: 'A string that looks like a number keeps its quotes.' },
        tags: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 20 }, maxItems: v2 ? 5 : 10, uniqueItems: true },
        labels: { type: 'object', additionalProperties: { type: v2 ? 'integer' : 'string' } },
        lines: { type: 'array', minItems: 1, items: { $ref: '#/$defs/OrderLine' } },
        payment: { oneOf: [{ $ref: '#/$defs/Card' }, { $ref: '#/$defs/BankTransfer' }, ...(v2 ? [{ $ref: '#/$defs/Wallet' }] : [])] },
        contact: {
          anyOf: [
            { title: 'Email', type: 'object', properties: { email: { type: 'string', format: 'email' } } },
            { title: 'Phone', type: 'object', properties: { phone: { type: 'string' } } },
          ],
        },
        clerk: { $ref: '#/$defs/Staff' },
        ...(v2
          ? {
              shipping: {
                type: 'object',
                required: ['street', 'city'],
                properties: { street: { type: 'string' }, city: { type: 'string' } },
              },
            }
          : { legacyCode: { type: 'string', pattern: '^L-\\d+$' } }),
        coupon: { type: 'string', ...(v2 ? { deprecated: true, description: 'Use promotions instead.' } : {}) },
      },
    },
    OrderLine: {
      type: 'object',
      required: ['sku', 'quantity'],
      properties: { sku: { type: 'string' }, quantity: { type: 'integer', minimum: 1 } },
      'x-internal': true,
    },
    Card: {
      title: 'Card',
      type: 'object',
      required: ['method', 'number'],
      properties: {
        method: { const: 'card' },
        number: { type: 'string', pattern: '^\\d{16}$' },
        ...(v2 ? { cvc: { type: 'string', minLength: 3, maxLength: 4 } } : {}),
      },
    },
    BankTransfer: {
      title: 'Bank transfer',
      type: 'object',
      required: ['method', 'iban'],
      properties: { method: { const: 'bank' }, iban: { type: 'string' } },
    },
    ...(v2
      ? {
          Wallet: {
            title: 'Wallet',
            type: 'object',
            properties: { method: { const: 'wallet' }, provider: { type: 'string', enum: ['apple', 'google'] } },
          },
        }
      : {}),
    Person: {
      type: 'object',
      required: ['fullName'],
      properties: { fullName: { type: 'string' }, email: { type: 'string', format: 'email' } },
    },
    Staff: {
      allOf: [
        { $ref: '#/$defs/Person' },
        {
          title: 'Staff',
          type: 'object',
          required: ['employeeId'],
          properties: { employeeId: { type: 'string' }, team: { type: 'string' } },
        },
      ],
    },
  }
}

async function jsonSchemaDoc(side: 'before' | 'after'): Promise<ApiInput> {
  const v2 = side === 'after'
  return {
    document: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: 'Pet shop',
      type: 'object',
      properties: { order: { $ref: '#/$defs/Order' }, pet: { $ref: '#/$defs/Pet' } },
      $defs: { ...orderSchemas(v2), ...(await petSchemas(side)) },
    },
  }
}

export const JSON_SCHEMA: Example[] = [
  {
    id: 'jsonschema',
    label: 'Pet shop schemas (JSON Schema 2020-12)',
    group: 'Changes',
    before: () => jsonSchemaDoc('before'),
    after: () => jsonSchemaDoc('after'),
    labels: ['v1', 'v2'],
  },
  { id: 'docs-jsonschema', label: 'Pet shop schemas, docs only', group: 'Documentation', after: () => jsonSchemaDoc('after') },
]
