// Schema links and link rules in the shells (design.md D-11, D-12, D-13, D-15, D-17): clicks navigate or stay put,
// options and setters on the viewer, the embed and the element, problems reported through events, clamped
// descriptions with links, routable hrefs on hover or focus.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createDescriptions } from '../../../src/dom/descriptions'
import { createEmbed } from '../../../src/dom/embed'
import { defineApiViewer } from '../../../src/dom/element'
import type { LinkContext } from '../../../src/dom/links'
import { createViewer, type ViewerEvents } from '../../../src/dom/viewer'
import { writeRoute } from '../../../src/dom/viewer/routing'
import { createSession, type Session } from '../../../src/session/session'

const RULE = { pattern: '\\bBLR-\\d+\\b', href: 'https://yt.example.com/issue/$0' }
const OTHER = { pattern: '\\bXYZ-\\d+\\b', href: 'https://yt.example.com/issue/$0' }
const LONG = 'Filler words to make the description long. '.repeat(10)

const pets = (get = 'Returns `Pet` items, see BLR-11.') => ({
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1', description: 'The API of `Pet`, see BLR-11.' },
  paths: {
    '/pets': {
      get: {
        summary: 'List pets',
        description: get,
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
          tag: { type: 'string', description: 'The tag of a `Pet`, see BLR-11.' },
          kind: { type: 'string', enum: ['cat', 'dog'], description: 'Kind of `Pet`, see BLR-11.' },
        },
      },
    },
  },
})
const orders = {
  openapi: '3.0.3',
  info: { title: 'Orders', version: '1', description: 'Orders of `Order`, see BLR-12.' },
  paths: {
    '/orders': {
      get: { summary: 'List orders', description: 'Returns `Order`, see BLR-12.', responses: { '200': { description: 'ok' } } },
    },
  },
  components: { schemas: { Order: { type: 'object', description: 'An order.' } } },
}
const PROTO = 'syntax = "proto3";\npackage shop.v1;\nmessage Order { string id = 1; }\n'
const workspace = () => ({
  files: [
    { id: 'pets.yaml', path: 'pets.yaml', source: { document: pets('Returns `shop.v1.Order` items, see BLR-11.') } },
    { id: 'orders.proto', path: 'orders.proto', source: { proto: { 'orders.proto': PROTO } } },
  ],
})

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  history.replaceState(null, '', '#')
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
/** the links a reader sees (the overview's head stays in the DOM, hidden, while an entry is open) */
const all = (el: Element, sel: string) => [...el.querySelectorAll<HTMLAnchorElement>(sel)].filter((a) => a.getClientRects().length > 0)
const texts = (el: Element, sel: string) => all(el, sel).map((a) => a.textContent)
/** a click that reports whether the browser would follow it */
const click = (a: Element, init: MouseEventInit = {}) => {
  // the verdict is read on the document, then the default is stopped: the test DOM would really open an external link
  // (a request to its host) or follow a `#…` href in this page, where a browser opens a tab
  let followed = false
  const read = (ev: Event) => {
    followed = !ev.defaultPrevented
    ev.preventDefault()
  }
  document.addEventListener('click', read)
  a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ...init }))
  document.removeEventListener('click', read)
  return followed
}
const route = () => new URLSearchParams(location.hash.replace(/^#/, ''))
const entryOf = (s: Session, pointer: string, file?: string) =>
  [...s.outline('after', file)!.entries.values()].find((e) => e.pointer === pointer)!.id
const GET = '/paths/~1pets/get'

async function viewer(input: Parameters<Session['load']>[0], o: Partial<Parameters<typeof createViewer>[1]> = {}) {
  const s = await page(input)
  const el = host()
  const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true, ...o })
  cleanups.push(() => v.destroy())
  // navigate() before the first load does nothing: wait for it
  let ready = false
  v.on('ready', () => (ready = true))
  await until(() => ready)
  const links: LinkContext[] = []
  const nav: ViewerEvents['navigate'][] = []
  const errors: ViewerEvents['error'][] = []
  v.on('link', (l) => links.push(l))
  v.on('navigate', (n) => nav.push(n))
  v.on('error', (e) => errors.push(e))
  return { s, el, v, links, nav, errors }
}

