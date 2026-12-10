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
const treeOf = (
  s: Session,
  mode: 'diff' | 'after',
  o: { grouping?: string; hideSchemas?: boolean } = { grouping: 'tag', hideSchemas: false },
) =>
  buildWorkspaceTree({
    files: s.info!.files!,
    outlineOf: (id) => s.outline(mode, id),
    summaries: mode === 'diff' ? s.info!.summary!.entries : undefined,
    ...o,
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
    // by default: by paths (the first file's format's default; AsyncAPI files by channels), the schemas of OpenAPI and
    // AsyncAPI files hidden (a library of schemas only: no file left), Protobuf messages too
    const d = treeOf(s, 'after', {})
    expect(d.grouping).toBe('path')
    expect(d.schemasHidden).toBe(true)
    expect(d.roots[0]!.folders.map((f) => f.id)).toEqual(['F:petstore/p:/pets'])
    expect(d.roots.find((f) => f.id === 'F:common')).toBeUndefined()
    expect(d.roots.find((f) => f.id === 'F:shop')!.folders.map((f) => f.label)).not.toContain('Messages')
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
    const sb = createSidebar(el, { session: s, showSchemas: true, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    const picked: (string | undefined)[] = []
    sb.on('select', (e) => picked.push(e.entry ?? `file ${e.file}`))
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
    // the entries changed, the document's own (its version) among them
    expect(rows[0]!.querySelector('.av-sb-fn')!.textContent).toBe('5')
    expect(el.querySelector<HTMLInputElement>('.av-search')!.placeholder).toMatch(/^Search 6 files · \d+ entries$/)
    rows[0]!.querySelector<HTMLElement>('.av-sb-name')!.click()
    expect(picked).toEqual(['file petstore'])
    const before = el.querySelectorAll('.av-o-entry').length
    el.querySelector<HTMLElement>('.av-o-file .av-sb-chev')!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await until(() => el.querySelectorAll('.av-o-entry').length !== before)
    expect(picked).toEqual(['file petstore'])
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
    const sb = createSidebar(el, { session: s, showSchemas: true, grouping: 'tag' })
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
        hideSchemas: false,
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
    // schemas hidden (the default for OpenAPI): the library of schemas only has nothing left, no band
    const hidden = stackItems(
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
    expect(hidden.filter((i) => i.band).map((i) => i.band!.title)).toEqual([
      'petstore.yaml',
      'events.yaml',
      'billing.yaml',
      'shop.proto',
      'orders.yaml',
    ])
  })
})

describe('viewer', () => {
  it('the overview lists the files; a file opens its overview; the hash names the file', async () => {
    const s = await compared()
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-ovf'))
    const names = [...el.querySelectorAll('.av-ovf .av-ovf-name')].map((x) => x.textContent)
    expect(names).toEqual(['petstore.yaml', 'events.yaml', 'billing.yaml', 'shop.proto', 'orders.yaml', 'common.yaml'])
    expect(v.info()!.files!.length).toBe(6)
    el.querySelector<HTMLElement>('.av-ovf-open')!.click()
    // the file's overview: no entry open, the file named
    await until(() => v.state().file === 'petstore')
    expect(v.state().entry).toBeUndefined()
    expect(readRoute(location.hash)).toEqual({ file: 'petstore', mode: 'diff' })
    v.navigate({ file: 'events', entry: 'op:onPetCreated' })
    expect(v.state().entry).toBe('events:op:onPetCreated')
    v.navigate({ file: 'billing' })
    expect(v.state()).toMatchObject({ entry: undefined, file: 'billing' })
    // the workspace's overview again
    v.navigate({ entry: undefined })
    expect(v.state().file).toBeUndefined()
    // from the keyboard: a file's row is a Tab stop, Enter opens it
    await until(() => !!el.querySelector('.av-ovf-open[data-file="events"]'))
    const row = el.querySelector<HTMLElement>('.av-ovf-open[data-file="events"]')!
    expect(row.tabIndex).toBe(0)
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await until(() => v.state().file === 'events')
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
    const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag' })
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
    // the library of schemas only is left out (schemas hidden by default)
    await until(() => el.querySelectorAll('.av-stk-band').length === 5)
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

describe('a file’s overview', () => {
  const viewerOf = async (s: Session) => {
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-ovf'))
    return { el, v }
  }
  const head = (el: HTMLElement) => el.querySelector<HTMLElement>('.av-ovt-head')!
  const entryRows = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.av-ovt-entry')].map((r) => [
      'entry',
      r.querySelector('.av-ovt-name')!.getAttribute('data-entry'),
    ])

  it('every format: its title, format, own stats or changes, the entries of that file only', async () => {
    const { el, v } = await viewerOf(await compared())
    const cases: [string, RegExp, RegExp][] = [
      ['petstore', /^OpenAPI/, /Pet store/],
      ['events', /^AsyncAPI/, /./],
      ['billing', /^OpenAPI/, /./],
      ['orders', /^OpenAPI/, /./],
      ['common', /shared definitions/, /./],
    ]
    for (const [file, kicker, title] of cases) {
      v.navigate({ file })
      await until(() => head(el).querySelector('.av-ov-file .av-ovf-name')?.textContent === `${file}.yaml`)
      expect(head(el).querySelector('.av-ov-kicker')!.textContent).toMatch(kicker)
      expect(head(el).querySelector('h1')!.textContent).toMatch(title)
      // no files table: the file's own overview
      expect(head(el).querySelector('.av-ovf')).toBeNull()
      const ids = entryRows(el)
      expect(ids.length).toBeGreaterThan(0)
      expect(ids.every(([, id]) => id!.startsWith(`${file}:`))).toBe(true)
      expect(v.state()).toMatchObject({ entry: undefined, file })
    }
    // the status of a file and its changes per type
    v.navigate({ file: 'events' })
    await until(() => head(el).querySelector('.av-ov-file .av-ovf-name')?.textContent === 'events.yaml')
    expect(head(el).querySelector('.av-ovf-st')!.textContent).toBe('renamed')
    expect(head(el).querySelector('.av-ovf-was')!.textContent).toContain('notify.yaml')
    expect(head(el).querySelectorAll('.av-ov-stat').length).toBeGreaterThan(0)
    v.navigate({ file: 'billing' })
    await until(() => head(el).querySelector('.av-ov-file .av-ovf-name')?.textContent === 'billing.yaml')
    expect(head(el).querySelector('.av-ovf-st')!.textContent).toBe('added')
    // no row for the document's own entry: the head links it when it changed
    v.navigate({ file: 'petstore' })
    await until(() => head(el).querySelector('.av-ov-file .av-ovf-name')?.textContent === 'petstore.yaml')
    expect(entryRows(el).map(([, id]) => id)).not.toContain('petstore:document')
  })

  it('Protobuf: no Files folder; package, syntax and imports in the head; the overview of a .proto in the documentation', async () => {
    const s = await docs()
    const t = treeOf(s, 'after')
    const shop = t.roots.find((f) => f.id === 'F:shop')!
    expect(shop.folders.map((f) => f.label)).toEqual(['Inventory', 'Messages'])
    expect(shop.file!.docs.map((l) => l.id)).toEqual(['shop:file:shop.proto'])
    const { el, v } = await viewerOf(s)
    v.navigate({ file: 'shop' })
    await until(() => !!head(el).querySelector('.av-ov-kv'))
    expect(head(el).querySelector('.av-ov-kicker')!.textContent).toMatch(/^Protocol Buffers/)
    expect(head(el).querySelector('h1')!.textContent).toBe('shop.v1')
    const kv = [...head(el).querySelectorAll('.av-ov-kv dt')].map((d) => `${d.textContent}=${d.nextElementSibling!.textContent}`)
    expect(kv).toEqual(['syntax=proto3', 'package=shop.v1'])
    // its stats, its entries: its rpcs, no row for the file itself (its facts are in the head)
    expect(head(el).querySelectorAll('.av-ov-stat').length).toBeGreaterThan(0)
    expect(entryRows(el).map(([, id]) => id)).not.toContain('shop:file:shop.proto')
    expect(entryRows(el).length).toBeGreaterThan(0)
  })

  it('Protobuf file-level changes: counted on the file, listed in its overview with their values, reachable at their lines', async () => {
    const proto = (v2: boolean) =>
      `syntax = "proto3";\npackage shop.v1;\n${v2 ? 'option go_package = "example.com/shop";\nimport "google/protobuf/empty.proto";\n' : ''}message A { string id = 1; }\n`
    const files = (v2: boolean) => [
      { path: 'a.yaml', source: { text: 'openapi: 3.1.0\ninfo: { title: A, version: "1" }\npaths: {}\n', name: 'a.yaml' } },
      { path: 'shop.proto', source: { proto: { 'shop.proto': proto(v2) } } },
    ]
    const s = await session({ before: files(false), after: files(true), labels: ['1', '2'] })
    const key = 'shop:file:shop.proto'
    const sum = s.info!.summary!.entries.get(key)!
    expect(sum.status).not.toBe('unchanged')
    const shop = s.info!.files!.find((f) => f.id === 'shop')!
    expect(shop.diff!.status).toBe('changed')
    expect(shop.diff!.summary!.totalsDeduped.reduce((a, b) => a + b, 0)).toBeGreaterThan(0)
    // the sidebar: the file stays under Changed only, its count has the file entry
    const t = treeOf(s, 'diff')
    const f = filterTree(t, '', { changedOnly: true, statuses: [], severities: [] })
    const node = f.roots.find((n) => n.f.id === 'F:shop')!
    expect(node.docs!.map((l) => l.id)).toEqual([key])
    expect(node.changed).toBe(true)
    const { el, v } = await viewerOf(s)
    v.navigate({ file: 'shop' })
    await until(() => !!head(el).querySelector('.av-ov-kv .av-ov-ins'))
    const added = [...head(el).querySelectorAll('.av-ov-kv .av-ov-ins')].map((x) => x.textContent)
    expect(added).toEqual(expect.arrayContaining(['google/protobuf/empty.proto', 'example.com/shop']))
    // the changes per type; no row for the file entry: the head links it with its changes
    expect(head(el).querySelectorAll('.av-ov-stat').length).toBeGreaterThan(0)
    expect(entryRows(el).map(([, id]) => id)).not.toContain(key)
    const link = head(el).querySelector<HTMLElement>(`.av-ov-docopen[data-entry="${key}"]`)!
    expect(link.nextElementSibling!.textContent).toMatch(/^\d+ changes?$/)
    // open: its lines, where previous / next steps through its changes
    link.click()
    await until(() => v.state().entry === key)
    await until(() => (v.controller.state().change?.total ?? 0) > 0)
    expect(v.controller.state().change!.total).toBeGreaterThan(0)
  })

  it('the hash: #file= opens the file’s overview; back and forward; the workspace’s overview drops it', async () => {
    history.replaceState(null, '', '#file=common&mode=diff')
    const s = await compared()
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag' })
    cleanups.push(() => v.destroy())
    await until(() => head(el)?.querySelector('.av-ov-file .av-ovf-name')?.textContent === 'common.yaml')
    expect(v.state()).toMatchObject({ entry: undefined, file: 'common' })
    // the sidebar: the file's row selected, not the Overview row
    expect(el.querySelector('.av-o-file.av-o-sel .av-sb-name')!.textContent).toBe('common.yaml')
    expect(el.querySelector('.av-o-ovw.av-o-sel')).toBeNull()
    const first = location.hash
    v.navigate({ file: 'petstore' })
    const second = location.hash
    expect(readRoute(second)).toEqual({ file: 'petstore', mode: 'diff' })
    // the browser restores an address and tells the page (back, forward)
    history.replaceState(null, '', first)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(v.state()).toMatchObject({ entry: undefined, file: 'common' })
    history.replaceState(null, '', second)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(v.state().file).toBe('petstore')
    v.navigate({ entry: undefined })
    expect(readRoute(location.hash)).toEqual({ mode: 'diff' })
    expect(v.state().file).toBeUndefined()
    // a file's row in the sidebar opens its overview (Enter too: the row is picked as by a click)
    el.querySelectorAll<HTMLElement>('.av-o-file .av-sb-name')[1]!.click()
    await until(() => v.state().file === 'events')
    expect(v.state().entry).toBeUndefined()
  })
})

describe('a file set: each file under the name the host gives, else its full path', () => {
  const orders = (version: string, op: string) =>
    JSON.stringify({
      openapi: '3.0.3',
      info: { title: `Orders ${version}`, version },
      paths: { [`/${op}`]: { get: { operationId: op, responses: { 200: { description: 'ok' } } } } },
    })
  const files = (v2op = 'orders') => [
    { path: 'protos/v1/orders.yaml', text: orders('1.0.0', 'orders'), content: 'v1' },
    { path: 'protos/v2/orders.yaml', text: orders('2.0.0', v2op), content: `v2:${v2op}` },
  ]
  const sidebarNames = (el: HTMLElement) => [...el.querySelectorAll('.av-o-file .av-sb-name')].map((x) => x.textContent)

  it('no title: the full path everywhere a file is named (sidebar, overview, its group rows, search, a file’s overview)', async () => {
    const s = await session({ set: { files: files() } })
    expect(s.info!.files!.map((f) => [f.id, f.title, f.path])).toEqual([
      ['protos/v1/orders.yaml', 'protos/v1/orders.yaml', 'protos/v1/orders.yaml'],
      ['protos/v2/orders.yaml', 'protos/v2/orders.yaml', 'protos/v2/orders.yaml'],
    ])
    const el = host()
    el.style.height = '900px'
    const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag', routing: 'none' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-ovf') && el.querySelectorAll('.av-o-file').length === 2)
    expect(sidebarNames(el)).toEqual(['protos/v1/orders.yaml', 'protos/v2/orders.yaml'])
    expect([...el.querySelectorAll('.av-ovf .av-ovf-name')].map((x) => x.textContent)).toEqual([
      'protos/v1/orders.yaml',
      'protos/v2/orders.yaml',
    ])
    await until(() => el.querySelectorAll('.av-ovt-group').length >= 2)
    const groups = [...el.querySelectorAll('.av-ovt-group b')].map((x) => x.textContent)
    expect(groups).toEqual(expect.arrayContaining(['protos/v1/orders.yaml', 'protos/v2/orders.yaml']))
    // search hits over several files: each names its file by its path
    const input = el.querySelector<HTMLInputElement>('.av-search')!
    input.value = 'orders'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await until(() => el.querySelectorAll('.av-sb-efile').length > 0)
    expect(new Set([...el.querySelectorAll('.av-sb-efile')].map((x) => x.textContent))).toEqual(
      new Set(['protos/v1/orders.yaml', 'protos/v2/orders.yaml']),
    )
    // a file's own overview
    v.navigate({ file: 'protos/v2/orders.yaml' })
    await until(() => el.querySelector('.av-ov-file .av-ovf-name')?.textContent === 'protos/v2/orders.yaml')
    // the path is the name: not repeated beside it
    expect(el.querySelector('.av-ov-file .av-ovf-was')).toBeNull()
  })

  it('the host’s title, exactly as given, in place of the path; an empty one falls back to the path', async () => {
    const [a, b] = files()
    const s = await session({
      set: {
        files: [
          { ...a!, title: 'Orders v1 (legacy)' },
          { ...b!, title: '' },
        ],
      },
    })
    expect(s.info!.files!.map((f) => [f.title, f.path])).toEqual([
      ['Orders v1 (legacy)', 'protos/v1/orders.yaml'],
      ['protos/v2/orders.yaml', 'protos/v2/orders.yaml'],
    ])
    const el = host()
    el.style.height = '700px'
    const sb = createSidebar(el, { session: s, showSchemas: true, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => el.querySelectorAll('.av-o-file').length === 2)
    expect(sidebarNames(el)).toEqual(['Orders v1 (legacy)', 'protos/v2/orders.yaml'])
    // the path is still in the row's tooltip when the name is not the path
    expect(el.querySelector<HTMLElement>('.av-o-file')!.title).toContain('protos/v1/orders.yaml')
  })

  it('two sets compared: the file rows, bands and overview by path (same-named files apart)', async () => {
    const s = await session({ before: { files: files() }, after: { files: files('orders/{id}') }, labels: ['v1', 'v2'] })
    expect(s.info!.files!.map((f) => [f.title, f.diff?.status])).toEqual([
      ['protos/v1/orders.yaml', 'unchanged'],
      ['protos/v2/orders.yaml', 'changed'],
    ])
    const el = host()
    el.style.height = '900px'
    const v = createViewer(el, { session: s, showSchemas: true, grouping: 'tag', routing: 'none', pane: 'stacked' })
    cleanups.push(() => v.destroy())
    await until(() => el.querySelectorAll('.av-o-file').length > 0)
    expect(sidebarNames(el)).toContain('protos/v2/orders.yaml')
    await until(() => el.querySelectorAll('.av-stk-band').length > 0)
    expect([...el.querySelectorAll('.av-stk-band-t')].map((x) => x.textContent)).toContain('protos/v2/orders.yaml')
  })
})
