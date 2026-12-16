/**
 * The examples column of an open entry in a stack, in the examples sidebar's look (its Examples heading with JSON |
 * YAML, an item per section, titled): beside the entry's lines, every example of the entry in the order of its sections
 * (a request body's, then one response's: the one at the reading line, or the one the lines show on their switch),
 * those of the section at the reading line marked and scrolled into view; a click on an example reveals its line. The
 * stack places it each frame (a transform: at the top of the view while the entry spans it, within the entry's lines)
 * and sizes it (its content's height, capped by the view and the entry); taller content scrolls inside it.
 */
import { type ExampleItem, exampleSides, placeOf } from '../lines/examples'
import { StaticScroller } from '../lines/scroller'
import { type ExampleFormat, onStyle } from '../lines/style'
import { createExamples, type ExamplesBlock, type Theme } from './examples'
import type { HistoryHost } from './controller'
import type { Session } from '../session/session'
import type { StackOptions } from './stack'

/** px between a column and the top of the view, and between a column and its entry's top and bottom */
export const STICK = 8
/** below this stack width (px) the examples go back into the lines */
export const EX_MIN_WIDTH = 720

/**
 * A column's top (content px): at `viewTop` (the top of the view plus STICK), kept inside [lo, hi - h]; when it does
 * not fit (a column taller than the room), at `lo`.
 */
export function stickTop(viewTop: number, lo: number, hi: number, h: number): number {
  return Math.max(lo, Math.min(viewTop, hi - h))
}

/**
 * The place a column shows: the section at the reading line (`at`, its index in `places`; -1 above the first) when it
 * has examples, else the closest one above that has some, else the first below; undefined when no section names one
 * (every example is shown).
 */
export function placeFor(places: readonly string[], at: number, has: ReadonlySet<string>): string | undefined {
  for (let j = Math.min(at, places.length - 1); j >= 0; j--) if (has.has(places[j]!)) return places[j]
  for (let j = Math.max(0, at + 1); j < places.length; j++) if (has.has(places[j]!)) return places[j]
  return undefined
}

/**
 * A place as examples are titled: the section's title, without what the lines already say (`Request body ·
 * application/json · required` → `Request`; `201 Created · application/json` → `201 Created`)
 */
export function shortPlace(where: string): string {
  return where ? placeOf({ where, generated: false, parts: [] }).label : ''
}

/** nothing shown yet */
const NONE = '\0'

export class EntryColumn {
  readonly el: HTMLElement
  private sc: StaticScroller
  private block: ExamplesBlock
  /** the examples in the entry's lines last seen (the stream's array) */
  src: ExampleItem[] | undefined
  /** the place shown (NONE before the first, or when the examples changed), the offset and height written */
  where: string | undefined = NONE
  /** the examples drawn in the block (every example of the entry) */
  private drawn: ExampleItem[] | undefined
  private ty = Number.NaN
  private h = -1

  constructor(
    host: HTMLElement,
    id: string,
    theme: Theme,
    go: (where: string, index: number) => void,
    resized: () => void,
    exampleFormat?: ExampleFormat,
    /** the Links tab (design 002 D-19): its session, what a chosen item does, the mode */
    usage?: StackOptions['usage'],
    /** the History tab (task 007 D-06): the session and this entry's history host */
    history?: { session: Session; host: HistoryHost },
  ) {
    this.el = document.createElement('aside')
    this.el.className = 'av-stk-ex'
    this.el.dataset.id = id
    // one per stack item: named after its entry, so each landmark's name is its own
    this.el.setAttribute('aria-label', `Examples: ${id}`)
    host.appendChild(this.el)
    this.sc = new StaticScroller(this.el, { label: 'Examples', className: 'lb-sc-hover', sizedLater: true })
    // History's list or tabs changed: the column's height (and its floor) follows
    const changed = () =>
      queueMicrotask(() => {
        if (this.dead) return
        this.measureFloor()
        this.sc.changed()
      })
    // one response's examples: the one at the reading line, or the lines' chosen one
    this.block = createExamples(this.sc.el, {
      theme,
      go: true,
      oneResponse: true,
      ...(exampleFormat ? { exampleFormat } : {}),
      ...(usage ? { session: usage.session, showLinks: true, ...(usage.href ? { usageHref: usage.href } : {}) } : {}),
      ...(history ? { session: history.session, history: { host: history.host, entry: id, changed } } : {}),
    })
    this.block.on('go', (g) => go(g.where, g.index))
    if (usage) {
      this.block.on('usage', (e) => usage.onUsage(e.entry, e.file, e.section))
      // the Links tab's content (its answer, a tab chosen, a group opened, the filter) changes the column's height
      void this.block.showUsage(id, usage.mode?.()).then(changed)
    }
    if (usage || history) {
      this.block.root.addEventListener('click', changed)
      this.block.root.addEventListener('input', changed)
    }
    // the tab chosen page-wide (another column's click): the floor follows
    if (history) this.offStyle = onStyle(changed)
    this.sc.onHeight = resized
  }

