// The examples' controls out of the lines: JSON | YAML (the toggle, Copy, the style's exampleFormat and its
// precedence), the named examples' dropdown (its list, the keyboard), the lines' switch fitting and the sizes (the
// column's share, the sidebar's width: handles, keys, the style), a block in the document (the prefix sums, the preview).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createExamples } from '../../../src/dom/examples'
import { copyText, docsView, formatsOf } from '../../../src/lines/example-view'
import type { ExampleItem } from '../../../src/lines/examples'
import { fitSegments } from '../../../src/lines/seg-fit'
import type { Projection } from '../../../src/lines/store/projection'
import { previewLine } from '../../../src/lines/preview'
import { readStyle, writeStyle } from '../../../src/lines/style'
import { LinesView, type LinesViewOptions } from '../../../src/lines/view'
import { EXAMPLES } from '../../../docs/.vitepress/examples/examples'
import { createSession } from '../../../src/session/session'
import { parseLines } from '../../helpers/dsl'
import { frames, host, key, LINE, lineHeights } from '../../helpers/geometry'

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  document.body.innerHTML = ''
  lineHeights.clear()
  localStorage.clear()
})

const item = (where: string, value: unknown, title?: string, media?: string): ExampleItem => ({
  where,
  ...(title ? { title } : {}),
  ...(media ? { media } : {}),
  generated: false,
  parts: [{ label: '', value: typeof value === 'string' ? value : JSON.stringify(value) }],
})
const mount = (o: Parameters<typeof createExamples>[1]) => {
  const el = document.createElement('div')
  document.body.append(el)
  return createExamples(el, o)
}
const code = (root: HTMLElement, i = 0) =>
  [...root.querySelectorAll('.lb-xbody')[i]!.querySelectorAll('.lb-xd-code')].map((c) => c.textContent).join('\n')
const press = (el: Element, k: string, o: { shift?: boolean } = {}) => el.dispatchEvent(key(k, o))

