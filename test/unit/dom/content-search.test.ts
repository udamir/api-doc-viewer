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
    expect(el.querySelector('.av-sb-status')!.textContent).toBe('Type 2 characters to search the content')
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
