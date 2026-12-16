import type { ApiInput, DiffType } from '../core/types'
import { SCROLL_MODES, type ScrollMode, type ScrollOption, type ScrollOptions } from '../lines/minimap'
import { zoomOf } from '../lines/preview'
import { AUTO_MAX, type ScrollHeight } from '../lines/scroller'
import { exampleFormatOf } from '../lines/style'
import type { ChangeMarks } from '../lines/model'
import type { FileEntryInput, FileSetCompareInput, FileSetInput } from '../core/sets'
import { createSession, type Mode, type Session, type SessionInput } from '../session/session'
import { type HistoryProvider, sessionEnding } from '../session/history'
import { createEmbed, type Embed, type EmbedEvents } from './embed'
import type { EntryActions } from './actions'
import type { LinkRule } from '../core/link-rules'
import type { LinkOptions } from './links'
import { createViewer, type ExamplesAt, type Layout, type Theme, type Viewer, type ViewerEvents } from './viewer'

const input = (v: string): ApiInput => ({ url: v })

/** attributes the shell cannot change in place: the shell is made again */
const RECREATE = new Set(['routing', 'worker', 'show-schemas', 'expand', 'show-unchanged', 'disable-keys', 'example-format'])
/** a length attribute: digits are px, anything else a CSS length */
const lengthOf = (v: string | null): number | string | undefined =>
  v === null || v === '' ? undefined : /^\d+(\.\d+)?$/.test(v) ? Number(v) : v
/** the embed's `height` ('auto' or 'fill') and `max-height` (digits are px) attributes */
const sizeAttrs = (a: (n: string) => string | null): { height?: ScrollHeight; maxHeight?: number | string } => {
  const h = a('height')
  const m = lengthOf(a('max-height'))
  return { ...(h === 'fill' || h === 'auto' ? { height: h } : {}), ...(m !== undefined ? { maxHeight: m } : {}) }
}
/** attributes that load the document again */
const RELOAD = new Set(['src', 'before', 'after', 'before-label', 'after-label'])

const list = (v: string | null) =>
  v
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
const flag = (v: string | null, dflt: boolean) => (v === null ? dflt : v !== 'false')
/** a boolean attribute (every one defaults to false): present is true, except `"false"` */
const boolAttr = (el: Element, name: string): boolean => {
  const v = el.getAttribute(name)
  return v !== null && v !== 'false'
}
/**
 * the `scroll` attribute: 'preview', 'standard', 'none' or 'style'; anything else (or none) follows the page-wide
 * viewer style, else the shell's default
 */
const scrollOf = (v: string | null): ScrollMode | 'style' | undefined =>
  SCROLL_MODES.includes(v as ScrollMode) || v === 'style' ? (v as ScrollMode | 'style') : undefined
/** the attributes that make the `scroll` option */
const SCROLL_ATTRS = ['scroll', 'scroll-width', 'scroll-zoom', 'scroll-zoom-controls']
/** the change-marks attribute: 'added-removed', else (absent or another value) 'changed' */
const changeMarksOf = (v: string | null): ChangeMarks => (v === 'added-removed' ? 'added-removed' : 'changed')
/**
 * The `scroll` option of the attributes: `scroll` (the mode), `scroll-width` (px), `scroll-zoom` ('auto', 'fit' or px
 * per line), `scroll-zoom-controls` (present: on). A mode alone is the mode; undefined: none set (the page-wide style's).
 */
function scrollAttrs(a: (n: string) => string | null): ScrollOption | undefined {
  const mode = scrollOf(a('scroll'))
  const w = lengthOf(a('scroll-width'))
  const o: ScrollOptions = {}
  if (typeof w === 'number' && w > 0) o.width = w
  const zoom = zoomOf(a('scroll-zoom'))
  if (zoom !== undefined) o.zoom = zoom
  if (a('scroll-zoom-controls') !== null) o.zoomControls = flag(a('scroll-zoom-controls'), true)
  if (!Object.keys(o).length) return mode
  return { mode: mode ?? 'style', ...o }
}

