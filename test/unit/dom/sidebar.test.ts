// The navigation sidebar: its folder tree per grouping and format (sidebar-tree.ts), and the component on a session:
// the title as the overview, the grouping switch, search and its keys, the filter popover, diff marks, the main
// viewer's selection and filters, and the virtual list on a large outline.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { JSON_SCHEMA } from '../../../docs/.vitepress/examples/jsonschema-example'
import { createSidebar, type Sidebar, type SidebarEvents } from '../../../src/dom/sidebar'
import { buildTree, defaultOpen, filterTree, flatten, type Folder, foldersOf, type SidebarTree } from '../../../src/dom/sidebar-tree'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { frames, host } from '../../helpers/geometry'

const ex = (id: string) => [...EXAMPLES, ...JSON_SCHEMA].find((e) => e.id === id)!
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
const session = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}
const compare = async (id: string) => {
  const e = ex(id)
  return session({ before: await e.before!(), after: await e.after(), labels: e.labels })
}
const sidebarOn = (s: Session, o: Partial<Parameters<typeof createSidebar>[1]> = {}) => {
  const el = host()
  el.style.height = '600px'
  // (OpenAPI by tags, schemas listed: as before 0.3.4, what most of these tests read)
  const sb = createSidebar(el, { session: s, showSchemas: true, grouping: 'tag', ...o })
  cleanups.push(() => sb.destroy())
  return { el, sb }
}

/** a trading API: nested tags ("/"), an undeclared tag, `/api/v1` on every path, parameters, a webhook, schema shapes */
const trading = (version = '2.0.0') => ({
  openapi: '3.1.0',
  info: { title: 'Trading admin', version },
  tags: [{ name: 'Core' }, { name: 'LPs' }, { name: 'LPs/Symbols' }, { name: 'Admin' }, { name: 'Empty' }],
  paths: {
    '/api/v1/lps': { get: { tags: ['LPs'], summary: 'List LPs' }, post: { tags: ['LPs'], summary: 'Create LP' } },
    '/api/v1/lps/{lpId}': { get: { tags: ['LPs'], summary: 'Get LP' }, delete: { tags: ['LPs'], summary: 'Delete LP', deprecated: true } },
    '/api/v1/lps/{lpId}/symbols': {
      put: { tags: ['LPs/Symbols'], summary: 'Bulk update LP symbols' },
      get: { tags: ['LPs/Symbols'], summary: 'Get LP symbols' },
    },
    '/api/v1/core/symbols': { get: { tags: ['Core'], summary: 'List symbols' } },
    '/api/v1/core/symbols/{id}': { get: { tags: ['Core'], summary: 'Get symbol' } },
    '/api/v1/health': { get: { tags: ['Misc'], summary: 'Health check' } },
    '/api/v1/admin/users/{id}/roles': { get: { tags: ['Admin'], summary: 'List roles of a user' } },
  },
  webhooks: { symbolChanged: { post: { summary: 'Symbol changed' } } },
  components: {
    schemas: {
      Symbol: { type: 'object', properties: { id: { type: 'string' } } },
      Side: { type: 'string', enum: ['buy', 'sell'] },
      Ids: { type: 'array', items: { type: 'string' } },
      Amount: { oneOf: [{ type: 'string' }, { type: 'integer' }] },
      Count: { type: 'integer' },
    },
  },
})

/** a folder tree as text: `name (n)` per folder, `BADGE title` per entry, two spaces per level */
function text(fs: Folder[], depth = 0): string[] {
  const out: string[] = []
  for (const f of fs) {
    out.push(`${'  '.repeat(depth)}${f.label}`)
    out.push(...text(f.folders, depth + 1))
    for (const l of f.leaves) out.push(`${'  '.repeat(depth + 1)}${l.badge} ${l.e.title}`)
  }
  return out
}
const treeOf = async (input: Parameters<Session['load']>[0], grouping?: string): Promise<SidebarTree> => {
  const s = await session(input)
  return buildTree({ outline: s.outline()!, grouping, hideSchemas: false })
}

