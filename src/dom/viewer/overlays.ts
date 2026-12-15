// The main shell's sidebars below 1200 px (api-viewer-next#008 D-13, D-16, D-17, D-26): the left sidebar is a drawer
// below 900 px and can fold to a rail at 900-1199 px; the right sidebar (the examples column) is a side sheet at
// 640-1199 px and a bottom sheet on a phone (a peek of 88 px, or open). The drawer and the open sheets are modal inside
// the component: a dialog role on a `div.av-dlg` wrapper inside their `aside` (an `aside` cannot be a dialog), `inert`
// on the other children of the body, a scrim, Escape, and the focus-trap library for Tab and focus return. The state is
// classes on the root (`av-left-open`, `av-left-search`, `av-left-rail`, `av-right-open`, `av-right-peek`).
import { createFocusTrap, type FocusTrap } from 'focus-trap'
import { bindEdgeResize, type EdgeResizeOptions } from '../../lines/edge-resize'
import { activeIn } from '../../lines/root'
import { layerAt, layerIn, onLayer } from '../../lines/seg-fit'
import { cssPx, type Fit } from '../adaptive'
import type { SidebarPart } from '../sidebar'
import type { CompactBar } from './compact-bar'
import type { ExamplesPane, SheetChrome } from './examples-pane'

export type LeftState = 'docked' | 'rail' | 'closed' | 'open' | 'search'
export type RightState = 'docked' | 'none' | 'closed' | 'peek' | 'open'
/** what a host reads in `state().overlay` (D-32) */
export type OverlayState = 'none' | 'nav' | 'search' | 'panel'
export type CloseReason = 'escape' | 'scrim' | 'button' | 'navigate' | 'fit' | 'api'

/** the phone sheet's peek (px, D-06) and its open height (share of the body) */
const PEEK = 88
const OPEN = 0.82
const CLASSES = ['av-left-open', 'av-left-search', 'av-left-rail', 'av-right-open', 'av-right-peek'] as const

let uid = 0

/**
 * The dialog wrapper of an `aside` (D-13): a `div.av-dlg` holding the aside's children except `keep` (its resize
 * handle stays the aside's child, where it is placed). Built once; without a role it is `display: contents` (CSS), so
 * the aside lays out as before. The focus inside is kept.
 */
export function wrapDialog(aside: HTMLElement, keep: string): HTMLElement {
  const found = aside.querySelector<HTMLElement>(':scope > .av-dlg')
  if (found) return found
  const focused = activeIn(aside)
  const dlg = document.createElement('div')
  dlg.className = 'av-dlg'
  dlg.id = `av-dlg-${++uid}`
  for (const c of [...aside.children]) if (!c.matches(keep)) dlg.append(c)
  aside.prepend(dlg)
  if (focused instanceof HTMLElement && dlg.contains(focused) && activeIn(aside) !== focused) focused.focus({ preventScroll: true })
  return dlg
}

export interface OverlayParts {
  /** the shell's root (the size container) and its body */
  root: HTMLElement
  body: HTMLElement
  sidebar: SidebarPart
  /** the sidebar is shown (the option; the stacked pane with its sidebar) */
  nav(): boolean
  /** the examples column of the single pane, when there is one */
  pane(): ExamplesPane | undefined
}

export interface OverlayHooks {
  /** the entry pane takes the focus (the drawer or a Links item navigated) */
  focusEntry(): void
  /** the overlay state changed (the state event) */
  changed(): void
}

export class Overlays {
  private fit: Fit | undefined
  private leftState: LeftState = 'docked'
  private rightState: RightState = 'docked'
  /** the reader folded the column at 900-1199 px (kept across loads and widths, not stored) */
  private railOn = false
  private railOffered = false
  private bar: CompactBar | undefined
  /** the outline's dialog wrapper (built on the first fit below 900 px) */
  private outlineDlg: HTMLElement | undefined
  /** the sheet's chrome and the pane it was built in (the pane is made again when the examples move) */
  private chrome: { pane: ExamplesPane; c: SheetChrome; off: () => void } | undefined
  /** the side that is modal now, its trap, what opened it, what was made inert */
  private modal:
    | { side: 'left' | 'right'; dlg: HTMLElement; trap: FocusTrap; inert: HTMLElement[]; scrim: HTMLElement; offLayer: () => void }
    | undefined
  private opener: HTMLElement | undefined
  /** a tab of the sheet chosen from the API: its click does not open the sheet a second time */
  private selecting = false
  private last: OverlayState = 'none'

