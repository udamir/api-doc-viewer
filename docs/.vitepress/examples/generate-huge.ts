/**
 * One huge operation: `PUT /entities/{id}` whose request body and 200 response are the same large entity (the case of
 * a big aggregate updated as a whole), next to a few small operations. The entity has `breadth` top-level properties,
 * nested objects down to `depth`, arrays, enums, shared sub-types by `$ref` (Money, Address, Audit) and inline ones.
 * The after document changes about 1 % of the properties (types, constraints, enum values, required, added and removed
 * properties), including inside the shared sub-types, so changes appear at many usages.
 */
function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const NAMES = [
  'code',
  'name',
  'status',
  'amount',
  'currency',
  'owner',
  'region',
  'limit',
  'rate',
  'period',
  'flag',
  'note',
  'type',
  'level',
  'score',
  'source',
  'target',
  'weight',
  'count',
  'label',
]

export interface HugeOptions {
  breadth: number
  depth: number
  fanout: number
}

export function countSchemaNodes(s: any): number {
  if (!s || typeof s !== 'object') return 0
  let n = 1
  for (const v of Object.values(s.properties ?? {})) n += countSchemaNodes(v)
  if (s.items) n += countSchemaNodes(s.items)
  return n
}

const cache = new Map<string, { before: any; after: any; nodes: number }>()

export function generateHugeOperationPair(o: HugeOptions): { before: any; after: any; nodes: number } {
  const key = `${o.breadth}/${o.depth}/${o.fanout}`
  const hit = cache.get(key)
  if (hit) return { before: structuredClone(hit.before), after: structuredClone(hit.after), nodes: hit.nodes }
  const r = rng(o.breadth * 31 + o.depth * 7 + o.fanout)
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)]!
  const shared = {
    Money: {
      type: 'object',
      required: ['amount', 'currency'],
      properties: {
        amount: { type: 'string', pattern: '^-?[0-9]+(\\.[0-9]+)?$' },
        currency: { type: 'string', minLength: 3, maxLength: 3 },
      },
    },
    Address: {
      type: 'object',
      properties: {
        street: { type: 'string' },
        city: { type: 'string' },
        zip: { type: 'string', maxLength: 10 },
        country: { type: 'string', enum: ['DE', 'FR', 'US', 'GB'] },
      },
    },
    Audit: {
      type: 'object',
      readOnly: true,
      properties: {
        createdAt: { type: 'string', format: 'date-time' },
        createdBy: { type: 'string' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
  }
  const node = (level: number): any => {
    const x = r()
    if (level < o.depth && x < 0.35) {
      const props: Record<string, any> = {}
      const k = Math.max(2, Math.floor(o.fanout * (0.5 + r())))
      for (let i = 0; i < k; i++) props[`${pick(NAMES)}${i}`] = node(level + 1)
      return r() < 0.3
        ? { type: 'array', items: { type: 'object', description: `List of ${pick(NAMES)} items`, properties: props } }
        : { type: 'object', description: `${pick(NAMES)} details`, required: Object.keys(props).slice(0, 2), properties: props }
    }
    if (x < 0.42) return { $ref: `#/components/schemas/${pick(['Money', 'Address', 'Audit'])}` }
    if (x < 0.55) return { type: 'string', enum: ['A', 'B', 'C', 'D'].slice(0, 2 + Math.floor(r() * 3)) }
    if (x < 0.7) return { type: 'integer', format: 'int32', minimum: 0, maximum: 1000 }
    if (x < 0.78) return { type: 'boolean' }
    return { type: 'string', maxLength: 64, description: r() < 0.3 ? `The ${pick(NAMES)} of the entity, as shown to users.` : undefined }
  }
  const props: Record<string, any> = {
    id: { type: 'string', format: 'uuid', readOnly: true },
    audit: { $ref: '#/components/schemas/Audit' },
  }
  for (let i = 0; i < o.breadth; i++) props[`${pick(NAMES)}${i}`] = node(1)
  const entity = JSON.parse(
    JSON.stringify({ type: 'object', description: 'A large aggregate updated as a whole.', required: ['id'], properties: props }),
  )
  const nodes = countSchemaNodes(entity)
  const before = {
    openapi: '3.1.0',
    info: { title: `Huge operation (${nodes.toLocaleString()} schema nodes per body)`, version: '1.0.0' },
    paths: {
      '/entities/{id}': {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        get: {
          summary: 'Get an entity',
          responses: {
            '200': { description: 'The entity', content: { 'application/json': { schema: { $ref: '#/components/schemas/Entity' } } } },
          },
        },
        put: {
          summary: 'Replace an entity',
          description: 'Replaces the whole aggregate. The response is the updated entity.',
          requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Entity' } } } },
          responses: {
            '200': {
              description: 'The updated entity',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/Entity' } } },
            },
            '409': { description: 'Conflict' },
          },
        },
      },
      '/entities': {
        get: {
          summary: 'List entity ids',
          responses: {
            '200': { description: 'ids', content: { 'application/json': { schema: { type: 'array', items: { type: 'string' } } } } },
          },
        },
      },
    },
    components: { schemas: { Entity: entity, ...shared } },
  }
  const after = structuredClone(before) as any
  const m = rng(nodes)
  const walk = (s: any) => {
    if (!s || typeof s !== 'object') return
    const ps = s.properties ?? s.items?.properties
    if (!ps) return
    for (const k of Object.keys(ps)) {
      const v = ps[k]
      const x = m()
      if (x < 0.002) delete ps[k]
      else if (x < 0.004) ps[`${k}_v2`] = { type: 'string', description: 'Added in v2' }
      else if (x < 0.006 && v.type === 'integer') v.type = 'number'
      else if (x < 0.008 && Array.isArray(v.enum)) v.enum = [...v.enum.slice(1), 'Z']
      else if (x < 0.01 && v.maxLength) v.maxLength = 32
      else if (x < 0.012 && v.type === 'object') (v.required ??= []).push(Object.keys(v.properties ?? {})[2] ?? 'x')
      else walk(v)
    }
  }
  walk(after.components.schemas.Entity)
  after.components.schemas.Money.properties.currency.maxLength = 4
  after.components.schemas.Address.properties.country.enum.push('JP')
  cache.set(key, { before, after, nodes })
  return { before: structuredClone(before), after: structuredClone(after), nodes }
}
