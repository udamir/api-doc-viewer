// A controller on its own (src/dom/controller.ts), with no component connected: where a load starts (the options, then
// what was open, `start`), navigate and its events, the change list fetched from the session, filters / layout /
// show-unchanged / theme and their events, reloads and the session's end, and destroy. The components on a controller
// are in controller.test.ts.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { type Controller, type ControllerEvents, createController } from '../../../src/dom/controller'
import { createSession, type Session } from '../../../src/session/session'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** `GET /pets`: `id` integer → string (breaking), `tag` added; `GET /stores` in v1 only */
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
                schema: {
                  type: 'object',
                  properties: { id: { type: v2 ? 'string' : 'integer' }, ...(v2 ? { tag: { type: 'string' } } : {}) },
                },
              },
            },
          },
        },
      },
    },
    ...(v2 ? {} : { '/stores': { get: { summary: 'List stores', responses: { '200': { description: 'ok' } } } } }),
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

function on(ctl: Controller) {
  cleanups.push(() => ctl.destroy())
  return ctl
}

/** every event of a controller, in order */
function record(ctl: Controller) {
  const seen: [string, unknown][] = []
  const names: (keyof ControllerEvents)[] = [
    'load',
    'unload',
    'navigate',
    'filters',
    'layout',
    'showUnchanged',
    'theme',
    'changes',
    'position',
  ]
  for (const n of names) ctl.on(n, (e) => seen.push([n, e]))
  return seen
}

describe('where a load starts', () => {
  it('a comparison: diff mode, the entry of the options; an entry the document does not have is none', async () => {
    const s = await sessionOf()
    expect(on(createController(s, { entry: 'GET /pets' })).state()).toMatchObject({
      mode: 'diff',
      entry: 'GET /pets',
      view: 'side-by-side',
      layout: 'side-by-side',
      showUnchanged: false,
      change: undefined,
      responses: undefined,
    })
    expect(on(createController(s, { entry: 'GET /nowhere' })).state().entry).toBeUndefined()
    expect(on(createController(s, { mode: 'before', layout: 'inline' })).state()).toMatchObject({ mode: 'before', view: 'docs' })
  })

  it("one document: 'after' and documentation, whatever mode is asked; navigate cannot switch it to diff", async () => {
    const ctl = on(createController(await sessionOf(false), { mode: 'diff', entry: 'GET /pets' }))
    expect(ctl.state()).toMatchObject({ mode: 'after', view: 'docs', entry: 'GET /pets' })
    ctl.navigate({ mode: 'diff' })
    expect(ctl.state().mode).toBe('after')
  })

  it('a reload keeps the entry open when the new document has it, else none; `start` decides when given', async () => {
    const s = await sessionOf()
    const ctl = on(createController(s, { entry: 'GET /pets' }))
    const seen = record(ctl)
    await s.load({ before: { document: doc(false) }, after: { document: doc(true) } })
    expect(ctl.state().entry).toBe('GET /pets')
    expect(seen.filter(([n]) => n === 'load')).toHaveLength(1)
    ctl.navigate({ entry: 'GET /stores', mode: 'before' })
    await s.load({ document: doc(true) })
    // one document: 'after', where GET /stores is not
    expect(ctl.state()).toMatchObject({ mode: 'after', entry: undefined })
    const started = on(createController(s, { start: () => ({ entry: 'GET /pets' }) }))
    await s.load({ document: doc(true) })
    expect(started.state().entry).toBe('GET /pets')
  })
})

describe('navigate', () => {
  it('says where it went from; what is not given stays; entry undefined closes it', async () => {
    const ctl = on(createController(await sessionOf()))
    const seen = record(ctl)
    const states: string[] = []
    ctl.on('state', (s) => states.push(`${s.mode}:${s.entry ?? '-'}`))
    ctl.navigate({ entry: 'GET /pets' })
    ctl.navigate({ mode: 'after' })
    ctl.navigate({ entry: undefined })
    expect(seen.filter(([n]) => n === 'navigate').map(([, e]) => e)).toEqual([
      { entry: 'GET /pets', mode: 'diff', previous: { entry: undefined, mode: 'diff' } },
      { entry: 'GET /pets', mode: 'after', previous: { entry: 'GET /pets', mode: 'diff' } },
      { entry: undefined, mode: 'after', previous: { entry: 'GET /pets', mode: 'after' } },
    ])
    expect(states).toEqual(['diff:GET /pets', 'after:GET /pets', 'after:-'])
  })

  it("no lines connected: the open entry's change list comes from the session; no position, no previous / next", async () => {
    const ctl = on(createController(await sessionOf()))
    const lists: ControllerEvents['changes'][] = []
    ctl.on('changes', (e) => lists.push(e))
    ctl.navigate({ entry: 'GET /pets' })
    await until(() => lists.length > 0)
    expect(lists[0]!.entry).toBe('GET /pets')
    expect(lists[0]!.groups.map((g) => g.type)).toEqual(expect.arrayContaining(['breaking', 'non-breaking']))
    expect(ctl.lines).toBeUndefined()
    expect(ctl.state().change).toBeUndefined()
    expect(ctl.nextChange(1)).toBeUndefined()
    expect(ctl.pickResponse('200')).toBe(false)
    // documentation has no change list to fetch
    ctl.navigate({ mode: 'after' })
    ctl.navigate({ entry: 'GET /pets', mode: 'after' })
    await new Promise((r) => setTimeout(r, 30))
    expect(lists).toHaveLength(1)
  })

  it('revealChange: false for one document, an entry the comparison does not have, or no pointer', async () => {
    const docs = on(createController(await sessionOf(false)))
    expect(await docs.revealChange('GET /pets', '/paths/~1pets')).toBe(false)
    const ctl = on(createController(await sessionOf()))
    expect(await ctl.revealChange('GET /nowhere', '/paths')).toBe(false)
    expect(
      await ctl.revealChange('GET /pets', {
        key: 'k',
        type: 'breaking',
        action: 'replace',
        description: '',
        scope: '',
        count: 0,
        path: '',
        pointers: [],
      }),
    ).toBe(false)
    // nothing was opened for them
    expect(ctl.state().entry).toBeUndefined()
  })
})