describe('T-18 viewer: a schema link navigates', () => {
  it('t18 a click emits link with origin schema, opens the entry, navigates with push', async () => {
    const { s, el, v, links, nav } = await viewer({ document: pets() })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => all(el, '.lb-root a.lb-sl').length > 0)
    nav.length = 0
    const pet = entryOf(s, '/components/schemas/Pet')
    expect(click(all(el, '.lb-root a.lb-sl')[0]!)).toBe(false)
    expect(links.at(-1)).toMatchObject({ origin: 'schema', schema: { entry: pet }, entry: entryOf(s, GET) })
    expect(v.state().entry).toBe(pet)
    expect(nav.at(-1)).toMatchObject({ entry: pet, cause: 'user', how: 'push' })
  })

  it('t18 when onClick takes the link nothing navigates', async () => {
    const { s, el, v, links, nav } = await viewer({ document: pets() }, { links: { onClick: () => true } })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => all(el, '.lb-root a.lb-sl').length > 0)
    nav.length = 0
    expect(click(all(el, '.lb-root a.lb-sl')[0]!)).toBe(false)
    expect(links.at(-1)).toMatchObject({ origin: 'schema' })
    expect(v.state().entry).toBe(entryOf(s, GET))
    expect(nav).toHaveLength(0)
  })

  it('t18 a rule link says origin rule and opens in a new tab', async () => {
    const { s, el, v, links } = await viewer({ document: pets() }, { links: { rules: [RULE] } })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => all(el, 'a.lb-rl').length > 0)
    const a = all(el, 'a.lb-rl')[0]!
    expect(click(a)).toBe(true)
    expect(a.target).toBe('_blank')
    expect(links.at(-1)).toMatchObject({ origin: 'rule', href: 'https://yt.example.com/issue/BLR-11', text: 'BLR-11' })
  })
})

describe('T-19 cross-file under hash routing', () => {
  it('t19 a link to shop.v1.Order opens it in orders.proto; back returns to the pets entry', async () => {
    history.replaceState(null, '', '#')
    const { s, el, v } = await viewer(workspace(), { routing: 'hash' })
    v.navigate({ file: 'pets.yaml', entry: 'GET /pets' })
    await until(() => all(el, 'a.lb-sl').length > 0)
    const start = location.hash
    const order = entryOf(s, '/components/messages/shop.v1.Order', 'orders.proto')
    click(all(el, 'a.lb-sl')[0]!)
    await until(() => route().get('file') === 'orders.proto')
    expect(route().get('entry')).toBeTruthy()
    expect(v.state().entry).toBe(order)
    await until(() => !!el.querySelector('.lb-pane') && /Order/.test(el.textContent ?? ''))
    history.back()
    await until(() => location.hash === start)
    expect(route().get('file')).toBe('pets.yaml')
    await until(() => v.state().entry?.includes('GET /pets') === true)
  })
})

