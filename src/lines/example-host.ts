/**
 * A lines view's examples out of its lines (`examples: 'block' | 'tab' | 'sidebar'`): each section's examples (both
 * sides paired in a comparison), the reader's choices (the named example picked per section, the tab per section
 * kind, the sidebar's tab per example, the folds opened, the column's width) and their value diffs (asked for when
 * drawn). The view places them (src/lines/view.ts); the HTML is the example renderer's (src/lines/example-view.ts).
 */
import type { ValueDiffPair } from '../core/value-rows'
import { type ExampleItem, exampleSides, type ExampleKind, pairExamples, placeOf } from './examples'
import {
  changeCounts,
  changeKind,
  comparable,
  copyText,
  type DiffOf,
  docsView,
  exampleGutter,
  exampleKept,
  type ExBody,
  type ExDraw,
  type ExFormat,
  type ExView,
  exampleBarHtml,
  type MiniRow,
  miniRows,
  nameOf,
  ownChange,
  pairView,
  sectionCardHtml,
  type SideTab,
  sidebarItemHtml,
} from './example-view'
import type { Severity } from './model'
import { esc } from './render'
import { EX_SHARE, type ExamplesPlace } from './style'
import { ValueDiffCache, type ValueDiffer } from './value-diffs'

/** where a view's examples go when they are out of its lines */
export type { ExamplesPlace }
/** a section's tab: its schema lines, or its example in their place */
export type ExampleTab = 'schema' | 'example'

/** the column's share of the lines' width: default, least and most */
export const SHARE = EX_SHARE

/**
 * Where an example sits in its column (px down from the column's top): at the view's top while its section passes
 * under it, pushed up by the section's end, never above the section's top (`viewTop`, `top`: the view's and the
 * section's top; `height`: the section's; `inner`: the example's). An example taller than the view (`view`: its
 * height) moves with the lines until its far end comes into view, then stays with that end at the view's edge, so all
 * of it is read on the way down and on the way up: it keeps where it was (`was`, px down; undefined: a column just
 * drawn, at the view's top) as long as it covers the view.
 */
export function stickTo(viewTop: number, top: number, height: number, inner: number, view = Infinity, was?: number): number {
  const at = viewTop - top
  const y = inner <= view || was === undefined ? at : Math.min(at, Math.max(at + view - inner, was))
  return Math.max(0, Math.min(y, height - inner))
}

/** a section's examples */
export interface ExampleSection {
  where: string
  kind: ExampleKind
  /** a response's status */
  status?: string
  /** the section's title as examples are titled (`Request`, `200 OK`) */
  label: string
  views: ExView[]
}

export class ExampleHost {
  private bySection = new Map<string, ExampleSection>()
  private byId = new Map<string, ExView>()
  private src: ExampleItem[] | undefined
  docs = true
  /** folds opened (`<example id>:<part>:<fold id>`) */
  readonly open = new Set<string>()
  /** the named example picked per section (its where) */
  readonly picked = new Map<string, string>()
  /** the tab per section kind, picked by the reader */
  readonly tabs = new Map<ExampleKind, ExampleTab>()
  /** the sidebar's Before | After | Diff, one for every example (kept for the next entry's) */
  side: SideTab = 'diff'
  share = SHARE.dflt
  /** how a JSON value shows (the view's option, else the style's) */
  format: ExFormat = 'json'
  /** the JSON | YAML toggle shows (the 'json-yaml' and 'yaml-json' modes) */
  toggle = true
  private cache: ValueDiffCache

  constructor(differ: ValueDiffer, ready: () => void) {
    this.cache = new ValueDiffCache(differ, ready)
  }

  setDiffer(differ: ValueDiffer): void {
    this.cache.reset(differ)
  }

