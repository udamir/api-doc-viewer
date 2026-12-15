// T-27 (api-viewer-next#008, R-09): the docs describe the adaptive layout. `pnpm docs:build` builds them (the build itself is
// the other half of the case); this is their content: the section "Narrow screens and touch" of the displays guide with the
// widths, the container rule, the compact bar, `appliedLayout` and the embed's panel; the styling and custom-shell guides'
// notes; and the API page no longer saying the shell has "no toolbar" without the qualification (the compact bar).
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const ROOT = path.resolve(import.meta.dirname, '../../..')
const read = (f: string): string => fs.readFileSync(path.join(ROOT, f), 'utf8')

/** the text of a `## heading` section of a markdown file, up to the next `## ` heading */
function section(md: string, heading: string): string {
  const lines = md.split('\n')
  const at = lines.findIndex((l) => /^##\s/.test(l) && l.replace(/^##\s+/, '').trim() === heading)
  if (at < 0) return ''
  const rest = lines.slice(at + 1)
  const end = rest.findIndex((l) => /^##\s/.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).join('\n')
}

describe('t27 docs: narrow screens and touch', () => {
  const displays = read('docs/guide/displays.md')
  const narrow = section(displays, 'Narrow screens and touch')

  it('t27 displays.md has the section "Narrow screens and touch"', () => {
    expect(narrow.length).toBeGreaterThan(400)
  })
  it('t27 lists the three widths 640, 900 and 1200', () => {
    for (const w of ['640', '900', '1200']) expect(narrow, `the width ${w}`).toContain(w)
  })
  it("t27 states the container rule: the host's width, not the window's", () => {
    expect(narrow).toMatch(/container/i)
    expect(narrow).toMatch(/host'?s? (own )?width|width of (its|the) host/i)
    expect(narrow).toMatch(/window|viewport/i)
  })
  it('t27 describes the compact bar, the drawer and the sheets', () => {
    expect(narrow).toMatch(/compact bar|compact toolbar/i)
    expect(narrow).toMatch(/drawer/i)
    expect(narrow).toMatch(/sheet/i)
  })
  it('t27 names appliedLayout and the inline compare below 900', () => {
    expect(narrow).toContain('appliedLayout')
    expect(narrow).toMatch(/inline/i)
  })
  it('t27 covers touch sizes and the embed panel below the lines', () => {
    expect(narrow).toMatch(/touch|coarse/i)
    expect(narrow).toMatch(/44/)
    expect(narrow).toMatch(/embed/i)
    expect(narrow).toMatch(/panel/i)
  })
  it('t27 the other guides carry their notes (styling: size container; custom shell: touch sizes)', () => {
    expect(read('docs/guide/styling.md')).toMatch(/size container|container-type|containment/i)
    expect(read('docs/guide/custom-shell.md')).toMatch(/touch/i)
  })
  it('t27 docs/api/index.md does not say "no toolbar" without a qualification', () => {
    const api = read('docs/api/index.md')
    // every sentence that says the shell has no toolbar also names the compact bar or the narrow widths
    const sentences = api.split(/(?<=[.!?])\s+|\n/).filter((s) => /no toolbar/i.test(s))
    for (const s of sentences) expect(s, s).toMatch(/compact|narrow|phone|hideCompactToolbar/i)
    expect(api).toMatch(/compact (bar|toolbar)/i)
  })
})
