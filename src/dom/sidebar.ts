/**
 * The navigation sidebar: a document's outline as a folder tree. On top a search field and, beside it, in a comparison a
 * filter button that opens the change filters and a "⋯" button that opens the view options menu (the grouping: Tags,
 * Paths or Flat; AsyncAPI Kinds, Channels or Flat; the other formats their own grouping or Flat); then the tree as a virtual list on the component's own scroller: its first row
 * the overview (in a comparison with the document's own change), then
 * the folders and entries. Fed by a session; mountable on its own (`createSidebar`) or as the main shell's outline (same DOM:
 * `aside.av-outline`).
 */
import { activeIn, inPath } from '../lines/root'
import { ClickGuard } from '../lines/click-guard'
import { HeightIndex } from '../core/heights'
import { DIFF_LABEL, DIFF_TYPES } from '../core/diff-types'
import type { DiffType, EntryRef, Outline } from '../core/types'
import { type DocHit, type DocSearch, type Mode, type SearchQuery, type Session } from '../session/session'
import { SEARCH_TABS, type SearchField, type SearchTab, tabHas } from '../core/search'
import { type Controller, type ControllerImpl, implOf } from './controller'
import { esc } from './html'
import {
  buildTree,
  buildWorkspaceTree,
  defaultOpen,
  DEFAULT_FILTER,
  filterActive,
  filterNarrows,
  type Filtered,
  filterTree,
  type FNode,
  flatLeaves,
  flatten,
  foldersOf,
  type Leaf,
  type Row,
  type SidebarFilter,
  type SidebarStatus,
  type SidebarTree,
  topOf,
} from './sidebar-tree'
import { distinctOf } from './viewer/filters'
import { fileShown, fileVersion } from '../core/files'
import { VirtualList } from './virtual-list'
import { cssPx, watchMedia } from './adaptive'

type Theme = 'light' | 'dark' | 'system'
export type { SidebarFilter, SidebarStatus }

export interface SidebarOptions {
  /** the session listed (not needed with a controller: its session) */
  session?: Session
  /**
   * a controller the sidebar works with (`createController`): its mode is the controller's, its selection the open
   * entry, a pick opens it, and its severity filter is the controller's change-type filters (none checked: every type)
   */
  controller?: Controller
  /** the document listed (default: the session's default mode, again on every reload) */
  mode?: Mode
  /**
   * OpenAPI 'path' (default), 'tag' or 'flat'; AsyncAPI 'channel' (default), 'kind' or 'flat'; GraphQL 'kind' (default) or
   * 'flat'; Protobuf 'service' (default) or 'flat'. 'flat': no folders, one list (a workspace: one per file), the kinds of
   * entry in turn, each sorted (endpoints by path then method, the rest by title). JSON Schema has one grouping. A section
   * of one kind alone (only messages, only schemas) has no folder around it.
   */
  grouping?: string
  /** a comparison's change filters (default: changed only, every status and change type) */
  filter?: Partial<SidebarFilter>
  /**
   * list schemas and types too, or only what a client calls — operations, rpcs, root fields, files (unset = the format's default: off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf). A JSON
   * Schema's definitions are its entries: always listed. The reader switches it with "Show schemas" ("Show messages"
   * for Protobuf) in the view options.
   */
  showSchemas?: boolean | undefined
  /** the selected entry (undefined: the overview, the tree's first row) */
  selected?: string
  /** standalone only: the theme of its own root */
  theme?: Theme
  /**
   * the search looks in the entries' names only (default false: typing two characters or more also searches every
   * entry's types, descriptions, values and examples in the worker, and lists the matches under their entries and files)
   */
  namesOnly?: boolean
}

/** the sidebar's search, grouping and change filters, as the `filter` event gives them */
export interface SidebarFilterState extends SidebarFilter {
  query: string
  grouping: string
  /** schemas and types listed ("Show schemas" on) */
  showSchemas: boolean
}

export interface SidebarEvents {
  /**
   * an entry was picked (click, Enter, Space); `entry` undefined: the overview row (`ref` is then the
   * document's own entry when the format has one: OpenAPI and AsyncAPI `document`, GraphQL `schema`, JSON Schema `root`,
   * a Protobuf document's first file). A workspace: `entry` an entry key, `file` its file; a file's row picks the file's
   * overview: `entry` undefined, `file` the file (`ref` its document entry, when its format has one).
   */
  select: { entry: string | undefined; ref: EntryRef | undefined; file?: string }
  /** the reader changed the search, the grouping, "Show schemas" or the change filters */
  filter: SidebarFilterState
  /** a match of the content search was picked: its entry opens at the match (a controller does it; a host otherwise) */
  hit: { hit: DocHit; query: SearchQuery }
}

export interface Sidebar {
  readonly root: HTMLElement
  /** the grouping in use ('tag', 'path', 'kind', 'channel', 'service', 'flat', or the outline's own for JSON Schema) */
  readonly grouping: string
  /** the change filters in use (a copy) */
  readonly filter: SidebarFilter
  /**
   * mark an entry as selected and open its folders (undefined: the overview; a workspace: `file` alone, that file's
   * overview)
   */
  select(entry: string | undefined, file?: string): void
  setMode(mode: Mode): void
  setGrouping(grouping: string): void
  /** set some of the change filters (the others stay); no `filter` event */
  setFilter(filter: Partial<SidebarFilter>): void
  /** schemas and types listed, or left out (see `showSchemas`) */
  setShowSchemas(show: boolean): void
  setTheme(theme: Theme): void
  focusSearch(select?: boolean): void
  /** draw again from the session (its outline, the summary) */
  refresh(): void
  on<E extends keyof SidebarEvents>(event: E, cb: (e: SidebarEvents[E]) => void): () => void
  destroy(): void
}

/** what the rail's button and rows call (api-viewer-next#008 D-17) */
export interface RailHooks {
  /** the button: fold or expand the column */
  toggle(): void
  /** a row activated while folded: expand the column */
  expand(): void
}

/** row height, px, without the token `--av-tree-row-h` (D-19) */
const ROW_H = 26
const STATUS_LABEL: Record<string, string> = { added: 'Added', removed: 'Removed', changed: 'Changed' }
/** a content match's kind of text, as its row names it */
const FIELD_LABEL: Record<DocHit['field'], string> = {
  name: 'name',
  type: 'type',
  description: 'desc',
  value: 'value',
  example: 'example',
  extension: 'ext',
  other: 'other',
}
const TAB_LABEL: Record<SearchTab, string> = { all: 'All', title: 'Title', schema: 'Schema', annotation: 'Annotation' }
/** what an empty tab says */
const TAB_EMPTY: Record<SearchTab, string> = {
  all: 'Nothing matches',
  title: 'No title matches',
  schema: 'No schema matches',
  annotation: 'No annotation matches',
}

const ICON = {
  railClose:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  railOpen:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  chevron:
    '<svg class="av-sb-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  search:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  filter:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8.5V19l-4 2v-7.5z"/></svg>',
  clear:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  more: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>',
  overview:
    '<svg class="av-sb-oi" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
  check:
    '<svg class="av-sb-ck" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  folder:
    '<svg class="av-sb-fi" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/></svg>',
  folderOpen:
    '<svg class="av-sb-fi" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M3 18.5V6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h7.8A1.5 1.5 0 0 1 20 8.7V10"/><path d="M3 18.5l2.6-7.4A1.5 1.5 0 0 1 7 10h14l-2.8 8.9a1.5 1.5 0 0 1-1.4 1.1H4.5A1.5 1.5 0 0 1 3 18.5z"/></svg>',
  file: '<svg class="av-sb-fi av-sb-file-i" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3h7.5l4.5 4.5v12a1.5 1.5 0 0 1-1.5 1.5h-10.5a1.5 1.5 0 0 1-1.5-1.5v-15a1.5 1.5 0 0 1 1.5-1.5z"/><path d="M13.5 3v5h5"/></svg>',
  failed:
    '<svg class="av-sb-err" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
}

const HTML = `<div class="av-sb-head">
          <div class="av-sb-bar"><div class="av-sb-search">${ICON.search}<input class="av-search" type="text" spellcheck="false" autocomplete="off" aria-label="Search entries" placeholder="Search"><button type="button" class="av-sb-clear" aria-label="Clear search" title="Clear search (Esc)" hidden>${ICON.clear}</button></div><button type="button" class="av-sb-btn av-sb-filter" aria-haspopup="dialog" aria-expanded="false" aria-label="Filter changes" title="Filter changes" hidden>${ICON.filter}</button><button type="button" class="av-sb-btn av-sb-more" aria-haspopup="menu" aria-expanded="false" aria-label="View options" title="View options" hidden>${ICON.more}</button></div>
          <div class="av-sb-pop" role="dialog" aria-label="Filter changes" hidden></div>
          <div class="av-sb-menu" role="menu" aria-label="View options" hidden></div>
        </div>
        <div class="av-outline-scroll"></div>
        <div class="av-sb-empty" hidden></div>`

let uid = 0

