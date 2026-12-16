// The Links tab in the shells (src/dom/examples.ts, usage-panel.ts, the viewer, the embed, the element): the option and
// its setters, the tabs and their keys, navigation, hidden schemas, the page-wide tab choice. Document:
// test/unit/fixtures/usage/ops.yaml (`POST /orders` uses NewOrder, Item, Money, Order).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEmbed, type EmbedEvents } from '../../../src/dom/embed'
import type { ApiViewerElement } from '../../../src/dom/element'
import { defineApiViewer } from '../../../src/dom/element'
import { createViewer } from '../../../src/dom/viewer'
import { writeRoute } from '../../../src/dom/viewer/routing'
import { readStyle, writeStyle } from '../../../src/lines/style'
import { createSession, type Session } from '../../../src/session/session'
import { recordedSession } from '../../helpers/fake-worker'

const OPS = readFileSync(join(import.meta.dirname, '../fixtures/usage/ops.yaml'), 'utf8')
/** `POST /orders` with an example of its request body, so its Examples tab has a JSON | YAML toggle */
const OPS_EX = OPS.replace(
  "            schema: { $ref: '#/components/schemas/NewOrder' }",
  "            schema: { $ref: '#/components/schemas/NewOrder' }\n            example: { items: [] }",
)
/** a document small enough that its whole stack is in view */
const MINI = `openapi: 3.1.0
info: { title: Mini, version: '1' }
paths:
  /prices:
    get:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Money' }
components:
  schemas:
    Money: { type: object, properties: { amount: { type: number } } }
    Order: { type: object, properties: { total: { $ref: '#/components/schemas/Money' } } }
`
const input = (text = OPS_EX) => ({ text, name: 'ops.yaml' })

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  writeStyle({ sideTab: undefined })
})
const host = () => {
  const el = document.createElement('div')
  el.style.height = '800px'
  document.body.append(el)
  return el
}
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const page = async (text = OPS_EX) => {
  const s = createSession(input(text), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const viewerOn = (el: HTMLElement, o: Parameters<typeof createViewer>[1]) => {
  const v = createViewer(el, { routing: 'none', examples: 'panel', ...o })
  cleanups.push(() => v.destroy())
  const ready = new Promise<void>((r) => v.on('ready', () => r()))
  return Object.assign(v, { ready })
}

const TABLIST = '[role="tablist"][aria-label="Sidebar view"]'
const tabs = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>(`${TABLIST} [role="tab"]`)]
const tabNamed = (el: ParentNode, name: string) => tabs(el).find((t) => t.textContent!.trim().startsWith(name))!
const rows = (el: ParentNode) => [...el.querySelectorAll<HTMLAnchorElement>('[role="tabpanel"] a.av-lk-i')]
const names = (el: ParentNode) => rows(el).map((r) => r.querySelector('.av-lk-t')?.textContent?.trim())
const key = (k: string) => new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
const ready = (el: HTMLElement) => until(() => !!el.querySelector('.av-expane'))

describe('hidden schemas', () => {
  it('T-16 the Links list names schemas the sidebar does not list; a click opens one', async () => {
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, showSchemas: false, showLinks: true })
    await v.ready
    v.navigate({ entry: 'POST /orders' })
    await until(() => tabs(el).length === 2 && !!el.querySelector('.av-lk-n'))
    expect(el.querySelector('.av-lk-n')!.textContent).toBe('4')
    tabNamed(el, 'Links').click()
    await until(() => rows(el).length === 4)
    expect(v.outline()!.showSchemas).toBe(false)
    const order = rows(el).find((r) => r.textContent!.includes('Order') && !r.textContent!.includes('NewOrder'))!
    order.click()
    expect(v.state().entry).toBe('schema Order')
  })
})