  constructor(
    private p: OverlayParts,
    private hooks: OverlayHooks,
  ) {
    p.root.addEventListener('keydown', this.onKey)
  }

  get left(): LeftState {
    return this.leftState
  }

  get right(): RightState {
    return this.rightState
  }

  /** what a host reads (D-32): the drawer ('nav', 'search'), the open sheet ('panel'), else 'none' */
  get overlay(): OverlayState {
    if (this.leftState === 'open') return 'nav'
    if (this.leftState === 'search') return 'search'
    if (this.rightState === 'open') return 'panel'
    return 'none'
  }

  /** the compact bar (built by the viewer below 1200 px, unless the host hides it) */
  setBar(bar: CompactBar | undefined): void {
    this.bar = bar
    this.apply()
  }

  /** the shell's size class changed (D-26): what is still an overlay keeps its state, what docks ends */
  setFit(fit: Fit): void {
    this.fit = fit
    this.sync()
  }

  /**
   * Resolve every state against the fit, the sidebar axis and the pane's content (also after the examples column
   * was made again, or it shows something else): build what the size class needs, end a modal that no longer applies.
   */
  sync(): void {
    const f = this.fit
    const nav = this.p.nav()
    const pane = this.p.pane()
    const content = !!pane?.hasContent
    // what a narrow fit needs, built once
    if (f?.overlayLeft && nav) this.outlineDlg ??= wrapDialog(this.p.sidebar.root, '.av-sb-resize')
    if (f?.overlayRight && pane && this.chrome?.pane !== pane) this.bindChrome(pane)
    if (!pane && this.chrome) {
      this.chrome.off()
      this.chrome = undefined
    }
    this.p.sidebar.setOverlay(!!f?.overlayLeft)
    // the left sidebar
    const l = this.leftState
    this.leftState =
      !nav || !f?.overlayRight
        ? 'docked'
        : !f.overlayLeft
          ? this.railOn
            ? 'rail'
            : 'docked'
          : l === 'open' || l === 'search'
            ? l
            : 'closed'
    // the right sidebar
    const r = this.rightState
    this.rightState = !f?.overlayRight ? 'docked' : !content ? 'none' : r === 'open' ? 'open' : f.phone ? 'peek' : 'closed'
    // a modal that no longer applies ends where the focus is (D-26)
    if (this.modal && !this.isOpen(this.modal.side)) this.endModal('fit')
    this.apply()
  }

  /** the drawer (below 900 px), opened on its tree or in search mode; true when it opened or changed mode */
  openLeft(mode: 'open' | 'search', opener?: HTMLElement): boolean {
    if (!this.p.nav() || !this.fit?.overlayLeft) return false
    const was = this.leftState
    if (this.modal?.side === 'right') this.closeRight('fit')
    this.leftState = mode
    if (!this.modal) this.opener = opener
    // the classes first: the overlay is visible before the focus moves into it
    this.apply()
    this.startModal('left')
    this.apply()
    return was !== mode
  }

  /**
   * The host's `openNav` (D-32): the drawer below 900 px; at 900-1199 px a folded rail expands (no overlay); `search`
   * focuses the search field of a docked column. False with the sidebar off, or when nothing changed.
   */
  openNav(search: boolean, opener?: HTMLElement): boolean {
    if (!this.p.nav()) return false
    if (this.fit?.overlayLeft) {
      const changed = this.openLeft(search ? 'search' : 'open', opener)
      return changed || search
    }
    if (this.leftState === 'rail') {
      this.setRail(false)
      if (search) this.p.sidebar.focusSearch()
      return true
    }
    if (!search) return false
    this.p.sidebar.focusSearch()
    return true
  }

