// The package imports in Node with no DOM (server rendering, scripts): the custom element class is defined over a
// placeholder, defineApiViewer() does nothing, and the headless session compares two documents. The built entry is
// checked too, in a plain Node process, when dist/ exists (build:lib; prepublishOnly always runs it).
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const root = resolve(import.meta.dirname, '../../..')
const built = resolve(root, 'dist/api-doc-viewer.js')

describe('import without a DOM', () => {
  it('the source entry loads; defineApiViewer is a no-op; a page-mode comparison works', async () => {
    expect(typeof (globalThis as any).HTMLElement).toBe('undefined')
    const m = await import('../../../src/index')
    expect(typeof m.ApiViewerElement).toBe('function')
    expect(() => m.defineApiViewer()).not.toThrow()
    const doc = (required: boolean) => ({
      openapi: '3.1.0',
      info: { title: 'Pets', version: '1' },
      paths: {
        '/pets': {
          get: {
            parameters: [{ name: 'limit', in: 'query', required, schema: { type: 'integer' } }],
            responses: { 200: { description: 'OK' } },
          },
        },
      },
    })
    const s = m.createSession({ before: { document: doc(false) }, after: { document: doc(true) } }, { worker: false })
    const info = await s.whenReady()
    expect(info).toMatchObject({ format: 'openapi', diff: true })
    expect(info.summary!.totals.some((n) => n > 0)).toBe(true)
    s.destroy()
  })

  it.skipIf(!existsSync(built))('the built entry in a plain Node process', () => {
    const out = execFileSync(process.execPath, [resolve(root, 'test/package/node-import.mjs'), built], { encoding: 'utf8' })
    expect(out).toContain('node import ok')
  })
})
