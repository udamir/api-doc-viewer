// The demo's one bar over a viewer, built on the package's public API only: what the host puts first (the demo's
// example picker and files), the host's other controls (the demo's layout), the mode switch (Changes and the two
// versions), expand / collapse all, the Style popup and the theme. Below 640 px of its own width the bar keeps one row:
// the host's lead and a More disclosure that holds the rest. The settings are in the Style popup: the viewer's own (hide unchanged,
// and what the host adds there) and the page-wide viewer style (stylebar.ts). Side by
// side / inline and the change-type filters are on the viewer's changes bar. The library has no toolbar: this is what
// a host writes. It follows the viewer with its `state` event; every control calls a viewer method.
import { type Mode, readStyle, type Theme, type Viewer } from '../../../../src'
import { mountStyleBar } from './stylebar'
import './toolbar.css'

export interface ToolbarOptions {
  /** the theme button (default true); a page that sets the theme itself (the docs portal) can leave it out */
  theme?: boolean
  /** the host's controls at the start of the bar (kept by the host: the bar only places them) */
  lead?: HTMLElement
  /** the host's controls after the lead (kept by the host); in the More menu on a narrow bar */
  extra?: HTMLElement
  /** the host's settings, added to the popup's Viewer section */
  settings?: HTMLElement
}

/** below this width of its own the bar is one row: the lead and a More menu with the rest */
const NARROW = 640

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const NEXT_THEME: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' }
const THEME_GLYPH: Record<Theme, string> = { light: '☀', dark: '☾', system: '◐' }