  /**
   * The examples sheet (below 1200 px), on `tab` (examples, links); at 1200 px and wider only the docked column's tab
   * is chosen. True when the sheet opened (or showed another tab); false without content.
   */
  openRight(tab?: string, opener?: HTMLElement): boolean {
    const pane = this.p.pane()
    if (!pane?.hasContent) return false
    const picked = tab ? this.pickTab(pane, tab) : false
    if (!this.fit?.overlayRight) return false
    const was = this.rightState
    if (this.modal?.side === 'left') this.closeLeft('fit')
    this.rightState = 'open'
    if (!this.modal) this.opener = opener
    // the classes first: the overlay is visible before the focus moves into it
    this.apply()
    this.startModal('right')
    this.apply()
    return was !== 'open' || picked
  }

  /** close what is open: the drawer, the sheet (the phone's goes back to the peek); true when something closed */
  close(reason: CloseReason): boolean {
    const l = this.closeLeft(reason)
    const r = this.closeRight(reason)
    return l || r
  }

  /** fold the column to a rail, or expand it (900-1199 px) */
  toggleRail(): void {
    this.setRail(!this.railOn)
  }

  destroy(): void {
    this.p.root.removeEventListener('keydown', this.onKey)
    if (this.modal) this.endModal('fit')
    this.chrome?.off()
    this.chrome = undefined
    this.p.root.classList.remove(...CLASSES)
  }

  // ---------------------------------------------------------------------------------------------- states

  private isOpen(side: 'left' | 'right'): boolean {
    return side === 'left' ? this.leftState === 'open' || this.leftState === 'search' : this.rightState === 'open'
  }

  private closeLeft(reason: CloseReason): boolean {
    if (!this.isOpen('left')) return false
    this.leftState = 'closed'
    if (this.modal?.side === 'left') this.endModal(reason)
    this.apply()
    return true
  }

  private closeRight(reason: CloseReason): boolean {
    if (!this.isOpen('right')) return false
    this.rightState = this.fit?.phone ? 'peek' : 'closed'
    if (this.modal?.side === 'right') this.endModal(reason)
    this.apply()
    return true
  }

  private setRail(on: boolean): void {
    if (on === this.railOn) return
    this.railOn = on
    this.sync()
  }

  /** the classes, the rail, the bar's buttons; the state event when the overlay changed */
  private apply(): void {
    const root = this.p.root
    const l = this.leftState
    const r = this.rightState
    root.classList.toggle('av-left-open', l === 'open')
    root.classList.toggle('av-left-search', l === 'search')
    root.classList.toggle('av-left-rail', l === 'rail')
    root.classList.toggle('av-right-open', r === 'open')
    root.classList.toggle('av-right-peek', r === 'peek')
    // the rail is offered at 900-1199 px (its button made on the first such fit); in rail mode a row expands it
    const f = this.fit
    if (f && f.overlayRight && !f.overlayLeft && this.p.nav()) this.railOffered = true
    if (this.railOffered)
      this.p.sidebar.setRail(l === 'rail', {
        toggle: () => this.toggleRail(),
        expand: () => this.setRail(false),
      })
    const pane = this.p.pane()
    const content = !!pane?.hasContent
    const nav = this.p.nav()
    const b = this.bar
    if (b) {
      b.setButtons({
        menu: nav && !!f?.overlayLeft,
        search: nav && !!f?.overlayLeft,
        panel: content && !!f?.overlayRight && !f.phone,
        panelLabel: pane?.title ?? 'Examples',
      })
      b.menu.setAttribute('aria-expanded', String(l === 'open'))
      b.search.setAttribute('aria-expanded', String(l === 'search'))
      b.panel.setAttribute('aria-expanded', String(r === 'open'))
      for (const btn of [b.menu, b.search]) {
        if (this.outlineDlg) btn.setAttribute('aria-controls', this.outlineDlg.id)
        else btn.removeAttribute('aria-controls')
      }
      if (this.chrome) b.panel.setAttribute('aria-controls', this.chrome.c.dlg.id)
      else b.panel.removeAttribute('aria-controls')
    }
    if (this.chrome) this.chrome.c.grab.setAttribute('aria-expanded', String(r === 'open'))
    const o = this.overlay
    if (o !== this.last) {
      this.last = o
      this.hooks.changed()
    }
  }

