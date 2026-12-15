// Touch density (api-viewer-next#008 Phase 5, design.md T-07, D-19, D-20): the lists with fixed row heights read them
// from the tokens on the root (`--av-tree-row-h` and the others), at each build and again when `(pointer: coarse)`
// changes; without tokens the heights are the ones of 0.3.5 (26 / 26 / 34 / 32 / 28). A change path set to 'tooltip'
// is drawn inline where `(hover: none)`, in the changes bar's list and in the overview's change rows.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createChangesBar } from '../../../src/dom/changes-bar'
import type { ChangeGroup } from '../../../src/core/types'
import { createSidebar } from '../../../src/dom/sidebar'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'
import type { VirtualList } from '../../../src/dom/virtual-list'

type VirtualListOptions = ConstructorParameters<typeof VirtualList>[0]

// the lists as the components built them (by label): the last one holds the heights now in use
const built = new Map<string, VirtualListOptions[]>()
vi.mock('../../../src/dom/virtual-list', async (original) => {
  const m = await original<typeof import('../../../src/dom/virtual-list')>()
  class Spy extends m.VirtualList {
    constructor(o: VirtualListOptions) {
      super(o)
      if (o.label) built.set(o.label, [...(built.get(o.label) ?? []), o])
    }
  }
  return { ...m, VirtualList: Spy }
})
/** the height of row `i` of the list labelled `label`, as its latest build has it */
const heightOf = (label: string, i: number) => built.get(label)!.at(-1)!.heights().heightOf(i)

/** matchMedia whose queries the test flips; one list per query for the whole file, as `watchMedia` keeps one */
const lists = new Map<string, { media: string; matches: boolean; cbs: Set<(e: { matches: boolean }) => void> } & Record<string, unknown>>()
function list(q: string) {
  let l = lists.get(q)
  if (!l) {
    const cbs = new Set<(e: { matches: boolean }) => void>()
    l = {
      media: q,
      matches: false,
      cbs,
      addEventListener: (_: string, cb: (e: { matches: boolean }) => void) => cbs.add(cb),
      removeEventListener: (_: string, cb: (e: { matches: boolean }) => void) => cbs.delete(cb),
    }
    lists.set(q, l)
  }
  return l
}
const media = {
  set(q: '(pointer: coarse)' | '(hover: none)', on: boolean) {
    const l = list(q)
    l.matches = on
    for (const cb of [...l.cbs]) cb({ matches: on })
  },
}

const TOKENS = {
  '--av-tree-row-h': '44px',
  '--av-change-row-h': '44px',
  '--av-ovt-entry-h': '44px',
  '--av-ovt-group-h': '40px',
  '--av-ovt-cols-h': '44px',
  '--av-ovt-change-h': '44px',
}
const setTokens = (on: boolean) => {
  for (const [k, v] of Object.entries(TOKENS)) {
    if (on) document.documentElement.style.setProperty(k, v)
    else document.documentElement.style.removeProperty(k)
  }
}

/**
 * happy-dom does not inherit custom properties: a custom property read through getComputedStyle comes from the nearest
 * element (itself or an ancestor) that sets it inline, as the cascade would give it, so the tokens set on the root
 * reach whichever element a list reads them from (`cssPx`).
 */
function inheritCustomProperties() {
  const real = window.getComputedStyle.bind(window)
  vi.stubGlobal('getComputedStyle', (el: Element, pseudo?: string | null) => {
    const cs = real(el, pseudo)
    return new Proxy(cs, {
      get(t, k) {
        if (k === 'getPropertyValue')
          return (name: string) => {
            if (name.startsWith('--'))
              for (let e: Element | null = el; e; e = e.parentElement) {
                const v = (e as HTMLElement).style?.getPropertyValue(name)
                if (v) return v
              }
            return t.getPropertyValue(name)
          }
        const v = Reflect.get(t, k, t)
        return typeof v === 'function' ? v.bind(t) : v
      },
    })
  })
}

const cleanups: (() => void)[] = []
beforeEach(() => {
  inheritCustomProperties()
  built.clear()
  localStorage.clear()
  lists.clear()
  vi.stubGlobal('matchMedia', (q: string) => list(q))
  setTokens(false)
})
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  setTokens(false)
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
  localStorage.clear()
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

