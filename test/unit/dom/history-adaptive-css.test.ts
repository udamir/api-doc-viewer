// History at narrow widths and on touch, the stylesheet's part (api-viewer-next#008 Phase 8; design.md T-29, and the
// merge gap "the bar's status text is clipped"). #007's final design is the truth (its D-31, D-32, D-25), not #008's
// older text: the Diff icon (`.av-hs-diff`) and the swap button (`.av-hb-swap`), not "View / Compare" and `av-hb-arrow`.
// happy-dom has no layout, so these read `src/dom/styles.css`; the geometry is checked in the UI scenarios (T-29).
//
// Assumptions the implementer may adjust (the behaviour matters, not the exact property):
// - Below 640 the pickers' wrapper takes a row of its own through `flex-basis: 100%`, `width: 100%` or
//   `grid-column: 1 / -1`; each picker then shares it (`flex` grows) and loses its 340px cap (`max-width: none | 100%`).
// - The exit button's label span is hidden by `display: none` inside `@container av (width < 640px)` only.
// - A coarse pointer (`@media (pointer: coarse)`, or `(hover: none), (pointer: coarse)`) gives the bar's buttons 44 px:
//   min-height on pickers, swap, exit and Retry; min-width on swap and exit (the exit is an icon below 640).
import { describe, expect, it } from 'vite-plus/test'
import { type Rule, scanCss } from '../../helpers/css-rules'

const rules = scanCss('src/dom/styles.css')
const flat = (s: string) => s.replace(/\s+/g, '')
const inPhone = (r: Rule) => r.at.some((a) => /^@container av\b/.test(a) && flat(a).includes('width<640px') && !flat(a).includes('<='))
const inCoarse = (r: Rule) => r.at.some((a) => a.startsWith('@media') && /pointer:\s*coarse/.test(a))
/** a rule that reaches class `cls` itself (the last compound of one of its selectors) */
const reaches = (r: Rule, cls: string) =>
  r.selectors.some((s) => new RegExp(`${cls.replace(/[-.]/g, '\\$&')}(?![\\w-])[^\\s>+~]*$`).test(s.trim()))
const reachesAny = (r: Rule, cls: string) => r.selectors.some((s) => new RegExp(`${cls.replace(/[-.]/g, '\\$&')}(?![\\w-])`).test(s))
const px = (v: string | undefined) => (v && /^(\d+(?:\.\d+)?)px$/.test(v.trim()) ? Number(v.trim().slice(0, -2)) : 0)

describe('T-29 the history bar below 640 px (two rows)', () => {
  it('t29 the pickers take a row of their own', () => {
    const r = rules.filter((x) => inPhone(x) && reaches(x, '.av-hb-picks'))
    expect(r.length, 'a rule for .av-hb-picks inside @container av (width < 640px)').toBeGreaterThan(0)
    const full = r.some(
      (x) =>
        x.decls['flex-basis'] === '100%' ||
        x.decls.width === '100%' ||
        /^1\s*\/\s*-1$/.test(x.decls['grid-column'] ?? '') ||
        /^1 1 100%$/.test(x.decls.flex ?? ''),
    )
    expect(full).toBe(true)
  })

  it('t29 each picker shares the row and has no 340 px cap', () => {
    const r = rules.filter((x) => inPhone(x) && reaches(x, '.av-hb-pick'))
    expect(r.length, 'a rule for .av-hb-pick inside @container av (width < 640px)').toBeGreaterThan(0)
    const grows = r.some((x) => Number((x.decls.flex ?? x.decls['flex-grow'] ?? '0').split(/\s+/)[0]) >= 1)
    expect(grows).toBe(true)
    const uncapped = r.some((x) => ['none', '100%'].includes(x.decls['max-width'] ?? ''))
    expect(uncapped).toBe(true)
  })

  it('t29 the exit label span is hidden below 640 and nowhere else (the button keeps its aria-label)', () => {
    const hide = rules.filter((x) => reachesAny(x, '.av-hb-exit-l') && x.decls.display === 'none')
    expect(hide.length, 'a display: none rule for .av-hb-exit-l').toBeGreaterThan(0)
    expect(hide.every(inPhone)).toBe(true)
  })
})

describe('T-29 history on touch', () => {
  it('t29 the Diff icon shows without hover, and hides only by :hover / :focus-within rules (D-31, #008 D-20)', () => {
    const none = rules.filter((x) => x.at.some((a) => /hover:\s*none/.test(a)) && x.selectors.some((s) => s.includes('.av-hs-diff')))
    expect(none.some((x) => x.decls.opacity === '1')).toBe(true)
    // the icon's slot always holds the row's last column: nothing displaces the row height (D-31)
    expect(rules.some((x) => reaches(x, '.av-hs-acts') && x.decls.display === 'none')).toBe(false)
  })

  it('t29 under a coarse pointer the bar’s buttons are 44 px: pickers, swap, exit, Retry', () => {
    const find = (cls: string, prop: 'min-height' | 'min-width') =>
      Math.max(0, ...rules.filter((x) => inCoarse(x) && reachesAny(x, cls)).map((x) => px(x.decls[prop])))
    for (const cls of ['.av-hb-pick', '.av-hb-swap', '.av-hb-exit', '.av-hb-retry'])
      expect(find(cls, 'min-height'), `${cls} min-height`).toBeGreaterThanOrEqual(44)
    for (const cls of ['.av-hb-swap', '.av-hb-exit']) expect(find(cls, 'min-width'), `${cls} min-width`).toBeGreaterThanOrEqual(44)
  })

  it('t29 the View | Diff segment (the changes bar’s .av-cb-lay) is already 44 px on a coarse pointer', () => {
    const r = rules.filter((x) => inCoarse(x) && reachesAny(x, '.av-cb-lay'))
    expect(Math.max(0, ...r.map((x) => px(x.decls['min-height'])))).toBeGreaterThanOrEqual(44)
  })

  it('t29 the 44 px hit area of the Diff icon does not change the 48 px row (D-31): the token is not touched', () => {
    const touched = rules.filter((x) => inCoarse(x) && '--av-hs-row-h' in x.decls)
    expect(touched).toEqual([])
    expect(rules.some((x) => reaches(x, '.av-hs-i') && x.at.length === 0 && /var\(--av-hs-row-h\)/.test(x.decls.height ?? ''))).toBe(true)
  })
})

describe('T-37 the bar’s status text is not clipped in a narrow column (merge gap)', () => {
  const base = rules.filter((x) => x.at.length === 0 && x.selectors.some((s) => s.trim() === '.av-hb-status'))

  it('t37 the status does not start from a zero basis: with `flex: 1 1 0` it shrank to "C…" beside the chip, the segment and the exit', () => {
    expect(base.length).toBeGreaterThan(0)
    const basis = (r: Rule) => {
      const sh = (r.decls.flex ?? '').trim().split(/\s+/)
      return r.decls['flex-basis'] ?? (sh.length >= 3 ? sh[2] : sh.length === 1 && /^\d+$/.test(sh[0]!) ? '0' : 'auto')
    }
    const last = base.map(basis).at(-1)!
    expect(['0', '0px', '0%']).not.toContain(last)
  })
})