describe('JSON | YAML', () => {
  it('a JSON object or array offers it; text, XML and a YAML media type do not', () => {
    expect(formatsOf(docsView(item('Request', { a: 1 }), 'x'))).toBe(true)
    expect(formatsOf(docsView(item('Request', [1]), 'x'))).toBe(true)
    expect(formatsOf(docsView(item('Request', 'plain text'), 'x'))).toBe(false)
    expect(formatsOf(docsView(item('Request', '<pet><name>Rex</name></pet>', undefined, 'application/xml'), 'x'))).toBe(false)
    expect(formatsOf(docsView(item('Request', { a: 1 }, undefined, 'application/yaml'), 'x'))).toBe(false)
    expect(formatsOf(docsView(item('Request body · application/x-yaml · required', { a: 1 }), 'x'))).toBe(false)
    expect(formatsOf(docsView(item('Request', { a: 1 }, undefined, 'application/vnd.api+json'), 'x'))).toBe(true)
  })

  it('the toggle shows the value as YAML, keeps it page-wide, and Copy copies YAML', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const b = mount({ items: [item('Request', { name: 'Rex', tags: ['a'] }), item('200 OK', 'text, no toggle')] })
    expect(b.root.querySelectorAll('.lb-xfmt').length).toBe(1)
    expect(code(b.root)).toContain('"name": "Rex"')
    const yaml = b.root.querySelector<HTMLElement>('[data-act="ex-fmt"][data-fmt="yaml"]')!
    yaml.click()
    expect(readStyle().exampleFormatPick).toBe('yaml')
    expect(code(b.root)).toBe(['name: Rex', 'tags:', '  - a'].join('\n'))
    expect(b.root.querySelector('[data-fmt="yaml"]')!.getAttribute('aria-checked')).toBe('true')
    b.root.querySelector<HTMLElement>('[data-act="ex-copy"]')!.click()
    expect(writeText).toHaveBeenLastCalledWith('name: Rex\ntags:\n  - a')
    // another component on the page follows the style
    const c = mount({ items: [item('Request', { k: 1 })] })
    expect(code(c.root)).toBe('k: 1')
    b.destroy()
    c.destroy()
  })

  it('← / → on the radio group move and choose', () => {
    const b = mount({ items: [item('Request', { k: 1 })] })
    const json = b.root.querySelector<HTMLElement>('[data-fmt="json"]')!
    json.focus()
    press(json, 'ArrowRight')
    expect(readStyle().exampleFormatPick).toBe('yaml')
    expect(document.activeElement).toBe(b.root.querySelector('[data-fmt="yaml"]'))
    press(document.activeElement!, 'ArrowLeft')
    expect(readStyle().exampleFormatPick).toBe('json')
    b.destroy()
  })

  it('the four modes: json / yaml always (no toggle), json-yaml / yaml-json a toggle that starts on JSON / YAML', () => {
    const shown = (exampleFormat?: 'json' | 'yaml' | 'json-yaml' | 'yaml-json') => {
      const b = mount({ items: [item('Request', { k: 1 })], ...(exampleFormat ? { exampleFormat } : {}) })
      const r = { toggle: !!b.root.querySelector('.lb-xfmt'), yaml: code(b.root) === 'k: 1' }
      b.destroy()
      return r
    }
    expect(shown('json')).toEqual({ toggle: false, yaml: false })
    expect(shown('yaml')).toEqual({ toggle: false, yaml: true })
    expect(shown('json-yaml')).toEqual({ toggle: true, yaml: false })
    expect(shown('yaml-json')).toEqual({ toggle: true, yaml: true })
    // the default: json-yaml
    expect(shown()).toEqual({ toggle: true, yaml: false })
  })

  it("precedence: the option, else the style's mode, else json-yaml; the reader's pick wins over a toggle's start only", () => {
    expect(readStyle().exampleFormat).toBeUndefined()
    writeStyle({ exampleFormat: 'yaml-json' })
    const styled = mount({ items: [item('Request', { k: 1 })] })
    const own = mount({ items: [item('Request', { k: 1 })], exampleFormat: 'json-yaml' })
    expect(code(styled.root)).toBe('k: 1')
    expect(code(own.root)).toContain('"k": 1')
    // the reader picks JSON on a toggle: every toggle on the page follows, whatever it starts on
    styled.root.querySelector<HTMLElement>('[data-act="ex-fmt"][data-fmt="json"]')!.click()
    expect(readStyle().exampleFormatPick).toBe('json')
    expect(readStyle().exampleFormat).toBe('yaml-json')
    expect(code(styled.root)).toContain('"k": 1')
    own.root.querySelector<HTMLElement>('[data-act="ex-fmt"][data-fmt="yaml"]')!.click()
    expect(code(own.root)).toBe('k: 1')
    expect(code(styled.root)).toBe('k: 1')
    // the pick does not override 'json' / 'yaml'
    const fixed = mount({ items: [item('Request', { k: 1 })], exampleFormat: 'json' })
    expect(code(fixed.root)).toContain('"k": 1')
    writeStyle({ exampleFormat: 'json' })
    expect(code(styled.root)).toContain('"k": 1')
    expect(styled.root.querySelector('.lb-xfmt')).toBeNull()
    expect(readStyle().exampleFormatPick).toBe('yaml')
    own.destroy()
    styled.destroy()
    fixed.destroy()
  })

  it("stored values: an earlier exampleFormat (json / yaml) is the reader's pick; unknown values are dropped", () => {
    localStorage.setItem('avViewerStyle', JSON.stringify({ exampleFormat: 'yaml' }))
    expect(readStyle().exampleFormat).toBeUndefined()
    expect(readStyle().exampleFormatPick).toBe('yaml')
    localStorage.setItem('avViewerStyle', JSON.stringify({ exampleFormat: 'toml', exampleFormatMode: 'xml' }))
    expect(readStyle().exampleFormat).toBeUndefined()
    expect(readStyle().exampleFormatPick).toBeUndefined()
    writeStyle({ exampleFormat: 'yaml', exampleFormatPick: 'json' })
    const stored = JSON.parse(localStorage.getItem('avViewerStyle')!)
    expect(stored.exampleFormatMode).toBe('yaml')
    expect(stored.exampleFormatPick).toBe('json')
    expect(stored.exampleFormat).toBeUndefined()
    expect(readStyle().exampleFormat).toBe('yaml')
  })

  it('copyText: YAML of each part, JSON pretty, a text value as written', () => {
    const v = docsView(item('Request', { a: { b: [1, { c: 'x y' }] } }), 'x')
    expect(copyText(v, 'after', 'yaml')).toBe(['a:', '  b:', '    - 1', '    - c: x y'].join('\n'))
    expect(copyText(v, 'after', 'json')).toBe(JSON.stringify({ a: { b: [1, { c: 'x y' }] } }, null, 2))
    expect(copyText(docsView(item('Request', 'just text'), 'x'), 'after', 'yaml')).toBe('just text')
  })
})

