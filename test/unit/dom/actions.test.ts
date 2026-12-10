// A host's buttons on each entry: on the title line of the entry's lines, beside a stack's bars, on the embed's
// entry; the function form gets the entry's context (an entry key and an address in a workspace, the mode); the
// `action` event; keys; none when there are none; setActions; the element's av-action.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryActionContext, EntryActionEvent } from '../../../src/dom/actions'
import { createEmbed } from '../../../src/dom/embed'
import { defineApiViewer } from '../../../src/dom/element'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'

const doc = (summary: string) =>
  JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Pets', version: '1' },
    paths: {
      '/pets': { get: { summary, responses: { '200': { description: 'ok' } } } },
      '/pets/{id}': {
        delete: {
          summary: 'Delete',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '204': { description: 'gone' } },
        },
      },
    },
  })
const ACTIONS = [
  { id: 'copy-link', label: 'Copy link', icon: 'link' as const },
  { id: 'copy-md', label: 'Copy Markdown link', icon: 'copy' as const },
]

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const host = () => {
  const el = document.createElement('div')
  el.style.height = '600px'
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
const page = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const entryOf = (s: Session, pointer: string, mode: 'after' | 'diff' = 'after', file?: string) =>
  [...s.outline(mode, file)!.entries.values()].find((e) => e.pointer === pointer)!
const viewerOn = (el: HTMLElement, o: Parameters<typeof createViewer>[1]) => {
  const v = createViewer(el, { routing: 'none', hideSidebar: true, ...o })
  cleanups.push(() => v.destroy())
  return v
}
const titleButtons = (el: HTMLElement) => [...el.querySelectorAll<HTMLButtonElement>('.lb-pane .lb-acts .lb-act')]

describe('entry actions', () => {
  it('the single pane: buttons on the title line; a click is the action event with the entry, its pointer and address', async () => {
    const s = await page({ text: doc('List') })
    const el = host()
    const v = viewerOn(el, { session: s, actions: ACTIONS })
    const got: EntryActionEvent[] = []
    v.on('action', (a) => got.push(a))
    await until(() => !!el.querySelector('.av-ovt'))
    const op = entryOf(s, '/paths/~1pets/get')
    v.navigate({ entry: op.id })
    await until(() => titleButtons(el).length === 2)
    const [link, md] = titleButtons(el)
    expect(link!.getAttribute('aria-label')).toBe('Copy link')
    expect(md!.title).toBe('Copy Markdown link')
    link!.click()
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ id: 'copy-link', mode: 'after', pointer: '/paths/~1pets/get', address: '#/paths/~1pets/get' })
    expect(got[0]!.entry.id).toBe(op.id)
    expect(got[0]!.anchor).toBe(link)
    // keys: Enter on the focused button
    md!.focus()
    md!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(got.map((a) => a.id)).toEqual(['copy-link', 'copy-md'])
  })

  it('no buttons without actions; setActions adds them and takes them away', async () => {
    const s = await page({ text: doc('List') })
    const el = host()
    const v = viewerOn(el, { session: s })
    await until(() => !!el.querySelector('.av-ovt'))
    v.navigate({ entry: entryOf(s, '/paths/~1pets/get').id })
    await until(() => !!el.querySelector('.av-lines .lb-pane > [data-k]'))
    expect(titleButtons(el)).toHaveLength(0)
    v.setActions([ACTIONS[0]!])
    await until(() => titleButtons(el).length === 1)
    v.setActions([])
    await until(() => titleButtons(el).length === 0)
  })

  it('the stacked pane: beside each bar (a press does not open it); the function form names the entry', async () => {
    const s = await page({ text: doc('List') })
    const el = host()
    const seen: EntryActionContext[] = []
    const v = viewerOn(el, {
      session: s,
      pane: 'stacked',
      actions: (c) => {
        seen.push(c)
        return c.pointer.includes('{id}') ? [ACTIONS[0]!] : ACTIONS
      },
    })
    const got: EntryActionEvent[] = []
    v.on('action', (a) => got.push(a))
    await until(() => el.querySelectorAll('.av-stk-acts').length >= 2)
    const bars = [...el.querySelectorAll<HTMLElement>('.av-stk-i')]
    const del = bars.find((b) => b.dataset.id === entryOf(s, '/paths/~1pets~1{id}/delete').id)!
    expect(del.querySelectorAll('.av-stk-acts .lb-act')).toHaveLength(1)
    del.querySelector<HTMLButtonElement>('.av-stk-acts .lb-act')!.click()
    expect(got[0]).toMatchObject({ id: 'copy-link', pointer: '/paths/~1pets~1{id}/delete' })
    expect(del.querySelector('.av-stk-h')!.getAttribute('aria-expanded')).toBe('false')
    expect(seen.some((c) => c.pointer === '/paths/~1pets/get')).toBe(true)
  })

  it('a workspace comparison: an entry key, its file, the address in that file and the mode', async () => {
    const s = await page({
      before: [{ id: 'pets', source: { text: doc('List') } }],
      after: [{ id: 'pets', source: { text: doc('List all') } }],
    })
    const el = host()
    const seen: EntryActionContext[] = []
    const v = viewerOn(el, {
      session: s,
      actions: (c) => {
        seen.push(c)
        return ACTIONS
      },
    })
    await until(() => !!el.querySelector('.av-ovt'))
    const op = entryOf(s, '/paths/~1pets/get', 'diff', 'pets')
    v.navigate({ entry: op.id })
    await until(() => titleButtons(el).length === 2)
    const c = seen.at(-1)!
    expect(c).toMatchObject({ mode: 'diff', pointer: '/paths/~1pets/get', address: 'pets#/paths/~1pets/get' })
    expect(c.entry.id).toBe(op.id)
    expect(c.file?.id).toBe('pets')
    // side by side: the buttons once, in the after column
    expect(el.querySelectorAll('.lb-cb .lb-acts')).toHaveLength(0)
  })

  it("the embed: the entry's title line; a whole document: each bar", async () => {
    const s = await page({ text: doc('List') })
    const el = host()
    const e = createEmbed(el, { session: s, pointer: '#/paths/~1pets/get', actions: ACTIONS })
    cleanups.push(() => e.destroy())
    const got: string[] = []
    e.on('action', (a) => got.push(`${a.id} ${a.address}`))
    await until(() => titleButtons(el).length === 2)
    titleButtons(el)[1]!.click()
    expect(got).toEqual(['copy-md #/paths/~1pets/get'])
    const whole = host()
    const d = createEmbed(whole, { session: s, pointer: '#', actions: [ACTIONS[0]!] })
    cleanups.push(() => d.destroy())
    await until(() => whole.querySelectorAll('.av-stk-acts .lb-act').length >= 2)
  })

  it('the element: the actions property and the av-action event', async () => {
    defineApiViewer()
    const s = await page({ text: doc('List') })
    const el = document.createElement('api-viewer') as HTMLElement & { session?: Session; actions?: unknown }
    el.setAttribute('pointer', '#/paths/~1pets/get')
    el.session = s
    el.actions = ACTIONS
    document.body.append(el)
    cleanups.push(() => el.remove())
    const ids: string[] = []
    el.addEventListener('av-action', (ev) => ids.push((ev as CustomEvent<EntryActionEvent>).detail.id))
    await until(() => titleButtons(el).length === 2)
    titleButtons(el)[0]!.click()
    expect(ids).toEqual(['copy-link'])
  })
})
