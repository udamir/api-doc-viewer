// The stylesheets' layout queries (api-viewer-next#008): the shells query their own width (`@container av`) at the
// three widths of `BREAKPOINTS`, never the window's; the container is declared on the two shell roots only; the
// third (examples) track exists only at 1200 px and wider; and every rule that reaches the sidebar's or the examples
// pane's children also reaches them through the dialog wrapper.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { BREAKPOINTS } from '../../../src/dom/adaptive'

const FILES = ['src/dom/styles.css', 'src/lines/lines.css']

interface Rule {
  file: string
  /** the at-rule preludes around it, outermost first (`@container av (width >= 1200px)`) */
  at: string[]
  selectors: string[]
  /** property → value */
  decls: Record<string, string>
}
interface AtRule {
  file: string
  prelude: string
}

/** a scan of one stylesheet: its style rules with their at-rule context, and every at-rule prelude */
function scan(file: string): { rules: Rule[]; ats: AtRule[] } {
  const css = fs
    .readFileSync(path.join(process.cwd(), file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
  const rules: Rule[] = []
  const ats: AtRule[] = []
  const stack: { prelude: string; at: boolean; body: string }[] = []
  let buf = ''
  const decls = (body: string) => {
    const out: Record<string, string> = {}
    for (const part of body.split(';')) {
      const i = part.indexOf(':')
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
    }
    return out
  }
  for (const ch of css) {
    if (ch === '{') {
      const prelude = buf.trim().replace(/\s+/g, ' ')
      buf = ''
      const at = prelude.startsWith('@')
      if (at) ats.push({ file, prelude })
      stack.push({ prelude, at, body: '' })
    } else if (ch === '}') {
      const top = stack.pop()!
      const rest = buf.trim()
      if (!top.at && !/^(from|to|[\d.]+%)$/.test(top.prelude)) {
        const inKeyframes = stack.some((s) => /^@(-\w+-)?keyframes/.test(s.prelude))
        if (!inKeyframes) {
          rules.push({
            file,
            at: stack.filter((s) => s.at).map((s) => s.prelude),
            selectors: top.prelude.split(/,(?![^(]*\))/).map((s) => s.trim()),
            decls: decls(top.body + rest),
          })
        }
      }
      buf = ''
    } else if (ch === ';' && stack.length && !stack[stack.length - 1]!.at) {
      stack[stack.length - 1]!.body += `${buf};`
      buf = ''
    } else buf += ch
  }
  return { rules, ats }
}

const all = FILES.map(scan)
const rules = all.flatMap((s) => s.rules)
const ats = all.flatMap((s) => s.ats)

describe('T-02 the layout queries of the stylesheets', () => {
  it('t02 the scan sees the stylesheets', () => {
    expect(rules.length).toBeGreaterThan(300)
    expect(rules.some((r) => r.selectors.includes('.av-root'))).toBe(true)
  })

  it('t02 every @container av condition uses only the widths of BREAKPOINTS, and all three are used', () => {
    const named = ats.filter((a) => /^@container\s+av\b/.test(a.prelude))
    expect(named.length).toBeGreaterThan(0)
    const allowed = new Set<number>(Object.values(BREAKPOINTS))
    const used = new Set<number>()
    for (const a of named) {
      const widths = [...a.prelude.matchAll(/(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]))
      expect(widths.length, a.prelude).toBeGreaterThan(0)
      for (const w of widths) {
        expect(allowed.has(w), `${a.prelude} uses ${w}px`).toBe(true)
        used.add(w)
      }
      // a width condition, in the range syntax the design uses
      expect(a.prelude, a.prelude).toMatch(/\(\s*(\d+px\s*<=?\s*)?width\s*(<|>=|<=|>)?/)
    }
    expect([...used].sort((a, b) => a - b)).toEqual(Object.values(BREAKPOINTS).sort((a, b) => a - b))
  })

  it('t02 no @media query is about a width (the shells ask their own box, not the window)', () => {
    const bad = ats.filter((a) => a.prelude.startsWith('@media') && /\bwidth\b/.test(a.prelude)).map((a) => `${a.file}: ${a.prelude}`)
    expect(bad).toEqual([])
  })

  it('t02 `container: av / inline-size` is declared on the two shell roots, and only there', () => {
    const decl = rules.filter((r) => 'container' in r.decls || 'container-name' in r.decls)
    expect(decl).toHaveLength(1)
    const [r] = decl
    expect(r!.decls.container?.replace(/\s+/g, '')).toBe('av/inline-size')
    expect(r!.at).toEqual([])
    expect(r!.selectors.map((s) => s.replace(/\s+/g, ''))).toEqual(['.av-root:has(>.av-body)', '.av-root.av-embed'])
    // the overview table's own box stays an unnamed container
    const types = rules.filter((x) => 'container-type' in x.decls).flatMap((x) => x.selectors)
    expect(types).toEqual(['.av-ovt'])
  })

  const inDesktop = (r: Rule) =>
    r.at.some((a) => /^@container\s+av\b/.test(a) && /width\s*>=\s*1200px/.test(a) && !/<|<=/.test(a.replace(/>=/g, '')))

  it('t02 the third track and the :has(> .av-expane[hidden]) rules exist only inside (width >= 1200px)', () => {
    const third = rules.filter(
      (r) =>
        r.selectors.some((s) => s.includes(':has(> .av-expane[hidden])')) || /var\(--av-ex-w/.test(r.decls['grid-template-columns'] ?? ''),
    )
    expect(third.length).toBeGreaterThanOrEqual(5)
    const outside = third.filter((r) => !inDesktop(r)).map((r) => `${r.file}: ${r.selectors.join(', ')} [${r.at.join(' > ')}]`)
    expect(outside).toEqual([])
  })

  it('t02 every selector that reaches an aside child through `>` has its :where(.av-dlg) twin', () => {
    const twinOf = (s: string) => s.replace(/(\.av-(?:expane|outline))\s*>\s*/, '$1 > :where(.av-dlg) > ')
    const sels = new Set<string>()
    for (const r of rules) for (const s of r.selectors) sels.add(s.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' '))
    const direct = [...sels].filter((s) => /\.av-(?:expane|outline) >/.test(s) && !s.includes(':where(.av-dlg)'))
    expect(direct.length).toBeGreaterThan(0)
    const missing = direct.filter((s) => !sels.has(twinOf(s))).map((s) => `${s}  (no ${twinOf(s)})`)
    expect(missing).toEqual([])
  })

  it('t02 .av-dlg is display: contents unless it has role="dialog"', () => {
    const plain = (s: string) => /(^|[\s>])\.av-dlg$/.test(s) || /^:where\(\.av-dlg\)$/.test(s)
    const contents = rules.filter((r) => r.selectors.some(plain))
    expect(contents.length).toBeGreaterThan(0)
    for (const r of contents) expect(r.decls.display, r.selectors.join(', ')).toBe('contents')
    const dialog = rules.filter((r) => r.selectors.some((s) => /\.av-dlg\[role=["']?dialog["']?\]$/.test(s)))
    expect(dialog.length).toBeGreaterThan(0)
    expect(dialog.some((r) => r.decls.display === 'flex')).toBe(true)
    expect(dialog.every((r) => r.decls.display !== 'contents')).toBe(true)
  })
})

// Owner decision (2026-12-15, D-06): the phone sheet peeks at 88 px on every pointer, a coarse one included. The token
// `--av-peek-h` is set once, at the root, outside any at-rule (no `@media (pointer: coarse)` override); the peek's
// height, the entry's bottom inset and the drag's minimum and snap point (`Overlays`, sheet.test.ts) all read it.
describe('T-07 the phone peek is 88 px on every pointer (D-06)', () => {
  it('t07 --av-peek-h is declared once, 88px, outside any media or container query', () => {
    const decl = rules.filter((r) => '--av-peek-h' in r.decls)
    expect(decl.map((r) => ({ at: r.at, v: r.decls['--av-peek-h'] }))).toEqual([{ at: [], v: '88px' }])
  })

  it('t07 the coarse pointer fits the grab and the 44 px tab row in the peek, without changing its height', () => {
    const coarse = rules.filter((r) => r.at.some((a) => /pointer:\s*coarse/.test(a)))
    expect(coarse.length).toBeGreaterThan(0)
    expect(
      coarse.every(
        (r) => !('--av-peek-h' in r.decls) && !r.selectors.some((s) => /\.av-right-peek .*\.av-expane$/.test(s) && 'height' in r.decls),
      ),
    ).toBe(true)
    // the grab is the whole peek under the tab row (its 44 px hit area overlaps the tab row's padding)
    const grab = coarse.find((r) => r.selectors.includes('.av-right-peek .av-expane .av-sheet-grab'))
    expect(grab?.decls).toMatchObject({ position: 'absolute', height: '100%' })
  })
})
