// The library's CSS and markup stay inside its own roots: every class is prefixed (lb- for the lines and what is drawn
// with them, av- for the shells), and every selector starts at a prefixed class (or the popover layer), so no rule can
// match an element of the host page.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { layout } from '../../../src/lines/layout'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { UsagePanel } from '../../../src/dom/usage-panel'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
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

  it('the Links rules (av-lk-*) are in the stylesheet, each scoped to a prefixed class', () => {
    const lk = selectors('src/dom/styles.css').filter((s) => /\.av-lk-/.test(s))
    expect(lk.length).toBeGreaterThan(5)
    expect(lk.filter((s) => !/^\.(lb|av)-/.test(leading(s)))).toEqual([])
  })

  it('the Links panel draws only prefixed classes', () => {
    const host = document.createElement('div')
    document.body.append(host)
    const panel = new UsagePanel(host, { describe: (e) => ({ title: e, kind: 'schema', badge: { text: '{}', tone: 'shape' } }), file: 'a' })
    panel.set({
      entry: 'x',
      mode: 'diff',
      added: 1,
      removed: 1,
      ms: 0,
      sections: [
        {
          link: 'uses',
          added: 1,
          removed: 1,
          items: Array.from({ length: 20 }, (_, i) => ({
            entry: `schema S${i}`,
            place: 'Response 200',
            section: i % 2 ? 'Parameters' : 'Response 200',
            ...(i === 0 ? { change: 'added' as const } : i === 1 ? { change: 'removed' as const } : {}),
          })),
        },
        { link: 'usedInOperations', added: 0, removed: 0, items: [] },
        { link: 'usedInSchemas', added: 0, removed: 0, items: [{ entry: 'schema T', place: 'T.s' }] },
      ],
    })
    const seen = new Set<string>()
    for (const el of host.querySelectorAll('*')) for (const c of el.classList) if (!PREFIXED.test(c)) seen.add(c)
    expect([...seen]).toEqual([])
    expect(host.querySelector('[class*="av-lk-"]')).not.toBeNull()
    panel.destroy()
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

// T-27 (api-viewer-next#004): the word diff's marks, their generated screen-reader text and their scope
describe('T-27 word diff marks: markup, styles and generated text', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/lines/lines.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  /** the declarations of every rule whose selector list holds `sel` exactly */
  const rule = (sel: string): string[] =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((x) => x.trim() === sel)).map((m) => m[2]!)
  const SR = ['position:absolute', 'width:1px', 'height:1px', 'overflow:hidden', 'clip:rect(0']

  it('t27 generated text before and after each classed mark, clipped like .lb-sr', () => {
    const want: [string, RegExp][] = [
      ['.lb-wd ins.lb-wda::before', /added/i],
      ['.lb-wd ins.lb-wda::after', /end added/i],
      ['.lb-wd del.lb-wdr::before', /removed/i],
      ['.lb-wd del.lb-wdr::after', /end removed/i],
    ]
    for (const [sel, text] of want) {
      // whitespace removed outside the quoted content only ("end added" keeps its space)
      const decl = rule(sel)
        .join(';')
        .replace(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/g, '')
      expect(decl, sel).toMatch(/content:"[^"]+"/)
      expect(decl.match(/content:"([^"]+)"/)![1]!, sel).toMatch(text)
      for (const part of SR) expect(decl, `${sel} ${part}`).toContain(part)
    }
  })
  // #006 (owner, 2026-12-14): no underline; one background per run; the strike stays on removed words
  it('t27 a background for added, a background and strike-through for removed, in the viewer colours, no underline', () => {
    const ins = rule('.lb-wd ins.lb-wda').join(';').replace(/\s+/g, '')
    const del = rule('.lb-wd del.lb-wdr').join(';').replace(/\s+/g, '')
    expect(ins).toContain('color:var(--add-fg)')
    expect(ins).not.toMatch(/text-decoration(-line)?:[^;]*underline/)
    expect(del).toContain('color:var(--rem-fg)')
    expect(del).toMatch(/text-decoration(-line)?:[^;]*line-through/)
    for (const d of [ins, del]) expect(d).toMatch(/background:/)
  })
  it('t27 no rule styles an unclassed ins or del inside .lb-wd', () => {
    const sels = [...css.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1]!.split(',').map((x) => x.trim()))
    const wd = sels.filter((s) => s.includes('.lb-wd'))
    expect(wd.length).toBeGreaterThan(4)
    expect(wd.filter((s) => /\b(ins|del)\b(?!\.lb-wd[ar])/.test(s))).toEqual([])
    // every selector starts at the module's own class (the scope rule)
    for (const s of wd) expect(s.startsWith('.lb-wd') || /^\.lb-[\w-]+/.test(s), s).toBe(true)
  })
  it("t27 the marks are INS / DEL elements with their classes; the DOM holds no text but the description's", () => {
    const doc = parseLines(
      [
        '=_0 n:Event',
        '~a1 -q:Returns the list of pets owned by the current user. | +q:Returns the list of pets owned by the authenticated user.',
      ].join('\n'),
    )
    for (const view of ['inline', 'side-by-side'] as const) {
      const d = document.createElement('div')
      d.innerHTML = Pane(layout(doc, view), {
        view,
        style: DEFAULT_STYLE,
        more: new Set<string>(),
        words: (b, a) => wordDiffHtml(b, a),
      } as RenderContext)
      const wds = [...d.querySelectorAll('.lb-wd')]
      expect(wds.length).toBeGreaterThan(0)
      const marks = wds.flatMap((w) => [...w.querySelectorAll('ins,del')])
      expect(marks.length).toBeGreaterThan(0)
      for (const m of marks) {
        expect(m.tagName === 'INS' ? m.classList.contains('lb-wda') : m.tagName === 'DEL' && m.classList.contains('lb-wdr')).toBe(true)
        expect(m.textContent!.trim()).not.toBe('')
        expect(m.querySelector('[hidden], .lb-sr, [aria-hidden]')).toBeNull()
      }
      // the visible text of the .lb-wd is the descriptions' words, nothing added for screen readers
      const text = wds.map((w) => w.textContent).join('|')
      expect(text).not.toMatch(/\b(added|removed)\b:?/)
      expect(wds.flatMap((w) => [...w.querySelectorAll('.lb-sr, [hidden], [aria-hidden="true"]')])).toHaveLength(0)
    }
  })
})