/** the change mark of the document level (its entries): the mark of the one changed most severely */
function docsMarkHtml(docs: readonly Leaf[], severities: readonly DiffType[]): string {
  const rank = (l: Leaf) =>
    l.status === 'unchanged' ? 99 : l.status !== 'changed' ? -1 : DIFF_TYPES.indexOf(topOf(l, severities) ?? 'unclassified')
  const l = [...docs].sort((a, b) => rank(a) - rank(b))[0]
  return l ? markHtml(l, severities) : ''
}

/** the one change mark of an entry: a severity dot (changed), an outlined ADDED / REMOVED badge */
function markHtml(l: Leaf, severities: readonly DiffType[]): string {
  if (l.status === 'added' || l.status === 'removed') return `<span class="av-sb-st av-sb-${l.status}">${STATUS_LABEL[l.status]}</span>`
  if (l.status === 'changed') {
    const t = topOf(l, severities) ?? 'unclassified'
    return `<span class="av-dot av-sb-dot av-t-${t}" title="${DIFF_LABEL[t]}"></span>`
  }
  return ''
}

/**
 * The sidebar as a part (the main shell drives it: `renderHead` and `build` in its own order, no session listener)
 * or standalone (`createSidebar`: it follows the session itself).
 */
export class SidebarPart implements Sidebar {
  readonly root: HTMLElement
  private session: Session
  private mode: Mode | undefined
  private fixedMode: boolean
  private hideSchemas: boolean | undefined
  /** schemas hidden as set (the option, `setShowSchemas`, the reader's "Show schemas"); undefined: as the format says */
  get schemasSetting(): boolean | undefined {
    return this.hideSchemas
  }
  private query = ''
  private flt: SidebarFilter
  private group: string
  private open = new Map<string, boolean>()
  private selected: string | undefined
  /** a workspace: the file whose overview is shown (no entry selected) */
  private selectedFile: string | undefined
  /** an entry to reveal at the next build (its folders opened, scrolled into view) */
  private toReveal: string | undefined
  /** the overview row to reveal at the next build (the overview was selected) */
  private revealOverview = false
  /** the row of a file to reveal at the next build (its overview was selected) */
  private revealFile: string | undefined
  private tree: SidebarTree | undefined
  private treeKey: unknown[] = []
  private filtered: Filtered = { roots: [], loose: [] }
  private filteredKey = ''
  private rows: Row[] = []
  /** the keyboard cursor (a row index) */
  private cur = -1
  private heights = new HeightIndex()
  private list: VirtualList
  private vp: HTMLElement
  private listeners = new Map<string, Set<(e: any) => void>>()
  private off: (() => void)[] = []
  /** a row's height, px: the token on the root (44 px on a coarse pointer), read at each build */
  private rowH = ROW_H
  private searchEl: HTMLInputElement
  /** the search field's clear button (shown while it has text) */
  private clearBtn: HTMLButtonElement
  private moreBtn: HTMLButtonElement
  private menuEl: HTMLElement
  private filterBtn: HTMLButtonElement
  private popEl: HTMLElement
  private emptyEl: HTMLElement
  private standalone: HTMLElement | undefined
  private uid = `av-sb-${++uid}`
  /** the content search: on, its matches by entry, the query and mode they are for, the search in flight */
  private content: boolean
  private hits = new Map<string, DocHit[]>()
  private hitsFor = ''
  /** the query and mode of the search in flight (or waiting for its debounce) */
  private searchFor = ''
  private found: Set<string> | undefined
  private searching: DocSearch | undefined
  private searchTimer: ReturnType<typeof setTimeout> | undefined
  /** the content search's status line under the field (made the first time it says something) */
  private statusEl: HTMLElement | undefined
  private hitTotal = 0
  /** the search's tab: every match, the entries' names, the structure, the annotations */
  private tab: SearchTab = 'all'
  /** the content matches per kind of text, and the hits left out per entry (the search's limits) */
  private byField: Partial<Record<SearchField, number>> = {}
  private more = new Map<string, Partial<Record<SearchField, number>>>()
  /** the entries whose names match the search (the Title tab's count), for the query and tree it was counted on */
  private titleCount = 0
  private titleKey: unknown[] = []
  /** the search's tabs (made the first time a query is typed), and those shown (a tab without matches is not) */
  private tabsEl: HTMLElement | undefined
  private tabsShown: SearchTab[] = ['all']
  /** the row of the content match opened last (Enter / Shift + Enter step from it; not marked: its entry is selected) */
  private hitAt = -1
  /** a search's flat list: its entries come from several files (each row then names its file) */
  private manyFiles = false
  /** the sidebar is an overlay (a drawer below 900 px, api-viewer-next#008): Escape without a query passes on */
  private overlay = false
  /** the rail (900-1199 px, D-17): its button once offered, and whether the column is folded */
  private rail: { on: boolean; btn: HTMLButtonElement; hooks: RailHooks } | undefined

  constructor(host: HTMLElement, o: SidebarOptions, managed = false) {
    const ctl = o.controller ? implOf(o.controller) : undefined
    const session = o.session ?? ctl?.session
    if (!session) throw new Error('createSidebar: a session or a controller is needed')
    this.session = session
    this.mode = o.mode
    this.fixedMode = !!o.mode
    this.hideSchemas = o.showSchemas === undefined ? undefined : !o.showSchemas
    this.group = o.grouping ?? ''
    this.flt = {
      changedOnly: o.filter?.changedOnly ?? true,
      statuses: [...(o.filter?.statuses ?? [])],
      severities: [...(o.filter?.severities ?? [])],
    }
    this.selected = o.selected
    this.toReveal = o.selected
    this.content = !o.namesOnly
    this.root = document.createElement('aside')
    this.root.className = 'av-outline'
    this.root.innerHTML = HTML
    // alone on a page: the host is a root of its own (tokens, theme)
    if (!managed && !host.closest('.av-root')) {
      this.standalone = host
      host.classList.add('av-root', 'av-sidebar-root')
      this.setTheme(o.theme ?? 'system')
    }
    host.prepend(this.root)
    const $ = <T extends HTMLElement>(sel: string) => this.root.querySelector(sel) as T
    this.searchEl = $<HTMLInputElement>('.av-search')
    this.clearBtn = $<HTMLButtonElement>('.av-sb-clear')
    this.moreBtn = $<HTMLButtonElement>('.av-sb-more')
    this.menuEl = $('.av-sb-menu')
    this.menuEl.id = `${this.uid}-menu`
    this.moreBtn.setAttribute('aria-controls', this.menuEl.id)
    this.filterBtn = $<HTMLButtonElement>('.av-sb-filter')
    this.popEl = $('.av-sb-pop')
    this.popEl.id = `${this.uid}-pop`
    this.filterBtn.setAttribute('aria-controls', this.popEl.id)
    this.emptyEl = $('.av-sb-empty')
    const scroller = $('.av-outline-scroll')
    this.list = new VirtualList({
      host: scroller,
      label: 'Entries',
      barOnHover: true,
      keys: false,
      heights: () => this.heights,
      count: () => this.rows.length,
      keyOf: (i) => this.rows[i]!.key,
      render: (el, i) => this.renderRow(el, i),
      overscanPx: 8 * ROW_H,
    })
    this.vp = this.list.sc.viewport
    this.vp.setAttribute('role', 'tree')
    // renamed for the tabs' aria-controls: the list's scrollbar, which names the viewport, follows
    const was = this.vp.id
    this.vp.id = `${this.uid}-tree`
    for (const el of this.list.sc.root.querySelectorAll(`[aria-controls="${was}"]`)) el.setAttribute('aria-controls', this.vp.id)
    this.wire()
    // another pointer: the rows' height from the tokens it brings (D-19)
    this.off.push(watchMedia('(pointer: coarse)', () => this.build()).off)
    if (!managed && ctl) {
      // connected: the controller's state, the reader's picks and filters go to it
      const sync = () => {
        syncSidebar(this, ctl)
        this.refresh()
      }
      this.off.push(
        wireSidebar(this, ctl),
        ctl.on('load', () => {
          this.reset()
          this.group = o.grouping ?? ''
          sync()
        }),
        ctl.on('navigate', sync),
        ctl.on('filters', sync),
        ctl.on('unload', () => this.refresh()),
        this.session.on('loading', () => this.refresh()),
      )
      if (ctl.loaded) syncSidebar(this, ctl)
      this.refresh()
    } else if (!managed) {
      this.off.push(
        this.session.on('ready', () => {
          if (!this.fixedMode) this.mode = undefined
          this.group = o.grouping ?? ''
          this.open.clear()
          this.cur = -1
          this.refresh()
        }),
        this.session.on('loading', () => this.refresh()),
        this.session.on('destroy', () => this.refresh()),
      )
      this.refresh()
    }
  }

  // ---------------------------------------------------------------------------------------------- state

  get grouping(): string {
    return this.tree?.grouping ?? this.group
  }

  /** @internal schemas and types are left out of the tree drawn (some, in a workspace of several formats) */
  get schemasHidden(): boolean {
    return !!this.currentTree()?.schemasHidden
  }

