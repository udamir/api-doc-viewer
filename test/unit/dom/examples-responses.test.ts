// The examples panel in sections (Request, Responses): the Responses section shows one response's examples. Listed
// responses (the options list): its own selector of the responses that have examples. A switch (segments, dropdown):
// the panel follows the response the lines show, and a response picked in the panel is picked in the lines. Titles are
// the section's ("Request", "200 OK"; the media type only when the body has several), the generated badge after them.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import { linkResponses } from '../../../src/dom/viewer/examples-pane'
import { examplesOf, exampleTitle, placeOf } from '../../../src/lines/examples'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { frames, host } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

const DOC = () =>
  parseLines(
    [
      '=_0 m:POST | n:/things',
      'S_0 Request body :: application/json · required',
      '=_0 z:example | h:Example | c:{"name":"a"}',
      '=_0 n:name | t:string',
      'R=_ 200 OK',
      '=_0 t:Body | c:application/json',
      '=_1 z:example | h:Example | c:{"id":1}',
      '=_1 n:id | t:integer',
      'R=_ 404 Not Found',
      '=_0 t:Body | c:application/json',
      '=_1 z:example | h:Example | o:generated | c:{"error":"string"}',
      '=_1 n:error | t:string',
      'R=_ 500 Internal Server Error',
      '=_0 t:Body | c:application/json',
      '=_1 n:trace | t:string',
    ].join('\n'),
  )

describe('example titles', () => {
  it('the section only: no media type of a single body, no "required"; a generated badge after the title', () => {
    const items = examplesOf(DOC())
    expect(items.map((x) => [placeOf(x).kind, exampleTitle(x), x.status ?? '', x.generated])).toEqual([
      ['request', 'Request', '', false],
      ['response', '200 OK', '200', false],
      ['response', '404 Not Found', '404', true],
    ])
    const h = host()
    createExamples(h, { items })
    // no selector of responses: every response's examples, each titled by its response
    expect(h.querySelector('[data-act="ex-resp"]')).toBeNull()
    expect([...h.querySelectorAll('.lb-xs-t')].map((t) => t.textContent)).toEqual(['Request', '200 OK', '404 Not Found'])
    // the badge on the title's line, after it
    const head = [...h.querySelectorAll<HTMLElement>('.lb-xs-h')].pop()!
    expect(head.querySelector('.lb-xs-t')!.textContent).toBe('404 Not Found')
    expect(head.querySelector('.lb-xs-t + .lb-xw.lb-xgen')!.textContent).toBe('generated')
  })

  it('several media types: each example names its media type', () => {
    const items = examplesOf(
      parseLines(
        [
          'R=_ 200 OK',
          '=_0 t:Body',
          'T=1 *application/json | application/xml',
          '[ 0',
          '=_1 z:example | h:Example | c:{"id":1}',
          '=_1 n:id | t:integer',
          ']',
          '[ 1',
          '=_1 z:example | h:Example | c:<id>1</id>',
          '=_1 n:id | t:integer',
          ']',
        ].join('\n'),
      ),
    )
    expect(items.map(exampleTitle)).toEqual(['200 OK · application/json', '200 OK · application/xml'])
  })

  it('items given as data: kind and title read from the place', () => {
    const it = (where: string) => placeOf({ where, generated: false, parts: [] })
    expect(it('Request body · application/json · required')).toEqual({ kind: 'request', label: 'Request' })
    expect(it('201 Created · application/json')).toEqual({ kind: 'response', label: '201 Created', status: '201' })
    expect(it('Message · Light measured · application/json')).toEqual({ kind: 'message', label: 'Message · Light measured' })
  })
})

describe("a view's examples sidebar", () => {
  const sideTitles = (h: HTMLElement) =>
    [...h.querySelectorAll<HTMLElement>('.lb-xs .lb-xs-h')].map((x) => {
      const c = x.cloneNode(true) as HTMLElement
      c.querySelector('.lb-xfmt')?.remove()
      return c.textContent!.trim()
    })
  const sideSelector = (h: HTMLElement) =>
    [...h.querySelectorAll<HTMLElement>('.lb-xs [data-act="ex-resp"]')].map(
      (b) => b.textContent! + (b.getAttribute('aria-selected') === 'true' ? '*' : ''),
    )

  it('a switch: the sidebar shows the response the lines show, with no selector of its own', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'sidebar', style: { options: 'segments' } })
    await frames()
    expect(sideTitles(h)).toEqual(['Request', '200 OK'])
    expect(sideSelector(h)).toEqual([])
    expect(view.responses()!.selected).toBe('200')
    // the lines' switch: 404
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    expect(view.responses()!.selected).toBe('404')
    expect(sideTitles(h)).toEqual(['Request', '404 Not Foundgenerated'])
    // a response without examples: named, none shown
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="2"]')!)
    await frames()
    expect(h.querySelector('.lb-xs .lb-xs-none')!.textContent).toBe('500: no examples.')
    view.destroy()
  })

  it('listed responses: no selector; the response last chosen on the switch, else the first', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'sidebar', style: { options: 'list' } })
    await frames()
    expect(view.responses()!.list).toBe(true)
    expect(sideSelector(h)).toEqual([])
    expect(sideTitles(h)).toEqual(['Request', '200 OK'])
    view.destroy()
    // 404 chosen on the switch, then the responses listed: the sidebar keeps 404
    const h2 = host()
    const v2 = new LinesView(h2, DOC(), { view: 'docs', examples: 'sidebar', style: { options: 'segments' } })
    await frames()
    click(h2.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    v2.update({ style: { options: 'list' } })
    await frames()
    expect(v2.responses()!.list).toBe(true)
    expect(sideSelector(h2)).toEqual([])
    expect(sideTitles(h2)).toEqual(['Request', '404 Not Foundgenerated'])
    v2.destroy()
  })
})

describe('an examples block linked to lines (the viewer column, the embed panel)', () => {
  it('follows the lines’ switch (no selector of its own); unlinked, it stays where it was', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'external', style: { options: 'segments' } })
    await frames()
    const side = host()
    const block = createExamples(side, { items: examplesOf(DOC()) })
    const unlink = linkResponses(block, view)
    expect(block.response).toBe('200')
    expect(side.querySelector('[data-act="ex-resp"]')).toBeNull()
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    expect(block.response).toBe('404')
    expect([...side.querySelectorAll('.lb-xs-t')].map((t) => t.textContent)).toEqual(['Request', '404 Not Found'])
    unlink()
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="0"]')!)
    await frames()
    expect(view.responses()!.selected).toBe('200')
    expect(block.response).toBe('404')
    view.destroy()
  })
})
