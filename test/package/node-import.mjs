// The built package in plain Node, with no DOM (server rendering, scripts): importing it must not throw, every export
// loads, defineApiViewer() does nothing, and the headless session compares two OpenAPI documents on the page.
// usage: node test/package/node-import.mjs [path to the package entry]   (default: dist/api-doc-viewer.js; run build:lib first)
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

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
