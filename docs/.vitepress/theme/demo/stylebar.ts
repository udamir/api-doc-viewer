/**
 * The demo's style bar (docs/architecture/05 §5.4): the viewer style parameters, on the package's public style API.
 * Choices are segments, on / off parameters are pill toggles; every control is a real button. One setting for every
 * viewer on the page: the bar writes it with `writeStyle` and follows it with `onStyle`, so bars and viewers stay in
 * sync.
 */
import { onStyle, readStyle, writeStyle, type ViewerStyle } from '../../../../src'

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

type ChoiceKey = 'blocks' | 'chevron' | 'options' | 'examples' | 'scroll' | 'scrollZoom' | 'scrollWidth'
type ToggleKey = 'colored' | 'darken' | 'rounded' | 'annotations'
/** a segment: value, visible text, accessible name when the text is a glyph */
type Seg = [value: string, text: string, name?: string]

const CHOICES: [ChoiceKey, string, Seg[]][] = [
  [
    'blocks',
    'Blocks',
    [
      ['tree', 'Tree'],
      ['frame', 'Frame'],
      ['gutter', 'Gutter'],
    ],
  ],
  [
    'chevron',
    'Chevron',
    [
      ['triangle', '▸', 'Triangle'],
      ['chevron', '›', 'Chevron'],
      ['round', '◉', 'Round'],
    ],
  ],
  [
    'options',
    'Options',
    [
      ['segments', 'Segments'],
      ['dropdown', 'Dropdown'],
      ['list', 'Inline list'],
    ],
  ],
  [
    'examples',
    'Examples',
    [
      ['block', 'Block'],
      ['tab', 'Tab'],
      ['sidebar', 'Sidebar'],
    ],
  ],
  [
    'scroll',
    'Scrollbar',
    [
      ['default', 'Default'],
      ['preview', 'Preview'],
      ['standard', 'Bar'],
    ],
  ],
  [
    'scrollZoom',
    'Preview zoom',
    [
      ['auto', 'Auto'],
      ['fit', 'Fit'],
      ['2', '2px'],
      ['4', '4px'],
    ],
  ],
  [
    'scrollWidth',
    'Preview width',
    [
      ['default', '80'],
      ['64', '64'],
      ['120', '120'],
    ],
  ],
]
/** a choice's value in a style ('default': the page-wide scrollbar, or the preview's width, is not set) */
const valueOf = (s: ViewerStyle, k: keyof ViewerStyle): unknown =>
  k === 'scroll'
    ? (s.scroll ?? 'default')
    : k === 'scrollZoom'
      ? String(s.scrollZoom ?? 'auto')
      : k === 'scrollWidth'
        ? s.scrollWidth
          ? String(s.scrollWidth)
          : 'default'
        : s[k]
/** a segment's value as the style takes it */
const styleValue = (k: keyof ViewerStyle, v: string): unknown =>
  k === 'scrollZoom' ? (v === 'auto' || v === 'fit' ? v : Number(v)) : k === 'scrollWidth' ? (v === 'default' ? undefined : Number(v)) : v
const TOGGLES: [ToggleKey, string][] = [
  ['annotations', 'Annotations'],
  ['colored', 'Colored'],
  ['darken', 'Darken'],
  ['rounded', 'Rounded'],
]

/** rounded corners exist on frames and trees; shading only on frames and gutters (a tree has lines, no blocks) */
const off = (k: string, s: ViewerStyle) => (k === 'rounded' && s.blocks === 'gutter') || (k === 'darken' && s.blocks === 'tree')
const offNote = (k: string) => (k === 'rounded' ? 'Frame and tree only' : 'Frame and gutter only')

