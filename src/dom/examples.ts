/**
 * The examples block: an entry's examples (request and response bodies, message
 * payloads and headers; generated from the schema where the document has none) with a picker over the places they
 * belong to, and in a comparison both sides' examples paired (added, removed, changed, unchanged). Fed by a session
 * (`show(entry, mode)`) or by data (`setItems`).
 */
import { messageOf } from '../core/errors'
import { activeIn } from '../lines/root'
import {
  copied,
  copyText,
  docsView,
  type ExFormat,
  type ExView,
  exampleBarHtml,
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
import { type ExampleFormat, exampleShown, onStyle, readStyle, type SideTabName, writeStyle } from '../lines/style'
import { pageDiffer, ValueDiffCache, type ValueDiffer } from '../lines/value-diffs'
import type { LinesView } from '../lines/view'
import type { EntryRef } from '../core/types'
import { usageDirection } from '../core/usage-kinds'
import type { EntryUsage, Mode, Session } from '../session/session'
import type { UsageLink } from '../worker/protocol'
import { type Controller, type ControllerImpl, type HistoryHost, implOf } from './controller'
import { HistoryPanel, historyCount } from './history-panel'
import { esc } from './html'
import { badgeOf } from './sidebar-tree'
import { UsagePanel } from './usage-panel'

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
  /** the Links tab beside Examples (default false; `setShowLinks`) */
  showLinks?: boolean
  /** an item's `href` (hash routing: a middle click opens a tab); undefined: none */
  usageHref?: (entry: string) => string | undefined
  /**
   * @internal the History tab (task 007 D-20): the history host (a block on a controller: the controller's); `only`:
   * the block shows History only (a column beside examples kept in the lines); `shown`: told whether the block has
   * something to show with no entry (the Overview's document history, once a page answered); `entry`: the entry the
   * block's items are of when it is not `show`n one (a stacked column); `changed`: History's list or tabs changed (the
   * column measures itself again)
   */
  history?: { host: HistoryHost; only?: boolean; shown?: (on: boolean) => void; entry?: string; changed?: () => void }
}

export interface ExamplesEvents {
  /** a value was copied: the example (its side's item), its first part, and which side (a comparison's Before or a removed example: 'before') */
  copy: { item: ExampleItem; part: ExamplePart; side: 'before' | 'after' }
  /** an example was clicked (option `go`): its place, and which example of that place it is */
  go: { item: ExampleItem; where: string; index: number }
  /** a Links item was chosen: the entry it names (a workspace: its entry key) and its file */
  usage: { entry: string; file?: string; section?: UsageLink }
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
  /** the Links tab, or not */
  setShowLinks(on: boolean): void
  /** the links of an entry, for a block fed with `setItems` (the stack column) */
  showUsage(entry: string, mode?: Mode): Promise<void>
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
  /** the reader's Before | After | Diff, one for every example (kept for the next entry's), the folds opened in a Diff */
  private side: SideTab = 'diff'
  private open = new Set<string>()
  private picker: boolean
  private cache: ValueDiffCache
  /** the named example picked per place (its where: the row's view id) */
  private picked = new Map<string, string>()
  /** the examples a host's lines pick (place → title) */
  private follows: Readonly<Record<string, string>> = {}
  private pop = new SegPop({ theme: () => this.root, pick: (o) => this.pick(o) })
  private offStyle: () => void
  /** the sidebar's content and heading (kept: the tabs keep their focus while the block is drawn again) */
  private xs: HTMLElement
  private hd: HTMLElement
  /** the Links tab (D-15): on, the entry and mode shown, its links (or the failure), the panel and its tabpanel */
  private links: boolean
  private shownEntry: { entry: string | undefined; mode: Mode | undefined } = { entry: undefined, mode: undefined }
  private linked: { entry: string; mode: Mode | undefined } | undefined
  private usage: EntryUsage | undefined
  private usageFailed: string | undefined
  private useq = 0
  private panel: UsagePanel | undefined
  private pane: HTMLElement | undefined
  private tablist: HTMLElement | undefined
  /** the History tab (task 007): its host, its panel and tabpanel (made at first use, kept) */
  private hist: { host: HistoryHost; only: boolean; shown?: (on: boolean) => void; entry?: string; changed?: () => void } | undefined
  private hpanel: HistoryPanel | undefined
  private hpane: HTMLElement | undefined
  /** the tabs and the tab shown at the last draw (`tabs|selected`) */
  private tabsKey = ''
  /** what `shown` was last told */
  private hshown: boolean | undefined
  /**
   * a block of one entry's items (a stacked column) asks for its History list only once its History tab is chosen
   * (many columns at once; the tab shows no count until then), then keeps watching it
   */
  private histAsked = false

