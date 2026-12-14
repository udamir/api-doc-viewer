// One entry's lines, as the main shell's single pane and the embed draw them: its lines streamed from the session; a
// document entry as one stack (its parts, Info open, then every entry of the API, grouped as the outline); a Protobuf
// file with what it declares stacked under its line.
import { messageOf } from '../../core/errors'
import type { ChangeGroup, EntryRef, EntrySummary, Group, Outline } from '../../core/types'
import type { LinesSource } from '../../lines/source'
import type { TitleAction } from '../../lines/model'
import type { ScrollHeight } from '../../lines/scroller'
import { LinesView, type LinesViewOptions } from '../../lines/view'
import { type LinesSourceHooks, type Mode, type Session, versionLabel } from '../../session/session'
import { type FileInfo, fileShown, fileVersion } from '../../core/files'
import { EntryStack, type StackBand, type StackItem, type StackOptions } from '../stack'
import { listed } from './filters'

export interface EntryPaneHost {
  session: Session
  mode(): Mode
  /** the options of every lines view (view, labels, theme, hide unchanged, examples, scroll) */
  lines(): Omit<LinesViewOptions, 'frame' | 'height' | 'maxHeight'>
  /** how the entry's pane gets its height (default 'fill'): from its host, or from its lines up to `maxHeight` */
  size?: { height: ScrollHeight; maxHeight?: number | string }
  /** the rows opened on demand of an entry (kept per entry and mode while the document is loaded) */
  opened(id: string): Set<string>
  /** schemas and types left out of the stacks (undefined: the format's default, hidden for OpenAPI, AsyncAPI, GraphQL) */
  hideSchemas?: boolean
  /** the grouping a stack of every entry follows */
  grouping(): string
  /** a stack's options besides its items (open elsewhere) */
  stackExtras?(): Partial<StackOptions>
  /** the description renderer for an entry's lines (the shell's cached one, for the entry's file) */
  describe?(e: EntryRef): (markdown: string) => string
  /** schema entries get a generated example line (design 002 D-18; unset: false) */
  schemaExamples?(): boolean
  onError(message: string): void
  /** a host's buttons on an entry: on its title line, beside a stack's bars */
  actions?(e: EntryRef): readonly TitleAction[]
  /** one of an entry's buttons was pressed */
  onAction?(e: EntryRef, id: string, anchor: HTMLElement): void
}

/** the outline's grouping a chosen grouping stands for: itself when the outline has it, else its first ('flat') */
export const outlineGrouping = (o: Outline, chosen: string): string => (o.groupings.includes(chosen) ? chosen : (o.groupings[0] ?? ''))

/** a stack's buttons on its bars: the entries' (a document's parts have none) */
export const stackActions = (h: EntryPaneHost): Pick<StackOptions, 'actions' | 'onAction'> =>
  h.actions
    ? {
        actions: (e) => (e.kind === 'section' ? [] : h.actions!(e)),
        onAction: (e, id, anchor) => h.onAction?.(e, id, anchor),
      }
    : {}

/** a stack's title: a document's title and its version label */
const titled = (text: string, label: string | undefined): { text: string; version?: string } =>
  label ? { text, version: label } : { text }

/** an entry's lines from the session: its structure streamed per variant (`part`: a document's part) */
export function entrySource(h: EntryPaneHost, e: EntryRef, part?: number, hooks: LinesSourceHooks = {}): LinesSource {
  return h.session.lines(e.id, {
    mode: h.mode(),
    opened: h.opened(e.id),
    ...(part !== undefined ? { part } : {}),
    ...(h.schemaExamples?.() ? { schemaExamples: true } : {}),
    hooks: { onError: (m) => h.onError(part === undefined ? m : `${e.title}: ${m}`), ...hooks },
  })
}

/** the summaries of the document drawn (diff mode) */
const summariesOf = (h: EntryPaneHost): ReadonlyMap<string, EntrySummary> | undefined =>
  h.mode() === 'diff' ? h.session.info?.summary?.entries : undefined

