// The changes bar lists what the lines show as change stops: a changed schema reached through a `$ref` inside a body
// added as a whole reads as part of that one added block, so its own changes are neither listed nor counted there; the
// same schema reached through a reference that was there before still lists its changes (they are lines of their own).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'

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

const pet = (v2: boolean) => ({
  type: 'object',
  properties: {
    id: { type: v2 ? 'string' : 'integer' },
    name: { type: 'string', ...(v2 ? { maxLength: 10 } : {}) },
    ...(v2 ? { tag: { type: 'string' } } : {}),
  },
})
const ref = { $ref: '#/components/schemas/Pet' }
/** `withResponse`: the operation's response uses `Pet` on both sides as well */
const doc = (v2: boolean, withResponse: boolean) => ({
  openapi: '3.1.0',
  info: { title: 'Pets', version: v2 ? '2' : '1' },
  paths: {
    '/pets': {
      post: {
        ...(v2 ? { requestBody: { content: { 'application/json': { schema: ref } } } } : {}),
        responses: {
          '201': { description: 'Created', ...(withResponse ? { content: { 'application/json': { schema: ref } } } : {}) },
        },
      },
    },
  },
  components: { schemas: { Pet: pet(v2) } },
})

async function open(withResponse: boolean) {
  const s: Session = createSession(
    { before: { document: doc(false, withResponse) }, after: { document: doc(true, withResponse) } },
    { worker: false },
  )
  cleanups.push(() => s.destroy())
  await s.whenReady()
  const el = host()
  el.style.height = '600px'
  const v = createViewer(el, { session: s, routing: 'none' })
  cleanups.push(() => v.destroy())
  await until(() => !!el.querySelector('.av-outline .av-o-entry'))
  v.navigate({ entry: 'POST /pets', mode: 'diff' })
  // every line arrived: the position counts the stops
  await until(() => /\/ [1-9]/.test(el.querySelector('.av-entry-head .av-cb-pos')?.textContent ?? ''))
  // the list starts closed: its badge opens it
  el.querySelector<HTMLElement>('.av-entry-head .av-cb-exp')!.click()
  await until(() => el.querySelectorAll('.av-entry-head .av-group').length > 0)
  const bar = el.querySelector<HTMLElement>('.av-entry-head')!
  const stops = Number(/\/ (\d+)/.exec(bar.querySelector('.av-cb-pos')!.textContent!)![1])
  const listed = Number(bar.querySelector('.av-cb-n')!.textContent)
  const counted = [...bar.querySelectorAll('.av-cb-cnt')].reduce((n, x) => n + Number(x.textContent), 0)
  const rows = [...bar.querySelectorAll<HTMLElement>('.av-group')].map((x) => x.textContent ?? '')
  return { s, v, el, stops, listed, counted, rows }
}

describe('the changes bar counts the change stops', () => {
  it('a changed $ref schema under an added body: one change, listed and counted once, as the lines step', async () => {
    const { s, stops, listed, counted, rows } = await open(false)
    expect(rows).toEqual(['[Added] Request Body'])
    expect(listed).toBe(stops)
    expect(counted).toBe(stops)
    expect(stops).toBe(1)
    const sum = s.info!.summary!.entries.get('POST /pets')!
    expect(sum.changes.length).toBe(1)
    // the schema keeps its own changes
    expect(s.info!.summary!.entries.get('schema Pet')!.changes.length).toBe(3)
  })

  it('the same schema through a reference both sides have: its changes stay listed, each reveals its line', async () => {
    const { s, v, stops, listed, counted, rows } = await open(true)
    expect(rows.some((r) => r.includes('Request Body'))).toBe(true)
    expect(rows.filter((r) => /`id`|`name`|`tag`/.test(r))).toHaveLength(3)
    expect(listed).toBe(4)
    expect(listed).toBe(stops)
    expect(counted).toBe(stops)
    for (const g of (await s.changes(['POST /pets'])).get('POST /pets')!) expect(await v.revealChange('POST /pets', g)).toBe(true)
  })
})
