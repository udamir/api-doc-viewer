// The Links panel of the examples block (design 002 D-05, D-06, D-17): the links of one entry as a description, the
// compare summary, a filter, groups and rows. An operation lists the schemas it reaches (grouped by the section of their
// first use when there are more than 12), a schema the operations and schemas that use it (always in those two groups).
// Each group draws at most 50 rows, then `Show N more` (+100 a press); the filter runs over the whole list.
import type { EntryUsage } from '../session/session'
import type { UsageItem } from '../worker/protocol'
import { esc } from './html'

/** what a row shows of an entry, from the outline the page already has */
export interface UsageRowInfo {
  /** the entry's name as the sidebar shows it (`Order`, `POST /orders`) */
  title: string
  /** the word that names its kind in the row's label (`schema`, `operation`, `message`) */
  kind: string
  /** its badge, as the sidebar draws it */
  badge?: { text: string; tone: string }
  /** its file, in a workspace */
  file?: string
}

export interface UsagePanelOptions {
  /** an entry's row (undefined: the entry is not in the outline; no row is drawn) */
  describe(entry: string): UsageRowInfo | undefined
  /** the file of the entry the panel is for: a row shows its file badge only when its file differs */
  file?: string
  /** an item's `href` (hash routing) */
  href?: (entry: string) => string | undefined
}

export interface UsagePanelEvents {
  /** an item was chosen (a click, Enter) */
  open: { entry: string; file?: string }
}

/** above this many links: the filter, and the operation side's groups */
const LONG = 12
/** rows a group draws at first, and how many more each `Show N more` adds */
const FIRST = 50
const MORE = 100

const SEARCH =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>'
const CHEVRON =
  '<svg class="av-lk-chev" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'

interface Row {
  item: UsageItem
  info: UsageRowInfo
  /** what the filter matches (lower case) */
  text: string
  /** its index in the rows */
  i: number
}

export class UsagePanel {
  readonly root: HTMLElement
  /** the links listed, without the removed ones (the tab's number) */
  count = 0
  private usage: EntryUsage | undefined
  private failed: string | undefined
  private rows: Row[] = []
  private query = ''
  /** the groups closed, and the rows each group draws (beyond the first 50) */
  private closed = new Set<string>()
  private limits = new Map<string, number>()
  private listeners = new Map<string, Set<(e: any) => void>>()

  constructor(
    host: HTMLElement,
    private o: UsagePanelOptions,
  ) {
    this.root = host.ownerDocument.createElement('div')
    this.root.className = 'av-lk'
    host.appendChild(this.root)
    this.root.addEventListener('click', this.onClick)
    this.root.addEventListener('input', this.onInput)
    this.root.addEventListener('keydown', this.onKey)
    this.root.addEventListener('focusin', this.onFocus)
  }

  /** draw the links of an entry */
  set(usage: EntryUsage): void {
    this.usage = usage
    this.failed = undefined
    this.query = ''
    this.closed.clear()
    this.limits.clear()
    this.rows = []
    for (const item of usage.items) {
      const info = this.o.describe(item.entry)
      if (!info) continue
      this.rows.push({ item, info, text: `${info.title} ${item.place}`.toLowerCase(), i: this.rows.length })
    }
    this.count = usage.items.reduce((n, i) => n + (i.change === 'removed' ? 0 : 1), 0)
    this.render()
  }

  /** the request failed: `Links could not be computed.`, the message in the title */
  fail(message: string): void {
    this.usage = undefined
    this.failed = message
    this.rows = []
    this.count = 0
    this.render()
  }

