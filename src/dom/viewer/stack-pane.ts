// The stacked pane: every entry one under another (grouped as the outline), each a bar that opens in place to its
// lines; the document's own parts (Info open, Security, Servers) first, each a section of the stack; with the sidebar
// beside it, a click there reveals the entry in the stack.
import type { EntryRef } from '../../core/types'
import type { LinesViewOptions } from '../../lines/view'
import { EntryStack } from '../stack'
import { type EntryPaneHost, stackActions, stackItems, stackOptions, withDocumentParts } from './entry-pane'

export class StackPane {
  stack: EntryStack | undefined
  /** each document entry's parts (index → stack item id): the document is revealed at its first */
  private parts = new Map<string, string[]>()
  private seq = 0

  constructor(
    private h: EntryPaneHost,
    readonly el: HTMLElement,
    private expand?: 'none' | 'all' | 'first',
    /** the entry at the top of the stack changed: its id (a document's part: the document entry's), its file */
    private onTop?: (entry: string | undefined, e: EntryRef | undefined) => void,
  ) {}

  /** draw the stack of the document drawn (again); false: another `show` or `destroy` came meanwhile */
  async show(): Promise<boolean> {
    this.destroy()
    const my = this.seq
    if (!this.h.session.info) return false
    const { items, parts } = await withDocumentParts(this.h, stackItems(this.h, this.h.session.outline(this.h.mode())))
    if (my !== this.seq || !this.h.session.info) return false
    this.parts = parts
    const docOf = new Map<string, string>()
    for (const [doc, ids] of parts) for (const id of ids) docOf.set(id, doc)
    const onTop = this.onTop
    this.stack = new EntryStack(this.el, {
      ...stackOptions(this.h, items, this.expand),
      ...(onTop ? { onTop: (e: EntryRef | undefined) => onTop(e ? (docOf.get(e.id) ?? e.id) : undefined, e) } : {}),
    })
    return true
  }

  /** the stack item an entry is drawn as (a document entry: its first part; `part`: that part) */
  itemOf(id: string, part?: number): string | undefined {
    const ps = this.parts.get(id)
    if (ps) return ps[part ?? 0]
    return this.stack?.has(id) ? id : undefined
  }

  /** open an entry and scroll to it; false when the stack does not list it */
  reveal(id: string): boolean {
    const it = this.itemOf(id)
    if (!it || !this.stack?.has(it)) return false
    this.stack.reveal(it)
    return true
  }

  /** the host's buttons changed: drawn again on the bars */
  refreshActions(): void {
    this.stack?.setActions(stackActions(this.h).actions)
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
    this.seq++
    this.parts = new Map()
    this.stack?.destroy()
    this.stack = undefined
  }
}
