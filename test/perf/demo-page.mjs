// The page the perf and scroll harnesses open: the docs portal's demo (/demo, docs/.vitepress/theme/demo/demo.ts),
// with its URL parameters (?worker=0, ?pane=stacked, ?examples=sidebar, ?scroll=standard, …, #example=<id>), its
// `window.viewer` and its `#status` ("… loaded in N ms" once a document is ready).
//
// Where it comes from: a page URL (a running portal, `pnpm dev` or `pnpm docs:preview`:
// http://localhost:5173/api-doc-viewer/demo; or any page with the same hooks), a port of a running portal, or else the
// built portal (pnpm docs:build: docs/.vitepress/dist) served here at its base path.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
/** the portal's base path (docs/.vitepress/config.ts) */
export const DOCS_BASE = '/api-doc-viewer/'
/** the built portal */
export const DOCS_DIST = path.join(ROOT, 'docs/.vitepress/dist')

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }

/** serve a built site from `dir` under `prefix` (a clean URL `/x` is `x.html`); resolves to the server and its base URL */
export function serve(dir, prefix = '/') {
  const server = http.createServer((req, res) => {
    let u = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    if (!u.startsWith(prefix)) return void res.writeHead(404).end()
    u = '/' + u.slice(prefix.length)
    let f = path.join(dir, path.normalize(u))
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html')
    if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html'
    if (!f.startsWith(dir) || !fs.existsSync(f)) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
    fs.createReadStream(f).pipe(res)
  })
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, base: `http://127.0.0.1:${server.address().port}${prefix}` })))
}

/** the demo page of a portal running on `port` */
export const portalDemo = (port) => `http://localhost:${port}${DOCS_BASE}demo`

/**
 * The demo page to open: `url` when given, else the portal on `port`, else the built portal in `dir` served here.
 * `close()` stops the server it started (if any).
 */
export async function demoPage({ url, port, dir } = {}) {
  if (url) return { url, close() {} }
  if (port) return { url: portalDemo(port), close() {} }
  const d = path.resolve(ROOT, dir ?? DOCS_DIST)
  if (!fs.existsSync(path.join(d, 'demo.html'))) throw new Error(`no built portal in ${d}: run pnpm docs:build (or give a running demo's URL)`)
  const s = await serve(d, DOCS_BASE)
  return { url: `${s.base}demo`, base: s.base, server: s.server, close: () => s.server.close() }
}