describe('the folder tree', () => {
  it('tags: the root tags order, "/"-nested tags as folders, undeclared tags under Other tags, sorted by path then method', async () => {
    const t = await treeOf({ document: trading() }, 'tag')
    expect(t.groupings.map((g) => g.label)).toEqual(['Tags', 'Paths', 'Flat'])
    expect(t.overview?.id).toBe('document')
    expect(t.count).toBe(11)
    expect(t.noun).toBe('endpoints')
    expect(text(t.roots)).toEqual([
      'Core',
      '  GET List symbols',
      '  GET Get symbol',
      'LPs',
      '  Symbols',
      '    GET Get LP symbols',
      '    PUT Bulk update LP symbols',
      '  GET List LPs',
      '  POST Create LP',
      '  GET Get LP',
      '  DEL Delete LP',
      'Admin',
      '  GET List roles of a user',
      // "Other tags" collects undeclared tags: it never merges with the one it holds
      'Other tags',
      '  Misc',
      '    GET Health check',
      'Webhooks',
      '  POST Symbol changed',
      'Schemas',
      '  ONEOF Amount',
      '  INT Count',
      '  ARR Ids',
      '  ENUM Side',
      '  OBJ Symbol',
    ])
  })

  it('paths: literal segments only ({param} skipped), the shared prefix dropped, a sub-folder only with two operations', async () => {
    const t = await treeOf({ document: trading() }, 'path')
    expect(t.grouping).toBe('path')
    expect(text(t.roots).slice(0, 14)).toEqual([
      'admin',
      '  GET List roles of a user',
      // core holds only symbols: one folder
      'core/symbols',
      '  GET List symbols',
      '  GET Get symbol',
      'health',
      '  GET Health check',
      'lps',
      '  symbols',
      '    GET Get LP symbols',
      '    PUT Bulk update LP symbols',
      '  GET List LPs',
      '  POST Create LP',
      '  GET Get LP',
    ])
    expect(text(t.roots).some((x) => x.includes('{'))).toBe(false)
    expect(t.roots.slice(-2).map((f) => f.label)).toEqual(['Webhooks', 'Schemas'])
    // the merged folder keeps the innermost id (open state, reveal)
    expect(t.roots.find((f) => f.label === 'core/symbols')!.id).toBe('p:/core/symbols')
  })

  it('chains of single folders merge, at any depth, in every grouping; counts and reveal stay right', async () => {
    const doc = {
      openapi: '3.1.0',
      info: { title: 'Chains', version: '1' },
      tags: [{ name: 'Admin' }, { name: 'Admin/Users' }, { name: 'Admin/Users/Roles' }, { name: 'Shop' }, { name: 'Shop/Cart' }],
      paths: {
        '/a/b/c/x': { get: { tags: ['Admin/Users/Roles'], summary: 'X' } },
        '/a/b/c/y': { get: { tags: ['Admin/Users/Roles'], summary: 'Y' } },
        '/shop': { get: { tags: ['Shop'], summary: 'Shop' } },
        '/shop/cart': { get: { tags: ['Shop/Cart'], summary: 'Cart' } },
        '/z': { get: { tags: ['Shop'], summary: 'Z' } },
      },
    }
    const tags = await treeOf({ document: doc }, 'tag')
    expect(text(tags.roots)).toEqual(['Admin/Users/Roles', '  GET X', '  GET Y', 'Shop', '  Cart', '    GET Cart', '  GET Shop', '  GET Z'])
    const paths = await treeOf({ document: doc }, 'path')
    expect(text(paths.roots)).toEqual(['a/b/c', '  GET X', '  GET Y', 'shop', '  GET Shop', '  GET Cart', 'z', '  GET Z'])
    // counts and the folders of an entry (reveal) in the merged tree
    const f = filterTree(tags, '', undefined)
    expect(f.roots[0]!.total).toBe(2)
    expect(foldersOf(f, 'GET /a/b/c/x')).toEqual([tags.roots[0]!.id])
    expect(foldersOf(f, 'GET /shop/cart')).toEqual([tags.roots[1]!.id, tags.roots[1]!.folders[0]!.id])
  })

  it('folders open at the start: documentation the first level, a comparison where changes are, a search all', async () => {
    const t = await treeOf({ document: trading() }, 'tag')
    const f = filterTree(t, '', undefined)
    const open = (rs: ReturnType<typeof flatten>) =>
      rs.filter((r) => r.k === 'folder' && r.open).map((r) => (r.k === 'folder' ? r.n.f.label : ''))
    expect(open(flatten(f, new Map(), defaultOpen(false, false)))).toEqual(['Core', 'LPs', 'Admin', 'Other tags', 'Webhooks', 'Schemas'])
    expect(open(flatten(f, new Map(), defaultOpen(false, true)))).toContain('Symbols')
    const s = await session({ before: { document: trading('1.9.0') }, after: { document: changedTrading() }, labels: ['1.9.0', '2.0.0'] })
    const d = buildTree({ outline: s.outline('diff')!, summaries: s.info!.summary!.entries, grouping: 'tag' })
    const all = filterTree(d, '', { changedOnly: false, statuses: [], severities: [] })
    // a comparison: the folders with changes open, the others closed
    expect(open(flatten(all, new Map(), defaultOpen(true, false)))).toEqual(['Core', 'LPs'])
  })

  it('the dot of a folder: its most severe change under the filters (added and removed by their own severity)', async () => {
    const s = await session({ before: { document: trading('1.9.0') }, after: { document: changedTrading() }, labels: ['1.9.0', '2.0.0'] })
    const t = buildTree({ outline: s.outline('diff')!, summaries: s.info!.summary!.entries, grouping: 'tag' })
    const top = (severities: never[]) =>
      Object.fromEntries(filterTree(t, '', { changedOnly: false, statuses: [], severities }).roots.map((n) => [n.f.label, n.top]))
    const all = top([])
    // Core: GET Get symbol removed (breaking); LPs: a required query parameter added (breaking), Close LP added
    expect(all.Core).toBe('breaking')
    expect(all.LPs).toBe('breaking')
    expect(all.Admin).toBeUndefined()
    // only non-breaking changes kept: LPs shows its added operation's severity
    const nb = top(['non-breaking'] as never[])
    expect(nb.LPs).toBe('non-breaking')
    expect(nb.Core).toBeUndefined()
  })

  it('search: every word in the entry or its folders; the change filters keep statuses and severities', async () => {
    const s = await session({ before: { document: trading('1.9.0') }, after: { document: changedTrading() }, labels: ['1.9.0', '2.0.0'] })
    const t = buildTree({ outline: s.outline('diff')!, summaries: s.info!.summary!.entries, grouping: 'tag' })
    const leaves = (q: string, f = { changedOnly: false, statuses: [] as never[], severities: [] as never[] }) =>
      flatten(filterTree(t, q, f), new Map(), true)
        .filter((r) => r.k === 'leaf')
        .map((r) => (r.k === 'leaf' ? r.l.e.title : ''))
    expect(leaves('lps symbol')).toEqual(['Get LP symbols', 'Bulk update LP symbols'])
    expect(leaves('nothing-like-this')).toEqual([])
    expect(leaves('', { changedOnly: false, statuses: ['removed'] as never[], severities: [] as never[] })).toEqual(['Get symbol'])
    expect(leaves('', { changedOnly: false, statuses: ['added'] as never[], severities: [] as never[] })).toEqual(['Close LP'])
    const changed = leaves('', { changedOnly: true, statuses: [] as never[], severities: [] as never[] })
    expect(changed).toEqual(expect.arrayContaining(['Get symbol', 'Close LP', 'List LPs']))
    expect(changed).not.toContain('Create LP')
    expect(leaves('', { changedOnly: false, statuses: [] as never[], severities: ['breaking'] as never[] })).toContain('Get symbol')
  })

  it('every format: its kinds, folders and badges', async () => {
    // channels by default
    expect((await treeOf(await ex('asyncapi').after())).grouping).toBe('channel')
    const async = await treeOf(await ex('asyncapi').after(), 'kind')
    expect(async.groupings.map((g) => g.label)).toEqual(['Kinds', 'Channels', 'Flat'])
    expect(async.noun).toBe('operations')
    expect(async.roots.map((f) => f.label)[0]).toBe('Operations')
    expect(new Set(async.roots[0]!.leaves.map((l) => l.badge))).toEqual(new Set(['SEND', 'RECV']))
    const channels = await treeOf(await ex('asyncapi').after(), 'channel')
    expect(channels.grouping).toBe('channel')
    expect(text(channels.roots).some((x) => x.includes('{'))).toBe(false)
    expect(channels.roots.map((f) => f.label)).not.toContain('Operations')

    const gql = await treeOf(await ex('graphql').after())
    expect(gql.groupings.map((g) => g.label)).toEqual(['Kinds', 'Flat'])
    expect(gql.roots.map((f) => f.label)).toEqual(expect.arrayContaining(['Queries', 'Mutations', 'Types']))
    expect(gql.roots.find((f) => f.label === 'Queries')!.leaves.every((l) => l.badge === 'QUERY')).toBe(true)
    expect(gql.roots.find((f) => f.label === 'Mutations')!.leaves.every((l) => l.badge === 'MUT')).toBe(true)
    expect(gql.roots.at(-1)!.label).toBe('Types')

    const proto = await treeOf(await ex('proto').after())
    expect(proto.groupings.map((g) => g.label)).toEqual(['Services', 'Flat'])
    const svc = proto.roots[0]!
    expect(svc.label).not.toContain('.')
    expect(svc.title).toContain('.')
    expect(svc.leaves.every((l) => l.badge === 'RPC')).toBe(true)
    // no Files folder: a .proto file is the document level, its overview lists it (syntax, package, imports, options)
    expect(proto.roots.at(-1)!.label).toBe('Messages')
    expect(proto.all.some((l) => l.e.kind === 'file')).toBe(false)
    expect(proto.docs.map((l) => l.id)).toEqual(['file:shop/v1/shop.proto'])
    expect(proto.overview?.id).toBe('file:shop/v1/shop.proto')
    expect(proto.docs[0]!.e.details).toEqual([
      { key: 'syntax', value: 'proto3' },
      { key: 'package', value: 'shop.v1' },
      ...(proto.docs[0]!.e.details ?? []).slice(2),
    ])

    const js = await treeOf(await ex('jsonschema').after())
    expect(js.overview?.id).toBe('root')
    // one section alone (Definitions): no wrapper, the definitions at the top level
    expect(js.roots).toEqual([])
    expect(js.groupings).toEqual([])
    expect(
      js.loose.every((l) => ['OBJ', 'ARR', 'ENUM', 'STR', 'INT', 'NUM', 'BOOL', 'ONEOF', 'ANYOF', 'ALLOF', 'REF'].includes(l.badge)),
    ).toBe(true)
  })

  it('hidden schemas: only what a client calls', async () => {
    const s = await session({ document: trading() })
    const t = buildTree({ outline: s.outline()!, grouping: 'tag', hideSchemas: true })
    expect(t.roots.map((f) => f.label)).not.toContain('Schemas')
    expect(t).toMatchObject({ schemas: 5, schemasHidden: true })
  })

  it('by default: OpenAPI by paths, AsyncAPI by channels; OpenAPI, AsyncAPI and GraphQL schemas hidden, the others listed', async () => {
    const s = await session({ document: trading() })
    const t = buildTree({ outline: s.outline()! })
    expect(t.grouping).toBe('path')
    expect(t.roots.map((f) => f.label)).not.toContain('Schemas')
    expect(t).toMatchObject({ schemas: 5, schemasHidden: true })
    const shown = (await session({ document: trading() })).outline()!
    expect(buildTree({ outline: shown, hideSchemas: false }).roots.map((f) => f.label)).toContain('Schemas')
    const by = async (id: string) => buildTree({ outline: (await session(await ex(id).after())).outline()! })
    expect(await by('asyncapi')).toMatchObject({ grouping: 'channel', schemasHidden: true })
    expect((await by('asyncapi')).roots.map((f) => f.label)).not.toContain('Messages')
    expect((await by('graphql')).roots.map((f) => f.label)).not.toContain('Types')
    expect((await by('graphql')).schemasHidden).toBe(true)
    expect((await by('proto')).roots.at(-1)!.label).toBe('Messages')
    expect((await by('proto')).schemasHidden).toBe(false)
    expect((await by('jsonschema')).roots).toEqual([])
    expect(await by('jsonschema')).toMatchObject({ schemas: 0, schemasHidden: false })
  })
})

