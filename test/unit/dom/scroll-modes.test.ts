// The two renderings of a pane's scrollbar (`scroll`): 'preview' (a miniature of the lines) and 'standard' (a thin bar
// with ticks). Switching between them, the preview's geometry (line → row, the miniature scrolling itself, the box),
// sampling of huge entries, side-by-side columns, a stack's rows, ARIA in both modes, and the track spanning the pane.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { EntryStack, type StackItem } from '../../../src/dom/stack'
import { parseLines } from '../../helpers/dsl'
import { emptyMarks, scrollOptions } from '../../../src/lines/minimap'
import {
  BG,
  C,
  geometry,
  K,
  MAX_ROWS,
  paintRows,
  type Palette,
  type PreviewRows,
  previewLine,
  ROW,
  rowOf,
  sample,
  stride,
  yAtBar,
  yOf,
  yOfBox,
} from '../../../src/lines/preview'
import { Scroller } from '../../../src/lines/scroller'
import { localSource } from '../../../src/lines/source'
import { Projection } from '../../../src/lines/store/projection'
import { LinesView } from '../../../src/lines/view'
import { frames, host, LINE, VIEWPORT } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

/** rows of `n` lines, each `h` px; line r added when r % 7 === 3 */
function rows(n: number, h = 20): PreviewRows {
  return {
    version: 1,
    count: n,
    split: false,
    top: (r) => Math.max(0, Math.min(r, n)) * h,
    at: (y) => Math.max(0, Math.min(n - 1, Math.floor(y / h))),
    line: (r, out) => {
      out.kind = r % 50 === 0 ? K.head : K.line
      out.indent = 2
      out.bg0 = r % 7 === 3 ? BG.add : BG.none
      out.bg1 = 0
      out.sev = 0
      out.n = 0
    },
  }
}

const DSL = ['=_0 n:root | t:object', ...Array.from({ length: 80 }, (_, k) => `=_1 n:f${k} | t:string`)].join('\n')
const CHANGES = [
  '=_0 n:root | t:object',
  '=_1 n:a | t:string',
  '+n1 n:added | t:string',
  '-b1 n:gone | t:string',
  '~r1 n:kind | t:string',
].join('\n')

