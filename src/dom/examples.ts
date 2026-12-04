/**
 * The examples block: an entry's examples (request and response bodies, message
 * payloads and headers; generated from the schema where the document has none) with a picker over the places they
 * belong to, and in a comparison both sides' examples paired (added, removed, changed, unchanged). Fed by a session
 * (`show(entry, mode)`) or by data (`setItems`).
 */
import {
  type ExampleItem,
  exampleHeadHtml,
  type ExamplePair,
  type ExamplePart,
  ExamplePartView,
  exampleSections,
  pairExamples,
  type PartsState,
  placeOf,
  responseChoices,
  responsesHead,
  shownResponse,
} from '../lines/examples'
import { setExampleOpen } from '../lines/render'
import { onStyle, readStyle } from '../lines/style'
import type { Mode, Session } from '../session/session'
import { type Controller, type ControllerImpl, implOf } from './controller'
import { esc } from './html'

export type Theme = 'light' | 'dark' | 'system'

export interface ExamplesOptions {
  /** with it, `show(entry, mode)` asks the session for the entry's examples */
  session?: Session
  /**
   * a controller the block works with (`createController`): it shows the open entry's examples in the mode shown, and
   * while the entry's lines show one response at a time its Responses section shows that response, and a response
   * picked here is picked in the lines
   */
  controller?: Controller
  /** documentation examples to show at once */
  items?: ExampleItem[]
  /** both sides of a comparison to show at once */
  diff?: { before: ExampleItem[]; after: ExampleItem[] }
  theme?: Theme
  /**
   * The Responses section shows the examples of one response at a time: a selector of the responses that have examples
   * when there are two or more (default true; false: no selector, the response shown is the one `setResponse` names,
   * else the first)
   */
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
   * values start pretty-printed (true) or on one line (false); each has its own Show pretty / Collapse. Default: the
   * page-wide viewer style's `examplesExpanded` (false), followed when it changes
   */
  expanded?: boolean
}

export interface ExamplesEvents {
  /** a value was copied */
  copy: { item: ExampleItem; part: ExamplePart }
  /** a response picked in the Responses section's selector: its status and its place */
  pick: { where: string | undefined; status: string }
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
   * the response whose examples the Responses section shows (its status: `200`, `4XX`; a host's lines' chosen
   * response); one without examples is named with none shown; undefined: the first that has examples
   */
  setResponse(status: string | undefined): void
  /** the response shown (its status), undefined when no response has examples */
  readonly response: string | undefined
  /** mark the examples of a place (`.lb-ex-on`; undefined: none); returns the first marked element */
  mark(where: string | undefined): HTMLElement | undefined
  on<E extends keyof ExamplesEvents>(event: E, cb: (e: ExamplesEvents[E]) => void): () => void
  destroy(): void
}

type Row = { pair?: ExamplePair; item: ExampleItem }

const STATUS_WORD: Record<ExamplePair['status'], string> = { added: 'added', removed: 'removed', changed: 'changed', unchanged: '' }

function partsHtml(parts: ExamplePart[], i: number, side: string, row: string, st: PartsState): string {
  // both sides of a changed example share one state per part: Show pretty opens the before and the after value together
  return parts
    .map((p, k) => ExamplePartView(p, `${row}|${k}`, ` data-i="${i}" data-p="${k}" data-side="${side}"`, st, side === 'before' ? 'b' : 'a'))
    .join('')
}

/** a row's key for its Show pretty state: its place, title and which of that place and title it is (kept across setItems) */
function rowKeys(rows: readonly Row[]): string[] {
  const n = new Map<string, number>()
  return rows.map((r) => {
    const base = `${r.item.where}|${r.item.title ?? ''}`
    const k = n.get(base) ?? 0
    n.set(base, k + 1)
    return `${base}|${k}`
  })
}

let blockUid = 0

