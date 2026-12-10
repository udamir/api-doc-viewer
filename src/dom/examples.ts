/**
 * The examples block: an entry's examples (request and response bodies, message
 * payloads and headers; generated from the schema where the document has none) with a picker over the places they
 * belong to, and in a comparison both sides' examples paired (added, removed, changed, unchanged). Fed by a session
 * (`show(entry, mode)`) or by data (`setItems`).
 */
import { deprecated, inverted } from '../core/deprecate'
import { messageOf } from '../core/errors'
import { activeIn } from '../lines/root'
import {
  copied,
  copyText,
  docsView,
  type ExFormat,
  type ExView,
  headFormatHtml,
  nameOf,
  pairView,
  type SideTab,
  sidebarItemHtml,
  tabKey,
} from '../lines/example-view'
import {
  type ExampleItem,
  type ExamplePair,
  type ExamplePart,
  exampleTitle,
  pairExamples,
  placeOf,
  responseChoices,
  shownResponse,
} from '../lines/examples'
import { SegPop } from '../lines/seg-fit'
import { type ExampleFormat, exampleShown, onStyle, readStyle, writeStyle } from '../lines/style'
import { pageDiffer, ValueDiffCache, type ValueDiffer } from '../lines/value-diffs'
import type { LinesView } from '../lines/view'
import type { Mode, Session } from '../session/session'
import { type Controller, type ControllerImpl, implOf } from './controller'
import { esc } from './html'

export type Theme = 'light' | 'dark' | 'system'

export interface ExamplesOptions {
  /** with it, `show(entry, mode)` asks the session for the entry's examples */
  session?: Session
  /**
   * a controller the block works with (`createController`): it shows the open entry's examples in the mode shown, and
   * the examples of the response the entry's lines show (the one chosen on their switch; lines that list every
   * response: the one last chosen, else the first)
   */
  controller?: Controller
  /** documentation examples to show at once */
  items?: ExampleItem[]
  /** both sides of a comparison to show at once */
  diff?: { before: ExampleItem[]; after: ExampleItem[] }
  theme?: Theme
  /**
   * the examples of one response, the one `setResponse` names, else the first (a block that follows lines: theirs);
   * default false: every response's examples, each item titled by its response
   */
  oneResponse?: boolean
  /** @deprecated use `oneResponse` (the opposite) */
  picker?: boolean
  /** the heading (default "Examples") */
  title?: string
  /**
   * each example leads to its line: its place label is a button and a click on the example (not on Copy, not a text
   * selection) emits `go` (the examples column beside a stack)
   */
  go?: boolean
  /**
   * the text of an example's title (default: its place's title, `Request`, `200 OK`, with the media type when its body
   * has several: `200 OK · application/xml`)
   */
  placeLabel?: (where: string) => string
  /**
   * a comparison's value diffs (the Diff of each changed example): a differ, or false (none: Diff shows the after
   * value). Default: the session's (in its worker), else compared on the page
   */
  valueDiff?: ValueDiffer | false
  /** a comparison: unchanged rows of a Diff shown in full (no folds) */
  showUnchanged?: boolean
  /**
   * how a JSON value shows: 'json' or 'yaml' always (no toggle), 'json-yaml' / 'yaml-json' a JSON | YAML toggle that
   * starts on JSON / on YAML. Default: the page-wide viewer style's `exampleFormat`, else 'json-yaml'. The reader's
   * pick on a toggle is kept page-wide (the style's `exampleFormatPick`) and wins over the starting value.
   */
  exampleFormat?: ExampleFormat
}

export interface ExamplesEvents {
  /** a value was copied: the example (its side's item), its first part, and which side (a comparison's Before or a removed example: 'before') */
  copy: { item: ExampleItem; part: ExamplePart; side: 'before' | 'after' }
  /** an example was clicked (option `go`): its place, and which example of that place it is */
  go: { item: ExampleItem; where: string; index: number }
}