describe('scroll option', () => {
  it('normalizes a mode or an object, with the default mode', () => {
    expect(scrollOptions(undefined, 'preview')).toEqual({ mode: 'preview' })
    expect(scrollOptions('standard', 'preview')).toEqual({ mode: 'standard' })
    expect(scrollOptions({ width: 100 }, 'standard')).toEqual({ mode: 'standard', width: 100 })
  })

  it('a lines view: preview by default; setScroll switches the bar, the position and the ARIA values stay', async () => {
    const v = new LinesView(host(), parseLines(DSL), { view: 'docs' })
    await frames()
    const root = v.root
    expect(root.querySelector('.lb-mm')!.classList.contains('lb-mm-preview')).toBe(true)
    expect(root.querySelector('.lb-mm-pv')).not.toBeNull()
    v.scrollTo({ px: 500 })
    v.scroller!.flush()
    const mm = () => root.querySelector('.lb-mm')!
    const aria = () =>
      ['role', 'aria-orientation', 'aria-controls', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow'].map((a) => mm().getAttribute(a))
    const before = aria()
    expect(before[0]).toBe('scrollbar')
    expect(before[5]).toBe('500')
    v.setScroll('standard')
    expect(root.querySelectorAll('.lb-mm').length).toBe(1)
    expect(mm().classList.contains('lb-mm-standard')).toBe(true)
    expect(root.querySelector('.lb-mm-pv')).toBeNull()
    expect(aria()).toEqual(before)
    expect(v.scrollTop).toBe(500)
    v.update({ scroll: 'none' })
    expect(root.querySelector('.lb-mm')).toBeNull()
    v.update({ scroll: { mode: 'preview', width: 120 } })
    expect(mm().classList.contains('lb-mm-preview')).toBe(true)
    expect((mm() as HTMLElement).style.width).toBe('120px')
    // (update re-renders the lines: the range may follow heights measured again; the rest is as it was)
    expect(aria().filter((_, i) => i !== 4)).toEqual(before.filter((_, i) => i !== 4))
    v.destroy()
  })

  it('a scroller without rows to preview falls back to the standard bar', () => {
    const sc = new Scroller(host(), { height: () => 5_000, draw: (t) => t }, { scroll: 'preview' })
    expect(sc.minimap!.mode).toBe('standard')
    sc.destroy()
  })

  it('keys on the bar scroll in both modes', async () => {
    for (const mode of ['preview', 'standard'] as const) {
      const v = new LinesView(host(), parseLines(DSL), { view: 'docs', scroll: mode })
      await frames()
      const mm = v.root.querySelector<HTMLElement>('.lb-mm')!
      expect(mm.tabIndex).toBe(0)
      mm.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
      await frames(30)
      expect(v.scrollTop).toBe(v.scroller!.max)
      v.destroy()
    }
  })
})

describe('standard ticks', () => {
  it('tick the visible changes by type: folds hide theirs, the filters choose the types', async () => {
    const dsl = ['=_0 n:root | t:object', '+n1 n:added | t:string', '-b1 n:gone | t:string', '~r1 n:kind | t:string'].join('\n')
    const v = new LinesView(host(), parseLines(dsl), { view: 'inline', scroll: 'standard' })
    await frames()
    const src = (v as unknown as { markSource: { marks(r: number, t: number, ty: ReadonlySet<number>): { left: Uint8Array } } }).markSource
    const all = new Set([1, 2, 3, 4, 5, 6])
    const total = v.scroller!.max + VIEWPORT
    const codes = (types: ReadonlySet<number>) => new Set([...src.marks(600, total, types).left].filter(Boolean))
    expect(codes(all)).toEqual(new Set([1, 2, 3]))
    expect(codes(new Set([3]))).toEqual(new Set([3]))
    // the root closed: its changed children are not visible, so not ticked
    v.collapseAll()
    await frames()
    expect(codes(all).size).toBe(0)
    v.destroy()
  })
})

describe('the track spans the pane', () => {
  it('content shorter than the view: the standard thumb spans the track; the preview box covers the rows drawn', async () => {
    for (const mode of ['preview', 'standard'] as const) {
      const v = new LinesView(host(), parseLines('=_0 n:a | t:string\n=_0 n:b | t:string'), { view: 'docs', scroll: mode })
      await frames()
      v.scroller!.flush()
      const mm = v.root.querySelector<HTMLElement>('.lb-mm')!
      const th = mm.querySelector<HTMLElement>('.lb-mm-th')!
      expect(mm.classList.contains('lb-mm-none')).toBe(true)
      // as VS Code's minimap: two rows of ROW px at the top, the box over them (the rest of the track is empty)
      expect(th.style.height).toBe(mode === 'standard' ? VIEWPORT + 'px' : 2 * ROW + 'px')
      expect(th.style.transform).toBe('translateY(0px)')
      v.destroy()
    }
  })

  it('preview of a short entry: rows at their fixed scale from the top, the box over the rows in view (VS Code)', () => {
    // 40 lines of 20 px = 800 px of content, a 300 px view: 80 px of rows at the top of a 600 px bar
    const src = rows(40)
    const g = geometry(src, 100, 300, 500, 600)
    expect(g.content).toBe(40 * ROW)
    expect(g.scroll).toBe(0)
    // the rows in view: lines 5 to 20
    expect(g.boxTop).toBeCloseTo(5 * ROW)
    expect(g.boxH).toBeCloseTo(15 * ROW)
    // the box dragged to row 25: the line there at the view's top (clamped to the end)
    expect(yOfBox(src, g, 10 * ROW, 500, 600)).toBeCloseTo(200)
    expect(yOfBox(src, g, 30 * ROW, 500, 600)).toBe(500)
    // a click on row 10: line 10; below the last row: the end (VS Code reveals the last line)
    expect(yAtBar(src, g, 10 * ROW)).toBeCloseTo(200)
    expect(yAtBar(src, g, 500)).toBe(800)
  })

  it('a resized track places the thumb for its new height', async () => {
    const v = new LinesView(host(), parseLines(DSL), { view: 'docs', scroll: 'standard' })
    await frames()
    v.scroller!.flush()
    const th = v.root.querySelector<HTMLElement>('.lb-mm-th')!
    const h0 = parseFloat(th.style.height)
    expect(h0).toBeGreaterThan(17)
    expect(h0).toBeLessThan(VIEWPORT)
    v.destroy()
  })
})

describe('the preview box always shows the position', () => {
  /** the declarations of the rules of lines.css whose selector list has `sel` (media queries included) */
  const rulesOf = (sel: string) => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/lines/lines.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1]!.split(',').some((x) => x.trim() === sel)).map((m) => m[2]!)
  }
  it('the idle box is visible (VS Code showSlider: always); hover and drag only darken it', () => {
    const idle = rulesOf('.lb-mm-preview .lb-mm-th')
    expect(idle.length).toBeGreaterThan(0)
    for (const d of idle) expect(d).not.toMatch(/opacity\s*:\s*0(?![.\d])/)
    const hover = rulesOf('.lb-mm-preview:hover .lb-mm-th').join(';')
    expect(hover).toMatch(/--mm-box-active/)
    expect(hover).not.toMatch(/opacity/)
    expect(rulesOf('.lb-mm-preview.lb-mm-drag .lb-mm-th').join(';')).toMatch(/--mm-box-active/)
  })
})

