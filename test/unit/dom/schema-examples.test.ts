// `schemaExamples` in the shells (design 002 D-02, D-18): the option reaches the entry sources of the viewer and the
// embed, the controller's locate and the examples block; the setters reopen what is shown, the attribute is applied in
// place. A schema entry then has one generated `Example` item; off, `No examples.` again.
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
const flagged = (posted: (t?: never) => { type: string; schemaExamples?: true }[], type: 'lines' | 'examples' | 'locate') =>
  (posted as unknown as (t: string) => { type: string; schemaExamples?: true }[])(type).filter((r) => r.schemaExamples === true)
const generated = (el: ParentNode) => [...el.querySelectorAll('.lb-ex-i')].filter((i) => i.textContent!.includes('generated'))
const none = (el: ParentNode) => el.querySelector('.lb-ex-none')?.textContent === 'No examples.'
const col = (el: ParentNode) => el.querySelector('.av-expane')!

describe('the viewer', () => {
  it('T-40 single: setSchemaExamples(true) shows one generated Example, JSON | YAML switches it, (false) goes back; one new lines request; same shell', async () => {
    const { session, posted } = await recorded()
    const el = host()
    const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    v.navigate({ entry: 'schema Order' })
    await until(() => none(col(el)))
    const root = el.firstElementChild
    const before = posted('lines').length
    v.setSchemaExamples(true)
    await until(() => generated(col(el)).length === 1)
    expect(col(el).querySelectorAll('.lb-ex-i')).toHaveLength(1)
    expect(col(el).textContent).toContain('Example')
    expect(posted('lines').length).toBe(before + 1)
    expect(flagged(posted as never, 'lines')).toHaveLength(1)
    expect(el.firstElementChild).toBe(root)
    // JSON | YAML
    const code = () => col(el).querySelector('.lb-xd')!.textContent!
    expect(code()).toContain('"id"')
    col(el).querySelector<HTMLElement>('[data-fmt="yaml"]')!.click()
    expect(code()).not.toContain('"id"')
    col(el).querySelector<HTMLElement>('[data-fmt="json"]')!.click()
    v.setSchemaExamples(false)
    await until(() => none(col(el)))
    expect(el.firstElementChild).toBe(root)
  })

  it('T-40 single: toggled live again and again, the entry is drawn once (the earlier lines view goes)', async () => {
    const { session } = await recorded()
    const el = host()
    const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    v.navigate({ entry: 'schema Order' })
    await until(() => none(col(el)))
    const views = () => el.querySelector('.av-lines-in')!.children.length
    expect(views()).toBe(1)
    for (const on of [true, false, true, false]) {
      v.setSchemaExamples(on)
      await until(() => (on ? generated(col(el)).length === 1 : none(col(el))))
      expect(views()).toBe(1)
    }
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

  it('T-40 the option on from the start: the entry sources, the examples and the controller’s locate carry the flag; off, none does', async () => {
    for (const on of [true, false]) {
      const { session, posted } = await recorded()
      const el = host()
      const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true, schemaExamples: on })
      cleanups.push(() => v.destroy())
      await new Promise<void>((r) => v.on('ready', () => r()))
      v.navigate({ entry: 'schema Order' })
      await until(() => (on ? generated(col(el)).length === 1 : none(col(el))))
      await v.controller.reveal('schema Order', '/components/schemas/Order/properties/id')
      for (const t of ['lines', 'locate'] as const) {
        const sent = posted(t as never) as { schemaExamples?: true }[]
        expect(sent.length, t).toBeGreaterThan(0)
        expect(
          sent.every((r) => (r.schemaExamples === true) === on),
          t,
        ).toBe(true)
      }
    }
  })

  it('T-40 stacked: the column of the open schema follows the setter', async () => {
    const { session, posted } = await recorded(MINI)
    const el = host()
    const v = createViewer(el, { session, routing: 'none', examples: 'panel', showSchemas: true, pane: 'stacked', expand: 'all' })
    cleanups.push(() => v.destroy())
    await new Promise<void>((r) => v.on('ready', () => r()))
    await until(() => !!el.querySelector('.av-stk-i[data-id="schema Order"]'))
    const root = el.firstElementChild
    v.setSchemaExamples(true)
    const colOf = () => el.querySelector('.av-stk-ex[data-id="schema Order"]')
    await until(() => !!colOf() && generated(colOf()!).length === 1)
    expect(flagged(posted as never, 'lines').length).toBeGreaterThan(0)
    expect(el.firstElementChild).toBe(root)
    v.setSchemaExamples(false)
    await until(() => !colOf() || none(colOf()!))
  })
})

describe('the embed', () => {
  it('T-40 on a schema: the setter reopens its lines with the flag; the shell stays', async () => {
    const { session, posted } = await recorded()
    const el = host()
    const e = createEmbed(el, { session, pointer: '#/components/schemas/Order', examples: 'panel' })
    cleanups.push(() => e.destroy())
    await until(() => !!el.querySelector('.av-expane') && none(col(el)))
    const root = el.firstElementChild
    e.setSchemaExamples(true)
    await until(() => generated(col(el)).length === 1)
    expect(flagged(posted as never, 'lines')).toHaveLength(1)
    expect(el.firstElementChild).toBe(root)
    e.setSchemaExamples(false)
    await until(() => none(col(el)))
  })
})

describe('the element', () => {
  it('T-40 schema-examples added and removed behaves like the setter, in place', async () => {
    defineApiViewer()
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
      return !!el.querySelector('.av-expane') && none(col(el))
    })
    const root = el.firstElementChild
    el.setAttribute('schema-examples', '')
    await until(() => generated(col(el)).length === 1)
    expect(el.firstElementChild).toBe(root)
    el.removeAttribute('schema-examples')
    await until(() => none(col(el)))
    expect(el.firstElementChild).toBe(root)
  })
})

describe('the examples block', () => {
  it('T-40 createExamples with the option off, then block.setSchemaExamples(true): one examples request with the flag', async () => {
    const { session, posted } = await recorded()
    const el = host()
    const b = createExamples(el, { session, schemaExamples: false })
    cleanups.push(() => b.destroy())
    await b.show('schema Order', 'after')
    expect(b.root.querySelectorAll('.lb-ex-i')).toHaveLength(0)
    expect(flagged(posted as never, 'examples')).toHaveLength(0)
    const asked = posted('examples').length
    b.setSchemaExamples(true)
    await until(() => generated(b.root).length === 1)
    expect(posted('examples').length).toBe(asked + 1)
    expect(flagged(posted as never, 'examples')).toHaveLength(1)
    b.setSchemaExamples(false)
    await until(() => none(b.root))
  })
})
