// A resize handle on an edge (src/lines/edge-resize.ts), the one behind the examples sidebar's width and an example
// block's height: the arrow keys of each edge (Shift: four times as far), Home / End, the bounds, a double click back
// to the default, a drag written once per frame and kept once at its end; unbound, it does nothing.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { bindEdgeResize, clampTo, type EdgeResizeOptions } from '../../../src/lines/edge-resize'
import { frames, host, key } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

const pointer = (t: Element, type: string, at: number, button = 0) =>
  t.dispatchEvent(new PointerEvent(type, { clientX: at, clientY: at, button, pointerId: 1, bubbles: true, cancelable: true }))

/** a handle whose host keeps the size it is given; `applied` / `committed` record the calls */
function handle(edge: EdgeResizeOptions['edge'], o: Partial<EdgeResizeOptions> = {}) {
  const el = host()
  let size = 300
  const applied: number[] = []
  const committed: (number | undefined)[] = []
  const unbind = bindEdgeResize(el, {
    edge,
    size: () => size,
    min: 200,
    max: () => 400,
    apply: (px) => {
      applied.push(px)
      size = px
    },
    commit: (px) => committed.push(px),
    ...o,
  })
  return { el, applied, committed, unbind, size: () => size }
}

describe('the keys', () => {
  it("'bottom': ↓ taller, ↑ shorter, Shift four times as far; each key applied and kept, its value on the handle", () => {
    const h = handle('bottom')
    h.el.dispatchEvent(key('ArrowDown'))
    expect(h.size()).toBe(316)
    h.el.dispatchEvent(key('ArrowUp', { shift: true }))
    expect(h.size()).toBe(252)
    expect(h.applied).toEqual([316, 252])
    expect(h.committed).toEqual([316, 252])
    expect(h.el.getAttribute('aria-valuenow')).toBe('252')
    // the other axis does nothing
    h.el.dispatchEvent(key('ArrowRight'))
    expect(h.applied).toHaveLength(2)
  })

  it("'right' widens with →, 'left' with ← (the handle on the inner edge)", () => {
    const r = handle('right')
    r.el.dispatchEvent(key('ArrowRight'))
    r.el.dispatchEvent(key('ArrowDown'))
    expect(r.applied).toEqual([316])
    const l = handle('left')
    l.el.dispatchEvent(key('ArrowLeft'))
    expect(l.size()).toBe(316)
    l.el.dispatchEvent(key('ArrowRight'))
    l.el.dispatchEvent(key('ArrowRight'))
    expect(l.size()).toBe(284)
  })

  it('Home / End go to the least / the most; within the bounds, a key at a bound changes nothing and keeps nothing', () => {
    const h = handle('bottom', { step: 50 })
    h.el.dispatchEvent(key('End'))
    expect(h.size()).toBe(400)
    h.el.dispatchEvent(key('ArrowDown'))
    expect(h.committed).toEqual([400])
    h.el.dispatchEvent(key('Home'))
    h.el.dispatchEvent(key('ArrowUp', { shift: true }))
    expect(h.committed).toEqual([400, 200])
  })

  it('a handled key is not passed on (the lines do not scroll); other keys are', () => {
    const h = handle('bottom')
    const seen: string[] = []
    document.body.addEventListener('keydown', (e) => seen.push(e.key))
    const down = key('ArrowDown')
    h.el.dispatchEvent(down)
    h.el.dispatchEvent(key('Tab'))
    expect(down.defaultPrevented).toBe(true)
    expect(seen).toEqual(['Tab'])
  })
})

describe('the pointer', () => {
  it('a drag: the value follows each move, written once per frame, applied and kept once at its end', async () => {
    const h = handle('bottom')
    pointer(h.el, 'pointerdown', 100)
    expect(h.el.classList.contains('lb-drag')).toBe(true)
    expect(document.documentElement.classList.contains('lb-resizing-y')).toBe(true)
    pointer(h.el, 'pointermove', 110)
    pointer(h.el, 'pointermove', 130)
    expect(h.el.getAttribute('aria-valuenow')).toBe('330')
    expect(h.applied).toEqual([])
    await frames(1)
    expect(h.applied).toEqual([330])
    // past the most: held at it
    pointer(h.el, 'pointermove', 500)
    pointer(h.el, 'pointerup', 500)
    expect(h.applied.at(-1)).toBe(400)
    expect(h.committed).toEqual([400])
    expect(h.el.classList.contains('lb-drag')).toBe(false)
    expect(document.documentElement.classList.contains('lb-resizing-y')).toBe(false)
    // moves after the end do nothing
    pointer(h.el, 'pointermove', 0)
    await frames(1)
    expect(h.applied.at(-1)).toBe(400)
  })

  it("'left': dragging left widens; a press without a move keeps nothing; another button does not start a drag", () => {
    const h = handle('left')
    pointer(h.el, 'pointerdown', 500)
    pointer(h.el, 'pointermove', 460)
    pointer(h.el, 'pointerup', 460)
    expect(h.committed).toEqual([340])
    pointer(h.el, 'pointerdown', 10)
    pointer(h.el, 'pointerup', 10)
    expect(h.committed).toEqual([340])
    pointer(h.el, 'pointerdown', 10, 2)
    expect(h.el.classList.contains('lb-drag')).toBe(false)
  })

  it('a double click goes back to the default (commit undefined)', () => {
    const h = handle('right')
    h.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(h.committed).toEqual([undefined])
  })

  it('unbound: a drag in progress ends, and the handle no longer answers', () => {
    const h = handle('bottom')
    pointer(h.el, 'pointerdown', 100)
    pointer(h.el, 'pointermove', 150)
    h.unbind()
    expect(h.committed).toEqual([350])
    expect(h.el.classList.contains('lb-drag')).toBe(false)
    h.el.dispatchEvent(key('ArrowDown'))
    h.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(h.committed).toEqual([350])
  })
})

describe('clampTo', () => {
  it('rounds within [min, max]; a max under the min is the min', () => {
    expect(clampTo(250.6, 200, 400)).toBe(251)
    expect(clampTo(10, 200, 400)).toBe(200)
    expect(clampTo(999, 200, 400)).toBe(400)
    expect(clampTo(300, 200, 150)).toBe(200)
  })
})