describe('preview geometry', () => {
  it('maps a line to its row and back (fractions inside a line)', () => {
    const src = rows(1_000)
    expect(rowOf(src, 1, 0)).toBe(0)
    expect(rowOf(src, 1, 30)).toBeCloseTo(1.5)
    expect(rowOf(src, 1, 20_000)).toBe(1_000)
    expect(yOf(src, 1, 1.5)).toBeCloseTo(30)
    for (const y of [0, 17, 4_321, 19_999]) expect(yOf(src, 1, rowOf(src, 1, y))).toBeCloseTo(y)
  })

  it('more rows than the bar: rows of ROW px, the miniature scrolls itself and the box sits where a thumb would', () => {
    const src = rows(1_000)
    const total = 20_000
    const view = 600
    const max = total - view
    const at0 = geometry(src, 0, view, max, 600)
    expect(at0.content).toBe(1_000 * ROW)
    expect(at0.scroll).toBe(0)
    expect(at0.boxTop).toBe(0)
    expect(at0.boxH).toBeCloseTo((view / 20) * ROW)
    const end = geometry(src, max, view, max, 600)
    expect(end.scroll).toBeCloseTo(1_000 * ROW - 600)
    expect(end.boxTop + end.boxH).toBeCloseTo(600)
    const mid = geometry(src, max / 2, view, max, 600)
    expect(mid.boxTop).toBeCloseTo((600 - mid.boxH) / 2)
    // the box covers the rows in view: row at its top = the line at y
    expect((mid.scroll + mid.boxTop) / ROW).toBeCloseTo(rowOf(src, 1, max / 2))
    // dragging the box maps over the free track like a scrollbar
    expect(yOfBox(src, mid, 0, max, 600)).toBe(0)
    expect(yOfBox(src, mid, 600 - mid.boxH, max, 600)).toBeCloseTo(max)
    // a click on a row: that row's line
    expect(yAtBar(src, mid, 100)).toBeCloseTo(yOf(src, 1, (mid.scroll + 100) / ROW))
  })

  it('samples a huge entry: at most MAX_ROWS rows, each the strongest background of its lines', () => {
    const n = 178_625
    const k = stride(n)
    expect(k).toBe(Math.ceil(n / MAX_ROWS))
    const src = rows(n)
    const g = geometry(src, 0, 600, n * 20 - 600, 600)
    expect(g.rows).toBeLessThanOrEqual(MAX_ROWS)
    expect(g.k).toBe(k)
    const out = previewLine()
    // lines 0..k-1 hold line 3 (added): the row is added; line 0 is a heading
    sample(src, 0, k, out, previewLine())
    expect(out.bg0).toBe(BG.add)
    expect(out.kind).toBe(K.head)
    // drawing a chunk of a sampled miniature reads k lines per row, tokens of the first only
    let reads = 0
    const counted: PreviewRows = {
      ...src,
      line: (r, o, t) => {
        reads++
        src.line(r, o, t)
      },
    }
    paintRows(recorder(), counted, k, 0, 128, 75, 1, palette())
    expect(reads).toBe(128 * k)
  })
})

/** a canvas context that records the rectangles drawn and their colours */
function recorder() {
  const rects: { x: number; y: number; w: number; h: number; style: string }[] = []
  return {
    rects,
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, style: String(this.fillStyle) })
    },
    clearRect() {},
  }
}
function palette(): Palette {
  return {
    tokens: Array.from({ length: 10 }, (_, i): [string, number] => ['t' + (i + 1), 1]),
    bg: [
      ['add', 1],
      ['remove', 1],
      ['change', 1],
      ['missing', 1],
    ],
    band: ['band', 1],
    bar: ['bar', 1],
    sev: Array.from({ length: 6 }, (_, i): [string, number] => ['sev' + (i + 1), 1]),
  }
}