  /**
   * the History tab chosen: the least height (px) that shows its header and three rows (task 007, a short entry's
   * column would show one); 0 for the Examples and Links tabs (their column keeps the entry's height as its cap)
   */
  floor = 0
  private dead = false
  private offStyle: (() => void) | undefined

  private measureFloor(): void {
    if (!this.el.querySelector('[role="tab"][data-tab="history"][aria-selected="true"]')) {
      this.floor = 0
      return
    }
    const rows = this.el.querySelectorAll<HTMLElement>('.av-hs-pane li.av-hs-i, .av-hs-pane .av-hs-sk')
    const last = rows[Math.min(2, rows.length - 1)] ?? this.el.querySelector<HTMLElement>('.av-hs-pane')
    if (!last) {
      this.floor = 0
      return
    }
    const top = this.sc.el.getBoundingClientRect().top
    this.floor = Math.max(0, Math.ceil(last.getBoundingClientRect().bottom - top + 16))
  }

  /** the content's height (px), as last read */
  get contentHeight(): number {
    return this.sc.contentHeight
  }

  /** the places that have examples (the lines') */
  places(): Set<string> {
    return new Set((this.src ?? []).map((x) => x.where))
  }

  /**
   * Show every example of the entry, those of a place marked and scrolled into view (undefined: none marked). The
   * block is drawn again only when the examples changed: a new place only moves the mark.
   */
  show(where: string | undefined): void {
    this.where = where
    const d = this.src ?? []
    const item =
      where !== undefined ? (d.find((x) => x.where === where && x.side !== 'before') ?? d.find((x) => x.where === where)) : undefined
    // the reading line in a response: its examples shown
    const status = item ? placeOf(item).status : undefined
    if (status !== undefined) this.followed = status
    const was = this.block.response
    if (d !== this.drawn) {
      // a comparison's examples: both sides, paired (Before | After | Diff)
      const sides = exampleSides(d)
      this.block.setItems(sides.diff ? { before: sides.before, after: sides.after } : sides.after)
    }
    if (status !== undefined) this.block.setResponse(status)
    if (d !== this.drawn || this.block.response !== was) {
      this.drawn = d
      // its height read once per change of content (never in a frame that only moves it)
      this.sc.changed()
    }
    const el = this.block.mark(where)
    if (el) {
      // the marked examples into view: from their first, as much of them as fits
      const top = el.getBoundingClientRect().top - this.sc.el.getBoundingClientRect().top
      this.sc.sc.reveal(Math.max(0, top - STICK), top + el.offsetHeight, 'start')
    } else this.sc.sc.scrollTo(0)
  }

  /** the response last followed (the lines' chosen one, or the one at the reading line) */
  private followed: string | undefined

  /** the lines' chosen response (a switch): the column shows its examples */
  follow(status: string | undefined): void {
    if (status === undefined || status === this.followed) return
    this.followed = status
    this.block.setResponse(status)
    this.sc.changed()
  }

  /** the picks last given (none at first: nothing to tell the block) */
  private pickSig = '{}'

  /** the examples the lines pick (a oneof member chosen there: place → title): the column shows them */
  pickExamples(picks: Readonly<Record<string, string>>): void {
    const sig = JSON.stringify(picks)
    if (sig === this.pickSig) return
    this.pickSig = sig
    this.block.pickExamples(picks)
    this.sc.changed()
  }

  /** shown again at the next placement (new examples) */
  stale(): void {
    this.where = NONE
  }

  /** its offset from the top of its entry's body and its height (px); written only when they change */
  place(ty: number, h: number): void {
    if (!(Math.abs(ty - this.ty) <= 0.01)) {
      this.ty = ty
      this.el.style.transform = `translateY(${ty}px)`
    }
    if (h !== this.h) {
      this.h = h
      this.el.style.height = h + 'px'
    }
  }

  setTheme(theme: Theme): void {
    this.block.setTheme(theme)
  }

  destroy(): void {
    this.dead = true
    this.offStyle?.()
    this.sc.onHeight = undefined
    this.block.destroy()
    this.sc.destroy()
    this.el.remove()
  }
}