describe('T-21 every place a description renders', () => {
  const both = (el: Element) => [all(el, 'a.lb-sl').length, all(el, 'a.lb-rl').length]

  it('t21 a field and an enum value of the open schema', async () => {
    const { s, el, v } = await viewer({ document: pets() }, { links: { rules: [RULE] } })
    v.navigate({ entry: entryOf(s, '/components/schemas/Pet') })
    await until(() => all(el, 'a.lb-rl').length >= 2)
    const rows = [...el.querySelectorAll('.lb-r')].filter((r) => r.querySelector('a.lb-sl') && r.querySelector('a.lb-rl'))
    expect(rows.length).toBeGreaterThanOrEqual(2)
  })

  it('t21 the overview head', async () => {
    const { el } = await viewer({ document: pets() }, { links: { rules: [RULE] } })
    await until(() => !!el.querySelector('.av-ov-desc a.lb-sl'))
    expect(el.querySelector('.av-ov-desc a.lb-rl')).not.toBeNull()
    expect(el.querySelector('.av-ov-desc')!.matches('.av-md')).toBe(true)
  })

  it('t21 a stacked item of another file', async () => {
    const { el } = await viewer(
      {
        files: [
          { id: 'pets.yaml', path: 'pets.yaml', source: { document: pets() } },
          { id: 'orders.yaml', path: 'orders.yaml', source: { document: orders } },
        ],
      },
      { pane: 'stacked', expand: 'all', links: { rules: [RULE] } },
    )
    await until(() => all(el, '.av-stk-i a.lb-sl').some((a) => a.getAttribute('data-entry')?.startsWith('orders.yaml:')))
    const inOrders = [...el.querySelectorAll('.av-stk-i')].filter((i) => (i as HTMLElement).dataset.id?.startsWith('orders.yaml:'))
    expect(inOrders.length).toBeGreaterThan(0)
    expect(inOrders.some((i) => i.querySelector('a.lb-sl') && i.querySelector('a.lb-rl'))).toBe(true)
  })

  // by words (the default) inline is one merged text: the unchanged schema link once; whole texts: once per side
  const compared =
    (layout: 'side-by-side' | 'inline', disableWordDiff = false) =>
    async () => {
      const { s, el, v } = await viewer(
        { before: { document: pets('Returns `Pet` (old), see BLR-11.') }, after: { document: pets('Returns `Pet` (new), see BLR-12.') } },
        { layout, links: { rules: [RULE] }, disableWordDiff },
      )
      const get = [...s.outline('diff')!.entries.values()].find((e) => e.pointer === GET)!.id
      v.navigate({ entry: get })
      await until(() => all(el, 'a.lb-rl').length >= 2)
      const text = all(el, 'a.lb-rl').map((a) => a.textContent)
      expect(text).toContain('BLR-11')
      expect(text).toContain('BLR-12')
      expect(all(el, 'a.lb-sl').length).toBeGreaterThanOrEqual(layout === 'inline' && !disableWordDiff ? 1 : 2)
    }
  it('t21 a comparison side by side, both sides', compared('side-by-side'))
  it('t21 a comparison inline, by words', compared('inline'))
  it('t21 a comparison inline, whole old and new', compared('inline', true))
  it('t21 a comparison side by side, whole texts', compared('side-by-side', true))

  it('t21 the embed: a schema link emits link kind type and does not navigate', async () => {
    const s = await page({ document: pets() })
    const el = host()
    const seen: any[] = []
    const e = createEmbed(el, { session: s, pointer: `#${GET}`, links: { rules: [RULE] } })
    cleanups.push(() => e.destroy())
    e.on('link', (l) => seen.push(l))
    await until(() => all(el, 'a.lb-sl').length > 0)
    expect(both(el)).toEqual([expect.any(Number), expect.any(Number)])
    expect(all(el, 'a.lb-rl').length).toBeGreaterThan(0)
    const lines = el.innerHTML
    expect(click(all(el, 'a.lb-sl')[0]!)).toBe(false)
    const pet = entryOf(s, '/components/schemas/Pet')
    expect(seen.at(-1)).toMatchObject({ kind: 'type', entry: pet, pointer: '#/components/schemas/Pet' })
    expect(el.innerHTML).toBe(lines)
  })

  it('t21 <api-viewer>: av-link is cancelable and cancelling it stops the navigation', async () => {
    defineApiViewer()
    const s = await page({ document: pets() })
    const el = document.createElement('api-viewer') as HTMLElement & { session?: Session; linkRules?: unknown }
    el.setAttribute('pane', 'stacked')
    el.setAttribute('expand', 'all')
    el.setAttribute('hide-sidebar', '')
    el.session = s
    el.linkRules = [RULE]
    document.body.append(el)
    cleanups.push(() => el.remove())
    let cancel = true
    const nav: unknown[] = []
    const seen: any[] = []
    el.addEventListener('av-link', (ev) => {
      seen.push((ev as CustomEvent).detail)
      if (cancel) ev.preventDefault()
    })
    el.addEventListener('av-navigate', (ev) => nav.push((ev as CustomEvent).detail))
    await until(() => all(el, 'a.lb-sl').length > 0 && all(el, 'a.lb-rl').length > 0)
    await new Promise((r) => setTimeout(r, 50))
    nav.length = 0
    click(all(el, 'a.lb-sl')[0]!)
    expect(seen.at(-1)).toMatchObject({ origin: 'schema' })
    await new Promise((r) => setTimeout(r, 50))
    expect(nav).toHaveLength(0)
    cancel = false
    click(all(el, 'a.lb-sl')[0]!)
    await until(() => nav.length > 0)
  })
})

