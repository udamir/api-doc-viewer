// LinesView over a stream that fills chunk by chunk (as the worker's does): the first chunk is drawn at once, the
// content height holds the lines still to come, the window past them shows placeholder rows, Expand all applies to the
// lines that arrive later, the top line stays where it is while chunks arrive, and the end equals a one-shot view.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parseLines } from '../../helpers/dsl'
import type { Line } from '../../../src/lines/model'
import { ChunkStream, type LinesSource } from '../../../src/lines/source'
import { StructureBuilder } from '../../../src/lines/store/structure'
import { LinesView } from '../../../src/lines/view'
import { frames, host, LINE } from '../../helpers/geometry'

const big = (n: number) =>
  parseLines(
    ['=_0 n:root | t:object', ...Array.from({ length: n }, (_, i) => `=_1 n:f${i} | t:object\n=_2 n:inner${i} | t:string`)].join('\n'),
  )
const drawn = (host: HTMLElement) => host.querySelectorAll('.lb-pane > [data-k]').length

afterEach(() => {
  document.body.innerHTML = ''
})

/** a source whose one stream the test feeds */
function manual(lines: Line[]) {
  const st = new ChunkStream()
  st.estimate = lines.length
  let b: StructureBuilder | undefined
  let at = 0
  const source: LinesSource = {
    stream: (v) => {
      b ??= new StructureBuilder(v)
      return st
    },
    close() {},
  }
  const feed = (n: number) => {
    const done = at + n >= lines.length
    st.feed(b!.push(lines.slice(at, at + n), done))
    at += n
  }
  return { source, feed, st }
}

describe('LinesView streaming', () => {
  it('draws the first chunk, estimates the rest, shows placeholders past it, ends equal to a one-shot view', async () => {
    const lines = big(5_000)
    const h = host()
    const m = manual(lines)
    const view = new LinesView(h, m.source, { view: 'docs' })
    expect(drawn(h)).toBe(0)
    m.feed(1_000)
    await frames()
    expect(view.streaming).toBe(true)
    expect(drawn(h)).toBeGreaterThan(10)
    expect(drawn(h)).toBeLessThan(120)
    // the content's height holds the lines still to come
    expect(view.contentHeight).toBeGreaterThan(9_000 * 20)
    // past the lines received: a placeholder
    view.scrollTo({ px: 2_000 * LINE })
    expect(h.querySelector('.lb-pane > .lb-ph')).not.toBeNull()
    // the rest arrives while the reader is there: its lines are drawn
    m.feed(4_000)
    await frames()
    expect(drawn(h)).toBeGreaterThan(10)
    m.feed(5_001)
    await frames()
    expect(view.streaming).toBe(false)
    expect(h.querySelector('.lb-pane > .lb-ph')).toBeNull()
    const one = new LinesView(host(), lines, { view: 'docs' })
    expect(view.lineViews).toEqual(one.lineViews)
    view.destroy()
    one.destroy()
  })

  it("height 'auto' grows with the lines received, not with the estimate of the rest, up to its max height", async () => {
    const lines = big(40)
    const h = host()
    const m = manual(lines)
    const view = new LinesView(h, m.source, { view: 'docs', height: 'auto', maxHeight: 1_500 })
    const sc = () => parseFloat(h.querySelector<HTMLElement>('.lb-sc')!.style.height) || 0
    m.feed(10)
    await frames()
    const first = sc()
    expect(view.streaming).toBe(true)
    expect(first).toBeGreaterThan(5 * LINE)
    expect(first).toBeLessThan(view.contentHeight)
    m.feed(20)
    await frames()
    expect(sc()).toBeGreaterThan(first)
    m.feed(100)
    await frames()
    expect(view.streaming).toBe(false)
    expect(sc()).toBeGreaterThan(1_500)
    expect(view.scroller!.view).toBe(1_500)
    view.destroy()
  })

  it('applies Collapse all to the lines that arrive later', () => {
    const lines = big(3_000)
    const m = manual(lines)
    const view = new LinesView(host(), m.source, { view: 'docs' })
    m.feed(500)
    view.collapseAll()
    m.feed(lines.length)
    // everything closed: only the root line is drawn
    expect(view.lineViews.length).toBe(1)
    view.expandAll()
    expect(view.lineViews.length).toBe(lines.length)
    view.destroy()
  })

  it('keeps the line at the top in place while chunks arrive', async () => {
    const lines = big(4_000)
    const h = host()
    const m = manual(lines)
    const view = new LinesView(h, m.source, { view: 'docs' })
    m.feed(2_000)
    await frames()
    view.scrollTo({ px: 500 * LINE })
    const top = h.querySelector<HTMLElement>('.lb-pane > [data-k]')!.dataset.k
    const y = view.scrollTop
    m.feed(2_000)
    m.feed(lines.length)
    await frames()
    expect(view.scrollTop).toBe(y)
    expect(h.querySelector<HTMLElement>('.lb-pane > [data-k]')!.dataset.k).toBe(top)
    view.destroy()
  })
})
