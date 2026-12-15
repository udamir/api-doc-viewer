// The examples column of the main shell (layout axis examples: 'panel'): the open entry's examples (single pane) or
// the entry last opened in the stack, from the session; in diff mode both sides paired.
import type { ControllerImpl } from '../controller'
import { bindEdgeResize, clampTo } from '../../lines/edge-resize'
import { StaticScroller } from '../../lines/scroller'
import { EX_SIDEBAR, type ExampleFormat, onStyle, readStyle, writeStyle } from '../../lines/style'
import type { LinesView, ResponsesState } from '../../lines/view'
import { createExamples, type ExamplesBlock, type ExamplesEvents, ExamplesLink } from '../examples'

/** the Links tab and schema examples of an examples column (design 002 D-01, D-02, D-17) */
export interface ExamplesPaneLinks {
  showLinks?: boolean
  usageHref?: (entry: string) => string | undefined
  /** a Links item was chosen */
  onUsage?: (e: ExamplesEvents['usage']) => void
}

/**
 * An examples block beside an entry's lines: it shows one response's examples, the one the lines show on their switch
 * (lines that list every response: the one last chosen there, else the first), and the example of the member they
 * choose where a choice has one per member. Returns the unlink.
 */
export function linkResponses(block: ExamplesBlock, view: LinesView): () => void {
  const apply = (r: ResponsesState | undefined) => {
    if (r && !r.list && r.selected !== undefined) block.setResponse(r.selected)
  }
  block.setOneResponse(true)
  const off = view.onResponses(apply)
  apply(view.responses())
  // the example of the member the lines choose (a oneof of an rpc's message)
  const offPicks = view.onExamplePicks((p) => block.pickExamples(p))
  block.pickExamples(view.examplePicks())
  return () => {
    off()
    offPicks()
  }
}

/**
 * The examples column's width (the viewer's, the embed's): a handle on its inner (left) edge, dragged or moved with
 * ← / →, a double click back to the default; the width is `--av-ex-w` on `root` (the grid or the flex row reads it),
 * kept page-wide in the viewer style (`examplesSidebar`) and followed when another component changes it. Returns the
 * unbind.
 */
export function examplesWidth(aside: HTMLElement, root: HTMLElement): () => void {
  const rz = document.createElement('div')
  rz.className = 'av-ex-resize'
  rz.tabIndex = 0
  rz.setAttribute('role', 'separator')
  rz.setAttribute('aria-orientation', 'vertical')
  rz.setAttribute('aria-label', 'Width of the examples column')
  rz.setAttribute('aria-valuemin', String(EX_SIDEBAR.min))
  rz.setAttribute('aria-valuemax', String(EX_SIDEBAR.max))
  rz.title = 'Drag to resize, double-click to reset'
  aside.appendChild(rz)
  const write = (w: number | undefined) => {
    if (w === undefined) root.style.removeProperty('--av-ex-w')
    else root.style.setProperty('--av-ex-w', `${w}px`)
    rz.setAttribute('aria-valuenow', String(w ?? EX_SIDEBAR.dflt))
  }
  write(readStyle().examplesSidebar)
  const off = onStyle(() => write(readStyle().examplesSidebar))
  const unbind = bindEdgeResize(rz, {
    edge: 'left',
    size: () => Math.round(aside.getBoundingClientRect().width) || (readStyle().examplesSidebar ?? EX_SIDEBAR.dflt),
    min: EX_SIDEBAR.min,
    // the entry keeps 360 px at least
    max: () => {
      const main = aside.parentElement?.querySelector<HTMLElement>(':scope > .av-main, :scope > .av-embed-in')
      const room = main ? main.getBoundingClientRect().width + aside.getBoundingClientRect().width - 360 : EX_SIDEBAR.max
      return clampTo(room, EX_SIDEBAR.min, EX_SIDEBAR.max)
    },
    apply: (w) => write(w),
    commit: (w) => {
      write(w)
      writeStyle({ examplesSidebar: w })
    },
  })
  return () => {
    off()
    unbind()
    rz.remove()
    root.style.removeProperty('--av-ex-w')
  }
}

export class ExamplesPane {
  readonly el: HTMLElement
  /** the column lists History only (task 007 D-20: examples kept in the lines) */
  readonly historyOnly: boolean
  private block: ExamplesBlock
  /** the entry shown (undefined: the Overview), and whether the block has the Overview's History to show */
  private entry: string | undefined
  private overviewHistory = false
  private link: ExamplesLink
  private sc: StaticScroller
  private unwidth: () => void

  constructor(
    body: HTMLElement,
    ctl: ControllerImpl,
    theme: 'light' | 'dark',
    exampleFormat?: ExampleFormat,
    links: ExamplesPaneLinks = {},
    historyOnly = false,
  ) {
    this.historyOnly = historyOnly
    this.el = document.createElement('aside')
    this.el.className = 'av-expane'
    const label = historyOnly ? 'History' : 'Examples'
    this.el.setAttribute('aria-label', label)
    body.appendChild(this.el)
    this.unwidth = examplesWidth(this.el, body)
    // the column scrolls with the component's scroller, as the lines do
    this.sc = new StaticScroller(this.el, { label, className: 'lb-sc-hover' })
    this.block = createExamples(this.sc.el, {
      session: ctl.session,
      theme,
      ...(exampleFormat ? { exampleFormat } : {}),
      showLinks: !!links.showLinks,
      ...(links.usageHref ? { usageHref: links.usageHref } : {}),
      // the History tab (task 007): the controller's history; on the Overview the column shows once a page answered
      history: {
        host: ctl.historyHost,
        only: historyOnly,
        shown: (on) => {
          this.overviewHistory = on
          this.el.hidden = this.entry === undefined && !on
        },
      },
    })
    const onUsage = links.onUsage
    if (onUsage) this.block.on('usage', (e) => onUsage(e))
    // the controller's link: the response the lines show is the one the Responses section shows, and back
    this.link = new ExamplesLink(this.block, ctl)
  }

  /**
   * show an entry's examples (again when the document was reloaded: `force`); no entry (the overview): no column, but
   * for the document's history once its first page answered (task 007 D-05)
   */
  show(entry: string | undefined, force = false): void {
    this.entry = entry
    this.el.hidden = entry === undefined && !this.overviewHistory
    this.link.show(force, entry)
  }

  /** a new document: the next show asks again */
  reset(): void {
    this.link.reset()
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.block.setTheme(theme)
  }

  setShowLinks(on: boolean): void {
    this.block.setShowLinks(on)
  }

  destroy(): void {
    this.unwidth()
    this.link.destroy()
    this.block.destroy()
    this.sc.destroy()
    this.el.remove()
  }
}
