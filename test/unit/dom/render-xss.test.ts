// Text from a document never becomes markup: an OpenAPI 3.2 additionalOperations key is arbitrary text, and it is drawn
// as a method token whose class takes a fixed word, never the key; every attribute the line renderer writes is escaped.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createEmbed } from '../../../src/dom/embed'
import { createSession } from '../../../src/session/session'
import { methodClass, Pane, Token, type RenderContext } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import type { ViewToken } from '../../../src/lines/model'
import { renderMarkdown } from '../../../src/core/md-render'
import { wordDiffHtml } from '../../../src/core/word-diff'
import { dom, tagNames } from '../../helpers/word-diff'

const EVIL = 'x" onmouseover="alert(1)'
const doc = {
  openapi: '3.2.0',
  info: { title: 'XSS', version: '1' },
  paths: {
    '/a': {
      get: { summary: 'ok', responses: { '200': { description: 'OK' } } },
      additionalOperations: {
        [EVIL]: {
          summary: 'evil',
          responses: { '200': { description: 'OK' } },
          callbacks: {
            cb: {
              '{$request.body#/url}': { additionalOperations: { [EVIL]: { summary: 'cb', responses: { '200': { description: 'OK' } } } } },
            },
          },
        },
      },
    },
  },
}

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
/** no element carries an attribute that is not one the renderer writes */
const injected = (root: Element) =>
  [...root.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.name)).filter((n) => /^on|^alert|^x$/i.test(n))

describe('method class', () => {
  it('a known word stays, anything else is other', () => {
    expect(methodClass('GET')).toBe('get')
    expect(methodClass('PURGE')).toBe('purge')
    expect(methodClass(EVIL)).toBe('other')
    expect(methodClass('a b')).toBe('other')
    expect(methodClass('')).toBe('other')
  })

  it('a method token with markup in its text renders one class attribute and escaped text', () => {
    const ctx: RenderContext = { view: 'docs', style: DEFAULT_STYLE, more: new Set() }
    const html = Token({ kind: 'method', text: EVIL } as ViewToken, 'k', 0, ctx, false)
    expect(html).toBe('<span class="lb-tk-m lb-tk-m-other">x&quot; onmouseover=&quot;alert(1)</span>')
    const div = document.createElement('div')
    div.innerHTML = html
    expect(injected(div)).toEqual([])
    expect(div.textContent).toBe(EVIL)
  })

  it('a line key with markup stays inside data-k', () => {
    const ctx: RenderContext = { view: 'docs', style: DEFAULT_STYLE, more: new Set() }
    const key = '"><img src=x onerror=alert(1)>'
    const html = Pane(
      [
        {
          key,
          role: 'field',
          depth: 0,
          parent: false,
          expandable: true,
          expanded: false,
          glyph: '',
          hint: key,
          change: { action: 'same' },
          cells: [{ indent: 0, frames: [], chevron: 'closed', tokens: [{ kind: 'name', text: key } as ViewToken] }],
        } as any,
      ],
      ctx,
    )
    const div = document.createElement('div')
    div.innerHTML = html
    expect(div.querySelector('img')).toBeNull()
    expect(injected(div)).toEqual([])
    expect(div.querySelector<HTMLElement>('[data-k]')!.dataset.k).toBe(key)
  })
})

describe('an OpenAPI 3.2 document with a hostile additionalOperations key', () => {
  it('renders the operation and its callback with no injected attribute', async () => {
    const s = createSession({ document: doc }, { worker: false })
    cleanups.push(() => s.destroy())
    await s.whenReady()
    const el = document.createElement('div')
    el.style.height = '600px'
    document.body.append(el)
    const pointer = '#/paths/~1a/additionalOperations/' + encodeURIComponent(EVIL)
    const e = createEmbed(el, { session: s, pointer })
    cleanups.push(() => e.destroy())
    await until(() => !!el.querySelector('.lb-tk-m'))
    const methods = [...el.querySelectorAll('.lb-tk-m')]
    expect(methods.length).toBeGreaterThan(0)
    for (const m of methods) {
      expect([...m.attributes].map((a) => a.name)).toEqual(['class'])
      expect(m.className).toMatch(/^lb-tk-m lb-tk-m-[a-z]+( |$)/)
    }
    expect(methods.some((m) => m.className.includes('lb-tk-m-other'))).toBe(true)
    expect(methods.some((m) => m.textContent === EVIL.toUpperCase())).toBe(true)
    expect(injected(el)).toEqual([])
    expect(el.innerHTML).not.toContain('onmouseover="')
  })
})

// T-12: the word diff re-emits #001's tags and text as they are; it adds only its two marks
describe('T-12 XSS through the word diff', () => {
  const payloads = [
    EVIL,
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<script><img src=x onerror=alert(1)//',
    '[bad](javascript:alert(1))',
    '[data](data:text/html,<script>alert(1)</script>)',
    '![x](javascript:alert(1))',
    '`<script>alert(1)</script>`',
    '"><svg onload=alert(1)>',
    '[a](https://example.com/a?b=1&c=2 "t" onmouseover="x")',
    '<a href="javascript:alert(1)">x</a>',
    'https://x.example.com/"onmouseover="alert(1)',
  ]
  it("t12 no script, no on* attribute, no javascript:/data: href; tags are the inputs' plus ins and del", () => {
    for (const p of payloads) {
      const [ha, hb] = [
        renderMarkdown(`Before the payload ${p} and after it, one.`),
        renderMarkdown(`Before the payload ${p} and after it, two.`),
      ]
      const d = wordDiffHtml(ha, hb)
      expect(d.fallback, p).toBe(false)
      const allowed = new Set([...tagNames(ha), ...tagNames(hb), 'ins', 'del'])
      for (const side of ['inline', 'before', 'after'] as const) {
        const out = d.html(side)
        const root = dom(out)
        expect(out, `${side} ${p}`).not.toMatch(/<script/i)
        expect(
          [...root.querySelectorAll('*')].flatMap((e) => [...e.attributes].map((a) => a.name)).filter((n) => /^on/i.test(n)),
          `${side} ${p}`,
        ).toEqual([])
        for (const a of root.querySelectorAll('a'))
          expect(a.getAttribute('href') ?? '', `${side} ${p}`).not.toMatch(/^\s*(javascript|data):/i)
        for (const n of tagNames(out)) expect(allowed.has(n), `${side} ${p} <${n}>`).toBe(true)
      }
    }
  })
})
