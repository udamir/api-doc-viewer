// The examples panel's column (`.lb-exs`, beside the lines of a view with `examples: 'panel'`) is a column of the
// view's height whose scroller stretches to its width. No other rule may style the class on its own: a rule meant for
// something else (an inline comparison's example sides, since removed) once made the column wrap and align its
// scroller to the baseline, so the scroller shrank to its 8 px scrollbar and the panel looked empty.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vite-plus/test'

const css = fs.readFileSync(path.resolve(process.cwd(), 'src/lines/lines.css'), 'utf8')
/** every rule's selector list that names `.lb-exs` itself (not `.lb-exs-…`, `.lb-exside`, `.lb-exst`, `.lb-exsw`) */
const rulesOf = (cls: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({ sel: m[1]!.trim(), body: m[2]! }))
    .filter((r) => new RegExp(`\\.${cls}(?![\\w-])`).test(r.sel))

describe('the examples panel column', () => {
  it('is styled only as the column of a view (no bare .lb-exs rule; its content through descendant rules)', () => {
    const rules = rulesOf('lb-exs')
    expect(rules.length).toBeGreaterThan(0)
    for (const r of rules)
      for (const s of r.sel.split(','))
        expect(s.trim(), r.sel).toMatch(
          /^\.lb-(fill|auto)(\.lb-xside)?>\.lb-exs$|^\.lb-exs \.lb-[\w-]+(:last-child)?( [^,]+|>[^,]+)?$|^\.av-expane \S.*$/,
        )
    expect(rules.some((r) => /flex-wrap|align-items:baseline/.test(r.body))).toBe(false)
  })
})
