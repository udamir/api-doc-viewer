// A search's query marked in the lines drawn: the matches in each drawn line's text, as ranges of the CSS Custom
// Highlight API (`::highlight(av-find)`), computed again when lines are drawn (the lines are windowed: only what is in
// the DOM can be marked). No DOM is changed, so measuring, clamps and switches are not disturbed. Where the API is
// missing (older browsers, happy-dom) the lines with a match get a `data-av-find` attribute instead (the line marked
// as a whole by the stylesheet; no text node is changed either). The rule `::highlight(av-find)` is in the component's
// stylesheet, so it applies inside a shadow root too (adoptStyles), as the ranges do.
import { compileQuery, type Matcher, type SearchQuery } from '../core/search'

/** the one highlight of the page: each marker adds and removes its own ranges (several viewers do not clear each other) */
let shared: Highlight | undefined
const registry = (): HighlightRegistry | undefined => (typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : undefined)
function highlight(): Highlight | undefined {
  const reg = registry()
  if (!reg || typeof Highlight === 'undefined') return undefined
  if (!shared) {
    shared = new Highlight()
    reg.set('av-find', shared)
  }
  return shared
}

/** the lines' text: tokens of the lines drawn (not the gutters, buttons or chips) */
const LINES = '.lb-pane [data-k]'

/** the text a reader reads in a drawn line: its text nodes, not gutters or hidden text */
function* lineTexts(line: Element): Generator<Text> {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.data.trim() && !n.parentElement?.closest('.lb-g, [aria-hidden="true"]')) yield n
  }
}

/** whether a change of the DOM touches the lines (a sidebar, an overview or a bar redrawn is not repainted for) */
function touchesLines(records: readonly MutationRecord[]): boolean {
  for (const r of records) {
    const at = r.target instanceof Element ? r.target : r.target.parentElement
    if (at?.closest('.lb-pane')) return true
    for (const n of r.addedNodes) if (n instanceof Element && (n.matches('.lb-pane') || n.querySelector('.lb-pane'))) return true
  }
  return false
}

export class LinesMarker {
  private m: Matcher | undefined
  private ranges: Range[] = []
  /** the fallback without the Highlight API: the lines marked */
  private marked: Element[] = []
  private mo: MutationObserver | undefined
  private frame = 0

  constructor(private root: HTMLElement) {}

  /** mark this query (undefined: nothing) */
  set(q: SearchQuery | undefined): void {
    this.m = q && q.text.trim() ? compileQuery(q) : undefined
    if (this.m && !this.mo && typeof MutationObserver !== 'undefined') {
      this.mo = new MutationObserver((records) => {
        if (touchesLines(records)) this.schedule()
      })
      this.mo.observe(this.root, { childList: true, subtree: true, characterData: true })
    } else if (!this.m) {
      this.mo?.disconnect()
      this.mo = undefined
    }
    this.paint()
  }

  private schedule(): void {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
    })
  }

  /** the matches in the lines drawn now */
  private paint(): void {
    const h = highlight()
    if (!h) return this.paintLines()
    for (const r of this.ranges) h.delete(r)
    this.ranges = []
    const m = this.m
    if (!m) return
    for (const line of this.root.querySelectorAll(LINES)) {
      for (const n of lineTexts(line)) {
        for (const [s, e] of m.ranges(n.data, 32)) {
          const r = document.createRange()
          r.setStart(n, s)
          r.setEnd(n, e)
          this.ranges.push(r)
          h.add(r)
        }
      }
    }
  }

  /** without the Highlight API: each drawn line with a match marked by an attribute */
  private paintLines(): void {
    for (const el of this.marked) el.removeAttribute('data-av-find')
    this.marked = []
    const m = this.m
    if (!m) return
    for (const line of this.root.querySelectorAll(LINES)) {
      for (const n of lineTexts(line)) {
        if (m.ranges(n.data, 1).length) {
          line.setAttribute('data-av-find', '')
          this.marked.push(line)
          break
        }
      }
    }
  }

  destroy(): void {
    for (const el of this.marked) el.removeAttribute('data-av-find')
    this.marked = []
    if (this.frame) cancelAnimationFrame(this.frame)
    this.mo?.disconnect()
    const h = highlight()
    if (h) for (const r of this.ranges) h.delete(r)
    this.ranges = []
  }
}
