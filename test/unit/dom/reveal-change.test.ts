// A change shown at its line (closes known issue L1): `viewer.revealChange` locates a change's pointer in the entry's
// lines (the worker's `locate`), opens what hides the line (closed parents, an option not chosen, a part not laid out)
// and scrolls it into view; the entry head's change list does the same on a click.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'
import fs from 'node:fs'
import path from 'node:path'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const props = (n: number, extra: Record<string, unknown> = {}) => {
  const p: Record<string, unknown> = {}
  for (let i = 0; i < n; i++) p[`f${i}`] = { type: 'string' }
  return { ...p, ...extra }
}
/** an order API: a deep `Order.address.geo` object, a oneOf payment, many plain fields */
const orders = (changed: boolean) => ({
  openapi: '3.1.0',
  info: { title: 'Orders', version: changed ? '2' : '1' },
  paths: {
    '/orders': {
      post: {
        summary: 'Create order',
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } },
        responses: {
          '201': { description: 'Created', content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } },
        },
      },
    },
  },
  components: {
    schemas: {
      Order: {
        type: 'object',
        properties: props(30, {
          address: {
            type: 'object',
            properties: { geo: { type: 'object', properties: { lat: { type: 'number' }, lon: { type: changed ? 'string' : 'number' } } } },
          },
          payment: {
            oneOf: [
              { type: 'object', properties: { card: { type: 'string' } } },
              { type: 'object', properties: { iban: { type: 'string', ...(changed ? { maxLength: 34 } : {}) } } },
            ],
          },
        }),
      },
    },
  },
})

async function viewer(
  input: Parameters<Session['load']>[0] = { before: { document: orders(false) }, after: { document: orders(true) } },
  pane: 'single' | 'stacked' = 'single',
) {
  const s: Session = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  const el = host()
  el.style.height = '600px'
  const v = createViewer(el, { session: s, routing: 'none', pane })
  cleanups.push(() => v.destroy())
  await until(() => !!el.querySelector('.av-outline .av-o-entry, .av-stk-h'))
  return { el, v, s }
}
const drawn = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.av-lines .lb-pane > [data-k]')]
const lineText = (x: HTMLElement) => x.textContent ?? ''
/** the `lon` field's line is drawn */
const lonShown = (el: HTMLElement) => drawn(el).some((x) => lineText(x).includes('lonnumber'))

