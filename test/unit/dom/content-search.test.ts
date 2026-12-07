// The sidebar's content search: typing searches the documents in the worker (debounced, the previous search
// cancelled); the matches are listed under their entries (and files), a click opens the entry at the match's line and
// marks the query in the lines; Enter / Shift + Enter step through the matches.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { MULTI_AFTER, MULTI_BEFORE, MULTI_PAIRS } from '../../../docs/.vitepress/examples/multi-example'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createSidebar } from '../../../src/dom/sidebar'
import { createViewer } from '../../../src/dom/viewer'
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
const type = (el: HTMLElement, text: string) => {
  const input = el.querySelector<HTMLInputElement>('.av-search')!
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  return input
}

describe('the sidebar searches the content', () => {
  it('lists the matches under their entries and files, says how many', async () => {
    const s = await session({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const el = host()
    el.style.height = '700px'
    const sb = createSidebar(el, { session: s, filter: { changedOnly: false } })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-file'))
    type(el, 'kind')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    const rows = [...el.querySelectorAll<HTMLElement>('.av-o-file, .av-o-entry, .av-o-hit')].map((r) =>
      r.classList.contains('av-o-hit')
        ? `  ${r.querySelector('.av-sb-hf')!.textContent} ${r.querySelector('.av-sb-hs')!.textContent}`
        : r.querySelector('.av-sb-name, .av-o-title')!.textContent,
    )
    expect(rows).toContain('shop.proto')
    expect(rows).toContain('  name kind')
    expect(rows.some((r) => r.startsWith('  desc') && r.includes('What kind of pet'))).toBe(true)
    expect(el.querySelector('.av-sb-hs mark')!.textContent!.toLowerCase()).toBe('kind')
    expect(el.querySelector('.av-sb-status')!.textContent).toMatch(/^\d+ match(es)? in content · \d+ entr/)
    // one character: no content search
    type(el, 'k')
    await until(() => el.querySelectorAll('.av-o-hit').length === 0)
    expect(el.querySelector<HTMLElement>('.av-sb-status')!.hidden).toBe(true)
  })

  it('content: false keeps the entries search only', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s, content: false })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    type(el, 'vaccinated')
    await new Promise((r) => setTimeout(r, 300))
    expect(el.querySelectorAll('.av-o-hit').length).toBe(0)
  })

  it('a match opens its entry at its line, the query marked; Enter steps to the next match', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s, routing: 'none' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    const input = type(el, 'vaccinated')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    el.querySelector<HTMLElement>('.av-o-hit')!.click()
    await until(() => v.state().entry === 'schema Pet')
    expect(v.controller.state().entry).toBe('schema Pet')
    expect((v.controller as unknown as { highlight?: { text: string } }).highlight?.text).toBe('vaccinated')
    await until(() => [...el.querySelectorAll('.av-lines [data-k]')].some((l) => l.textContent?.includes('vaccinated')))
    // Enter in the search field: the next match (wrapping), opened
    type(el, 'pet')
    await until(() => el.querySelectorAll('.av-o-hit').length > 3)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await until(() => !!el.querySelector('.av-o-hit.av-sb-hcur'))
    const first = v.state().entry
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await until(() => el.querySelectorAll('.av-o-hit.av-sb-hcur').length === 1)
    expect(first).toBeDefined()
    // the field cleared: nothing marked
    type(el, '')
    expect((v.controller as unknown as { highlight?: unknown }).highlight).toBeUndefined()
  })
})

