// "Show schemas" (`showSchemas`, default false): schemas, types and Protobuf messages hidden by default, a JSON Schema's
// definitions always listed (they are its entries); the sidebar's view options switch it, `setShowSchemas` too, and the
// stack, the outline's search and `outline()` follow. A hidden schema still opens by navigate; in a comparison, the
// operations keep the changes of the schemas they use. The old `hideSchemas` still works, inverted, with a warning.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { JSON_SCHEMA } from '../../../docs/.vitepress/examples/jsonschema-example'
import { multiSet } from '../../../docs/.vitepress/examples/multi-relations'
import { createSidebar } from '../../../src/dom/sidebar'
import { buildTree, buildWorkspaceTree, type SidebarTree } from '../../../src/dom/sidebar-tree'
import { createViewer } from '../../../src/dom/viewer'
import { stackItems } from '../../../src/dom/viewer/entry-pane'
import { createSession } from '../../../src/session/session'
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

const doc = (v2 = false) => ({
  openapi: '3.1.0',
  info: { title: 'Shop', version: '1' },
  paths: {
    '/pets': {
      get: {
        summary: 'List pets',
        responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } } },
      },
    },
  },
  components: {
    schemas: {
      Pet: { type: 'object', properties: { name: { type: 'string' }, tag: { $ref: '#/components/schemas/Tag' } } },
      Tag: { type: 'object', properties: { label: { type: v2 ? 'integer' : 'string' } } },
    },
  },
})

async function open(input: Parameters<ReturnType<typeof createSession>['load']>[0], o: Parameters<typeof createViewer>[1] = {}) {
  const session = createSession(undefined, { worker: false })
  cleanups.push(() => session.destroy())
  const el = host()
  el.style.height = '800px'
  const v = createViewer(el, { session, routing: 'none', ...o })
  cleanups.push(() => v.destroy())
  await session.load(input)
  await until(() => !!el.querySelector('.av-outline .av-o-entry'))
  return { v, el, session }
}
const rows = (el: HTMLElement) =>
  [...el.querySelectorAll<HTMLElement>('.av-outline .av-o-group, .av-outline .av-o-entry')].map((r) =>
    r.textContent!.replace(/\s+/g, ' ').trim(),
  )
const bars = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.av-stack-list .av-stk-i')].map((x) => x.dataset.id!)

describe('Show schemas', () => {
  it('OpenAPI: hidden by default; the view options and setShowSchemas list them again, the stack follows', async () => {
    const { v, el } = await open({ document: doc() }, { pane: 'stacked' })
    await until(() => bars(el).includes('GET /pets'))
    expect(rows(el).some((r) => r.startsWith('Schemas'))).toBe(false)
    expect(bars(el).filter((id) => id.startsWith('schema'))).toEqual([])
    expect(v.outline()!.showSchemas).toBe(false)
    // the reader: "Show schemas" in the view options
    el.querySelector<HTMLButtonElement>('.av-sb-more')!.click()
    const item = el.querySelector<HTMLElement>('.av-sb-menu [role="menuitemcheckbox"]')!
    expect(item.getAttribute('aria-checked')).toBe('false')
    item.click()
    await until(() => bars(el).includes('schema Pet'))
    expect(rows(el).some((r) => r.startsWith('Schemas'))).toBe(true)
    expect(v.outline()!.showSchemas).toBe(true)
    // the host
    v.setShowSchemas(false)
    await until(() => !bars(el).includes('schema Pet'))
    expect(rows(el).some((r) => r.startsWith('Schemas'))).toBe(false)
    expect(v.outline()!.showSchemas).toBe(false)
  })

  it('hidden, a schema still opens by navigate; the outline search leaves it out', async () => {
    const { v, el } = await open({ document: doc() })
    v.navigate({ entry: 'schema Pet' })
    await until(() => v.state().entry === 'schema Pet' && !!el.querySelector('.av-entry-head'))
    const search = el.querySelector<HTMLInputElement>('.av-search')!
    search.value = 'pet'
    search.dispatchEvent(new Event('input', { bubbles: true }))
    await until(() => rows(el).length > 0)
    expect(rows(el).some((r) => r.includes('List pets'))).toBe(true)
    expect(rows(el).some((r) => r === 'OBJ Pet')).toBe(false)
  })

  it('showSchemas: true lists them; a JSON Schema lists its definitions whatever the option', async () => {
    const shown = await open({ document: doc() }, { showSchemas: true })
    expect(rows(shown.el).some((r) => r.startsWith('Schemas'))).toBe(true)
    expect(shown.v.outline()!.showSchemas).toBe(true)
    const js = await open({
      document: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', $defs: { A: { type: 'string' } } },
    })
    expect(js.v.outline()!.showSchemas).toBe(true)
    expect(rows(js.el).some((r) => r.includes('A'))).toBe(true)
  })

  it('the deprecated hideSchemas and setHideSchemas: the opposite value, one warning each', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { v, el } = await open({ document: doc() }, { hideSchemas: false })
      expect(rows(el).some((r) => r.startsWith('Schemas'))).toBe(true)
      expect(v.outline()).toMatchObject({ showSchemas: true, hideSchemas: false })
      v.setHideSchemas(true)
      v.setHideSchemas(true)
      expect(v.outline()).toMatchObject({ showSchemas: false, hideSchemas: true })
      const said = warn.mock.calls.map((c) => String(c[0]))
      expect(said.filter((m) => m.includes('`createViewer.hideSchemas`'))).toHaveLength(1)
      expect(said.filter((m) => m.includes('`viewer.setHideSchemas`'))).toHaveLength(1)
      // the new name wins over the old one
      const both = await open({ document: doc() }, { showSchemas: false, hideSchemas: false })
      expect(both.v.outline()!.showSchemas).toBe(false)
    } finally {
      warn.mockRestore()
    }
  })

  it('a comparison: the operation keeps the changes of the schemas it uses while they are hidden', async () => {
    const { v, session } = await open({ before: { document: doc() }, after: { document: doc(true) } })
    expect(v.outline()!.showSchemas).toBe(false)
    const groups = (await session.changes(['GET /pets'])).get('GET /pets')!
    expect(groups.map((g) => `${g.type} ${g.path.replace(/^.*\/properties\/tag/, '…/tag')}`)).toEqual([
      'breaking …/tag/properties/label/type',
    ])
    expect(session.info!.summary!.entries.get('GET /pets')!.status).toBe('changed')
  })
})