describe('T-22 options on each shell and their setters', () => {
  it('t22 the viewer: rules at creation; setLinks shows a new rule in the open lines (the cache was cleared)', async () => {
    const { s, el, v } = await viewer({ document: pets('See BLR-11 and XYZ-5.') }, { links: { rules: [RULE] } })
    v.navigate({ entry: entryOf(s, GET) })
    // the Pet schema drawn in the response has BLR-11 in its fields' descriptions too
    await until(() => all(el, 'a.lb-rl').length > 0)
    expect(new Set(texts(el, 'a.lb-rl'))).toEqual(new Set(['BLR-11']))
    v.setLinks({ rules: [RULE, OTHER] })
    await until(() => texts(el, 'a.lb-rl').includes('XYZ-5'))
    expect(new Set(texts(el, 'a.lb-rl'))).toEqual(new Set(['BLR-11', 'XYZ-5']))
    v.setLinks({ rules: [RULE], disableSchemaLinks: true })
    await until(() => !texts(el, 'a.lb-rl').includes('XYZ-5'))
    expect(new Set(texts(el, 'a.lb-rl'))).toEqual(new Set(['BLR-11']))
    expect(all(el, 'a.lb-sl')).toHaveLength(0)
  })

  it('t22 setLinks keeps working after a click handler was installed: onClick of the new options is used', async () => {
    const { s, el, v, links } = await viewer({ document: pets() })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => all(el, '.lb-root a.lb-sl').length > 0)
    v.setLinks({ onClick: () => true })
    click(all(el, '.lb-root a.lb-sl')[0]!)
    expect(v.state().entry).toBe(entryOf(s, GET))
    expect(links.at(-1)).toMatchObject({ origin: 'schema' })
  })

  it('t22 the embed: rules at creation and setLinks', async () => {
    const s = await page({ document: pets('See BLR-11 and XYZ-5.') })
    const el = host()
    const e = createEmbed(el, { session: s, pointer: `#${GET}`, links: { rules: [RULE] } })
    cleanups.push(() => e.destroy())
    await until(() => all(el, 'a.lb-rl').length > 0)
    expect(texts(el, 'a.lb-rl')).not.toContain('XYZ-5')
    e.setLinks({ rules: [RULE, OTHER] })
    await until(() => texts(el, 'a.lb-rl').includes('XYZ-5'))
  })

  const element = async (attrs: Record<string, string>, props: { linkRules?: unknown } = {}) => {
    defineApiViewer()
    const s = await page({ document: pets('See BLR-11 and XYZ-5, `Pet`.') })
    const el = document.createElement('api-viewer') as HTMLElement & { session?: Session; linkRules?: unknown }
    el.setAttribute('pointer', `#${GET}`)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    el.session = s
    Object.assign(el, props)
    document.body.append(el)
    cleanups.push(() => el.remove())
    return el
  }
  it('t22 <api-viewer link-rules disable-schema-links>: rule links, schema links off', async () => {
    const el = await element({ 'link-rules': JSON.stringify([RULE]), 'disable-schema-links': '' })
    await until(() => all(el, 'a.lb-rl').length > 0)
    expect(new Set(texts(el, 'a.lb-rl'))).toEqual(new Set(['BLR-11']))
    expect(all(el, 'a.lb-sl')).toHaveLength(0)
  })
  it('t22 the linkRules property wins over the attribute and applies when set later', async () => {
    const el = await element({ 'link-rules': JSON.stringify([RULE]) })
    await until(() => all(el, 'a.lb-rl').length > 0)
    el.linkRules = [OTHER]
    await until(() => all(el, 'a.lb-rl').some((a) => a.textContent === 'XYZ-5'))
    expect(all(el, 'a.lb-rl').map((a) => a.textContent)).toEqual(['XYZ-5'])
  })
  it('t22 after linkRules or link-rules change, preventDefault on av-link still cancels a schema link (F6)', async () => {
    const el = await element({ 'link-rules': JSON.stringify([RULE]) })
    el.addEventListener('av-link', (ev) => ev.preventDefault())
    await until(() => all(el, 'a.lb-sl').length > 0)
    el.linkRules = [OTHER]
    await until(() => all(el, 'a.lb-rl').some((a) => a.textContent === 'XYZ-5'))
    expect(click(all(el, 'a.lb-sl')[0]!)).toBe(false)
    // an external rule link is followed unless onClick (the element's av-link) takes it: this proves onClick survived
    expect(click(all(el, 'a.lb-rl').find((a) => a.textContent === 'XYZ-5')!)).toBe(false)
    el.setAttribute('disable-schema-links', '')
    await until(() => all(el, 'a.lb-sl').length === 0)
    expect(click(all(el, 'a.lb-rl')[0]!)).toBe(false)
    el.removeAttribute('disable-schema-links')
    el.linkRules = undefined
    el.setAttribute('link-rules', JSON.stringify([RULE, OTHER]))
    await until(() => texts(el, 'a.lb-rl').includes('XYZ-5') && texts(el, 'a.lb-rl').includes('BLR-11'))
    // a rule link the host cancels is not followed either
    expect(click(all(el, 'a.lb-rl')[0]!)).toBe(false)
  })
})