  // ---------------------------------------------------------------------------------------------- the modal

  /** what takes the focus when a side opens: the drawer's tree (or its search field), the sheet's selected tab */
  private focusTarget(side: 'left' | 'right'): HTMLElement | undefined {
    if (side === 'left') {
      const q = this.p.sidebar.root.querySelector<HTMLElement>(this.leftState === 'search' ? '.av-search' : '[role="tree"]')
      return q ?? undefined
    }
    const pane = this.p.pane()
    return pane?.el.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? undefined
  }

  /**
   * where the focus returns: the opener (the element focused before), else the shell's root; an opener a width change
   * hid (the phone's grab at 768 px) cannot take it
   */
  private returnNode(o: HTMLElement | undefined): HTMLElement {
    if (o?.isConnected && !o.closest('[inert]') && o.checkVisibility?.({ visibilityProperty: true }) !== false) return o
    const root = this.p.root
    if (!root.hasAttribute('tabindex')) {
      root.setAttribute('tabindex', '-1')
      root.addEventListener('blur', () => root.removeAttribute('tabindex'), { once: true })
    }
    return root
  }

  private startModal(side: 'left' | 'right'): void {
    const m = this.modal
    if (m?.side === side) {
      // the same side in another mode (the drawer's search): only the focus moves
      this.focusTarget(side)?.focus({ preventScroll: true })
      return
    }
    if (m) this.endModal('fit')
    const aside = side === 'left' ? this.p.sidebar.root : this.p.pane()?.el
    const dlg = side === 'left' ? this.outlineDlg : this.chrome?.c.dlg
    if (!aside || !dlg) return
    const pane = this.p.pane()
    dlg.setAttribute('role', 'dialog')
    dlg.setAttribute('aria-modal', 'true')
    dlg.setAttribute('aria-label', side === 'left' ? 'Entries' : (pane?.title ?? 'Examples'))
    dlg.tabIndex = -1
    // the rest of the body is inert (the compact bar is not: its toggle closes the overlay)
    const inert = [...this.p.body.children].filter(
      (c): c is HTMLElement => c instanceof HTMLElement && c !== aside && !c.hasAttribute('inert'),
    )
    for (const c of inert) c.setAttribute('inert', '')
    const scrim = document.createElement('div')
    scrim.className = 'av-scrim'
    scrim.setAttribute('aria-hidden', 'true')
    scrim.addEventListener('click', () => this.close('scrim'))
    this.p.body.append(scrim)
    const opener = this.opener
    const at = layerAt(this.p.root)
    const containers = (l: HTMLElement | undefined) => (l ? [dlg, l] : [dlg])
    const trap = createFocusTrap(containers(layerIn(at)), {
      document: this.p.root.ownerDocument,
      escapeDeactivates: false,
      clickOutsideDeactivates: false,
      allowOutsideClick: true,
      delayInitialFocus: false,
      initialFocus: () => this.focusTarget(side) ?? dlg,
      fallbackFocus: () => dlg,
      setReturnFocus: () => this.returnNode(opener),
      tabbableOptions: { getShadowRoot: true },
    })
    // a list opened from the overlay (a picker, "+N more") opens in the layer above the page: it joins the trap
    const offLayer = onLayer(at, (l) => {
      trap.updateContainerElements(containers(l))
      // the list closed with the focus in it: back into the dialog
      if (!l)
        setTimeout(() => {
          if (this.modal?.trap !== trap) return
          const a = activeIn(dlg)
          if (!a || !dlg.contains(a)) (this.focusTarget(side) ?? dlg).focus({ preventScroll: true })
        })
    })
    this.modal = { side, dlg, trap, inert, scrim, offLayer }
    trap.activate()
  }

