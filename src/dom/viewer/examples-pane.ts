// The examples column of the main shell (layout axis examples: 'panel'): the open entry's examples (single pane) or
// the entry last opened in the stack, from the session; in diff mode both sides paired.
import type { Mode, Session } from '../../session/session'
import { StaticScroller } from '../../lines/scroller'
import type { LinesView, ResponsesState } from '../../lines/view'
import { createExamples, type ExamplesBlock } from '../examples'

/**
 * An examples block beside an entry's lines: while the lines show one response at a time (a switch), the block's
 * Responses section shows that response's examples, and a response picked in the block is picked in the lines; listed
 * responses leave the block its own selector. Returns the unlink.
 */
export function linkResponses(block: ExamplesBlock, view: LinesView): () => void {
  const apply = (r: ResponsesState | undefined) => {
    if (r && !r.list && r.selected !== undefined) block.setResponse(r.selected)
  }
  const off = view.onResponses(apply)
  const offPick = block.on('pick', (p) => {
    const r = view.responses()
    if (r && !r.list) view.pickResponse(p.status)
  })
  apply(view.responses())
  return () => {
    off()
    offPick()
  }
}

export class ExamplesPane {
  readonly el: HTMLElement
  private block: ExamplesBlock
  private sc: StaticScroller
  private shown: { entry?: string; mode?: Mode } = {}

  constructor(body: HTMLElement, session: Session, theme: 'light' | 'dark') {
    this.el = document.createElement('aside')
    this.el.className = 'av-expane'
    this.el.setAttribute('aria-label', 'Examples')
    body.appendChild(this.el)
    // the column scrolls with the component's scroller, as the lines do
    this.sc = new StaticScroller(this.el, { label: 'Examples' })
    this.block = createExamples(this.sc.el, { session, theme })
  }

  private view: LinesView | undefined
  private unfollow: (() => void) | undefined

  /**
   * Follow the entry's lines: while they show one response at a time (a switch), the Responses section shows that
   * response's examples, and a response picked here is picked in the lines. Listed responses: the section's own
   * selector. undefined: none followed.
   */
  follow(view: LinesView | undefined): void {
    if (view === this.view) return
    this.unfollow?.()
    this.unfollow = undefined
    this.view = view
    if (view) this.unfollow = linkResponses(this.block, view)
  }

  /** show an entry's examples (again when the document was reloaded: `force`) */
  show(entry: string | undefined, mode: Mode, force = false): void {
    if (!force && this.shown.entry === entry && this.shown.mode === mode) return
    // another entry: its first response, until the lines say which one they show
    if (entry !== this.shown.entry) this.block.setResponse(undefined)
    this.shown = { entry, mode }
    void this.block.show(entry, mode)
  }

  /** a new document: the next show asks again */
  reset(): void {
    this.shown = {}
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.block.setTheme(theme)
  }

  destroy(): void {
    this.unfollow?.()
    this.block.destroy()
    this.sc.destroy()
    this.el.remove()
  }
}