  on<E extends keyof UsagePanelEvents>(event: E, cb: (e: UsagePanelEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  destroy(): void {
    this.root.removeEventListener('click', this.onClick)
    this.root.removeEventListener('input', this.onInput)
    this.root.removeEventListener('keydown', this.onKey)
    this.root.removeEventListener('focusin', this.onFocus)
    this.listeners.clear()
    this.root.remove()
  }

  // ------------------------------------------------------------------------------------------------ drawing

  private render(): void {
    const u = this.usage
    if (this.failed !== undefined) {
      this.root.innerHTML = `<p class="lb-xs-none av-lk-none" title="${esc(this.failed)}">Links could not be computed.</p>`
      return
    }
    if (!u) {
      this.root.innerHTML = ''
      return
    }
    const uses = u.direction !== 'usedBy'
    if (!u.items.length) {
      const empty = uses ? 'This operation uses no schemas.' : 'Nothing uses this schema.'
      this.root.innerHTML = `<p class="lb-xs-none av-lk-none">${empty}</p>`
      return
    }
    const intro = uses ? 'Schemas this operation reaches, each at its first use.' : 'Operations and schemas that use this schema directly.'
    const filter =
      u.items.length > LONG
        ? `<div class="av-sb-search av-lk-filter">${SEARCH}<input class="av-search" type="text" spellcheck="false" autocomplete="off" aria-label="Filter links" placeholder="Filter ${u.items.length} links"></div>`
        : ''
    this.root.innerHTML = `<p class="av-lk-d">${intro}</p>${this.summary()}${filter}<div class="av-lk-body"></div>`
    this.renderBody()
  }

  /** `1 added · 1 removed`: the non-zero parts */
  private summary(): string {
    const u = this.usage!
    const parts = [
      u.added ? `<span class="av-lk-sa">${u.added} added</span>` : '',
      u.removed ? `<span class="av-lk-sr">${u.removed} removed</span>` : '',
    ].filter(Boolean)
    return parts.length ? `<p class="av-lk-sum">${parts.join(' · ')}</p>` : ''
  }

  /** the groups of the rows the filter keeps: [key, title (none: a flat list), collapsible, rows] */
  private groups(rows: Row[]): [string, string, boolean, Row[]][] {
    const by = (key: (r: Row) => string, order?: string[]) => {
      const m = new Map<string, Row[]>(order?.map((k) => [k, []]))
      for (const r of rows) {
        const k = key(r)
        const list = m.get(k)
        if (list) list.push(r)
        else m.set(k, [r])
      }
      return [...m].filter(([, l]) => l.length).map(([k, l]): [string, string, boolean, Row[]] => [k, k, true, l])
    }
    if (this.usage!.direction === 'usedBy')
      return by((r) => (r.info.kind === 'operation' ? 'Operations' : 'Schemas'), ['Operations', 'Schemas'])
    if (this.usage!.items.length > LONG) return by((r) => r.item.section ?? 'Other')
    return [['', '', false, rows]]
  }

  /** the rows the filter keeps */
  private kept(): Row[] {
    const q = this.query.trim().toLowerCase()
    return q ? this.rows.filter((r) => r.text.includes(q)) : this.rows
  }

  private renderBody(): void {
    const body = this.root.querySelector<HTMLElement>('.av-lk-body')
    if (!body) return
    const rows = this.kept()
    if (!rows.length) {
      body.innerHTML = `<p class="lb-xs-none av-lk-none" role="status">No links match “${esc(this.query.trim())}”.</p>`
      return
    }
    let html = ''
    for (const [key, title, collapsible, list] of this.groups(rows)) {
      const head =
        title && collapsible
          ? `<button type="button" class="av-lk-g" aria-expanded="${!this.closed.has(key)}" data-g="${esc(key)}">${CHEVRON}<span>${esc(title)}</span><span class="av-lk-gn">${list.length}</span></button>`
          : ''
      html += `<section class="av-lk-gr" data-g="${esc(key)}">${head}${this.groupRows(key, list)}</section>`
    }
    body.innerHTML = html
    this.tabbable()
  }

  /** a group's rows (none while it is closed), at most its limit, then `Show N more` */
  private groupRows(key: string, list: Row[]): string {
    if (this.closed.has(key)) return ''
    const limit = this.limits.get(key) ?? FIRST
    let li = ''
    for (let k = 0; k < list.length && k < limit; k++) li += this.rowHtml(list[k]!)
    const more =
      list.length > limit ? `<button type="button" class="av-lk-more" data-g="${esc(key)}">Show ${list.length - limit} more</button>` : ''
    return `<ul class="av-lk-l">${li}</ul>${more}`
  }

  /** one group's rows drawn again (opened, closed, more shown); its head stays */
  private redrawGroup(key: string): void {
    const sec = [...this.root.querySelectorAll<HTMLElement>('section.av-lk-gr')].find((x) => x.dataset.g === key)
    const list = this.groups(this.kept()).find((g) => g[0] === key)?.[3]
    if (!sec || !list) return
    for (const el of [...sec.children]) if (!el.matches('button.av-lk-g')) el.remove()
    sec.insertAdjacentHTML('beforeend', this.groupRows(key, list))
    this.tabbable()
  }

  /** a roving list: one row is reached by Tab (the one last focused, else the first) */
  private tabbable(): void {
    const rows = this.root.querySelectorAll<HTMLElement>('a.av-lk-i')
    for (const a of rows) if (a.tabIndex === 0) return
    if (rows[0]) rows[0].tabIndex = 0
  }

  private rowHtml(r: Row): string {
    const { item, info, i } = r
    const file = info.file !== undefined && info.file !== this.o.file ? info.file : undefined
    const places = item.places && item.places > 1 ? item.places : 0
    const label =
      `${info.kind} ${info.title}, ${item.place}` +
      (places ? `, ${places} places` : '') +
      (file ? `, ${file}` : '') +
      (item.change ? `, ${item.change}` : '')
    const href = this.o.href?.(item.entry)
    const attrs = href !== undefined ? `href="${esc(href)}"` : 'role="link"'
    // the badge's text is drawn by CSS (`data-b`): it is not part of the row's text, which reads as its label
    const badge = info.badge
      ? `<span class="av-sb-m av-tok-${esc(info.badge.tone)}" data-b="${esc(info.badge.text)}" aria-hidden="true"></span>`
      : '<span class="av-sb-m" aria-hidden="true"></span>'
    const tag = item.change ? `<span class="lb-xw lb-xw-${item.change === 'added' ? 'add' : 'rem'} av-lk-tag">${item.change}</span>` : ''
    return (
      `<li class="av-lk-li${item.change ? ` av-lk-${item.change === 'added' ? 'add' : 'rem'}` : ''}">` +
      `<a class="av-lk-i" ${attrs} tabindex="-1" data-i="${i}" aria-label="${esc(label)}">${badge}` +
      // the name and the place are cut with an ellipsis in a narrow column: their full text in a title
      // (spaces between the parts, collapsed by the flex boxes: the visible text reads as the label, in its order)
      `<span class="av-lk-m"><span class="av-lk-t" title="${esc(info.title)}">${esc(info.title)}</span> ` +
      `<span class="av-lk-p" title="${esc(item.place)}">${esc(item.place)}${places ? `<span class="av-lk-n2"> · ${places} places</span>` : ''}</span></span>` +
      (file ? ` <span class="lb-xw lb-xgen av-lk-file" title="${esc(file)}">${esc(file)}</span>` : '') +
      (tag ? ` ${tag}` : '') +
      `</a></li>`
    )
  }

  // ------------------------------------------------------------------------------------------------ events

  private open(a: HTMLElement): void {
    const r = this.rows[Number(a.dataset.i)]
    if (!r) return
    for (const cb of [...(this.listeners.get('open') ?? [])])
      cb({ entry: r.item.entry, ...(r.info.file !== undefined ? { file: r.info.file } : {}) })
  }

  private onClick = (e: MouseEvent) => {
    const t = e.target as HTMLElement
    const head = t.closest<HTMLElement>('button.av-lk-g')
    if (head) {
      const k = head.dataset.g ?? ''
      if (this.closed.has(k)) this.closed.delete(k)
      else this.closed.add(k)
      head.setAttribute('aria-expanded', String(!this.closed.has(k)))
      this.redrawGroup(k)
      return
    }
    const more = t.closest<HTMLElement>('button.av-lk-more')
    if (more) {
      const k = more.dataset.g ?? ''
      this.limits.set(k, (this.limits.get(k) ?? FIRST) + MORE)
      // the first row the press added takes the focus
      const sec = more.closest('section')
      const before = sec?.querySelectorAll('a.av-lk-i').length ?? 0
      this.redrawGroup(k)
      sec?.querySelectorAll<HTMLElement>('a.av-lk-i')[before]?.focus({ preventScroll: true })
      return
    }
    const a = t.closest<HTMLElement>('a.av-lk-i')
    if (!a) return
    // a middle click or a modified one on a link with an href: the browser's (a new tab)
    if (a.hasAttribute('href') && (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey)) return
    e.preventDefault()
    this.open(a)
  }

  private onInput = (e: Event) => {
    const t = e.target as HTMLInputElement
    if (!t.matches('.av-lk-filter input')) return
    this.query = t.value
    this.renderBody()
  }

  /** what the arrows move between: the filter, group heads, rows and `Show N more` */
  private focusables(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('.av-lk-filter input, button.av-lk-g, a.av-lk-i, button.av-lk-more')]
  }

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement
    if (e.key === 'Enter' && t.matches('a.av-lk-i')) {
      e.preventDefault()
      this.open(t)
      return
    }
    const list = this.focusables()
    const at = list.indexOf(t)
    if (at < 0) return
    const input = t.matches('input')
    let to: HTMLElement | undefined
    if (e.key === 'ArrowDown') to = list[at + 1]
    else if (e.key === 'ArrowUp') to = list[at - 1]
    else if ((e.key === 'Home' || e.key === 'End') && !input) {
      const keys = list.filter((x) => !x.matches('input'))
      to = e.key === 'Home' ? keys[0] : keys.at(-1)
    } else return
    e.preventDefault()
    to?.focus({ preventScroll: false })
  }

  /** a roving list: the row last focused is the one Tab comes back to */
  private onFocus = (e: FocusEvent) => {
    const t = e.target as HTMLElement
    if (!t.matches?.('a.av-lk-i')) return
    for (const a of this.root.querySelectorAll<HTMLElement>('a.av-lk-i')) a.tabIndex = a === t ? 0 : -1
  }
}
