// The demo's bar over a viewer, built on the package's public API only: the document's title and version, the mode
// switch (Changes and the two versions), single / stacked, hide unchanged, expand / collapse all, the scrollbar (preview / standard, the page-wide style's), the viewer style and the theme. The library has no toolbar: this is
// what a host writes. Side by side / inline and the change-type filters are on the viewer's changes bar. It follows the viewer with its `state` event; every control calls a viewer method.
import { type Mode, type Pane, type Theme, type Viewer, writeStyle } from '../../../../src'
import { mountStyleBar } from './stylebar'
import './toolbar.css'

export interface ToolbarOptions {
  /** the theme button (default true); a page that sets the theme itself (the docs portal) can leave it out */
  theme?: boolean
}

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const NEXT_THEME: Record<Theme, Theme> = { light: 'dark', dark: 'system', system: 'light' }
const THEME_GLYPH: Record<Theme, string> = { light: '☀', dark: '☾', system: '◐' }

/** mount the bar into `host` (the element above the viewer's host) */
export function mountToolbar(host: HTMLElement, viewer: Viewer, opts: ToolbarOptions = {}): { destroy(): void } {
  const root = document.createElement('div')
  root.className = 'dtb'
  root.innerHTML = `
      <div class="dtb-title"><span class="dtb-title-main">API viewer</span><span class="dtb-title-sub"></span></div>
      <div class="dtb-seg dtb-modes" role="tablist"></div>
      <div class="dtb-seg dtb-panes"><button type="button" data-pane="single" title="One entry beside the outline">Single</button><button type="button" data-pane="stacked" title="Every entry one under another">Stacked</button></div>
      <label class="dtb-check dtb-hide"><input type="checkbox"> hide unchanged</label>
      <button type="button" class="dtb-btn dtb-expand" title="Expand all (e)">Expand all</button>
      <button type="button" class="dtb-btn dtb-collapse" title="Collapse all (E)">Collapse</button>
      <span class="dtb-spacer"></span>
      <div class="dtb-seg dtb-scrolls" title="Scrollbar (page-wide: every viewer and embed on the page)"><button type="button" data-scroll="preview" title="A preview of the lines with the changes">Preview</button><button type="button" data-scroll="standard" title="A thin scrollbar with ticks for the changes">Bar</button></div>
      <details class="dtb-style"><summary class="dtb-btn" title="Viewer style">Style</summary><div class="dtb-style-pop"></div></details>
      ${opts.theme === false ? '' : '<button type="button" class="dtb-btn dtb-theme" title="Theme"></button>'}`
  host.appendChild(root)
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T
  const titleMain = $('.dtb-title-main')
  const titleSub = $('.dtb-title-sub')
  const modesEl = $('.dtb-modes')
  const panesEl = $('.dtb-panes')
  const scrollsEl = $('.dtb-scrolls')
  const hideEl = $<HTMLInputElement>('.dtb-hide input')
  const themeEl = root.querySelector<HTMLElement>('.dtb-theme')
  const stylePop = $('.dtb-style-pop')
  const styleBar = mountStyleBar(stylePop, { label: '' })

  const pick = (e: Event, attr: string) => ((e.target as HTMLElement).closest(`[data-${attr}]`) as HTMLElement | null)?.dataset[attr]
  modesEl.addEventListener('click', (e) => {
    const m = pick(e, 'mode')
    if (m) viewer.navigate({ mode: m as Mode })
  })
  panesEl.addEventListener('click', (e) => {
    const p = pick(e, 'pane')
    if (p) viewer.setPane(p as Pane)
  })
  scrollsEl.addEventListener('click', (e) => {
    // the page-wide viewer style's scrollbar: the viewer and an embed on the page follow it (unless their own option sets one)
    const m = pick(e, 'scroll')
    if (m === 'preview' || m === 'standard') writeStyle({ scroll: m })
  })
  hideEl.addEventListener('change', () => viewer.setHideUnchanged(hideEl.checked))
  $('.dtb-expand').addEventListener('click', () => viewer.expandAll())
  $('.dtb-collapse').addEventListener('click', () => viewer.collapseAll())
  themeEl?.addEventListener('click', () => viewer.setTheme(NEXT_THEME[viewer.state().theme]))

  function render(): void {
    const s = viewer.state()
    const info = viewer.info()
    root.dataset.theme = s.appliedTheme
    stylePop.querySelector('.avsb')?.setAttribute('data-theme', s.appliedTheme)
    titleMain.textContent = info?.title ?? 'API viewer'
    // the version labels the demo gave the comparison (the document's own version is not a label)
    titleSub.textContent = info ? [info.diff && `${info.labels[0]} → ${info.labels[1]}`, info.specVersion].filter(Boolean).join(' · ') : ''
    const diff = !!info?.diff
    modesEl.innerHTML = diff
      ? info!.modes
          .map((m) => `<button type="button" data-mode="${m.mode}" class="${m.mode === s.mode ? 'dtb-on' : ''}">${esc(m.label)}</button>`)
          .join('')
      : ''
    modesEl.style.display = diff ? '' : 'none'
    // hide unchanged only means something in the changes
    hideEl.parentElement!.style.display = diff && s.mode === 'diff' ? '' : 'none'
    panesEl.querySelectorAll('button').forEach((b) => b.classList.toggle('dtb-on', b.dataset.pane === s.pane))
    scrollsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('dtb-on', b.dataset.scroll === s.scroll))
    hideEl.checked = s.hideUnchanged
    if (themeEl) themeEl.textContent = THEME_GLYPH[s.theme]
  }
  const offState = viewer.on('state', render)
  render()
  return {
    destroy() {
      offState()
      styleBar.destroy()
      root.remove()
    },
  }
}
