// Task 007, phase 6 fix (verify-phase6 F2, D-14, T-34): after history mode the stacked pane is drawn again, its
// entries open as they were and the view at the same place, also when the entries open there load after the stack is
// shown (the saved place is measured with them open).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { EntryStack, type StackItem } from '../../../src/dom/stack'
import { parseLines } from '../../helpers/dsl'
import { LINE, frames, host } from '../../helpers/geometry'

const entry = (i: number): EntryRef => ({
  id: 'op' + i,
  kind: 'operation',
  title: 'Operation ' + i,
  subtitle: '/things/' + i,
  pointer: '/paths/~1things~1' + i,
})
const lines = (i: number) =>
  parseLines(['=_0 m:GET | n:/things/' + i, ...Array.from({ length: 30 }, (_, k) => `=_1 n:f${k} | t:string`)].join('\n'))
const items = (n: number): StackItem[] => Array.from({ length: n }, (_, i) => ({ e: entry(i) }))
/** the loads answer after a delay, as a worker does */
const make = (sc: HTMLElement) =>
  new EntryStack(sc, {
    items: items(40),
    load: async (e) => {
      await new Promise((r) => setTimeout(r, 20))
      return lines(Number(e.id.slice(2)))
    },
    lines: () => ({ view: 'docs' }),
  })
afterEach(() => {
  document.body.innerHTML = ''
})

describe('stacked restore after history mode (D-14)', () => {
  it('opens the entries again and puts the view back where it was, inside an entry that loads late', async () => {
    const sc = host()
    const a = make(sc)
    for (const id of ['op2', 'op3', 'op4']) a.reveal(id)
    await new Promise((r) => setTimeout(r, 100))
    await frames()
    // into op3's lines: op2 open above it, op4 open below
    a.reveal('op3')
    await frames()
    a.scroller.scrollTo(a.scroller.y + 300)
    await frames()
    const y = a.scroller.y
    const place = a.viewPlace
    const open = a.openedIds
    expect(open).toEqual(expect.arrayContaining(['op2', 'op3', 'op4']))
    expect(place.off).toBeGreaterThan(0)
    a.destroy()
    sc.innerHTML = ''

    const b = make(sc)
    await frames()
    await b.restore(open, place)
    await frames()
    expect(b.openedIds).toEqual(expect.arrayContaining(open))
    // the same entry at the top, about as far into it (happy-dom measures the lines views roughly: within two lines);
    // scrolled to the saved y before the entries load, the view would be far below it, past op20
    const now = b.viewPlace
    expect(now.slot).toBe(place.slot)
    expect(Math.abs(now.off - place.off)).toBeLessThan(2 * LINE + 1)
    expect(Math.abs(b.scroller.y - y)).toBeLessThan(2 * LINE + 10)
    b.destroy()
  })

  it('a place past the end of a shorter stack is clamped, not an error', async () => {
    const sc = host()
    const b = make(sc)
    await frames()
    await b.restore(['op99'], { slot: 500, off: 10 })
    expect(b.scroller.y).toBeGreaterThanOrEqual(0)
    b.destroy()
  })
})
