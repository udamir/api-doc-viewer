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

const panel = (h: HTMLElement) => h.querySelector<HTMLElement>('.lb-exs')!
const titles = (el: ParentNode) => [...el.querySelectorAll('.lb-ex-i .lb-ex-w')].map((x) => x.textContent)
const selector = (el: ParentNode) =>
  [...el.querySelectorAll<HTMLElement>('[data-act="ex-resp"]')].map(
    (x) => x.textContent + (x.getAttribute('aria-selected') === 'true' ? '*' : ''),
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
    expect(h.querySelector('[data-act="ex-resp"][data-status="404"]')).not.toBeNull()
    click(h.querySelector('[data-act="ex-resp"][data-status="404"]')!)
    // the badge on the title's line, after it
    expect(h.querySelector('[data-sec="response"] .lb-ex-w')!.innerHTML).toBe('404 Not Found <span class="lb-ex-g">generated</span>')
    expect(h.querySelector('.lb-ex-t')).toBeNull()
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

describe("a view's examples panel", () => {
  it('a switch: the panel shows the response the lines show, and a pick in the panel picks it in the lines', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'panel', style: { examples: 'inline', options: 'segments' } })
    await frames()
    expect([...panel(h).querySelectorAll('.lb-ex-sn')].map((x) => x.textContent)).toEqual(['Request', 'Responses'])
    expect(titles(panel(h))).toEqual(['Request', '200 OK'])
    expect(selector(panel(h))).toEqual(['200*', '404'])
    expect(view.responses()).toEqual({
      list: false,
      responses: [
        { status: '200', title: '200 OK' },
        { status: '404', title: '404 Not Found' },
        { status: '500', title: '500 Internal Server Error' },
      ],
      selected: '200',
    })
    // the lines' switch: 404
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    expect(view.responses()!.selected).toBe('404')
    expect(titles(panel(h))).toEqual(['Request', '404 Not Found generated'])
    // the panel's selector: 200, shown in the lines
    click(panel(h).querySelector('[data-act="ex-resp"][data-status="200"]')!)
    await frames()
    expect(view.responses()!.selected).toBe('200')
    expect(h.querySelector('.lb-pane [data-act="pick"][aria-selected="true"]')!.textContent).toBe('200')
    // a response without examples: named, none shown
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="2"]')!)
    await frames()
    expect(panel(h).querySelector('[data-sec="response"] .lb-ex-none')!.textContent).toBe('500: no examples.')
    expect(selector(panel(h))).toEqual(['200', '404'])
    view.destroy()
  })

  it('listed responses: the panel has its own selector; the lines do not change', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'panel', style: { examples: 'inline', options: 'list' } })
    await frames()
    expect(view.responses()!.list).toBe(true)
    expect(view.responses()!.selected).toBeUndefined()
    expect(selector(panel(h))).toEqual(['200*', '404'])
    const lines = h.querySelector('.lb-pane')!.innerHTML
    click(panel(h).querySelector('[data-act="ex-resp"][data-status="404"]')!)
    await frames()
    expect(selector(panel(h))).toEqual(['200', '404*'])
    expect(titles(panel(h))).toEqual(['Request', '404 Not Found generated'])
    expect(h.querySelector('.lb-pane')!.innerHTML).toBe(lines)
    view.destroy()
  })
})

describe('an examples block linked to lines (the viewer column, the embed panel)', () => {
  it('follows the lines’ switch both ways; listed responses keep its own selector', async () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'external', style: { options: 'segments' } })
    await frames()
    const side = host()
    const block = createExamples(side, { items: examplesOf(DOC()) })
    const unlink = linkResponses(block, view)
    expect(block.response).toBe('200')
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    expect(block.response).toBe('404')
    click(side.querySelector('[data-act="ex-resp"][data-status="200"]')!)
    await frames()
    expect(view.responses()!.selected).toBe('200')
    unlink()
    click(h.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    expect(block.response).toBe('200')
    view.destroy()
  })
})
