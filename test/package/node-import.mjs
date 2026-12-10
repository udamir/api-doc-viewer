// The built package in plain Node, with no DOM (server rendering, scripts): importing it must not throw, every export
// loads, defineApiViewer() does nothing, and the headless session compares two OpenAPI documents on the page; the
// detection subpath (api-doc-viewer/detect) describes files of every format and picks the API roots.
// usage: node test/package/node-import.mjs [path to the package entry]   (default: dist/api-doc-viewer.js; run build:lib first)
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const entry = process.argv[2] ?? resolve(import.meta.dirname, '../../dist/api-doc-viewer.js')
// a package name (a smoke test in a consumer project) or a file
const spec = existsSync(entry) ? pathToFileURL(entry).href : entry
assert.equal(typeof globalThis.HTMLElement, 'undefined', 'this check runs without a DOM')

const m = await import(spec)
for (const name of [
  'createSession',
  'createViewer',
  'createEmbed',
  'createSidebar',
  'createExamples',
  'createController',
  'createChangesBar',
  'createEntryView',
  'pairExamples',
  'diffExampleValues',
  'defineApiViewer',
  'ApiViewerElement',
  'generateExample',
  'detectFormat',
])
  assert.ok(name in m, `export ${name}`)
assert.equal(typeof m.ApiViewerElement, 'function')
m.defineApiViewer()

const doc = (version, extra) => ({
  openapi: '3.1.0',
  info: { title: 'Pets', version },
  paths: {
    '/pets': {
      get: {
        parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer' }, ...extra }],
        responses: { 200: { description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } },
      },
    },
  },
  components: { schemas: { Pet: { type: 'object', properties: { id: { type: 'string' } } } } },
})
const s = m.createSession({ before: { document: doc('1', {}) }, after: { document: doc('2', { required: true }) } }, { worker: false })
const info = await s.whenReady()
assert.equal(info.format, 'openapi')
assert.equal(info.diff, true)
assert.ok(info.summary.entries.size > 0, 'the comparison has entries')
assert.ok(info.summary.totals.reduce((a, b) => a + b, 0) > 0, 'the comparison has changes')
assert.ok(s.entry('GET /pets'), 'the operation is an entry')
s.destroy()
// the example value diff runs on the page without a worker
const vd = await m.diffExampleValues({ before: '{"id":1,"name":"a"}', after: '{"id":1,"name":"b"}' })
assert.equal(vd.kind, 'diff')
assert.equal(vd.counts.replace, 1)
console.log(`node import ok: ${Object.keys(m).length} exports; compare ${info.format} totals [${info.summary.totals.join(',')}]`)