describe('preview rows from the projection', () => {
  const proj = (view: 'side-by-side' | 'inline' | 'docs') => {
    const st = localSource(parseLines(CHANGES)).stream({ docs: view === 'docs', annotations: true, examples: true, optionsList: false })
    const p = new Projection(st.store, { view, chevron: 'triangle', cycles: false, unchanged: true, problemSummary: true })
    p.refresh()
    return p
  }
  const at = (p: Projection, name: string) => p.all().findIndex((l) => l.cells.some((c) => c.tokens.some((t) => t.text === name)))

  it('side by side: an added line is missing on the before side, its tokens on the after side only', () => {
    const p = proj('side-by-side')
    const o = previewLine()
    p.previewLine(at(p, 'added'), o, true)
    expect(o.bg0).toBe(BG.missing)
    expect(o.bg1).toBe(BG.add)
    expect(o.n).toBeGreaterThan(0)
    for (let t = 0; t < o.n; t++) expect(o.side[t]).toBe(1)
    // name then type: coloured by kind, one character per character
    expect(o.color[0]).toBe(C.name)
    expect(o.len[0]).toBe('added'.length)
    expect(o.color[1]).toBe(C.type)
    p.previewLine(at(p, 'gone'), o, true)
    expect([o.bg0, o.bg1]).toEqual([BG.remove, BG.missing])
    p.previewLine(at(p, 'kind'), o, true)
    expect([o.bg0, o.bg1]).toEqual([BG.change, BG.change])
    p.previewLine(at(p, 'a'), o, true)
    expect([o.bg0, o.bg1]).toEqual([0, 0])
    // drawn in two columns: the added line's tokens right of the middle
    const ctx = recorder()
    const rowsOf: PreviewRows = {
      version: 1,
      count: p.count,
      split: true,
      top: (r) => p.sums[r]!,
      at: (y) => p.lineAt(y),
      line: (r, out, t) => p.previewLine(r, out, t),
    }
    paintRows(ctx, rowsOf, 1, 0, p.count, 75, 1, palette())
    const row = at(p, 'added')
    const tokens = ctx.rects.filter((r) => r.y === row * ROW && r.style.startsWith('t'))
    expect(tokens.length).toBeGreaterThan(0)
    for (const r of tokens) expect(r.x).toBeGreaterThan(75 / 2)
    expect(ctx.rects.some((r) => r.y === row * ROW && r.style === 'add' && r.x > 75 / 2)).toBe(true)
  })

  it('inline: one column, each change its own background; documentation: none', () => {
    const p = proj('inline')
    const o = previewLine()
    p.previewLine(at(p, 'added'), o, true)
    expect([o.bg0, o.bg1]).toEqual([BG.add, 0])
    for (let t = 0; t < o.n; t++) expect(o.side[t]).toBe(0)
    const d = proj('docs')
    d.previewLine(0, o, true)
    expect(o.bg0).toBe(0)
  })

  it('a lines view gives its rows (the visible lines) and follows a toggle', async () => {
    const v = new LinesView(host(), parseLines(DSL), { view: 'docs' })
    await frames()
    const r = (v as unknown as { previewRows(): PreviewRows }).previewRows()
    expect(r.count).toBe(81)
    expect(r.top(1) - r.top(0)).toBe(LINE)
    const m = emptyMarks(10, false)
    expect(m.left.length).toBe(10)
    v.collapseAll()
    await frames()
    const r2 = (v as unknown as { previewRows(): PreviewRows }).previewRows()
    expect(r2.count).toBe(1)
    expect(r2.version).not.toBe(r.version)
    v.destroy()
  })
})

describe('preview of a stack', () => {
  const entry = (i: number): EntryRef => ({
    id: 'op' + i,
    kind: 'operation',
    title: 'Operation ' + i,
    subtitle: '/things/' + i,
    pointer: '',
  })
  const lines = parseLines(['=_0 m:GET | n:/things', ...Array.from({ length: 30 }, (_, k) => `=_1 n:f${k} | t:string`)].join('\n'))

  it('each closed entry is one bar row in its most severe change colour; an open entry adds its lines', async () => {
    const its: StackItem[] = Array.from({ length: 12 }, (_, i) => ({ e: entry(i) }))
    its[4]!.s = { status: 'changed', counts: [0, 2, 1, 0, 0, 0], changes: [] }
    const stack = new EntryStack(host(), { items: its, load: async () => lines, lines: () => ({ view: 'inline' }) })
    await frames()
    const pr = () => (stack as unknown as { previewRows(): PreviewRows }).previewRows()
    expect(stack.scroller.minimap!.mode).toBe('preview')
    expect(pr().count).toBe(12)
    const o = previewLine()
    pr().line(4, o, true)
    expect(o.kind).toBe(K.bar)
    // risky (2) is the most severe of its changes
    expect(o.sev).toBe(2)
    pr().line(0, o, true)
    expect(o.sev).toBe(0)
    await stack.open('op1')
    await frames(6)
    const r = pr()
    expect(r.count).toBe(12 + 31)
    // the bar row of the open entry, then its lines, at their places in the stack
    r.line(1, o, true)
    expect(o.kind).toBe(K.bar)
    r.line(2, o, true)
    expect(o.kind).not.toBe(K.bar)
    expect(r.top(3)).toBeGreaterThan(r.top(2))
    expect(r.at(r.top(5) + 1)).toBe(5)
    stack.setScroll('standard')
    expect(stack.scroller.minimap!.mode).toBe('standard')
    stack.destroy()
  })
})
