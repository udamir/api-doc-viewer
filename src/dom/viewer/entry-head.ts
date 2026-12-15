// The open entry's head: its changes bar (status, counters that filter, the layout switch, previous / next change and
// the change list), fed from the controller as a connected bar is (`barData`); what the reader asks for there goes to
// the controller (`wireBar`). The shell draws it when its layout needs, and drops the bar when there is nothing to
// show. Hidden with the viewer's `changesBar: false`: the lines start right under the entry's title.
import { barData, type ChangePathDisplay, type ChangesBar, createChangesBar, wireBar } from '../changes-bar'
import type { ChangeGroup } from '../../core/types'
import type { ControllerImpl } from '../controller'

/** `setCompact` is `@internal`: not on the public `ChangesBar` type */
type CompactBar = ChangesBar & { setCompact(on: boolean): void }

export class EntryHead {
  readonly el: HTMLElement
  private bar: ChangesBar | undefined
  private shown = true
  private drawn = false
  /** the shell is a phone: the bar's compact row (api-viewer-next#008 D-22) */
  private compact = false

  constructor(
    private ctl: ControllerImpl,
    el: HTMLElement,
    private changePath: () => ChangePathDisplay = () => 'tooltip',
    /** the bar's `copyPath` (`c` on a change of its list) */
    private onCopyPath?: (e: { group: ChangeGroup; path: string }) => void,
  ) {
    this.el = el
  }

  /** where each change of the list is */
  setChangePath(display: ChangePathDisplay): void {
    this.bar?.setChangePath(display)
  }

  /** the bar's compact row below 640 px (the viewer's fit) */
  setCompact(on: boolean): void {
    if (on === this.compact) return
    this.compact = on
    ;(this.bar as CompactBar | undefined)?.setCompact(on)
  }

  /** the changes bar shown (true) or left out of the layout */
  setShown(on: boolean): void {
    if (on === this.shown) return
    this.shown = on
    if (!on) this.clear(true)
    else if (this.drawn) this.render()
  }

  /** no entry open */
  clear(keep = false): void {
    if (!keep) this.drawn = false
    this.bar?.destroy()
    this.bar = undefined
    this.el.innerHTML = ''
  }

  /** draw the open entry's changes */
  render(): void {
    this.drawn = true
    if (!this.shown) return
    const d = barData(this.ctl)
    if (!d) {
      this.clear(true)
      return
    }
    if (!this.bar) {
      this.el.innerHTML = ''
      const bar = (this.bar = createChangesBar(this.el, { changePath: this.changePath() }))
      wireBar(bar, this.ctl)
      bar.on('copyPath', (e) => this.onCopyPath?.(e))
      if (this.compact) (bar as CompactBar).setCompact(true)
    }
    this.bar.update(d)
  }

  /** where previous / next stopped */
  setPosition(p: { position: number; total: number } | undefined): void {
    this.bar?.setPosition(p ?? { position: 0, total: 0 })
  }

  /** the bar, while it is drawn (tests, a host's look) */
  get changesBar(): ChangesBar | undefined {
    return this.bar
  }

  destroy(): void {
    this.clear()
  }
}