describe('the search’s tabs', () => {
  const tabs = (el: HTMLElement) =>
    [...el.querySelectorAll<HTMLElement>('.av-sb-tab')].map((t) => [
      t.dataset.tab,
      t.getAttribute('aria-selected') === 'true',
      t.querySelector('.av-sb-tn')?.textContent,
    ])
  const fields = (el: HTMLElement) => [...el.querySelectorAll('.av-o-hit:not(.av-o-more) .av-sb-hf')].map((x) => x.textContent)
  /** the matches drawn are of this query (the earlier search's are gone) */
  const marked = (el: HTMLElement, q: string) => {
    const m = [...el.querySelectorAll('.av-sb-hs mark')]
    return m.length > 0 && m.every((x) => x.textContent!.toLowerCase() === q)
  }
  const sidebarOn = async () => {
    const s = await session({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const el = host()
    el.style.height = '3000px'
    const sb = createSidebar(el, { session: s })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-file'))
    return el
  }

  it('All, Title, Schema, Annotation with their counts; a tab filters the matches without a new search', async () => {
    const el = await sidebarOn()
    // no tabs until a query is typed
    expect(el.querySelector('.av-sb-tabs')).toBeNull()
    type(el, 'pet')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    const t = tabs(el)
    expect(t.map(([k]) => k)).toEqual(['all', 'title', 'schema', 'annotation'])
    expect(t[0]![1]).toBe(true)
    const [all, title, schema, annotation] = t.map(([, , n]) => Number(n))
    expect(all).toBe(title! + schema! + annotation!)
    expect(title).toBeGreaterThan(0)
    expect(schema).toBeGreaterThan(0)
    expect(annotation).toBeGreaterThan(0)
    // every kind in All
    expect(new Set(fields(el))).toEqual(new Set(['name', 'type', 'desc']))
    const status = el.querySelector('.av-sb-status')!.textContent
    el.querySelector<HTMLElement>('.av-sb-tab[data-tab="schema"]')!.click()
    expect(new Set(fields(el))).toEqual(new Set(['name', 'type']))
    // the totals stay in the status line
    expect(el.querySelector('.av-sb-status')!.textContent!.split(' · ')[0]).toBe(status!.split(' · ')[0])
    el.querySelector<HTMLElement>('.av-sb-tab[data-tab="annotation"]')!.click()
    expect(new Set(fields(el))).toEqual(new Set(['desc']))
    // Title: the entries whose names match, no content rows
    el.querySelector<HTMLElement>('.av-sb-tab[data-tab="title"]')!.click()
    expect(el.querySelectorAll('.av-o-hit').length).toBe(0)
    const names = [...el.querySelectorAll('.av-o-entry .av-o-title')].map((x) => x.textContent!.toLowerCase())
    expect(names.length).toBe(title)
    expect(names.every((n) => n.includes('pet'))).toBe(true)
    // Changed only does not hide a match while searching: shop.proto is unchanged
    el.querySelector<HTMLElement>('.av-sb-tab[data-tab="all"]')!.click()
    type(el, 'in stock')
    await until(() => marked(el, 'in stock'))
    expect([...el.querySelectorAll('.av-o-file .av-sb-name')].map((x) => x.textContent)).toEqual(['shop.proto'])
  })

  it('keyboard: ← → move between the tabs; the tab stays while typing; Enter walks the matches shown; an empty tab says so', async () => {
    const el = await sidebarOn()
    const input = type(el, 'pet')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    const list = el.querySelector<HTMLElement>('.av-sb-tabs')!
    expect(list.getAttribute('role')).toBe('tablist')
    el.querySelector<HTMLElement>('.av-sb-tab[aria-selected="true"]')!.focus()
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(tabs(el).find(([, on]) => on)![0]).toBe('schema')
    expect(document.activeElement).toBe(el.querySelector('.av-sb-tab[data-tab="schema"]'))
    expect(el.querySelector('.av-sb-tab[data-tab="schema"]')!.getAttribute('tabindex')).toBe('0')
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(tabs(el).find(([, on]) => on)![0]).toBe('annotation')
    // typing more: the tab stays
    type(el, 'pets')
    await until(() => marked(el, 'pets'))
    expect(tabs(el).find(([, on]) => on)![0]).toBe('annotation')
    // Enter, Shift + Enter: the matches of the tab
    for (const shift of [false, false, true]) {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: shift, bubbles: true }))
      expect(el.querySelector('.av-o-hit.av-sb-hcur .av-sb-hf')?.textContent).toBe('desc')
    }
    // a tab without matches
    type(el, 'petid')
    await until(() => el.querySelector<HTMLElement>('.av-sb-empty')!.hidden === false)
    expect(el.querySelector<HTMLElement>('.av-sb-empty')!.hidden).toBe(false)
    expect(el.querySelector('.av-sb-empty')!.textContent).toBe('No annotation matches')
  })

  it('an entry with more matches than listed: “N more” under its matches, for the tab shown', async () => {
    const s = await session({
      document: {
        openapi: '3.1.0',
        info: { title: 'T', version: '1' },
        paths: {},
        components: {
          schemas: {
            Big: { type: 'object', properties: Object.fromEntries(Array.from({ length: 60 }, (_x, i) => [`zed${i}`, { type: 'string' }])) },
          },
        },
      },
    })
    const el = host()
    el.style.height = '4000px'
    const sb = createSidebar(el, { session: s })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    type(el, 'zed')
    await until(() => marked(el, 'zed'))
    expect(el.querySelector('.av-sb-status')!.textContent).toMatch(/^60 matches in content · 1 entry$/)
    // the last row: what was left out
    const tree = el.querySelector<HTMLElement>('[role="tree"]')!
    tree.focus()
    tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await until(() => !!el.querySelector('.av-o-more'))
    expect(el.querySelector('.av-o-more .av-sb-hs')!.textContent).toBe('10 more')
    el.querySelector<HTMLElement>('.av-sb-tab[data-tab="annotation"]')!.click()
    expect(el.querySelector('.av-o-more')).toBeNull()
  })
})