/**
 * `<api-viewer src="spec.yaml">`, `<api-viewer before="a.yaml" after="b.yaml" layout="inline" filters="breaking,risky">`:
 * the main shell (layout axes `sidebar`, `pane`, `examples`). With a `pointer` attribute the embedded shell:
 * `<api-viewer src="spec.yaml" pointer="#/paths/~1pets/get">` draws that operation's lines only, as tall as they are
 * up to `max-height` (default 80vh; px or a CSS length), or filling the element with `height="fill"`.
 * `changes-bar="false"`: the main shell without the changes bar above an entry's lines (the embed has none).
 * `link-rules='[{"pattern":"\\bBLR-\\d+\\b","href":"https://yt.example.com/issue/$0"}]'` (a JSON array; the
 * `linkRules` property wins while set) links ticket ids in descriptions; `disable-schema-links` keeps code spans from
 * linking to schemas. Both apply in place.
 * Attributes take URLs; several whitespace-separated URLs are several files, one workspace
 * (`<api-viewer src="petstore.yaml common.yaml">`; `before` / `after` two sets compared file by file, `pointer` an
 * address such as `petstore#/paths/~1pets/get`). The `session` property shares a session between elements (and takes
 * objects, SDL or `.proto` sources through `createSession`). Every attribute is observed; changes are applied once
 * per microtask.
 */
// Importing the package must not need a DOM (server rendering, Node scripts that use the headless session): without
// HTMLElement the class extends a placeholder, and defineApiViewer() is the only thing that needs the real one.
const ElementBase = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement

/** the element's events: the shell's event as `detail` */
export interface ApiViewerElementEventMap extends HTMLElementEventMap {
  'av-ready': CustomEvent<ViewerEvents['ready'] | EmbedEvents['ready']>
  'av-error': CustomEvent<ViewerEvents['error'] | EmbedEvents['error']>
  /** the viewer moved (the viewer only) */
  'av-navigate': CustomEvent<ViewerEvents['navigate']>
  'av-action': CustomEvent<ViewerEvents['action'] | EmbedEvents['action']>
  /** cancelable: `preventDefault()` on a description link keeps the browser from following it */
  'av-link': CustomEvent<ViewerEvents['link'] | EmbedEvents['link']>
  /** `c` on a change of the changes bar's list: where it is (the viewer only) */
  'av-copy-path': CustomEvent<ViewerEvents['copyPath']>
  /** history mode started, changed or ended (the `history` property's versions) */
  'av-history': CustomEvent<ViewerEvents['history'] | EmbedEvents['history']>
}

export class ApiViewerElement extends ElementBase {
  static observedAttributes = [
    'src',
    'before',
    'after',
    'before-label',
    'after-label',
    'pointer',
    'mode',
    'layout',
    'disable-word-diff',
    'change-marks',
    'theme',
    'filters',
    'pane',
    'hide-sidebar',
    'examples',
    'example-format',
    'show-unchanged',
    'show-schemas',
    'show-links',
    'expand',
    'routing',
    'worker',
    'disable-keys',
    'scroll',
    'scroll-width',
    'scroll-zoom',
    'scroll-zoom-controls',
    'height',
    'max-height',
    'sidebar-width',
    'stack-max-width',
    'hide-changes-bar',
    'hide-compact-toolbar',
    'link-rules',
    'disable-schema-links',
  ]
  /** a listener of one of the element's events gets its `detail` typed (`ApiViewerElementEventMap`) */
  override addEventListener<K extends keyof ApiViewerElementEventMap>(
    type: K,
    listener: (this: ApiViewerElement, ev: ApiViewerElementEventMap[K]) => unknown,
    options?: boolean | AddEventListenerOptions,
  ): void
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void
  override addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void {
    super.addEventListener(type, listener, options)
  }
  override removeEventListener<K extends keyof ApiViewerElementEventMap>(
    type: K,
    listener: (this: ApiViewerElement, ev: ApiViewerElementEventMap[K]) => unknown,
    options?: boolean | EventListenerOptions,
  ): void
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void
  override removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void {
    super.removeEventListener(type, listener, options)
  }

