// The viewer style kept per browser (src/lines/style.ts): what readStyle makes of stored values (earlier names, the
// deprecated examples 'panel', values out of bounds or of the wrong type, a broken entry), what writeStyle keeps, the
// sizes' bounds, onStyle, and what an example shows (exampleShown).
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import {
  blockHeightOf,
  DEFAULT_STYLE,
  EX_HEIGHT,
  EX_SHARE,
  EX_SIDEBAR,
  exampleShown,
  onStyle,
  readStyle,
  shareOf,
  sidebarWidthOf,
  writeStyle,
} from '../../../src/lines/style'

const KEY = 'avViewerStyle'
const stored = (v: unknown) => localStorage.setItem(KEY, typeof v === 'string' ? v : JSON.stringify(v))

beforeEach(() => localStorage.clear())
afterEach(() => localStorage.clear())

describe('readStyle', () => {
  it('nothing stored, a broken entry or a non-object: the defaults', () => {
    expect(readStyle()).toEqual(DEFAULT_STYLE)
    stored('{not json')
    expect(readStyle()).toEqual(DEFAULT_STYLE)
    stored('null')
    expect(readStyle()).toEqual(DEFAULT_STYLE)
  })

  it("examples 'panel' (the earlier name) is read as 'sidebar', an earlier 'inline' as 'block'; an unknown value is unset", () => {
    stored({ examples: 'panel' })
    expect(readStyle().examples).toBe('sidebar')
    stored({ examples: 'inline' })
    expect(readStyle().examples).toBe('block')
    for (const v of ['block', 'tab', 'sidebar'] as const) {
      stored({ examples: v })
      expect(readStyle().examples).toBe(v)
    }
    stored({ examples: 'popup' })
    expect(readStyle()).not.toHaveProperty('examples')
  })

  it('the earlier names of colored, darken, rounded and options are read', () => {
    stored({ levelColors: 'on', shade: 'off', corners: 'square', switch: 'dropdown' })
    expect(readStyle()).toMatchObject({ colored: true, darken: false, rounded: false, options: 'dropdown' })
    // the current names come first
    stored({ colored: false, levelColors: 'on', options: 'list', switch: 'dropdown' })
    expect(readStyle()).toMatchObject({ colored: false, options: 'list' })
  })

  it('values of the wrong type or unknown fall back to the defaults, one by one', () => {
    stored({ blocks: 'boxes', chevron: 'arrow', annotations: 'yes', scroll: 'mini', blocksOk: true })
    const s = readStyle()
    expect(s).toMatchObject({ blocks: DEFAULT_STYLE.blocks, chevron: DEFAULT_STYLE.chevron, annotations: true })
    expect(s).not.toHaveProperty('scroll')
    expect(s).not.toHaveProperty('blocksOk')
  })

  it('an earlier examplesExpanded (examples in the lines are always pretty now) is ignored', () => {
    stored({ examplesExpanded: true, blocks: 'frame' })
    const s = readStyle()
    expect(s).not.toHaveProperty('examplesExpanded')
    expect(s.blocks).toBe('frame')
  })

  it('the sizes are held within their bounds when read, whatever was stored', () => {
    stored({ examplesColumn: 0.1, examplesHeight: 99999, examplesSidebar: 100 })
    expect(readStyle()).toMatchObject({ examplesColumn: EX_SHARE.min, examplesHeight: EX_HEIGHT.max, examplesSidebar: EX_SIDEBAR.min })
  })
})

describe('the sizes', () => {
  it('shareOf: rounded to 0.001 and held in 0.25–0.6; not a finite number: unset', () => {
    expect(shareOf(0.41234)).toBe(0.412)
    expect(shareOf(0)).toBe(EX_SHARE.min)
    expect(shareOf(1)).toBe(EX_SHARE.max)
    expect(shareOf(Number.NaN)).toBeUndefined()
    expect(shareOf(Number.POSITIVE_INFINITY)).toBeUndefined()
    expect(shareOf('0.4')).toBeUndefined()
  })

  it('blockHeightOf and sidebarWidthOf: whole px within their bounds; 0, negative or not a number: unset (the default)', () => {
    expect(blockHeightOf(300.4)).toBe(300)
    expect(blockHeightOf(1)).toBe(EX_HEIGHT.min)
    expect(blockHeightOf(0)).toBeUndefined()
    expect(blockHeightOf(-5)).toBeUndefined()
    expect(blockHeightOf('auto')).toBeUndefined()
    expect(sidebarWidthOf(500.6)).toBe(501)
    expect(sidebarWidthOf(10_000)).toBe(EX_SIDEBAR.max)
    expect(sidebarWidthOf(0)).toBeUndefined()
    expect(sidebarWidthOf(null)).toBeUndefined()
  })
})

describe('writeStyle', () => {
  it('merges with what is stored and keeps the rest; examples undefined clears it; sizes stored within bounds', () => {
    writeStyle({ blocks: 'frame', examples: 'tab', examplesSidebar: 9000 })
    const next = writeStyle({ colored: true })
    expect(next).toMatchObject({ blocks: 'frame', colored: true, examples: 'tab', examplesSidebar: EX_SIDEBAR.max })
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ blocks: 'frame', examples: 'tab', examplesSidebar: EX_SIDEBAR.max })
    writeStyle({ examples: undefined })
    expect(JSON.parse(localStorage.getItem(KEY)!)).not.toHaveProperty('examples')
    expect(readStyle().blocks).toBe('frame')
  })

  it("a deprecated 'panel' written by an earlier host is read back as 'sidebar'", () => {
    writeStyle({ examples: 'panel' as never })
    expect(readStyle().examples).toBe('sidebar')
  })

  it('tells every listener on the page; the unbind stops it; a storage event of another key does not', () => {
    let n = 0
    const off = onStyle(() => n++)
    writeStyle({ darken: false })
    expect(n).toBe(1)
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
    expect(n).toBe(2)
    off()
    writeStyle({ darken: true })
    expect(n).toBe(2)
  })
})

describe('exampleShown', () => {
  it("'json' / 'yaml' fixed, no toggle, the pick ignored; a toggle starts on its first format unless the reader picked", () => {
    expect(exampleShown('json', 'yaml')).toEqual({ format: 'json', toggle: false })
    expect(exampleShown('yaml', 'json')).toEqual({ format: 'yaml', toggle: false })
    expect(exampleShown(undefined, undefined)).toEqual({ format: 'json', toggle: true })
    expect(exampleShown('yaml-json', undefined)).toEqual({ format: 'yaml', toggle: true })
    expect(exampleShown('yaml-json', 'json')).toEqual({ format: 'json', toggle: true })
    expect(exampleShown('json-yaml', 'yaml')).toEqual({ format: 'yaml', toggle: true })
  })
})
