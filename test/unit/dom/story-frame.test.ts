// Storybook's story canvas and component frames (stories/frame.ts): they only wrap. The component's own elements keep
// their classes and styles, the stories' stylesheet styles no component class through them, and the UI runner
// (test/ui/page.js) reads through them: a story's snapshot is the same with or without the wrappers.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { component, storyCanvas } from '../../../stories/frame'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'

const DSL = ['S_0 Request body :: application/json', '=_0 n:name | t:string | P:Required', '~n0 n:kind | t:string | +P:Required'].join('\n')

afterEach(() => {
  document.body.innerHTML = ''
  delete (window as unknown as { __ui?: unknown }).__ui
})

/** a story as the stories build it: a title, then a lines view (framed or not) */
function story(framed: boolean) {
  const root = document.createElement('div')
  root.className = 'sb-case'
  const head = document.createElement('div')
  head.className = 'sb-head'
  head.innerHTML = '<b>Title</b><span>A note</span>'
  const host = document.createElement('div')
  const view = new LinesView(host, parseLines(DSL), {
    view: 'side-by-side',
    height: 'auto',
    maxHeight: 'none',
    scroll: 'none',
    legend: false,
  })
  root.append(head, framed ? component(host, 'LinesView') : host)
  return { root, host, view }
}

/** the UI runner's normalized DOM of #storybook-root */
function snapshot(content: HTMLElement): string[] {
  document.body.innerHTML = '<div id="storybook-root"></div>'
  document.getElementById('storybook-root')!.append(content)
  delete (window as unknown as { __ui?: unknown }).__ui
  const src = fs.readFileSync(path.join(process.cwd(), 'test/ui/page.js'), 'utf8')
  new Function(src)()
  return (window as unknown as { __ui: { snap(): string[] } }).__ui.snap()
}

describe('story wrappers', () => {
  it('a frame wraps the component host and sets nothing on the component', () => {
    const plain = story(false)
    const framed = story(true)
    const frame = framed.host.parentElement!
    expect(frame.classList.contains('sb-comp')).toBe(true)
    expect(frame.dataset.sbLabel).toBe('LinesView')
    // the component's root: the same classes, attributes and styles as without the frame
    expect(framed.view.root.className).toBe(plain.view.root.className)
    expect(framed.view.root.getAttribute('style')).toBe(plain.view.root.getAttribute('style'))
    // (the viewport's id is a page-wide counter)
    const html = (el: HTMLElement) => el.outerHTML.replace(/lb-vp-\d+/g, 'lb-vp-#')
    expect(html(framed.host)).toBe(html(plain.host))
    plain.view.destroy()
    framed.view.destroy()
  })

  it('a frame takes the set width of a narrow component host', () => {
    const host = document.createElement('div')
    host.style.width = '320px'
    host.style.maxWidth = '90%'
    const frame = component(host, 'Sidebar')
    expect(frame.style.width).toBe('320px')
    expect(frame.style.maxWidth).toBe('90%')
    expect(host.getAttribute('style')).toBe('width: 320px; max-width: 90%;')
  })

  it('the canvas: a caption, then the story; bounds on by default', () => {
    const el = document.createElement('div')
    const c = storyCanvas(el, { title: 'Components/Line › Field' })
    expect(c.className).toBe('sb-canvas sb-bounds')
    expect(c.firstElementChild!.className).toBe('sb-cap')
    expect(c.firstElementChild!.textContent).toBe('StoryComponents/Line › Field')
    expect(c.lastElementChild).toBe(el)
    expect(storyCanvas(el, { title: 'x', bounds: false, fullscreen: true }).className).toBe('sb-canvas sb-canvas-full')
  })

  it('the UI runner reads through the canvas and the frames: the same snapshot', () => {
    const plain = story(false)
    const a = snapshot(plain.root)
    const framed = story(true)
    const b = snapshot(storyCanvas(framed.root, { title: 'Components/Line › Field' }))
    expect(a.length).toBeGreaterThan(3)
    expect(b).toEqual(a)
    expect(b.join('\n')).not.toMatch(/sb-canvas|sb-comp|sb-cap|Story/)
    plain.view.destroy()
    framed.view.destroy()
  })

  it("the stories' stylesheet styles no component class through the wrappers", () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'stories/stories.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/([^{}]+)\{[^}]*\}/g)].flatMap((m) => m[1]!.split(',').map((x) => x.trim()))
    const wrappers = selectors.filter((x) => /sb-canvas|sb-comp|sb-bounds|sb-cap/.test(x))
    expect(wrappers.length).toBeGreaterThan(5)
    for (const sel of wrappers) expect(sel, sel).not.toMatch(/\.(lb|av)-/)
  })
})