describe('the option', () => {
  it('T-22 off (the default): no tabs in the single viewer, the stacked viewer or the embed, and no usage request', async () => {
    const { session, posted } = recordedSession(input())
    cleanups.push(() => session.destroy())
    await session.whenReady()
    const el = host()
    const v = viewerOn(el, { session })
    await v.ready
    v.navigate({ entry: 'POST /orders' })
    await ready(el)
    const stacked = host()
    const sv = viewerOn(stacked, { session, pane: 'stacked' })
    sv.navigate({ entry: 'POST /orders' })
    await until(() => !!stacked.querySelector('.av-stk-b .lb-pane > [data-k]'))
    const eh = host()
    const e = createEmbed(eh, { session, pointer: '#/paths/~1orders/post', examples: 'panel' })
    cleanups.push(() => e.destroy())
    await ready(eh)
    for (const x of [el, stacked, eh]) expect(x.querySelector(TABLIST)).toBeNull()
    // the heading is the title, as before
    expect(el.querySelector('.av-expane .lb-xs-hd > span')!.textContent).toBe('Examples')
    await new Promise((r) => setTimeout(r, 50))
    expect(posted('usage')).toEqual([])
  })

  it('T-23 on: Examples and Links 4; JSON | YAML only on Examples; setShowLinks toggles in place', async () => {
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, showLinks: true })
    await v.ready
    v.navigate({ entry: 'POST /orders' })
    await until(() => tabs(el).length === 2 && !!el.querySelector('.av-lk-n'))
    expect(tabs(el).map((t) => t.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Examples', 'Links 4'])
    expect(tabs(el).map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false'])
    expect(el.querySelector('.av-expane .lb-xseg')).not.toBeNull()
    expect(el.querySelector('.av-expane .lb-xfmt')).not.toBeNull()
    // the heading holds only the tabs; JSON | YAML is on the Examples tab's control row
    expect(el.querySelector(`.av-expane .lb-xs-hd .lb-xfmt`)).toBeNull()
    expect(el.querySelector('.av-expane [role="tabpanel"] > .lb-xbar:first-child .lb-xfmt')).not.toBeNull()
    tabNamed(el, 'Links').click()
    expect(el.querySelector('.av-expane .lb-xbar')).toBeNull()
    expect(tabNamed(el, 'Links').getAttribute('aria-selected')).toBe('true')
    expect(el.querySelector('.av-expane .lb-xfmt')).toBeNull()
    expect(el.querySelector('.av-expane [role="tabpanel"]')).not.toBeNull()
    tabNamed(el, 'Examples').click()
    expect(el.querySelector('.av-expane .lb-xfmt')).not.toBeNull()
    // the setter: the same shell, tabs off and on
    const root = el.firstElementChild
    v.setShowLinks(false)
    await until(() => !el.querySelector(TABLIST))
    expect(el.firstElementChild).toBe(root)
    v.setShowLinks(true)
    await until(() => tabs(el).length === 2)
    expect(el.firstElementChild).toBe(root)
  })

  it('T-23 the show-links attribute does the same on <api-viewer>', async () => {
    defineApiViewer()
    const s = await page()
    const el = document.createElement('api-viewer') as ApiViewerElement & { session?: Session }
    el.setAttribute('examples', 'panel')
    el.setAttribute('show-links', '')
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.querySelector('.av-expane'))
    ;(el as unknown as { viewer: { navigate(t: { entry: string }): void } }).viewer.navigate({ entry: 'POST /orders' })
    await until(() => tabs(el).length === 2)
    const root = el.firstElementChild
    el.removeAttribute('show-links')
    await until(() => !el.querySelector(TABLIST))
    expect(el.firstElementChild).toBe(root)
    el.setAttribute('show-links', '')
    await until(() => tabs(el).length === 2)
    expect(el.firstElementChild).toBe(root)
  })
})