export interface ExamplesBlock {
  readonly root: HTMLElement
  /** show an entry's examples (needs a session); undefined: nothing */
  show(entry: string | undefined, mode?: Mode): Promise<void>
  setItems(items: ExampleItem[] | { before: ExampleItem[]; after: ExampleItem[] }): void
  setTheme(theme: Theme): void
  /**
   * the response whose examples show while the block shows one response (`picker` false: its status, `200`, `4XX`;
   * a host's lines' chosen response); one without examples is named with none shown; undefined: the first that has
   * examples
   */
  setResponse(status: string | undefined): void
  /**
   * the example each place shows, by its title (place → title): where a choice has an example per member (the oneof
   * of an rpc's message), the member chosen in a host's lines (`LinesView.examplePicks`); kept for examples shown later.
   * A place not named shows its own pick.
   */
  pickExamples(picks: Readonly<Record<string, string>>): void
  /** one response's examples (true: the one `setResponse` names), or every response's; default: the `oneResponse` option */
  setOneResponse(one: boolean): void
  /** @deprecated use `setOneResponse` (the opposite) */
  setPicker(on: boolean): void
  /** the response shown (its status) while one response shows, undefined when no response has examples */
  readonly response: string | undefined
  /** mark the examples of a place (`.lb-ex-on`; undefined: none); returns the first marked element */
  mark(where: string | undefined): HTMLElement | undefined
  on<E extends keyof ExamplesEvents>(event: E, cb: (e: ExamplesEvents[E]) => void): () => void
  destroy(): void
}

type Row = { pair?: ExamplePair; item: ExampleItem; view: ExView }

let blockUid = 0

class ExamplesPart implements ExamplesBlock {
  readonly root: HTMLElement
  private rows: Row[] = []
  /** the response asked for (a host's, or the reader's pick) */
  private wanted: string | undefined
  private seq = 0
  private listeners = new Map<string, Set<(e: any) => void>>()
  private standalone: HTMLElement | undefined
  private diff = false
  private empty = 'No examples.'
  private marked: string | undefined
  private readonly uid = 'lbx' + (++blockUid).toString(36)
  /** the reader's tab per example (Before | After | Diff), the folds opened in a Diff */
  private sideTabs = new Map<string, SideTab>()
  private open = new Set<string>()
  private picker: boolean
  private cache: ValueDiffCache
  /** the named example picked per place (its where: the row's view id) */
  private picked = new Map<string, string>()
  /** the examples a host's lines pick (place → title) */
  private follows: Readonly<Record<string, string>> = {}
  private pop = new SegPop({ theme: () => this.root, pick: (o) => this.pick(o) })
  private offStyle: () => void

  constructor(
    host: HTMLElement,
    private o: ExamplesOptions = {},
  ) {
    this.picker = !(inverted(o, 'oneResponse', 'picker', 'createExamples') ?? false)
    const ctl0 = o.controller ? implOf(o.controller) : undefined
    const session = o.session ?? ctl0?.session
    this.cache = new ValueDiffCache(
      o.valueDiff === false
        ? async (pairs) => pairs.map(() => ({ kind: 'same' as const, formatting: false }))
        : (o.valueDiff ?? (session ? (pairs) => session.valueDiffs(pairs) : pageDiffer)),
      () => this.render(),
    )
    // a landmark of its own, unless it sits in one already (the examples column): a group there
    const inLandmark = !!host.closest('aside')
    this.root = document.createElement(inLandmark ? 'div' : 'aside')
    if (inLandmark) this.root.setAttribute('role', 'group')
    this.root.className = 'lb-ex av-examples'
    this.root.setAttribute('aria-label', 'Examples')
    if (!host.closest('.av-root')) {
      this.standalone = host
      host.classList.add('av-root', 'av-examples-root')
    }
    host.appendChild(this.root)
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('keydown', this.onKey)
    // the page-wide style (JSON | YAML) changed: drawn again
    const key = () => `${this.shown.format}|${this.shown.toggle}`
    let fmt = key()
    this.offStyle = onStyle(() => {
      if (key() === fmt) return
      fmt = key()
      this.render()
    })
    const ctl = o.controller ? implOf(o.controller) : undefined
    if (ctl && !o.session) this.o = { ...o, session: ctl.session }
    // the controller's lines say which response shows
    if (ctl) this.picker = false
    this.setTheme(o.theme ?? (ctl ? ctl.appliedTheme : 'system'))
    if (o.diff) this.setItems(o.diff)
    else this.setItems(o.items ?? [])
    if (ctl) {
      // connected: the open entry's examples, the response the lines show
      const link = (this.link = new ExamplesLink(this, ctl))
      const show = () => link.show()
      this.offCtl.push(
        ctl.on('load', () => {
          link.reset()
          show()
        }),
        ctl.on('unload', show),
        ctl.on('navigate', show),
        ctl.on('theme', (t) => {
          if (o.theme === undefined) this.setTheme(t.applied)
        }),
      )
      if (ctl.loaded) show()
    }
  }

