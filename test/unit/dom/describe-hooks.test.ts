// The description renderer reaches every lines view a shell draws (design.md § The seam into the lines, Phase 3.4):
// the viewer's single and stacked panes and its overview head, a workspace's files, the embed's entry and node views,
// and an EntryStack's items and lead. A code span naming a schema becomes a schema link in each.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { createEmbed } from '../../../src/dom/embed'
import { EntryStack } from '../../../src/dom/stack'
import { createViewer } from '../../../src/dom/viewer'
import { localSource } from '../../../src/lines/source'
import { createSession, type Session } from '../../../src/session/session'
import { parseLines } from '../../helpers/dsl'
import { frames, host as stackHost } from '../../helpers/geometry'

const DOC = {
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1', description: 'The API of `Pet`.' },
  paths: {
    '/pets': {
      get: {
        summary: 'List pets',
        description: 'Returns `Pet` items.',
        responses: {
          '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } },
        },
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        description: 'A pet.',
        properties: {
          tag: {
            type: 'object',
            description: 'Its tag, a `Tag`.',
            properties: { name: { type: 'string', description: 'Named after `Pet`.' } },
          },
        },
      },
      Tag: { type: 'object', properties: { name: { type: 'string' } } },
    },
  },
}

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
const idOf = (s: Session, pointer: string) => [...s.outline('after')!.entries.values()].find((e) => e.pointer === pointer)!.id
const schemaLinks = (el: HTMLElement, sel = '') => [...el.querySelectorAll<HTMLAnchorElement>(`${sel} a.lb-sl`)]

describe('describe hooks: every lines view renders descriptions through the shell', () => {
  it('the viewer: the overview head and the single pane', async () => {
    const s = await page({ text: JSON.stringify(DOC) })
    const el = host()
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true })
    cleanups.push(() => v.destroy())
    const pet = idOf(s, '/components/schemas/Pet')
    await until(() => schemaLinks(el, '.av-ov-desc').length > 0)
    expect(schemaLinks(el, '.av-ov-desc')[0]!.getAttribute('data-entry')).toBe(pet)
    v.navigate({ entry: idOf(s, '/paths/~1pets/get') })
    await until(() => schemaLinks(el, '.lb-md').length > 0)
    expect(schemaLinks(el, '.lb-md')[0]!.getAttribute('data-entry')).toBe(pet)
  })

  it('the viewer: the stacked pane of a workspace, for the entry file', async () => {
    const s = await page({ files: [{ id: 'pets.yaml', source: { text: JSON.stringify(DOC) } }] })
    const el = host()
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true, pane: 'stacked', expand: 'all' })
    cleanups.push(() => v.destroy())
    await until(() => schemaLinks(el, '.av-stk .lb-md').length > 0)
    const entries = new Set(schemaLinks(el, '.av-stk .lb-md').map((a) => a.getAttribute('data-entry')))
    expect(entries).toContain(idOf(s, '/components/schemas/Pet'))
    // the stack's items are the file's entries: their short names resolve in that file, as entry keys
    for (const id of entries) expect(id!.startsWith('pets.yaml:')).toBe(true)
  })

  it("the embed: an entry's lines and a node's lines", async () => {
    const s = await page({ text: JSON.stringify(DOC) })
    const tag = idOf(s, '/components/schemas/Tag')
    const pet = idOf(s, '/components/schemas/Pet')
    const a = host()
    const e1 = createEmbed(a, { session: s, pointer: '#/paths/~1pets/get' })
    cleanups.push(() => e1.destroy())
    await until(() => schemaLinks(a).length > 0)
    expect(schemaLinks(a)[0]!.getAttribute('data-entry')).toBe(pet)
    const b = host()
    const e2 = createEmbed(b, { session: s, pointer: '#/components/schemas/Pet/properties/tag' })
    cleanups.push(() => e2.destroy())
    await until(() => schemaLinks(b).length > 0)
    expect(schemaLinks(b).map((x) => x.getAttribute('data-entry'))).toContain(tag)
  })

  it("an EntryStack: each item's view gets its entry's renderer, the lead gets the lead entry's", async () => {
    const sc = stackHost()
    const asked: string[] = []
    const lead: EntryRef = { id: 'file:a.proto', kind: 'file', title: 'a.proto', pointer: '', file: 'a.proto' }
    const item: EntryRef = { id: 'a.proto:messages:M', kind: 'messages', title: 'M', pointer: '/components/messages/M', file: 'a.proto' }
    const desc = (q: string) => parseLines(['=_0 n:Thing', `=_1 n:id | q:${q}`].join('\n'))
    const stack = new EntryStack(sc, {
      items: [{ e: item, open: true }],
      load: async () => desc('item text'),
      lines: () => ({ view: 'docs' }),
      lead: localSource(desc('lead text')),
      leadEntry: lead,
      describe: (e) => {
        asked.push(e.id)
        return (t) => `<i>${e.id}: ${t}</i>`
      },
    })
    cleanups.push(() => stack.destroy())
    await until(() => sc.querySelectorAll('.lb-md i').length >= 2)
    await frames()
    const shown = [...sc.querySelectorAll('.lb-md i')].map((x) => x.textContent)
    expect(shown).toContain('file:a.proto: lead text')
    expect(shown).toContain('a.proto:messages:M: item text')
    expect(asked).toContain(lead.id)
    expect(asked).toContain(item.id)
  })
})