describe('the named examples dropdown', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => item('Request', { i }, `a-rather-long-example-name-${i}`))
  const btn = (root: HTMLElement) => root.querySelector<HTMLElement>('.lb-xpick > .lb-swdd-b')!
  const layer = () => document.getElementById('lb-layer')!
  const opts = () => [...layer().querySelectorAll<HTMLElement>('.lb-swo:not([hidden])')]

  it('one item per place, a dropdown on its control row naming the one shown; its list names them all', () => {
    const b = mount({ items: many(6) })
    expect(b.root.querySelectorAll('.lb-xs-i').length).toBe(1)
    // the title row says the place; the dropdown is on the row under it
    expect(b.root.querySelector('.lb-xs-h')!.textContent).toBe('Request')
    expect(b.root.querySelector('.lb-xs-c > .lb-xpick')).toBeTruthy()
    expect(b.root.querySelector('.lb-swseg')).toBeNull()
    expect(btn(b.root).querySelector('.lb-label')!.textContent).toBe('a-rather-long-example-name-0')
    expect(btn(b.root).getAttribute('aria-haspopup')).toBe('listbox')
    expect(b.root.querySelectorAll('.lb-xpick .lb-swpop .lb-swo').length).toBe(6)
    btn(b.root).click()
    expect(opts().length).toBe(6)
    opts()[2]!.click()
    expect(code(b.root)).toContain('"i": 2')
    expect(btn(b.root).querySelector('.lb-label')!.textContent).toBe('a-rather-long-example-name-2')
    expect(document.activeElement).toBe(btn(b.root))
    b.destroy()
  })

  it('Enter, Space or ↓ open its list in the layer, ↓ / ↑ / End move, Enter chooses; Escape closes back to the button', () => {
    const b = mount({ items: many(5) })
    btn(b.root).focus()
    press(btn(b.root), 'Enter')
    expect(btn(b.root).getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(opts()[0])
    press(document.activeElement!, 'ArrowDown')
    expect(document.activeElement).toBe(opts()[1])
    press(document.activeElement!, 'ArrowUp')
    press(document.activeElement!, 'ArrowUp')
    expect(document.activeElement).toBe(opts()[4])
    press(document.activeElement!, 'Escape')
    expect(document.querySelector('#lb-layer .lb-swpop')).toBeNull()
    expect(document.activeElement).toBe(btn(b.root))
    press(btn(b.root), 'ArrowDown')
    press(document.activeElement!, 'End')
    press(document.activeElement!, 'Enter')
    expect(document.querySelector('#lb-layer .lb-swpop')).toBeNull()
    expect(code(b.root)).toContain('"i": 4')
    // the dropdown names the one chosen, focused
    expect(document.activeElement).toBe(btn(b.root))
    expect(btn(b.root).textContent).toContain('a-rather-long-example-name-4')
    press(btn(b.root), ' ')
    expect(document.querySelector('#lb-layer .lb-swpop')).toBeTruthy()
    press(document.activeElement!, 'Escape')
    b.destroy()
  })

  it('a comparison dots the changed examples and names a rename old → new', () => {
    const b = mount({
      diff: {
        before: [item('Request', { a: 1 }, 'one'), item('Request', { b: 1 }, 'two'), item('Request', { c: 1 }, 'old')],
        after: [item('Request', { a: 2 }, 'one'), item('Request', { b: 1 }, 'two'), item('Request', { c: 1 }, 'new')],
      },
    })
    const os = [...b.root.querySelectorAll<HTMLElement>('.lb-xpick .lb-swo')]
    expect(os.map((s) => s.querySelector('.lb-label')!.textContent)).toEqual(['one', 'two', 'old → new'])
    expect(os.map((s) => !!s.querySelector('.lb-xdot'))).toEqual([true, false, false])
    // the one shown (the first that changed) has its dot on the button; the others: none changed
    expect(btn(b.root).querySelector('.lb-label')!.textContent).toBe('one')
    expect(btn(b.root).querySelector('.lb-xdot')).toBeTruthy()
    expect(btn(b.root).querySelector('.lb-xmk')).toBeNull()
    // Before | After | Diff on the right of the same row
    expect(b.root.querySelector('.lb-xs-c > .lb-xseg')).toBeTruthy()
    b.destroy()
  })
})