  private link: ExamplesLink | undefined
  private offCtl: (() => void)[] = []

  private emit<E extends keyof ExamplesEvents>(e: E, v: ExamplesEvents[E]) {
    for (const cb of [...(this.listeners.get(e) ?? [])]) cb(v)
  }

  on<E extends keyof ExamplesEvents>(event: E, cb: (e: ExamplesEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  async show(entry: string | undefined, mode?: Mode): Promise<void> {
    const seq = ++this.seq
    const s = this.o.session
    if (!entry || !s || !s.info) {
      this.empty = entry ? 'No examples.' : 'Open an entry to see its examples.'
      this.setItems([])
      return
    }
    this.root.classList.add('av-ex-loading')
    try {
      const ex = await s.examples(entry, mode)
      if (seq !== this.seq) return
      this.empty = 'No examples.'
      if (ex.pairs && ex.before) this.setItems({ before: ex.before, after: ex.items })
      else this.setItems(ex.items)
    } catch (e) {
      if (seq !== this.seq) return
      this.empty = `Examples could not be read: ${messageOf(e)}`
      this.setItems([])
    } finally {
      if (seq === this.seq) this.root.classList.remove('av-ex-loading')
    }
  }

  setItems(items: ExampleItem[] | { before: ExampleItem[]; after: ExampleItem[] }): void {
    if (Array.isArray(items)) {
      this.diff = false
      this.rows = items.map((item, i) => ({ item, view: docsView(item, `e${i}`) }))
    } else {
      this.diff = true
      this.rows = pairExamples(items.before, items.after).map((pair, i) => ({
        pair,
        item: (pair.after ?? pair.before)!,
        view: pairView(pair, `e${i}`),
      }))
    }
    this.sideTabs.clear()
    this.open.clear()
    this.picked.clear()
    this.applyFollows()
    this.render()
  }

  pickExamples(picks: Readonly<Record<string, string>>): void {
    this.follows = picks
    if (this.applyFollows()) this.render()
  }

  /** the examples the host's lines pick, picked; whether one changed */
  private applyFollows(): boolean {
    let changed = false
    for (const [where, title] of Object.entries(this.follows)) {
      const r = this.rows.find((x) => x.item.where === where && x.view.title === title)
      if (!r) continue
      const key = `${where}\u0000${r.item.media ?? ''}`
      if (this.picked.get(key) === r.view.id) continue
      this.picked.set(key, r.view.id)
      changed = true
    }
    return changed
  }

  /** how a JSON value shows: the option, else the page-wide style */
  private get format(): ExFormat {
    return this.shown.format
  }

  /** the format shown and whether the toggle shows: the option, else the style's mode; the reader's pick */
  private get shown(): { format: ExFormat; toggle: boolean } {
    const s = readStyle()
    return exampleShown(this.o.exampleFormat ?? s.exampleFormat, s.exampleFormatPick)
  }

  /** the example a place shows: the reader's pick, else (a comparison) the first that changed, else the first */
  private current(rows: readonly Row[], where: string): Row {
    const id = this.picked.get(where)
    return rows.find((r) => r.view.id === id) ?? (this.diff ? rows.find((r) => r.view.status !== 'unchanged') : undefined) ?? rows[0]!
  }

  get response(): string | undefined {
    return shownResponse(responseChoices(this.rows.map((r) => r.item)), this.wanted)
  }

  setResponse(status: string | undefined): void {
    if (status === this.wanted) return
    this.wanted = status
    this.render()
  }

  setOneResponse(one: boolean): void {
    this.showEvery(!one)
  }

  setPicker(on: boolean): void {
    deprecated('examples.setPicker', 'examples.setOneResponse')
    this.showEvery(on)
  }

  private showEvery(on: boolean): void {
    if (on === this.picker) return
    this.picker = on
    this.render()
  }

  private readonly diffOf = (p: { before?: string; after?: string; media?: [string | undefined, string | undefined] }) =>
    !this.diff || p.before === undefined || p.after === undefined || p.before === p.after
      ? undefined
      : this.cache.get({ before: p.before, after: p.after, ...(p.media && (p.media[0] || p.media[1]) ? { media: p.media } : {}) })

  private render() {
    const title = (fmt = '') => `<div class="lb-ex-h lb-xs-hd"><span>${esc(this.o.title ?? 'Examples')}</span>${fmt}</div>`
    this.pop.close()
    if (!this.rows.length) {
      this.root.innerHTML = `<div class="lb-xs">${title()}<p class="lb-ex-none lb-xs-none">${esc(this.empty)}</p></div>`
      return
    }
    // one response (the lines' or the host's), or every response's (picker)
    const shown = this.picker ? undefined : shownResponse(responseChoices(this.rows.map((r) => r.item)), this.wanted)
    const lb = this.o.placeLabel
    // JSON | YAML once, on the heading: not on each item
    const d = {
      docs: !this.diff,
      showUnchanged: !!this.o.showUnchanged,
      open: this.open,
      diffOf: this.diffOf,
      ...this.shown,
      toggle: false,
    }
    const views: ExView[] = []
    const none =
      !this.picker && this.wanted !== undefined && this.wanted !== shown
        ? `<p class="lb-ex-none lb-xs-none">${esc(this.wanted)}: no examples.</p>`
        : ''
    let items = ''
    // one item per place: several named examples share it, the one picked shown, a dropdown under its title
    const places = new Map<string, Row[]>()
    for (const r of this.rows) {
      const k = `${r.item.where}\u0000${r.item.media ?? ''}`
      const list = places.get(k)
      if (list) list.push(r)
      else places.set(k, [r])
    }
    for (const [where, rows] of places) {
      const place = placeOf(rows[0]!.item)
      if (!this.picker && place.kind === 'response' && place.status !== shown) continue
      const r = this.current(rows, where)
      const i = this.rows.indexOf(r)
      views.push(r.view)
      const name = rows.length > 1 ? undefined : nameOf(r.view, !this.diff)
      const t = (lb && r.item.where ? lb(r.item.where) : exampleTitle(r.item)) + (name ? ` · ${name}` : '')
      const on = this.marked !== undefined && r.item.where === this.marked ? ' lb-ex-on' : ''
      items += sidebarItemHtml(r.view, t, this.sideTabs.get(r.view.id), d, this.uid, {
        cls: ` lb-ex-i${r.pair ? ` lb-ex-${r.pair.status}` : ''}${on}`,
        attrs: ` data-i="${i}"`,
        go: !!this.o.go,
        ...(rows.length > 1 ? { picker: { xs: rows.map((x) => x.view), where } } : {}),
      })
    }
    this.root.classList.toggle('lb-ex-diff', this.diff)
    this.root.innerHTML = `<div class="lb-xs">${title(headFormatHtml(views, this.shown.format, this.shown.toggle))}${none}${items}</div>`
  }

  /** a named example picked in its dropdown's list: shown, the focus back on the dropdown */
  private pick(el: HTMLElement) {
    if (el.dataset.act !== 'ex-pick') return
    const key = el.dataset.key ?? ''
    this.picked.set(key, el.dataset.ex ?? '')
    this.render()
    // (a place's key holds a NUL: matched by its value, not by a selector)
    ;[...this.root.querySelectorAll<HTMLElement>('.lb-xpick')]
      .find((x) => x.dataset.key === key)
      ?.querySelector<HTMLElement>(':scope > [data-act="pop"]')
      ?.focus({ preventScroll: true })
  }

  /** JSON | YAML: this block's option follows the reader (it comes first), every component on the page through the style */
  private setFormat(f: ExFormat, from: HTMLElement) {
    if (f === this.format) return
    const focused = activeIn(from) === from
    writeStyle({ exampleFormatPick: f })
    this.render()
    if (focused)
      this.root
        .querySelector<HTMLElement>(`[data-act="ex-fmt"][data-ex="${CSS.escape(from.dataset.ex ?? '')}"][data-fmt="${f}"]`)
        ?.focus({ preventScroll: true })
  }

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    // the named examples' dropdown: Enter, Space or ↓ open its list, Escape closes it
    if (t.dataset?.act === 'pop' && t.closest('.lb-xpick')) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault()
        this.pop.toggle(t)
      } else if (e.key === 'Escape') this.pop.close(true)
      return
    }
    const radio = t.getAttribute?.('role') === 'radio' && !!t.closest('.lb-xfmt')
    if (!radio && (t.getAttribute?.('role') !== 'tab' || !t.closest('.lb-xseg'))) return
    const to = tabKey(e, t)
    if (!to) return
    e.preventDefault()
    e.stopPropagation()
    to.focus({ preventScroll: true })
    to.click()
  }

  private onClick = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement
    const seg = t.closest<HTMLElement>('[data-act="ex-pick"], [data-act="pop"], [data-act="ex-fmt"]')
    if (seg && this.root.contains(seg)) {
      if (seg.dataset.act === 'pop') this.pop.toggle(seg)
      else if (seg.dataset.act === 'ex-fmt') this.setFormat(seg.dataset.fmt === 'yaml' ? 'yaml' : 'json', seg)
      else this.pick(seg)
      return
    }
    const side = t.closest<HTMLElement>('[data-act="ex-side"], [data-act="ex-fold"]')
    if (side && this.root.contains(side)) {
      if (side.dataset.act === 'ex-fold') {
        const k = side.dataset.key ?? ''
        if (this.open.has(k)) this.open.delete(k)
        else this.open.add(k)
        this.render()
        return
      }
      const tab = (side.dataset.tab as SideTab) ?? 'diff'
      this.sideTabs.set(side.dataset.ex ?? '', tab)
      const focused = activeIn(side) === side
      this.render()
      if (focused)
        this.root
          .querySelector<HTMLElement>(`[data-act="ex-side"][data-ex="${CSS.escape(side.dataset.ex ?? '')}"][data-tab="${tab}"]`)
          ?.focus()
      return
    }
    const cp = t.closest<HTMLElement>('[data-act="ex-copy"]')
    if (!cp) {
      // an example leads to its line: its place label, or the example itself when no text is being selected
      const sec = this.o.go ? t.closest<HTMLElement>('.lb-ex-i[data-i]') : null
      const sel = typeof getSelection === 'function' ? getSelection() : null
      // a control inside the example (its tabs, a fold) is not a way to its line
      if (!sec || (!t.closest('[data-act="go-ex"]') && ((sel && !sel.isCollapsed) || t.closest('button:not([data-act="go-ex"])')))) return
      const i = Number(sec.dataset.i)
      const r = this.rows[i]
      if (!r) return
      const where = r.item.where
      let index = 0
      for (let k = 0; k < i; k++) if (this.rows[k]!.item.where === where) index++
      this.emit('go', { item: r.item, where, index })
      return
    }
    const r = this.rows.find((x) => x.view.id === cp.dataset.ex)
    if (!r) return
    const sideOf: 'before' | 'after' = cp.dataset.side === 'before' ? 'before' : 'after'
    const item = (sideOf === 'before' ? r.pair?.before : (r.pair?.after ?? r.item)) ?? r.item
    const part = item.parts[0]
    if (!part) return
    this.emit('copy', { item, part, side: sideOf })
    try {
      void navigator.clipboard?.writeText(copyText(r.view, sideOf, this.format)).then(
        () => copied(cp),
        () => undefined,
      )
    } catch {
      /* no clipboard */
    }
  }

  mark(where: string | undefined): HTMLElement | undefined {
    this.marked = where
    let first: HTMLElement | undefined
    for (const sec of this.root.querySelectorAll<HTMLElement>('.lb-ex-i[data-i]')) {
      const on = where !== undefined && this.rows[Number(sec.dataset.i)]?.item.where === where
      sec.classList.toggle('lb-ex-on', on)
      if (on && !first) first = sec
    }
    return first
  }

  setTheme(theme: Theme): void {
    const dark =
      theme === 'dark' || (theme === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches)
    // the panel's colours are the lines' tokens: it carries the lines' root classes and theme
    this.root.classList.add('lb-theme', 'lb-root')
    this.root.setAttribute('data-theme', dark ? 'dark' : 'light')
    if (this.standalone) this.standalone.dataset.theme = dark ? 'dark' : 'light'
  }

  destroy(): void {
    this.seq++
    this.offStyle()
    this.pop.destroy()
    for (const f of this.offCtl) f()
    this.offCtl = []
    this.link?.destroy()
    this.root.removeEventListener('click', this.onClick)
    this.root.removeEventListener('keydown', this.onKey)
    this.cache.destroy()
    this.root.remove()
    this.listeners.clear()
    if (this.standalone) {
      this.standalone.classList.remove('av-root', 'av-examples-root')
      delete this.standalone.dataset.theme
    }
  }
}

