/**
 * Deterministic generator of a large OpenAPI 3.1 pair for performance runs: N operations over tagged resources, a
 * quarter as many component schemas (nested objects, arrays of references, enums, a recursive tree), and an "after"
 * document with a few percent of realistic changes (new required parameters, removed and added operations, type and
 * constraint changes, enum values, descriptions, deprecations).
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

const WORDS = [
  'account',
  'order',
  'invoice',
  'shipment',
  'product',
  'customer',
  'payment',
  'refund',
  'ticket',
  'project',
  'task',
  'user',
  'team',
  'device',
  'report',
  'alert',
  'policy',
  'region',
  'quota',
  'token',
]
const FIELDS = [
  'id',
  'name',
  'status',
  'createdAt',
  'updatedAt',
  'owner',
  'amount',
  'currency',
  'description',
  'priority',
  'labels',
  'region',
  'email',
  'phone',
  'url',
  'count',
  'enabled',
  'version',
  'kind',
  'notes',
]

const cache = new Map<number, { before: any; after: any }>()

export function generateOpenApiPair(n: number): { before: any; after: any } {
  const hit = cache.get(n)
  if (hit) return { before: structuredClone(hit.before), after: structuredClone(hit.after) }
  const r = rng(n * 7919)
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)]!
  const nSchemas = Math.max(10, Math.floor(n / 4))
  const schemas: Record<string, any> = {}
  const names = Array.from({ length: nSchemas }, (_, i) => `${pick(WORDS)[0]!.toUpperCase()}${pick(WORDS).slice(1)}${i}`)
  // three layers like real APIs: resources reference mid-level types, which reference leaf types
  const layerOf = (i: number) => (i < nSchemas * 0.3 ? 0 : i < nSchemas * 0.7 ? 1 : 2)
  const below = (i: number): string | undefined => {
    const l = layerOf(i)
    if (l === 2) return undefined
    const from = Math.floor(nSchemas * (l === 0 ? 0.3 : 0.7))
    const to = Math.floor(nSchemas * (l === 0 ? 0.7 : 1))
    return names[from + Math.floor(r() * (to - from))]
  }
  const prop = (depth: number, i: number): any => {
    const x = r()
    if (depth < 2 && x < 0.12) {
      const props: Record<string, any> = {}
      const k = 3 + Math.floor(r() * 5)
      for (let j = 0; j < k; j++) props[`${pick(FIELDS)}${j}`] = prop(depth + 1, i)
      return { type: 'object', description: `Nested ${pick(WORDS)} details`, properties: props }
    }
    const target = below(i)
    if (x < 0.2 && target) return { type: 'array', items: { $ref: `#/components/schemas/${target}` } }
    if (x < 0.27 && target) return { $ref: `#/components/schemas/${target}` }
    if (x < 0.4) return { type: 'string', enum: ['active', 'pending', 'closed', 'archived'].slice(0, 2 + Math.floor(r() * 3)) }
    if (x < 0.55) return { type: 'integer', format: 'int64', minimum: 0 }
    if (x < 0.62) return { type: 'boolean', default: false }
    if (x < 0.7) return { type: 'string', format: pick(['date-time', 'email', 'uri', 'uuid']) }
    return {
      type: 'string',
      maxLength: 32 * (1 + Math.floor(r() * 8)),
      description: r() < 0.4 ? `The ${pick(WORDS)} ${pick(FIELDS)} as shown to users.` : undefined,
    }
  }
  names.forEach((name, i) => {
    const props: Record<string, any> = { id: { type: 'string', format: 'uuid', readOnly: true } }
    const k = 6 + Math.floor(r() * 10)
    for (let j = 0; j < k; j++) props[`${pick(FIELDS)}${j}`] = prop(0, i)
    schemas[name] = {
      type: 'object',
      description: `A ${name.toLowerCase()} resource.`,
      required: ['id', ...Object.keys(props).slice(1, 3)],
      properties: JSON.parse(JSON.stringify(props)),
    }
  })
  schemas.Node = {
    type: 'object',
    description: 'A recursive tree',
    properties: { name: { type: 'string' }, children: { type: 'array', items: { $ref: '#/components/schemas/Node' } } },
  }
  schemas.Error = {
    type: 'object',
    required: ['code', 'message'],
    properties: { code: { type: 'integer' }, message: { type: 'string' }, tree: { $ref: '#/components/schemas/Node' } },
  }

  const paths: Record<string, any> = {}
  const tags: { name: string; description: string }[] = []
  let made = 0
  for (let t = 0; made < n; t++) {
    const tag = `${pick(WORDS)}s-${t}`
    tags.push({ name: tag, description: `Operations on ${tag}` })
    for (let res = 0; res < 5 && made < n; res++) {
      const schema = names[Math.floor(r() * nSchemas * 0.3)]!
      const base = `/v1/${tag}/r${res}`
      const ref = { $ref: `#/components/schemas/${schema}` }
      const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } }
      paths[base] = {
        get: {
          tags: [tag],
          summary: `List ${schema}`,
          operationId: `list${t}_${res}`,
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 100 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'OK', content: { 'application/json': { schema: { type: 'array', items: ref } } } },
            '400': err,
          },
        },
        post: {
          tags: [tag],
          summary: `Create ${schema}`,
          operationId: `create${t}_${res}`,
          requestBody: { required: true, content: { 'application/json': { schema: ref } } },
          responses: { '201': { description: 'Created', content: { 'application/json': { schema: ref } } }, '400': err },
        },
      }
      made += 2
      if (made >= n) break
      paths[`${base}/{id}`] = {
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        get: {
          tags: [tag],
          summary: `Get ${schema}`,
          operationId: `get${t}_${res}`,
          responses: { '200': { description: 'OK', content: { 'application/json': { schema: ref } } }, '404': err },
        },
        delete: {
          tags: [tag],
          summary: `Delete ${schema}`,
          operationId: `delete${t}_${res}`,
          responses: { '204': { description: 'Deleted' }, '404': err },
        },
      }
      made += 2
    }
  }
  const before = {
    openapi: '3.1.0',
    info: { title: `Generated API (${n} operations)`, version: '1.0.0', description: 'Synthetic document for performance runs.' },
    tags,
    paths,
    components: { schemas },
  }

  // after: a few percent of changes
  const after = structuredClone(before) as any
  const m = rng(n * 104729)
  for (const p of Object.keys(after.paths)) {
    const item = after.paths[p]
    for (const meth of Object.keys(item)) {
      if (meth === 'parameters') continue
      const op = item[meth]
      const x = m()
      if (x < 0.01) delete item[meth]
      else if (x < 0.03) (op.parameters ??= []).push({ name: 'tenant', in: 'query', required: true, schema: { type: 'string' } })
      else if (x < 0.05) op.description = 'Now with tenant isolation.'
      else if (x < 0.06) op.deprecated = true
      else if (x < 0.07 && op.parameters?.[0]?.schema?.maximum) op.parameters[0].schema.maximum = 50
    }
    if (m() < 0.01)
      after.paths[`${p}/archive`] = {
        post: { tags: item.get?.tags ?? item.post?.tags, summary: 'Archive', responses: { '204': { description: 'Archived' } } },
      }
  }
  for (const name of Object.keys(after.components.schemas)) {
    const s = after.components.schemas[name]
    const props = s.properties ?? {}
    for (const k of Object.keys(props)) {
      const v = props[k]
      const x = m()
      if (x < 0.01) delete props[k]
      else if (x < 0.02 && v.type === 'integer') v.type = 'string'
      else if (x < 0.03 && Array.isArray(v.enum)) v.enum = [...v.enum.slice(1), 'deleted']
      else if (x < 0.04 && v.maxLength) v.maxLength = Math.max(8, v.maxLength / 2)
      else if (x < 0.05 && typeof v.description === 'string') v.description = `${v.description} Updated.`
    }
    if (m() < 0.03) props[`extra${Math.floor(m() * 100)}`] = { type: 'string', description: 'Added in v2' }
  }
  cache.set(n, { before, after })
  return { before: structuredClone(before), after: structuredClone(after) }
}
