// The search query marked in the lines drawn (src/dom/highlight.ts), here through the fallback without the Highlight
// API (happy-dom): each drawn line with a match gets `data-av-find`, gutters and hidden text are not read, lines drawn
// later are marked, and a change outside the lines does not repaint.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { LinesMarker } from '../../../src/dom/highlight'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { layout } from '../../../src/lines/layout'
import { Pane, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { parseLines } from '../../helpers/dsl'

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

// T-28 (api-viewer-next#004): a word inside a diff mark is found like any other
describe('T-28 search highlight inside word diff marks', () => {
  const merged = (o: string, n: string) => {
    const root = document.createElement('div')
    root.innerHTML = Pane(layout(parseLines(['=_0 n:Event', `~a1 -q:${o} | +q:${n}`].join('\n')), 'inline'), {
      view: 'inline',
      style: DEFAULT_STYLE,
      more: new Set<string>(),
      words: (b, a) => wordDiffHtml(b, a),
    } as RenderContext)
    document.body.append(root)
    return root
  }
  it('t28 "owner" inside <ins> and elsewhere plain: the line is marked, and the word is its own text node inside the mark', () => {
    const root = merged('The owner sees the pet name here.', 'The owner sees the pet name here and the owner list.')
    const ins = root.querySelector('.lb-wd ins.lb-wda')
    expect(ins?.textContent).toContain('owner')
    const own = [...ins!.childNodes].filter((n) => n.nodeType === 3 && /owner/.test(n.textContent!))
    expect(own.length).toBeGreaterThan(0)
    const m = new LinesMarker(root)
    m.set({ text: 'owner' })
    expect([...root.querySelectorAll('[data-av-find]')].map((x) => x.getAttribute('data-k'))).toEqual(['L1'])
    m.destroy()
  })
  it('t28 a match only inside a mark still marks the line', () => {
    const root = merged('The pet name is shown here.', 'The pet name is shown here to the owner.')
    expect(root.querySelector('.lb-wd ins.lb-wda')).not.toBeNull()
    const m = new LinesMarker(root)
    m.set({ text: 'owner' })
    expect(root.querySelectorAll('[data-av-find]')).toHaveLength(1)
    m.destroy()
  })
})