// api-doc-viewer/detect: headless detection, no DOM, no worker, nothing from Node (it also runs in a sandboxed JS host)
const detectFile = existsSync(entry) ? join(dirname(entry), 'api-doc-viewer.detect.js') : undefined
const d = await import(detectFile ? pathToFileURL(detectFile).href : `${entry}/detect`)
if (detectFile) {
  // its module graph: the detect entry and the chunks it imports, none of them from node: or the DOM part
  const seen = new Set()
  const walk = (f) => {
    if (seen.has(f)) return
    seen.add(f)
    const src = readFileSync(f, 'utf8')
    assert.ok(!/from\s*["']node:|require\(/.test(src), `${f}: no Node modules`)
    assert.ok(!/\b(document|window|customElements)\./.test(src), `${f}: no DOM`)
    for (const [, rel] of src.matchAll(/from\s*["'](\.\/[^"']+)["']/g)) walk(join(dirname(f), rel))
  }
  walk(detectFile)
  assert.ok(!readFileSync(fileURLToPath(pathToFileURL(detectFile)), 'utf8').includes('.css'), 'no stylesheet')
}
for (const name of ['describeFile', 'apiRoots', 'closureOf']) assert.equal(typeof d[name], 'function', `detect export ${name}`)
const oas = (title, ref) =>
  `openapi: 3.1.0\ninfo:\n  title: ${title}\n  version: 2.4.0\npaths:\n  /orders:\n    get:\n      responses:\n        '200':\n          description: OK\n          content:\n            application/json:\n              schema:\n                $ref: '${ref}'\n`
const facts = await Promise.all([
  d.describeFile('api/orders.yaml', oas('Orders API', './paths/orders.yaml#/Order')),
  // a referenced file that carries a marker of its own (copied `openapi:`): a fragment, not a root
  d.describeFile('api/paths/orders.yaml', `openapi: 3.1.0\ninfo: {title: Paths, version: '1'}\nOrder:\n  $ref: '../common.json#/Money'\n`),
  d.describeFile('api/common.json', '{"Money":{"type":"number"}}'),
  d.describeFile('events.yaml', 'asyncapi: 3.0.0\ninfo:\n  title: Events\n  version: 1.0.0\n'),
  d.describeFile('tsconfig.json', '{"$schema":"https://json.schemastore.org/tsconfig","compilerOptions":{}}'),
  d.describeFile('legacy.yaml', 'swagger: "2.0"\ninfo: {title: Old, version: "1"}\n'),
  d.describeFile(
    'proto/shop/v1/orders.proto',
    'syntax = "proto3";\npackage shop.v1;\nimport "shop/v1/types.proto";\nimport "google/protobuf/timestamp.proto";\nservice Orders { rpc Get(Order) returns (Order); }\n',
    { protoRoot: 'proto' },
  ),
  d.describeFile('proto/shop/v1/types.proto', 'syntax = "proto3";\npackage shop.v1;\nmessage Order { string id = 1; }\n', {
    protoRoot: 'proto',
  }),
  d.describeFile('proto/misc/alone.proto', 'syntax = "proto3";\npackage misc;\nmessage Lonely {}\n', { protoRoot: 'proto' }),
  d.describeFile('schema.graphql', 'type Query { orders: [String] }\n'),
  d.describeFile('split/a.graphql', 'extend type Query { more: Int }\n'),
  d.describeFile('broken.yaml', 'a: [1,\n'),
])
const by = Object.fromEntries(facts.map((f) => [f.path, f]))
assert.deepEqual(
  [by['api/orders.yaml'].format, by['api/orders.yaml'].title, by['api/orders.yaml'].version, by['api/orders.yaml'].specVersion],
  ['openapi', 'Orders API', '2.4.0', 'OpenAPI 3.1.0'],
)
assert.deepEqual(by['api/orders.yaml'].refs, ['api/paths/orders.yaml'])
assert.equal(by['events.yaml'].format, 'asyncapi')
assert.equal(by['tsconfig.json'].format, undefined, 'a $schema config is not an API')
assert.equal(by['legacy.yaml'].format, undefined)
assert.match(by['legacy.yaml'].unsupported, /Swagger 2\.0 is not supported/)
assert.deepEqual([by['proto/shop/v1/orders.proto'].title, by['proto/shop/v1/orders.proto'].standalone], ['Orders', true])
assert.deepEqual(by['proto/shop/v1/orders.proto'].refs, ['proto/shop/v1/types.proto'], 'bundled imports are left out')
assert.deepEqual([by['proto/shop/v1/types.proto'].title, by['proto/shop/v1/types.proto'].standalone], ['shop.v1', false])
assert.equal(by['schema.graphql'].standalone, true)
assert.equal(by['schema.graphql'].title, undefined)
assert.equal(by['split/a.graphql'].standalone, false, 'a part of a split schema does not build alone')
assert.equal(by['broken.yaml'].format, undefined)
assert.equal(by['broken.yaml'].problems.length, 1)
const roots = d.apiRoots(facts)
assert.deepEqual(roots, ['api/orders.yaml', 'events.yaml', 'proto/shop/v1/orders.proto', 'proto/misc/alone.proto', 'schema.graphql'])
assert.deepEqual(d.closureOf('api/orders.yaml', facts), ['api/orders.yaml', 'api/common.json', 'api/paths/orders.yaml'])
assert.deepEqual(d.closureOf('proto/shop/v1/orders.proto', facts), ['proto/shop/v1/orders.proto', 'proto/shop/v1/types.proto'])
console.log(`detect ok: ${facts.length} files, roots ${roots.length}`)
