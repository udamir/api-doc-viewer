// The stacked pane: every entry one under another (grouped as the outline), each a bar that opens in place to its
// lines; with the sidebar beside it, a click there reveals the entry in the stack.
import type { LinesViewOptions } from '../../lines/view'
import { EntryStack } from '../stack'
import { type EntryPaneHost, stackItems, stackOptions } from './entry-pane'

export class StackPane {
  stack: EntryStack | undefined

  constructor(
    private h: EntryPaneHost,
    readonly el: HTMLElement,
    private expand?: 'none' | 'all' | 'first',
  ) {}

  /** draw the stack of the document drawn (again) */
  show(): void {
    this.destroy()
    if (!this.h.session.info) return
    this.stack = new EntryStack(this.el, stackOptions(this.h, stackItems(this.h, this.h.session.outline(this.h.mode())), this.expand))
  }

  /** open an entry and scroll to it; false when the stack does not list it */
  reveal(id: string): boolean {
    if (!this.stack?.has(id)) return false
    this.stack.reveal(id)
    return true
  }

  update(patch: Partial<LinesViewOptions>): void {
    this.stack?.update(patch)
  }

  expandAll(): void {
    this.stack?.expandAll()
  }

  collapseAll(): void {
    this.stack?.collapseAll()
  }

  destroy(): void {
    this.stack?.destroy()
    this.stack = undefined
  }
}
