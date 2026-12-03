// The component's own scroller: position math, wheel (pixel / line / page deltas, Shift, chaining at the edges), keys,
// the browser scrolling the viewport itself, the minimap (bucketing, markers, thumb, drag, click, ARIA).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parseLines } from '../../helpers/dsl'
import { bucket, emptyMarks, MARK_TYPES, worse } from '../../../src/lines/minimap'
import { Scroller, type ScrollContent } from '../../../src/lines/scroller'
import { localSource } from '../../../src/lines/source'
import { Projection } from '../../../src/lines/store/projection'
import { frames, host, key, VIEWPORT, wheel } from '../../helpers/geometry'

/** the reader prefers reduced motion: jumps are immediate (an animation is tested on its own) */
let reduce = true
const media = window.matchMedia
window.matchMedia = ((q: string) => ({
  ...media.call(window, q),
  matches: q.includes('reduced-motion') ? reduce : false,
})) as typeof window.matchMedia

afterEach(() => {
  document.body.innerHTML = ''
  reduce = true
})

/** content of a fixed height that records where it was drawn */
function content(height: number) {
  const tops: number[] = []
  const c: ScrollContent & { tops: number[]; height: () => number; h: number } = {
    h: height,
    tops,
    height: () => c.h,
    draw: (top) => {
      tops.push(top)
      return top
    },
  }
  return c
}

const make = (height = 10_000, o: ConstructorParameters<typeof Scroller>[2] = {}) => {
  const c = content(height)
  const sc = new Scroller(host(), c, { scroll: 'none', ...o })
  return { c, sc }
}

describe('Scroller position', () => {
  it('clamps to [0, height − view] and draws the position in the frame', () => {
    const { c, sc } = make(5_000)
    sc.scrollTo(-50)
    sc.flush()
    expect(sc.y).toBe(0)
    sc.scrollTo(1e9)
    sc.flush()
    expect(sc.y).toBe(5_000 - VIEWPORT)
    expect(c.tops.at(-1)).toBe(5_000 - VIEWPORT)
    sc.scrollBy(-400)
    sc.flush()
    expect(sc.y).toBe(5_000 - VIEWPORT - 400)
    expect(sc.viewport.dataset.end).toBe('0')
    sc.scrollTo(0)
    sc.flush()
    expect(sc.viewport.dataset.top).toBe('1')
  })

  it('reveals a range: nearest moves as little as it can, center centres it', () => {
    const { sc } = make()
    sc.reveal(2_000, 2_100)
    sc.flush()
    expect(sc.y).toBe(2_100 - VIEWPORT)
    sc.reveal(2_000, 2_100)
    sc.flush()
    expect(sc.y).toBe(2_100 - VIEWPORT)
    sc.reveal(5_000, 5_100, 'center')
    sc.flush()
    expect(sc.y).toBe(5_050 - VIEWPORT / 2)
    sc.reveal(100, 200, 'start')
    sc.flush()
    expect(sc.y).toBe(100)
  })

  it('follows the top the content returns (a line kept in place)', () => {
    const c = content(10_000)
    c.draw = (top) => top + 25
    const sc = new Scroller(host(), c, { scroll: 'none' })
    sc.scrollTo(1_000)
    sc.flush()
    expect(sc.y).toBe(1_025)
  })

  it('takes over a scroll the browser made of the viewport itself (focus, find in page)', () => {
    const { sc } = make()
    sc.viewport.scrollTop = 300
    sc.viewport.dispatchEvent(new Event('scroll'))
    expect(sc.viewport.scrollTop).toBe(0)
    expect(sc.y).toBe(300)
  })
})

describe('Scroller input', () => {
  it('wheel: pixel deltas as they come, line and page deltas in 40 px and viewport steps', async () => {
    const { sc } = make()
    sc.viewport.dispatchEvent(wheel(130))
    await frames(1)
    expect(sc.y).toBe(130)
    sc.viewport.dispatchEvent(wheel(3, { mode: 1 }))
    await frames(1)
    expect(Math.round(sc.y)).toBe(130 + 120)
    sc.viewport.dispatchEvent(wheel(1, { mode: 2 }))
    await frames(1)
    expect(Math.round(sc.y)).toBe(250 + VIEWPORT - 40)
  })

  it('animates a line-mode wheel step unless the reader prefers reduced motion', async () => {
    reduce = false
    const { sc } = make()
    sc.viewport.dispatchEvent(wheel(3, { mode: 1 }))
    await frames(2)
    expect(sc.y).toBeGreaterThan(0)
    expect(sc.y).toBeLessThan(120)
    await frames(80)
    expect(sc.y).toBe(120)
  })

  it('Shift + wheel scrolls sideways, not down', async () => {
    const { sc } = make()
    let left = 0
    Object.defineProperty(sc.viewport, 'scrollLeft', {
      get: () => left,
      set: (v: number) => {
        left = v
      },
    })
    Object.defineProperty(sc.viewport, 'scrollWidth', { get: () => 2_000 })
    Object.defineProperty(sc.viewport, 'clientWidth', { get: () => 800 })
    sc.viewport.dispatchEvent(wheel(100, { shift: true }))
    await frames(1)
    expect(left).toBe(100)
    expect(sc.y).toBe(0)
  })

  it('a gesture that starts at an edge goes to the page (chain); one inside is kept, also at the edge', async () => {
    const { sc } = make()
    const up = wheel(-100)
    sc.viewport.dispatchEvent(up)
    expect(up.defaultPrevented).toBe(false)
    // a gesture that scrolls down, then back up past the top: every event is the pane's
    await new Promise((r) => setTimeout(r, 200))
    const down = wheel(200)
    sc.viewport.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
    const back = wheel(-500)
    sc.viewport.dispatchEvent(back)
    expect(back.defaultPrevented).toBe(true)
    await frames(1)
    expect(sc.y).toBe(0)
    // chain off: the pane keeps every gesture
    const { sc: s2 } = make(10_000, { chain: false })
    const e = wheel(-100)
    s2.viewport.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
  })

  it('keys: arrows, Page Up / Down, Space, Home / End; not from a field, Space not on a button', async () => {
    const { sc } = make(20_000)
    const press = async (k: string, o: { shift?: boolean } = {}, target: HTMLElement = sc.viewport) => {
      target.dispatchEvent(key(k, o))
      await frames(2)
      return Math.round(sc.y)
    }
    expect(await press('ArrowDown')).toBe(40)
    expect(await press('PageDown')).toBe(40 + VIEWPORT - 40)
    expect(await press(' ', { shift: true })).toBe(40)
    expect(await press('End')).toBe(20_000 - VIEWPORT)
    expect(await press('Home')).toBe(0)
    const input = document.createElement('input')
    sc.layer.append(input)
    expect(await press('PageDown', {}, input)).toBe(0)
    const btn = document.createElement('button')
    sc.layer.append(btn)
    expect(await press(' ', {}, btn)).toBe(0)
  })
})

