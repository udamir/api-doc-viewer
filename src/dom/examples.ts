/**
 * The examples block: an entry's examples (request and response bodies, message
 * payloads and headers; generated from the schema where the document has none) with a picker over the places they
 * belong to, and in a comparison both sides' examples paired (added, removed, changed, unchanged). Fed by a session
 * (`show(entry, mode)`) or by data (`setItems`).
 */
import { type ExampleItem, type ExamplePair, type ExamplePart, ExamplePartView, pairExamples, type PartsState } from '../lines/examples'
import { setExampleOpen } from '../lines/render'
import { onStyle, readStyle } from '../lines/style'
import type { Mode, Session } from '../session/session'
import { esc } from './html'

export type Theme = 'light' | 'dark' | 'system'

export interface ExamplesOptions {
  /** with it, `show(entry, mode)` asks the session for the entry's examples */
  session?: Session
  /** documentation examples to show at once */
  items?: ExampleItem[]
  /** both sides of a comparison to show at once */
  diff?: { before: ExampleItem[]; after: ExampleItem[] }
  theme?: Theme
  /** a picker over the places examples belong to (Request, 200 OK · application/json, …) when there are two or more (default true) */
  picker?: boolean
  /** the heading (default "Examples") */
  title?: string
  /**
   * each example leads to its line: its place label is a button and a click on the example (not on Copy, not a text
   * selection) emits `go` (the examples column beside a stack)
   */
  go?: boolean
  /** the text of an example's place label (default: the place as it is, `Request body · application/json · required`) */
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
  /** the picker changed (undefined: all places) */
  pick: { where: string | undefined }
  /** an example was clicked (option `go`): its place, and which example of that place it is */
  go: { item: ExampleItem; where: string; index: number }
}

export interface ExamplesBlock {
  readonly root: HTMLElement
  /** show an entry's examples (needs a session); undefined: nothing */
  show(entry: string | undefined, mode?: Mode): Promise<void>
  setItems(items: ExampleItem[] | { before: ExampleItem[]; after: ExampleItem[] }): void
  setTheme(theme: Theme): void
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

function headHtml(x: ExampleItem, go = false, i = 0, label?: (where: string) => string): string {
  const w = esc((x.where && label ? label(x.where) : x.where) || 'Example')
  return `${go ? `<button type="button" class="lb-ex-w lb-ex-go" data-act="go-ex" data-i="${i}" title="Show in the lines">${w}</button>` : `<div class="lb-ex-w">${w}</div>`}${x.title || x.generated ? `<div class="lb-ex-t">${x.title ? esc(x.title) : ''}${x.generated ? '<span class="lb-ex-g">generated</span>' : ''}</div>` : ''}${x.description ? `<p class="lb-ex-d">${esc(x.description)}</p>` : ''}`
}

class ExamplesPart implements ExamplesBlock {
  readonly root: HTMLElement
  private rows: Row[] = []
  private where: string | undefined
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
    this.setTheme(o.theme ?? 'system')
    if (o.diff) this.setItems(o.diff)
    else this.setItems(o.items ?? [])
  }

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
    if (this.where !== undefined && !this.rows.some((r) => r.item.where === this.where)) this.where = undefined
    this.render()
  }

  private render() {
    const title = `<div class="lb-ex-h">${esc(this.o.title ?? 'Examples')}</div>`
    if (!this.rows.length) {
      this.root.innerHTML = `${title}<p class="lb-ex-none">${esc(this.empty)}</p>`
      return
    }
    const places = [...new Set(this.rows.map((r) => r.item.where))]
    const picker =
      this.o.picker !== false && places.length > 1
        ? `<div class="lb-ex-pick" role="tablist">${[undefined, ...places]
            .map(
              (w) =>
                `<button type="button" role="tab" class="${w === this.where ? 'av-on' : ''}" aria-selected="${w === this.where}"${w === undefined ? '' : ` data-where="${esc(w)}"`}>${esc(w === undefined ? 'All' : w || 'Example')}</button>`,
            )
            .join('')}</div>`
        : ''
    const ps: PartsState = {
      more: this.more,
      expanded: this.o.expanded ?? readStyle().examplesExpanded,
      uid: this.uid,
      act: 'pretty-ex',
    }
    const keys = rowKeys(this.rows)
    const body = this.rows
      .map((r, i) => {
        if (this.where !== undefined && r.item.where !== this.where) return ''
        const go = !!this.o.go
        const on = this.marked !== undefined && r.item.where === this.marked ? ' lb-ex-on' : ''
        const at = go ? ` data-i="${i}"` : ''
        const lb = this.o.placeLabel
        if (!r.pair)
          return `<section class="lb-ex-i${on}"${at}>${headHtml(r.item, go, i, lb)}${partsHtml(r.item.parts, i, 'after', keys[i]!, ps)}</section>`
        const p = r.pair
        const st = STATUS_WORD[p.status] ? `<span class="lb-ex-st lb-ex-st-${p.status}">${STATUS_WORD[p.status]}</span>` : ''
        const head = headHtml(r.item, go, i, lb).replace(go ? '</button>' : '</div>', `${go ? '</button>' : ''}${st}${go ? '' : '</div>'}`)
        const content =
          p.status === 'changed'
            ? `<div class="lb-ex-sides"><div class="lb-ex-side" data-side="before"><span class="lb-ex-sl">before</span>${partsHtml(p.before!.parts, i, 'before', keys[i]!, ps)}</div><div class="lb-ex-side" data-side="after"><span class="lb-ex-sl">after</span>${partsHtml(p.after!.parts, i, 'after', keys[i]!, ps)}</div></div>`
            : partsHtml(r.item.parts, i, p.after ? 'after' : 'before', keys[i]!, ps)
        return `<section class="lb-ex-i lb-ex-${p.status}${on}"${at}>${head}${content}</section>`
      })
      .join('')
    this.root.classList.toggle('lb-ex-diff', this.diff)
    this.root.innerHTML = `${title}${picker}${body}`
  }

  private onClick = (ev: MouseEvent) => {
    const t = ev.target as HTMLElement
    const pick = t.closest<HTMLElement>('.lb-ex-pick button')
    if (pick) {
      this.where = pick.dataset.where
      this.render()
      this.emit('pick', { where: this.where })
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

/** an examples block: an entry's examples from a session, or examples given as data */
export function createExamples(host: HTMLElement, options: ExamplesOptions = {}): ExamplesBlock {
  return new ExamplesPart(host, options)
}
