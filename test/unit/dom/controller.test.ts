// The controller: a custom shell built from the public components on one controller (`createController`). The sidebar,
// the changes bar, the examples block and the entry view share its state: a pick in the sidebar opens the entry's
// lines, a counter of the bar filters the lines and the sidebar's marks, previous / next is one position whichever
// component steps, the examples follow the response the lines show (and back), and a component destroyed and attached
// again picks the state up.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createChangesBar } from '../../../src/dom/changes-bar'
import { type Controller, createController } from '../../../src/dom/controller'
import { createEntryView } from '../../../src/dom/entry-view'
import { createExamples } from '../../../src/dom/examples'
import { createSidebar } from '../../../src/dom/sidebar'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { frames, host } from '../../helpers/geometry'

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
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))

/** `GET /pets`: `id` breaking (integer to string), `tag` added (non-breaking), `owner` described (annotation) with a field added; two responses with examples. `GET /stores`: a field added. */
const doc = (v2: boolean) => ({
  openapi: '3.1.0',
  info: { title: 'Pets', version: v2 ? '2' : '1' },
  paths: {
    '/pets': {
      get: {
        summary: 'List pets',
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': {
                example: { id: 1, name: 'Rex' },
                schema: {
                  type: 'object',
                  properties: {
                    id: { type: v2 ? 'string' : 'integer' },
                    name: { type: 'string' },
                    ...(v2 ? { tag: { type: 'string' } } : {}),
                    owner: {
                      type: 'object',
                      ...(v2 ? { description: 'Who owns it' } : {}),
                      properties: { first: { type: 'string' }, ...(v2 ? { last: { type: 'string' } } : {}) },
                    },
                  },
                },
              },
            },
          },
          '404': {
            description: 'not found',
            content: {
              'application/json': { example: { error: 'nope' }, schema: { type: 'object', properties: { error: { type: 'string' } } } },
            },
          },
        },
      },
    },
    '/stores': {
      get: {
        summary: 'List stores',
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { city: { type: 'string' }, ...(v2 ? { zip: { type: 'string' } } : {}) } },
              },
            },
          },
        },
      },
    },
  },
})