  /** the examples of the entry (a comparison's: both sides, tagged); kept when they are the same items */
  setItems(items: ExampleItem[], docs: boolean): boolean {
    if (items === this.src && docs === this.docs) return false
    const another = !this.src || this.src.length === 0 || docs !== this.docs
    this.src = items
    this.docs = docs
    this.bySection.clear()
    this.byId.clear()
    const { before, after, diff } = exampleSides(items)
    const views: ExView[] = []
    if (docs || !diff) {
      after.forEach((x, i) => views.push(docsView(x, `x${i}`)))
      if (!docs) for (const v of views) v.status = 'unchanged'
    } else pairExamples(before, after).forEach((p, i) => views.push(pairView(p, `x${i}`)))
    for (const v of views) {
      // a section with examples on one side only (an added or removed response) is that side's place
      const x = (docs ? after : [...after, ...before]).find((y) => y.where === v.where)
      const place = x ? placeOf(x) : placeOf({ where: v.where, generated: false, parts: [] })
      let s = this.bySection.get(v.where)
      if (!s) {
        s = {
          where: v.where,
          kind: place.kind,
          label: place.label,
          views: [],
          ...(place.status !== undefined ? { status: place.status } : {}),
        }
        this.bySection.set(v.where, s)
      }
      s.views.push(v)
      this.byId.set(v.id, v)
    }
    if (another) {
      this.picked.clear()
      this.open.clear()
    }
    return true
  }

  get sections(): ReadonlyMap<string, ExampleSection> {
    return this.bySection
  }

  view(id: string): ExView | undefined {
    return this.byId.get(id)
  }

  /** a part's value diff: asked for when drawn, pending until it arrives */
  readonly diffOf: DiffOf = (p) => {
    if (this.docs || !comparable(p)) return undefined
    const pair: ValueDiffPair = { before: p.before, after: p.after, ...(p.media && (p.media[0] || p.media[1]) ? { media: p.media } : {}) }
    return this.cache.get(pair)
  }

  /** show a section's example of that title (the lines' chosen member: see `LinesView.examplePicks`); false: none */
  pickTitle(where: string, title: string): boolean {
    const v = this.bySection.get(where)?.views.find((x) => x.title === title)
    if (!v) return false
    this.picked.set(where, v.id)
    return true
  }

  /** the example a section shows: the reader's pick, else (a comparison) the first that changed, else the first */
  current(s: ExampleSection): ExView | undefined {
    const id = this.picked.get(s.where)
    const xs = this.docs ? s.views.filter((v) => v.parts.some((p) => p.after !== undefined)) : s.views
    return xs.find((x) => x.id === id) ?? (this.docs ? undefined : xs.find((x) => x.status !== 'unchanged')) ?? xs[0]
  }

  /**
   * A section's tab: the reader's for its kind, else the view's option, else 'example'; a comparison's section whose
   * examples are all made from the schema opens on its schema (where its changes are: the examples are no change)
   */
  tabOf(s: ExampleSection, option: ExampleTab | undefined): ExampleTab {
    const t = this.tabs.get(s.kind) ?? option
    if (t) return t
    return !this.docs && s.views.every((v) => v.generated === 'both') ? 'schema' : 'example'
  }

  /** a section changed (a comparison): its examples' change colour, for the Example tab's dot */
  sectionChange(s: ExampleSection): 'add' | 'rem' | 'chg' | undefined {
    if (this.docs) return undefined
    const ks = s.views.map((v) => changeKind(v, this.diffOf)).filter((k): k is 'add' | 'rem' | 'chg' => !!k)
    if (!ks.length) return undefined
    return ks.every((k) => k === 'add') ? 'add' : ks.every((k) => k === 'rem') ? 'rem' : 'chg'
  }

  /**
   * The Example tab's dot in words (its tooltip and label): what changed in the section's examples and how many
   * changes (`Example changed: 3 changes`, `Example added`, `2 examples changed: 5 changes`)
   */
  sectionChangeTitle(s: ExampleSection): string {
    const xs = s.views.filter((v) => v.status !== 'unchanged')
    let n = 0
    let known = true
    for (const v of xs) {
      const c = changeCounts(v, this.diffOf)
      if (!c) known = false
      else n += c.add + c.remove + c.replace + c.move
    }
    const one = xs.length === 1 ? xs[0]!.status : undefined
    const head = one ? `Example ${one}` : `${xs.length} examples changed`
    return one === 'added' || one === 'removed' || !known || !n ? head : `${head}: ${n} change${n === 1 ? '' : 's'}`
  }

  /** the lines' left marker of the example a section shows (block, column, tab panel; see `exampleGutter`) */
  gutterHtml(s: ExampleSection, keeps: (sev: Severity) => boolean): string {
    return this.docs ? '' : exampleGutter(this.current(s), keeps)
  }

