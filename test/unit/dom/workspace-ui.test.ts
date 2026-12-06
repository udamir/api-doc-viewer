// A workspace in the components: the sidebar's file level (file rows, their marks, Changed only, search across files,
// a file's row opening its overview), the stack's file bands, the overview's files table, the hash with the file.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { MULTI_AFTER, MULTI_BEFORE, MULTI_PAIRS } from '../../../docs/.vitepress/examples/multi-example'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createEmbed } from '../../../src/dom/embed'
import type { ApiViewerElement } from '../../../src/dom/element'
import { defineApiViewer } from '../../../src/dom/element'
import { createSidebar } from '../../../src/dom/sidebar'
import { buildWorkspaceTree, filterTree, flatten } from '../../../src/dom/sidebar-tree'
import { createViewer } from '../../../src/dom/viewer'
import { stackItems } from '../../../src/dom/viewer/entry-pane'
import { readRoute, writeRoute } from '../../../src/dom/viewer/routing'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  history.replaceState(null, '', '#')
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}
const session = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const docs = () => session({ files: MULTI_AFTER() })
const compared = () => session({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS, labels: ['v1', 'v2'] })
const treeOf = (s: Session, mode: 'diff' | 'after') =>
  buildWorkspaceTree({
    files: s.info!.files!,
    outlineOf: (id) => s.outline(mode, id),
    summaries: mode === 'diff' ? s.info!.summary!.entries : undefined,
  })

describe('sidebar: the file level', () => {
  it('a folder per file, the file tree inside, libraries last; groupings of every format present', async () => {
    const s = await docs()
    const t = treeOf(s, 'after')
    expect(t.roots.map((f) => [f.id, f.label, f.file?.badge])).toEqual([
      ['F:petstore', 'petstore.yaml', 'OAS'],
      ['F:events', 'events.yaml', 'ASYNC'],
      ['F:billing', 'billing.yaml', 'OAS'],
      ['F:shop', 'shop.proto', 'PROTO'],
      ['F:common', 'common.yaml', 'LIB'],
    ])
    expect(t.groupings.map((g) => g.id)).toEqual(['tag', 'path', 'kind', 'channel', 'service', 'flat'])
    expect(t.roots[0]!.folders.map((f) => f.id)).toEqual(['F:petstore/g:tag:pets'])
    expect(t.roots[0]!.file?.overview?.id).toBe('petstore:document')
    // search: a file's name narrows to its entries
    const f = filterTree(t, 'billing list', undefined)
    expect(f.roots.map((n) => n.f.id)).toEqual(['F:billing'])
    expect(
      flatten(f, new Map(), true)
        .filter((r) => r.k === 'leaf')
        .map((r) => (r.k === 'leaf' ? r.l.id : '')),
    ).toEqual(['billing:GET /invoices'])
  })

  it('a comparison: Changed only hides an unchanged file; marks per file', async () => {
    const s = await compared()
    const t = treeOf(s, 'diff')
    const f = filterTree(t, '', { changedOnly: true, statuses: [], severities: [] })
    expect(f.roots.map((n) => n.f.id)).toEqual(['F:petstore', 'F:events', 'F:billing', 'F:orders', 'F:common'])
    const all = filterTree(t, '', { changedOnly: false, statuses: [], severities: [] })
    expect(all.roots.map((n) => n.f.id)).toContain('F:shop')
    expect(all.roots.find((n) => n.f.id === 'F:petstore')?.top).toBe('breaking')
  })

  it('draws file rows: badge, version, status; a click opens the file’s overview, the chevron only toggles', async () => {
    const s = await compared()
    const el = host()
    el.style.height = '700px'
    const sb = createSidebar(el, { session: s })
    cleanups.push(() => sb.destroy())
    const picked: (string | undefined)[] = []
    sb.on('select', (e) => picked.push(e.entry))
    await until(() => el.querySelectorAll('.av-o-file').length > 0)
    const rows = [...el.querySelectorAll<HTMLElement>('.av-o-file')]
    expect(rows.map((r) => r.querySelector('.av-sb-name')!.textContent)).toEqual([
      'petstore.yaml',
      'events.yaml← notify.yaml',
      'billing.yaml',
      'orders.yaml',
      'common.yaml',
    ])
    expect(rows[0]!.querySelector('.av-sb-ver')!.textContent).toBe('1.4.0 → 1.5.0')
    expect(rows[1]!.querySelector('.av-sb-st')!.textContent).toBe('Renamed')
    expect(rows[2]!.querySelector('.av-sb-st')!.textContent).toBe('Added')
    expect(rows[3]!.querySelector('.av-sb-st')!.textContent).toBe('Removed')
    expect(rows[0]!.querySelector('.av-sb-fn')!.textContent).toBe('4')
    expect(el.querySelector<HTMLInputElement>('.av-search')!.placeholder).toMatch(/^Search 6 files · \d+ entries$/)
    rows[0]!.querySelector<HTMLElement>('.av-sb-name')!.click()
    expect(picked).toEqual(['petstore:document'])
    const before = el.querySelectorAll('.av-o-entry').length
    el.querySelector<HTMLElement>('.av-o-file .av-sb-chev')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await until(() => el.querySelectorAll('.av-o-entry').length !== before)
    expect(picked).toEqual(['petstore:document'])
  })

  it('a file that failed has a row with its message', async () => {
    const s = await session({ files: [...MULTI_AFTER(), { id: 'legacy', source: { text: 'openapi: [', name: 'legacy.yaml' } }] })
    const t = treeOf(s, 'after')
    const f = t.roots.find((x) => x.id === 'F:legacy')!
    expect(f.file?.info.state).toBe('error')
    expect(filterTree(t, '', undefined).roots.map((n) => n.f.id)).toContain('F:legacy')
  })

  it('one file: no file level', async () => {
    const e = EXAMPLES.find((x) => x.id === 'openapi')!
    const s = await session({ files: [{ source: (await e.after()) as never, path: 'pets.yaml' }] })
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s })
    cleanups.push(() => sb.destroy())
    await until(() => el.querySelectorAll('.av-o-entry').length > 0)
    expect(el.querySelector('.av-o-file')).toBeNull()
  })
})

