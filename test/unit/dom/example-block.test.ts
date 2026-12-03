// Examples in a comparison: a section's example lines are one block in the lines, each side in its column (side by
// side: before on the left, after on the right, row by row; inline: the before value above the after value), each
// example with its status as a whole (added, removed, changed) and no severity colours. Documentation keeps its
// examples as they are (inline lines, or the panel and columns beside them).
import { describe, expect, it } from 'vite-plus/test'
import { exampleRow, type ExampleLines, statusOf } from '../../../src/lines/example-block'
import { layout } from '../../../src/lines/layout'
import type { LineAction, LineView, ViewMode } from '../../../src/lines/model'
import { Pane } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'

const DSL = [
  'S_0 Request body :: application/json',
  '=_0 n:name | t:string',
  // a changed example: its title and its value differ
  '~u0 z:example | h:Example | -x:card | +x:card — A card payment',
  '~u1 z:example | h:Payload | -c:{"paymentId":"p-1","amount":12.5} | +c:{"paymentId":"p-2","amount":1250}',
  // an added example
  '+n0 z:example | h:Example | x:refund',
  '+_1 z:example | h:Value | c:{"refund":true}',
  // a removed example
  '-b0 z:example | h:Example | x:legacy',
  '-_1 z:example | h:Value | c:{"legacy":1}',
  '=_0 n:after | t:string',
  'S_0 200 OK',
  '=_0 z:example | h:Example | c:{"ok":true}',
].join('\n')

const views = (view: ViewMode) => layout(parseLines(DSL), view)
const html = (view: ViewMode) => {
  const host = document.createElement('div')
  host.innerHTML = Pane(views(view), { view, style: DEFAULT_STYLE, more: new Set() })
  return host
}
const exRows = (h: HTMLElement) => [...h.querySelectorAll<HTMLElement>('.lb-r.lb-rex')]

describe('example blocks: which line is where', () => {
  const L = (rows: [ex: boolean, head: boolean, depth: number, action: LineAction][]): ExampleLines => ({
    count: rows.length,
    isExample: (k) => rows[k]![0],
    isHead: (k) => rows[k]![1],
    depth: (k) => rows[k]![2],
    action: (k) => rows[k]![3],
  })

  it('a run of example lines is a block; Example lines and shallower lines start examples', () => {
    const l = L([
      [false, false, 0, 'same'],
      [true, true, 0, 'change'],
      [true, false, 1, 'change'],
      [true, true, 0, 'add'],
      [true, false, 1, 'add'],
      [false, false, 0, 'same'],
      [true, false, 0, 'same'],
    ])
    expect(exampleRow(l, 0)).toBeUndefined()
    expect(exampleRow(l, 1)).toEqual({ first: true, last: false, head: true, status: 'changed' })
    expect(exampleRow(l, 2)).toEqual({ first: false, last: false, head: false, status: 'changed' })
    expect(exampleRow(l, 3)).toEqual({ first: false, last: false, head: true, status: 'added' })
    expect(exampleRow(l, 4)).toEqual({ first: false, last: true, head: false, status: 'added' })
    // a lone example line: its own block and example
    expect(exampleRow(l, 6)).toEqual({ first: true, last: true, head: true, status: 'unchanged' })
  })

  it('the status of an example as a whole', () => {
    expect(statusOf(['add', 'add'])).toBe('added')
    expect(statusOf(['remove'])).toBe('removed')
    expect(statusOf(['same', 'same'])).toBe('unchanged')
    expect(statusOf(['same', 'add'])).toBe('changed')
    expect(statusOf(['change', 'same'])).toBe('changed')
  })

  it('documentation has no example blocks; a comparison marks every example line', () => {
    expect(views('docs').some((v) => v.ex)).toBe(false)
    for (const view of ['side-by-side', 'inline'] as const) {
      const ex = views(view).filter((v) => v.example)
      expect(ex.length).toBe(7)
      expect(ex.every((v) => v.ex)).toBe(true)
      expect(ex.map((v) => v.ex!.status)).toEqual(['changed', 'changed', 'added', 'added', 'removed', 'removed', 'unchanged'])
      expect(ex.map((v) => v.ex!.head)).toEqual([true, false, true, false, true, false, true])
      // the request's block spans six lines, the response's one
      expect(ex.map((v) => [v.ex!.first, v.ex!.last])).toEqual([
        [true, false],
        [false, false],
        [false, false],
        [false, false],
        [false, false],
        [false, true],
        [true, true],
      ])
    }
  })
})