function headHtml(x: ExampleItem, go = false, i = 0, label?: (where: string) => string, status = ''): string {
  const item = label && x.where ? { ...x, kind: placeOf(x).kind, label: label(x.where), media: undefined } : x
  return exampleHeadHtml(item, { go, i, status })
}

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
  /** the reader's Show pretty / Collapse per value (see exampleOpen) */
  private more = new Set<string>()
  private readonly uid = 'lbx' + (++blockUid).toString(36)
  private offStyle: (() => void) | undefined

  constructor(
    host: HTMLElement,
    private o: ExamplesOptions = {},
  ) {
    this.root = document.createElement('aside')
    this.root.className = 'lb-ex av-examples'
    this.root.setAttribute('aria-label', 'Examples')
    if (!host.closest('.av-root')) {
      this.standalone = host
      host.classList.add('av-root', 'av-examples-root')
    }
    host.appendChild(this.root)
    this.root.addEventListener('click', this.onClick)
    // the page-wide style says whether values start pretty (unless the option does)
    if (o.expanded === undefined && typeof window !== 'undefined') {
      let was = readStyle().examplesExpanded
      this.offStyle = onStyle(() => {
        const now = readStyle().examplesExpanded
        if (now === was) return
        was = now
        this.render()
      })
    }
    const ctl = o.controller ? implOf(o.controller) : undefined
    if (ctl && !o.session) this.o = { ...o, session: ctl.session }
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
      this.empty = `Examples could not be read: ${String((e as Error)?.message ?? e)}`
      this.setItems([])
    } finally {
      if (seq === this.seq) this.root.classList.remove('av-ex-loading')
    }
  }

  setItems(items: ExampleItem[] | { before: ExampleItem[]; after: ExampleItem[] }): void {
    if (Array.isArray(items)) {
      this.diff = false
      this.rows = items.map((item) => ({ item }))
    } else {
      this.diff = true
      this.rows = pairExamples(items.before, items.after).map((pair) => ({ pair, item: (pair.after ?? pair.before)! }))
    }
    this.render()
  }

  get response(): string | undefined {
    return shownResponse(responseChoices(this.rows.map((r) => r.item)), this.wanted)
  }

  setResponse(status: string | undefined): void {
    if (status === this.wanted) return
    this.wanted = status
    this.render()
  }

  private render() {
    const title = `<div class="lb-ex-h">${esc(this.o.title ?? 'Examples')}</div>`
    if (!this.rows.length) {
      this.root.innerHTML = `${title}<p class="lb-ex-none">${esc(this.empty)}</p>`
      return
    }
    const ps: PartsState = {
      more: this.more,
      expanded: this.o.expanded ?? readStyle().examplesExpanded,
      uid: this.uid,
      act: 'pretty-ex',
    }
    const keys = rowKeys(this.rows)
    const choices = responseChoices(this.rows.map((r) => r.item))
    const shown = shownResponse(choices, this.wanted)
    const go = !!this.o.go
    const lb = this.o.placeLabel
    const row = (r: Row, i: number) => {
      const on = this.marked !== undefined && r.item.where === this.marked ? ' lb-ex-on' : ''
      const at = go ? ` data-i="${i}"` : ''
      if (!r.pair)
        return `<section class="lb-ex-i${on}"${at}>${headHtml(r.item, go, i, lb)}${partsHtml(r.item.parts, i, 'after', keys[i]!, ps)}</section>`
      const p = r.pair
      const st = STATUS_WORD[p.status] ? `<span class="lb-ex-st lb-ex-st-${p.status}">${STATUS_WORD[p.status]}</span>` : ''
      const content =
        p.status === 'changed'
          ? `<div class="lb-ex-sides"><div class="lb-ex-side" data-side="before"><span class="lb-ex-sl">before</span>${partsHtml(p.before!.parts, i, 'before', keys[i]!, ps)}</div><div class="lb-ex-side" data-side="after"><span class="lb-ex-sl">after</span>${partsHtml(p.after!.parts, i, 'after', keys[i]!, ps)}</div></div>`
          : partsHtml(r.item.parts, i, p.after ? 'after' : 'before', keys[i]!, ps)
      return `<section class="lb-ex-i lb-ex-${p.status}${on}"${at}>${headHtml(r.item, go, i, lb, st)}${content}</section>`
    }
    const body = exampleSections(this.rows, (r) => r.item)
      .map((sec) => {
        const head =
          sec.kind === 'response'
            ? responsesHead(choices, shown, this.wanted, this.o.picker !== false)
            : sec.heading
              ? `<div class="lb-ex-sh"><span class="lb-ex-sn">${esc(sec.heading)}</span></div>`
              : ''
        const rows = sec.rows
          .filter(({ row: r }) => sec.kind !== 'response' || placeOf(r.item).status === shown)
          .map(({ row: r, i }) => row(r, i))
          .join('')
        return `<div class="lb-ex-sec" data-sec="${sec.kind}">${head}${rows}</div>`
      })
      .join('')
    this.root.classList.toggle('lb-ex-diff', this.diff)
    this.root.innerHTML = `${title}${body}`
  }

  private onClick = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement
    const pick = t.closest<HTMLElement>('[data-act="ex-resp"]')
    if (pick && this.root.contains(pick)) {
      const status = pick.dataset.status ?? ''
      const focused = document.activeElement === pick
      this.wanted = status
      this.render()
      if (focused) this.root.querySelector<HTMLElement>(`[data-act="ex-resp"][data-status="${CSS.escape(status)}"]`)?.focus()
      const where = this.rows.find((r) => placeOf(r.item).status === status)?.item.where
      this.emit('pick', { where, status })
      return
    }
    const tg = t.closest<HTMLElement>('[data-act="pretty-ex"]')
    if (tg && this.root.contains(tg)) {
      // Show pretty / Collapse: the reader's choice for this value, kept across draws and new items
      const focused = document.activeElement === tg
      const controls = tg.getAttribute('aria-controls') ?? ''
      setExampleOpen(this.more, tg.dataset.key ?? '', tg.getAttribute('aria-expanded') !== 'true')
      this.render()
      if (focused) this.root.querySelector<HTMLElement>(`[data-act="pretty-ex"][aria-controls="${CSS.escape(controls)}"]`)?.focus()
      return
    }
    const cp = t.closest<HTMLElement>('[data-act="copy-ex"]')
    if (!cp) {
      // an example leads to its line: its place label, or the example itself when no text is being selected
      const sec = this.o.go ? t.closest<HTMLElement>('.lb-ex-i[data-i]') : null
      const sel = typeof getSelection === 'function' ? getSelection() : null
      if (!sec || (!t.closest('[data-act="go-ex"]') && sel && !sel.isCollapsed)) return
      const i = Number(sec.dataset.i)
      const r = this.rows[i]
      if (!r) return
      const where = r.item.where
      let index = 0
      for (let k = 0; k < i; k++) if (this.rows[k]!.item.where === where) index++
      this.emit('go', { item: r.item, where, index })
      return
    }
    const r = this.rows[Number(cp.dataset.i)]
    if (!r) return
    const item = (cp.dataset.side === 'before' ? r.pair?.before : (r.pair?.after ?? r.item)) ?? r.item
    const part = item.parts[Number(cp.dataset.p)]
    if (!part) return
    this.emit('copy', { item, part })
    try {
      void navigator.clipboard?.writeText(part.pretty ?? part.value).then(
        () => {
          cp.textContent = 'Copied'
          setTimeout(() => {
            cp.textContent = 'Copy'
          }, 1200)
        },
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
    for (const f of this.offCtl) f()
    this.offCtl = []
    this.link?.destroy()
    this.offStyle?.()
    this.root.removeEventListener('click', this.onClick)
    this.root.remove()
    this.listeners.clear()
    if (this.standalone) {
      this.standalone.classList.remove('av-root', 'av-examples-root')
      delete this.standalone.dataset.theme
    }
  }
}

/**
 * @internal an examples block and a controller: the block shows the open entry's examples (`show`, deduplicated), the
 * response the controller's lines show (a switch) is the one its Responses section shows, and a response picked in the
 * block is picked in the lines (listed responses: the block's own selector)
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
    this.offs = [ctl.on('response', apply), block.on('pick', (p) => void ctl.pickResponse(p.status))]
    if (ctl.followed) apply(ctl.responses)
  }

  /** show the open entry's examples (again when the document was reloaded: `force`); `entry`: another one */
  show(force = false, entry: string | undefined = this.ctl.loaded ? this.ctl.entry : undefined): void {
    const mode = this.ctl.mode
    if (!force && this.shown.entry === entry && this.shown.mode === mode) return
    // another entry: its first response, until the lines say which one they show
    if (entry !== this.shown.entry) this.block.setResponse(undefined)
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
