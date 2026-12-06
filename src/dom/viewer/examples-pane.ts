// The examples column of the main shell (layout axis examples: 'panel'): the open entry's examples (single pane) or
// the entry last opened in the stack, from the session; in diff mode both sides paired.
import type { ControllerImpl } from '../controller'
import { StaticScroller } from '../../lines/scroller'
import type { LinesView, ResponsesState } from '../../lines/view'
import { createExamples, type ExamplesBlock, ExamplesLink } from '../examples'

/**
 * An examples block beside an entry's lines: while the lines show one response at a time (a switch), the block's
 * Responses section shows that response's examples, and a response picked in the block is picked in the lines; listed
 * responses leave the block its own selector. Returns the unlink.
 */
export function linkResponses(block: ExamplesBlock, view: LinesView): () => void {
  const apply = (r: ResponsesState | undefined) => {
    // the lines show one response at a time: they drive the block (no selector of its own), and back
    block.setPicker(!r || r.list)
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
  private link: ExamplesLink
  private sc: StaticScroller

  constructor(body: HTMLElement, ctl: ControllerImpl, theme: 'light' | 'dark') {
    this.el = document.createElement('aside')
    this.el.className = 'av-expane'
    this.el.setAttribute('aria-label', 'Examples')
    body.appendChild(this.el)
    // the column scrolls with the component's scroller, as the lines do
    this.sc = new StaticScroller(this.el, { label: 'Examples', className: 'lb-sc-hover' })
    this.block = createExamples(this.sc.el, { session: ctl.session, theme })
    // the controller's link: the response the lines show is the one the Responses section shows, and back
    this.link = new ExamplesLink(this.block, ctl)
  }

  /** show an entry's examples (again when the document was reloaded: `force`) */
  show(entry: string | undefined, force = false): void {
    this.link.show(force, entry)
  }

  /** a new document: the next show asks again */
  reset(): void {
    this.link.reset()
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.block.setTheme(theme)
  }

  destroy(): void {
    this.link.destroy()
    this.block.destroy()
    this.sc.destroy()
    this.el.remove()
  }
}