describe('stack: file bands', () => {
  it('each file’s entries after a band with its name, format, version and status', async () => {
    const s = await compared()
    const items = stackItems(
      {
        session: s,
        mode: () => 'diff',
        lines: () => ({ view: 'side-by-side' }),
        opened: () => new Set(),
        grouping: () => 'tag',
        onError: () => {},
      },
      s.outline('diff'),
    )
    const bands = items.filter((i) => i.band).map((i) => [i.band!.title, i.band!.badge, i.band!.version ?? '', i.band!.status ?? ''])
    expect(bands).toEqual([
      ['petstore.yaml', 'OAS', '1.4.0 → 1.5.0', 'changed'],
      ['events.yaml', 'ASYNC', '2.0.0 → 2.1.0', 'renamed'],
      ['billing.yaml', 'OAS', '1.0.0', 'added'],
      ['shop.proto', 'PROTO', '', ''],
      ['orders.yaml', 'OAS', '0.9.0', 'removed'],
      ['common.yaml', 'LIB', '', 'changed'],
    ])
    // every entry of a file after its band, in the file's order
    const firstOfEvents = items.findIndex((i) => i.band?.file === 'events')
    expect(items.slice(0, firstOfEvents).every((i) => i.e.file === 'petstore')).toBe(true)
  })
})

describe('viewer', () => {
  it('the overview lists the files; a file opens its overview; the hash names the file', async () => {
    const s = await compared()
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-ovf'))
    const names = [...el.querySelectorAll('.av-ovf .av-ovf-name')].map((x) => x.textContent)
    expect(names).toEqual(['petstore.yaml', 'events.yaml', 'billing.yaml', 'shop.proto', 'orders.yaml', 'common.yaml'])
    expect(v.info()!.files!.length).toBe(6)
    el.querySelector<HTMLElement>('.av-ovf-open')!.click()
    await until(() => v.state().entry === 'petstore:document')
    expect(v.state().file).toBe('petstore')
    expect(readRoute(location.hash)).toMatchObject({ file: 'petstore', entry: 'document', mode: 'diff' })
    v.navigate({ file: 'events', entry: 'op:onPetCreated' })
    expect(v.state().entry).toBe('events:op:onPetCreated')
    v.navigate({ file: 'billing' })
    expect(v.state().entry).toBe('billing:document')
  })

  it('routing: a file and the entry’s id; a renamed file by its earlier id', () => {
    expect(writeRoute('#example=multi', { file: 'petstore', entry: 'GET /pets', mode: 'diff' })).toBe(
      '#example=multi&mode=diff&file=petstore&entry=GET+%2Fpets',
    )
    expect(readRoute('#file=notify&entry=x')).toEqual({ file: 'notify', entry: 'x', mode: undefined })
  })

  it('starts at a hash with a renamed file’s earlier id', async () => {
    history.replaceState(null, '', '#file=notify&entry=op%3AonPetAdopted')
    const s = await compared()
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s })
    cleanups.push(() => v.destroy())
    await until(() => v.state().entry !== undefined)
    expect(v.state().entry).toBe('events:op:onPetAdopted')
  })
})

describe('embed and element', () => {
  it('the embed takes addresses: one file stacked, a pointer in a file; a definition of another file links to it', async () => {
    const s = await compared()
    const el = host()
    el.style.height = '600px'
    const e = createEmbed(el, { session: s, pointer: 'events#', height: 'fill' })
    cleanups.push(() => e.destroy())
    await until(() => el.querySelectorAll('.av-stk-h').length > 0)
    expect(el.querySelector('.av-stk-band')).toBeNull()
    expect(e.resolution).toMatchObject({ kind: 'document', file: 'events' })
    const r = await e.setPointer('common#/components/schemas/Pet')
    expect(r).toMatchObject({ kind: 'entry', entry: 'common:schema Pet', file: 'common' })
    const all = await e.setPointer('#')
    expect(all).toEqual({ kind: 'document', pointer: '' })
    await until(() => el.querySelectorAll('.av-stk-band').length === 6)
  })

  it('<api-viewer src="a b">: several files, one workspace', async () => {
    defineApiViewer()
    const texts = Object.fromEntries(MULTI_AFTER().map((f) => [f.path!, f.source && 'text' in f.source ? f.source.text : '']))
    const real = globalThis.fetch
    globalThis.fetch = (async (u: string | URL) => {
      const name = String(u).split('/').pop()!
      return new Response(texts[name] ?? '', { status: texts[name] ? 200 : 404 })
    }) as typeof fetch
    cleanups.push(() => (globalThis.fetch = real))
    const el = document.createElement('api-viewer') as ApiViewerElement
    el.setAttribute('worker', 'false')
    el.setAttribute('routing', 'none')
    el.setAttribute('src', 'http://x.test/specs/petstore.yaml   http://x.test/specs/common.yaml')
    el.style.height = '600px'
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => el.viewer?.info()?.files?.length === 2)
    expect(el.viewer!.info()!.files!.map((f) => [f.id, f.role])).toEqual([
      ['petstore', 'api'],
      ['common', 'library'],
    ])
  })
})