/** a stack's options: each entry's lines from the session */
export function stackOptions(h: EntryPaneHost, items: StackItem[], expand?: 'none' | 'all' | 'first'): StackOptions {
  const o = h.lines()
  return {
    items,
    ...(o.scroll !== undefined ? { scroll: o.scroll } : {}),
    ...(o.scrollDefault !== undefined ? { scrollDefault: o.scrollDefault } : {}),
    // an entry's lines from the worker; a part opened on demand is opened by its source
    load: async (e: EntryRef) => (h.session.info ? entrySource(h, e) : undefined),
    lines: () => h.lines(),
    ...h.size,
    ...stackActions(h),
    ...(h.describe ? { describe: (e: EntryRef) => h.describe!(e) } : {}),
    expand,
    onError: (e: EntryRef, err: unknown) => h.onError(`${e.title}: ${messageOf(err)}`),
    ...h.stackExtras?.(),
  }
}

/**
 * Every entry of the document drawn, grouped as the outline (`ids`: these entries, in this order); `whole`: the
 * document entry's stack (every entry but the document itself).
 */
/** a file whose every entry (its document level aside) is hidden ("Show schemas" off): it goes, as in the sidebar */
function allHidden(h: EntryPaneHost, o: Outline): boolean {
  let some = false
  for (const e of o.entries.values()) {
    if (e.kind === 'document' || e.kind === 'file') continue
    if (listed(e.kind, h.hideSchemas, o.format)) return false
    some = true
  }
  return some
}

export function stackItems(h: EntryPaneHost, o: Outline | undefined, whole = false, filter?: (e: EntryRef) => boolean): StackItem[] {
  if (!o || !h.session.info) return []
  // a workspace's outline: each file's entries after a band with the file's name
  const files = h.session.info.files
  if (files && files.length > 1 && o === h.session.outline(h.mode())) {
    const out: StackItem[] = []
    for (const f of files) {
      const fo = f.state === 'ready' && fileShown(f, h.mode()) ? h.session.outline(h.mode(), f.id) : undefined
      if (!fo || allHidden(h, fo)) continue
      const items = stackItems(h, fo, whole, filter)
      if (!items.length) continue
      items[0] = { ...items[0]!, band: fileBand(f, h.mode(), items.length) }
      out.push(...items)
    }
    return out
  }
  const sums = summariesOf(h)
  const keep = (e: EntryRef) => (!whole || e.kind !== 'document') && listed(e.kind, h.hideSchemas, o.format) && (filter ? filter(e) : true)
  // the document's bar reads its title and the version label, not the document's own version
  const version = versionLabel(h.session.info, h.mode())
  const asItem = (e: EntryRef): EntryRef => (e.kind === 'document' ? { ...e, subtitle: version } : e)
  const out: StackItem[] = []
  const seen = new Set<string>()
  const walk = (gs: Group[], path: string[]) => {
    for (const g of gs) {
      const label = [...path, g.label].join(' · ')
      let first = true
      for (const id of g.entries) {
        const e = o.entries.get(id)
        if (!e || seen.has(id) || !keep(e)) continue
        seen.add(id)
        out.push({ e: asItem(e), s: sums?.get(id), ...(first ? { heading: label } : {}) })
        first = false
      }
      walk(g.children, [...path, g.label])
    }
  }
  const grouping = outlineGrouping(o, h.grouping())
  walk(o.groups[grouping] ?? [], [])
  for (const e of o.entries.values()) if (!seen.has(e.id) && keep(e)) out.push({ e: asItem(e), s: sums?.get(e.id) })
  return out
}

/**
 * A stack of every entry with each document entry (its Info, Security, Servers) drawn as its parts: the parts are the
 * stack's items at its top (the first, Info, open and with the document's change summary), without a band or a
 * heading of their own; `parts` the part ids of each document entry (as `session.locate` numbers them: index → id).
 */
