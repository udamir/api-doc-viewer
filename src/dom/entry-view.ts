/**
 * The entry view: the open entry's lines, as the controller says (its entry and mode, the layout, the change-type
 * filters, hide unchanged, the theme), streamed from the session. A document entry is one stack (its parts, then every
 * entry of the API), a Protobuf file has what it declares stacked under its lines. It is what previous / next change
 * and `revealChange` act on, and the lines whose response the examples follow. The main shell's single pane is one.
 */
import { messageOf } from '../core/errors'
import { DIFF_TYPES } from '../core/diff-types'
import type { EntryRef } from '../core/types'
import type { ScrollOption } from '../lines/minimap'
import type { ScrollHeight } from '../lines/scroller'
import type { ExampleFormat } from '../lines/style'
import type { LinesView, LinesViewOptions } from '../lines/view'
import { type Controller, type ControllerImpl, implOf, type LinesTarget, until } from './controller'
import type { StackOptions } from './stack'
import { EntryPane, type EntryPaneHooks, type EntryPaneHost } from './viewer/entry-pane'

/**
 * where an entry view puts examples: as the viewer style says, beside or after each section ('block'), behind a tab
 * on each section ('tab'), in its own panel ('sidebar'; 'panel' is its earlier name), or with no place of its own (a
 * host shows them). An earlier 'inline' (in the lines, no longer offered) is read as 'block'.
 */
export type EntryViewExamples = 'style' | 'block' | 'tab' | 'sidebar' | 'panel' | 'external'

export interface EntryViewOptions {
  controller: Controller
  /** the scrollbar beside the lines (as `LinesViewOptions.scroll`; default: the viewer style's, else 'preview') */
  scroll?: ScrollOption
  /**
   * examples: 'style' (default) as the page-wide viewer style says (else 'block'), 'block' beside or after each
   * section, 'tab' behind a Schema | Example tab on each section, 'sidebar' in the view's own panel beside them,
   * 'external' out of the lines with no panel (a host's examples block shows them: `createExamples(host, { controller })`)
   */
  examples?: EntryViewExamples
  /** 'fill' (default): the view fills its host, which gives it a height; 'auto': as tall as its lines up to `maxHeight` */
  height?: ScrollHeight
  maxHeight?: number | string
  /** a document entry's stack lists schemas and types too, or only what a client calls (unset = the format's default: off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf) */
  showSchemas?: boolean | undefined
  /** a document entry's stack is grouped as this outline grouping (default the outline's first) */
  grouping?: string
  /**
   * how examples show a JSON value: 'json' or 'yaml' always (no toggle), 'json-yaml' / 'yaml-json' a JSON | YAML
   * toggle that starts on JSON / on YAML. Default: the page-wide viewer style's `exampleFormat`, else 'json-yaml'.
   */
  exampleFormat?: ExampleFormat
}

export interface EntryViewEvents {
  /** the open entry's lines were drawn (`view`), or closed (undefined) */
  lines: { entry: string | undefined; view: LinesView | undefined }
  error: { message: string }
}

export interface EntryView {
  readonly root: HTMLElement
  /** the open entry's lines view (undefined: none open, or a document entry: a stack of views) */
  readonly lines: LinesView | undefined
  setScroll(scroll: ScrollOption): void
  setExamples(examples: EntryViewExamples): void
  /** open (or close) every line that can open */
  expandAll(): void
  collapseAll(): void
  on<E extends keyof EntryViewEvents>(event: E, cb: (e: EntryViewEvents[E]) => void): () => void
  destroy(): void
}

/**
 * @internal the entry view: connected (`createEntryView`: it follows the controller itself) or driven by a shell
 * (`managed`: the shell calls `open`, `close` and `update` in its own order)
 */
export class EntryViewPart implements LinesTarget {
  readonly pane: EntryPane
  readonly paneHost: EntryPaneHost
  private scroll: ScrollOption | undefined
  /** a preview scrollbar drawn as a standard one (the shell: no room, or a coarse pointer) */
  private noPreview = false
  private examples: EntryViewExamples | undefined
  private exampleFormat: ExampleFormat | undefined
  private off: (() => void)[] = []
  private listeners = new Map<string, Set<(e: any) => void>>()
  private standalone: HTMLElement | undefined

