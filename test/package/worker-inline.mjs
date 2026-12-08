// The built package in a sandboxed srcdoc frame (origin null, `sandbox="allow-scripts"`), as a YouTrack widget runs it:
// - api-doc-viewer/worker-inline starts the worker from a blob: URL and a session compares two documents in it;
// - the package's worker file cannot start there: `worker: 'auto'` falls back to the page and says so (`notice`).
// usage: node test/package/worker-inline.mjs   (run build:lib first; Chrome: the installed Google Chrome)
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, extname, join, resolve } from 'node:path'

const dist = resolve(import.meta.dirname, '../../dist')
assert.ok(existsSync(join(dist, 'api-doc-viewer.worker-inline.js')), 'run pnpm build:lib first')

// the dependencies a page-mode session imports (a host's bundler resolves them; here an import map does)
const require = createRequire(import.meta.url)
const deps = {}
const dirOf = (name, from) => dirname(createRequire(from).resolve(`${name}/package.json`))
for (const [name, from] of [
  ['api-smart-diff', import.meta.url],
  ['api-ref-bundler', import.meta.url],
  ['yaml', import.meta.url],
]) {
  deps[name] = dirOf(name, from)
}
deps['allof-merge'] = dirOf('allof-merge', join(deps['api-smart-diff'], 'package.json'))
deps['json-crawl'] = dirOf('json-crawl', join(deps['api-smart-diff'], 'package.json'))
const entryOf = (dir) => {
  const p = require(join(dir, 'package.json'))
  const e = p.exports?.['.'] ?? p.exports
  const pick = (x) => (typeof x === 'string' ? x : (x?.browser ?? x?.import ?? x?.default) && pick(x.browser ?? x.import ?? x.default))
  return (pick(e) ?? p.module).replace(/^\.\//, '')
}
const importMap = { imports: Object.fromEntries(Object.entries(deps).map(([n, d]) => [n, `/deps/${n}/${entryOf(d)}`])) }

// the package served cross-origin with CORS, as an app's assets are to a widget frame
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const dep = /^\/deps\/([^/]+)\/(.*)$/.exec(path)
  if (dep && deps[dep[1]]) {
    res
      .writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' })
      .end(readFileSync(join(deps[dep[1]], dep[2])))
    return
  }
  if (req.url === '/__host.html') {
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><body></body>')
    return
  }
  const file = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname))
  if (!file.startsWith(dist) || !existsSync(file)) {
    res.writeHead(404, { 'access-control-allow-origin': '*' }).end()
    return
  }
  const type = extname(file) === '.js' ? 'text/javascript' : 'application/octet-stream'
  res.writeHead(200, { 'content-type': type, 'access-control-allow-origin': '*' }).end(readFileSync(file))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}/`

const doc = (v) => ({
  openapi: '3.1.0',
  info: { title: 'Pets', version: v },
  paths: {
    '/pets': {
      get: { parameters: v === '2' ? [{ name: 'limit', in: 'query', required: true }] : [], responses: { 200: { description: 'OK' } } },
    },
  },
})

// the frame's script: reports back to the parent page with postMessage
const script = (body) => `
<script type="importmap">${JSON.stringify({ imports: Object.fromEntries(Object.entries(importMap.imports).map(([n, u]) => [n, base.slice(0, -1) + u])) })}</script>
<script type="module">
const report = (r) => parent.postMessage(r, '*')
try {
  ${body}
} catch (e) { report({ error: String(e && e.stack || e) + " notices: " + JSON.stringify(typeof notices === "undefined" ? null : notices) }) }
</script>`
const scenarios = {
  inline: script(`
  const m = await import('${base}api-doc-viewer.js')
  const inline = await import('${base}api-doc-viewer.worker-inline.js')
  var notices = []
  inline.useInlineWorker()
  const s = m.createSession(undefined, { worker: 'auto' })
  s.on('notice', (n) => notices.push(n))
  const info = await s.load({ before: { document: ${JSON.stringify(doc('1'))} }, after: { document: ${JSON.stringify(doc('2'))} } })
  report({ origin: location.origin, sourceLength: inline.workerSource.length, format: info.format, totals: info.summary.totals, notices })
`),
  fallback: script(`
  const m = await import('${base}api-doc-viewer.js')
  var notices = []
  const s = m.createSession(undefined, { worker: 'auto' })
  s.on('notice', (n) => notices.push(n))
  const info = await s.load({ document: ${JSON.stringify(doc('1'))} })
  report({ origin: location.origin, format: info.format, notices })
`),
}

const pw = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const browser = await pw.chromium.launch({ channel: 'chrome' })
const run = async (name) => {
  const page = await browser.newPage()
  // the host page on its own origin (localhost), the frame's scripts load the package from 127.0.0.1
  await page.goto(`http://localhost:${server.address().port}/__host.html`)
  const result = page.evaluate(
    () =>
      new Promise((r) => {
        addEventListener('message', (e) => r(e.data), { once: true })
        setTimeout(() => r({ error: 'timeout' }), 30000)
      }),
  )
  await page.evaluate((html) => {
    const f = document.createElement('iframe')
    f.setAttribute('sandbox', 'allow-scripts')
    f.srcdoc = html
    document.body.append(f)
  }, scenarios[name])
  const r = await result
  await page.close()
  return r
}
try {
  const inline = await run('inline')
  assert.equal(inline.error, undefined, inline.error)
  assert.equal(inline.origin, 'null', 'the frame is sandboxed (origin null)')
  assert.ok(inline.sourceLength > 100_000, 'workerSource holds the worker')
  assert.equal(inline.format, 'openapi')
  assert.ok(inline.totals.reduce((a, b) => a + b, 0) > 0, 'the comparison ran')
  assert.deepEqual(inline.notices, [], 'the Blob worker started: no fallback')
  const fb = await run('fallback')
  assert.equal(fb.error, undefined, fb.error)
  assert.equal(fb.format, 'openapi')
  assert.equal(fb.notices.length, 1, 'the worker file cannot start in the frame: one notice')
  assert.equal(fb.notices[0].kind, 'worker-fallback')
  console.log(
    `worker-inline ok: Blob worker in a sandboxed srcdoc frame (totals [${inline.totals}]); 'auto' fell back: ${fb.notices[0].message}`,
  )
} finally {
  await browser.close()
  server.close()
}