  constructor(
    host: HTMLElement,
    private o: ExamplesOptions = {},
  ) {
    this.picker = !(o.oneResponse ?? false)
    this.links = !!o.showLinks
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
    this.xs = document.createElement('div')
    this.xs.className = 'lb-xs'
    this.hd = document.createElement('div')
    this.hd.className = 'lb-ex-h lb-xs-hd'
    this.xs.appendChild(this.hd)
    this.root.appendChild(this.xs)
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('keydown', this.onKey)
    // the page-wide style (JSON | YAML, the tab chosen) changed: drawn again
    const key = () => `${this.shown.format}|${this.shown.toggle}|${readStyle().sideTab ?? ''}`
    let fmt = key()
    this.offStyle = onStyle(() => {
      if (key() === fmt) return
      fmt = key()
      this.render()
    })
    const ctl = o.controller ? implOf(o.controller) : undefined
    if (ctl && !o.session) this.o = { ...o, session: ctl.session }
    const hh = o.history ?? (ctl ? { host: ctl.historyHost } : undefined)
    if (hh) {
      this.hist = {
        host: hh.host,
        only: !!hh.only,
        ...(hh.shown ? { shown: hh.shown } : {}),
        ...(hh.entry !== undefined ? { entry: hh.entry } : {}),
        ...(hh.changed ? { changed: hh.changed } : {}),
      }
      // the provider set or unset, history mode changed, a load (the lists dropped): the tab follows
      this.offCtl.push(hh.host.on(() => this.syncHistory(true)))
    }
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
    // a block of one entry's items (a stacked column): its History list from the start
    if (this.hist?.entry !== undefined) this.syncHistory(false)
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
    this.shownEntry = { entry, mode }
    if (this.links) void this.showUsage(entry, mode)
    this.syncHistory(false)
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

  setShowLinks(on: boolean): void {
    if (on === this.links) return
    this.links = on
    if (on && this.linked) void this.showUsage(this.linked.entry, this.linked.mode)
    else if (on && this.shownEntry.entry) void this.showUsage(this.shownEntry.entry, this.shownEntry.mode)
    this.render()
  }

  /** the entry whose links the tab lists: its direction from its kind at once, its links when the session answers */
  private directionOf(entry: string | undefined, mode: Mode | undefined): 'uses' | 'usedBy' | 'none' {
    const e = entry !== undefined ? this.o.session?.entry(entry, mode) : undefined
    return e ? usageDirection(e.kind) : 'none'
  }

  async showUsage(entry: string | undefined, mode?: Mode): Promise<void> {
    const seq = ++this.useq
    const same = this.linked?.entry === entry && this.linked?.mode === mode
    this.linked = entry !== undefined ? { entry, mode } : undefined
    const s = this.o.session
    if (!same) {
      this.usage = undefined
      this.usageFailed = undefined
    }
    if (!this.links || !s || !s.info || entry === undefined || this.directionOf(entry, mode) === 'none') {
      this.render()
      return
    }
    if (!same) this.render()
    try {
      const u = await s.usage(entry, mode)
      if (seq !== this.useq) return
      this.usage = u
      this.usageFailed = undefined
      this.usagePanel().set(u)
    } catch (e) {
      if (seq !== this.useq) return
      this.usage = undefined
      this.usageFailed = messageOf(e)
      this.usagePanel().fail(this.usageFailed)
    }
    this.render()
  }

  /** the Links panel, in its tabpanel (made at first use, kept) */
  private usagePanel(): UsagePanel {
    if (this.panel) return this.panel
    const pane = (this.pane = document.createElement('div'))
    pane.className = 'av-lk-pane'
    pane.id = `${this.uid}-pl`
    pane.setAttribute('role', 'tabpanel')
    pane.setAttribute('aria-labelledby', `${this.uid}-tl`)
    const block = this
    const panel = (this.panel = new UsagePanel(pane, {
      describe: (entry) => {
        const e = block.o.session?.entry(entry, block.linked?.mode)
        if (!e) return undefined
        const [text, tone, meaning] = badgeOf(e)
        return {
          title: rowTitle(e),
          kind: kindWord(e.kind, meaning),
          badge: { text, tone },
          ...(e.file !== undefined ? { file: e.file } : {}),
        }
      },
      get file() {
        const l = block.linked
        return l ? block.o.session?.entry(l.entry, l.mode)?.file : undefined
      },
      ...(this.o.usageHref ? { href: this.o.usageHref } : {}),
    }))
    panel.on('open', (e) => this.emit('usage', e))
    return panel
  }

  /** the Links tab shows: the option is on and the entry lists links (D-11, D-20) */
  private tabsOn(): boolean {
    return this.links && !!this.linked && this.directionOf(this.linked.entry, this.linked.mode) !== 'none'
  }

  /**
   * the History tab shows (task 007 D-20): a provider is set, and an entry is shown, or (no entry: the Overview) its
   * list answered with a page
   */
  private historyOn(): boolean {
    const h = this.hist
    if (!h || !h.host.provided()) return false
    if (this.entryShown !== undefined) return true
    return this.hpanel?.list?.status === 'ready'
  }

  /** the tabs the heading has: Examples (an entry shown), Links, History */
  private tabList(): SideTabName[] {
    const only = !!this.hist?.only
    const tabs: SideTabName[] = []
    if (!only && (this.entryShown !== undefined || !this.historyOn())) tabs.push('examples')
    if (!only && this.tabsOn()) tabs.push('links')
    if (this.historyOn()) tabs.push('history')
    return tabs
  }

  /** the tab shown: the one chosen page-wide when this block has it, else Examples (or its only tab) */
  private selected(tabs: readonly SideTabName[]): SideTabName {
    const want = readStyle().sideTab ?? 'examples'
    return tabs.includes(want) ? want : tabs.includes('examples') ? 'examples' : (tabs[0] ?? 'examples')
  }

  /** the entry the block shows (`show`), else the one its items are of (a stacked column) */
  private get entryShown(): string | undefined {
    return this.shownEntry.entry ?? this.hist?.entry
  }

  /** the History tab's list follows the open entry (or the Overview); `refresh`: watched again (the lists dropped) */
  private syncHistory(refresh: boolean): void {
    const h = this.hist
    // no provider and never had one: nothing to sync, nothing to draw
    if (!h || (!h.host.provided() && !this.hpanel)) return
    if (!h.host.provided()) {
      this.hpanel?.show(undefined)
    } else {
      const panel = this.historyPanel()
      if (h.entry !== undefined && !this.histAsked && this.selected(this.tabList()) !== 'history') return this.historyChanged()
      this.histAsked = true
      const target = this.o.session?.info ? h.host.target() : undefined
      panel.show(target)
      if (refresh) panel.refresh()
    }
    this.historyChanged()
  }

  /**
   * History's list or state changed: the History panel draws itself; the block draws again only when its tabs or the
   * tab shown changed, else the heading alone (the count), so the Examples or Links content (its focus, an open
   * dropdown) is left as it is
   */
  private historyChanged(): void {
    const list = this.tabList()
    const sel = this.selected(list)
    if (`${list.join(',')}|${sel}` !== this.tabsKey) this.render()
    else this.drawHead(list, sel)
    this.tellShown()
    this.hist?.changed?.()
  }

  /** the host told whether the block has History to show with no entry */
  private tellShown(): void {
    const h = this.hist
    if (!h?.shown) return
    const on = this.entryShown === undefined && this.historyOn()
    if (on === this.hshown) return
    this.hshown = on
    h.shown(on)
  }

  /** the History panel, in its tabpanel (made at first use, kept) */
  private historyPanel(): HistoryPanel {
    if (this.hpanel) return this.hpanel
    const pane = (this.hpane = document.createElement('div'))
    pane.className = 'av-hs-pane'
    pane.id = `${this.uid}-ph`
    const block = this
    const host = this.hist!.host
    const panel = (this.hpanel = new HistoryPanel(pane, {
      host,
      describe: (t) => {
        if (t.kind === 'overview') {
          const s = block.o.session
          const f = t.file !== undefined ? s?.info?.files?.find((x) => x.id === t.file) : undefined
          return { title: f?.title ?? s?.outline(block.shownEntry.mode)?.title ?? 'Document' }
        }
        const entry = block.entryShown
        const e = entry !== undefined ? block.o.session?.entry(entry, block.shownEntry.mode) : undefined
        if (!e) return t.entry ? { title: t.entry.title } : undefined
        const [text, tone] = badgeOf(e)
        return { title: rowTitle(e), badge: { text, tone } }
      },
      comparison: () => !!block.o.session?.info?.summary,
    }))
    panel.on('open', (r) => void host.open(r))
    // the count on the tab, the tab itself on the Overview
    panel.on('change', () => this.historyChanged())
    return panel
  }

  /**
   * the heading: a title (one tab or none), or the tabs (made once, kept while the same tabs show: a click or a key
   * keeps their focus); nothing else (JSON | YAML is on the Examples content's control row)
   */
  private drawHead(tabs: readonly SideTabName[], sel: SideTabName): void {
    const hd = this.hd
    const count = (n: string | undefined, extra = '') => (n === undefined ? '' : ` <span class="av-lk-n${extra}">${n}</span>`)
    const histCount = count(historyCount(this.hpanel?.list))
    if (tabs.length < 2) {
      const html = tabs[0] === 'history' ? `<span>History</span>${histCount}` : `<span>${esc(this.o.title ?? 'Examples')}</span>`
      if (hd.innerHTML !== html) hd.innerHTML = html
      return
    }
    const u = this.uid
    const ids: Record<SideTabName, [string, string, string]> = {
      examples: ['tx', 'px', 'Examples'],
      links: ['tl', 'pl', 'Links'],
      history: ['th', 'ph', 'History'],
    }
    let tl = this.tablist
    if (!tl) {
      tl = this.tablist = document.createElement('div')
      tl.className = 'lb-xseg av-lk-tabs'
      tl.setAttribute('role', 'tablist')
      tl.setAttribute('aria-label', 'Sidebar view')
    }
    const have = [...tl.children].map((b) => (b as HTMLElement).dataset.tab).join(',')
    if (have !== tabs.join(','))
      tl.innerHTML = tabs
        .map(
          (t) =>
            `<button type="button" role="tab" class="lb-xsg" id="${u}-${ids[t][0]}" aria-controls="${u}-${ids[t][1]}" data-act="lk-tab" data-tab="${t}">${ids[t][2]}</button>`,
        )
        .join('')
    if (tl.parentElement !== hd) {
      hd.textContent = ''
      hd.appendChild(tl)
    }
    while (tl.nextSibling) tl.nextSibling.remove()
    for (const b of tl.children as HTMLCollectionOf<HTMLElement>) {
      const on = b.dataset.tab === sel
      b.setAttribute('aria-selected', String(on))
      b.tabIndex = on ? 0 : -1
      let html = ids[b.dataset.tab as SideTabName][2]
      if (b.dataset.tab === 'links') {
        // the count (D-07): the links without the removed ones, once known
        const u2 = this.usage
        const n = u2 && this.panel ? this.panel.count : undefined
        html += count(n === undefined ? undefined : String(n), u2 && (u2.added || u2.removed) ? ' av-lk-nc' : '')
      } else if (b.dataset.tab === 'history') html += histCount
      if (b.innerHTML !== html) b.innerHTML = html
    }
  }

  setOneResponse(one: boolean): void {
    this.showEvery(!one)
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

  /**
   * the heading and what the selected tab shows (the Links tab: the panel, the examples left as they are until shown;
   * the History panel kept in place, hidden unless chosen: its rows keep their focus)
   */
  private render() {
    this.pop.close()
    const list = this.tabList()
    const sel = this.selected(list)
    this.tabsKey = `${list.join(',')}|${sel}`
    const tabs = list.length > 1
    if (list.includes('history')) this.historyPanel()
    const hp = list.includes('history') ? this.hpane : undefined
    if (hp) {
      hp.hidden = sel !== 'history'
      if (tabs) {
        hp.setAttribute('role', 'tabpanel')
        hp.setAttribute('aria-labelledby', `${this.uid}-th`)
      } else {
        hp.removeAttribute('role')
        hp.removeAttribute('aria-labelledby')
      }
    }
    // the History pane last in the sidebar (never moved while it is in place), or out
    const placeHist = () => {
      if (hp && hp.parentElement !== this.xs) this.xs.appendChild(hp)
      else if (!hp && this.hpane?.parentElement) this.hpane.remove()
    }
    if (sel === 'history') {
      this.drawHead(list, sel)
      this.clearBody(hp)
      placeHist()
      // a stacked column's list, asked for once its tab is chosen
      if (this.hist?.entry !== undefined && !this.histAsked) queueMicrotask(() => this.syncHistory(false))
      return
    }
    if (tabs && sel === 'links') {
      this.drawHead(list, sel)
      this.usagePanel()
      const pane = this.pane!
      if (pane.parentElement !== this.xs) {
        this.clearBody(hp)
        this.xs.insertBefore(pane, hp && hp.parentElement === this.xs ? hp : null)
      } else this.clearBody(hp, pane)
      placeHist()
      return
    }
    const body = (html: string) => {
      this.drawHead(list, sel)
      this.clearBody(hp)
      placeHist()
      const at = hp && hp.parentElement === this.xs ? hp : undefined
      const h = tabs ? `<div class="av-lk-xp" role="tabpanel" id="${this.uid}-px" aria-labelledby="${this.uid}-tx">${html}</div>` : html
      if (at) at.insertAdjacentHTML('beforebegin', h)
      else this.xs.insertAdjacentHTML('beforeend', h)
    }
    if (!this.rows.length) {
      body(`<p class="lb-ex-none lb-xs-none">${esc(this.empty)}</p>`)
      return
    }
    // one response (the lines' or the host's), or every response's (picker)
    const shown = this.picker ? undefined : shownResponse(responseChoices(this.rows.map((r) => r.item)), this.wanted)
    const lb = this.o.placeLabel
    // JSON | YAML and Before | After | Diff once, on the control row: not on each item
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
      const base = lb && r.item.where ? lb(r.item.where) : exampleTitle(r.item)
      // a name that repeats the title (a schema's generated `Example`) is not said twice
      const t = base + (name && name !== base ? ` · ${name}` : '')
      const on = this.marked !== undefined && r.item.where === this.marked ? ' lb-ex-on' : ''
      items += sidebarItemHtml(r.view, t, this.side, d, this.uid, {
        shared: true,
        cls: ` lb-ex-i${r.pair ? ` lb-ex-${r.pair.status}` : ''}${on}`,
        attrs: ` data-i="${i}"`,
        go: !!this.o.go,
        ...(rows.length > 1 ? { picker: { xs: rows.map((x) => x.view), where } } : {}),
      })
    }
    this.root.classList.toggle('lb-ex-diff', this.diff)
    body(exampleBarHtml(views, this.shown.format, this.shown.toggle, this.diff ? this.side : undefined) + none + items)
  }

  /** everything under the heading taken out but `keep` (the Links and History panels kept for later) */
  private clearBody(...keep: (HTMLElement | undefined)[]): void {
    for (const el of [...this.xs.children]) if (el !== this.hd && !keep.includes(el as HTMLElement)) el.remove()
  }

  /** a tab chosen: kept page-wide (D-16), every block follows */
  private pickTab(tab: SideTabName): void {
    if ((readStyle().sideTab ?? 'examples') !== tab) writeStyle({ sideTab: tab })
    this.render()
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
    if (focused) this.root.querySelector<HTMLElement>(`.lb-xbar [data-act="ex-fmt"][data-fmt="${f}"]`)?.focus({ preventScroll: true })
  }

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    // the named examples' dropdown: Enter, Space or ↓ open its list, Escape closes it
    if (t.dataset?.act === 'pop' && t.closest('.lb-xpick')) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault()
        this.pop.toggle(t)
      } else if (e.key === 'Escape' && this.pop.button) {
        // consumed: a sheet around the block stays open (api-viewer-next#008)
        e.preventDefault()
        this.pop.close(true)
      }
      return
    }
    const radio = t.getAttribute?.('role') === 'radio' && !!t.closest('.lb-xfmt, .lb-xside')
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
    const tab = t.closest<HTMLElement>('[data-act="lk-tab"]')
    if (tab && this.root.contains(tab)) {
      this.pickTab(tab.dataset.tab === 'links' ? 'links' : tab.dataset.tab === 'history' ? 'history' : 'examples')
      return
    }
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
      if (tab === this.side) return
      this.side = tab
      const focused = activeIn(side) === side
      this.render()
      if (focused) this.root.querySelector<HTMLElement>(`.lb-xbar [data-act="ex-side"][data-tab="${tab}"]`)?.focus()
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
    this.useq++
    this.panel?.destroy()
    this.hpanel?.destroy()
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

/** a Links row's name: the entry's title; an operation without a summary its method and path (`GET /prices`) */
function rowTitle(e: EntryRef): string {
  if ((e.kind === 'operation' || e.kind === 'webhook') && e.title === e.subtitle && e.badge?.text)
    return `${e.badge.text.toUpperCase()} ${e.title}`
  return e.title
}

/** the word a Links row's label names an entry's kind with (`schema Order`, `operation GET /a`) */
function kindWord(kind: string, meaning: string): string {
  if (usageDirection(kind) === 'uses') return 'operation'
  if (kind === 'schema') return 'schema'
  if (kind === 'message' || kind === 'messages') return 'message'
  return meaning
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
    block.setOneResponse(true)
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