describe('keyboard and ARIA', () => {
  it('T-24 the tabs rove with ArrowRight, Home and End; the panel is labelled by its tab; the list is walked with the arrows', async () => {
    const s = await page()
    const el = host()
    const seen: { entry?: string }[] = []
    const v = viewerOn(el, { session: s, showLinks: true })
    v.on('navigate', (e) => seen.push(e))
    await v.ready
    v.navigate({ entry: 'POST /orders' })
    await until(() => tabs(el).length === 2 && !!el.querySelector('.av-lk-n'))
    const [ex, lk] = tabs(el) as [HTMLElement, HTMLElement]
    ex.focus()
    ex.dispatchEvent(key('ArrowRight'))
    expect(document.activeElement).toBe(lk)
    expect([ex.tabIndex, lk.tabIndex]).toEqual([-1, 0])
    lk.dispatchEvent(key('Home'))
    expect(document.activeElement).toBe(ex)
    ex.dispatchEvent(key('End'))
    expect(document.activeElement).toBe(lk)
    lk.click()
    const panel = el.querySelector<HTMLElement>('[role="tabpanel"]')!
    expect(panel.getAttribute('aria-labelledby')).toBe(lk.id)
    await until(() => rows(el).length === 4)
    expect(rows(el).map((r) => r.getAttribute('aria-label'))).toEqual([
      'schema NewOrder, Request body',
      'schema Item, NewOrder.items[]',
      'schema Money, Item.price',
      'schema Order, Response 201',
    ])
    // a list of 4 has no filter: the arrows move between the rows, End to the last, Enter opens it
    expect(el.querySelector('[role="tabpanel"] .av-sb-search')).toBeNull()
    const list = rows(el)
    list[0]!.focus()
    list[0]!.dispatchEvent(key('ArrowDown'))
    list[1]!.dispatchEvent(key('ArrowDown'))
    expect(document.activeElement).toBe(list[2])
    list[2]!.dispatchEvent(key('End'))
    expect(document.activeElement).toBe(list[3])
    list[3]!.dispatchEvent(key('Enter'))
    expect(seen.at(-1)).toMatchObject({ entry: 'schema Order', cause: 'user', how: 'push' })
  })
})

describe('navigation', () => {
  it('T-25 a click navigates with cause user and how push; hash routing gives the row an href', async () => {
    const s = await page()
    const el = host()
    const seen: unknown[] = []
    const v = viewerOn(el, { session: s, showLinks: true, routing: 'hash' })
    v.on('navigate', (e) => seen.push(e))
    await v.ready
    v.navigate({ entry: 'POST /orders' })
    await until(() => tabs(el).length === 2 && !!el.querySelector('.av-lk-n'))
    tabNamed(el, 'Links').click()
    await until(() => rows(el).length === 4)
    const item = rows(el).find((r) => r.getAttribute('aria-label')!.startsWith('schema Item'))!
    expect(item.getAttribute('href')).toBe(writeRoute('', { entry: 'schema Item' }))
    seen.length = 0
    item.click()
    expect(seen).toEqual([expect.objectContaining({ entry: 'schema Item', cause: 'user', how: 'push' })])
  })

  it('T-25 stacked: a click on Order under Money opens it in the stack', async () => {
    const s = await page(MINI)
    const el = host()
    const v = viewerOn(el, { session: s, showLinks: true, showSchemas: true, pane: 'stacked', expand: 'all' })
    await v.ready
    const col = () => el.querySelector<HTMLElement>('.av-stk-ex[data-id="schema Money"]')
    await until(() => !!col() && tabs(col()!).length === 2)
    tabNamed(col()!, 'Links').click()
    await until(() => rows(col()!).length === 2)
    expect(names(col()!).sort()).toEqual(['GET /prices', 'Order'])
    rows(col()!)
      .find((r) => r.getAttribute('aria-label')!.startsWith('schema Order'))!
      .click()
    expect(v.state().entry).toBe('schema Order')
    await until(() => !!el.querySelector('[data-id="schema Order"]'))
  })

  it("T-26 the embed's click is a link event of kind usage, the element's av-link carries it", async () => {
    const s = await page()
    const eh = host()
    const links: EmbedEvents['link'][] = []
    const e = createEmbed(eh, { session: s, pointer: '#/paths/~1orders/post', examples: 'panel', showLinks: true })
    cleanups.push(() => e.destroy())
    e.on('link', (l) => links.push(l))
    await until(() => tabs(eh).length === 2 && !!eh.querySelector('.av-lk-n'))
    tabNamed(eh, 'Links').click()
    await until(() => rows(eh).length === 4)
    rows(eh)
      .find((r) => r.getAttribute('aria-label')!.startsWith('schema Item'))!
      .click()
    const detail = { kind: 'usage', entry: 'schema Item', pointer: '#/components/schemas/Item', text: 'Item', section: 'uses' }
    expect(links).toEqual([expect.objectContaining(detail)])

    defineApiViewer()
    const el = document.createElement('api-viewer') as ApiViewerElement & { session?: Session }
    el.setAttribute('pointer', '#/paths/~1orders/post')
    el.setAttribute('examples', 'panel')
    el.setAttribute('show-links', '')
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    const details: unknown[] = []
    el.addEventListener('av-link', (ev) => details.push((ev as CustomEvent).detail))
    await until(() => tabs(el).length === 2 && !!el.querySelector('.av-lk-n'))
    tabNamed(el, 'Links').click()
    await until(() => rows(el).length === 4)
    rows(el)
      .find((r) => r.getAttribute('aria-label')!.startsWith('schema Item'))!
      .click()
    expect(details).toEqual([expect.objectContaining(detail)])
  })
})