describe('fitting a switch: the segments that do not fit go behind "+N more"', () => {
  /** a line 400 px wide: a title 100 px, the switch, a control 80 px after it; segments `widths` px */
  function header(widths: number[], on = 0, changed: number[] = []) {
    const cell = document.createElement('div')
    const title = document.createElement('span')
    const sw = document.createElement('span')
    sw.className = 'lb-tk-sw lb-swseg'
    sw.innerHTML =
      widths
        .map(
          (w, i) =>
            `<span role="tab" class="lb-swi${i === on ? ' lb-on' : ''}" data-i="${i}" data-w="${w}"><span class="lb-label">n${i}</span><span class="lb-mk">${changed.includes(i) ? '●' : ''}</span></span>`,
        )
        .join('') +
      `<span class="lb-swmore" data-w="70" hidden><span class="lb-label"></span><span class="lb-mk"></span></span><div class="lb-swpop" hidden>${widths.map((_, i) => `<div class="lb-swo" data-i="${i}"></div>`).join('')}</div>`
    const fmt = document.createElement('span')
    cell.append(title, sw, fmt)
    document.body.append(cell)
    const box =
      (left: number, width: number, top = 0) =>
      () =>
        ({ left, right: left + width, width, top, bottom: top + 20, height: 20 }) as DOMRect
    cell.getBoundingClientRect = box(0, 400)
    title.getBoundingClientRect = box(0, 100)
    fmt.getBoundingClientRect = box(0, 80)
    sw.getBoundingClientRect = box(0, 0)
    // the picker's width: its shown segments' and "+N more"'s
    Object.defineProperty(sw, 'scrollWidth', {
      get: () =>
        [...sw.querySelectorAll<HTMLElement>(':scope > .lb-swi, :scope > .lb-swmore')]
          .filter((x) => !x.hidden)
          .reduce((s, x) => s + Number(x.dataset.w), 0),
    })
    return sw
  }
  const shown = (sw: HTMLElement) => [...sw.querySelectorAll<HTMLElement>(':scope > .lb-swi:not([hidden])')].map((s) => s.dataset.i)
  const more = (sw: HTMLElement) => sw.querySelector<HTMLElement>('.lb-swmore')!

  it('everything fits: nothing hidden', () => {
    // room: 400 - (100 + 7) - (80 + 7) = 206
    const sw = header([60, 60, 60])
    fitSegments(sw)
    expect(shown(sw)).toEqual(['0', '1', '2'])
    expect(more(sw).hidden).toBe(true)
  })

  it('a title line that does not wrap, too narrow even for the chosen one and "+N more": the chosen name opens them all', () => {
    const sw = header([250, 60, 60])
    Object.assign(sw.parentElement!.style, { display: 'flex', flexWrap: 'nowrap' })
    fitSegments(sw)
    expect(shown(sw)).toEqual([])
    expect(more(sw).hidden).toBe(false)
    expect(more(sw).classList.contains('lb-swdrop')).toBe(true)
    expect(more(sw).querySelector('.lb-label')!.textContent).toBe('n0')
    // its list: every name, the chosen one too
    expect([...sw.querySelectorAll<HTMLElement>('.lb-swpop .lb-swo')].filter((o) => !o.hidden).length).toBe(3)
    // fitted again with room: segments again, no dropdown
    sw.parentElement!.getBoundingClientRect = () => ({ left: 0, right: 900, width: 900, top: 0, bottom: 20, height: 20 }) as DOMRect
    fitSegments(sw)
    expect(more(sw).classList.contains('lb-swdrop')).toBe(false)
    expect(shown(sw)).toEqual(['0', '1', '2'])
  })

  it('too wide: the last ones hide first, the chosen one stays, "+N more" counts them and its list shows only them', () => {
    const sw = header([60, 60, 60, 60, 60], 4, [3])
    fitSegments(sw)
    // 206 px: two segments of 60 and "+N more" (70) fit
    expect(shown(sw)).toEqual(['0', '4'])
    expect(more(sw).hidden).toBe(false)
    expect(more(sw).querySelector('.lb-label')!.textContent).toBe('+3 more')
    // one hidden option changed: its count
    expect(more(sw).querySelector('.lb-mk')!.textContent).toBe('● 1')
    expect([...sw.querySelectorAll<HTMLElement>('.lb-swpop .lb-swo')].filter((o) => !o.hidden).map((o) => o.dataset.i)).toEqual([
      '1',
      '2',
      '3',
    ])
  })

  it('fitted again from scratch at another width', () => {
    const sw = header([60, 60, 60, 60, 60])
    fitSegments(sw)
    expect(shown(sw)).toEqual(['0', '1'])
    sw.parentElement!.getBoundingClientRect = () => ({ left: 0, right: 600, width: 600, top: 0, bottom: 20, height: 20 }) as DOMRect
    fitSegments(sw)
    // 406 px: all five (300) fit
    expect(shown(sw)).toEqual(['0', '1', '2', '3', '4'])
    expect(more(sw).hidden).toBe(true)
  })
})

