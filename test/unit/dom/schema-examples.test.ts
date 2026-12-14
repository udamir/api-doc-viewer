// Schema examples in the shells (design 002 D-18; always on since the owner dropped the option): a schema entry has one
// generated `Example` item in the viewer (single and stacked), the embed, the element and the examples block; there
// is no option, setter, attribute or request flag for it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEmbed } from '../../../src/dom/embed'
import type { ApiViewerElement } from '../../../src/dom/element'
import { defineApiViewer } from '../../../src/dom/element'
import { createExamples } from '../../../src/dom/examples'
import { createViewer } from '../../../src/dom/viewer'
import type { Session } from '../../../src/session/session'
import { recordedSession } from '../../helpers/fake-worker'

const OPS = readFileSync(join(import.meta.dirname, '../fixtures/usage/ops.yaml'), 'utf8')
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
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
const recorded = async (text = OPS) => {
  const r = recordedSession({ text, name: 'ops.yaml' })
  cleanups.push(() => r.session.destroy())
  await r.session.whenReady()
  return r
}
const generated = (el: ParentNode) => [...el.querySelectorAll('.lb-ex-i')].filter((i) => i.textContent!.includes('generated'))
const col = (el: ParentNode) => el.querySelector('.av-expane')!
/** no request carries the dropped flag */
const unflagged = (posted: (t?: never) => unknown[]) =>
  (['lines', 'examples', 'locate'] as const).every((t) =>
    (posted as unknown as (t: string) => Record<string, unknown>[])(t).every((r) => !('schemaExamples' in r)),
  )

describe('the viewer', () => {
  it('T-40 single: a schema shows one generated Example, JSON | YAML switches it; no option, no setter, no flag', async () => {
    const { session, posted } = await recorded()
    const el = host()
    const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    expect('setSchemaExamples' in v).toBe(false)
    v.navigate({ entry: 'schema Order' })
    await until(() => generated(col(el)).length === 1)
    expect(col(el).querySelectorAll('.lb-ex-i')).toHaveLength(1)
    expect(col(el).textContent).toContain('Example')
    const code = () => col(el).querySelector('.lb-xd')!.textContent!
    expect(code()).toContain('"id"')
    col(el).querySelector<HTMLElement>('[data-fmt="yaml"]')!.click()
    expect(code()).not.toContain('"id"')
    col(el).querySelector<HTMLElement>('[data-fmt="json"]')!.click()
    // the controller's locate finds a line in the same lines
    await v.controller.reveal('schema Order', '/components/schemas/Order/properties/id')
    expect(posted('locate' as never).length).toBeGreaterThan(0)
    expect(unflagged(posted as never)).toBe(true)
  })

  it('T-40 single, a document entry: Show schemas toggled live draws its stack once', async () => {
    const { session } = await recorded(MINI)
    const el = host()
    const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    v.navigate({ entry: 'document' })
    const stacks = () => el.querySelector('.av-lines-in')!.querySelectorAll('.av-stk-i[data-id="schema Order"]').length
    await until(() => stacks() === 1)
    const n = el.querySelector('.av-lines-in')!.children.length
    for (const show of [false, true, false, true]) {
      v.setShowSchemas(show)
      await until(() => stacks() === (show ? 1 : 0))
      await new Promise((r) => setTimeout(r, 50))
      expect(el.querySelector('.av-lines-in')!.children.length).toBe(n)
    }
    expect(stacks()).toBe(1)
  })

  it('T-40 stacked: the column of the open schema shows its generated example', async () => {
    const { session, posted } = await recorded(MINI)
    const el = host()
    const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true, pane: 'stacked', expand: 'all' })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    const colOf = () => el.querySelector('.av-stk-ex[data-id="schema Order"]')
    await until(() => !!colOf() && generated(colOf()!).length === 1)
    expect(unflagged(posted as never)).toBe(true)
  })
})

describe('the embed', () => {
  it('T-40 on a schema: its generated example; no setter', async () => {
    const { session } = await recorded()
    const el = host()
    const e = createEmbed(el, { session, pointer: '#/components/schemas/Order', examples: 'panel' })
    cleanups.push(() => e.destroy())
    expect('setSchemaExamples' in e).toBe(false)
    await until(() => !!el.querySelector('.av-expane') && generated(col(el)).length === 1)
  })
})

describe('the element', () => {
  it('T-40 a schema shows its generated example; schema-examples is not an attribute of the element', async () => {
    defineApiViewer()
    const ctor = customElements.get('api-viewer') as unknown as { observedAttributes: string[] }
    expect(ctor.observedAttributes).not.toContain('schema-examples')
    const { session } = await recorded()
    const el = document.createElement('api-viewer') as ApiViewerElement & { session?: Session }
    el.setAttribute('examples', 'panel')
    el.setAttribute('show-schemas', '')
    el.session = session
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => !!el.querySelector('.av-expane'))
    const viewer = (el as unknown as { viewer: { navigate(t: { entry: string }): void } }).viewer
    await until(() => {
      viewer.navigate({ entry: 'schema Order' })
      return !!el.querySelector('.av-expane') && generated(col(el)).length === 1
    })
  })
})

describe('the examples block', () => {
  it('T-40 createExamples on a schema: one generated example; no setter', async () => {
    const { session, posted } = await recorded()
    const el = host()
    const b = createExamples(el, { session })
    cleanups.push(() => b.destroy())
    expect('setSchemaExamples' in b).toBe(false)
    await b.show('schema Order', 'after')
    expect(generated(b.root)).toHaveLength(1)
    expect(unflagged(posted as never)).toBe(true)
  })
})