/** the trading API changed: `GET /core/symbols/{id}` removed, `DELETE /lps/{lpId}/close` added, `List LPs` changed */
function changedTrading() {
  const d = trading() as any
  delete d.paths['/api/v1/core/symbols/{id}']
  d.paths['/api/v1/lps/{lpId}/close'] = { post: { tags: ['LPs'], summary: 'Close LP' } }
  d.paths['/api/v1/lps'].get.parameters = [{ name: 'limit', in: 'query', required: true, schema: { type: 'integer' } }]
  return d
}

const rows = (el: HTMLElement, sel = '.av-o-group, .av-o-entry') =>
  [...el.querySelectorAll<HTMLElement>(sel)].sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i))
/** a row's text, its parts apart: `GET Get item`, `Core (2)` */
const rowText = (r: Element) =>
  [...r.childNodes]
    .map((n) => n.textContent ?? '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
const keydown = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
const typeIn = (input: HTMLInputElement, v: string) => {
  input.value = v
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('the sidebar component', () => {
  it('documentation: the overview is the first row, the first level of folders open, tree semantics, the grouping switch', async () => {
    const s = await session({ document: trading() })
    const { el, sb } = sidebarOn(s)
    const picked: SidebarEvents['select'][] = []
    const filters: SidebarEvents['filter'][] = []
    sb.on('select', (e) => picked.push(e))
    sb.on('filter', (e) => filters.push(e))
    // no title header: the overview is the tree's first row, an icon and "Overview", the title in its tooltip
    expect(el.querySelector('.av-sb-doc, .av-sb-top')).toBeNull()
    const ovw = () => el.querySelector<HTMLElement>('[role="tree"] .av-o-ovw')!
    const doc = ovw()
    expect(doc.dataset.i).toBe('0')
    expect(rowText(doc)).toBe('Overview')
    expect(doc.querySelector('svg.av-sb-oi')).toBeTruthy()
    expect(doc.title).toBe('Trading admin (overview)')
    expect(doc.getAttribute('role')).toBe('treeitem')
    expect(doc.getAttribute('aria-level')).toBe('1')
    expect(doc.getAttribute('aria-selected')).toBe('true')
    expect(doc.classList.contains('av-o-sel')).toBe(true)
    doc.click()
    expect(picked[0]).toMatchObject({ entry: undefined, ref: { id: 'document' } })
    // keyboard: the tree's focus starts on it, Enter picks it, ↑ goes back to the search
    const tree = el.querySelector<HTMLElement>('[role="tree"]')!
    tree.focus()
    expect(tree.getAttribute('aria-activedescendant')).toBe(ovw().id)
    keydown(tree, 'Enter')
    expect(picked.length).toBe(2)
    expect(picked[1]).toMatchObject({ entry: undefined })
    keydown(tree, 'ArrowDown')
    expect(tree.getAttribute('aria-activedescendant')).not.toBe(ovw().id)
    keydown(tree, 'ArrowUp')
    expect(tree.getAttribute('aria-activedescendant')).toBe(ovw().id)
    keydown(tree, 'ArrowUp')
    expect(document.activeElement).toBe(el.querySelector('.av-search'))
    // a search hides it; cleared, it is back
    typeIn(el.querySelector<HTMLInputElement>('.av-search')!, 'lps')
    expect(el.querySelector('.av-o-ovw')).toBeNull()
    typeIn(el.querySelector<HTMLInputElement>('.av-search')!, '')
    expect(ovw()).toBeTruthy()
    expect(el.querySelector<HTMLInputElement>('.av-search')!.placeholder).toBe('Search 11 endpoints')
    expect(el.querySelector('.av-sb-filter')!.hasAttribute('hidden')).toBe(true)
    // the first level of folders open, the deeper ones closed; tree and treeitems
    expect(rows(el).map(rowText).slice(0, 11)).toEqual([
      'Core (2)',
      'GET List symbols',
      'GET Get symbol',
      'LPs (6)',
      'Symbols (2)',
      'GET List LPs',
      'POST Create LP',
      'GET Get LP',
      'DEL Delete LP',
      'Admin (1)',
      'GET List roles of a user',
    ])
    expect(rows(el, '.av-o-group').map(rowText)).toEqual([
      'Core (2)',
      'LPs (6)',
      'Symbols (2)',
      'Admin (1)',
      'Other tags (1)',
      'Misc (1)',
      'Webhooks (1)',
      'Schemas (5)',
    ])
    expect(el.querySelector('[role="tree"]')).toBeTruthy()
    const lpsAt = () => rows(el).find((r) => rowText(r) === 'LPs (6)')!
    expect(lpsAt().getAttribute('role')).toBe('treeitem')
    expect(lpsAt().getAttribute('aria-expanded')).toBe('true')
    expect(lpsAt().getAttribute('aria-level')).toBe('1')
    expect(
      rows(el)
        .find((r) => rowText(r) === 'Symbols (2)')!
        .getAttribute('aria-expanded'),
    ).toBe('false')
    lpsAt().click()
    expect(lpsAt().getAttribute('aria-expanded')).toBe('false')
    expect(rows(el).map(rowText)).not.toContain('GET List LPs')
    lpsAt().click()
    expect(lpsAt().getAttribute('aria-expanded')).toBe('true')
    const del = rows(el).find((r) => rowText(r) === 'DEL Delete LP')!
    expect(del.classList.contains('av-o-dep')).toBe(true)
    expect(del.getAttribute('aria-level')).toBe('2')
    del.click()
    expect(picked.at(-1)!.entry).toBe('DELETE /api/v1/lps/{lpId}')
    // selected: highlighted, aria-selected; the title is not selected any more
    sb.select('DELETE /api/v1/lps/{lpId}')
    const sel = rows(el).find((r) => rowText(r) === 'DEL Delete LP')!
    expect(sel.classList.contains('av-o-sel')).toBe(true)
    expect(sel.getAttribute('aria-selected')).toBe('true')
    expect(ovw().classList.contains('av-o-sel')).toBe(false)
    expect(ovw().getAttribute('aria-selected')).toBe('false')
    // the grouping, in the view options menu (the "⋯" button in the search line): Paths
    const more = el.querySelector<HTMLButtonElement>('.av-sb-bar > .av-sb-more')!
    expect(more.hidden).toBe(false)
    more.click()
    const items = [...el.querySelectorAll<HTMLButtonElement>('.av-sb-menu [role="menuitemradio"]')]
    expect(items.map((b) => b.textContent)).toEqual(['Tags', 'Paths', 'Flat'])
    items[1]!.click()
    expect(sb.grouping).toBe('path')
    expect(el.querySelector<HTMLElement>('.av-sb-menu')!.hidden).toBe(true)
    expect(filters.at(-1)).toMatchObject({ grouping: 'path', query: '' })
    // the selected entry's folders are opened
    expect(rows(el).map(rowText)).toContain('DEL Delete LP')
    expect(rows(el).map(rowText)[0]).toBe('admin (1)')
    sb.setGrouping('tag')
    expect(sb.grouping).toBe('tag')
  })

  it('the view options menu: a menu button beside the search field, the grouping as radio items, its keys', async () => {
    const s = await session({ document: trading() })
    const { el, sb } = sidebarOn(s)
    const filters: SidebarEvents['filter'][] = []
    sb.on('filter', (e) => filters.push(e))
    const more = el.querySelector<HTMLButtonElement>('.av-sb-bar > .av-sb-more')!
    const menu = el.querySelector<HTMLElement>('.av-sb-menu')!
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    expect(more.getAttribute('aria-controls')).toBe(menu.id)
    expect(more.getAttribute('aria-expanded')).toBe('false')
    expect(menu.getAttribute('role')).toBe('menu')
    expect(menu.hidden).toBe(true)
    // ↓ on the button opens it, the focus on the checked item
    keydown(more, 'ArrowDown')
    expect(menu.hidden).toBe(false)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    const items = () => [...menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    expect(items().map((x) => x.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(menu.querySelector('[role="group"]')!.getAttribute('aria-labelledby')).toBeTruthy()
    expect(document.activeElement).toBe(items()[0])
    // ↓ moves (and wraps), Esc closes with the focus back on the button
    keydown(items()[0]!, 'ArrowDown')
    expect(document.activeElement).toBe(items()[1])
    keydown(items()[1]!, 'ArrowDown')
    expect(document.activeElement).toBe(items()[2])
    // then "Show schemas", below the groupings, a check item of its own group
    const all = () => [...menu.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
    keydown(items()[2]!, 'ArrowDown')
    const show = all()[3]!
    expect(document.activeElement).toBe(show)
    expect(show.getAttribute('role')).toBe('menuitemcheckbox')
    expect(show.textContent).toBe('Show schemas')
    expect(show.getAttribute('aria-checked')).toBe('true')
    expect(show.closest('[role="group"]')!.getAttribute('aria-label')).toBe('Entries')
    expect(menu.querySelector('[role="separator"]')).toBeTruthy()
    keydown(show, 'ArrowDown')
    expect(document.activeElement).toBe(items()[0])
    keydown(items()[0]!, 'Escape')
    expect(menu.hidden).toBe(true)
    expect(document.activeElement).toBe(more)
    // Enter on an item chooses it: the grouping, the filter event, the menu closed
    keydown(more, 'ArrowUp')
    expect(document.activeElement).toBe(all()[3])
    keydown(all()[3]!, 'ArrowUp')
    expect(document.activeElement).toBe(items()[2])
    keydown(items()[2]!, 'ArrowUp')
    expect(document.activeElement).toBe(items()[1])
    keydown(items()[1]!, 'Enter')
    expect(sb.grouping).toBe('path')
    expect(filters.at(-1)).toMatchObject({ grouping: 'path' })
    expect(menu.hidden).toBe(true)
    expect(document.activeElement).toBe(more)
    more.click()
    expect(items().map((x) => x.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    // a click outside closes it
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(menu.hidden).toBe(true)
    // "Show schemas": Enter or a click switches it, the menu stays open on it; the Schemas folder follows, and the event
    more.click()
    const folders = () => rows(el, '.av-o-group').map((r) => rowText(r).replace(/ \(\d+\)$/, ''))
    expect(folders()).toContain('Schemas')
    all()[3]!.focus()
    keydown(all()[3]!, 'Enter')
    expect(menu.hidden).toBe(false)
    expect(document.activeElement).toBe(all()[3])
    expect(all()[3]!.getAttribute('aria-checked')).toBe('false')
    expect(folders()).not.toContain('Schemas')
    expect(filters.at(-1)).toMatchObject({ showSchemas: false })
    all()[3]!.click()
    expect(all()[3]!.getAttribute('aria-checked')).toBe('true')
    expect(folders()).toContain('Schemas')
    expect(filters.at(-1)).toMatchObject({ showSchemas: true })
    keydown(all()[3]!, 'Escape')
    // a format with one grouping whose definitions are its entries (JSON Schema): nothing to choose, no menu button
    const js = await session(await ex('jsonschema').after())
    const other = sidebarOn(js, { showSchemas: undefined })
    expect(other.el.querySelector<HTMLButtonElement>('.av-sb-more')!.hidden).toBe(true)
    // opening the filters closes the menu (a comparison)
    const cmp = await session({ before: { document: trading('1.9.0') }, after: { document: trading() } })
    const third = sidebarOn(cmp)
    third.el.querySelector<HTMLButtonElement>('.av-sb-more')!.click()
    third.el.querySelector<HTMLButtonElement>('.av-sb-filter')!.click()
    expect(third.el.querySelector<HTMLElement>('.av-sb-menu')!.hidden).toBe(true)
    expect(third.el.querySelector<HTMLElement>('.av-sb-pop')!.hidden).toBe(false)
  })

  it('a selected entry opens its folders', async () => {
    const s = await session({ document: trading() })
    const { el } = sidebarOn(s, { selected: 'GET /api/v1/lps/{lpId}/symbols' })
    expect(rows(el).map(rowText)).toEqual(expect.arrayContaining(['LPs (6)', 'Symbols (2)', 'GET Get LP symbols']))
    expect(
      rows(el)
        .find((r) => rowText(r) === 'GET Get LP symbols')!
        .classList.contains('av-o-sel'),
    ).toBe(true)
  })

  it('search and its keys: / focuses, words match folders too, Enter opens the first match, arrows, Home, End, Esc', async () => {
    const s = await session({ document: trading() })
    const { el, sb } = sidebarOn(s)
    const picked: (string | undefined)[] = []
    sb.on('select', (e) => picked.push(e.entry))
    const input = el.querySelector<HTMLInputElement>('.av-search')!
    const tree = el.querySelector<HTMLElement>('[role="tree"]')!
    keydown(tree, '/')
    expect(document.activeElement).toBe(input)
    typeIn(input, 'lps symbol')
    // a search's list is flat: the entries found, without their folders (`LPs › Symbols` matched by its names)
    expect(rows(el).map(rowText)).toEqual(['GET Get LP symbols', 'PUT Bulk update LP symbols'])
    keydown(input, 'Enter')
    expect(picked).toEqual(['GET /api/v1/lps/{lpId}/symbols'])
    // ↓ into the tree: the cursor on the match Enter opened, its id as the active descendant
    keydown(input, 'ArrowDown')
    expect(document.activeElement).toBe(tree)
    const cur = () => el.querySelector('.av-sb-cur') && rowText(el.querySelector<HTMLElement>('.av-sb-cur')!)
    expect(cur()).toBe('GET Get LP symbols')
    expect(tree.getAttribute('aria-activedescendant')).toBe(el.querySelector('.av-sb-cur')!.id)
    keydown(tree, 'End')
    expect(cur()).toBe('PUT Bulk update LP symbols')
    keydown(tree, 'Home')
    expect(cur()).toBe('GET Get LP symbols')
    keydown(tree, 'ArrowDown')
    keydown(tree, ' ')
    expect(picked.at(-1)).toBe('PUT /api/v1/lps/{lpId}/symbols')
    // Esc in the tree: the search is cleared, the focus back in the field; Esc there again leaves it
    keydown(tree, 'Escape')
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
    typeIn(input, 'zzz')
    // no entry's name has it; the content search is in flight
    expect(el.querySelector('.av-sb-empty')!.textContent).toBe('Searching…')
    expect(el.querySelector('.av-sb-empty')!.hasAttribute('hidden')).toBe(false)
    keydown(input, 'Escape')
    expect(input.value).toBe('')
    expect(el.querySelector('.av-sb-empty')!.hasAttribute('hidden')).toBe(true)
  })

  it('a comparison: no version on the overview row, one mark per row, a dot on closed folders with changes, the filter popover', async () => {
    const s = await session({ before: { document: trading('1.9.0') }, after: { document: changedTrading() }, labels: ['1.9.0', '2.0.0'] })
    const { el, sb } = sidebarOn(s)
    const filters: SidebarEvents['filter'][] = []
    sb.on('filter', (e) => filters.push(e))
    // the overview row: the version labels and the document's own change mark
    expect(rowText(el.querySelector('.av-o-ovw')!)).toMatch(/^Overview/)
    expect(rowText(el.querySelector('.av-o-ovw')!)).not.toMatch(/1\.9\.0|2\.0\.0|→/)
    // a comparison starts with changed only, its folders with changes open
    expect(sb.filter).toEqual({ changedOnly: true, statuses: [], severities: [] })
    const all = rows(el).map(rowText)
    expect(all).toContain('GET Get symbol Removed')
    expect(all).toContain('POST Close LP Added')
    expect(all).not.toContain('POST Create LP')
    expect(all).not.toContain('Admin (1)')
    const listLps = rows(el).find((r) => rowText(r) === 'GET List LPs')!
    expect(listLps.querySelector('.av-dot.av-t-breaking')).toBeTruthy()
    // a closed folder with changes: a dot in the color of its most severe change
    const core = rows(el).find((r) => rowText(r).startsWith('Core'))!
    core.click()
    expect(
      rows(el)
        .find((r) => rowText(r).startsWith('Core'))!
        .querySelector('.av-sb-fdot.av-t-breaking'),
    ).toBeTruthy()
    rows(el)
      .find((r) => rowText(r).startsWith('Core'))!
      .click()
    // the popover: a dialog with counts
    const btn = el.querySelector<HTMLButtonElement>('.av-sb-filter')!
    expect(btn.hidden).toBe(false)
    // the default filters (changed only) do not show the button as active
    expect(btn.classList.contains('av-sb-on')).toBe(false)
    btn.click()
    const pop = el.querySelector<HTMLElement>('.av-sb-pop')!
    expect(pop.getAttribute('role')).toBe('dialog')
    expect(pop.hidden).toBe(false)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(pop.querySelector('input'))
    const opt = (name: string, value: string) => pop.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!
    const count = (name: string, value: string) => opt(name, value).closest('label')!.querySelector('.av-sb-n')!.textContent
    expect(count('status', 'removed')).toBe('1')
    expect(count('status', 'added')).toBe('1')
    // no option for a status or change type with nothing to keep
    const offered = [...pop.querySelectorAll<HTMLInputElement>('input[name="status"], input[name="severity"]')]
    expect(offered.length).toBeGreaterThan(0)
    for (const x of offered) expect(Number(count(x.name, x.value))).toBeGreaterThan(0)
    const tree = buildTree({ outline: s.outline('diff')!, summaries: s.info!.summary!.entries })
    const none = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'].filter(
      (_t, i) => !tree.all.some((l) => ((l.summary?.distinct ?? l.summary?.counts)?.[i] ?? 0) > 0),
    )
    expect(none.length).toBeGreaterThan(0)
    for (const t of none) expect(pop.querySelector(`input[name="severity"][value="${t}"]`)).toBeNull()
    // Removed only: only REMOVED rows; the button turns active
    opt('status', 'removed').click()
    expect(filters.at(-1)).toMatchObject({ statuses: ['removed'], severities: [], changedOnly: true })
    expect(rows(el, '.av-o-entry').map(rowText)).toEqual(['GET Get symbol Removed'])
    expect(btn.classList.contains('av-sb-on')).toBe(true)
    // a severity
    opt('severity', 'breaking').click()
    expect(sb.filter).toEqual({ changedOnly: true, statuses: ['removed'], severities: ['breaking'] })
    // Reset
    pop.querySelector<HTMLButtonElement>('.av-sb-reset')!.click()
    // back to the defaults: changed only, the button not active, Reset disabled
    expect(sb.filter).toEqual({ changedOnly: true, statuses: [], severities: [] })
    expect(btn.classList.contains('av-sb-on')).toBe(false)
    expect(pop.querySelector<HTMLButtonElement>('.av-sb-reset')!.disabled).toBe(true)
    // Esc closes it, the focus back on the button
    keydown(pop.querySelector('input')!, 'Escape')
    expect(pop.hidden).toBe(true)
    expect(document.activeElement).toBe(btn)
    // the API: changed only
    sb.setFilter({ changedOnly: false })
    expect(rows(el, '.av-o-entry').map(rowText)).toContain('POST Create LP')
    expect(btn.classList.contains('av-sb-on')).toBe(true)
    // the unchanged entries are grey, the changed ones keep their colour
    const unch = rows(el, '.av-o-entry').filter((r) => !r.querySelector('.av-sb-dot, .av-sb-st'))
    const chg = rows(el, '.av-o-entry').filter((r) => r.querySelector('.av-sb-dot, .av-sb-st'))
    expect(unch.length).toBeGreaterThan(0)
    expect(chg.length).toBeGreaterThan(0)
    for (const r of unch) expect(r.classList.contains('av-o-unch')).toBe(true)
    for (const r of chg) expect(r.classList.contains('av-o-unch')).toBe(false)
    sb.setFilter({ changedOnly: true })
    expect(rows(el, '.av-o-entry').map(rowText)).not.toContain('POST Create LP')
    expect(btn.classList.contains('av-sb-on')).toBe(false)
    // documentation of one version: no marks, no filter button
    sb.setMode('after')
    expect(el.querySelector('.av-sb-filter')!.hasAttribute('hidden')).toBe(true)
    // documentation: nothing is grey
    expect(el.querySelector('.av-o-unch')).toBeNull()
    expect(rowText(el.querySelector('.av-o-ovw')!)).toBe('Overview')
  })

  it('a large outline: a virtual list, search per keystroke', async () => {
    const paths: Record<string, any> = {}
    for (let i = 0; i < 1500; i++)
      paths[`/v1/res${i % 60}/items${i}/{id}`] = {
        get: { tags: [`tag${i % 60}`], summary: `Get item ${i}` },
        put: { tags: [`tag${i % 60}`], summary: `Put item ${i}` },
        post: { tags: [`tag${i % 60}`], summary: `Post item ${i}` },
        delete: { tags: [`tag${i % 60}`], summary: `Delete item ${i}` },
      }
    const s = await session({ document: { openapi: '3.1.0', info: { title: 'Big', version: '1' }, paths } })
    const { el, sb } = sidebarOn(s)
    expect(el.querySelector<HTMLInputElement>('.av-search')!.placeholder).toBe('Search 6,000 endpoints')
    const input = el.querySelector<HTMLInputElement>('.av-search')!
    // "item" matches every entry: every folder opens, 6,060 rows, a few dozen in the DOM
    const t0 = performance.now()
    typeIn(input, 'item')
    const ms = performance.now() - t0
    await frames()
    const drawn = el.querySelectorAll('.av-o-group, .av-o-entry').length
    expect(drawn).toBeGreaterThan(10)
    expect(drawn).toBeLessThan(80)
    const vp = el.querySelector<HTMLElement>('[role="tree"]') as HTMLElement & { __scroller: { contentHeight?: number } }
    expect(el.querySelector('.av-stack')).toBeTruthy()
    expect(vp.querySelector('.av-o-entry')).toBeTruthy()
    expect(ms).toBeLessThan(1000)
    typeIn(input, 'item 1234')
    expect(rows(el, '.av-o-entry').map(rowText)).toEqual([
      'GET Get item 1234',
      'PUT Put item 1234',
      'POST Post item 1234',
      'DEL Delete item 1234',
    ])
    // an entry far down selected, then the overview: its row (the first) comes back into view
    typeIn(input, '')
    sb.select('DELETE /v1/res59/items1499/{id}')
    await frames()
    expect(el.querySelector('.av-o-ovw')).toBeNull()
    sb.select(undefined)
    await frames()
    const ovw = el.querySelector<HTMLElement>('.av-o-ovw')!
    expect(ovw.classList.contains('av-o-sel')).toBe(true)
  })
})

describe('the sidebar in the main viewer', () => {
  it('selection, the overview, and one source of truth for the change types', async () => {
    const s = await compare('openapi')
    const el = host()
    el.style.height = '700px'
    const v = createViewer(el, { session: s, routing: 'none' })
    cleanups.push(() => v.destroy())
    await until(() => el.querySelectorAll('.av-o-entry').length > 0)
    const entry = el.querySelector<HTMLElement>('.av-o-entry')!
    entry.click()
    await until(() => !!v.state().entry)
    expect(el.querySelector('.av-o-sel')).toBeTruthy()
    el.querySelector<HTMLElement>('.av-o-ovw')!.click()
    expect(v.state().entry).toBeUndefined()
    expect(el.querySelector('.av-o-ovw')!.classList.contains('av-o-sel')).toBe(true)
    // the popover's severities are the viewer's filters
    el.querySelector<HTMLButtonElement>('.av-sb-filter')!.click()
    el.querySelector<HTMLInputElement>('.av-sb-pop input[name="severity"][value="breaking"]')!.click()
    expect(v.state().filters).toEqual(['breaking'])
    v.setFilters(['risky', 'deprecated'])
    expect(el.querySelector<HTMLInputElement>('.av-sb-pop input[value="risky"]')!.checked).toBe(true)
    expect(el.querySelector<HTMLInputElement>('.av-sb-pop input[value="breaking"]')!.checked).toBe(false)
    v.setFilters([...['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified']] as never)
    expect([...el.querySelectorAll<HTMLInputElement>('.av-sb-pop input[name="severity"]')].some((x) => x.checked)).toBe(false)
    // documentation mode: an entry opened from outside reveals its folders
    v.navigate({ mode: 'after', entry: 'GET /pets/{petId}' })
    await until(() => [...el.querySelectorAll('.av-o-sel')].length === 1)
    expect(el.querySelector<HTMLElement>('.av-o-sel')!.title).toContain('/pets/{petId}')
  })
})

export type { Sidebar }

describe('the Flat grouping', () => {
  it('OpenAPI: one list, no folders: endpoints by path then method, then webhooks, then schemas by title', async () => {
    const t = await treeOf({ document: trading() }, 'flat')
    expect(t.grouping).toBe('flat')
    expect(t.roots).toEqual([])
    expect(t.loose.map((l) => l.e.kind)).toEqual([...Array(10).fill('operation'), 'webhook', ...Array(5).fill('schema')])
    const eps = t.loose.filter((l) => l.e.kind === 'operation')
    expect(eps.map((l) => `${l.badge} ${l.path}`)).toEqual([
      'GET /api/v1/admin/users/{id}/roles',
      'GET /api/v1/core/symbols',
      'GET /api/v1/core/symbols/{id}',
      'GET /api/v1/health',
      'GET /api/v1/lps',
      'POST /api/v1/lps',
      'GET /api/v1/lps/{lpId}',
      'DEL /api/v1/lps/{lpId}',
      'GET /api/v1/lps/{lpId}/symbols',
      'PUT /api/v1/lps/{lpId}/symbols',
    ])
    // an entry under two tags is listed once
    expect(new Set(eps.map((l) => l.id)).size).toBe(eps.length)
    expect(t.count).toBe(11)
    const schemas = t.loose.filter((l) => l.e.kind === 'schema').map((l) => l.e.title)
    expect(schemas).toEqual([...schemas].sort())
  })

  it('the other formats: one list, no folders, each kind in turn sorted by title', async () => {
    const sortedRuns = (t: SidebarTree, kinds: string[][]) => {
      let at = 0
      for (const ks of kinds) {
        const rest = t.loose.slice(at)
        const end = rest.findIndex((x) => !ks.includes(x.e.kind))
        const run = end < 0 ? rest : rest.slice(0, end)
        const titles = run.map((l) => l.e.title)
        expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })))
        at += run.length
      }
      expect(at).toBe(t.loose.length)
    }
    const asy = await treeOf(await ex('asyncapi').after(), 'flat')
    expect(asy.roots).toEqual([])
    expect(asy.loose[0]!.e.kind).toBe('async-operation')
    sortedRuns(asy, [['async-operation'], ['message'], ['schema']])
    const gql = await treeOf(await ex('graphql').after(), 'flat')
    expect(gql.roots).toEqual([])
    expect(new Set(gql.loose.filter((l) => l.e.kind === 'graphql-field').map((l) => l.badge))).toEqual(new Set(['QUERY', 'MUT']))
    sortedRuns(gql, [['graphql-field'], ['type']])
    const proto = await treeOf(await ex('proto').after(), 'flat')
    expect(proto.roots).toEqual([])
    sortedRuns(proto, [['rpc'], ['messages', 'enums', 'extensions']])
  })

  it('the sidebar: Flat in the view options menu, kept through a refresh, its rows', async () => {
    const s = await session({ document: trading() })
    const { el, sb } = sidebarOn(s, { grouping: 'flat' })
    expect(sb.grouping).toBe('flat')
    // no folders: the endpoints, the webhook, the schemas
    expect(el.querySelectorAll('.av-o-group').length).toBe(0)
    expect(rows(el).map(rowText)).toEqual(expect.arrayContaining(['GET Health check']))
    sb.refresh()
    expect(sb.grouping).toBe('flat')
    sb.setGrouping('tag')
    el.querySelector<HTMLButtonElement>('.av-sb-more')!.click()
    const items = [...el.querySelectorAll<HTMLButtonElement>('.av-sb-menu [role="menuitemradio"]')]
    expect(items.map((b) => b.textContent)).toEqual(['Tags', 'Paths', 'Flat'])
    items[2]!.click()
    expect(sb.grouping).toBe('flat')
  })
})

describe('the search line', () => {
  it('the filter and view options buttons sit beside the search field, not in it', async () => {
    const s = await compare('openapi')
    const { el } = sidebarOn(s)
    const bar = el.querySelector<HTMLElement>('.av-sb-bar')!
    const field = bar.querySelector<HTMLElement>('.av-sb-search')!
    // in the field: the input and its clear button (shown while it has text), nothing else
    expect([...field.querySelectorAll('button')].map((b) => b.className)).toEqual(['av-sb-clear'])
    expect(field.querySelector('input.av-search')).toBeTruthy()
    const kids = [...bar.children].map((c) => c.className)
    expect(kids).toEqual(['av-sb-search', 'av-sb-btn av-sb-filter', 'av-sb-btn av-sb-more'])
    const filter = bar.querySelector<HTMLButtonElement>('.av-sb-filter')!
    const more = bar.querySelector<HTMLButtonElement>('.av-sb-more')!
    expect(filter.hidden).toBe(false)
    expect(filter.getAttribute('aria-haspopup')).toBe('dialog')
    expect(filter.getAttribute('aria-label')).toBe('Filter changes')
    expect(more.hidden).toBe(false)
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    expect(more.getAttribute('aria-label')).toBe('View options')
    // documentation: no filter button, the view options stay
    const d = sidebarOn(await session(await ex('openapi').after()))
    expect(d.el.querySelector<HTMLButtonElement>('.av-sb-filter')!.hidden).toBe(true)
    expect(d.el.querySelector<HTMLButtonElement>('.av-sb-more')!.hidden).toBe(false)
  })
})

describe('the list scrollbar', () => {
  it('names the tree it scrolls: its aria-controls follows the tree id (phase-5 axe finding)', async () => {
    const d = sidebarOn(await session(await ex('openapi').after()))
    const tree = d.el.querySelector<HTMLElement>('[role="tree"]')!
    const bar = d.el.querySelector<HTMLElement>('.lb-mm[aria-controls]')
    expect(tree.id).toMatch(/-tree$/)
    expect(bar!.getAttribute('aria-controls')).toBe(tree.id)
    for (const el of d.el.querySelectorAll('[aria-controls]'))
      expect(document.getElementById(el.getAttribute('aria-controls')!)).not.toBeNull()
  })
})