describe('side by side: the block in the two diff columns', () => {
  it('each example row has the before cell and the after cell, aligned in one row', () => {
    const h = html('side-by-side')
    const rows = exRows(h)
    expect(rows.length).toBe(7)
    for (const r of rows) {
      const cells = r.querySelectorAll(':scope > .lb-c')
      expect(cells.length).toBe(2)
      expect(cells[0]!.classList.contains('lb-cb')).toBe(true)
      expect(cells[1]!.classList.contains('lb-ca')).toBe(true)
    }
    expect(rows[0]!.classList.contains('lb-rex-f')).toBe(true)
    expect(rows[5]!.classList.contains('lb-rex-l')).toBe(true)
  })

  it('changed: the before example on the left, the after one on the right, the status on its first line', () => {
    const [title, value] = exRows(html('side-by-side'))
    expect(title!.className).toMatch(/lb-rex-changed/)
    expect(title!.className).toMatch(/lb-r-chg/)
    expect(title!.querySelector('.lb-cb')!.textContent).toContain('card')
    expect(title!.querySelector('.lb-cb')!.textContent).not.toContain('A card payment')
    expect(title!.querySelector('.lb-ca')!.textContent).toContain('card — A card payment')
    expect(title!.querySelector('.lb-ca .lb-exst-changed')!.textContent).toBe('changed')
    expect(value!.querySelector('.lb-cb')!.textContent).toContain('"p-1"')
    expect(value!.querySelector('.lb-cb')!.textContent).not.toContain('"p-2"')
    expect(value!.querySelector('.lb-ca')!.textContent).toContain('"p-2"')
    // only the first line of an example carries its status and glyph
    expect(value!.querySelector('.lb-exst')).toBeNull()
    expect(title!.querySelector('.lb-g')!.textContent).toBe('~')
    expect(value!.querySelector('.lb-g')!.textContent).toBe('')
  })

  it('added and removed: the missing side shaded, the other side tinted', () => {
    const rows = exRows(html('side-by-side'))
    for (const r of rows.slice(2, 4)) {
      expect(r.className).toMatch(/lb-rex-added/)
      expect(r.className).toMatch(/lb-r-add/)
      expect(r.querySelector('.lb-cb')!.classList.contains('lb-hatch')).toBe(true)
      expect(r.querySelector('.lb-ca')!.classList.contains('lb-hatch')).toBe(false)
    }
    expect(rows[2]!.querySelector('.lb-ca .lb-exst-added')!.textContent).toBe('added')
    for (const r of rows.slice(4, 6)) {
      expect(r.className).toMatch(/lb-rex-removed/)
      expect(r.querySelector('.lb-ca')!.classList.contains('lb-hatch')).toBe(true)
      expect(r.querySelector('.lb-cb')!.classList.contains('lb-hatch')).toBe(false)
    }
    expect(rows[4]!.querySelector('.lb-cb .lb-exst-removed')!.textContent).toBe('removed')
    expect(rows[6]!.className).toMatch(/lb-rex-unchanged/)
    expect(rows[6]!.querySelector('.lb-exst')).toBeNull()
  })

  it('no severity colours and no token marks inside examples: examples are data', () => {
    const h = html('side-by-side')
    for (const r of exRows(h)) {
      expect(r.querySelector('.lb-ins, .lb-del')).toBeNull()
      expect(r.querySelector<HTMLElement>('.lb-g')!.getAttribute('style')).not.toMatch(/--sev-/)
    }
    // the lines around them keep theirs
    expect(h.querySelector('.lb-r:not(.lb-rex) .lb-g[style*="--sev-"]')).toBeNull()
    const hint = exRows(h).map((r) => r.querySelector('.lb-g')!.getAttribute('data-hint'))
    expect(hint).toEqual(['Example changed', '', 'Example added', '', 'Example removed', '', ''])
  })
})

describe('inline: before above after', () => {
  it('a line that differs shows the before value, then the after value, labelled; whole examples stay one value', () => {
    const rows = exRows(html('inline'))
    expect(rows.length).toBe(7)
    const value = rows[1]!
    expect(value.querySelectorAll(':scope > .lb-c').length).toBe(1)
    const sides = value.querySelectorAll('.lb-exstk .lb-exsw > .lb-exside')
    expect([...sides].map((s) => (s.classList.contains('lb-exside-b') ? 'before' : 'after'))).toEqual(['before', 'after'])
    expect(sides[0]!.querySelector('.lb-exside-l')!.textContent).toBe('before')
    expect(sides[0]!.textContent).toContain('"p-1"')
    expect(sides[0]!.textContent).not.toContain('"p-2"')
    expect(sides[1]!.textContent).toContain('"p-2"')
    // an added example: one value, tinted, its status on its first line
    expect(rows[3]!.querySelector('.lb-exstk')).toBeNull()
    expect(rows[2]!.querySelector('.lb-exst-added')).toBeTruthy()
    for (const r of rows) expect(r.querySelector('.lb-ins, .lb-del')).toBeNull()
  })
})

describe('a lines view draws the block', () => {
  it('in a comparison, not in documentation', async () => {
    for (const view of ['side-by-side', 'inline', 'docs'] as const) {
      const host = document.createElement('div')
      document.body.append(host)
      const v = new LinesView(host, parseLines(DSL), { view, height: 'auto', maxHeight: 'none', scroll: 'none' })
      await new Promise((r) => setTimeout(r, 0))
      const lv: readonly LineView[] = v.lineViews
      expect(lv.some((x) => x.ex)).toBe(view !== 'docs')
      expect(!!v.root.querySelector('.lb-rex')).toBe(view !== 'docs')
      v.destroy()
      host.remove()
    }
  })
})
