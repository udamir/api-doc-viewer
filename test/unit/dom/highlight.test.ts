// The search query marked in the lines drawn (src/dom/highlight.ts), here through the fallback without the Highlight
// API (happy-dom): each drawn line with a match gets `data-av-find`, gutters and hidden text are not read, lines drawn
// later are marked, and a change outside the lines does not repaint.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { LinesMarker } from '../../../src/dom/highlight'

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const line = (k: number, text: string, gutter = '') =>
  `<div data-k="${k}"><span class="lb-g">${gutter}</span><span>${text}</span><span aria-hidden="true">pet</span></div>`

function setup() {
  const root = document.createElement('div')
  root.innerHTML = `<nav class="side"><a>pet side</a></nav><div class="lb-pane">${line(1, 'the pet id')}${line(2, 'name', 'pet')}</div>`
  document.body.append(root)
  return { root, marked: () => [...root.querySelectorAll('[data-av-find]')].map((x) => x.getAttribute('data-k')) }
}
const frame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)))

describe('LinesMarker', () => {
  it('marks the lines whose text matches, not gutters or hidden text; nothing for an empty query', () => {
    const { root, marked } = setup()
    const m = new LinesMarker(root)
    m.set({ text: 'pet' })
    expect(marked()).toEqual(['1'])
    m.set({ text: '  ' })
    expect(marked()).toEqual([])
    m.destroy()
  })

  it('lines drawn later are marked on the next frame; a change outside the lines repaints nothing', async () => {
    const { root, marked } = setup()
    const m = new LinesMarker(root)
    m.set({ text: 'pet' })
    const paint = vi.spyOn(m as unknown as { paint: () => void }, 'paint')
    root.querySelector('.side')!.append(document.createElement('a'))
    await frame()
    await frame()
    expect(paint).not.toHaveBeenCalled()
    root.querySelector('.lb-pane')!.insertAdjacentHTML('beforeend', line(3, 'a pet tag'))
    await vi.waitFor(() => expect(marked()).toEqual(['1', '3']))
    m.destroy()
    expect(marked()).toEqual([])
  })

  it('a pane added as a whole is marked', async () => {
    const { root, marked } = setup()
    const m = new LinesMarker(root)
    m.set({ text: 'tag' })
    const box = document.createElement('div')
    box.innerHTML = `<div class="lb-pane">${line(7, 'tag')}</div>`
    root.append(box)
    await vi.waitFor(() => expect(marked()).toEqual(['7']))
    m.destroy()
  })
})
