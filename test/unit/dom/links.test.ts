// Links in descriptions: the `link` event with the entry and file, a host's onClick, the target of external links
// (relative and `#` links stay in the page), refused schemes, the embed's `kind`, and the element's cancelable av-link.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEmbed } from '../../../src/dom/embed'
import { defineApiViewer } from '../../../src/dom/element'
import type { LinkContext } from '../../../src/dom/links'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'

const DOC = {
  openapi: '3.0.3',
  info: { title: 'Links', version: '1', description: 'Read [the guide](docs/guide.md) first.' },
  paths: {
    '/pets': {
      get: {
        summary: 'List pets',
        description:
          'See [auth](../docs/auth.md), [site](https://example.com/x), [cdn](//cdn.example.com/x), [top](#top) and [bad](javascript:alert).',
        responses: { '200': { description: 'ok' } },
      },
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
const anchor = (el: HTMLElement, text: string) =>
  [...el.querySelectorAll<HTMLAnchorElement>('a[data-av-link]')].find((a) => a.textContent === text)
/** a click that reports whether the browser would follow it */
const click = (a: HTMLElement) => a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
const opId = (s: Session) => [...s.outline('after')!.entries.values()].find((e) => e.pointer === '/paths/~1pets/get')!.id

describe('description links', () => {
  it('the viewer: the event names the entry; onClick takes it over; absolute links open in the target', async () => {
    const s = await page({ text: JSON.stringify(DOC) })
    const el = host()
    const seen: LinkContext[] = []
    let take = true
    const v = createViewer(el, {
      session: s,
      routing: 'none',
      hideSidebar: true,
      links: { target: '_self', onClick: () => take },
    })
    cleanups.push(() => v.destroy())
    v.on('link', (l) => seen.push(l))
    await until(() => !!anchor(el, 'the guide'))
    v.navigate({ entry: opId(s) })
    await until(() => !!anchor(el, 'auth'))
    // handled by the host: the browser does nothing
    expect(click(anchor(el, 'auth')!)).toBe(false)
    expect(seen[0]).toEqual({ href: '../docs/auth.md', text: 'auth', entry: opId(s), origin: 'text' })
    take = false
    const site = anchor(el, 'site')!
    expect(click(site)).toBe(true)
    expect(site.target).toBe('_self')
    // a refused scheme is `#`, and goes nowhere
    const bad = anchor(el, 'bad')!
    expect(bad.getAttribute('href')).toBe('#')
    expect(click(bad)).toBe(false)
    expect(seen.map((l) => l.text)).toEqual(['auth', 'site', 'bad'])
    // only external links follow `target`: a relative or `#` link stays in the page, whatever it says
    const cdn = anchor(el, 'cdn')!
    click(cdn)
    expect(cdn.target).toBe('_self')
    for (const text of ['auth', 'top']) {
      const a = anchor(el, text)!
      // a `#…` link never reaches the browser (design.md D-12); a relative one does
      expect(click(a)).toBe(text === 'auth')
      expect(a.target).toBe('')
      expect(a.hasAttribute('rel')).toBe(false)
    }
  })

  it('the viewer: absolute links open in a new tab by default; a link in the overview has no entry', async () => {
    const s = await page({ text: JSON.stringify(DOC) })
    const el = host()
    const seen: LinkContext[] = []
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true })
    cleanups.push(() => v.destroy())
    v.on('link', (l) => seen.push(l))
    await until(() => !!anchor(el, 'the guide'))
    expect(click(anchor(el, 'the guide')!)).toBe(true)
    expect(seen).toEqual([{ href: 'docs/guide.md', text: 'the guide', origin: 'text' }])
    v.navigate({ entry: opId(s) })
    await until(() => !!anchor(el, 'site'))
    click(anchor(el, 'site')!)
    expect(anchor(el, 'site')!.target).toBe('_blank')
    expect(anchor(el, 'site')!.rel).toBe('noopener noreferrer')
    // a relative or `#` link opens in the page itself
    expect(anchor(el, 'the guide')!.target).toBe('')
    click(anchor(el, 'top')!)
    expect(anchor(el, 'top')!.target).toBe('')
  })

  it("a workspace: the link names the entry's file", async () => {
    const s = await page({ files: [{ id: 'pets', source: { text: JSON.stringify(DOC) } }] })
    const el = host()
    const seen: LinkContext[] = []
    const v = createViewer(el, { session: s, routing: 'none', hideSidebar: true, pane: 'stacked', expand: 'all' })
    cleanups.push(() => v.destroy())
    v.on('link', (l) => seen.push(l))
    await until(() => !!anchor(el, 'auth'))
    click(anchor(el, 'auth')!)
    expect(seen[0]).toMatchObject({ href: '../docs/auth.md', file: 'pets' })
    expect(s.entry(seen[0]!.entry!)?.pointer).toBe('/paths/~1pets/get')
  })

  it("the embed: kind 'description' with the entry's pointer; a type name stays kind 'type'", async () => {
    const s = await page({ text: JSON.stringify(DOC) })
    const el = host()
    const links: unknown[] = []
    const e = createEmbed(el, { session: s, pointer: '#/paths/~1pets/get', links: { onClick: () => true } })
    cleanups.push(() => e.destroy())
    e.on('link', (l) => links.push(l))
    await until(() => !!anchor(el, 'auth'))
    expect(click(anchor(el, 'auth')!)).toBe(false)
    expect(links).toEqual([{ kind: 'description', pointer: '#/paths/~1pets/get', entry: opId(s), text: 'auth', href: '../docs/auth.md' }])
  })

  it('the element: av-link is cancelable, and cancelling it keeps the browser from following the link', async () => {
    defineApiViewer()
    const s = await page({ text: JSON.stringify(DOC) })
    const el = document.createElement('api-viewer') as HTMLElement & { session?: Session }
    el.setAttribute('pointer', '#/paths/~1pets/get')
    el.session = s
    document.body.append(el)
    cleanups.push(() => el.remove())
    const details: { kind: string; href?: string }[] = []
    el.addEventListener('av-link', (ev) => {
      const d = (ev as CustomEvent).detail
      details.push(d)
      if (d.href?.startsWith('../')) ev.preventDefault()
    })
    await until(() => !!anchor(el, 'auth'))
    expect(click(anchor(el, 'auth')!)).toBe(false)
    expect(click(anchor(el, 'site')!)).toBe(true)
    expect(details.map((d) => [d.kind, d.href])).toEqual([
      ['description', '../docs/auth.md'],
      ['description', 'https://example.com/x'],
    ])
  })
})

describe('T-20 hash hrefs never change the route', () => {
  const HASHES = {
    ...DOC,
    paths: {
      '/pets': {
        get: {
          summary: 'List pets',
          description: 'Jump [top](#top) or [n](#/components/schemas/Nope).',
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  }
  it('t20 clicking a `#...` link is prevented, leaves the hash and the open entry alone, and says origin text', async () => {
    history.replaceState(null, '', '#')
    const s = await page({ text: JSON.stringify(HASHES) })
    const el = host()
    const seen: LinkContext[] = []
    const v = createViewer(el, { session: s, routing: 'hash', hideSidebar: true })
    cleanups.push(() => v.destroy())
    v.on('link', (l) => seen.push(l))
    await until(() => !!el.querySelector('.av-ovt-name'))
    v.navigate({ entry: opId(s) })
    await until(() => !!anchor(el, 'top'))
    const hash = location.hash
    const open = v.state().entry
    expect(open).toBe(opId(s))
    for (const [text, href] of [
      ['top', '#top'],
      ['n', '#/components/schemas/Nope'],
    ] as const) {
      const a = anchor(el, text)!
      expect(a.getAttribute('href')).toBe(href)
      expect(click(a)).toBe(false)
      expect(location.hash).toBe(hash)
      expect(v.state().entry).toBe(open)
    }
    expect(seen.map((l) => [l.origin, l.href])).toEqual([
      ['text', '#top'],
      ['text', '#/components/schemas/Nope'],
    ])
    history.replaceState(null, '', '#')
  })
})
