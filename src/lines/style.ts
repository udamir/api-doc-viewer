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
}
const KEY = 'avViewerStyle'
const EVENT = 'av-style'

export function readStyle(): ViewerStyle {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) || '{}') || {}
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
    }
  } catch {
    return { ...DEFAULT_STYLE }
  }
}

/** a preview's width: a positive number of px (at least 16, at most 400) */
const widthOf = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.max(16, Math.min(400, Math.round(v))) : undefined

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
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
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
