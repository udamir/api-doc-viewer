// The sidebar's content search: typing searches the documents in the worker (debounced, the previous search
// cancelled); the matches are listed under their entries in a flat list (no folders, no files), a click opens the entry
// at the match's line and marks the query in the lines; Enter / Shift + Enter step through the matches; only the entry
// opened is selected; the clear button and Escape clear the search.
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
  it('lists the matches under their entries, flat: no folders, no file rows; the counts in the tabs, no summary line', async () => {
    const s = await session({ before: MULTI_BEFORE(), after: MULTI_AFTER(), pairs: MULTI_PAIRS })
    const el = host()
    el.style.height = '3000px'
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag', filter: { changedOnly: false } })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-file'))
    type(el, 'kind')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    // no folder and no file row: entries, each heading its matches
    expect(el.querySelectorAll('.av-o-group').length).toBe(0)
    const rows = [...el.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    expect(rows[0]!.classList.contains('av-o-entry')).toBe(true)
    for (const r of rows) {
      const level = r.getAttribute('aria-level')
      expect(level).toBe(r.classList.contains('av-o-entry') ? '1' : '2')
    }
    const lines = rows.map((r) =>
      r.classList.contains('av-o-hit')
        ? `  ${r.querySelector('.av-sb-hf')!.textContent} ${r.querySelector('.av-sb-hs')!.textContent}`
        : `${r.querySelector('.av-o-title')!.textContent} · ${r.querySelector('.av-sb-efile')?.textContent ?? ''}`,
    )
    expect(lines).toContain('  name kind')
    expect(lines.some((r) => r.startsWith('  desc') && r.includes('What kind of pet'))).toBe(true)
    // entries of several files: each names its file
    expect(lines).toContain('CountRequest · shop.proto')
    expect(el.querySelector('.av-sb-hs mark')!.textContent!.toLowerCase()).toBe('kind')
    // the counts are the tabs'; the status is for assistive technology only (a live region, not drawn)
    const status = el.querySelector<HTMLElement>('.av-sb-status')!
    expect(status.getAttribute('role')).toBe('status')
    expect(status.hidden).toBe(false)
    expect(status.textContent).toMatch(/^\d+ match(es)? in content · \d+ entr/)
    // one character: no content search
    type(el, 'k')
    await until(() => el.querySelectorAll('.av-o-hit').length === 0)
  })

  it('an operation lists the fields of the schemas it uses by $ref', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '3000px'
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    type(el, 'vaccinated')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    const heads = [...el.querySelectorAll('.av-o-entry .av-o-title')].map((x) => x.textContent)
    expect(heads).toContain('List pets')
    expect(heads).toContain('Pet')
    // the match under the operation: its path through the schema
    const hit = [...el.querySelectorAll<HTMLElement>('.av-o-hit')][0]!
    expect(hit.title).toBe('Pet › vaccinated')
    // no file names: one document
    expect(el.querySelector('.av-sb-efile')).toBeNull()
  })

  it('content: false keeps the entries search only', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '600px'
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag', content: false })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    type(el, 'vaccinated')
    await new Promise((r) => setTimeout(r, 300))
    expect(el.querySelectorAll('.av-o-hit').length).toBe(0)
  })

  it('a match opens its entry at its line, the query marked; Enter steps to the next match; only the entry is selected', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '800px'
    const v = createViewer(el, { session: s, hideSchemas: false, grouping: 'tag', routing: 'none' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    const input = type(el, 'vaccinated')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    // the match under the schema itself
    const rows = [...el.querySelectorAll<HTMLElement>('[role="treeitem"]')]
    const pet = rows.findIndex((r) => r.classList.contains('av-o-entry') && r.querySelector('.av-o-title')!.textContent === 'Pet')
    rows[pet + 1]!.click()
    await until(() => v.state().entry === 'schema Pet')
    expect(v.controller.state().entry).toBe('schema Pet')
    expect((v.controller as unknown as { highlight?: { text: string } }).highlight?.text).toBe('vaccinated')
    await until(() => [...el.querySelectorAll('.av-lines [data-k]')].some((l) => l.textContent?.includes('vaccinated')))
    // one selection: the entry heading the match, not the match's row
    await until(() => !!el.querySelector('.av-o-entry.av-o-sel'))
    expect([...el.querySelectorAll('.av-o-sel')].map((x) => x.querySelector('.av-o-title')!.textContent)).toEqual(['Pet'])
    expect(el.querySelectorAll('.av-o-hit.av-o-sel, .av-o-hit[aria-selected="true"]').length).toBe(0)
    // no focus mark either while the list is not focused by the keyboard
    expect(el.querySelectorAll('.av-sb-cur').length).toBe(0)
    // Enter in the search field: the next match (wrapping), opened
    type(el, 'pet')
    await until(() => [...el.querySelectorAll('.av-sb-hs mark')].some((m) => m.textContent!.toLowerCase() === 'pet'))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await until(() => v.state().entry !== 'schema Pet')
    const first = v.state().entry
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))
    await until(() => v.state().entry === first)
    expect(el.querySelectorAll('.av-o-sel').length).toBe(1)
    // the field cleared: nothing marked
    type(el, '')
    expect((v.controller as unknown as { highlight?: unknown }).highlight).toBeUndefined()
  })

  it('the keyboard in the list: a ring on the row while the list has the focus, ← goes to the match’s entry', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '3000px'
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    const input = type(el, 'vaccinated')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    const tree = el.querySelector<HTMLElement>('[role="tree"]')!
    expect(document.activeElement).toBe(tree)
    tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(el.querySelector('.av-sb-cur')!.classList.contains('av-o-hit')).toBe(true)
    tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
    expect(el.querySelector('.av-sb-cur')!.classList.contains('av-o-entry')).toBe(true)
    const picked: (string | undefined)[] = []
    sb.on('select', (e) => picked.push(e.entry))
    tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(picked).toHaveLength(1)
    // the focus leaves the list: no ring
    tree.blur()
    expect(el.querySelectorAll('.av-sb-cur').length).toBe(0)
  })

  it('the clear button: shown while there is text, clears the query and its results, the tree back; Escape too', async () => {
    const s = await session(await EXAMPLES.find((e) => e.id === 'openapi')!.after())
    const el = host()
    el.style.height = '3000px'
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    const clear = el.querySelector<HTMLButtonElement>('.av-sb-clear')!
    expect(clear.hidden).toBe(true)
    expect(clear.getAttribute('aria-label')).toBe('Clear search')
    expect(clear.type).toBe('button')
    const filters: string[] = []
    sb.on('filter', (f) => filters.push(f.query))
    const input = type(el, 'vaccinated')
    expect(clear.hidden).toBe(false)
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    clear.click()
    expect(input.value).toBe('')
    expect(clear.hidden).toBe(true)
    expect(document.activeElement).toBe(input)
    expect(el.querySelectorAll('.av-o-hit').length).toBe(0)
    expect(el.querySelector('.av-sb-tabs')?.hasAttribute('hidden')).toBe(true)
    // the tree again: its overview row and folders
    expect(el.querySelector('.av-o-ovw')).not.toBeNull()
    expect(el.querySelectorAll('.av-o-group').length).toBeGreaterThan(0)
    expect(filters.at(-1)).toBe('')
    // Escape in the field clears it (a second Escape leaves it)
    type(el, 'vaccinated')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(input.value).toBe('')
    expect(clear.hidden).toBe(true)
    expect(el.querySelectorAll('.av-o-hit').length).toBe(0)
    // the button by the keyboard: Enter on it is a click; Escape on it clears too
    type(el, 'pet')
    clear.focus()
    clear.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(input.value).toBe('')
    expect(document.activeElement).toBe(input)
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
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-file'))
    sidebars.set(el, sb)
    return el
  }
  const sidebars = new Map<HTMLElement, ReturnType<typeof createSidebar>>()
  const sbOf = (el: HTMLElement) => sidebars.get(el)!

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
    el.querySelector<HTMLElement>('.av-sb-tab[data-tab="schema"]')!.click()
    expect(new Set(fields(el))).toEqual(new Set(['name', 'type']))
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
    expect(new Set([...el.querySelectorAll('.av-o-entry')].map((x) => x.querySelector('.av-sb-efile')?.textContent))).toEqual(
      new Set([undefined]),
    )
    expect(el.querySelectorAll('.av-o-entry').length).toBeGreaterThan(0)
  })

  it('a tab without matches is not shown (All always is)', async () => {
    const el = await sidebarOn()
    // `petid`: no entry's name has it, no annotation either
    type(el, 'petid')
    await until(() => el.querySelectorAll('.av-o-hit').length > 0)
    // the entries named `petId` (a path) are Title's; no annotation has it
    expect(tabs(el).map(([k]) => k)).toEqual(['all', 'title', 'schema'])
    // nothing anywhere: All alone
    type(el, 'zzzz')
    await until(() => el.querySelector<HTMLElement>('.av-sb-empty')!.textContent === 'Nothing matches')
    expect(tabs(el).map(([k, , n]) => [k, n])).toEqual([['all', '0']])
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
    const opened: string[] = []
    sbOf(el).on('hit', (e) => opened.push(e.hit.field))
    for (const shift of [false, false, true])
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: shift, bubbles: true }))
    expect(opened).toEqual(['description', 'description', 'description'])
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
    const sb = createSidebar(el, { session: s, hideSchemas: false, grouping: 'tag' })
    cleanups.push(() => sb.destroy())
    await until(() => !!el.querySelector('.av-o-entry'))
    type(el, 'zed')
    await until(() => marked(el, 'zed'))
    expect(el.querySelector('.av-sb-status')!.textContent).toMatch(/^60 matches in content · 1 entry$/)
    expect(tabs(el).find(([k]) => k === 'schema')![2]).toBe('60')
    // the last row: what was left out
    const tree = el.querySelector<HTMLElement>('[role="tree"]')!
    tree.focus()
    tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    await until(() => !!el.querySelector('.av-o-more'))
    expect(el.querySelector('.av-o-more .av-sb-hs')!.textContent).toBe('10 more')
    // no annotation and no entry's name has it: All and Schema only
    expect(tabs(el).map(([k]) => k)).toEqual(['all', 'schema'])
  })
})
