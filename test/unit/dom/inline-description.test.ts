// A replaced description in inline changes: the old one above the new one, each the line's whole width (one stacked
// block, never two boxes side by side), each with its own Show more; side by side keeps one per column.
import { describe, expect, it } from 'vite-plus/test'
import { layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'
import { overviewHeadHtml } from '../../../src/dom/viewer/overview'
import { Pane } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'

const LONG_OLD = 'Old words. '.repeat(20).trim()
const LONG_NEW = 'New words. '.repeat(20).trim()
const doc = (old: string, now: string) => parseLines(['=_0 n:Event', `~a1 -q:${old} | +q:${now}`, '=_1 n:id | t:string'].join('\n'))
const pane = (view: ViewMode, old: string, now: string, more = new Set<string>()) =>
  Pane(layout(doc(old, now), view), { view, style: DEFAULT_STYLE, more }, ['v1', 'v2'])
const els = (html: string) => {
  const d = document.createElement('div')
  d.innerHTML = html
  return d
}

describe('a replaced description, inline', () => {
  it('stacks the old one above the new one in one block', () => {
    const d = els(pane('inline', 'Short old.', 'Short new.'))
    const rep = d.querySelectorAll('.lb-qrep')
    expect(rep).toHaveLength(1)
    const parts = [...rep[0]!.children]
    expect(parts).toHaveLength(2)
    expect(parts[0]!.matches('.lb-tk-q.lb-del')).toBe(true)
    expect(parts[0]!.textContent).toBe('Short old.')
    expect(parts[1]!.matches('.lb-tk-q.lb-ins')).toBe(true)
    expect(parts[1]!.textContent).toBe('Short new.')
  })
  it('long parts: each has its own Show more, opened apart', () => {
    const closed = els(pane('inline', LONG_OLD, LONG_NEW))
    const clamps = [...closed.querySelectorAll('.lb-qrep > .lb-clamp')]
    expect(clamps).toHaveLength(2)
    expect(clamps.map((c) => c.querySelector('.lb-more')?.textContent)).toEqual(['Show more', 'Show more'])
    expect(clamps[0]!.querySelector('.lb-del')).not.toBeNull()
    expect(clamps[1]!.querySelector('.lb-ins')).not.toBeNull()
    const [oldKey, newKey] = clamps.map((c) => c.getAttribute('data-key')!)
    expect(oldKey).not.toBe(newKey)
    // opening the new one leaves the old one closed
    const open = els(pane('inline', LONG_OLD, LONG_NEW, new Set([newKey!])))
    const after = [...open.querySelectorAll('.lb-qrep > .lb-clamp')]
    expect(after.map((c) => c.classList.contains('lb-open'))).toEqual([false, true])
    expect(after.map((c) => c.querySelector('.lb-more')?.textContent)).toEqual(['Show more', 'Show less'])
  })
  it('a short old one and a long new one: Show more on the new one only', () => {
    const d = els(pane('inline', 'Short old.', LONG_NEW))
    const rep = d.querySelector('.lb-qrep')!
    expect(rep.children[0]!.matches('.lb-md.lb-del')).toBe(true)
    expect(rep.children[1]!.matches('.lb-clamp')).toBe(true)
    expect(rep.querySelectorAll('.lb-more')).toHaveLength(1)
  })
})

describe('a replaced description, side by side', () => {
  it('stays one per column, nothing stacked', () => {
    const d = els(pane('side-by-side', LONG_OLD, LONG_NEW))
    expect(d.querySelector('.lb-qrep')).toBeNull()
    const row = [...d.querySelectorAll('.lb-r')].find((r) => r.querySelector('.lb-tk-q'))!
    const cells = row.querySelectorAll('.lb-c')
    expect(cells).toHaveLength(2)
    expect(cells[0]!.querySelector('.lb-tk-q.lb-del')).not.toBeNull()
    expect(cells[0]!.querySelector('.lb-ins')).toBeNull()
    expect(cells[1]!.querySelector('.lb-tk-q.lb-ins')).not.toBeNull()
    expect(cells[1]!.querySelector('.lb-del')).toBeNull()
  })
})

describe('T-36 one seam for descriptions', () => {
  const lines = parseLines(['=_0 n:Event', '=_1 n:id | q:Some *text*'].join('\n'))
  const draw = (md?: (t: string) => string) =>
    els(Pane(layout(lines, 'docs'), { view: 'docs', style: DEFAULT_STYLE, more: new Set<string>(), md }, ['v1', 'v2']))

  it('t36 the description token renders what ctx.md returns', () => {
    const d = draw((t) => '<i>' + t + '</i>')
    const q = d.querySelector('.lb-tk-q')!
    expect(q.querySelector('i')?.textContent).toBe('Some *text*')
    expect(q.querySelector('em')).toBeNull()
  })
  it('t36 without ctx.md it renders renderMarkdown', () => {
    const q = draw().querySelector('.lb-tk-q')!
    expect(q.querySelector('em')?.textContent).toBe('text')
  })
  it('t36 a LinesView draws descriptions through its describe option', () => {
    const h = document.createElement('div')
    h.style.height = '400px'
    document.body.append(h)
    const view = new LinesView(h, lines, { view: 'docs', describe: (t) => '<i>' + t + '</i>' })
    expect(h.querySelector('.lb-tk-q i')?.textContent).toBe('Some *text*')
    view.destroy()
    h.remove()
  })
  it('t36 the overview head renders the description through describe', () => {
    const outline = { title: 'T', description: 'Hello *x*', format: 'openapi', stats: [], groupings: [], groups: {}, entries: new Map() }
    const plain = overviewHeadHtml({ format: 'openapi', outline } as any)
    expect(plain).toContain('<em>x</em>')
    const html = overviewHeadHtml({ format: 'openapi', outline, describe: (t: string) => '<i>' + t + '</i>' } as any)
    expect(html).toContain('<i>Hello *x*</i>')
    expect(html).not.toContain('<em>')
  })
})