const shop = (version = '1.0.0', changed = false) => ({
  openapi: '3.1.0',
  info: { title: 'Shop', version },
  tags: [{ name: 'Orders' }],
  paths: {
    '/orders': {
      get: { tags: ['Orders'], summary: 'List orders' },
      post: { tags: ['Orders'], summary: 'Create order', ...(changed ? { deprecated: true } : {}) },
    },
    '/orders/{orderId}': {
      get: {
        tags: ['Orders'],
        operationId: 'getOrder',
        parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: changed ? 'string' : 'integer' } }],
      },
    },
  },
})
async function session(): Promise<Session> {
  const s = createSession({ before: { document: shop() }, after: { document: shop('2.0.0', true) }, labels: ['1', '2'] }, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}

const groups = ['a', 'b', 'c', 'd'].map((k, i) => ({
  key: k,
  type: 'breaking',
  action: 'replace',
  description: `change ${k}`,
  scope: '',
  count: 1,
  path: `/p/${i}`,
  pointers: [`/p/${i}`],
})) as unknown as ChangeGroup[]
const barData = { status: 'changed' as const, counts: [4, 0, 0, 0, 0, 0], groups, position: { position: 1, total: 4 } }
/** the open change list's box height is `rows * row height + 2` (the list's own rule), so it reads the row height */
const bar = async (changePath?: 'tooltip' | 'inline' | 'none') => {
  const h = host()
  const b = createChangesBar(h, { expanded: true, ...(changePath ? { changePath } : {}) })
  b.update(barData)
  cleanups.push(() => b.destroy?.())
  // the list draws its rows in the frame after it is built
  await until(() => !!b.root.querySelector('.av-group'))
  return { h, b }
}
const listBox = (b: { root: HTMLElement }) => b.root.querySelector<HTMLElement>('.av-glist')!
const boxH = (b: { root: HTMLElement }) => parseFloat(listBox(b).style.height)

async function overviewOf() {
  const el = host()
  el.style.height = '600px'
  const v = createViewer(el, { session: await session(), routing: 'none', showSchemas: false, grouping: 'tag' })
  cleanups.push(() => v.destroy())
  await until(() => el.querySelectorAll('.av-ovt-entry').length > 0)
  return { el, v }
}
const idx = (el: Element, sel: string) => Number(el.querySelector<HTMLElement>(sel)!.dataset.i)
const openChanges = async (el: HTMLElement) => {
  el.querySelector<HTMLButtonElement>('.av-ovt-entry .av-ovt-x')!.click()
  await until(() => !!el.querySelector('.av-ovt-change'))
}

describe('T-07 touch density: rows from the tokens and the pointer', () => {
  it('t07 no tokens: the heights of 0.3.5 (26 / 26 / 34 / 32 / 28)', async () => {
    const s = await session()
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('[role="tree"] [data-i]'))
    expect(heightOf('Entries', 0)).toBe(26)

    expect(boxH((await bar()).b)).toBe(4 * 26 + 2)

    const { el: ov } = await overviewOf()
    await openChanges(ov)
    expect(heightOf('Overview', idx(ov, '.av-ovt-entry'))).toBe(34)
    expect(heightOf('Overview', idx(ov, '.av-ovt-group'))).toBe(32)
    expect(heightOf('Overview', idx(ov, '.av-ovt-cols'))).toBe(32)
    expect(heightOf('Overview', idx(ov, '.av-ovt-change'))).toBe(28)
  })

  it('t07 the tokens set on the root: the sidebar, the change list and the overview build with them', async () => {
    setTokens(true)
    media.set('(pointer: coarse)', true)
    const s = await session()
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('[role="tree"] [data-i]'))
    expect(heightOf('Entries', 0)).toBe(44)

    expect(boxH((await bar()).b)).toBe(4 * 44 + 2)

    const { el: ov } = await overviewOf()
    await openChanges(ov)
    expect(heightOf('Overview', idx(ov, '.av-ovt-entry'))).toBe(44)
    expect(heightOf('Overview', idx(ov, '.av-ovt-group'))).toBe(40)
    // the sort header is a touch target: --av-ovt-cols-h
    expect(heightOf('Overview', idx(ov, '.av-ovt-cols'))).toBe(44)
    expect(heightOf('Overview', idx(ov, '.av-ovt-change'))).toBe(44)
  })

  it('t07 the pointer changes: every list rebuilds with the heights of the tokens now set (and back)', async () => {
    media.set('(pointer: coarse)', false)
    const s = await session()
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('[role="tree"] [data-i]'))
    const { b } = await bar()
    const { el: ov } = await overviewOf()
    await openChanges(ov)
    expect(heightOf('Entries', 0)).toBe(26)
    expect(boxH(b)).toBe(4 * 26 + 2)
    expect(heightOf('Overview', idx(ov, '.av-ovt-entry'))).toBe(34)

    // a coarse pointer: the CSS (the section of `(pointer: coarse)`) sets the tokens, the lists read them again
    setTokens(true)
    media.set('(pointer: coarse)', true)
    await new Promise((r) => setTimeout(r, 50))
    expect(heightOf('Entries', 0)).toBe(44)
    expect(boxH(b)).toBe(4 * 44 + 2)
    expect(heightOf('Overview', idx(ov, '.av-ovt-entry'))).toBe(44)
    expect(heightOf('Overview', idx(ov, '.av-ovt-cols'))).toBe(44)

    setTokens(false)
    media.set('(pointer: coarse)', false)
    await new Promise((r) => setTimeout(r, 50))
    expect(heightOf('Entries', 0)).toBe(26)
    expect(boxH(b)).toBe(4 * 26 + 2)
    expect(heightOf('Overview', idx(ov, '.av-ovt-entry'))).toBe(34)
  })

  it('t07 hover: none draws a tooltip change path inline: the change list (a two-line row: max(2 x 26, row)) and the overview', async () => {
    media.set('(hover: none)', false)
    const fine = await bar('tooltip')
    expect(fine.b.root.querySelector('.av-cpath')).toBeNull()
    expect(boxH(fine.b)).toBe(4 * 26 + 2)

    media.set('(hover: none)', true)
    const touch = await bar('tooltip')
    expect(touch.b.root.querySelectorAll('.av-group-path .av-cpath').length).toBe(4)
    expect(boxH(touch.b)).toBe(4 * 52 + 2)
    // 'none' stays none; an inline path stays inline
    expect((await bar('none')).b.root.querySelector('.av-cpath')).toBeNull()
    expect((await bar('inline')).b.root.querySelectorAll('.av-cpath').length).toBe(4)

    // the overview's change rows (`.av-ovt-cp`), built while hover is none
    const { el } = await overviewOf()
    await openChanges(el)
    expect(el.querySelectorAll('.av-ovt-change .av-ovt-cp').length).toBeGreaterThan(0)
  })

  it('t07 hover: none changing: the open change list follows, back to a tooltip on a hover pointer', async () => {
    media.set('(hover: none)', false)
    const { b } = await bar('tooltip')
    expect(b.root.querySelector('.av-cpath')).toBeNull()
    media.set('(hover: none)', true)
    await new Promise((r) => setTimeout(r, 50))
    expect(b.root.querySelectorAll('.av-cpath').length).toBe(4)
    media.set('(hover: none)', false)
    await new Promise((r) => setTimeout(r, 50))
    expect(b.root.querySelector('.av-cpath')).toBeNull()
  })

  it('t07 hover: none changing: the overview rebuilds its open change rows with the paths inline, and back', async () => {
    media.set('(hover: none)', false)
    const { el } = await overviewOf()
    await openChanges(el)
    expect(el.querySelector('.av-ovt-change .av-ovt-cp')).toBeNull()
    media.set('(hover: none)', true)
    await until(() => el.querySelectorAll('.av-ovt-change .av-ovt-cp').length > 0)
    // the rows are rebuilt (the open entry stays open): every change row has its path inline
    const rows = el.querySelectorAll('.av-ovt-change')
    expect(rows.length).toBeGreaterThan(0)
    expect(el.querySelectorAll('.av-ovt-change .av-ovt-cp').length).toBe(rows.length)
    media.set('(hover: none)', false)
    await until(() => !el.querySelector('.av-ovt-change .av-ovt-cp'))
    expect(el.querySelectorAll('.av-ovt-change').length).toBeGreaterThan(0)
  })
})
