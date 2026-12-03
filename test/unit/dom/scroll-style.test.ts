// The scrollbar as a page-wide setting (the viewer style's `scroll`) and the preview without ticks: precedence (the
// component's option > the viewer style > the component's default), live switching when the style changes, the
// preview bar without the ticks' strip and the standard bar with it.
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { EntryRef } from '../../../src/core/types'
import { EntryStack, type StackItem } from '../../../src/dom/stack'
import { scrollOptions } from '../../../src/lines/minimap'
import { readStyle, writeStyle } from '../../../src/lines/style'
import { LinesView } from '../../../src/lines/view'
import { parseLines } from '../../helpers/dsl'
import { frames, host } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

const DSL = [
  '=_0 n:root | t:object',
  '+n1 n:added | t:string',
  '-b1 n:gone | t:string',
  ...Array.from({ length: 60 }, (_, k) => `=_1 n:f${k} | t:string`),
].join('\n')
const bar = (root: HTMLElement) => root.querySelector<HTMLElement>('.lb-mm')
const modeOf = (root: HTMLElement) => {
  const m = bar(root)
  return !m ? 'none' : m.classList.contains('lb-mm-preview') ? 'preview' : 'standard'
}

describe('scroll option resolution', () => {
  it('an explicit mode wins; style or none: the style, else the default', () => {
    expect(scrollOptions('standard', 'preview', 'preview')).toEqual({ mode: 'standard' })
    expect(scrollOptions('none', 'preview', 'standard')).toEqual({ mode: 'none' })
    expect(scrollOptions(undefined, 'preview', 'standard')).toEqual({ mode: 'standard' })
    expect(scrollOptions('style', 'standard', undefined)).toEqual({ mode: 'standard' })
    expect(scrollOptions({ width: 90 }, 'preview', 'standard')).toEqual({ mode: 'standard', width: 90 })
    expect(scrollOptions({ mode: 'style', markers: false }, 'standard', 'preview')).toEqual({ mode: 'preview', markers: false })
  })

  it('the style keeps a scrollbar only when one is set; undefined clears it', () => {
    expect(readStyle().scroll).toBeUndefined()
    writeStyle({ scroll: 'standard' })
    expect(readStyle().scroll).toBe('standard')
    writeStyle({ annotations: false })
    expect(readStyle().scroll).toBe('standard')
    writeStyle({ scroll: undefined })
    expect(readStyle().scroll).toBeUndefined()
    expect('scroll' in JSON.parse(localStorage.getItem('avViewerStyle')!)).toBe(false)
  })
})

describe('a lines view follows the page-wide scrollbar', () => {
  it('default preview; the style switches it live; an explicit option is not overridden', async () => {
    const free = new LinesView(host(), parseLines(DSL), { view: 'side-by-side' })
    const fixed = new LinesView(host(), parseLines(DSL), { view: 'side-by-side', scroll: 'preview' })
    const embedLike = new LinesView(host(), parseLines(DSL), { view: 'side-by-side', scrollDefault: 'standard' })
    await frames()
    expect([modeOf(free.root), modeOf(fixed.root), modeOf(embedLike.root)]).toEqual(['preview', 'preview', 'standard'])
    expect(free.scrollMode).toBe('preview')
    free.scrollTo({ px: 300 })
    free.scroller!.flush()
    writeStyle({ scroll: 'standard' })
    expect([modeOf(free.root), modeOf(fixed.root), modeOf(embedLike.root)]).toEqual(['standard', 'preview', 'standard'])
    expect(free.scrollTop).toBe(300)
    writeStyle({ scroll: 'preview' })
    expect([modeOf(free.root), modeOf(fixed.root), modeOf(embedLike.root)]).toEqual(['preview', 'preview', 'preview'])
    // back to each component's default
    writeStyle({ scroll: undefined })
    expect([modeOf(free.root), modeOf(fixed.root), modeOf(embedLike.root)]).toEqual(['preview', 'preview', 'standard'])
    // setScroll('style') follows the style again after an explicit mode
    fixed.setScroll('standard')
    writeStyle({ scroll: 'preview' })
    expect(modeOf(fixed.root)).toBe('standard')
    fixed.setScroll('style')
    expect(modeOf(fixed.root)).toBe('preview')
    for (const v of [free, fixed, embedLike]) v.destroy()
  })

  it('a style change that keeps the bar does not replace it', async () => {
    writeStyle({ scroll: 'standard' })
    const v = new LinesView(host(), parseLines(DSL), { view: 'inline' })
    await frames()
    const el = bar(v.root)
    writeStyle({ annotations: false })
    expect(bar(v.root)).toBe(el)
    v.destroy()
  })
})

describe('a stack follows the page-wide scrollbar', () => {
  it('its own bar switches with the style; an explicit option wins', async () => {
    const items: StackItem[] = ['a', 'b', 'c'].map((id) => ({ e: { id, kind: 'operation', title: id, pointer: '' } as EntryRef }))
    const opts = { items, load: async () => parseLines(DSL), lines: () => ({ view: 'side-by-side' as const }) }
    const s = new EntryStack(host(), opts)
    const t = new EntryStack(host(), { ...opts, scroll: 'standard' })
    await frames()
    expect(s.scroller.minimap!.mode).toBe('preview')
    writeStyle({ scroll: 'standard' })
    expect(s.scroller.minimap!.mode).toBe('standard')
    writeStyle({ scroll: 'preview' })
    expect(t.scroller.minimap!.mode).toBe('standard')
    s.destroy()
    t.destroy()
  })
})

describe('preview without ticks, standard with ticks', () => {
  it('the preview has no ticks canvas: the miniature spans the bar; the standard bar has its ticks canvas', async () => {
    const p = new LinesView(host(), parseLines(DSL), { view: 'side-by-side', scroll: 'preview' })
    const st = new LinesView(host(), parseLines(DSL), { view: 'side-by-side', scroll: 'standard' })
    await frames()
    expect(p.root.querySelector('.lb-mm-preview .lb-mm-pv')).not.toBeNull()
    expect(p.root.querySelector('.lb-mm-preview .lb-mm-c')).toBeNull()
    expect(st.root.querySelector('.lb-mm-standard .lb-mm-c')).not.toBeNull()
    // switched live: the ticks come with the standard bar and go with it
    writeStyle({ scroll: 'standard' })
    p.setScroll('style')
    expect(p.root.querySelector('.lb-mm-standard .lb-mm-c')).not.toBeNull()
    p.setScroll('preview')
    expect(p.root.querySelector('.lb-mm-c')).toBeNull()
    p.destroy()
    st.destroy()
  })

  it("the stylesheet leaves no room for a strip at the preview's right edge", () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/lines/lines.css'), 'utf8')
    const rule = (sel: string) => css.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}'))?.[1] ?? ''
    expect(rule('.lb-mm-pv')).toMatch(/right:0/)
    expect(rule('.lb-mm-preview .lb-mm-th')).toMatch(/right:0/)
    expect(css).not.toMatch(/\.lb-mm-preview \.lb-mm-c/)
  })
})