function choice([k, title, segs]: [ChoiceKey, string, Seg[]], s: ViewerStyle) {
  const seg = ([v, text, name]: Seg) =>
    `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${valueOf(s, k) === v}"${name ? ` aria-label="${esc(name)}" title="${esc(name)}"` : ''}>${name ? `<span class="gl" aria-hidden="true">${esc(text)}</span>` : esc(text)}</button>`
  return `<span class="avsb-f"><span class="avsb-n" aria-hidden="true">${esc(title)}</span><span class="avsb-seg" role="group" aria-label="${esc(title)}">${segs.map(seg).join('')}</span></span>`
}

function toggle([k, title]: [ToggleKey, string], s: ViewerStyle) {
  return `<button type="button" class="avsb-tg" data-k="${k}" aria-pressed="${s[k]}"${off(k, s) ? ` disabled title="${offNote(k)}"` : ''}><span class="kn" aria-hidden="true"></span>${esc(title)}</button>`
}

/** StyleBar: the bar's HTML for a style */
export function StyleBar(style: ViewerStyle, label = 'Style'): string {
  const [blocks, chevron, sw, ex, scroll, zoom, width] = CHOICES.map((c) => choice(c, style))
  const [annotations, colored, darken, rounded] = TOGGLES.map((t) => toggle(t, style))
  return `<div class="lb-theme avsb" role="group" aria-label="Viewer style">${label ? `<span class="avsb-lab" aria-hidden="true">${esc(label)}</span>` : ''}${blocks}${annotations}${colored}${darken}${rounded}${chevron}${sw}${ex}${scroll}${zoom}${width}</div>`
}

export interface StyleBarOptions {
  /** the small label at the start; '' for none */
  label?: string
  /** colour theme of the bar; default: the system setting */
  theme?: 'light' | 'dark' | 'system'
  /**
   * a viewer with an examples placement of its own (it wins over the style's): the Examples segment shows the one in
   * effect (`current`), and a click on it clears the viewer's own (`clear`) so the style written applies
   */
  examples?: { current(): string; clear(): void }
}

/** mount a style bar into an element; it writes the page-wide style and follows changes made elsewhere */
export function mountStyleBar(host: HTMLElement, opts: StyleBarOptions = {}): { sync(): void; destroy(): void } {
  const tmp = document.createElement('div')
  tmp.innerHTML = StyleBar(readStyle(), opts.label)
  const root = tmp.firstElementChild as HTMLElement
  if (opts.theme && opts.theme !== 'system') root.setAttribute('data-theme', opts.theme)
  host.appendChild(root)

  // update in place, so the focused button keeps focus
  const sync = () => {
    const s = readStyle()
    root.querySelectorAll<HTMLButtonElement>('button[data-k]').forEach((b) => {
      const k = b.dataset.k as keyof ViewerStyle
      const v = k === 'examples' && opts.examples ? opts.examples.current() : valueOf(s, k)
      b.setAttribute('aria-pressed', String(b.dataset.v === undefined ? s[k] === true : v === b.dataset.v))
      const dis = off(k, s)
      b.disabled = dis
      if (dis) b.title = offNote(k)
      else if (k === 'rounded' || k === 'darken') b.removeAttribute('title')
    })
  }
  const onClick = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-k]')
    if (!b || b.disabled || !root.contains(b)) return
    const k = b.dataset.k as keyof ViewerStyle
    if (k === 'examples') opts.examples?.clear()
    writeStyle(b.dataset.v === undefined ? { [k]: !readStyle()[k] } : { [k]: styleValue(k, b.dataset.v) })
  }
  root.addEventListener('click', onClick)
  sync()

  // a bar removed from the page without destroy (a story re-render) stops listening on the next change
  let seen = false
  try {
    requestAnimationFrame(() => {
      if (root.isConnected) seen = true
    })
  } catch {
    /* no frames */
  }
  const offStyle = onStyle(() => {
    if (root.isConnected) seen = true
    else if (seen) {
      destroy()
      return
    }
    sync()
  })
  const destroy = () => {
    offStyle()
    root.removeEventListener('click', onClick)
    root.remove()
  }
  return { sync, destroy }
}
