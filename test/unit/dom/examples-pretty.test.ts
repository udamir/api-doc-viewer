// Example values are pretty-printed: the examples panel of a view, the standalone examples block and the columns that
// use it (Copy copies the pretty value), and a parameter's or a schema's long example in the lines, with no one-line
// state and no action to switch it. Example lines (bodies, responses, messages) are never drawn in the lines.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import type { ExampleItem } from '../../../src/lines/examples'
import { jsonHtml } from '../../../src/lines/render'
import { writeStyle } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { frames, host } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
const values = (h: ParentNode) => [...h.querySelectorAll<HTMLElement>('.lb-jx > .lb-jx-v')]

/** a body with an example, then many fields (the view scrolls) */
const DOC = (fields = 0) =>
  parseLines(
    [
      'S Request | body',
      '=_0 n:id | t:string',
      '=_0 z:example | h:Example | c:{"id":"x-1","tags":["a","b"],"ok":true,"n":12}',
      ...Array.from({ length: fields }, (_, i) => `=_0 n:f${i} | t:string`),
    ].join('\n'),
  )

describe("a parameter's or a schema's example in the lines", () => {
  it('a long one is pretty-printed (as written for text), with no Show pretty / Collapse; a short one stays as it is', () => {
    const long = 'x'.repeat(120)
    const lines = parseLines(
      ['=_0 n:name | t:string', `=_1 h:Example | c:${long}`, '=_0 n:kind | t:string', '=_1 h:Example | c:dog'].join('\n'),
    )
    const h = host()
    const view = new LinesView(h, lines, { view: 'docs' })
    expect(values(h).map((v) => v.textContent)).toEqual([long])
    expect(h.querySelector('.lb-jbtn, [data-act="pretty"], .lb-tk-json1')).toBeNull()
    view.destroy()
  })

  it("an object is pretty-printed, its JSON | YAML toggle above it; YAML draws the example renderer's rows", async () => {
    const lines = parseLines(['=_0 n:attributes | t:object', '=_1 h:Example | c:{"color":"Silver","tags":["a"]}'].join('\n'))
    const h = host()
    const view = new LinesView(h, lines, { view: 'docs' })
    const jx = h.querySelector('.lb-jx')!
    expect(jx.firstElementChild!.classList.contains('lb-jhd')).toBe(true)
    expect(jx.querySelector('.lb-jx-v')!.textContent).toBe(JSON.stringify({ color: 'Silver', tags: ['a'] }, null, 2))
    expect(jx.querySelector('.lb-j-k')!.textContent).toBe('"color"')
    click(jx.querySelector('[data-act="ex-fmt"][data-fmt="yaml"]')!)
    await frames(2)
    expect([...h.querySelectorAll('.lb-jx-y .lb-xd-code')].map((c) => c.textContent)).toEqual(['color: Silver', 'tags:', '  - a'])
    writeStyle({ exampleFormatPick: undefined })
    view.destroy()
  })
})

describe('example lines (bodies, responses, messages) are never drawn in the lines', () => {
  it("an earlier examples: 'inline' is read as 'block'", () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'inline' as never })
    const rows = [...h.querySelectorAll('.lb-pane > [data-k]')].map((r) => r.textContent).join('\n')
    expect(rows).toContain('id')
    expect(rows).not.toContain('x-1')
    // the example is in its block beside the section
    expect(h.textContent).toContain('"id": "x-1"')
    view.destroy()
  })

  it('annotations off: no examples at all', () => {
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', style: { annotations: false } })
    expect(h.textContent).not.toContain('x-1')
    view.destroy()
  })
})

describe("a view's examples sidebar", () => {
  it('values are pretty-printed; no Show pretty; Copy copies the pretty value', () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const h = host()
    const view = new LinesView(h, DOC(), { view: 'docs', examples: 'panel' })
    const pretty = JSON.stringify({ id: 'x-1', tags: ['a', 'b'], ok: true, n: 12 }, null, 2)
    const rows = () =>
      [...h.querySelectorAll<HTMLElement>('.lb-xs .lb-xbody')[0]!.querySelectorAll('.lb-xd-l')].map((r) => r.textContent).join('\n')
    expect(rows()).toBe(pretty)
    expect(h.querySelector('.lb-xs .lb-xj-k')).toBeTruthy()
    expect(h.querySelector('.lb-xs [data-act="pretty"]')).toBeNull()
    click(h.querySelector('.lb-xs [data-act="ex-copy"]')!)
    expect(writeText).toHaveBeenLastCalledWith(pretty)
    view.update({ style: { blocks: 'frame' } })
    expect(rows()).toBe(pretty)
    view.destroy()
  })
})

