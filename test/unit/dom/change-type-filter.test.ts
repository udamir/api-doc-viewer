// The change-type filters (the changes bar's counters, the sidebar's severity filter, `setFilters`: one state) filter
// the entry's lines too: a changed line of a type filtered out leaves the lines with its own lines, unless one of them
// has a change of a type kept (then it stays, and only its filtered lines go); unchanged lines stay. The change list,
// the counters, previous / next and its `k / N` follow.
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

/** a response: `id` breaking (integer to string), `tag` added (non-breaking), `owner` described (annotation) with a field added inside (non-breaking), `name` unchanged */
const doc = (v2: boolean) => ({
  openapi: '3.1.0',
  info: { title: 'Pets', version: v2 ? '2' : '1' },
  paths: {
    '/pets': {
      get: {
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': {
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
        },
      },
    },
  },
})

/** `id` breaking; `meta` unchanged, its only field added (non-breaking) */
const metaDoc = (v2: boolean) => {
  const d = doc(v2)
  const props = d.paths['/pets'].get.responses['200'].content['application/json'].schema.properties as Record<string, unknown>
  props.meta = { type: 'object', properties: { ...(v2 ? { extra: { type: 'string' } } : {}) } }
  return d
}

async function open(of: (v2: boolean) => object = doc) {
  const s: Session = createSession({ before: { document: of(false) }, after: { document: of(true) } }, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  const el = host()
  el.style.height = '600px'
  const v = createViewer(el, { session: s, routing: 'none', hideUnchanged: false })
  cleanups.push(() => v.destroy())
  await until(() => !!el.querySelector('.av-outline .av-o-entry'))
  v.navigate({ entry: 'GET /pets', mode: 'diff' })
  await until(() => /\/ [1-9]/.test(el.querySelector('.av-entry-head .av-cb-pos')?.textContent ?? ''))
  return { el, v }
}
const names = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.av-lines .lb-pane > [data-k] .lb-tk-n')]
    .map((x) => x.textContent ?? '')
    .filter((x, i, a) => a.indexOf(x) === i)
const pos = (el: HTMLElement) => el.querySelector('.av-entry-head .av-cb-pos')!.textContent
const rows = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.av-entry-head .av-group')].map((x) => x.textContent ?? '')
const pressed = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.av-entry-head .av-cb-cnt')].map((x) => `${x.dataset.type}:${x.getAttribute('aria-pressed')}`)

describe('the change-type filters filter the lines', () => {
  it('a counter keeps its type only: the other lines go, the unchanged stay, a parent with a change kept stays', async () => {
    const { el, v } = await open()
    expect(names(el)).toEqual(expect.arrayContaining(['id', 'name', 'tag', 'owner', 'first', 'last']))
    const all = Number(/\/ (\d+)/.exec(pos(el)!)![1])
    expect(all).toBe(4)
    // non-breaking only, from the bar's counter
    el.querySelector<HTMLElement>('.av-entry-head .av-cb-cnt[data-type="non-breaking"]')!.click()
    await until(() => !names(el).includes('id'))
    // `id` (breaking) left; `owner` (annotation) stays for `last` inside it; unchanged lines stay
    expect(names(el)).toEqual(expect.arrayContaining(['name', 'tag', 'owner', 'first', 'last']))
    expect(v.state().filters).toEqual(['non-breaking'])
    expect(pressed(el).filter((x) => x.endsWith(':true'))).toEqual(['non-breaking:true'])
    expect(rows(el).every((r) => !/`id`|annotation/.test(r))).toBe(true)
    // previous / next: the two non-breaking changes (`tag`, `last`); `owner`'s own change is no stop
    expect(pos(el)).toBe('– / 2')
    v.nextChange(1)
    expect(pos(el)).toBe('1 / 2')
    v.nextChange(1)
    expect(pos(el)).toBe('2 / 2')
    // annotation only: `owner` stays for its own change, its filtered field goes
    v.setFilters(['annotation'])
    await until(() => !names(el).includes('last'))
    expect(names(el)).toEqual(expect.arrayContaining(['name', 'owner', 'first']))
    expect(names(el)).not.toContain('tag')
    expect(pos(el)).toBe('– / 1')
    // every type again
    v.setFilters(['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'])
    await until(() => names(el).includes('id') && names(el).includes('last'))
    expect(pos(el)).toBe(`– / ${all}`)
  })

  it('an unchanged container whose lines were all filtered out leaves with them', async () => {
    const { el, v } = await open(metaDoc)
    expect(names(el)).toEqual(expect.arrayContaining(['meta', 'extra']))
    v.setFilters(['breaking'])
    await until(() => !names(el).includes('extra'))
    expect(names(el)).not.toContain('meta')
    // unchanged lines with nothing filtered under them stay
    expect(names(el)).toEqual(expect.arrayContaining(['id', 'name']))
    v.setFilters(['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'])
    await until(() => names(el).includes('meta') && names(el).includes('extra'))
  })
})
