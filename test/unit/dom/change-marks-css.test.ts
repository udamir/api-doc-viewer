// The change colours in the stylesheets (api-viewer-next#006): T-14 the tokens (light and dark, the prototype's
// values), no underline on word marks, and marks that add colour only (no padding, margin or border on a mark).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const LINES = read('src/lines/lines.css')
const SHELL = read('src/dom/styles.css')

/** the declarations of every rule whose selector list matches `sel` */
const rules = (css: string, sel: RegExp): string[] =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => sel.test(m[1]!)).map((m) => m[2]!)
/** a custom property's value in the rule blocks of a selector */
const token = (css: string, sel: RegExp, name: string): string | undefined => {
  for (const d of rules(css, sel)) {
    const m = new RegExp(`${name}:\\s*([^;}]+)`).exec(d)
    if (m) return m[1]!.trim()
  }
  return undefined
}
const LIGHT = /^\s*\.lb-theme\s*$/
const DARK = /^\s*\.lb-theme\[data-theme="dark"\]\s*$/
const SYSTEM_DARK = /\.lb-theme:not\(\[data-theme="light"\]\)/

describe('T-14 the change tokens and rules', () => {
  it('t14 light and dark changed colours (prototype A, amber)', () => {
    expect(token(LINES, LIGHT, '--chg-fg')).toBe('#6b4200')
    expect(token(LINES, LIGHT, '--chg-old')).toBe('#fcefc7')
    expect(token(LINES, LIGHT, '--chg-new')).toBe('#f9e094')
    expect(token(LINES, LIGHT, '--chg-band')).toBe('#fef8e6')
    for (const sel of [DARK, SYSTEM_DARK]) {
      expect(token(LINES, sel, '--chg-fg')).toBe('#f6d27a')
      expect(token(LINES, sel, '--chg-old')).toBe('#473b15')
      expect(token(LINES, sel, '--chg-new')).toBe('#6f5810')
      expect(token(LINES, sel, '--chg-band')).toBe('#2d2818')
      expect(token(LINES, sel, '--chg-bg')).toBe('#2d2818')
      expect(token(LINES, sel, '--add-bg')).toBe('#10301e')
      expect(token(LINES, sel, '--rem-bg')).toBe('#3a1618')
      expect(token(LINES, sel, '--add-chip')).toBe('#2c4a1c')
      expect(token(LINES, sel, '--rem-chip')).toBe('#5a2326')
    }
    expect(token(SHELL, /\.av-root\[data-theme="dark"\]/, '--av-add-bg')).toBe('#10301e')
    expect(token(SHELL, /\.av-root\[data-theme="dark"\]/, '--av-remove-bg')).toBe('#3a1618')
  })
  it('t14 a mode class maps the pair colours to removed / added', () => {
    expect(rules(LINES, /\.lb-marks-ar/).join('')).toMatch(/--lb-was-bg/)
    expect(rules(LINES, /\.lb-marks-ar/).join('')).toMatch(/--lb-now-bg/)
    expect(rules(LINES, /\.lb-was\b/).join('')).toMatch(/var\(--lb-was-bg\)/)
    expect(rules(LINES, /\.lb-now\b/).join('')).toMatch(/var\(--lb-now-bg\)/)
    expect(rules(LINES, /\.lb-wdc\b/).length).toBeGreaterThan(0)
    expect(rules(LINES, /\.lb-r-chg \.lb-c\b/).join('')).toMatch(/var\(--chg-band\)/)
  })
  it('t14 no underline on word marks; the strike stays on removed words', () => {
    // the mark itself, not a link inside it (a link keeps its underline: link-in-text-block)
    for (const d of rules(LINES, /ins\.lb-wda(\.lb-wdc)?(?![\w-]| a)/)) expect(d).not.toMatch(/text-decoration[^;]*underline/)
    expect(rules(LINES, /del\.lb-wdr/).join('')).toMatch(/line-through/)
  })
  it('t14 marks add colour only: no padding, margin or border on the mark rules', () => {
    const marks = /(ins\.lb-wda|del\.lb-wdr|\.lb-wdc|\.lb-was|\.lb-now)(?![\w-])/
    const decl = rules(LINES, marks).join(';')
    expect(decl).not.toMatch(/(^|;)\s*(padding|margin|border(?!-radius))[\w-]*\s*:/)
  })
})
describe('the modes differ in colour only (owner: same badges and line heights in both)', () => {
  it('a rule naming .lb-marks-ar sets colour tokens or colour only', () => {
    const all = [...LINES.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /lb-marks-ar/.test(m[1]!))
    expect(all.length).toBeGreaterThan(0)
    for (const m of all) for (const d of m[2]!.split(';').filter((x) => x.trim())) expect(d.trim()).toMatch(/^(--[\w-]+|color)\s*:/)
  })
})
describe('the placeholder hatch continues across rows', () => {
  it('anchored by the row phase --hy, not by a fixed attachment (dropped under a transformed layer)', () => {
    expect(LINES).not.toMatch(/lb-hatch[^{]*\{[^}]*background-attachment:\s*fixed/)
    expect(rules(LINES, /^\s*\.lb-c\.lb-hatch\s*$/).join('')).toMatch(/var\(--hy/)
  })
  it('the Examples hatch repeats once per code line (1.55em)', () => {
    expect(rules(LINES, /^\s*\.lb-xd-hatch\s*$/).join('')).toMatch(/1\.55em/)
  })
})
