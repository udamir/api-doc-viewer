import { type Zoom, zoomOf } from './preview'

/**
 * Viewer style (docs/architecture/05 §5.4): ten parameters, one setting for every viewer on the page, kept per browser.
 */
export interface ViewerStyle {
  blocks: 'frame' | 'gutter' | 'tree'
  colored: boolean
  darken: boolean
  /** rounded corners: a frame's corners, a tree's connector to each block's last child (not for gutters) */
  rounded: boolean
  chevron: 'chevron' | 'triangle' | 'round'
  /** how the options of a choice show: segments, a dropdown, or every option listed inline under its caption */
  options: 'segments' | 'dropdown' | 'list'
  /** show descriptions, examples, docs and extensions; rules always show */
  annotations: boolean
  /**
   * examples of bodies, responses and messages, in documentation and comparisons: in the lines ('inline'), beside or
   * after each section ('block'), behind a Schema | Example tab on each section ('tab'), or in a sidebar beside the
   * lines ('sidebar'; 'panel', its earlier name, is deprecated and read as it). Unset (the default): each component's own default
   * (the viewer 'sidebar', the embed 'block', a lines view and a stack 'inline').
   */
  examples?: 'inline' | 'block' | 'tab' | 'sidebar'
  /**
   * examples drawn in the lines (bodies, responses, messages, parameter and schema examples; `examples: 'inline'` and a
   * comparison's examples) start pretty-printed instead of on one line; each still has its own Show pretty / Collapse
   * (default false: one line). The examples panel and columns always draw their values pretty-printed.
   */
  examplesExpanded: boolean
  /**
   * the scrollbar of every pane of lines that does not set its own `scroll`: 'preview' a miniature of the lines,
   * 'standard' a thin bar with ticks for the changes and problems; unset (the default): each component's own default
   * (the viewer and a lines view 'preview', the embed 'standard')
   */
  scroll?: 'preview' | 'standard'
  /**
   * the preview's zoom of every pane that does not set its own (`scroll.zoom`): 'auto' (unset, the default), 'fit', or
   * px per line (2: VS Code's minimap). A reader's zoom on a bar (its buttons, Ctrl + wheel) stays with that bar.
   */
  scrollZoom?: Zoom
  /** the preview's width (px) of every pane that does not set its own (`scroll.width`); unset: 80 */
  scrollWidth?: number
  /**
   * how examples out of the lines (block, column, tab, sidebar, `createExamples`) show a JSON value: as JSON or as
   * YAML (the same rows, the same marks of a comparison); the reader's JSON | YAML toggle sets it page-wide (default
   * 'json'). A component's own `exampleFormat` option comes first.
   */
  exampleFormat: 'json' | 'yaml'
  /** the examples column's share of the lines' width (examples 'block' beside a section), 0.25–0.6; unset: 0.4 */
  examplesColumn?: number
  /**
   * the most an example block after a section and an Example tab's panel show (px, at least 120) before their code
   * scrolls inside them; unset ('auto'): as tall as their content, up to 480
   */
  examplesHeight?: number
  /** the examples sidebar's width (px, 260–720); unset: 380 */
  examplesSidebar?: number
}

export const DEFAULT_STYLE: ViewerStyle = {
  blocks: 'tree',
  colored: false,
  darken: true,
  rounded: true,
  chevron: 'triangle',
  options: 'segments',
  annotations: true,
  examplesExpanded: false,
  exampleFormat: 'json',
}
const KEY = 'avViewerStyle'
const EVENT = 'av-style'
/** the style written on this page when there is no storage (private mode): this page keeps it */
let memory: string | undefined

function stored(): string | null | undefined {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return memory
  }
}

export function readStyle(): ViewerStyle {
  try {
    const g = JSON.parse(stored() || '{}') || {}
    return {
      blocks: g.blocks === 'frame' || g.blocks === 'gutter' || g.blocks === 'tree' ? g.blocks : DEFAULT_STYLE.blocks,
      colored: g.colored ?? (g.levelColors !== undefined ? g.levelColors === 'on' : DEFAULT_STYLE.colored),
      darken: g.darken ?? (g.shade !== undefined ? g.shade === 'on' : DEFAULT_STYLE.darken),
      rounded: g.rounded ?? (g.corners !== undefined ? g.corners === 'rounded' : DEFAULT_STYLE.rounded),
      chevron: g.chevron === 'chevron' || g.chevron === 'triangle' || g.chevron === 'round' ? g.chevron : DEFAULT_STYLE.chevron,
      // `switch` is the parameter's earlier name
      options:
        g.options === 'dropdown' || g.options === 'list' || g.options === 'segments'
          ? g.options
          : g.switch === 'dropdown'
            ? 'dropdown'
            : 'segments',
      annotations: typeof g.annotations === 'boolean' ? g.annotations : DEFAULT_STYLE.annotations,
      ...(g.examples === 'inline' || g.examples === 'block' || g.examples === 'tab' || g.examples === 'sidebar'
        ? { examples: g.examples }
        : g.examples === 'panel'
          ? { examples: 'sidebar' as const }
          : {}),
      examplesExpanded: typeof g.examplesExpanded === 'boolean' ? g.examplesExpanded : DEFAULT_STYLE.examplesExpanded,
      ...(g.scroll === 'preview' || g.scroll === 'standard' ? { scroll: g.scroll } : {}),
      ...(zoomOf(g.scrollZoom) !== undefined ? { scrollZoom: zoomOf(g.scrollZoom) } : {}),
      ...(widthOf(g.scrollWidth) !== undefined ? { scrollWidth: widthOf(g.scrollWidth) } : {}),
      exampleFormat: g.exampleFormat === 'yaml' ? 'yaml' : 'json',
      ...(shareOf(g.examplesColumn) !== undefined ? { examplesColumn: shareOf(g.examplesColumn) } : {}),
      ...(blockHeightOf(g.examplesHeight) !== undefined ? { examplesHeight: blockHeightOf(g.examplesHeight) } : {}),
      ...(sidebarWidthOf(g.examplesSidebar) !== undefined ? { examplesSidebar: sidebarWidthOf(g.examplesSidebar) } : {}),
    }
  } catch {
    return { ...DEFAULT_STYLE }
  }
}