  get filter(): SidebarFilter {
    return { changedOnly: this.flt.changedOnly, statuses: [...this.flt.statuses], severities: [...this.flt.severities] }
  }

  private get currentMode(): Mode {
    return this.mode ?? this.session.defaultMode()
  }

  private outline(): Outline | undefined {
    return this.session.outline(this.currentMode)
  }

  /** a workspace of several files: its files (each a folder at the top of the tree) */
  private files() {
    const f = this.session.info?.files
    return f && f.length > 1 ? f : undefined
  }

  private diffUi(): boolean {
    return this.currentMode === 'diff' && !!this.session.info?.summary
  }

  private emit<E extends keyof SidebarEvents>(e: E, v: SidebarEvents[E]) {
    for (const cb of [...(this.listeners.get(e) ?? [])]) cb(v)
  }

  private emitFilter() {
    this.emit('filter', {
      query: this.query,
      grouping: this.grouping,
      showSchemas: !this.schemasHidden,
      ...this.filter,
    })
  }

  // ---------------------------------------------------------------------------------------------- events

  private wire() {
    // the view options: a menu button beside the search field (the grouping; later more view options)
    this.moreBtn.addEventListener('click', () => (this.menuEl.hidden ? this.openMenu() : this.closeMenu(true)))
    this.moreBtn.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return
      ev.preventDefault()
      this.openMenu(ev.key === 'ArrowUp' ? 'last' : 'checked')
    })
    this.menuEl.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-g]')
      if (b) this.chooseGrouping(b.dataset.g!)
      else if ((ev.target as HTMLElement).closest('[data-schemas]')) this.toggleSchemas()
    })
    this.menuEl.addEventListener('keydown', (ev) => this.onMenuKey(ev))
    // a click on the field's frame or icon goes to the input
    this.root.querySelector('.av-sb-search')!.addEventListener('mousedown', (ev) => {
      const t = ev.target as Element
      if (t === this.searchEl) return
      ev.preventDefault()
      this.searchEl.focus()
    })
    // the clear button: the query and its results gone, the tree back, the focus in the field
    this.clearBtn.addEventListener('click', () => {
      this.setQuery('')
      this.focusSearch()
    })
    this.clearBtn.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      this.setQuery('')
      this.focusSearch()
    })
    this.searchEl.addEventListener('input', () => {
      this.query = this.searchEl.value
      this.syncClear()
      if (!this.query.trim()) this.toReveal = this.selected
      this.cur = -1
      this.build()
      this.list.sc.scrollTo(0)
      this.emitFilter()
      this.searchContent()
    })
    this.searchEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        // a drawer: an empty field passes Escape on (the drawer closes), the field keeps the focus until then
        if (this.overlay && !this.query) return
        ev.preventDefault()
        ev.stopPropagation()
        if (this.query) this.setQuery('')
        else this.searchEl.blur()
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault()
        if (!this.rows.length) return
        this.vp.focus()
        this.moveTo(this.cur >= 0 ? this.cur : 0)
      } else if (ev.key === 'Enter') {
        ev.preventDefault()
        // matches in the content: Enter the next one (Shift: the previous), its entry opened at it
        if (this.rows.some((r) => r.k === 'hit') || (this.tab === 'title' && this.query.trim())) return this.stepHit(ev.shiftKey ? -1 : 1)
        const first = this.rows.findIndex((r) => r.k === 'leaf')
        if (first >= 0) {
          this.cur = first
          this.activate(first)
        }
      }
    })
    // the tree: a click picks, the keys move the cursor (the scroller's own keys are off)
    const guard = new ClickGuard(this.vp)
    this.vp.addEventListener('click', (ev) => {
      // selecting text over a row picks nothing and opens or closes no folder
      if (!guard.allow(ev)) return
      const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-i]')
      if (!el || !this.vp.contains(el)) return
      this.cur = Number(el.dataset.i)
      this.markCur()
      this.activate(this.cur, !!(ev.target as HTMLElement).closest('.av-sb-chev'))
    })
    this.vp.addEventListener('keydown', (ev) => this.onTreeKey(ev))
    // no redraw on focus: a click focuses the tree between mousedown and click, and must find its row in place
    this.vp.addEventListener('focus', () => {
      if (this.cur < 0 && this.rows.length) {
        const sel = this.overviewSelected()
          ? this.rows.findIndex((r) => r.k === 'overview')
          : this.rows.findIndex((r) => r.k === 'leaf' && r.l.id === this.selected)
        this.cur = sel >= 0 ? sel : 0
      }
      this.markCur()
    })
    this.vp.addEventListener('blur', () => this.markCur())
    // `/` from anywhere in the sidebar (the main viewer listens on its whole root)
    this.root.addEventListener('keydown', (ev) => {
      if (ev.key === '/' && !ev.defaultPrevented && !(ev.target as HTMLElement).matches('input, textarea, select')) {
        ev.preventDefault()
        this.focusSearch()
      }
    })
    // the change filters
    this.filterBtn.addEventListener('click', () => (this.popEl.hidden ? this.openPop() : this.closePop(true)))
    this.popEl.addEventListener('change', (ev) => {
      const t = ev.target as HTMLInputElement
      const f = this.flt
      if (t.name === 'only') f.changedOnly = t.checked
      else if (t.name === 'status') f.statuses = toggled(f.statuses, t.value as 'added', t.checked, ['added', 'removed', 'changed'])
      else if (t.name === 'severity') f.severities = toggled(f.severities, t.value as DiffType, t.checked, DIFF_TYPES)
      this.afterFilter()
    })
    this.popEl.addEventListener('click', (ev) => {
      if (!(ev.target as HTMLElement).closest('.av-sb-reset')) return
      this.flt = { ...DEFAULT_FILTER, statuses: [], severities: [] }
      this.afterFilter()
      this.popEl.querySelector<HTMLElement>('input')?.focus()
    })
    this.popEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        this.closePop(true)
      } else if (ev.key === 'Tab') {
        // the focus stays in the dialog while it is open
        const items = [...this.popEl.querySelectorAll<HTMLElement>('input, button:not(:disabled)')]
        const i = items.indexOf(activeIn(this.popEl) as HTMLElement)
        if (ev.shiftKey && i <= 0) {
          ev.preventDefault()
          items.at(-1)?.focus()
        } else if (!ev.shiftKey && i === items.length - 1) {
          ev.preventDefault()
          items[0]?.focus()
        }
      }
    })
  }

  private onOutside = (ev: Event) => {
    // the event's path, not its target: inside a shadow root the target is retargeted to the host
    if (!inPath(ev, this.popEl, this.filterBtn)) this.closePop(false)
  }

  private openPop() {
    this.closeMenu(false)
    this.popEl.hidden = false
    this.filterBtn.setAttribute('aria-expanded', 'true')
    this.drawPop()
    document.addEventListener('mousedown', this.onOutside, true)
    this.popEl.querySelector<HTMLElement>('input')?.focus()
  }

  private closePop(focusButton: boolean) {
    if (this.popEl.hidden) return
    this.popEl.hidden = true
    this.filterBtn.setAttribute('aria-expanded', 'false')
    document.removeEventListener('mousedown', this.onOutside, true)
    if (focusButton) this.filterBtn.focus()
  }

  // ---------------------------------------------------------------------------------------------- the view options menu

  private menuItems(): HTMLElement[] {
    return [...this.menuEl.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
  }

  private onMenuOutside = (ev: Event) => {
    if (!inPath(ev, this.menuEl, this.moreBtn)) this.closeMenu(false)
  }

  /** open the menu, the focus on its checked item (or its first, or its last) */
  private openMenu(at: 'checked' | 'first' | 'last' = 'checked') {
    this.closePop(false)
    this.menuEl.hidden = false
    this.moreBtn.setAttribute('aria-expanded', 'true')
    this.drawMenu()
    document.addEventListener('mousedown', this.onMenuOutside, true)
    const items = this.menuItems()
    const el =
      at === 'last' ? items.at(-1) : at === 'first' ? items[0] : (items.find((x) => x.getAttribute('aria-checked') === 'true') ?? items[0])
    el?.focus()
  }

  private closeMenu(focusButton: boolean) {
    if (this.menuEl.hidden) return
    this.menuEl.hidden = true
    // drawn again when it opens (its checked item is the grouping then)
    this.menuEl.innerHTML = ''
    this.moreBtn.setAttribute('aria-expanded', 'false')
    document.removeEventListener('mousedown', this.onMenuOutside, true)
    if (focusButton) this.moreBtn.focus()
  }

  /** the menu's items: the groupings as radio items (two or more), then "Show schemas" ("Show messages" for Protobuf; when there are some) */
  private drawMenu() {
    const tree = this.tree
    const gs = tree?.groupings ?? []
    const groups =
      gs.length > 1
        ? `<div role="group" aria-labelledby="${this.uid}-mg"><div class="av-sb-pop-h" id="${this.uid}-mg">Group by</div>${gs
            .map(
              (g) =>
                `<button type="button" role="menuitemradio" class="av-sb-mi" data-g="${g.id}" aria-checked="${g.id === tree!.grouping}" tabindex="-1">${ICON.check}<span>${esc(g.label)}</span></button>`,
            )
            .join('')}</div>`
        : ''
    const schemas = tree?.schemas
      ? `${groups ? '<div class="av-sb-sep" role="separator"></div>' : ''}<div role="group" aria-label="Entries"><button type="button" role="menuitemcheckbox" class="av-sb-mi" data-schemas aria-checked="${!tree.schemasHidden}" tabindex="-1">${ICON.check}<span>Show ${tree.schemasNoun}</span></button></div>`
      : ''
    this.menuEl.innerHTML = groups + schemas
  }

  /** "Show schemas": every schema listed, or none; the menu stays open on it */
  private toggleSchemas() {
    const tree = this.tree
    if (!tree?.schemas) return
    this.setHideSchemas(!tree.schemasHidden)
    this.cur = -1
    this.renderHead()
    this.build()
    if (this.query.trim().length >= 2) this.searchContent()
    this.menuEl.querySelector<HTMLElement>('[data-schemas]')?.focus()
    this.emitFilter()
  }

  private chooseGrouping(g: string) {
    this.closeMenu(true)
    if (g === this.grouping) return
    this.setGrouping(g)
    this.emitFilter()
  }

  /** the menu's keys: ↑ ↓ Home End move, Enter / Space choose, Esc closes, Tab leaves */
  private onMenuKey(ev: KeyboardEvent) {
    const items = this.menuItems()
    const i = items.indexOf(activeIn(this.menuEl) as HTMLElement)
    const go = (k: number) => items[(k + items.length) % items.length]?.focus()
    switch (ev.key) {
      case 'ArrowDown':
        go(i + 1)
        break
      case 'ArrowUp':
        go(i < 0 ? items.length - 1 : i - 1)
        break
      case 'Home':
        go(0)
        break
      case 'End':
        go(items.length - 1)
        break
      case 'Enter':
      case ' ': {
        const g = items[i]?.dataset.g
        if (g) this.chooseGrouping(g)
        else if (items[i]?.dataset.schemas !== undefined) this.toggleSchemas()
        break
      }
      case 'Escape':
        ev.stopPropagation()
        this.closeMenu(true)
        break
      case 'Tab':
        this.closeMenu(false)
        return
      default:
        return
    }
    ev.preventDefault()
  }

  private afterFilter() {
    this.cur = -1
    this.renderHead()
    this.build()
    this.emitFilter()
  }

  private onTreeKey(ev: KeyboardEvent) {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return
    const r = this.rows[this.cur]
    const page = Math.max(1, Math.floor(this.list.sc.view / this.rowH) - 1)
    switch (ev.key) {
      case 'ArrowDown':
        this.moveTo(this.cur + 1)
        break
      case 'ArrowUp':
        if (this.cur <= 0) this.focusSearch()
        else this.moveTo(this.cur - 1)
        break
      case 'PageDown':
        this.moveTo(this.cur + page)
        break
      case 'PageUp':
        this.moveTo(this.cur - page)
        break
      case 'Home':
        this.moveTo(0)
        break
      case 'End':
        this.moveTo(this.rows.length - 1)
        break
      case 'ArrowRight':
        if (r?.k === 'folder') {
          if (!r.open) this.setOpen(r.n.f.id, true)
          else this.moveTo(this.cur + 1)
        }
        break
      case 'ArrowLeft':
        if (r?.k === 'folder' && r.open && !r.head) this.setOpen(r.n.f.id, false)
        else if (r)
          // the folder it is in; a match: its entry (a search's list)
          for (let i = this.cur - 1; i >= 0; i--)
            if (this.rows[i]!.k !== 'hit' && this.rows[i]!.k !== 'more' && this.rows[i]!.depth < r.depth) {
              this.moveTo(i)
              break
            }
        break
      case 'Enter':
      case ' ':
        if (r) this.activate(this.cur)
        break
      case 'Escape':
        // a drawer without a query: Escape passes on and closes it
        if (this.overlay && !this.query) return
        if (this.query) this.setQuery('')
        this.focusSearch()
        break
      default:
        return
    }
    ev.preventDefault()
  }

  /** a row picked: a folder opens or closes, an entry is selected */
  private activate(i: number, toggle = false) {
    const r = this.rows[i]
    if (!r) return
    // the rail: a row expands the column and keeps the focus on it (its name was hidden), nothing opens
    if (this.rail?.on) {
      this.rail.hooks.expand()
      this.cur = i
      this.vp.focus({ preventScroll: true })
      this.moveTo(i)
      return
    }
    if (r.k === 'overview') this.pick(undefined)
    else if (r.k === 'more') this.pick(r.parent)
    else if (r.k === 'hit') {
      this.hitAt = i
      this.emit('hit', { hit: r.h, query: { text: this.query.trim() } })
    } else if (r.k === 'folder') {
      // a file: its own overview opens (and the file with it); its chevron only opens or closes it
      const ff = r.n.f.file
      if (ff && r.head) {
        if (ff.info.state === 'ready') this.emit('select', { entry: undefined, ref: ff.overview?.e, file: ff.info.id })
      } else if (ff && ff.info.state === 'ready' && !toggle) {
        if (!r.open) this.open.set(r.n.f.id, true)
        this.emit('select', { entry: undefined, ref: ff.overview?.e, file: ff.info.id })
        this.build()
      } else this.setOpen(r.n.f.id, !r.open)
    } else this.pick(r.l.id)
  }

  private pick(id: string | undefined) {
    const ref =
      id === undefined
        ? this.tree?.overview?.e
        : (this.tree?.all.find((l) => l.id === id)?.e ??
          this.tree?.docs.find((l) => l.id === id)?.e ??
          this.tree?.roots.flatMap((f) => f.file?.docs ?? []).find((l) => l.id === id)?.e)
    this.emit('select', { entry: id, ref, ...(ref?.file !== undefined ? { file: ref.file } : {}) })
  }

  private setOpen(id: string, open: boolean) {
    this.open.set(id, open)
    this.build()
  }

  private setQuery(q: string) {
    this.query = q
    this.searchEl.value = q
    this.syncClear()
    // the search left: the tree again, the entry open in view
    if (!q.trim()) this.toReveal = this.selected
    this.cur = -1
    this.build()
    this.emitFilter()
    this.searchContent()
  }

  // ---------------------------------------------------------------------------------------------- the content search

  /**
   * The search in the content: two characters or more, debounced; the one in flight is cancelled by the next. Its
   * matches are drawn under their entries; entries found only by their content join the tree.
   */
  private searchContent(): void {
    const text = this.query.trim()
    if (!this.content || !this.session.info || text.length < 2) {
      clearTimeout(this.searchTimer)
      this.searching?.cancel()
      this.searching = undefined
      this.searchFor = ''
      if (this.hits.size || this.found) {
        this.hits = new Map()
        this.found = undefined
        this.hitsFor = ''
        this.byField = {}
        this.more = new Map()
        this.build()
      }
      this.setStatus('')
      return
    }
    const mode = this.currentMode
    const key = `${this.session.info.generation}|${mode}|${text}`
    // the matches drawn, or the search in flight, are for this already
    if (key === this.hitsFor || key === this.searchFor) return
    clearTimeout(this.searchTimer)
    this.searchFor = key
    this.setStatus('Searching…')
    this.drawEmpty()
    this.searchTimer = setTimeout(() => {
      this.searching?.cancel()
      const s = (this.searching = this.session.search({ text }, { mode }))
      s.then(
        (r) => {
          if (this.searching !== s) return
          this.searching = undefined
          this.searchFor = ''
          // schemas hidden: the search follows the tree, the matches of entries it does not list left out
          const tree = this.currentTree()
          const shown = tree?.schemasHidden ? new Set([...tree.all, ...tree.docs].map((l) => l.id)) : undefined
          const by = new Map<string, DocHit[]>()
          for (const h of r.hits) {
            if (shown && !shown.has(h.entry)) continue
            const list = by.get(h.entry)
            if (list) list.push(h)
            else by.set(h.entry, [h])
          }
          this.hits = by
          this.found = new Set(by.keys())
          this.hitsFor = key
          this.more = new Map(shown ? r.more.filter(([e]) => shown.has(e)) : r.more)
          if (shown) {
            // counted again from what is kept (the matches drawn and those cut per entry)
            const byField: Partial<Record<SearchField, number>> = {}
            for (const hs of by.values()) for (const h of hs) byField[h.field] = (byField[h.field] ?? 0) + 1
            for (const left of this.more.values())
              for (const [f, n] of Object.entries(left) as [SearchField, number][]) byField[f] = (byField[f] ?? 0) + n
            this.byField = byField
            this.hitTotal = Object.values(byField).reduce((a, b) => a + (b ?? 0), 0)
          } else {
            this.hitTotal = r.total
            this.byField = r.byField
          }
          this.hitAt = -1
          this.cur = -1
          this.build()
        },
        () => {
          if (this.searching === s) {
            this.searching = undefined
            this.searchFor = ''
            this.setStatus('')
            this.drawEmpty()
          }
        },
      )
    }, 150)
  }

  /**
   * the next (1) or previous (-1) match listed after the last one opened, wrapping; it opens. The Title tab lists
   * entries: Enter steps through them.
   */
  private stepHit(dir: 1 | -1): void {
    const n = this.rows.length
    const kind = this.tab === 'title' ? 'leaf' : 'hit'
    const start = this.hitAt >= 0 && this.hitAt < n ? this.hitAt : dir > 0 ? -1 : n
    for (let k = 1; k <= n; k++) {
      const i = (((start + dir * k) % n) + n) % n
      if (this.rows[i]?.k !== kind) continue
      this.hitAt = this.cur = i
      const y = i * this.rowH
      this.list.sc.reveal(y, y + this.rowH, 'nearest')
      this.list.sc.flush()
      this.activate(i)
      return
    }
  }

  /** the clear button: shown while the field has text */
  private syncClear(): void {
    this.clearBtn.hidden = !this.searchEl.value
  }

  /**
   * what the search found, for assistive technology only (the tabs show the counts): a live region, not drawn. Made
   * the first time it says something.
   */
  private setStatus(text: string): void {
    if (!text && !this.statusEl) return
    if (!this.statusEl) {
      const el = (this.statusEl = document.createElement('div'))
      el.className = 'av-sb-status'
      el.setAttribute('role', 'status')
      el.setAttribute('aria-live', 'polite')
      this.root.querySelector('.av-outline-scroll')!.before(el)
    }
    this.statusEl.textContent = text
  }

  /** the content matches: how many, in how many entries (said to assistive technology) */
  private statusOfHits(): void {
    if (!this.hitsFor) return
    const all = this.hitTotal
    const entries = this.hits.size
    this.setStatus(
      all
        ? `${all.toLocaleString('en-US')} match${all === 1 ? '' : 'es'} in content · ${entries} entr${entries === 1 ? 'y' : 'ies'}`
        : 'No matches in content',
    )
  }

  private moveTo(i: number) {
    if (!this.rows.length) return
    this.cur = Math.max(0, Math.min(this.rows.length - 1, i))
    const y = this.cur * this.rowH
    this.list.sc.reveal(y, y + this.rowH, 'nearest')
    this.list.sc.flush()
    this.markCur()
  }

  /** the keyboard cursor: a ring on its row while the tree has the focus (aria-activedescendant) */
  private markCur() {
    const focus = activeIn(this.vp) === this.vp
    for (const el of this.list.stack.children) {
      const on = focus && Number((el as HTMLElement).dataset.i) === this.cur
      el.classList.toggle('av-sb-cur', on)
    }
    if (focus && this.cur >= 0) this.vp.setAttribute('aria-activedescendant', `${this.uid}-${this.cur}`)
    else this.vp.removeAttribute('aria-activedescendant')
  }

  // ---------------------------------------------------------------------------------------------- drawing

  /** the tree of the outline drawn, built again when the outline, the grouping, the summary or hidden schemas change */
  private currentTree(): SidebarTree | undefined {
    const o = this.outline()
    if (!o) return (this.tree = undefined)
    const summaries = this.diffUi() ? this.session.info?.summary?.entries : undefined
    const key = [o, this.group, summaries, this.hideSchemas]
    if (!this.tree || key.some((k, i) => k !== this.treeKey[i])) {
      const files = this.files()
      const mode = this.currentMode
      this.tree = files
        ? buildWorkspaceTree({
            files,
            // a version shown: not the files it does not have
            outlineOf: (id) => (fileShown(this.session.file(id) ?? {}, mode) ? this.session.outline(mode, id) : undefined),
            summaries,
            grouping: this.group,
            hideSchemas: this.hideSchemas,
          })
        : buildTree({ outline: o, summaries, grouping: this.group, hideSchemas: this.hideSchemas })
      this.treeKey = key
      this.filteredKey = ''
    }
    return this.tree
  }

  private overviewKey: unknown[] = []
  private overviewFiltered: Filtered | undefined

  /**
   * @internal the tree as the overview's table lists it: the grouping and the change filters in use (a comparison),
   * the search left out
   */
  overviewTree(): Filtered | undefined {
    const tree = this.currentTree()
    if (!tree) return undefined
    const diff = this.diffUi()
    const key = [tree, diff, this.flt.changedOnly, `${this.flt.statuses}`, `${this.flt.severities}`]
    if (!this.overviewFiltered || key.some((k, i) => k !== this.overviewKey[i])) {
      this.overviewFiltered = filterTree(tree, '', diff ? this.flt : undefined)
      this.overviewKey = key
    }
    return this.overviewFiltered
  }

  /** the head: the search's placeholder, the view options button, the filter button */
  renderHead(): void {
    const tree = this.currentTree()
    const diff = this.diffUi()
    // the view options: offered while there is a choice (two groupings or more, or schemas to show or hide)
    const gs = tree?.groupings ?? []
    this.moreBtn.hidden = gs.length < 2 && !tree?.schemas
    if (this.moreBtn.hidden) this.closeMenu(false)
    else if (!this.menuEl.hidden) this.drawMenu()
    const files = this.files()
    this.searchEl.placeholder = tree
      ? `Search ${files ? `${tree.roots.length} files · ` : ''}${tree.count.toLocaleString('en-US')} ${tree.noun}`
      : 'Search'
    if (activeIn(this.searchEl) !== this.searchEl && this.searchEl.value !== this.query) this.searchEl.value = this.query
    this.filterBtn.hidden = !diff
    this.filterBtn.classList.toggle('av-sb-on', diff && filterActive(this.flt))
    if (!diff) this.closePop(false)
    else if (!this.popEl.hidden) this.drawPop()
  }

  /** the overview row: no entry and no file's overview selected, or a document-level entry of one document */
  private overviewSelected(): boolean {
    if (this.selected === undefined) return this.selectedFile === undefined
    return !!this.tree?.docs.some((l) => l.id === this.selected)
  }

  /** the filter popover: changed only, statuses, severities, each with its count over the whole document */
  private drawPop() {
    const all = this.tree?.all ?? []
    const f = this.flt
    const nStatus = (s: SidebarStatus) => all.reduce((n, l) => n + (l.status === s ? 1 : 0), 0)
    // entries whose change list has a change of the type (each change once, at its most severe type)
    const nSev = (i: number) => all.reduce((n, l) => n + (l.summary && distinctOf(l.summary)[i]! > 0 ? 1 : 0), 0)
    // a status or change type the comparison does not have is not offered (unless it is checked: it can be unchecked)
    const box = (name: string, value: string, on: boolean, label: string, n: number, sw = '') =>
      !n && !on && name !== 'only'
        ? ''
        : `<label class="av-sb-opt${n ? '' : ' av-sb-none'}"><input type="checkbox" name="${name}" value="${value}"${on ? ' checked' : ''}>${sw}<span>${label}</span><span class="av-sb-n">${n}</span></label>`
    const active = activeIn(this.popEl) as HTMLInputElement | null
    const focused = active?.closest?.('.av-sb-pop') ? active : undefined
    const at = focused ? `${focused.name}:${focused.value}:${focused.tagName}` : ''
    const statuses = (['added', 'removed', 'changed'] as const)
      .map((s) => box('status', s, f.statuses.includes(s), STATUS_LABEL[s]!, nStatus(s), `<i class="av-sb-sw av-sb-sw-${s}"></i>`))
      .join('')
    const severities = DIFF_TYPES.map((t, i) =>
      box('severity', t, f.severities.includes(t), DIFF_LABEL[t], nSev(i), `<i class="av-dot av-t-${t}"></i>`),
    ).join('')
    this.popEl.innerHTML = `${box(
      'only',
      '1',
      f.changedOnly,
      'Changed only',
      all.reduce((n, l) => n + (l.status !== 'unchanged' ? 1 : 0), 0),
    )}
      ${statuses ? `<div class="av-sb-pop-h">Status</div>${statuses}` : ''}
      ${severities ? `<div class="av-sb-pop-h">Severity</div>${severities}` : ''}
      <button type="button" class="av-sb-reset"${filterActive(f) ? '' : ' disabled'}>Reset filters</button>`
    // the focus stays on the box it was on
    if (at) {
      const [name, value, tag] = at.split(':')
      const el =
        tag === 'BUTTON'
          ? (this.popEl.querySelector<HTMLElement>('.av-sb-reset:not(:disabled)') ?? this.popEl.querySelector<HTMLElement>('input'))
          : this.popEl.querySelector<HTMLElement>(`input[name="${name}"][value="${value}"]`)
      el?.focus()
    }
  }

  /** the rows: the tree under the search and the filters, its folders open or closed, the selection revealed */
  build(): void {
    this.rowH = cssPx(this.root, '--av-tree-row-h', ROW_H)
    const tree = this.currentTree()
    const diff = this.diffUi()
    if (!tree) {
      this.filtered = { roots: [], loose: [] }
      this.rows = []
    } else {
      const searching = !!this.query.trim()
      const tab = searching ? this.tab : 'all'
      // a search lists every match: the change filters are left out while it is typed
      const flt = diff && !searching ? this.flt : undefined
      const fk = `${this.query}|${diff}|${this.flt.changedOnly}|${this.flt.statuses}|${this.flt.severities}|${this.hitsFor}|${tab}`
      if (fk !== this.filteredKey) {
        // a tab of content matches: the entries with matches of its kinds
        const found =
          tab === 'schema' || tab === 'annotation'
            ? new Set([...this.hits].filter(([, hs]) => hs.some((h) => tabHas(tab, h.field))).map(([id]) => id))
            : this.found
        this.filtered = filterTree(tree, this.query, flt, found, tab === 'title' ? 'title' : tab === 'all' ? undefined : 'found')
        this.filteredKey = fk
      }
      this.countTitles(tree)
      const reveal = this.toReveal
      this.toReveal = undefined
      const path = reveal !== undefined ? foldersOf(this.filtered, reveal) : undefined
      if (path) for (const id of path) this.open.set(id, true)
      // the content search's matches under their entries (those of the tab), and how many were left out
      const hitsOf = (l: Leaf, depth: number, key: string): Row[] => {
        if (tab === 'title') return []
        const out: Row[] = []
        ;(this.hits.get(l.id) ?? []).forEach((h, i) => {
          if (tabHas(tab, h.field)) out.push({ k: 'hit', h, depth, key: `h:${key}:${i}`, parent: l.id })
        })
        const left = this.more.get(l.id)
        let n = 0
        if (left) for (const [f, c] of Object.entries(left) as [SearchField, number][]) if (tabHas(tab, f)) n += c
        if (n) out.push({ k: 'more', n, depth, key: `m:${key}`, parent: l.id })
        return out
      }
      if (searching) {
        // a search: a flat list, each entry found (an operation, a schema…) heading its matches, no folders or files;
        // a document's own matches under the overview (one document) or under their file's row (a workspace)
        const flat = flatLeaves(this.filtered)
        const rows: Row[] = []
        const docHits = (this.filtered.docs ?? []).flatMap((l) => hitsOf(l, 1, `ov:${l.id}`))
        if (docHits.length) rows.push({ k: 'overview', depth: 0, key: 'ov' }, ...docHits)
        let f = 0
        const fileHead = (at: number) => {
          for (; f < flat.files.length && flat.files[f]!.at <= at; f++) {
            const n = flat.files[f]!.n
            const hs = n.docs!.flatMap((l) => hitsOf(l, 1, `fd:${n.f.id}:${l.id}`))
            if (hs.length) rows.push({ k: 'folder', n, depth: 0, open: true, key: `fh:${n.f.id}`, head: true }, ...hs)
          }
        }
        const fileIds = new Set<string | undefined>()
        flat.leaves.forEach((l, i) => {
          fileHead(i)
          fileIds.add(l.e.file)
          rows.push({ k: 'leaf', l, depth: 0, key: `e:${l.id}` }, ...hitsOf(l, 1, `e:${l.id}`))
        })
        fileHead(Number.MAX_SAFE_INTEGER)
        this.manyFiles = !!this.files() && fileIds.size > 1
        this.rows = rows
        if (reveal !== undefined) {
          const i = rows.findIndex((r) => r.k === 'leaf' && r.l.id === reveal)
          if (i >= 0) this.revealRow(i)
        }
      } else {
        const files = this.files()
        // a workspace's documentation: its files open (at most 5 of them), their folders closed
        const shown = this.filtered.roots.length
        const byDefault = files && !diff ? (_n: unknown, depth: number) => depth === 0 && shown <= 5 : defaultOpen(diff, false)
        this.rows = flatten(this.filtered, this.open, byDefault)
        // the overview: the tree's first row
        this.rows.unshift({ k: 'overview', depth: 0, key: 'ov' })
      }
      if (this.revealOverview && this.rows[0]?.k === 'overview') this.revealRow(0)
      this.revealOverview = false
      if (this.revealFile !== undefined) {
        const i = this.rows.findIndex((r) => r.k === 'folder' && r.n.f.file?.info.id === this.revealFile)
        if (i >= 0) this.revealRow(i)
        this.revealFile = undefined
      }
      if (path) {
        const i = this.rows.findIndex((r) => r.k === 'leaf' && r.l.id === reveal)
        if (i >= 0) this.revealRow(i)
      }
    }
    if (this.cur >= this.rows.length) this.cur = this.rows.length - 1
    this.heights.build(new Float64Array(this.rows.length).fill(this.rowH))
    this.list.refresh()
    this.markCur()
    this.statusOfHits()
    this.drawEmpty()
    this.renderTabs()
  }

  /** what an empty list says: a search in flight, nothing in the tab shown, nothing under the filters */
  private drawEmpty(): void {
    const filtered = this.diffUi() && filterNarrows(this.flt)
    this.emptyEl.hidden = !this.tree || this.rows.some((r) => r.k !== 'overview')
    this.emptyEl.textContent = this.query.trim()
      ? this.searchFor && this.tab !== 'title'
        ? 'Searching…'
        : TAB_EMPTY[this.tab]
      : filtered
        ? 'Nothing matches'
        : 'Nothing here'
  }

  /** the entries whose names match the search: the Title tab's count (counted once per query and tree) */
  private countTitles(tree: SidebarTree): void {
    const key = [tree, this.query]
    if (key.every((k, i) => k === this.titleKey[i])) return
    this.titleKey = key
    if (!this.query.trim()) return void (this.titleCount = 0)
    const t = filterTree(tree, this.query, undefined, undefined, 'title')
    const ids = new Set<string>()
    const walk = (ns: FNode[]) => {
      for (const n of ns) {
        for (const l of n.leaves) ids.add(l.id)
        walk(n.folders)
      }
    }
    walk(t.roots)
    for (const l of t.loose) ids.add(l.id)
    this.titleCount = ids.size
  }

  /** the search's tablist, under the field */
  private tabList(): HTMLElement {
    if (this.tabsEl) return this.tabsEl
    const el = (this.tabsEl = document.createElement('div'))
    el.className = 'av-sb-tabs'
    el.setAttribute('role', 'tablist')
    el.setAttribute('aria-label', 'Search results')
    this.root.querySelector('.av-sb-bar')!.after(el)
    el.addEventListener('click', (ev) => {
      const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-tab]')
      if (b) this.setTab(b.dataset.tab as SearchTab)
    })
    // a tablist: ← → (Home, End) move to a tab shown and show it
    el.addEventListener('keydown', (ev) => {
      const shown = this.tabsShown
      const i = shown.indexOf(this.tab)
      const to =
        ev.key === 'ArrowRight'
          ? (i + 1) % shown.length
          : ev.key === 'ArrowLeft'
            ? (i + shown.length - 1) % shown.length
            : ev.key === 'Home'
              ? 0
              : ev.key === 'End'
                ? shown.length - 1
                : -1
      if (to < 0) return
      ev.preventDefault()
      this.setTab(shown[to]!, true)
    })
    return el
  }

  /** the search's tabs, while a query is typed: All, Title, Schema, Annotation, each with its count */
  private renderTabs(): void {
    const on = !!this.query.trim()
    if (!on && !this.tabsEl) return
    const list = this.tabList()
    list.hidden = !on
    if (!on) return
    // content matches: once the content search answered for this query (two characters or more)
    const content = !!this.hitsFor
    const sum = (t: SearchTab) =>
      (Object.entries(this.byField) as [SearchField, number][]).reduce((n, [f, c]) => n + (tabHas(t, f) ? c : 0), 0)
    const count = (t: SearchTab): number | undefined =>
      t === 'title'
        ? this.titleCount
        : !content
          ? t === 'all'
            ? this.titleCount
            : undefined
          : t === 'all'
            ? this.titleCount + sum('all')
            : sum(t)
    const focused = list.contains(activeIn(list))
    // All always; another tab while it has matches (and the one chosen, which says it has none)
    this.tabsShown = SEARCH_TABS.filter((t) => t === 'all' || t === this.tab || (count(t) ?? 0) > 0)
    list.innerHTML = this.tabsShown
      .map((t) => {
        const sel = t === this.tab
        const n = count(t)
        return `<button type="button" role="tab" class="av-sb-tab" data-tab="${t}" id="${this.uid}-tab-${t}" aria-selected="${sel}" tabindex="${sel ? 0 : -1}" aria-controls="${this.uid}-tree">${TAB_LABEL[t]}${n !== undefined ? ` <span class="av-sb-tn">${n.toLocaleString('en-US')}</span>` : ''}</button>`
      })
      .join('')
    if (focused) list.querySelector<HTMLElement>(`[data-tab="${this.tab}"]`)?.focus()
  }

  /** show a tab of the search's results (no new search: the matches are filtered) */
  private setTab(t: SearchTab, focus = false): void {
    if (t !== this.tab) {
      this.tab = t
      this.hitAt = -1
      this.cur = -1
      this.build()
      this.list.sc.scrollTo(0)
    }
    if (focus) this.tabsEl?.querySelector<HTMLElement>(`[data-tab="${t}"]`)?.focus()
  }

  /** scroll a row into view, a third down when it was out of view */
  private revealRow(i: number) {
    const sc = this.list.sc
    const y = i * this.rowH
    if (y < sc.y || y + this.rowH > sc.y + sc.view) sc.scrollTo(y - sc.view / 3)
  }

  private renderRow(el: HTMLElement, i: number): void {
    const r = this.rows[i]!
    const cur = i === this.cur && activeIn(this.vp) === this.vp
    el.id = `${this.uid}-${i}`
    el.setAttribute('role', 'treeitem')
    el.setAttribute('aria-level', String(r.depth + 1))
    if (r.k === 'overview') return this.renderOverviewRow(el, cur)
    if (r.k === 'hit') return this.renderHitRow(el, r, cur)
    if (r.k === 'more') {
      el.className = `av-o-hit av-o-more${cur ? ' av-sb-cur' : ''}`
      el.removeAttribute('aria-expanded')
      el.removeAttribute('aria-selected')
      el.style.paddingLeft = `${12 + r.depth * 12}px`
      el.title = 'Not listed: open the entry'
      el.innerHTML = `<span class="av-sb-hf"></span><span class="av-sb-hs">${r.n.toLocaleString('en-US')} more</span>`
      return
    }
    if (r.k === 'folder' && r.n.f.file) return this.renderFileRow(el, r, cur)
    if (r.k === 'folder') {
      const f = r.n.f
      el.className = `av-o-group${r.open ? ' av-sb-open' : ''}${cur ? ' av-sb-cur' : ''}`
      el.setAttribute('aria-expanded', String(r.open))
      el.removeAttribute('aria-selected')
      el.style.paddingLeft = `${6 + r.depth * 12}px`
      el.title = f.title ?? ''
      // closed with changes inside: a dot in the color of the most severe of them (under the filters)
      const top = r.n.top
      const dot =
        this.diffUi() && !r.open && r.n.changed && top
          ? `<span class="av-dot av-sb-fdot av-t-${top}" title="Has changes (most severe: ${DIFF_LABEL[top].toLowerCase()})"></span>`
          : ''
      el.innerHTML = `${ICON.chevron}${r.open ? ICON.folderOpen : ICON.folder}<span class="av-sb-name">${esc(f.label)} <span class="av-sb-cnt">(${r.n.total})</span></span>${dot}`
      return
    }
    const l = r.l
    const e = l.e
    const sel = this.selected === l.id
    // a comparison: an entry without changes is grey (Changed only off, or a search)
    const unch = this.diffUi() && l.status === 'unchanged'
    el.className = `av-o-entry${sel ? ' av-o-sel' : ''}${e.deprecated ? ' av-o-dep' : ''}${unch ? ' av-o-unch' : ''}${cur ? ' av-sb-cur' : ''}`
    el.removeAttribute('aria-expanded')
    el.setAttribute('aria-selected', String(sel))
    el.style.paddingLeft = `${r.depth > 0 ? 12 + r.depth * 12 : 10}px`
    el.title = `${l.badgeTitle.toUpperCase()} ${l.path}${e.title !== l.path ? `\n${e.title}` : ''}${e.deprecated ? '\n(deprecated)' : ''}`
    // a search's list over several files: the entry's file, after its title
    const file = this.manyFiles && r.depth === 0 && e.file !== undefined ? this.session.file(e.file)?.title : undefined
    if (file) el.title += `\n${file}`
    el.innerHTML = `<span class="av-sb-m av-tok-${esc(l.token)}">${esc(l.badge)}</span><span class="av-o-title">${esc(e.title)}</span>${
      file ? `<span class="av-sb-efile">${esc(file)}</span>` : ''
    }${this.diffUi() ? markHtml(l, this.flt.severities) : ''}`
  }

  /** a match of the content search: what kind of text, the text around the match (marked), its version in a comparison */
  private renderHitRow(el: HTMLElement, r: Extract<Row, { k: 'hit' }>, cur: boolean): void {
    const h = r.h
    el.className = `av-o-hit${cur ? ' av-sb-cur' : ''}`
    el.removeAttribute('aria-expanded')
    el.removeAttribute('aria-selected')
    el.style.paddingLeft = `${12 + r.depth * 12}px`
    el.title = `${h.path || '(the entry)'}${h.side && h.side !== 'both' ? ` · ${h.side === 'before' ? 'earlier version' : 'later version'}` : ''}`
    let text = ''
    let at = 0
    for (const [s, e] of h.ranges) {
      text += `${esc(h.snippet.slice(at, s))}<mark>${esc(h.snippet.slice(s, e))}</mark>`
      at = e
    }
    text += esc(h.snippet.slice(at))
    const side =
      this.diffUi() && h.side && h.side !== 'both'
        ? `<span class="av-sb-hside av-sb-hside-${h.side}">${h.side === 'before' ? 'was' : 'now'}</span>`
        : ''
    el.innerHTML = `<span class="av-sb-hf">${FIELD_LABEL[h.field]}</span>${side}<span class="av-sb-hs">${text}</span>`
  }

  /**
   * A file of a workspace: chevron, file icon, its name (a renamed file: the earlier name too), its format's badge and
   * the document's version; in a comparison the most severe change and the number of entries changed, or ADDED /
   * REMOVED / RENAMED; a file that failed: a mark, the message in its tooltip
   */
  private renderFileRow(el: HTMLElement, r: Extract<Row, { k: 'folder' }>, cur: boolean): void {
    const ff = r.n.f.file!
    const f = ff.info
    // selected: its overview shown, or one of its document-level entries open
    const sel =
      (this.selected === undefined && this.selectedFile === f.id) ||
      (this.selected !== undefined && ff.docs.some((l) => l.id === this.selected))
    el.className = `av-o-group av-o-file${r.open ? ' av-sb-open' : ''}${r.head ? ' av-o-fhead' : ''}${sel ? ' av-o-sel' : ''}${f.state === 'error' ? ' av-o-failed' : ''}${cur ? ' av-sb-cur' : ''}`
    if (r.head) el.removeAttribute('aria-expanded')
    else el.setAttribute('aria-expanded', String(r.open))
    if (f.state === 'ready') el.setAttribute('aria-selected', String(sel))
    else el.removeAttribute('aria-selected')
    el.style.paddingLeft = '6px'
    el.title =
      f.state === 'error'
        ? `${f.title}: ${f.error?.message ?? 'could not be read'}`
        : [f.title, ff.badgeTitle, r.n.f.title].filter(Boolean).join('\n')
    const version = fileVersion(f, this.currentMode)
    const was =
      this.diffUi() && f.diff?.status === 'renamed' && f.diff.before && f.diff.before.title !== f.title
        ? `<span class="av-sb-was">← ${esc(f.diff.before.title)}</span>`
        : ''
    let mark = ''
    if (f.state === 'error') mark = ICON.failed
    else if (this.diffUi() && f.diff) {
      const st = f.diff.status
      if (st === 'added' || st === 'removed' || st === 'renamed')
        mark = `<span class="av-sb-st av-sb-${st === 'renamed' ? 'renamed' : st}">${st === 'renamed' ? 'Renamed' : STATUS_LABEL[st]}</span>`
      else if (r.n.changed && r.n.top) {
        const n = countChanged(r.n)
        mark = `<span class="av-dot av-sb-fdot av-t-${r.n.top}" title="${DIFF_LABEL[r.n.top]}"></span><span class="av-sb-fn">${n}</span>`
      }
    }
    el.innerHTML = `${r.head ? '' : ICON.chevron}${ICON.file}<span class="av-sb-name">${esc(f.title)}${was}</span><span class="av-sb-fb" title="${esc(ff.badgeTitle)}">${esc(ff.badge)}</span>${version ? `<span class="av-sb-ver">${esc(version)}</span>` : ''}${mark}`
  }

  /**
   * The overview row: its icon, "Overview" and in a comparison the document's own change mark; the document's title in
   * its tooltip (no version: the sidebar shows none)
   */
  private renderOverviewRow(el: HTMLElement, cur: boolean): void {
    const tree = this.tree
    const o = this.outline()
    const sel = this.overviewSelected()
    const mark = this.diffUi() && tree ? docsMarkHtml(tree.docs, this.flt.severities) : ''
    el.className = `av-o-ovw${sel ? ' av-o-sel' : ''}${cur ? ' av-sb-cur' : ''}`
    el.removeAttribute('aria-expanded')
    el.setAttribute('aria-selected', String(sel))
    el.style.paddingLeft = '10px'
    el.title = `${o?.title ?? ''} (overview)`.trim()
    el.innerHTML = `${ICON.overview}<span class="av-o-title">Overview</span>${mark}`
  }

  /** a new document: the grouping is chosen again (`grouping`: the one to keep), folders start as the mode says */
  reset(grouping?: string): void {
    this.searching?.cancel()
    this.searching = undefined
    this.searchFor = ''
    this.hits = new Map()
    this.found = undefined
    this.hitsFor = ''
    this.group = grouping ?? ''
    this.open.clear()
    this.cur = -1
    this.toReveal = this.selected
  }

  /** @internal the folders the reader opened and closed (a copy of the whole map: `true` and `false` entries; D-14) */
  folderState(): Map<string, boolean> {
    return new Map(this.open)
  }

  /** @internal put a folder map back (after `reset`): the folders it names take its state, the others their default */
  setFolderState(state: ReadonlyMap<string, boolean>): void {
    for (const [id, open] of state) this.open.set(id, open)
  }

  /** @internal the tree's scroll offset (px) */
  get scrollY(): number {
    return this.list.sc.y
  }

  /** @internal scroll the tree to an offset (nothing is revealed after it) */
  setScrollY(y: number): void {
    this.toReveal = undefined
    this.list.sc.scrollTo(y)
    this.list.sc.flush()
  }

  refresh(): void {
    this.renderHead()
    this.build()
    // another load or mode: the content search runs again for the query in the box
    if (this.query.trim().length >= 2) this.searchContent()
  }

  select(entry: string | undefined, file?: string): void {
    const f = entry === undefined ? file : undefined
    if (entry !== this.selected || f !== this.selectedFile) {
      this.toReveal = entry
      // the overview shown: its row comes into view
      if (entry === undefined && f === undefined) this.revealOverview = true
      // a file's overview: its row
      if (f !== undefined) this.revealFile = f
    }
    this.selected = entry
    this.selectedFile = f
  }

  setMode(mode: Mode): void {
    this.useMode(mode)
    this.fixedMode = true
  }

  /** the mode without fixing it (the main shell sets it on every navigation) */
  useMode(mode: Mode): void {
    // another mode, other folders open: the selection is revealed again
    if (mode !== this.currentMode) this.toReveal = this.selected
    this.mode = mode
  }

  setGrouping(g: string): void {
    if (g === this.grouping) return
    this.group = g
    this.open.clear()
    this.cur = -1
    this.toReveal = this.selected
    this.refresh()
  }

  setFilter(f: Partial<SidebarFilter>): void {
    this.flt = {
      changedOnly: f.changedOnly ?? this.flt.changedOnly,
      statuses: [...(f.statuses ?? this.flt.statuses)],
      severities: [...(f.severities ?? this.flt.severities)],
    }
  }

  setShowSchemas(show: boolean): void {
    this.setHideSchemas(!show)
  }

  setHideSchemas(hide: boolean | undefined): void {
    if (hide === this.hideSchemas) return
    this.hideSchemas = hide
    // the content search runs again at the next refresh: its matches follow the entries listed
    this.hitsFor = ''
  }

  setTheme(theme: Theme): void {
    if (!this.standalone) return
    const dark =
      theme === 'dark' || (theme === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches)
    this.standalone.dataset.theme = dark ? 'dark' : 'light'
  }

  focusSearch(select = false): void {
    this.searchEl.focus()
    if (select) this.searchEl.select()
  }

  /** @internal the tree takes the focus, at the open entry's row (a drawer opened, api-viewer-next#008) */
  focusTree(): void {
    this.vp.focus({ preventScroll: true })
  }

  /** @internal the sidebar is a drawer (api-viewer-next#008 D-13): Escape without a query passes on, to close it */
  setOverlay(on: boolean): void {
    this.overlay = on
  }

  /**
   * @internal the rail (api-viewer-next#008 D-17): the column folded to its method tokens. The first call adds the
   * button at the end of the search row (`hooks.toggle` on a press); in rail mode a row's activation calls
   * `hooks.expand` instead of opening its entry.
   */
  setRail(on: boolean, hooks: RailHooks): void {
    if (!this.rail) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'av-sb-rail'
      btn.addEventListener('click', () => this.rail?.hooks.toggle())
      this.root.querySelector('.av-sb-bar')!.append(btn)
      this.rail = { on: !on, btn, hooks }
    }
    this.rail.hooks = hooks
    if (this.rail.on === on) return
    this.rail.on = on
    const label = on ? 'Expand the sidebar' : 'Collapse the sidebar to a rail'
    this.rail.btn.setAttribute('aria-label', label)
    this.rail.btn.title = label
    this.rail.btn.setAttribute('aria-expanded', String(!on))
    this.rail.btn.innerHTML = on ? ICON.railOpen : ICON.railClose
  }

  on<E extends keyof SidebarEvents>(event: E, cb: (e: SidebarEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  /** the public API: every setter draws at once */
  get api(): Sidebar {
    const self = this
    return {
      root: this.root,
      get grouping() {
        return self.grouping
      },
      get filter() {
        return self.filter
      },
      select: (id, file) => {
        this.select(id, file)
        this.build()
      },
      setMode: (m) => {
        this.setMode(m)
        this.refresh()
      },
      setGrouping: (g) => this.setGrouping(g),
      setFilter: (f) => {
        this.setFilter(f)
        this.refresh()
      },
      setShowSchemas: (show) => {
        this.setHideSchemas(!show)
        this.refresh()
      },
      setTheme: (t) => this.setTheme(t),
      focusSearch: (s) => this.focusSearch(s),
      refresh: () => this.refresh(),
      on: (e, cb) => this.on(e, cb),
      destroy: () => this.destroy(),
    }
  }

  destroy(): void {
    clearTimeout(this.searchTimer)
    this.searching?.cancel()
    for (const f of this.off) f()
    this.off = []
    document.removeEventListener('mousedown', this.onOutside, true)
    document.removeEventListener('mousedown', this.onMenuOutside, true)
    this.list.destroy()
    this.root.remove()
    this.listeners.clear()
    if (this.standalone) {
      this.standalone.classList.remove('av-root', 'av-sidebar-root')
      delete this.standalone.dataset.theme
    }
  }
}

/** the entries changed under a folder (each entry once; a file's document-level entries too) */
function countChanged(n: FNode): number {
  const seen = new Set<string>()
  const walk = (x: FNode) => {
    for (const l of x.docs ?? []) if (l.status !== 'unchanged') seen.add(l.id)
    for (const l of x.leaves) if (l.status !== 'unchanged') seen.add(l.id)
    for (const c of x.folders) walk(c)
  }
  walk(n)
  return seen.size
}

/** a list with `v` in or out, in the order of `order` */
function toggled<T>(list: readonly T[], v: T, on: boolean, order: readonly T[]): T[] {
  const s = new Set(list)
  if (on) s.add(v)
  else s.delete(v)
  return order.filter((x) => s.has(x))
}

/** the change types of a severity filter: the ones checked, every type when none is */
const typesOfSeverities = (severities: readonly DiffType[]): readonly DiffType[] => (severities.length ? severities : DIFF_TYPES)

/** the severity filter of change types: every type kept is none checked */
export const severitiesOf = (types: ReadonlySet<DiffType>): DiffType[] =>
  DIFF_TYPES.every((t) => types.has(t)) ? [] : DIFF_TYPES.filter((t) => types.has(t))

const sameTypes = (a: readonly DiffType[], b: ReadonlySet<DiffType>) => a.length === b.size && a.every((t) => b.has(t))

/**
 * @internal the sidebar as the controller says: its mode, the open entry selected, its severity filter the change
 * types kept (left as it is when it already keeps them). Drawn by the caller (`renderHead`, `build`).
 */
export function syncSidebar(part: SidebarPart, ctl: ControllerImpl): void {
  part.select(ctl.entry, ctl.file)
  part.useMode(ctl.mode)
  if (!sameTypes(typesOfSeverities(part.filter.severities), ctl.filters)) part.setFilter({ severities: severitiesOf(ctl.filters) })
}

/** @internal what the reader does in the sidebar goes to the controller: a pick opens the entry, the severity filter filters */
export function wireSidebar(part: SidebarPart, ctl: ControllerImpl): () => void {
  const offs = [
    // a file's row: the file's overview
    part.on('select', (e) =>
      ctl.navigate(e.entry === undefined && e.file !== undefined ? { entry: undefined, file: e.file } : { entry: e.entry }),
    ),
    // a match of the content search: its entry opens at its line, the query marked in the lines
    part.on('hit', (e) => void ctl.revealHit(e.hit, e.query)),
    part.on('filter', (f) => {
      if (!f.query.trim() && ctl.highlight) ctl.setHighlight(undefined)
    }),
    part.on('filter', (f) => {
      const types = typesOfSeverities(f.severities)
      if (!sameTypes(types, ctl.filters)) ctl.setFilters([...types])
    }),
  ]
  return () => {
    for (const f of offs) f()
  }
}

/**
 * A sidebar on its own, fed by a session: it follows the session's loads, and says what the reader picks. With a
 * controller it follows the controller instead, and what the reader picks or filters goes to it.
 */
export function createSidebar(host: HTMLElement, options: SidebarOptions): Sidebar {
  return new SidebarPart(host, options).api
}