/** mount the bar into `host` (the element above the viewer's host) */
export function mountToolbar(host: HTMLElement, viewer: Viewer, opts: ToolbarOptions = {}): { destroy(): void } {
  const root = document.createElement('div')
  root.className = 'dtb'
  root.innerHTML = `
      <span class="dtb-lead"></span>
      <span class="dtb-group">
      <span class="dtb-extra"></span>
      <div class="dtb-seg dtb-modes" role="tablist"></div>
      <button type="button" class="dtb-btn dtb-expand" title="Expand all (e)">Expand all</button>
      <button type="button" class="dtb-btn dtb-collapse" title="Collapse all (E)">Collapse</button>
      <span class="dtb-spacer"></span>
      <details class="dtb-style"><summary class="dtb-btn" title="Viewer settings and style">Style</summary><div class="dtb-style-pop">
        <div class="lb-theme avsb dtb-viewer" role="group" aria-label="Viewer">
          <span class="avsb-lab" aria-hidden="true">Viewer</span>
          <button type="button" class="avsb-tg dtb-sidebar" title="The outline beside the entries"><span class="kn" aria-hidden="true"></span>Sidebar</button>
          <button type="button" class="avsb-tg dtb-cbar" title="The changes bar above an entry's lines (in the changes)"><span class="kn" aria-hidden="true"></span>Changes bar</button>
          <button type="button" class="avsb-tg dtb-exbar" title="The examples in a sidebar beside the lines (off: with each section)"><span class="kn" aria-hidden="true"></span>Examples sidebar</button>
          <button type="button" class="avsb-tg dtb-hide" title="Unchanged fields start folded (in the changes)"><span class="kn" aria-hidden="true"></span>Hide unchanged</button>
        </div>
      </div></details>
      ${opts.theme === false ? '' : '<button type="button" class="dtb-btn dtb-theme" title="Theme"></button>'}
      </span>
      <details class="dtb-more" hidden><summary class="dtb-btn" title="Layout, mode, expand and collapse, style">More</summary><div class="dtb-more-pop"></div></details>`
  host.appendChild(root)
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T
  if (opts.lead) $('.dtb-lead').appendChild(opts.lead)
  if (opts.extra) $('.dtb-extra').appendChild(opts.extra)
  // a narrow bar: the group moves into the More menu, and back when the bar is wide again
  const group = $('.dtb-group')
  const more = $<HTMLDetailsElement>('.dtb-more')
  const morePop = $('.dtb-more-pop')
  const groupAt = group.nextSibling
  let narrow = false
  const fit = (width: number) => {
    if (width <= 0 || width < NARROW === narrow) return
    narrow = width < NARROW
    root.classList.toggle('dtb-narrow', narrow)
    more.hidden = !narrow
    if (narrow) morePop.appendChild(group)
    else {
      more.open = false
      root.insertBefore(group, groupAt)
    }
  }
  const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver((es) => fit(es[0]!.contentRect.width))
  ro?.observe(root)
  fit(root.clientWidth)
  // More closes on a pick (not on the settings in the Style popup), on Escape and on a tap outside it
  morePop.addEventListener('click', (e) => {
    const t = e.target as HTMLElement
    if (t.closest('button') && !t.closest('.dtb-style')) more.open = false
  })
  more.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !more.open) return
    e.preventDefault()
    more.open = false
    more.querySelector('summary')!.focus()
  })
  const outside = (e: PointerEvent) => {
    if (more.open && !more.contains(e.target as Node)) more.open = false
  }
  document.addEventListener('pointerdown', outside)
  const viewerEl = $('.dtb-viewer')
  if (opts.settings) viewerEl.appendChild(opts.settings)
  const modesEl = $('.dtb-modes')
  const hideEl = $('.dtb-hide')
  const sidebarEl = $('.dtb-sidebar')
  const cbarEl = $('.dtb-cbar')
  const exbarEl = $('.dtb-exbar')
  /** where examples are now: the viewer's own placement, else the page-wide style's (the viewer's default: a sidebar) */
  const examplesNow = () => {
    const own = viewer.state().examples
    return own === 'style' ? (readStyle().examples ?? 'sidebar') : own === 'panel' ? 'sidebar' : own
  }
  const themeEl = root.querySelector<HTMLElement>('.dtb-theme')
  const stylePop = $('.dtb-style-pop')
  // the Examples segment: the placement in effect (the viewer's own, set by the host, wins over the style's; the
  // viewer's default is a sidebar); a click there hands the placement back to the style
  const styleBar = mountStyleBar(stylePop, {
    label: 'Style',
    examples: {
      current: examplesNow,
      clear: () => {
        if (viewer.state().examples !== 'style') viewer.setExamples('style')
      },
    },
  })

  const pick = (e: Event, attr: string) => ((e.target as HTMLElement).closest(`[data-${attr}]`) as HTMLElement | null)?.dataset[attr]
  modesEl.addEventListener('click', (e) => {
    const m = pick(e, 'mode')
    if (m) viewer.navigate({ mode: m as Mode })
  })
  hideEl.addEventListener('click', () => viewer.setShowUnchanged(!viewer.state().showUnchanged))
  sidebarEl.addEventListener('click', () => viewer.setSidebar(!viewer.state().sidebar))
  cbarEl.addEventListener('click', () => viewer.setChangesBar(!viewer.state().changesBar))
  // the examples sidebar on or off: off puts the examples with each section (a block)
  exbarEl.addEventListener('click', () => viewer.setExamples(examplesNow() === 'sidebar' ? 'block' : 'sidebar'))
  $('.dtb-expand').addEventListener('click', () => viewer.expandAll())
  $('.dtb-collapse').addEventListener('click', () => viewer.collapseAll())
  themeEl?.addEventListener('click', () => viewer.setTheme(NEXT_THEME[viewer.state().theme]))

  function render(): void {
    const s = viewer.state()
    const info = viewer.info()
    styleBar.sync()
    root.dataset.theme = s.appliedTheme
    stylePop.querySelectorAll('.avsb').forEach((el) => el.setAttribute('data-theme', s.appliedTheme))
    const diff = !!info?.diff
    modesEl.innerHTML = diff
      ? info!.modes
          .map((m) => `<button type="button" data-mode="${m.mode}" class="${m.mode === s.mode ? 'dtb-on' : ''}">${esc(m.label)}</button>`)
          .join('')
      : ''
    modesEl.style.display = diff ? '' : 'none'
    hideEl.setAttribute('aria-pressed', String(!s.showUnchanged))
    sidebarEl.setAttribute('aria-pressed', String(s.sidebar))
    cbarEl.setAttribute('aria-pressed', String(s.changesBar))
    exbarEl.setAttribute('aria-pressed', String(examplesNow() === 'sidebar'))
    if (themeEl) themeEl.textContent = THEME_GLYPH[s.theme]
  }
  const offState = viewer.on('state', render)
  render()
  return {
    destroy() {
      offState()
      ro?.disconnect()
      document.removeEventListener('pointerdown', outside)
      styleBar.destroy()
      root.remove()
    },
  }
}