export async function withDocumentParts(
  h: EntryPaneHost,
  items: StackItem[],
): Promise<{ items: StackItem[]; parts: Map<string, string[]> }> {
  const parts = new Map<string, string[]>()
  const out: StackItem[] = []
  for (const it of items) {
    if (it.e.kind !== 'document') {
      out.push(it)
      continue
    }
    const e = it.e
    let ps: StackItem[] = []
    let title = e.title
    try {
      const info = await h.session.entryInfo(e.id, h.mode())
      if (info.title) title = info.title.version ? `${info.title.text} · ${info.title.version}` : info.title.text
      ps = (info.parts ?? []).map((p, i) => ({
        e: {
          id: `${e.id}#${p.n}`,
          kind: 'section',
          title: p.title,
          subtitle: p.subtitle || undefined,
          pointer: '',
          ...(e.file !== undefined ? { file: e.file } : {}),
        },
        source: entrySource(h, e, i),
      }))
    } catch {
      // its parts could not be read: the document's bar, as before
    }
    if (!ps.length) {
      // nothing in parts (an Info with only the title, or parts that could not be read): an Info bar in its place,
      // without the document's heading
      const { heading: _h, ...bar } = it
      out.push({ ...bar, e: { ...e, kind: 'section', title: 'Info', subtitle: e.subtitle ?? title, badge: undefined } })
      continue
    }
    // the first part (Info) carries what the document's bar did: the file's band, the change summary, open at the start
    const { heading: _h, e: _e, lines: _l, source: _s, ...rest } = it
    // and its label (the versions compared) when the part has no subtitle of its own
    const first = ps[0]!
    const sub = first.e.subtitle ?? e.subtitle
    ps[0] = { ...first, ...rest, e: { ...first.e, ...(sub ? { subtitle: sub } : {}) }, open: true }
    parts.set(
      e.id,
      ps.map((p) => p.e.id),
    )
    out.push(...ps)
  }
  return { items: out, parts }
}

const BAND_FORMAT: Record<string, string> = { openapi: 'OAS', asyncapi: 'ASYNC', graphapi: 'GQL', protoapi: 'PROTO', jsonschema: 'JSON' }

/** a file's band in a workspace's stack: its name, format, version, entries and, in a comparison, its status */
function fileBand(f: FileInfo, mode: Mode, count: number): StackBand {
  const version = fileVersion(f, mode)
  const st = mode === 'diff' ? f.diff?.status : undefined
  return {
    file: f.id,
    title: f.title,
    badge: f.role === 'library' ? 'LIB' : f.format ? BAND_FORMAT[f.format]! : '',
    ...(f.specVersion && f.format !== 'graphapi' && f.format !== 'protoapi' ? { badgeTitle: f.specVersion } : {}),
    ...(version ? { version } : {}),
    ...(st && st !== 'unchanged' ? { status: st } : {}),
    ...(st === 'renamed' && f.diff?.before && f.diff.before.title !== f.title ? { was: f.diff.before.title } : {}),
    count,
  }
}

export interface EntryPaneHooks {
  /** the entry's change list (a document's from its info, any other's with its first chunk) */
  onGroups?(groups: ChangeGroup[]): void
  onChunk?(lines: number, first: boolean): void
  onDone?(lines: number): void
  /** the lines shown changed without new lines (an option picked, a block opened or closed) */
  onShown?(): void
}

/** the lines of one entry in a host element (the entry's lines view or stack scrolls itself) */
export class EntryPane {
  view: LinesView | undefined
  stack: EntryStack | undefined
  source: LinesSource | undefined
  /** a document entry: the stack item id of each of its parts (`session.locate` names a part by its index) */
  partIds: string[] = []
  /** the entry whose lines the view draws */
  private entry: EntryRef | undefined

  constructor(
    private h: EntryPaneHost,
    private host: HTMLElement,
  ) {}

