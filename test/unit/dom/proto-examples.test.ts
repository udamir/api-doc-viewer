// gRPC examples out of the lines: a message with a oneof has one example per member; the examples' places (the view's
// sidebar and blocks, a block linked to the lines) show the example of the member the lines' switch shows, as they
// show the response the lines show. A member picked in the panel's own dropdown stays until the lines pick another.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import { linkResponses } from '../../../src/dom/viewer/examples-pane'
import { examplesOf } from '../../../src/lines/examples'
import { LinesView } from '../../../src/lines/view'
import { frames, host } from '../../helpers/geometry'
import { protoLines } from '../../helpers/proto-rpc'

afterEach(() => {
  document.body.innerHTML = ''
})

const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

const PROTO = `syntax = "proto3";
package t.v1;
service Transport { rpc Deliver(stream ClientMessage) returns (Ack); }
message ClientMessage {
  string request_id = 1;
  oneof payload { Auth auth = 2; int64 seq = 3; string text = 4; }
}
message Auth { string client_id = 1; }
message Ack { bool ok = 1; }
`

/** the JSON each example place shows, in order */
const shown = (h: HTMLElement) => [...h.querySelectorAll<HTMLElement>('.lb-xcode .lb-xbody')].map((b) => b.textContent!.replace(/\s+/g, ''))
/** the lines' member chips of the payload oneof */
const chip = (h: HTMLElement, i: number) => h.querySelector(`.lb-pane [data-act="pick"][data-i="${i}"]`)!

describe('the example of the member the lines show', () => {
  it("the view's sidebar: the chosen member's example, another when another is chosen", async () => {
    const h = host()
    const view = new LinesView(h, await protoLines(PROTO, 'Transport/Deliver'), {
      view: 'docs',
      examples: 'sidebar',
      style: { options: 'segments' },
    })
    await frames()
    expect(view.examplePicks()).toEqual({ 'Request · a stream of ClientMessage': 'auth' })
    expect(shown(h)[0]).toBe('{"requestId":"string","auth":{"clientId":"string"}}')
    // the Returns example: no choice, always its own
    expect(shown(h)[1]).toBe('{"ok":true}')
    click(chip(h, 1))
    await frames()
    expect(view.examplePicks()).toEqual({ 'Request · a stream of ClientMessage': 'seq' })
    expect(shown(h)[0]).toBe('{"requestId":"string","seq":"0"}')
    click(chip(h, 2))
    await frames()
    expect(shown(h)[0]).toBe('{"requestId":"string","text":"string"}')
    view.destroy()
  })

  it('examples with each section (block): the same', async () => {
    const h = host()
    const view = new LinesView(h, await protoLines(PROTO, 'Transport/Deliver'), {
      view: 'docs',
      examples: 'block',
      style: { options: 'segments' },
    })
    await frames()
    expect(shown(h)[0]).toBe('{"requestId":"string","auth":{"clientId":"string"}}')
    click(chip(h, 1))
    await frames()
    expect(shown(h)[0]).toBe('{"requestId":"string","seq":"0"}')
    view.destroy()
  })

  it('a block linked to the lines follows their member; one given picks by title', async () => {
    const lines = await protoLines(PROTO, 'Transport/Deliver')
    const h = host()
    const view = new LinesView(h, lines, { view: 'docs', style: { options: 'segments' } })
    await frames()
    const side = host()
    const block = createExamples(side, { items: examplesOf(lines) })
    const off = linkResponses(block, view)
    expect(shown(side)[0]).toBe('{"requestId":"string","auth":{"clientId":"string"}}')
    click(chip(h, 2))
    await frames()
    expect(shown(side)[0]).toBe('{"requestId":"string","text":"string"}')
    off()
    // given by a host: a place and the title of its example
    block.pickExamples({ 'Request · a stream of ClientMessage': 'seq' })
    expect(shown(side)[0]).toBe('{"requestId":"string","seq":"0"}')
    // kept for examples shown later
    block.setItems(examplesOf(lines))
    expect(shown(side)[0]).toBe('{"requestId":"string","seq":"0"}')
    view.destroy()
    block.destroy()
  })
})
