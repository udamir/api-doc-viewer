// The main shell's compact bar (api-viewer-next#008 D-15): a row above the body, built only once the shell is narrower
// than 1200 px (the desktop DOM stays as it is) and kept, hidden by CSS, if it grows again. Left to right: the drawer's
// button (below 900 px with the sidebar on), the open entry's title with a subtitle (its version label), the search
// button (below 900 px with the sidebar on) and the button of the examples sheet (640-1199 px, when the right pane
// shows something). A plain row of buttons (no toolbar role: three buttons need no roving focus); 44 × 44 px (CSS).
import { esc } from '../html'

const icon = (d: string) =>
  `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const ICON = {
  menu: icon('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  search: icon('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  panel: icon('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M14 4v16"/>'),
}

/** the bar's title: the open entry's method badge (its token) and title, or the document's title; the version label */
export interface CompactTitle {
  badge?: { text: string; token: string; title: string }
  title: string
  sub?: string
}

/** which of the bar's buttons show */
export interface CompactButtons {
  menu: boolean
  search: boolean
  panel: boolean
  /** the examples sheet's name, as its tabs are (Examples, Examples and links) */
  panelLabel: string
}

export class CompactBar {
  readonly el: HTMLElement
  readonly menu: HTMLButtonElement
  readonly search: HTMLButtonElement
  readonly panel: HTMLButtonElement
  private titleEl: HTMLElement
  private subEl: HTMLElement
  private shown = ''

  constructor(root: HTMLElement, on: { menu(b: HTMLElement): void; search(b: HTMLElement): void; panel(b: HTMLElement): void }) {
    this.el = document.createElement('div')
    this.el.className = 'av-tb'
    this.el.innerHTML =
      `<button type="button" class="av-tb-btn av-tb-menu" aria-label="Entries" title="Entries" aria-expanded="false" hidden>${ICON.menu}</button>` +
      '<div class="av-tb-title"><div class="av-tb-t"></div><div class="av-tb-s"></div></div>' +
      `<button type="button" class="av-tb-btn av-tb-search" aria-label="Search entries" title="Search entries" aria-expanded="false" hidden>${ICON.search}</button>` +
      `<button type="button" class="av-tb-btn av-tb-panel" aria-expanded="false" hidden>${ICON.panel}</button>`
    const $ = <T extends HTMLElement>(sel: string) => this.el.querySelector(sel) as T
    this.menu = $('.av-tb-menu')
    this.search = $('.av-tb-search')
    this.panel = $('.av-tb-panel')
    this.titleEl = $('.av-tb-t')
    this.subEl = $('.av-tb-s')
    this.menu.addEventListener('click', () => on.menu(this.menu))
    this.search.addEventListener('click', () => on.search(this.search))
    this.panel.addEventListener('click', () => on.panel(this.panel))
    root.prepend(this.el)
  }

  setTitle(t: CompactTitle): void {
    const b = t.badge
    const html = `${b ? `<span class="av-sb-m av-tok-${esc(b.token)}" title="${esc(b.title)}">${esc(b.text)}</span>` : ''}<span class="av-tb-tt">${esc(t.title)}</span>`
    const key = `${html}|${t.sub ?? ''}`
    if (key === this.shown) return
    this.shown = key
    this.titleEl.innerHTML = html
    this.subEl.textContent = t.sub ?? ''
    this.subEl.hidden = !t.sub
  }

  setButtons(b: CompactButtons): void {
    this.menu.hidden = !b.menu
    this.search.hidden = !b.search
    this.panel.hidden = !b.panel
    if (this.panel.getAttribute('aria-label') !== b.panelLabel) {
      this.panel.setAttribute('aria-label', b.panelLabel)
      this.panel.title = b.panelLabel
    }
  }

  destroy(): void {
    this.el.remove()
  }
}