  /** draw an entry; `current()` false once the reader moved on (the work stops there, and the answer is false) */
  async open(e: EntryRef, current: () => boolean, hooks: EntryPaneHooks = {}): Promise<boolean> {
    const h = this.h
    if (e.kind === 'document') {
      // the document is one stack: its parts (Info open, Security, Servers), then every entry of the API, grouped as
      // the outline; no frame of its own
      const info = await h.session.entryInfo(e.id, h.mode())
      if (!current()) return false
      hooks.onGroups?.(info.groups)
      const parts: StackItem[] = (info.parts ?? []).map((p, i) => ({
        e: { id: `${e.id}#${p.n}`, kind: 'section', title: p.title, subtitle: p.subtitle || undefined, pointer: '' },
        source: entrySource(h, e, i),
      }))
      if (parts[0]) parts[0].open = true
      this.partIds = parts.map((p) => p.e.id)
      this.stack = new EntryStack(this.host, {
        // a workspace: the file's own entries
        ...stackOptions(h, [...parts, ...stackItems(h, h.session.outline(h.mode(), e.file), true)]),
        // the document's title with the version label as the host gave it, not the document's own version
        ...(info.title ? { title: titled(info.title.text, versionLabel(h.session.info, h.mode())) } : {}),
      })
      return true
    }
    const src = entrySource(h, e, undefined, {
      onGroups: (g) => {
        if (current()) hooks.onGroups?.(g)
      },
      onChunk: (lines, _ms, first) => {
        if (current()) hooks.onChunk?.(lines, first)
      },
      onDone: (d) => {
        if (current()) hooks.onDone?.(d.lines)
      },
    })
    this.source = src
    this.entry = e
    const describe = h.describe?.(e)
    this.view = new LinesView(this.host, src, {
      ...h.lines(),
      ...h.size,
      ...(describe ? { describe } : {}),
      ...this.titleActions(e),
      onShown: () => {
        if (current()) hooks.onShown?.()
      },
    })
    // a Protobuf file: what it declares (rpcs by service, messages, enums, extensions) stacked under its lines, in one
    // scroller: the file's lines are the stack's lead
    const format = e.file !== undefined ? h.session.file(e.file)?.format : h.session.info?.format
    if (format === 'protoapi' && e.kind === 'file') {
      const info = await h.session.entryInfo(e.id, h.mode())
      if (!current()) return false
      const o = h.session.outline(h.mode())
      const sums = summariesOf(h)
      const items: StackItem[] = []
      let heading: string | undefined
      for (const d of info.declarations ?? []) {
        if (d.heading) heading = d.heading
        const re = o?.entries.get(d.id)
        if (!re || !listed(re.kind, h.hideSchemas, format)) continue
        // the declaration's problems (the file's slice holds them), on its bar before it opens
        items.push({
          e: re,
          s: sums?.get(re.id),
          ...(heading ? { heading } : {}),
          ...(d.problems ? { problems: d.problems } : {}),
        })
        heading = undefined
      }
      if (items.length) {
        this.view.destroy()
        this.stack = new EntryStack(this.host, { ...stackOptions(h, items), lead: src, leadEntry: e })
        this.view = this.stack.leadView
      }
    }
    return true
  }

  /** the entry's buttons on its title line */
  private titleActions(e: EntryRef): Pick<LinesViewOptions, 'titleActions' | 'onAction'> {
    const h = this.h
    return h.actions ? { titleActions: h.actions(e), onAction: (id, anchor) => h.onAction?.(e, id, anchor) } : {}
  }

  /** the host's buttons changed: drawn again on the title line and on the stack's bars */
  refreshActions(): void {
    if (this.stack) this.stack.setActions(stackActions(this.h).actions)
    if (this.entry && this.view && this.view !== this.stack?.leadView) this.view.update(this.titleActions(this.entry))
  }

  /** the size the entry's lines (or stack) scroll at: kept for the next entry drawn */
  setSize(size: { height: ScrollHeight; maxHeight?: number | string }): void {
    this.h.size = size
    this.stack?.setSize(size.height, size.maxHeight)
    if (this.view !== this.stack?.leadView) this.view?.setSize(size.height, size.maxHeight)
  }

  update(patch: Partial<LinesViewOptions>): void {
    this.stack?.update(patch)
    if (this.view !== this.stack?.leadView) this.view?.update(patch)
  }

  expandAll(): void {
    if (!this.view && this.stack) this.stack.expandAll()
    else this.view?.expandAll()
  }

  collapseAll(): void {
    if (!this.view && this.stack) this.stack.collapseAll()
    else this.view?.collapseAll()
  }

  /** show a line located in the entry (`part`: a document entry's part); see `LinesView.revealLine` */
  async revealLine(key: string, part?: number): Promise<boolean> {
    if (part !== undefined) {
      const id = this.partIds[part]
      return !!id && !!this.stack && this.stack.revealLine(id, key)
    }
    return this.view ? this.view.revealLine(key) : false
  }

  /** lay out a part not laid out (a row id `session.locate` named) in the entry's lines */
  async openPart(rowId: string): Promise<void> {
    await this.view?.openPart(rowId)
  }

  close(): void {
    this.partIds = []
    if (this.view === this.stack?.leadView) this.view = undefined
    this.stack?.destroy()
    this.stack = undefined
    this.view?.destroy()
    this.view = undefined
    // the work in flight for the entry stops
    this.source?.close()
    this.source = undefined
  }
}