/**
 * @internal an examples block and a controller: the block shows the open entry's examples (`show`, deduplicated) and
 * the examples of one response: the one the controller's lines show on their switch (lines that list every response:
 * the one last chosen there, else the first)
 */
export class ExamplesLink {
  private shown: { entry?: string; mode?: Mode } = {}
  private offs: (() => void)[]

  constructor(
    readonly block: ExamplesBlock,
    private ctl: ControllerImpl,
  ) {
    const apply = (r: ControllerImpl['responses']) => {
      if (r && !r.list && r.selected !== undefined) block.setResponse(r.selected)
    }
    block.setPicker(false)
    // the examples the followed lines pick (a oneof member chosen there)
    let offPicks: (() => void) | undefined
    const lines = (view: LinesView | undefined) => {
      offPicks?.()
      offPicks = view?.onExamplePicks((p) => block.pickExamples(p))
      if (view) block.pickExamples(view.examplePicks())
    }
    this.offs = [ctl.on('response', apply), ctl.on('lines', (e) => lines(e.view)), () => offPicks?.()]
    if (ctl.followed) {
      apply(ctl.responses)
      lines(ctl.followed)
    }
  }

  /** show the open entry's examples (again when the document was reloaded: `force`); `entry`: another one */
  show(force = false, entry: string | undefined = this.ctl.loaded ? this.ctl.entry : undefined): void {
    const mode = this.ctl.mode
    if (!force && this.shown.entry === entry && this.shown.mode === mode) return
    // another entry: its first response, until the lines say which one they show
    if (entry !== this.shown.entry) {
      this.block.setResponse(undefined)
      this.block.pickExamples({})
    }
    this.shown = { entry, mode }
    void this.block.show(entry, mode)
  }

  /** a new document: the next show asks again */
  reset(): void {
    this.shown = {}
  }

  destroy(): void {
    for (const f of this.offs) f()
    this.offs = []
  }
}

/**
 * An examples block: an entry's examples from a session, or examples given as data. With a controller it shows the
 * controller's open entry and follows the response its lines show.
 */
export function createExamples(host: HTMLElement, options: ExamplesOptions = {}): ExamplesBlock {
  return new ExamplesPart(host, options)
}