// ------------------------------------------------------------------------------------------------ wrappers and files

describe('schemas hidden: no wrappers left around one kind, no empty file', () => {
  const ex = (id: string) => [...EXAMPLES, ...JSON_SCHEMA].find((e) => e.id === id)!
  const sess = async (input: Parameters<ReturnType<typeof createSession>['load']>[0]) => {
    const s = createSession(input, { worker: false })
    cleanups.push(() => s.destroy())
    await s.whenReady()
    return s
  }
  const labels = (t: SidebarTree) => t.roots.map((f) => f.label)
  const tree = async (id: string, grouping: string, hideSchemas?: boolean) =>
    buildTree({ outline: (await sess(await ex(id).after())).outline()!, grouping, ...(hideSchemas !== undefined ? { hideSchemas } : {}) })

  it('the section of the operations (Endpoints, Operations, Fields, RPCs) goes: its entries at the top level', async () => {
    const oas = await tree('openapi', 'flat', true)
    expect(labels(oas)).not.toContain('Endpoints')
    expect(oas.loose.length).toBeGreaterThan(0)
    expect(oas.loose.every((l) => l.e.kind === 'operation')).toBe(true)
    // shown, the operations are in their section (Paths), and Flat has none
    expect(labels(await tree('openapi', 'path', false))).toContain('Schemas')
    // the groupings (tags, paths) stay: they are not a wrapper
    expect((await tree('openapi', 'tag', true)).roots.length).toBeGreaterThan(0)

    const asy = await tree('asyncapi', 'kind', true)
    expect(labels(asy)).toEqual([])
    expect(asy.loose.every((l) => l.e.kind === 'async-operation')).toBe(true)
    expect(labels(await tree('asyncapi', 'kind', false))).toEqual(['Operations', 'Messages'])

    const gql = await tree('graphql', 'flat', true)
    expect(labels(gql)).toEqual([])
    expect(gql.loose.every((l) => l.e.kind === 'graphql-field')).toBe(true)
    expect(labels(await tree('graphql', 'kind', true))).toEqual(expect.arrayContaining(['Queries', 'Mutations']))

    const rpcs = await tree('proto', 'flat', true)
    expect(labels(rpcs)).toEqual([])
    expect(rpcs.loose.every((l) => l.badge === 'RPC')).toBe(true)
  })

  it('one section alone has no wrapper: a document of messages only, of schemas only', async () => {
    const msgs = buildTree({
      outline: (
        await sess({ proto: { 'a.proto': 'syntax = "proto3";\nmessage A { string id = 1; }\nenum E { E_UNSPECIFIED = 0; }\n' } })
      ).outline()!,
      hideSchemas: false,
    })
    expect(msgs.roots).toEqual([])
    expect(msgs.loose.map((l) => l.badge).sort()).toEqual(['ENUM', 'MSG'])
    const schemasOnly = {
      openapi: '3.1.0',
      info: { title: 'S', version: '1' },
      paths: {},
      components: { schemas: { A: { type: 'object' } } },
    }
    const sch = buildTree({ outline: (await sess({ document: schemasOnly })).outline()!, hideSchemas: false })
    expect(sch.roots).toEqual([])
    expect(sch.loose.map((l) => l.e.title)).toEqual(['A'])
  })

  it('Protobuf: "Show messages", hidden by default; on, the messages and enums have their section', async () => {
    const on = await tree('proto', 'service', false)
    expect(on).toMatchObject({ schemasHidden: false, schemasNoun: 'messages' })
    expect(labels(on).at(-1)).toBe('Messages')
    expect(on.roots.at(-1)!.leaves.map((l) => l.badge)).toEqual(expect.arrayContaining(['MSG', 'ENUM']))
    const off = await tree('proto', 'service')
    expect(off.schemasHidden).toBe(true)
    expect(labels(off)).not.toContain('Messages')
    expect(off.all.every((l) => l.e.kind === 'rpc')).toBe(true)
    // the services are the grouping: they stay
    expect(off.roots.length).toBeGreaterThan(0)
    expect((await tree('openapi', 'path')).schemasNoun).toBe('schemas')

    // the sidebar's menu names it
    const s = await sess(await ex('proto').after())
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s })
    cleanups.push(() => sb.destroy())
    el.querySelector<HTMLElement>('.av-sb-more')!.click()
    const item = el.querySelector<HTMLElement>('[data-schemas]')!
    expect(item.textContent).toBe('Show messages')
    expect(item.getAttribute('aria-checked')).toBe('false')
    expect([...el.querySelectorAll('.av-o-group')].map((g) => g.textContent)).not.toEqual(
      expect.arrayContaining([expect.stringContaining('Messages')]),
    )
    item.click()
    expect(el.querySelector('[data-schemas]')!.getAttribute('aria-checked')).toBe('true')
    expect([...el.querySelectorAll('.av-o-group')].map((g) => g.textContent)).toEqual(
      expect.arrayContaining([expect.stringContaining('Messages')]),
    )
  })

  it('a workspace: a file with every entry hidden goes, in the sidebar and the stack', async () => {
    const set = multiSet('multi-proto-separate')!
    const s = await sess({ files: set.after() })
    const tree = (hideSchemas?: boolean) =>
      buildWorkspaceTree({
        files: s.info!.files!,
        outlineOf: (f) => s.outline('after', f),
        ...(hideSchemas !== undefined ? { hideSchemas } : {}),
      })
    const on = tree(false)
    expect(on.schemasNoun).toBe('messages')
    expect(on.roots.map((f) => f.label)).toEqual(expect.arrayContaining(['money.proto', 'pagination.proto']))
    // a file of messages only: no Messages wrapper, its messages right under the file; a file with services keeps it
    const money = on.roots.find((f) => f.label === 'money.proto')!
    expect(money.folders).toEqual([])
    expect(money.leaves.map((l) => l.badge)).toEqual(['MSG'])
    expect(on.roots.find((f) => f.label === 'orders.proto')!.folders.map((f) => f.label)).toContain('Messages')
    // Flat: one list per file, no wrapper of any kind
    const flat = buildWorkspaceTree({
      files: s.info!.files!,
      outlineOf: (f) => s.outline('after', f),
      grouping: 'flat',
      hideSchemas: false,
    })
    for (const f of flat.roots) expect(f.folders).toEqual([])
    const orders = flat.roots.find((f) => f.label === 'orders.proto')!.leaves
    expect(orders[0]!.badge).toBe('RPC')
    expect(orders.map((l) => l.badge)).toContain('MSG')
    const off = tree()
    expect(off.roots.map((f) => f.label)).not.toContain('money.proto')
    expect(off.roots.map((f) => f.label)).not.toContain('pagination.proto')
    expect(off.roots.map((f) => f.label)).toEqual(expect.arrayContaining(['orders.proto', 'billing.proto']))
    // no Messages section left in a file
    expect(off.roots.flatMap((f) => f.folders.map((x) => x.label))).not.toContain('Messages')
    const items = (hideSchemas?: boolean) =>
      stackItems(
        {
          session: s,
          mode: () => 'after',
          lines: () => ({ view: 'side-by-side' }),
          opened: () => new Set(),
          grouping: () => 'service',
          onError: () => {},
          hideSchemas,
        },
        s.outline('after'),
      )
        .filter((i) => i.band)
        .map((i) => i.band!.title)
    expect(items(false)).toEqual(expect.arrayContaining(['money.proto']))
    expect(items()).not.toContain('money.proto')
    expect(items()).toEqual(expect.arrayContaining(['orders.proto', 'billing.proto']))

    // OpenAPI files: a library of schemas only goes by default
    const oas = await sess({ files: multiSet('multi-openapi-shared')!.after() })
    const ws = buildWorkspaceTree({ files: oas.info!.files!, outlineOf: (f) => oas.outline('after', f) })
    expect(ws.schemasHidden).toBe(true)
    expect(ws.roots.map((f) => f.label)).not.toContain('common.yaml')
    expect(
      buildWorkspaceTree({ files: oas.info!.files!, outlineOf: (f) => oas.outline('after', f), hideSchemas: false }).roots.map(
        (f) => f.label,
      ),
    ).toContain('common.yaml')
  })
})
