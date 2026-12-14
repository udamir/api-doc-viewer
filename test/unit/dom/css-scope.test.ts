// The library's CSS and markup stay inside its own roots: every class is prefixed (lb- for the lines and what is drawn
// with them, av- for the shells), and every selector starts at a prefixed class (or the popover layer), so no rule can
// match an element of the host page.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { LinesView } from '../../../src/lines/view'
import { fixtureCases } from '../../helpers/fixtures'
import { host } from '../../helpers/geometry'

const CSS = ['src/lines/lines.css', 'src/dom/styles.css']
const PREFIXED = /^(lb|av)-/

/** the selectors of a stylesheet, one per comma-separated part (at-rule preludes and keyframe steps left out) */
function selectors(file: string): string[] {
  const css = fs.readFileSync(path.join(process.cwd(), file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const out: string[] = []
  for (const m of css.matchAll(/([^{}]+)\{/g)) {
    const s = m[1]!.trim()
    if (!s || s.startsWith('@') || /^(from|to|[\d.]+%)$/.test(s)) continue
    for (const one of s.split(/,(?![^(]*\))/)) out.push(one.trim())
  }
  return out
}

/** the leading compound of a selector: up to its first combinator outside parentheses */
function leading(sel: string): string {
  let depth = 0
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]!
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (depth === 0 && /[\s>+~]/.test(c)) return sel.slice(0, i)
  }
  return sel
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('the library CSS stays in its roots', () => {
  it.each(CSS)('%s: every class is prefixed and every selector starts at a prefixed class or #lb-layer', (file) => {
    const sels = selectors(file)
    expect(sels.length).toBeGreaterThan(50)
    const unprefixed = new Set<string>()
    const unscoped: string[] = []
    for (const s of sels) {
      for (const m of s.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) if (!PREFIXED.test(m[1]!)) unprefixed.add(m[1]!)
      if (!/\.(lb|av)-[\w-]+|#lb-layer\b/.test(leading(s))) unscoped.push(s)
    }
    expect([...unprefixed], 'classes without lb- / av-').toEqual([])
    expect(unscoped, 'selectors whose leading compound is a bare element, attribute or unprefixed class').toEqual([])
  })

  it('the lines draw only prefixed classes', () => {
    const seen = new Set<string>()
    for (const file of ['e2e/openapi-3.1-changes.json', 'e2e/asyncapi-3.0-changes.json', 'openapi.json']) {
      for (const c of fixtureCases(file).slice(0, 12))
        for (const view of c.views) {
          const h = host()
          const v = new LinesView(h, c.lines, { view, height: 'auto', maxHeight: 'none', style: { options: 'segments' } })
          for (const el of h.querySelectorAll('*')) for (const k of el.classList) seen.add(k)
          v.destroy()
        }
    }
    expect(seen.size).toBeGreaterThan(40)
    expect([...seen].filter((k) => !PREFIXED.test(k))).toEqual([])
  })
})

// T-25: the description links' look (design.md D-04) in both stylesheets, scoped, and links in changed text inherit
// the red / green
describe('T-25 description link rules', () => {
  const css = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = (file: string) => [...css(file).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }))
  it.each([
    ['src/lines/lines.css', '.lb-md'],
    ['src/dom/styles.css', '.av-md'],
  ])('%s: .lb-sl dotted, .lb-rl, .lb-ext, changed-text links inherit', (file, root) => {
    const rs = rules(file)
    const has = (sel: RegExp, body: RegExp) => rs.some((r) => sel.test(r.sel) && body.test(r.body))
    const esc = root.replace('.', '\\.')
    expect(has(new RegExp(`${esc} a\\.lb-sl ?> ?code`), /underline dotted/), 'schema code dotted').toBe(true)
    expect(has(new RegExp(`${esc} a\\.lb-sl:hover`), /text-decoration-style: ?solid/), 'solid on hover').toBe(true)
    expect(has(/a\.lb-rl/, /text-decoration/), 'rule link').toBe(true)
    expect(has(/\.lb-ext(?!:)/, /currentColor/), 'external icon drawn with borders').toBe(true)
    expect(has(/\.lb-ext::after/, /content: ?""/), 'icon arrow, no text').toBe(true)
    expect(has(new RegExp(`${esc}:is\\(\\.lb-ins, ?\\.lb-del\\) a`), /color: ?inherit/), 'links in changed text inherit').toBe(true)
    expect(has(/lb-sl ?> ?code/, /color: ?inherit/), 'schema code in changed text inherits').toBe(true)
    expect(has(new RegExp(`${esc}\\.lb-del a`), /line-through/), 'struck in removed text').toBe(true)
  })
})