describe('the shared state', () => {
  it('filters in severity order, and previous / next starts again; layout, show unchanged (only on a change), theme', async () => {
    const ctl = on(createController(await sessionOf(), { theme: 'light' }))
    const seen = record(ctl)
    ctl.setFilters(['annotation', 'breaking'])
    expect(ctl.state().filters).toEqual(['breaking', 'annotation'])
    ctl.setLayout('inline')
    ctl.setShowUnchanged(false)
    ctl.setShowUnchanged(true)
    ctl.setTheme('dark')
    expect(seen).toEqual([
      ['filters', { types: ['breaking', 'annotation'] }],
      ['position', undefined],
      ['layout', { layout: 'inline' }],
      ['showUnchanged', { show: true }],
      ['theme', { theme: 'dark', applied: 'dark', system: false }],
    ])
    expect(ctl.state()).toMatchObject({ layout: 'inline', showUnchanged: true, theme: 'dark', appliedTheme: 'dark' })
    // the layout is the view in diff mode only
    expect(ctl.state().view).toBe('inline')
    ctl.navigate({ mode: 'before' })
    expect(ctl.state().view).toBe('docs')
  })

  it('an unsubscribed listener hears nothing; the session destroyed: unload, no load drawn', async () => {
    const s = await sessionOf()
    const ctl = on(createController(s, { entry: 'GET /pets' }))
    const seen = record(ctl)
    let layouts = 0
    const off = ctl.on('layout', () => layouts++)
    off()
    ctl.setLayout('inline')
    expect(layouts).toBe(0)
    s.destroy()
    expect(seen.map(([n]) => n)).toEqual(['layout', 'unload'])
    expect(ctl.info).toBeUndefined()
    // no load: navigate does nothing
    ctl.navigate({ entry: 'GET /stores' })
    expect(ctl.state().entry).toBe('GET /pets')
  })

  it('destroyed: no more events, the session goes on', async () => {
    const s = await sessionOf()
    const ctl = createController(s)
    const seen = record(ctl)
    ctl.destroy()
    ctl.setLayout('inline')
    await s.load({ document: doc(true) })
    expect(seen).toEqual([])
    expect(s.state).toBe('ready')
  })
})

// T-21 (api-viewer-next#004): the word diff option on the controller
describe('T-21 wordDiff state and event', () => {
  it('t21 off by default; setWordDiff emits wordDiff then state; the same value emits nothing; the option starts it on', async () => {
    const s = await sessionOf()
    const ctl = on(createController(s))
    expect(ctl.state().wordDiff).toBe(false)
    const seen: [string, unknown][] = []
    for (const n of ['wordDiff', 'state', 'layout'] as const)
      ctl.on(n as keyof ControllerEvents, ((e: unknown) => seen.push([n, e])) as never)
    ;(ctl as unknown as { setWordDiff(on: boolean): void }).setWordDiff(true)
    expect(seen.map(([n]) => n)).toEqual(['wordDiff', 'state'])
    expect(seen[0]![1]).toEqual({ on: true })
    expect(ctl.state().wordDiff).toBe(true)
    seen.length = 0
    ;(ctl as unknown as { setWordDiff(on: boolean): void }).setWordDiff(true)
    expect(seen).toEqual([])
    ;(ctl as unknown as { setWordDiff(on: boolean): void }).setWordDiff(false)
    expect(seen.map(([n, e]) => (n === 'wordDiff' ? [n, e] : n))).toEqual([['wordDiff', { on: false }], 'state'])
    expect(ctl.state().wordDiff).toBe(false)
    const started = on(createController(s, { wordDiff: true } as never))
    expect(started.state().wordDiff).toBe(true)
  })
  it('t21 it is independent of the layout and survives a navigation', async () => {
    const ctl = on(createController(await sessionOf(), { entry: 'GET /pets' }))
    ;(ctl as unknown as { setWordDiff(on: boolean): void }).setWordDiff(true)
    ctl.setLayout('inline')
    ctl.navigate({ entry: 'GET /stores' })
    expect(ctl.state()).toMatchObject({ wordDiff: true, layout: 'inline' })
  })
})