  /** the main shell (no `pointer` attribute) */
  viewer?: Viewer
  /** the embedded shell (a `pointer` attribute) */
  embed?: Embed
  private shared?: Session
  private ownSession?: Session
  private dirty = new Set<string>()
  private queued = false
  private loadedKey = ''

  /** the session drawn; set one to share it with other elements or shells (it is never destroyed by the element) */
  get session(): Session | undefined {
    return this.shared ?? this.ownSession
  }
  set session(s: Session | undefined) {
    if (s === this.shared) return
    this.shared = s
    if (this.isConnected) this.recreate()
  }

  private given?: FileSetInput | FileSetCompareInput | FileEntryInput
  private givenSeq = 0
  /**
   * File sets as data (they cannot be attributes): `{ set, read?, limits? }`, two sets `{ before, after, labels? }`, or
   * an embed's `{ entry, read }`; wins over `src` / `before` / `after`. Loaded into the element's own session.
   */
  get set(): FileSetInput | FileSetCompareInput | FileEntryInput | undefined {
    return this.given
  }
  set set(v: FileSetInput | FileSetCompareInput | FileEntryInput | undefined) {
    if (v === this.given) return
    this.given = v
    this.givenSeq++
    if (this.viewer || this.embed) this.load()
  }

  private hist?: HistoryProvider
  /**
   * the host's versions of an entry or of the document (data: it cannot be an attribute): the History tab and history
   * mode; set and unset in place. Its changes are the `av-history` event.
   */
  get history(): HistoryProvider | undefined {
    return this.hist
  }
  set history(v: HistoryProvider | undefined) {
    if (v === this.hist) return
    this.hist = v
    this.viewer?.setHistory(v)
    this.embed?.setHistory(v)
  }

  private acts?: EntryActions
  /** a host's buttons on each entry (data: they cannot be attributes); a press is the `av-action` event */
  get actions(): EntryActions | undefined {
    return this.acts
  }
  set actions(v: EntryActions | undefined) {
    this.acts = v
    this.viewer?.setActions(v)
    this.embed?.setActions(v)
  }

  private rulesGiven?: readonly LinkRule[]
  /** link rules as data; wins over the `link-rules` attribute (a JSON array) while set */
  get linkRules(): readonly LinkRule[] | undefined {
    return this.rulesGiven
  }
  set linkRules(v: readonly LinkRule[] | undefined) {
    if (v === this.rulesGiven) return
    this.rulesGiven = v
    this.applyLinks()
  }

  /** set by the shell's `link` listener: the host cancelled `av-link` (owned here, so it survives every setLinks) */
  private linkTaken = false
  /** the `link-rules` text last read, and its rules (a bad one is reported once, then reads as none) */
  private rulesText: string | null = null
  private rulesParsed: readonly LinkRule[] | undefined
  /** the rules: the property, else the attribute's JSON */
  private rulesOf(): readonly LinkRule[] | undefined {
    if (this.rulesGiven) return this.rulesGiven
    const text = this.getAttribute('link-rules')
    if (text === this.rulesText) return this.rulesParsed
    this.rulesText = text
    this.rulesParsed = undefined
    if (text === null || text.trim() === '') return undefined
    let v: unknown
    try {
      v = JSON.parse(text)
    } catch (err) {
      this.linkProblem(`link-rules is not JSON: ${err instanceof Error ? err.message : String(err)}`)
      return undefined
    }
    if (!Array.isArray(v)) {
      this.linkProblem('link-rules is not a JSON array')
      return undefined
    }
    return (this.rulesParsed = v as LinkRule[])
  }
  private linkProblem(message: string): void {
    // after the shell is made and the listeners added (the shell reports its own problems in a microtask too)
    queueMicrotask(() => this.dispatchEvent(new CustomEvent('av-error', { detail: { kind: 'link-rule', message } })))
  }
  /**
   * The shell's whole link options, made again on every change: `setLinks` replaces them, so `onClick` always goes
   * with the rules (cancelling `av-link` keeps working after `link-rules` changes)
   */
  private linkOptions(): LinkOptions {
    const rules = this.rulesOf()
    return {
      onClick: () => this.linkTaken,
      ...(rules ? { rules } : {}),
      ...(boolAttr(this, 'disable-schema-links') ? { disableSchemaLinks: true } : {}),
    }
  }
  private applyLinks(): void {
    if (!this.viewer && !this.embed) return
    const links = this.linkOptions()
    this.viewer?.setLinks(links)
    this.embed?.setLinks(links)
  }