describe('the examples block (createExamples)', () => {
  const item = (where: string, value: unknown, title?: string): ExampleItem => {
    const v = JSON.stringify(value)
    return {
      where,
      ...(title ? { title } : {}),
      generated: false,
      parts: [{ label: '', value: v, pretty: JSON.stringify(value, null, 2) }],
    }
  }
  /** each example's code as text, one row per line */
  const values = (b: { root: HTMLElement }) =>
    [...b.root.querySelectorAll<HTMLElement>('.lb-xbody')].map((v) =>
      [...v.querySelectorAll('.lb-xd-l, .lb-xd-c')].map((r) => r.textContent).join('\n'),
    )
  /** an item's title row without its JSON | YAML toggle */
  const heads = (b: { root: HTMLElement }) =>
    [...b.root.querySelectorAll<HTMLElement>('.lb-xs-h')].map((h) => {
      const c = h.cloneNode(true) as HTMLElement
      c.querySelector('.lb-xfmt')?.remove()
      return c.textContent!.trim()
    })
  /** an item's control row: its dropdown's name shown and Before | After | Diff */
  const ctls = (b: { root: HTMLElement }) =>
    [...b.root.querySelectorAll<HTMLElement>('.lb-xs-i')].map((i) => {
      const c = i.querySelector<HTMLElement>(':scope > .lb-xs-c')?.cloneNode(true) as HTMLElement | undefined
      c?.querySelector('.lb-swpop')?.remove()
      return c?.textContent!.trim() ?? ''
    })
  /** the dropdown's options: name, a dot (·) when changed, * the one shown */
  const segs = (b: { root: HTMLElement }) =>
    [...b.root.querySelectorAll<HTMLElement>('.lb-xpick .lb-swo')].map(
      (x) =>
        x.querySelector('.lb-label')!.textContent! +
        (x.querySelector('.lb-xdot') ? '·' : '') +
        (x.getAttribute('aria-selected') === 'true' ? '*' : ''),
    )
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 50 && !ok(); i++) await new Promise((r) => setTimeout(r, 10))
  }

  it('values are pretty-printed, with no Show pretty; Copy copies the pretty value', () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const el = document.createElement('div')
    document.body.append(el)
    const block = createExamples(el, { items: [item('Request', { a: 1, b: [1, 2] }), item('200 OK', { ok: true })] })
    expect(values(block)).toEqual([JSON.stringify({ a: 1, b: [1, 2] }, null, 2), JSON.stringify({ ok: true }, null, 2)])
    expect(block.root.querySelectorAll('.lb-xbody')[1]!.querySelector('.lb-xj-l')!.textContent).toBe('true')
    expect(block.root.querySelector('[data-act="pretty"], .lb-xseg')).toBeNull()
    click(block.root.querySelector('[data-act="ex-copy"]')!)
    expect(writeText).toHaveBeenLastCalledWith(JSON.stringify({ a: 1, b: [1, 2] }, null, 2))
    block.destroy()
  })

  it('a text value (YAML) is drawn as written, on its own lines', () => {
    const el = document.createElement('div')
    document.body.append(el)
    const yaml = 'name: Rex\ntags:\n  - a\n  - b'
    const block = createExamples(el, {
      items: [{ where: 'Request', generated: false, parts: [{ label: '', value: yaml }] }],
    })
    expect(values(block)[0]).toBe(yaml)
    block.destroy()
  })

  it('a comparison: Before | After | Diff on a changed example (Diff by default, a change dot, the inline body)', async () => {
    const copies: string[] = []
    const el = document.createElement('div')
    document.body.append(el)
    const block = createExamples(el, {
      diff: {
        before: [item('Request', { a: 1, b: 'x' }, 'card'), item('200 OK', { id: 1 }), item('404 Not found', { code: 404 })],
        after: [item('Request', { a: 2, b: 'x' }, 'card'), item('200 OK', { id: 1 }), item('201 Created', { id: 2 })],
      },
    })
    block.on('copy', (c) => copies.push(c.side))
    // the request (changed): its control, Diff selected and dotted
    const tabs = [...block.root.querySelectorAll<HTMLElement>('.lb-xs-i')[0]!.querySelectorAll<HTMLElement>('[role="tab"]')]
    expect(tabs.map((t) => `${t.textContent}${t.getAttribute('aria-selected') === 'true' ? '*' : ''}`)).toEqual([
      'Before',
      'After',
      'Diff*',
    ])
    expect(tabs[2]!.querySelector('.lb-xdot')).toBeTruthy()
    await until(() => !!block.root.querySelector('.lb-xd-chg'))
    expect(block.root.querySelector('.lb-xd-chg')!.textContent).toContain('"a": 1 → 2')
    // Before: that version pretty; ← moves back to After
    click(block.root.querySelector<HTMLElement>('[data-tab="before"]')!)
    expect(values(block)[0]).toBe(JSON.stringify({ a: 1, b: 'x' }, null, 2))
    const before = block.root.querySelector<HTMLElement>('[data-tab="before"]')!
    before.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    expect(block.root.querySelector('[data-tab="after"]')!.getAttribute('aria-selected')).toBe('true')
    click(block.root.querySelector('[data-act="ex-copy"]')!)
    expect(copies).toEqual(['after'])
    // the unchanged response: no control
    expect(block.root.querySelectorAll('.lb-xs-i')[1]!.querySelector('.lb-xseg')).toBeNull()
    // the title rows; every response's examples (a block of its own: no lines to follow); the control row of the changed one
    expect(heads(block)).toEqual(['Request · card', '200 OK', '404 Not foundremoved', '201 Createdadded'])
    expect(ctls(block)).toEqual(['BeforeAfterDiff', '', '', ''])
    block.destroy()
  })

  it('a comparison: several named examples of a place are one item with a dropdown; added / removed say so, a rename reads old → new', () => {
    const el = document.createElement('div')
    document.body.append(el)
    const block = createExamples(el, {
      oneResponse: false,
      diff: {
        before: [item('Request', { a: 1 }, 'bird'), item('Request', { b: 1 }, 'cat'), item('Request', { b: 2 }, 'gone')],
        after: [
          item('Request', { a: 1 }, 'parrot'),
          item('Request', { b: 1 }, 'cat'),
          item('Request', { c: 1 }, 'new'),
          item('Request', { c: 2 }, 'newer'),
        ],
      },
    })
    // the first that changed is shown: the removed one, its word in the title row, no Before | After | Diff
    expect(heads(block)).toEqual(['Requestremoved'])
    expect(block.root.querySelector('.lb-xseg')).toBeNull()
    // the dropdown on the control row under the title: the one shown, "4 more", 2 of them changed; its list dots them
    expect(block.root.querySelector('.lb-xs-c > .lb-xpick')).toBeTruthy()
    expect(ctls(block)).toEqual(['Example: gone, 4 more2'])
    expect(segs(block)).toEqual(['bird → parrot', 'cat', 'gone·*', 'new·', 'newer·'])
    // an option picked: that example shown
    block.root.querySelector<HTMLElement>('.lb-xpick .lb-swo[data-i="3"]')!.click()
    expect(heads(block)).toEqual(['Requestadded'])
    expect(segs(block)).toEqual(['bird → parrot', 'cat', 'gone·', 'new·*', 'newer·'])
    block.destroy()
  })
})

describe('example value helpers', () => {
  it('jsonHtml escapes the document text it colours', () => {
    const html = jsonHtml(JSON.stringify({ '<b>': '<img src=x onerror=alert(1)>' }, null, 2))
    expect(html).not.toContain('<img')
    expect(html).not.toContain('<b>')
    const d = document.createElement('div')
    d.innerHTML = html
    expect(d.textContent).toBe(JSON.stringify({ '<b>': '<img src=x onerror=alert(1)>' }, null, 2))
  })
})