  constructor(
    readonly host: HTMLElement,
    readonly ctl: ControllerImpl,
    o: Omit<EntryViewOptions, 'controller' | 'grouping'> & {
      stackExtras?: () => Partial<StackOptions>
      grouping?: string | (() => string)
    } = {},
    managed = false,
  ) {
    this.scroll = o.scroll
    this.examples = o.examples
    this.exampleFormat = o.exampleFormat
    const grouping = o.grouping
    const show = o.showSchemas
    this.paneHost = {
      session: ctl.session,
      mode: () => ctl.mode,
      lines: () => this.lineOptions(),
      opened: (id) => ctl.opened(id),
      hideSchemas: show === undefined ? undefined : !show,
      grouping: () => (typeof grouping === 'function' ? grouping() : (grouping ?? '')),
      ...(o.stackExtras ? { stackExtras: o.stackExtras } : {}),
      ...(o.height ? { size: { height: o.height, ...(o.maxHeight !== undefined ? { maxHeight: o.maxHeight } : {}) } } : {}),
      onError: (message) => this.emit('error', { message }),
    }
    this.pane = new EntryPane(this.paneHost, host)
    ctl.targets.push(this)
    if (managed) return
    // alone on a page: the host is a root of its own (tokens, theme)
    if (!host.closest('.av-root')) {
      this.standalone = host
      host.classList.add('av-root', 'av-entry-root')
      host.dataset.theme = ctl.appliedTheme
      host.classList.toggle('lb-marks-ar', ctl.changeMarks === 'added-removed')
    }
    this.off.push(
      ctl.on('load', () => this.show()),
      ctl.on('unload', () => this.close()),
      ctl.on('navigate', () => this.show()),
      ctl.on('filters', () => this.update(this.minimap())),
      ctl.on('layout', () => this.update({ view: ctl.view })),
      ctl.on('wordDiff', (e) => this.update({ disableWordDiff: !e.on })),
      ctl.on('changeMarks', (e) => {
        this.standalone?.classList.toggle('lb-marks-ar', e.marks === 'added-removed')
        this.update({ changeMarks: e.marks })
      }),
      ctl.on('showUnchanged', (e) => this.update({ showUnchanged: e.show })),
      ctl.on('theme', (t) => {
        if (this.standalone) this.standalone.dataset.theme = t.applied
        if (!t.system) this.update({ theme: t.applied })
      }),
    )
    if (ctl.loaded) this.show()
  }

  private emit<E extends keyof EntryViewEvents>(e: E, v: EntryViewEvents[E]) {
    for (const cb of [...(this.listeners.get(e) ?? [])]) cb(v)
  }