describe('Minimap', () => {
  it('buckets: every row keeps the most severe code of the items on it', () => {
    const rows = new Uint8Array(10)
    // 1000 px on 10 rows
    bucket(rows, 1_000, 0, 50, 3)
    bucket(rows, 1_000, 10, 20, 1)
    bucket(rows, 1_000, 150, 300, 6)
    bucket(rows, 1_000, 990, 0, 2)
    expect([...rows]).toEqual([1, 6, 6, 6, 6, 0, 0, 0, 0, 2])
    expect(worse(0, 4)).toBe(4)
    expect(worse(5, 2)).toBe(2)
  })

  it('marks the visible lines of a projection by change type, before and after halves, and the filters', () => {
    const lines = parseLines(
      [
        '=_0 n:root | t:object',
        '=_1 n:a | t:string',
        '+n1 n:added | t:string',
        '-b1 n:gone | t:string',
        '~r1 n:kind | t:string',
        '=_1 n:z | t:string',
      ].join('\n'),
    )
    const st = localSource(lines).stream({ docs: false, annotations: true, examples: true, optionsList: false })
    const p = new Projection(st.store, {
      view: 'side-by-side',
      chevron: 'triangle',
      cycles: false,
      unchanged: true,
      problemSummary: true,
    })
    p.refresh()
    const all = new Set(MARK_TYPES.map((_, i) => i + 1))
    const total = p.sums[p.count]!
    const m = emptyMarks(p.count, true)
    p.marks(m, total, 0, all)
    // one row per line: added on the right only, removed on the left only, changed on both
    const at = (name: string) => p.all().findIndex((l) => l.cells.some((c) => c.tokens.some((t) => t.text === name)))
    expect(m.right[at('added')]).toBe(3)
    expect(m.left[at('added')]).toBe(0)
    expect(m.left[at('gone')]).toBe(1)
    expect(m.right[at('gone')]).toBe(0)
    expect(m.left[at('kind')]).toBe(2)
    expect(m.right[at('kind')]).toBe(2)
    expect(m.left[at('a')]).toBe(0)
    // filters: only breaking
    const f = emptyMarks(p.count, true)
    p.marks(f, total, 0, new Set([1]))
    expect(f.right[at('added')]).toBe(0)
    expect(f.left[at('gone')]).toBe(1)
    expect(f.left[at('kind')]).toBe(0)
  })

  it('is a scrollbar: ARIA values follow the position; a drag of the thumb and a click on the bar scroll', async () => {
    const { sc } = make(6_000, { scroll: 'standard' })
    const mm = sc.minimap!.el
    expect(mm.getAttribute('role')).toBe('scrollbar')
    expect(mm.getAttribute('aria-controls')).toBe(sc.viewport.id)
    sc.scrollTo(1_000)
    sc.flush()
    expect(mm.getAttribute('aria-valuenow')).toBe('1000')
    expect(mm.getAttribute('aria-valuemax')).toBe(String(6_000 - VIEWPORT))
    // a click on the bar at 3/4 of its height: the view centred at 3/4 of the content
    mm.getBoundingClientRect = () =>
      ({ top: 0, height: VIEWPORT, bottom: VIEWPORT, left: 0, right: 12, width: 12, x: 0, y: 0, toJSON() {} }) as DOMRect
    mm.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientY: VIEWPORT * 0.75, bubbles: true, pointerId: 1 }))
    expect(Math.round(sc.y)).toBe(6_000 * 0.75 - VIEWPORT / 2)
    // dragging from there: px of the bar times content per px
    const y0 = sc.y
    mm.dispatchEvent(new PointerEvent('pointermove', { clientY: VIEWPORT * 0.75 + 10, bubbles: true, pointerId: 1 }))
    mm.dispatchEvent(new PointerEvent('pointerup', { clientY: VIEWPORT * 0.75 + 10, bubbles: true, pointerId: 1 }))
    sc.flush()
    expect(sc.y).toBeGreaterThan(y0)
    // keys on the bar
    mm.dispatchEvent(key('Home'))
    await frames(2)
    expect(Math.round(sc.y)).toBe(0)
  })
})