describe('T-23 problems reported through events', () => {
  it('t23 the viewer: one error {kind: link-rule} naming rule 0, received by a listener added after creation; no repeat on redraw', async () => {
    const s = await page({ document: pets() })
    const el = host()
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true, links: { rules: [{ pattern: '(', href: 'x' }] } })
    cleanups.push(() => v.destroy())
    const errors: ViewerEvents['error'][] = []
    v.on('error', (e) => errors.push(e))
    await until(() => errors.length > 0)
    expect(errors).toHaveLength(1)
    expect(errors[0]!.kind).toBe('link-rule')
    expect(errors[0]!.message).toContain('0')
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => all(el, '.lb-root a.lb-sl').length > 0)
    v.navigate({ entry: entryOf(s, '/components/schemas/Pet') })
    await new Promise((r) => setTimeout(r, 50))
    expect(errors.filter((e) => e.kind === 'link-rule')).toHaveLength(1)
  })

  it('t23 the element: link-rules="not json" gives one av-error', async () => {
    defineApiViewer()
    const s = await page({ document: pets() })
    const el = document.createElement('api-viewer') as HTMLElement & { session?: Session }
    el.setAttribute('link-rules', 'not json')
    el.session = s
    const errors: { kind: string; message: string }[] = []
    el.addEventListener('av-error', (ev) => errors.push((ev as CustomEvent).detail))
    document.body.append(el)
    cleanups.push(() => el.remove())
    await until(() => errors.length > 0)
    await new Promise((r) => setTimeout(r, 50))
    expect(errors.filter((e) => e.kind === 'link-rule')).toHaveLength(1)
  })
})