  /** whether a section has a changed example of a change type the filters keep (a stop of previous / next change) */
  sectionKept(s: ExampleSection, keeps: (sev: Severity) => boolean): boolean {
    return !this.docs && s.views.some((v) => exampleKept(v, keeps))
  }

  private draw(body: ExBody, showUnchanged: boolean): ExDraw {
    return { docs: this.docs, body, showUnchanged, open: this.open, diffOf: this.diffOf, format: this.format, toggle: this.toggle }
  }

  /** a section's example on the block surface (block, column, tab panel): its HTML; `heading`: the Examples heading */
  cardHtml(s: ExampleSection, body: 'inline' | 'sbs', showUnchanged: boolean, heading: boolean): string {
    const xs = this.docs ? s.views.filter((v) => v.parts.some((p) => p.after !== undefined)) : s.views
    return sectionCardHtml(xs, this.current(s), s.where, this.draw(body, showUnchanged), s.label, heading)
  }

  /**
   * The rows of a section's example on the block surface, for the preview: its heading (`heading`) and title rows, its
   * named examples' dropdown row, then its body's rows (as `cardHtml` draws them)
   */
  blockRows(s: ExampleSection, body: 'inline' | 'sbs', showUnchanged: boolean, heading: boolean): MiniRow[] {
    const cur = this.current(s)
    const head: MiniRow[] = heading ? [{ depth: 0, key: 0, text: 8, side: 'both' }] : []
    head.push({ depth: 0, key: 0, text: s.label.length, side: 'both' })
    if (!cur) return head
    const xs = this.docs ? s.views.filter((v) => v.parts.some((p) => p.after !== undefined)) : s.views
    if (xs.length > 1) head.push({ depth: 0, key: 0, text: 10, side: 'both' })
    const rows = miniRows(cur, this.draw(body, showUnchanged))
    // an example made from the schema is no change: its rows unmarked
    return [...head, ...(ownChange(cur) ? rows : rows.map((r) => ({ depth: r.depth, key: r.key, text: r.text, side: r.side })))]
  }

  /**
   * The sidebar: one "Examples" heading, then the examples of every section but the responses' and of one response
   * (`response`: its status, the lines' chosen one or the one last chosen; undefined: the first that has examples)
   */
  sidebarHtml(response: string | undefined, showUnchanged: boolean, uid: string): string {
    const secs = [...this.bySection.values()]
    const statuses = [...new Set(secs.filter((s) => s.kind === 'response').map((s) => s.status ?? s.label))]
    const shown = response !== undefined ? (statuses.includes(response) ? response : undefined) : statuses[0]
    let h = ''
    // JSON | YAML and Before | After | Diff once, on the control row under the heading: not on each item
    const d = { docs: this.docs, showUnchanged, open: this.open, diffOf: this.diffOf, format: this.format, toggle: false }
    const views: ExView[] = []
    for (const s of secs) {
      if (s.kind === 'response' && (s.status ?? s.label) !== shown) continue
      const xs = this.docs ? s.views.filter((v) => v.parts.some((p) => p.after !== undefined)) : s.views
      const v = this.current(s)
      if (!v || !xs.length) continue
      views.push(v)
      // several named examples: one item, the one picked shown, a dropdown under its title
      if (xs.length > 1) {
        h += sidebarItemHtml(v, s.label, this.side, d, uid, { picker: { xs, where: s.where }, shared: true })
        continue
      }
      const name = nameOf(v, this.docs)
      h += sidebarItemHtml(v, `${s.label}${name ? ` · ${name}` : ''}`, this.side, d, uid, { shared: true })
    }
    const none = response !== undefined && shown === undefined ? `<div class="lb-xs-none">${esc(response)}: no examples.</div>` : ''
    return `<div class="lb-xs" role="region" aria-label="Examples"><div class="lb-xs-hd"><span>Examples</span></div>${exampleBarHtml(views, this.format, this.toggle, this.docs ? undefined : this.side)}${none}${h || (none ? '' : '<div class="lb-xs-none">No examples.</div>')}</div>`
  }

  /** what Copy copies of an example */
  copyText(id: string, side: 'before' | 'after'): string | undefined {
    const v = this.byId.get(id)
    return v ? copyText(v, side, this.format) : undefined
  }

  destroy(): void {
    this.cache.destroy()
  }
}