describe('revealChange', () => {
  it('opens the entry at a change: the line drawn, what hid it opened, the navigation going on from it', async () => {
    const { el, v, s } = await viewer()
    const groups = (await s.changes(['POST /orders'])).get('POST /orders')!
    const lon = groups.find((g) => g.description.includes('lon'))!
    const iban = groups.find((g) => g.description.includes('maxLength'))!
    expect(lon && iban).toBeTruthy()
    expect(await v.revealChange('POST /orders', lon)).toBe(true)
    expect(v.state().entry).toBe('POST /orders')
    await until(() => lonShown(el))
    // collapsed everything: the line is opened again on the way
    v.collapseAll()
    await until(() => !lonShown(el))
    expect(await v.revealChange('POST /orders', lon)).toBe(true)
    await until(() => lonShown(el))
    // an option: its line shown, the option chosen
    expect(await v.revealChange('POST /orders', iban)).toBe(true)
    await until(() => drawn(el).some((x) => lineText(x).includes('34 chars')))
    // a pointer works too; a pointer the entry does not draw falls back to the entry's line
    expect(await v.revealChange('POST /orders', lon.pointers[0]!)).toBe(true)
  })

  it("the entry head's change list: a click shows the change's line", async () => {
    const { el, v } = await viewer()
    v.navigate({ entry: 'POST /orders' })
    // the list starts closed: its badge opens it
    await until(() => !!el.querySelector('.av-entry-head .av-cb-exp'))
    el.querySelector<HTMLElement>('.av-entry-head .av-cb-exp')!.click()
    await until(() => el.querySelectorAll('.av-entry-head .av-group').length > 0)
    v.collapseAll()
    const row = [...el.querySelectorAll<HTMLElement>('.av-entry-head .av-group')].find((x) => /lon/.test(x.textContent ?? ''))!
    expect(row.getAttribute('role')).toBe('button')
    row.click()
    await until(() => lonShown(el))
    // Enter on a change does the same
    v.collapseAll()
    await until(() => !lonShown(el))
    const again = [...el.querySelectorAll<HTMLElement>('.av-entry-head .av-group')].find((x) => /lon/.test(x.textContent ?? ''))!
    again.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await until(() => lonShown(el))
  })

  it('the line shown is flashed over its own background: an overlay above the cells that takes no pointer events', async () => {
    const { el, v, s } = await viewer()
    const lon = (await s.changes(['POST /orders'])).get('POST /orders')!.find((g) => g.description.includes('lon'))!
    expect(await v.revealChange('POST /orders', lon)).toBe(true)
    await until(() => lonShown(el))
    const line = () => drawn(el).find((x) => lineText(x).includes('lonnumber'))!
    await until(() => line().classList.contains('lb-flash'))
    // one line at a time
    expect(el.querySelectorAll('.lb-pane > .lb-flash')).toHaveLength(1)
    // the overlay: drawn over the changed cells' background (and the gutter), never catching a click
    const css = fs.readFileSync(path.join(process.cwd(), 'src/lines/lines.css'), 'utf8')
    const rule = /\.lb-flash::after\{([^}]*)\}/.exec(css)![1]!
    expect(rule).toContain('pointer-events:none')
    expect(rule).toContain('position:absolute')
    expect(Number(/z-index:(\d+)/.exec(rule)![1])).toBeGreaterThan(Number(/\.lb-r \.lb-g\{z-index:(\d+)\}/.exec(css)![1]))
    // and gone after a moment
    await until(() => !el.querySelector('.lb-pane > .lb-flash'), 3000)
  })

  it('a value added to the GraphQL enum a field uses: the Allowed line under the field shows it', async () => {
    // the e2e spec read by path (happy-dom's URL is not the one node:fs takes)
    const dir = path.join(process.cwd(), 'test/e2e/specs/graphql/2021-10/before-after')
    const sdl = (side: string) => {
      const f = fs.readdirSync(path.join(dir, side)).find((x) => /\.(graphql|gql)$/.test(x))!
      return { graphql: fs.readFileSync(path.join(dir, side, f), 'utf8') }
    }
    const { el, v, s } = await viewer({ before: sdl('before'), after: sdl('after') })
    const g = (await s.changes(['queries:books'])).get('queries:books')!.find((x) => x.description.includes('MICROFILM'))!
    const at = await s.locate('queries:books', g.pointers, { mode: 'diff' })
    // the field's Allowed line stands for each value of the enum: the value added is its line, nothing to open
    expect(at.how).toBe('exact')
    expect(await v.revealChange('queries:books', g)).toBe(true)
    await until(() => drawn(el).some((x) => lineText(x).includes('MICROFILM')))
  })

  it('the stacked pane: the entry opens in the stack at the change', async () => {
    const { el, v, s } = await viewer(undefined, 'stacked')
    const lon = (await s.changes(['POST /orders'])).get('POST /orders')!.find((g) => g.description.includes('lon'))!
    expect(await v.revealChange('POST /orders', lon)).toBe(true)
    await until(() =>
      [...el.querySelectorAll<HTMLElement>('.av-stk-b .lb-pane > [data-k]')].some((x) => (x.textContent ?? '').includes('lonnumber')),
    )
  })
})

describe('a reveal the session cannot answer', () => {
  it('resolves false instead of rejecting (a reload or destroy in flight)', async () => {
    const { v, s } = await viewer()
    const entry = [...s.outline('diff')!.entries.keys()][0]!
    s.locate = () => Promise.reject(new Error('superseded'))
    await expect(v.revealChange(entry, '/paths/~1orders/post')).resolves.toBe(false)
    await expect(v.controller.reveal(entry, '/paths/~1orders/post')).resolves.toBe(false)
  })
})