describe('T-24 links inside a clamped description', () => {
  const desc = `${LONG} See \`Pet\` and BLR-11.`
  it('t24 the clamp keeps its role on Show more; a link click navigates and leaves the clamp alone; the text toggles', async () => {
    const { s, el, v } = await viewer({ document: pets(desc) }, { links: { rules: [RULE] } })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => !!el.querySelector('.lb-clamp a.lb-sl'))
    const clamp = el.querySelector<HTMLElement>('.lb-clamp')!
    expect(clamp.hasAttribute('role')).toBe(false)
    expect(clamp.hasAttribute('tabindex')).toBe(false)
    expect(clamp.getAttribute('data-act')).toBe('more')
    const more = clamp.querySelector<HTMLElement>('.lb-more')!
    expect(more.getAttribute('role')).toBe('button')
    expect(more.getAttribute('tabindex')).toBe('0')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    // a click on the text toggles
    click(clamp.querySelector('.lb-md')!)
    await until(() => el.querySelector('.lb-clamp')!.classList.contains('lb-open'))
    // a click on a link does not toggle, and navigates
    const open = el.querySelector('.lb-clamp')!.classList.contains('lb-open')
    click(el.querySelector('.lb-clamp a.lb-sl')!)
    expect(v.state().entry).toBe(entryOf(s, '/components/schemas/Pet'))
    expect(open).toBe(true)
  })
  it('t24 a click on a link inside a closed clamp leaves it closed (verify F2)', async () => {
    // onClick takes every link, so nothing navigates or redraws: the clamp's state after the click is the answer
    const { s, el, v } = await viewer({ document: pets(desc) }, { links: { rules: [RULE], onClick: () => true } })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => !!el.querySelector('.lb-clamp a.lb-sl') && !!el.querySelector('.lb-clamp a.lb-rl'))
    const clamp = el.querySelector<HTMLElement>('.lb-clamp')!
    expect(clamp.classList.contains('lb-open')).toBe(false)
    for (const sel of ['a.lb-sl', 'a.lb-rl']) {
      expect(click(clamp.querySelector(sel)!)).toBe(false)
      await new Promise((r) => setTimeout(r, 50))
      const now = el.querySelector<HTMLElement>('.lb-clamp')!
      expect(now).toBe(clamp)
      expect(now.classList.contains('lb-open')).toBe(false)
      expect(now.querySelector('.lb-more')!.getAttribute('aria-expanded')).toBe('false')
    }
    expect(v.state().entry).toBe(entryOf(s, GET))
  })
  it('t24 Show more still works from the keyboard role', async () => {
    const { s, el, v } = await viewer({ document: pets(desc) })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => !!el.querySelector('.lb-clamp .lb-more'))
    const more = el.querySelector<HTMLElement>('.lb-clamp .lb-more')!
    click(more)
    await until(() => el.querySelector('.lb-clamp')!.classList.contains('lb-open'))
    expect(el.querySelector('.lb-clamp .lb-more')!.getAttribute('aria-expanded')).toBe('true')
  })
  it('t24 a long description without links keeps the clamp as it is today', async () => {
    const { s, el, v } = await viewer({ document: pets(LONG) })
    v.navigate({ entry: entryOf(s, GET) })
    await until(() => !!el.querySelector('.lb-clamp'))
    const clamp = el.querySelector<HTMLElement>('.lb-clamp')!
    expect(clamp.getAttribute('role')).toBe('button')
    expect(clamp.getAttribute('tabindex')).toBe('0')
    expect(clamp.getAttribute('aria-expanded')).toBe('false')
    expect(clamp.querySelector('.lb-more')!.hasAttribute('role')).toBe(false)
  })
})

