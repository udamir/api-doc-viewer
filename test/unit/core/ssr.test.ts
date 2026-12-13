// The package imports in Node with no DOM (server rendering, scripts): the custom element class is defined over a
// placeholder, defineApiViewer() does nothing, and the headless session compares two documents. The built entry is
// checked too, in a plain Node process, when dist/ exists (build:lib; prepublishOnly always runs it).
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { compileLinkRules } from '../../../src/core/link-rules'
import { renderMarkdown } from '../../../src/core/md-render'
import { wordDiffHtml } from '../../../src/core/word-diff'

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

describe('T-12 link rules without a DOM', () => {
  const ticket = { pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', flags: 'i', href: 'https://yt.example.com/issue/$0', title: 'Issue $0' }
  const text = 'Fixes BLR-11 and `BLR-12`, see [BLR-13](u) and **BLR-14**.'

  it('t12 rules survive a JSON round trip and render the same HTML', () => {
    const a = renderMarkdown(text, { rules: compileLinkRules([ticket]) })
    const b = renderMarkdown(text, { rules: compileLinkRules(JSON.parse(JSON.stringify([ticket]))) })
    expect(a).toContain('class="lb-rl"')
    expect(b).toBe(a)
  })

  it('t12 rendering with rules touches no DOM global', () => {
    for (const g of ['document', 'window', 'HTMLElement', 'DOMParser']) expect(typeof (globalThis as any)[g], g).toBe('undefined')
    const html = renderMarkdown(text, { rules: compileLinkRules([ticket]) })
    expect(html).toContain('href="https://yt.example.com/issue/BLR-11"')
  })
})

describe('T-14 word diff without a DOM', () => {
  it('t14 wordDiffHtml returns results without touching document or window', () => {
    for (const g of ['document', 'window', 'HTMLElement', 'DOMParser']) expect(typeof (globalThis as any)[g], g).toBe('undefined')
    const d = wordDiffHtml(
      renderMarkdown('The pet name, as the owner calls it.'),
      renderMarkdown('The pet name, as the owner calls it (max 40 chars).'),
    )
    expect(d.fallback).toBe(false)
    expect(d.html('inline')).toContain('<ins class="lb-wda">')
    expect(d.html('before')).not.toContain('<ins')
    expect(d.html('after')).not.toContain('<del')
  })
})