  /** the modal ends: its attributes, the inert, the scrim; the focus back to the opener (a close by the reader) */
  private endModal(reason: CloseReason): void {
    const m = this.modal
    if (!m) return
    this.modal = undefined
    m.offLayer()
    for (const c of m.inert) c.removeAttribute('inert')
    m.scrim.remove()
    m.dlg.removeAttribute('role')
    m.dlg.removeAttribute('aria-modal')
    m.dlg.removeAttribute('aria-label')
    m.dlg.removeAttribute('tabindex')
    const back = reason === 'escape' || reason === 'scrim' || reason === 'button' || reason === 'api'
    m.trap.deactivate({ returnFocus: back })
    this.opener = undefined
    if (reason === 'navigate') this.hooks.focusEntry()
  }

  // ---------------------------------------------------------------------------------------------- the sheet

  /** the sheet's chrome in the pane (built once per pane): the grab toggles and drags, the header's button closes */
  private bindChrome(pane: ExamplesPane): void {
    this.chrome?.off()
    const c = pane.sheet()
    const toggle = () => (this.rightState === 'open' ? this.close('button') : this.openRight(undefined, c.grab))
    c.grab.addEventListener('click', toggle)
    const onClose = () => this.close('button')
    c.close.addEventListener('click', onClose)
    // a tab picked in the peek opens the sheet on it (the block chose the tab already)
    const onTab = (ev: MouseEvent) => {
      if (this.selecting || this.rightState !== 'peek') return
      const t = (ev.target as Element).closest<HTMLElement>('[role="tab"]')
      if (t && pane.el.contains(t)) this.openRight(undefined, t)
    }
    pane.el.addEventListener('click', onTab)
    // the phone sheet: dragged between the peek and open, snapped on release to the nearer one
    const openH = () => Math.round(this.p.body.getBoundingClientRect().height * OPEN)
    // the peek's height: the token, 88 px on every pointer (D-06); the drag's minimum and the snap point's lower end
    const peekH = () => cssPx(this.p.root, '--av-peek-h', PEEK)
    const drag: EdgeResizeOptions = {
      edge: 'top',
      toggle: true,
      size: () => Math.round(pane.el.getBoundingClientRect().height),
      get min() {
        return peekH()
      },
      max: openH,
      apply: (h) => pane.el.style.setProperty('height', `${h}px`),
      commit: (h) => {
        pane.el.style.removeProperty('height')
        if (h === undefined) return
        if (h > (peekH() + openH()) / 2) {
          if (this.rightState !== 'open') this.openRight(undefined, c.grab)
        } else if (this.rightState === 'open') this.close('button')
      },
    }
    const unbind = bindEdgeResize(c.grab, drag)
    // a touch drag that starts on a tab of the peek moves the sheet too (its tap still picks the tab: the pointer is
    // captured only past the drag threshold, the click after a drag is swallowed); the stylesheet sets touch-action
    // none on those tabs so the browser does not take the drag as a pan (api-viewer-next#008 N2)
    const unbindTabs = bindEdgeResize(pane.el, {
      ...drag,
      get min() {
        return peekH()
      },
      accept: (e) => e.pointerType === 'touch' && this.rightState === 'peek' && !!(e.target as Element).closest?.('.lb-xs-hd [role="tab"]'),
    })
    this.chrome = {
      pane,
      c,
      off: () => {
        c.grab.removeEventListener('click', toggle)
        c.close.removeEventListener('click', onClose)
        pane.el.removeEventListener('click', onTab)
        unbind()
        unbindTabs()
      },
    }
  }

  /** choose a tab of the sheet (Examples, Links); true when it changed */
  private pickTab(pane: ExamplesPane, tab: string): boolean {
    const t = [...pane.el.querySelectorAll<HTMLElement>('[role="tab"][data-tab]')].find((x) => x.dataset.tab === tab)
    if (!t || t.getAttribute('aria-selected') === 'true') return false
    this.selecting = true
    try {
      t.click()
    } finally {
      this.selecting = false
    }
    return true
  }

  // ---------------------------------------------------------------------------------------------- keys

  /** Escape not consumed inside (a list, a search query): the open overlay closes (the phone sheet back to the peek) */
  private onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || !this.modal) return
    ev.preventDefault()
    this.close('escape')
  }
}