/** a preview's width: a positive number of px (at least 16, at most 400) */
const widthOf = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.max(16, Math.min(400, Math.round(v))) : undefined

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** the examples column: least, default and most share of the lines' width */
export const EX_SHARE = { min: 0.25, dflt: 0.4, max: 0.6 }
/** an example block's height (px): least, the cap of 'auto', most */
export const EX_HEIGHT = { min: 120, auto: 480, max: 2000 }
/** the examples sidebar's width (px): least, default, most */
export const EX_SIDEBAR = { min: 260, dflt: 380, max: 720 }

/** the examples column's share, within its bounds (undefined: not a number) */
export const shareOf = (v: unknown): number | undefined =>
  num(v) ? Math.min(EX_SHARE.max, Math.max(EX_SHARE.min, Math.round(v * 1000) / 1000)) : undefined
/** an example block's height in px, within its bounds (undefined: not a number, 'auto') */
export const blockHeightOf = (v: unknown): number | undefined =>
  num(v) && v > 0 ? Math.min(EX_HEIGHT.max, Math.max(EX_HEIGHT.min, Math.round(v))) : undefined
/** the examples sidebar's width in px, within its bounds (undefined: not a number) */
export const sidebarWidthOf = (v: unknown): number | undefined =>
  num(v) && v > 0 ? Math.min(EX_SIDEBAR.max, Math.max(EX_SIDEBAR.min, Math.round(v))) : undefined

/**
 * Save and tell every viewer on the page (and other tabs, through the storage event). `scroll: undefined` clears the
 * page-wide scrollbar (each component's own default again); `scrollZoom` and `scrollWidth` undefined their defaults.
 */
export function writeStyle(patch: Partial<ViewerStyle>) {
  const next = { ...readStyle(), ...patch }
  if (next.scroll !== 'preview' && next.scroll !== 'standard') delete next.scroll
  if (next.examples === undefined) delete next.examples
  const zoom = zoomOf(next.scrollZoom)
  if (zoom === undefined || zoom === 'auto') delete next.scrollZoom
  else next.scrollZoom = zoom
  const width = widthOf(next.scrollWidth)
  if (width === undefined) delete next.scrollWidth
  else next.scrollWidth = width
  // the examples' sizes: unset (undefined) is their default ('auto' for the block's height)
  const share = shareOf(next.examplesColumn)
  if (share === undefined) delete next.examplesColumn
  else next.examplesColumn = share
  const bh = blockHeightOf(next.examplesHeight)
  if (bh === undefined) delete next.examplesHeight
  else next.examplesHeight = bh
  const sw = sidebarWidthOf(next.examplesSidebar)
  if (sw === undefined) delete next.examplesSidebar
  else next.examplesSidebar = sw
  if (next.exampleFormat !== 'yaml') next.exampleFormat = 'json'
  memory = JSON.stringify(next)
  try {
    localStorage.setItem(KEY, memory)
  } catch {
    /* private mode: this page only */
  }
  try {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }))
  } catch {
    /* not in a browser */
  }
  return next
}

export function onStyle(fn: () => void): () => void {
  const a = () => fn()
  const b = (e: StorageEvent) => {
    if (!e.key || e.key === KEY) fn()
  }
  window.addEventListener(EVENT, a)
  window.addEventListener('storage', b)
  return () => {
    window.removeEventListener(EVENT, a)
    window.removeEventListener('storage', b)
  }
}

/** root classes the stylesheet reads */
export const styleClasses = (s: ViewerStyle) =>
  'lb-theme lb-nb lb-nb-' +
  s.blocks +
  (s.colored ? ' lb-nb-color' : '') +
  (s.darken ? ' lb-nb-dark' : '') +
  (s.blocks === 'frame' && s.rounded ? ' lb-nb-round' : '') +
  (s.blocks === 'tree' && s.rounded ? ' lb-nb-tround' : '') +
  ' lb-nbc-' +
  s.chevron +
  ' lb-sw-' +
  s.options
