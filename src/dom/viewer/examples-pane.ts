// The examples column of the main shell (layout axis examples: 'panel'): the open entry's examples (single pane) or
// the entry last opened in the stack, from the session; in diff mode both sides paired.
import type { Mode, Session } from '../../session/session'
import { StaticScroller } from '../../lines/scroller'
import { createExamples, type ExamplesBlock } from '../examples'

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

  /** show an entry's examples (again when the document was reloaded: `force`) */
  show(entry: string | undefined, mode: Mode, force = false): void {
    if (!force && this.shown.entry === entry && this.shown.mode === mode) return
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
    this.block.destroy()
    this.sc.destroy()
    this.el.remove()
  }
}