describe('sections (R-11)', () => {
  it('a schema: Links counts every section; Uses schemas, Used in operations, Used in schemas as labelled groups', async () => {
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, showLinks: true, showSchemas: true })
    await v.ready
    v.navigate({ entry: 'schema Order' })
    await until(() => tabs(el).length === 2 && !!el.querySelector('.av-lk-n'))
    // Order uses Money (1), is used in GET /orders and POST /orders (2), in no schema
    expect(tabNamed(el, 'Links').textContent!.replace(/\s+/g, ' ').trim()).toBe('Links 3')
    tabNamed(el, 'Links').click()
    await until(() => rows(el).length === 3)
    const groups = [...el.querySelectorAll<HTMLElement>('[role="tabpanel"] [role="group"]')]
    expect(groups.map((g) => g.getAttribute('aria-label'))).toEqual(['Uses schemas, 1', 'Used in operations, 2', 'Used in schemas, 0'])
    expect(el.querySelector('[role="tabpanel"]')!.textContent).not.toMatch(/directly|first use/)
    const money = rows(el).find((r) => r.getAttribute('aria-label')!.startsWith('schema Money'))!
    expect(money.getAttribute('aria-label')).toBe('schema Money, Order.total, 2 places')
    money.click()
    expect(v.state().entry).toBe('schema Money')
  })
})

describe('the tab choice is page-wide', () => {
  it('T-30 Money opens on Links; the document entry has no tabs; a shell without showLinks shows Examples and keeps the choice', async () => {
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, showLinks: true, showSchemas: true })
    await v.ready
    v.navigate({ entry: 'POST /orders' })
    await until(() => tabs(el).length === 2)
    tabNamed(el, 'Links').click()
    expect(readStyle().sideTab).toBe('links')
    await v.ready
    v.navigate({ entry: 'schema Money' })
    await until(() => tabs(el).length === 2 && tabNamed(el, 'Links').getAttribute('aria-selected') === 'true')
    await v.ready
    v.navigate({ entry: 'document' })
    await until(() => !el.querySelector(TABLIST))
    // a second shell on the same style, the option off: Examples, and the stored choice stays
    const other = host()
    const o = viewerOn(other, { session: s })
    await o.ready
    o.navigate({ entry: 'POST /orders' })
    await ready(other)
    expect(other.querySelector(TABLIST)).toBeNull()
    expect(other.querySelector('.av-expane .lb-xs-hd > span')!.textContent).toBe('Examples')
    expect(readStyle().sideTab).toBe('links')
  })
})