describe('T-39 routable href on hover or focus (D-17)', () => {
  const hover = (a: Element) => a.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, composed: true }))
  const focus = (a: Element) => a.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }))
  const open = async (routing: 'hash' | 'none') => {
    history.replaceState(null, '', '#')
    const r = await viewer(workspace(), { routing })
    r.v.navigate({ file: 'pets.yaml', entry: 'GET /pets' })
    await until(() => all(r.el, 'a.lb-sl').length > 0)
    return r
  }
  it.each([
    ['pointerover', hover],
    ['focusin', focus],
  ] as const)('t39 hash routing: %s writes the route of the target entry into href; a click still navigates in place', async (_n, fire) => {
    const { s, el, v } = await open('hash')
    const a = all(el, 'a.lb-sl')[0]!
    expect(a.getAttribute('href')).toBe('#')
    fire(a)
    const href = a.getAttribute('href')!
    const p = new URLSearchParams(href.replace(/^#/, ''))
    expect(p.get('file')).toBe('orders.proto')
    const order = entryOf(s, '/components/messages/shop.v1.Order', 'orders.proto')
    expect(href).toBe(writeRoute(location.hash, { mode: 'after', file: 'orders.proto', entry: p.get('entry')! }))
    expect(click(a)).toBe(false)
    await until(() => route().get('file') === 'orders.proto')
    expect(route().get('entry')).toBe(p.get('entry'))
    expect(v.state().entry).toBe(order)
  })
  const press = click
  const NEW_TAB: [string, MouseEventInit][] = [
    ['metaKey', { metaKey: true }],
    ['ctrlKey', { ctrlKey: true }],
    ['shiftKey', { shiftKey: true }],
    ['the middle button', { button: 1 }],
  ]
  it.each(NEW_TAB)(
    't39 hash routing: a click with %s goes to the browser with the route, and nothing moves (verify F1)',
    async (_n, init) => {
      const { s, el, v, links, nav } = await open('hash')
      const a = all(el, 'a.lb-sl')[0]!
      const at = v.state().entry
      const hash = location.hash
      nav.length = 0
      // no hover first: the click itself writes the route before the browser reads the href
      expect(press(a, init)).toBe(true)
      const order = entryOf(s, '/components/messages/shop.v1.Order', 'orders.proto')
      const want = writeRoute(location.hash, {
        mode: 'after',
        file: 'orders.proto',
        entry: new URLSearchParams(a.getAttribute('href')!.slice(1)).get('entry')!,
      })
      expect(a.getAttribute('href')).toBe(want)
      expect(new URLSearchParams(a.getAttribute('href')!.slice(1)).get('file')).toBe('orders.proto')
      expect(links.at(-1)).toMatchObject({ origin: 'schema', href: want, schema: { entry: order } })
      await new Promise((r) => setTimeout(r, 50))
      expect(v.state().entry).toBe(at)
      expect(location.hash).toBe(hash)
      expect(nav).toHaveLength(0)
    },
  )
  it.each(NEW_TAB)("t39 routing 'none': a click with %s stays in place and navigates (the href is #)", async (_n, init) => {
    const { s, el, v, links } = await open('none')
    const a = all(el, 'a.lb-sl')[0]!
    expect(press(a, init)).toBe(false)
    expect(a.getAttribute('href')).toBe('#')
    expect(links.at(-1)).toMatchObject({ origin: 'schema', href: '#' })
    expect(v.state().entry).toBe(entryOf(s, '/components/messages/shop.v1.Order', 'orders.proto'))
  })
  it('t39 hash routing: a plain click without a hover reports the route as href and navigates in place (verify F4)', async () => {
    const { s, el, v, links } = await open('hash')
    const a = all(el, 'a.lb-sl')[0]!
    expect(click(a)).toBe(false)
    expect(links.at(-1)!.href).toMatch(/^#.*file=orders\.proto/)
    await until(() => v.state().entry === entryOf(s, '/components/messages/shop.v1.Order', 'orders.proto'))
  })
  it("t39 routing 'none': the href stays #", async () => {
    const { el } = await open('none')
    const a = all(el, 'a.lb-sl')[0]!
    hover(a)
    focus(a)
    expect(a.getAttribute('href')).toBe('#')
  })
  it('t39 the embed: the href stays #', async () => {
    const s = await page(workspace())
    const el = host()
    const e = createEmbed(el, { session: s, pointer: 'pets.yaml#/paths/~1pets/get' })
    cleanups.push(() => e.destroy())
    await until(() => all(el, 'a.lb-sl').length > 0)
    const a = all(el, 'a.lb-sl')[0]!
    hover(a)
    focus(a)
    expect(a.getAttribute('href')).toBe('#')
  })
  it('t39 the cached HTML never carries the route', async () => {
    const s = await page(workspace())
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    expect(d.forFile('pets.yaml')('`shop.v1.Order`')).toContain('href="#"')
    d.destroy()
  })
})