  on<E extends keyof EntryViewEvents>(event: E, cb: (e: EntryViewEvents[E]) => void): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
    return () => this.listeners.get(event)?.delete(cb)
  }

  // ------------------------------------------------------------------------------------------------ options

  /**
   * The change-type filters in the lines: the lines of the types filtered out are hidden (previous / next skip them),
   * the scrollbar's ticks mark the types kept. The scrollbar's mode stays unresolved ('style' or none: the view follows
   * the page-wide style, else its default 'preview').
   */
  minimap(): Pick<LinesViewOptions, 'scroll' | 'changeTypes'> {
    const s = this.scroll ?? 'style'
    const o = typeof s === 'object' ? s : s === 'style' ? {} : { mode: s }
    const kept = DIFF_TYPES.filter((t) => this.ctl.filters.has(t))
    return { scroll: { ...o, markers: o.markers === false ? false : kept }, changeTypes: kept }
  }

  /** the options of the entry's lines views: the controller's state, the view's scrollbar and examples */
  lineOptions(): Omit<LinesViewOptions, 'frame' | 'height'> {
    const c = this.ctl
    return {
      view: c.view,
      labels: c.loaded?.labels ?? ['before', 'after'],
      // history mode's bar names the versions: no column labels repeating them
      ...(c.history ? { hideColumnLabels: true } : {}),
      theme: c.appliedTheme,
      showUnchanged: !c.hideUnchanged,
      disableWordDiff: !c.wordDiff,
      changeMarks: c.changeMarks,
      ...(this.examples !== undefined ? { examples: this.examples } : {}),
      ...(this.exampleFormat ? { exampleFormat: this.exampleFormat } : {}),
      // example value diffs in the session's worker
      valueDiff: (pairs) => c.session.valueDiffs(pairs),
      ...this.minimap(),
      ...(this.noPreview ? { disablePreview: true } : {}),
    }
  }

  /**
   * @internal a preview scrollbar drawn as a standard one (true) or as chosen: the views drawn from now on, and the
   * views drawn (the shell's stack follows the lines' options)
   */
  useNoPreview(on: boolean): void {
    if (on === this.noPreview) return
    this.noPreview = on
    this.update({ disablePreview: on })
  }

  /** @internal the scrollbar of the views drawn from now on (the caller updates the views drawn) */
  useScroll(scroll: ScrollOption): void {
    this.scroll = scroll
  }

  /** @internal where the views drawn from now on put examples */
  useExamples(examples: EntryViewExamples | undefined): void {
    this.examples = examples
  }

  setScroll(scroll: ScrollOption): void {
    this.scroll = scroll
    this.update(this.minimap())
  }

  /** examples: as the style says (undefined), in blocks, behind tabs, in a panel, or with no place of their own */
  setExamples(examples: EntryViewExamples | undefined): void {
    this.examples = examples
    this.update({ examples: examples ?? 'style' })
  }

  // ------------------------------------------------------------------------------------------------ the entry

  get view(): LinesView | undefined {
    return this.pane.view
  }

  /** connected: the open entry drawn (again) */
  private show(): void {
    this.close()
    const c = this.ctl
    const e = c.entry ? c.session.outline(c.mode)?.entries.get(c.entry) : undefined
    if (!c.loaded || !e) {
      this.emit('lines', { entry: undefined, view: undefined })
      return
    }
    void this.open(e).catch((err) => this.emit('error', { message: messageOf(err) }))
  }

  /**
   * Draw an entry of the controller's mode: its change list and the stops of previous / next go to the controller, the
   * responses of its lines are followed once drawn. Resolves whether it was drawn (false: the reader moved on).
   */
  async open(e: EntryRef, hooks: EntryPaneHooks = {}): Promise<boolean> {
    // drawn again in place (an option that changes the lines): the lines drawn before go first
    this.close()
    const c = this.ctl
    const seq = c.opening()
    const mode = c.mode
    const l = c.loaded
    const current = () => seq === c.seq && !!c.loaded && c.loaded === l && c.mode === mode
    const drawn = await this.pane.open(e, current, {
      onGroups: (g) => {
        c.setGroups(e.id, g)
        hooks.onGroups?.(g)
      },
      onChunk: (lines, first) => hooks.onChunk?.(lines, first),
      onDone: (lines) => {
        // every line arrived: previous / next counts the changes to step through
        if (!c.stopped) c.emit('position', c.change)
        hooks.onDone?.(lines)
      },
      // an option picked, a block opened or closed: the stops to step through may differ
      onShown: () => {
        c.linesShown()
        hooks.onShown?.()
      },
    })
    if (drawn) {
      // the examples follow the response the lines show
      c.follow(this.pane.view)
      this.emit('lines', { entry: e.id, view: this.pane.view })
    }
    return drawn
  }

  close(): void {
    if (this.ctl.followed && this.ctl.followed === this.pane.view) this.ctl.follow(undefined)
    this.pane.close()
  }

  update(patch: Partial<LinesViewOptions>): void {
    this.pane.update(patch)
  }

  expandAll(): void {
    this.pane.expandAll()
  }

  collapseAll(): void {
    this.pane.collapseAll()
  }

  // ------------------------------------------------------------------------------------------------ a reveal target

  async openPart(_entry: string, rowId: string, current: () => boolean): Promise<boolean> {
    if (!(await until(() => !current() || !!this.pane.view))) return false
    await this.pane.openPart(rowId)
    return true
  }

  async revealLine(_entry: string, key: string, part: number | undefined, current: () => boolean): Promise<boolean> {
    if (!(await until(() => !current() || !!this.pane.view || !!this.pane.stack))) return false
    if (!current()) return false
    return this.pane.revealLine(key, part)
  }

  destroy(): void {
    for (const f of this.off) f()
    this.off = []
    this.close()
    const i = this.ctl.targets.indexOf(this)
    if (i >= 0) this.ctl.targets.splice(i, 1)
    this.listeners.clear()
    if (this.standalone) {
      this.standalone.classList.remove('av-root', 'av-entry-root', 'lb-marks-ar')
      delete this.standalone.dataset.theme
    }
  }

  get api(): EntryView {
    const self = this
    return {
      root: this.host,
      get lines() {
        return self.pane.view
      },
      setScroll: (s) => this.setScroll(s),
      setExamples: (x) => this.setExamples(x),
      expandAll: () => this.expandAll(),
      collapseAll: () => this.collapseAll(),
      on: (e, cb) => this.on(e, cb),
      destroy: () => this.destroy(),
    }
  }
}

/** the open entry's lines in `host` (which gives them a height), as the controller says */
export function createEntryView(host: HTMLElement, options: EntryViewOptions): EntryView {
  const { controller, ...o } = options
  return new EntryViewPart(host, implOf(controller), o).api
}
