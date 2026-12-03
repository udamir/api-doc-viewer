/**
 * Cyclic models: `types` mutually recursive schemas (each references `links` others, including itself and types that
 * reference it back), operations that read and replace each type, and an after document that changes properties inside
 * the cycles. `dereference()` turns the `$ref`s into shared JS objects (what a dereferencing parser returns), so the
 * same model also exists as a document with real object cycles. `cyclicSdl()` is the GraphQL counterpart.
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
  'Entity',
  'User',
  'Org',
  'Project',
  'Task',
  'Comment',
  'Team',
  'Role',
  'Policy',
  'Asset',
  'Folder',
  'Tag',
  'Event',
  'Invoice',
  'Account',
  'Contract',
  'Region',
  'Device',
  'Session',
  'Report',
]

export function generateCyclicPair(types = 30, links = 4): { before: any; after: any } {
  const r = rng(types * 97 + links)
  const names = Array.from(
    { length: types },
    (_, i) => `${NAMES[i % NAMES.length]}${i >= NAMES.length ? Math.floor(i / NAMES.length) : ''}`,
  )
  const schemas: Record<string, any> = {}
  names.forEach((n, i) => {
    const props: Record<string, any> = {
      id: { type: 'string', format: 'uuid' },
      name: { type: 'string', maxLength: 80 },
      status: { type: 'string', enum: ['active', 'archived'] },
    }
    for (let k = 0; k < links; k++) {
      const target = k === 0 ? n : names[Math.floor(r() * types)]!
      const key = `${target.charAt(0).toLowerCase()}${target.slice(1)}${k}`
      props[key] =
        r() < 0.5 ? { $ref: `#/components/schemas/${target}` } : { type: 'array', items: { $ref: `#/components/schemas/${target}` } }
    }
    // back reference: the next type points to this one, closing a cycle through every pair
    props[`parent${i}`] = { $ref: `#/components/schemas/${names[(i + 1) % types]}` }
    schemas[n] = { type: 'object', description: `${n} with links to other types.`, required: ['id'], properties: props }
  })
  const paths: Record<string, any> = {}
  for (const n of names.slice(0, Math.min(types, 12))) {
    const ref = { $ref: `#/components/schemas/${n}` }
    paths[`/${n.toLowerCase()}s/{id}`] = {
      parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
      get: { summary: `Get a ${n}`, responses: { '200': { description: 'OK', content: { 'application/json': { schema: ref } } } } },
      put: {
        summary: `Replace a ${n}`,
        requestBody: { content: { 'application/json': { schema: ref } } },
        responses: { '200': { description: 'OK', content: { 'application/json': { schema: ref } } } },
      },
    }
  }
  const before = {
    openapi: '3.1.0',
    info: { title: `Cyclic model (${types} mutually recursive types)`, version: '1.0.0' },
    paths,
    components: { schemas },
  }
  const after = structuredClone(before) as any
  const m = rng(types)
  for (const n of names) {
    const p = after.components.schemas[n].properties
    if (m() < 0.3) p.name.maxLength = 40
    if (m() < 0.2) p.status.enum.push('deleted')
    if (m() < 0.15) p[`added${n}`] = { type: 'string' }
  }
  return { before, after }
}

/** the same document with every local `$ref` replaced by the shared target object (real JS cycles) */
export function dereference(doc: any): any {
  const d = structuredClone(doc)
  const resolve = (ref: string) =>
    ref
      .slice(2)
      .split('/')
      .reduce((v: any, s) => v?.[s.replace(/~1/g, '/').replace(/~0/g, '~')], d)
  const seen = new Set<object>()
  const walk = (v: any) => {
    if (!v || typeof v !== 'object' || seen.has(v)) return
    seen.add(v)
    for (const k of Object.keys(v)) {
      const x = v[k]
      if (x && typeof x === 'object' && typeof x.$ref === 'string' && x.$ref.startsWith('#/')) v[k] = resolve(x.$ref)
      walk(v[k])
    }
  }
  walk(d)
  return d
}

export function cyclicSdl(types = 30, links = 4, changed = false): string {
  const r = rng(types * 13 + links)
  const names = Array.from(
    { length: types },
    (_, i) => `${NAMES[i % NAMES.length]}${i >= NAMES.length ? Math.floor(i / NAMES.length) : ''}`,
  )
  const m = rng(types)
  let sdl = `type Query {\n${names
    .slice(0, 10)
    .map((n) => `  ${n.charAt(0).toLowerCase()}${n.slice(1)}(id: ID!): ${n}`)
    .join('\n')}\n}\n`
  names.forEach((n, i) => {
    const fields = [`  id: ID!`, `  name: String${changed && m() < 0.3 ? '!' : ''}`]
    for (let k = 0; k < links; k++) {
      const t = k === 0 ? n : names[Math.floor(r() * types)]!
      fields.push(`  ${t.charAt(0).toLowerCase()}${t.slice(1)}${k}: ${r() < 0.5 ? t : `[${t}!]`}`)
    }
    fields.push(`  parent: ${names[(i + 1) % types]}`)
    if (changed && m() < 0.15) fields.push(`  added: Int`)
    sdl += `type ${n} {\n${fields.join('\n')}\n}\n`
  })
  return sdl
}