// ---- sizes ------------------------------------------------------------------------------------------------------------

const j = (v: unknown) => JSON.stringify(v)
const DSL = `=_0 m:PATCH | n:/pets/{id}
S_0 Request body :: application/json
=_0 n:name | t:string
=_0 n:status | t:string
~a0 z:example | h:Example | -c:${j({ name: 'Rex', status: 'available' })} | +c:${j({ name: 'Rex', status: 'sold' })}
R~a 200 OK
=_0 z:▾ | t:Body | c:application/json
=_1 n:id | t:integer
=_1 n:status | t:string
~a1 z:example | h:Example | -c:${j({ id: 1, status: 'a' })} | +c:${j({ id: 1, status: 'b', tags: ['x'] })}`
const view = (o: Partial<LinesViewOptions>) => {
  const h = host()
  return { h, v: new LinesView(h, parseLines(DSL), { view: 'inline', ...o } as LinesViewOptions) }
}
const proj = (v: LinesView) => (v as unknown as { proj: Projection }).proj
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5))
  await frames(2)
}

describe('sizes kept page-wide in the style', () => {
  it('the style reads and writes them within their bounds; unset is the default', () => {
    expect(readStyle().examplesColumn).toBeUndefined()
    writeStyle({ examplesColumn: 0.9, examplesSidebar: 5000 })
    expect(readStyle()).toMatchObject({ examplesColumn: 0.6, examplesSidebar: 720 })
    writeStyle({ examplesSidebar: undefined })
    expect(readStyle().examplesSidebar).toBeUndefined()
    expect(JSON.parse(localStorage.getItem('avViewerStyle')!)).not.toHaveProperty('examplesSidebar')
    // the block's height is no size any more: a stored one is dropped
    localStorage.setItem('avViewerStyle', JSON.stringify({ examplesHeight: 300 }))
    expect(readStyle()).not.toHaveProperty('examplesHeight')
    localStorage.setItem('avViewerStyle', JSON.stringify({ examplesColumn: 'wide', examplesSidebar: -3 }))
    expect(readStyle().examplesColumn).toBeUndefined()
    expect(readStyle().examplesSidebar).toBeUndefined()
  })

  it("the column's divider: ← / → move it and keep it; the option comes first, else the style", async () => {
    const { h, v } = view({ examples: 'block' })
    await settle()
    const root = h.querySelector<HTMLElement>('.lb-root')!
    expect(root.style.getPropertyValue('--lb-xshare')).toBe('0.4')
    const div = h.querySelector<HTMLElement>('.lb-xdiv')!
    press(div, 'ArrowLeft')
    expect(readStyle().examplesColumn).toBe(0.42)
    expect(root.style.getPropertyValue('--lb-xshare')).toBe('0.42')
    // another view on the page follows the style; one with its own share keeps it
    const other = view({ examples: 'block' })
    const own = view({ examples: 'block', examplesColumn: 0.3 })
    await settle()
    expect(other.h.querySelector<HTMLElement>('.lb-root')!.style.getPropertyValue('--lb-xshare')).toBe('0.42')
    expect(own.h.querySelector<HTMLElement>('.lb-root')!.style.getPropertyValue('--lb-xshare')).toBe('0.3')
    writeStyle({ examplesColumn: 0.5 })
    expect(other.h.querySelector<HTMLElement>('.lb-root')!.style.getPropertyValue('--lb-xshare')).toBe('0.5')
    expect(own.h.querySelector<HTMLElement>('.lb-root')!.style.getPropertyValue('--lb-xshare')).toBe('0.3')
    v.destroy()
    other.v.destroy()
    own.v.destroy()
  })

  it("the column's divider dragged: every move laid out on the same rows (the divider and the focus stay), kept once at the end", async () => {
    const { h, v } = view({ examples: 'block' })
    await settle()
    const root = h.querySelector<HTMLElement>('.lb-root')!
    const pane = h.querySelector<HTMLElement>('.lb-pane')!
    // happy-dom has no layout: the pane is 1000 px wide from 0
    pane.getBoundingClientRect = () =>
      ({ left: 0, right: 1000, width: 1000, top: 0, bottom: 600, height: 600, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
    const div = h.querySelector<HTMLElement>('.lb-xdiv')!
    const row = h.querySelector('.lb-pane > [data-k]')!
    const ev = (type: string, x: number) => new PointerEvent(type, { button: 0, clientX: x, pointerId: 7, bubbles: true, cancelable: true })
    div.dispatchEvent(ev('pointerdown', 600))
    const shares: string[] = []
    for (const x of [550, 500, 450, 600, 650]) {
      // the moves come to the window (the divider may be drawn again under the pointer)
      window.dispatchEvent(ev('pointermove', x))
      await frames(1)
      shares.push(root.style.getPropertyValue('--lb-xshare'))
    }
    expect(shares).toEqual(['0.45', '0.5', '0.55', '0.4', '0.35'])
    // laid out in place: the same divider and rows, nothing kept page-wide until the end
    expect(div.isConnected).toBe(true)
    expect(row.isConnected).toBe(true)
    expect(readStyle().examplesColumn).toBeUndefined()
    window.dispatchEvent(ev('pointerup', 650))
    expect(readStyle().examplesColumn).toBe(0.35)
    expect(div.isConnected).toBe(true)
    // ← / → keep the focus on the divider (the view is not drawn again for the share it kept)
    div.focus()
    press(div, 'ArrowLeft')
    press(div, 'ArrowLeft')
    expect(readStyle().examplesColumn).toBe(0.39)
    expect(document.activeElement).toBe(div)
    v.destroy()
  })

  it('a block is part of the document: its whole height in the prefix sums (no height handle, no inner scroll); revealLine follows', async () => {
    // happy-dom has no layout: the block's row is given its height
    lineHeights.set('L3:ex', 300)
    const { h, v } = view({ view: 'side-by-side', examples: 'block' })
    await settle()
    const p = proj(v)
    const k = p.posOf(p.itemOf('L3'))
    expect(p.sums[k + 1]! - p.sums[k]!).toBe(LINE + 300)
    expect(h.querySelector('.lb-xrz')).toBeNull()
    expect(h.querySelector<HTMLElement>('.lb-root')!.style.getPropertyValue('--lb-xbh')).toBe('')
    // a line under the block: revealed where the sums say
    expect(await v.revealLine('L8')).toBe(true)
    const at = p.posOf(p.itemOf('L8'))
    const top = (v as unknown as { lineTop(k: number): number }).lineTop(at)
    expect(top).toBeGreaterThan(v.scrollTop)
    expect(top).toBeLessThan(v.scrollTop + 600)
    expect(top).toBeGreaterThan(p.sums[k + 1]!)
    v.destroy()
  })

  it("the preview draws a block's rows: the line that holds it, then its rows, its height shared between them", async () => {
    lineHeights.set('L3:ex', 300)
    const { v } = view({ view: 'side-by-side', examples: 'block' })
    await settle()
    const p = proj(v)
    const rows = v.previewRows()!
    const k = p.posOf(p.itemOf('L3'))
    // the line's row, then the block's (the Examples heading, the title, the value's rows: `{`, name, status…)
    const next = rows.at(rows.top(0) + p.sums[k + 1]!)
    const extra = next - k - 1
    expect(extra).toBeGreaterThan(4)
    // the rows of the line and its block span the line's height; the next line's row starts where the line ends
    expect(rows.top(k)).toBe(rows.top(0) + p.sums[k]!)
    expect(rows.top(next)).toBe(rows.top(0) + p.sums[k + 1]!)
    expect(rows.count).toBeGreaterThan(p.count + extra)
    // a row of the block: in the block's part of the line, drawn as code
    const mid = rows.top(k) + LINE + 150
    const r = rows.at(mid)
    expect(r).toBeGreaterThan(k)
    expect(r).toBeLessThanOrEqual(k + extra)
    const out = previewLine()
    rows.line(r, out, true)
    expect(out.n).toBeGreaterThan(0)
    v.destroy()
  })

  it("the sidebar's width: a handle on its inner edge, its keys kept in the style; the width is the root's --lb-exs-w", async () => {
    writeStyle({ examplesSidebar: 400 })
    const { h, v } = view({ examples: 'sidebar' })
    await settle()
    const root = h.querySelector<HTMLElement>('.lb-root')!
    expect(root.style.getPropertyValue('--lb-exs-w')).toBe('400px')
    const rz = h.querySelector<HTMLElement>('.lb-exs > .lb-exs-rz')!
    expect(rz.getAttribute('role')).toBe('separator')
    press(rz, 'Home')
    expect(readStyle().examplesSidebar).toBe(260)
    expect(root.style.getPropertyValue('--lb-exs-w')).toBe('260px')
    rz.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }))
    expect(readStyle().examplesSidebar).toBeUndefined()
    expect(root.style.getPropertyValue('--lb-exs-w')).toBe('')
    v.destroy()
  })

  it("JSON | YAML in a view: the toggle changes the view and the style; an option's 'json' comes first (no toggle)", async () => {
    const { h, v } = view({ examples: 'block' })
    await settle()
    h.querySelector<HTMLElement>('.lb-xcol [data-act="ex-fmt"][data-fmt="yaml"]')!.click()
    await frames(2)
    expect(readStyle().exampleFormatPick).toBe('yaml')
    expect(h.querySelector('.lb-xcol .lb-xd')!.textContent).toContain('status: available → sold')
    const own = view({ examples: 'block', exampleFormat: 'json' })
    await settle()
    expect(own.h.querySelector('.lb-xcol .lb-xd')!.textContent).toContain('"status": "available" → "sold"')
    expect(own.h.querySelector('.lb-xcol .lb-xfmt')).toBeNull()
    v.destroy()
    own.v.destroy()
  })
})