async function sessionOf(diff = true): Promise<Session> {
  const s = diff
    ? createSession({ before: { document: doc(false) }, after: { document: doc(true) } }, { worker: false })
    : createSession({ document: doc(true) }, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}

/** a host with a height (the entry view fills it) */
function box(): HTMLElement {
  const el = host()
  el.style.height = '600px'
  return el
}

/** the custom shell: sidebar, changes bar, entry view, examples, each in its own host, on one controller */
function shell(ctl: Controller, o: { examples?: boolean } = {}) {
  const sbEl = box()
  const sidebar = createSidebar(sbEl, { controller: ctl })
  const barEl = host()
  const bar = createChangesBar(barEl, { controller: ctl })
  const linesEl = box()
  const lines = createEntryView(linesEl, { controller: ctl, examples: o.examples ? 'external' : 'inline' })
  const exEl = box()
  const examples = createExamples(exEl, { controller: ctl })
  cleanups.push(() => {
    examples.destroy()
    lines.destroy()
    bar.destroy()
    sidebar.destroy()
  })
  return { sbEl, sidebar, barEl, bar, linesEl, lines, exEl, examples }
}

const names = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.lb-pane > [data-k] .lb-tk-n')]
    .map((x) => x.textContent ?? '')
    .filter((x, i, a) => a.indexOf(x) === i)
const pos = (el: HTMLElement) => el.querySelector('.av-cb-pos')?.textContent
const entryRow = (el: HTMLElement, title: string) =>
  [...el.querySelectorAll<HTMLElement>('.av-o-entry')].find((r) => r.querySelector('.av-o-title')?.textContent === title)

describe('a custom shell on a controller', () => {
  it('a pick in the sidebar opens the entry: the lines, the bar and the selection follow', async () => {
    const ctl = createController(await sessionOf())
    cleanups.push(() => ctl.destroy())
    const s = shell(ctl)
    // nothing open: no lines, no bar
    expect(ctl.state().entry).toBeUndefined()
    expect(s.bar.root.hidden).toBe(true)
    await until(() => !!entryRow(s.sbEl, 'List pets'))
    click(entryRow(s.sbEl, 'List pets')!)
    expect(ctl.state()).toMatchObject({ entry: 'GET /pets', mode: 'diff', view: 'side-by-side' })
    await until(() => names(s.linesEl).includes('owner'))
    expect(names(s.linesEl)).toEqual(expect.arrayContaining(['id', 'name', 'tag', 'owner']))
    expect(entryRow(s.sbEl, 'List pets')!.classList.contains('av-o-sel')).toBe(true)
    // the bar: the entry's status, its counters and change list (with the lines)
    expect(s.bar.root.hidden).toBe(false)
    await until(() => /\/ [1-9]/.test(pos(s.barEl) ?? ''))
    // the list starts closed: its badge opens it
    click(s.barEl.querySelector('.av-cb-exp')!)
    await until(() => s.barEl.querySelectorAll('.av-group').length > 0)
    // another entry, from the controller: the sidebar's selection moves, the lines are the other entry's
    ctl.navigate({ entry: 'GET /stores' })
    await until(() => names(s.linesEl).includes('zip'))
    expect(names(s.linesEl)).not.toContain('owner')
    expect(entryRow(s.sbEl, 'List stores')!.classList.contains('av-o-sel')).toBe(true)
    expect(entryRow(s.sbEl, 'List pets')!.classList.contains('av-o-sel')).toBe(false)
    // the layout switch of the bar: the lines inline
    expect(s.linesEl.querySelector('.lb-pane')!.classList.contains('lb-inl')).toBe(false)
    click(s.barEl.querySelector('.av-cb-lay[data-layout="inline"]')!)
    expect(ctl.state().view).toBe('inline')
    await frames()
    expect(s.linesEl.querySelector('.lb-pane')!.classList.contains('lb-inl')).toBe(true)
    expect(s.barEl.querySelector('.av-cb-lay[data-layout="inline"]')!.getAttribute('aria-pressed')).toBe('true')
  })

  it("a counter of the bar filters the lines, the sidebar's severity filter and its marks", async () => {
    const ctl = createController(await sessionOf(), { entry: 'GET /pets' })
    cleanups.push(() => ctl.destroy())
    const s = shell(ctl)
    await until(() => names(s.linesEl).includes('id') && /\/ [1-9]/.test(pos(s.barEl) ?? ''))
    const dot = () => entryRow(s.sbEl, 'List pets')!.querySelector('.av-sb-dot')!.className
    expect(dot()).toContain('av-t-breaking')
    click(s.barEl.querySelector('.av-cb-cnt[data-type="non-breaking"]')!)
    expect(ctl.state().filters).toEqual(['non-breaking'])
    await until(() => !names(s.linesEl).includes('id'))
    expect(names(s.linesEl)).toEqual(expect.arrayContaining(['name', 'tag', 'owner', 'last']))
    // the sidebar: its severity filter is the controller's, the entry's dot the most severe change kept
    expect(s.sidebar.filter.severities).toEqual(['non-breaking'])
    expect(dot()).toContain('av-t-non-breaking')
    // previous / next counts the changes kept
    expect(pos(s.barEl)).toBe('– / 2')
    // the sidebar's filter back to every type: the bar and the lines follow
    s.sidebar.setFilter({ severities: [] })
    expect(ctl.state().filters).toEqual(['non-breaking'])
    ctl.setFilters(['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'])
    await until(() => names(s.linesEl).includes('id'))
    expect(s.sidebar.filter.severities).toEqual([])
    expect(dot()).toContain('av-t-breaking')
    expect(pos(s.barEl)).toBe('– / 4')
  })

  it('previous / next is one position, whichever component steps', async () => {
    const ctl = createController(await sessionOf(), { entry: 'GET /pets' })
    cleanups.push(() => ctl.destroy())
    const s = shell(ctl)
    await until(() => /\/ 4/.test(pos(s.barEl) ?? ''))
    const positions: (number | undefined)[] = []
    ctl.on('position', (p) => positions.push(p?.position))
    // the bar's ↓
    click(s.barEl.querySelector('.av-cb-step[data-dir="1"]')!)
    expect(ctl.state().change).toEqual({ position: 1, total: 4 })
    expect(pos(s.barEl)).toBe('1 / 4')
    // the controller (a host's key, its own button)
    expect(ctl.nextChange(1)).toEqual({ position: 2, total: 4 })
    expect(pos(s.barEl)).toBe('2 / 4')
    // the bar's ↑
    click(s.barEl.querySelector('.av-cb-step[data-dir="-1"]')!)
    expect(pos(s.barEl)).toBe('1 / 4')
    expect(positions).toEqual([1, 2, 1])
    // another entry: it starts again
    ctl.navigate({ entry: 'GET /stores' })
    await until(() => /– \/ [1-9]/.test(pos(s.barEl) ?? '') && names(s.linesEl).includes('zip'))
    expect(ctl.state().change!.position).toBe(0)
  })

  it('the examples follow the response the lines show, and a response picked there is picked in the lines', async () => {
    const ctl = createController(await sessionOf(false), { entry: 'GET /pets' })
    cleanups.push(() => ctl.destroy())
    const s = shell(ctl, { examples: true })
    expect(ctl.state().view).toBe('docs')
    await until(() => !!ctl.state().responses && !!s.exEl.querySelector('.lb-ex-i'))
    expect(ctl.state().responses).toMatchObject({ list: false, selected: '200' })
    expect(s.examples.response).toBe('200')
    // the lines show one response at a time: the block has no selector of its own
    expect(s.exEl.querySelector('[data-act="ex-resp"]')).toBeNull()
    // the lines' switch: 404
    click(s.linesEl.querySelector('.lb-pane [data-act="pick"][data-i="1"]')!)
    await frames()
    expect(ctl.state().responses!.selected).toBe('404')
    expect(s.examples.response).toBe('404')
    // a selector shown anyway (a host's choice): 200 again, picked in the lines
    s.examples.setPicker(true)
    click(s.exEl.querySelector('[data-act="ex-resp"][data-status="200"]')!)
    await frames()
    expect(s.lines.lines!.responses()!.selected).toBe('200')
    expect(ctl.state().responses!.selected).toBe('200')
    // the controller picks too
    expect(ctl.pickResponse('404')).toBe(true)
    await frames()
    expect(s.examples.response).toBe('404')
    expect(ctl.pickResponse('500')).toBe(false)
  })

  it('a component destroyed and attached again picks the state up; the others keep working', async () => {
    const ctl = createController(await sessionOf(), { entry: 'GET /pets' })
    cleanups.push(() => ctl.destroy())
    const s = shell(ctl)
    await until(() => /\/ 4/.test(pos(s.barEl) ?? ''))
    ctl.setFilters(['non-breaking'])
    // the bar and the lines go
    s.bar.destroy()
    s.lines.destroy()
    expect(s.barEl.querySelector('.av-cb')).toBeNull()
    expect(s.linesEl.querySelector('.lb-pane')).toBeNull()
    expect(ctl.lines).toBeUndefined()
    expect(ctl.nextChange(1)).toBeUndefined()
    // while they are gone the reader opens another entry: the change list comes from the session
    ctl.navigate({ entry: 'GET /stores' })
    await until(() => entryRow(s.sbEl, 'List stores')!.classList.contains('av-o-sel'))
    ctl.navigate({ entry: 'GET /pets' })
    // attached again: the current entry, filters and change list
    const bar = createChangesBar(s.barEl, { controller: ctl })
    const lines = createEntryView(s.linesEl, { controller: ctl })
    cleanups.push(() => {
      lines.destroy()
      bar.destroy()
    })
    await until(() => names(s.linesEl).includes('tag') && /\/ 2/.test(pos(s.barEl) ?? ''))
    expect(names(s.linesEl)).not.toContain('id')
    expect(bar.root.querySelector('.av-cb-cnt[data-type="non-breaking"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(ctl.nextChange(1)).toEqual({ position: 1, total: 2 })
    expect(pos(s.barEl)).toBe('1 / 2')
    // the sidebar never left: a pick still opens the entry in the new lines
    click(entryRow(s.sbEl, 'List stores')!)
    await until(() => names(s.linesEl).includes('zip'))
    // a reload: every component starts again on the new document, the entry kept
    await ctl.session.load({ before: { document: doc(false) }, after: { document: doc(true) } })
    expect(ctl.state().entry).toBe('GET /stores')
    await until(() => names(s.linesEl).includes('zip'))
  })

  it('a change revealed: the entry opens at its line', async () => {
    const ctl = createController(await sessionOf())
    cleanups.push(() => ctl.destroy())
    const s = shell(ctl)
    const groups = (await ctl.session.changes(['GET /pets'])).get('GET /pets')!
    const g = groups.find((x) => x.type === 'breaking')!
    expect(await ctl.revealChange('GET /pets', g)).toBe(true)
    expect(ctl.state().entry).toBe('GET /pets')
    expect(s.linesEl.querySelector('.lb-flash')).not.toBeNull()
  })

  it("the viewer's own controller: a component outside the viewer works with it", async () => {
    const session = await sessionOf()
    const el = box()
    const v = createViewer(el, { session, routing: 'none' })
    cleanups.push(() => v.destroy())
    const barEl = host()
    const bar = createChangesBar(barEl, { controller: v.controller })
    cleanups.push(() => bar.destroy())
    await until(() => !!el.querySelector('.av-outline .av-o-entry'))
    v.navigate({ entry: 'GET /pets' })
    expect(v.controller.state().entry).toBe('GET /pets')
    await until(() => /\/ 4/.test(pos(barEl) ?? '') && /\/ 4/.test(el.querySelector('.av-entry-head .av-cb-pos')?.textContent ?? ''))
    // a step in the outside bar moves the viewer's position too
    click(barEl.querySelector('.av-cb-step[data-dir="1"]')!)
    expect(el.querySelector('.av-entry-head .av-cb-pos')!.textContent).toBe('1 / 4')
    expect(v.stats().change).toEqual({ position: 1, total: 4 })
    // a filter in the outside bar is the viewer's
    click(barEl.querySelector('.av-cb-cnt[data-type="breaking"]')!)
    expect(v.state().filters).toEqual(['breaking'])
  })
})