  connectedCallback(): void {
    if (!this.style.display) this.style.display = 'block'
    if (!this.viewer && !this.embed) this.recreate()
  }

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    if (old === value || (!this.viewer && !this.embed)) return
    this.dirty.add(name)
    if (this.queued) return
    this.queued = true
    queueMicrotask(() => this.flush())
  }

  /** apply the attribute changes of this task at once (setting `before` then `after` loads once) */
  private flush(): void {
    this.queued = false
    const d = this.dirty
    this.dirty = new Set()
    if (!this.isConnected) return
    const embedNow = this.hasAttribute('pointer')
    if ((embedNow && !this.embed) || (!embedNow && !this.viewer) || [...d].some((n) => RECREATE.has(n))) {
      this.recreate(d.has('worker'))
      return
    }
    const a = (n: string) => this.getAttribute(n)
    if (this.viewer) {
      const v = this.viewer
      if (d.has('layout') && a('layout')) v.setLayout(a('layout') as Layout)
      if (d.has('disable-word-diff')) v.setWordDiff(!boolAttr(this, 'disable-word-diff'))
      if (d.has('change-marks')) v.setChangeMarks(changeMarksOf(a('change-marks')))
      if (d.has('theme') && a('theme')) v.setTheme(a('theme') as Theme)
      if (d.has('filters')) v.setFilters((list(a('filters')) ?? []) as DiffType[])
      if (d.has('pane')) v.setPane(a('pane') === 'stacked' ? 'stacked' : 'single')
      if (d.has('hide-sidebar')) v.setSidebar(!boolAttr(this, 'hide-sidebar'))
      if (d.has('examples')) v.setExamples((a('examples') as ExamplesAt) ?? 'style')
      if (d.has('mode') && a('mode')) v.navigate({ mode: a('mode') as Mode })
      if (SCROLL_ATTRS.some((n) => d.has(n))) v.setScroll(scrollAttrs(a) ?? 'style')
      if (d.has('sidebar-width') && typeof lengthOf(a('sidebar-width')) === 'number')
        v.setSidebarWidth(lengthOf(a('sidebar-width')) as number)
      if (d.has('stack-max-width')) v.setStackMaxWidth(lengthOf(a('stack-max-width')))
      if (d.has('hide-changes-bar')) v.setChangesBar(!boolAttr(this, 'hide-changes-bar'))
      if (d.has('hide-compact-toolbar')) v.setCompactToolbar(!boolAttr(this, 'hide-compact-toolbar'))
      if (d.has('show-links')) v.setShowLinks(boolAttr(this, 'show-links'))
    }
    if (this.embed) {
      const e = this.embed
      if (d.has('layout') && a('layout')) e.setLayout(a('layout') as Layout)
      if (d.has('disable-word-diff')) e.setWordDiff(!boolAttr(this, 'disable-word-diff'))
      if (d.has('change-marks')) e.setChangeMarks(changeMarksOf(a('change-marks')))
      if (d.has('theme') && a('theme')) e.setTheme(a('theme') as Theme)
      if (d.has('mode') && a('mode')) e.setMode(a('mode') as Mode)
      if (SCROLL_ATTRS.some((n) => d.has(n))) e.setScroll(scrollAttrs(a) ?? 'style')
      if (d.has('height') || d.has('max-height')) e.setSize({ height: 'auto', maxHeight: AUTO_MAX, ...sizeAttrs(a) })
      if (d.has('show-links')) e.setShowLinks(boolAttr(this, 'show-links'))
      if (d.has('pointer')) void e.setPointer(a('pointer') ?? '')
      if (d.has('examples') || d.has('filters') || d.has('stack-max-width')) {
        this.recreate()
        return
      }
    }
    if (d.has('link-rules') || d.has('disable-schema-links')) this.applyLinks()
    if ([...d].some((n) => RELOAD.has(n))) this.load()
  }

  /** the input the attributes name */
  private inputOf(): SessionInput | undefined {
    if (this.given) return this.given
    const before = this.getAttribute('before')
    const after = this.getAttribute('after')
    const src = this.getAttribute('src')
    const labels: [string, string] = [this.getAttribute('before-label') ?? 'before', this.getAttribute('after-label') ?? 'after']
    // whitespace-separated URLs: several files, one workspace (a comparison of two sets of files)
    const urls = (v: string) => v.trim().split(/\s+/)
    if (before && after) {
      const [b, a] = [urls(before), urls(after)]
      if (b.length > 1 || a.length > 1) return { before: b.map((url) => ({ url })), after: a.map((url) => ({ url })), labels }
      return { before: input(before), after: input(after), labels }
    }
    if (src) {
      const u = urls(src)
      return u.length > 1 ? { files: u.map((url) => ({ url })) } : input(src)
    }
    return undefined
  }

  /** load the attributes' document into the element's own session (a shared session is the host's to load) */
  private load(): void {
    if (this.shared || !this.ownSession) return
    const inp = this.inputOf()
    const key = this.given ? `set ${this.givenSeq}` : JSON.stringify(inp ?? null)
    if (!inp || key === this.loadedKey) return
    this.loadedKey = key
    void this.ownSession.load(inp).catch(() => undefined)
  }

  /** make the shell again (and the own session when the worker option changed or none exists) */
  private recreate(newWorker = false): void {
    this.teardown(newWorker)
    const a = (n: string) => this.getAttribute(n)
    if (!this.shared && !this.ownSession) {
      // worker="auto": the page when the worker cannot start; a factory comes from setWorkerFactory
      this.ownSession = createSession(undefined, { worker: a('worker') === 'auto' ? 'auto' : flag(a('worker'), true) })
      this.loadedKey = ''
    }
    const session = this.session!
    const theme = (a('theme') as Theme) ?? undefined
    const mode = (a('mode') as Mode) ?? undefined
    const examples = (a('examples') as ExamplesAt) ?? undefined
    // an unknown value is ignored (the style's, else the default)
    const exampleFormat = exampleFormatOf(a('example-format'))
    // a description link: `av-link` (cancelable) first; preventDefault() on it keeps the browser from following it
    const links = this.linkOptions()
    if (this.hasAttribute('pointer')) {
      this.embed = createEmbed(this, {
        session,
        pointer: a('pointer') ?? '',
        ...(mode ? { mode } : {}),
        layout: (a('layout') as Layout) ?? undefined,
        disableWordDiff: boolAttr(this, 'disable-word-diff'),
        changeMarks: changeMarksOf(a('change-marks')),
        theme,
        showUnchanged: boolAttr(this, 'show-unchanged'),
        ...(examples ? { examples } : {}),
        ...(exampleFormat ? { exampleFormat } : {}),
        expand: (a('expand') as 'none' | 'all' | 'first') ?? undefined,
        ...(a('show-schemas') !== null ? { showSchemas: boolAttr(this, 'show-schemas') } : {}),
        showLinks: boolAttr(this, 'show-links'),
        ...(lengthOf(a('stack-max-width')) !== undefined ? { stackMaxWidth: lengthOf(a('stack-max-width')) } : {}),
        ...(scrollAttrs(a) ? { scroll: scrollAttrs(a) } : {}),
        ...sizeAttrs(a),
        links,
        ...(this.acts ? { actions: this.acts } : {}),
        ...(this.hist ? { history: this.hist } : {}),
      })
      this.embed.on('history', (e) => this.dispatchEvent(new CustomEvent('av-history', { detail: e })))
      this.embed.on('ready', (e) => this.dispatchEvent(new CustomEvent('av-ready', { detail: e })))
      this.embed.on('error', (e) => this.dispatchEvent(new CustomEvent('av-error', { detail: e })))
      this.embed.on('action', (e) => this.dispatchEvent(new CustomEvent('av-action', { detail: e })))
      this.embed.on('link', (e) => (this.linkTaken = !this.dispatchEvent(new CustomEvent('av-link', { detail: e, cancelable: true }))))
    } else {
      this.viewer = createViewer(this, {
        session,
        layout: (a('layout') as Layout) ?? undefined,
        disableWordDiff: boolAttr(this, 'disable-word-diff'),
        changeMarks: changeMarksOf(a('change-marks')),
        theme,
        filters: list(a('filters')) as DiffType[] | undefined,
        routing: (a('routing') as 'hash' | 'none') ?? 'none',
        pane: a('pane') === 'stacked' ? 'stacked' : 'single',
        hideSidebar: boolAttr(this, 'hide-sidebar'),
        ...(examples ? { examples } : {}),
        ...(exampleFormat ? { exampleFormat } : {}),
        showUnchanged: boolAttr(this, 'show-unchanged'),
        expand: (a('expand') as 'none' | 'all' | 'first') ?? undefined,
        ...(a('show-schemas') !== null ? { showSchemas: boolAttr(this, 'show-schemas') } : {}),
        showLinks: boolAttr(this, 'show-links'),
        disableKeys: boolAttr(this, 'disable-keys'),
        ...(scrollAttrs(a) ? { scroll: scrollAttrs(a) } : {}),
        ...(typeof lengthOf(a('sidebar-width')) === 'number' ? { sidebarWidth: lengthOf(a('sidebar-width')) as number } : {}),
        ...(lengthOf(a('stack-max-width')) !== undefined ? { stackMaxWidth: lengthOf(a('stack-max-width')) } : {}),
        hideChangesBar: boolAttr(this, 'hide-changes-bar'),
        hideCompactToolbar: boolAttr(this, 'hide-compact-toolbar'),
        links,
        ...(this.acts ? { actions: this.acts } : {}),
        ...(this.hist ? { history: this.hist } : {}),
      })
      this.viewer.on('history', (e) => this.dispatchEvent(new CustomEvent('av-history', { detail: e })))
      this.viewer.on('ready', (e) => this.dispatchEvent(new CustomEvent('av-ready', { detail: e })))
      this.viewer.on('error', (e) => this.dispatchEvent(new CustomEvent('av-error', { detail: e })))
      this.viewer.on('action', (e) => this.dispatchEvent(new CustomEvent('av-action', { detail: e })))
      this.viewer.on('navigate', (e) => this.dispatchEvent(new CustomEvent('av-navigate', { detail: e })))
      this.viewer.on('link', (e) => (this.linkTaken = !this.dispatchEvent(new CustomEvent('av-link', { detail: e, cancelable: true }))))
      this.viewer.on('copyPath', (e) => this.dispatchEvent(new CustomEvent('av-copy-path', { detail: e })))
      if (mode) this.viewer.on('ready', () => this.viewer?.navigate({ mode }))
    }
    this.load()
  }

  /** drop the shell (and the own session with `dropSession`) */
  private teardown(dropSession: boolean): void {
    // the own session goes with the shell: history mode restores nothing into it (D-28)
    if ((dropSession || this.shared) && this.ownSession) sessionEnding(this.ownSession)
    this.viewer?.destroy()
    this.viewer = undefined
    this.embed?.destroy()
    this.embed = undefined
    if ((dropSession || this.shared) && this.ownSession) {
      this.ownSession.destroy()
      this.ownSession = undefined
      this.loadedKey = ''
    }
  }

  disconnectedCallback(): void {
    // a move in the DOM (disconnect and connect in one task) keeps the shell
    queueMicrotask(() => {
      if (this.isConnected) return
      this.teardown(true)
    })
  }
}

export function defineApiViewer(tag = 'api-viewer'): void {
  // no DOM (a server render, a Node script): nothing to register
  if (typeof customElements === 'undefined') return
  if (!(ApiViewerElement.prototype instanceof HTMLElement))
    throw new Error('api-doc-viewer: the package was imported before HTMLElement existed, so <api-viewer> cannot be registered')
  if (!customElements.get(tag)) customElements.define(tag, ApiViewerElement)
}