describe('a comparison: examples made from the schema', () => {
  const PETS = EXAMPLES.find((e) => e.id === 'openapi')!
  const ENTRY = 'GET /pets/{petId}'

  it('every placement shows them, each side made from its own version (as the sidebar), JSON | YAML switches them', async () => {
    const s = createSession({ before: await PETS.before!(), after: await PETS.after() }, { worker: false })
    await s.whenReady()
    // the sidebar's: each version's documentation examples
    const sides = await s.examples(ENTRY, 'diff')
    const gen = (items: ExampleItem[]) => items.find((x) => x.generated && x.status === '200')!.parts[0]!.value
    const before = JSON.parse(gen(sides.before!))
    const after = JSON.parse(gen(sides.items))
    expect(before.id).toBe(0)
    expect(typeof after.id).toBe('string')
    const drawn: string[] = []
    for (const examples of ['block', 'tab', 'sidebar', 'inline'] as const)
      for (const layout of ['side-by-side', 'inline'] as const) {
        localStorage.clear()
        const h = host()
        const v = new LinesView(h, s.lines(ENTRY, { mode: 'diff' }), { view: layout, examples } as LinesViewOptions)
        const where = `${examples} ${layout}`
        for (let i = 0; i < 100 && !v.exampleSides().after.length; i++) await new Promise((r) => setTimeout(r, 10))
        // the lines' examples (every placement's): the generated one on each side, as its version's documentation
        const ex = v.exampleSides()
        expect(ex.diff, where).toBe(true)
        expect(gen(ex.before), where).toBe(gen(sides.before!))
        expect(gen(ex.after), where).toBe(gen(sides.items))
        // drawn out of the lines: its JSON | YAML switches both sides' bodies
        await settle()
        const box = () => h.querySelector<HTMLElement>('.lb-xb, .lb-xcol, .lb-xs')
        if (examples !== 'inline') {
          // a section with only generated examples opens on its schema (its changes are there)
          if (examples === 'tab') {
            expect(h.querySelector('.lb-xtp'), where).toBeNull()
            h.querySelector<HTMLElement>('[data-act="ex-tab"][data-tab="example"]')!.click()
            await settle()
          }
          const text = () => [...box()!.querySelectorAll('.lb-xd')].map((e) => e.textContent).join('\n')
          expect(box()!.textContent, where).toContain('generated')
          expect(text(), where).toContain('"id": 0')
          expect(text(), where).toContain(`"${after.id}"`)
          box()!.querySelector<HTMLElement>('[data-act="ex-fmt"][data-fmt="yaml"]')!.click()
          await settle()
          expect(text(), where).not.toContain('"id"')
          expect(text(), where).toContain('id: 0')
          expect(text(), where).toContain(after.id)
          drawn.push(where)
        }
        v.destroy()
      }
    // every placement out of the lines drew it (in the lines it is an example line: its toggle once opened: below)
    expect(drawn).toEqual(['block', 'tab', 'sidebar'].flatMap((e) => [`${e} side-by-side`, `${e} inline`]))
    s.destroy()
  })

  it('are never a change of their own: no marker, no dot, no state word, no stop of previous / next change', async () => {
    const s = createSession({ before: await PETS.before!(), after: await PETS.after() }, { worker: false })
    await s.whenReady()
    for (const examples of ['block', 'tab', 'sidebar'] as const) {
      localStorage.clear()
      const h = host()
      const v = new LinesView(h, s.lines(ENTRY, { mode: 'diff' }), { view: 'side-by-side', examples } as LinesViewOptions)
      for (let i = 0; i < 100 && !v.exampleSides().after.length; i++) await new Promise((r) => setTimeout(r, 10))
      await settle()
      // the schema's changes only, as before the generated examples showed in comparisons
      expect(v.changeStops.length, examples).toBe(8)
      expect(h.querySelector('.lb-xtab .lb-xdot'), examples).toBeNull()
      if (examples === 'tab') {
        h.querySelector<HTMLElement>('[data-act="ex-tab"][data-tab="example"]')!.click()
        await settle()
      }
      const box = h.querySelector<HTMLElement>('.lb-xr, .lb-xcol, .lb-xs')!
      expect(box.textContent, examples).toContain('generated')
      expect(h.querySelector('.lb-xr > .lb-g[data-hint]:not([data-hint=""]), .lb-xcg'), examples).toBeNull()
      expect(h.querySelector('.lb-xdot, .lb-xdotw, .lb-xtab .lb-xdot'), examples).toBeNull()
      v.destroy()
    }
    s.destroy()
  })
})
