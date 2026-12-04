/**
 * The reference layout (docs/architecture/05 §5.3): Line[] + view state → LineView[] in one pass over every line, as the
 * viewer drew lines before the structure moved to the worker. The viewer draws through StructureBuilder + Projection
 * (src/lines/store); this stays as what their tests compare with (test/unit/lines/projection.test.ts) and as the fixture
 * scripts' sanity check.
 */
import { replaceRange } from '../core/array'
import { type ExampleLines, exampleRow } from './example-block'
import { STATUS_RE } from './status'
import {
  BADGE_LABELS,
  OP_SHIFT,
  PLAIN_LABELS,
  REQUEST_PARTS,
  RESPONSE_PARTS,
  afterName,
  badges,
  insertAfterWords,
  isAnnotation,
  isChoiceLine,
  roleOf,
  sideTokens,
  typeSegments,
  worse,
  BASE,
  DETAIL_ALIGN,
  METRICS,
  glyphOf,
  headingTokens,
  hintOf,
} from './passes'

export { BASE, DETAIL_ALIGN, METRICS, STEP, glyphOf, hintOf, sideTokens } from './passes'
import type {
  Cell,
  Change,
  ChevronState,
  Frame,
  Line,
  LineRole,
  LineView,
  Severity,
  SwitchModel,
  SwitchOption,
  Token,
  ViewMode,
  ViewToken,
} from './model'

export interface LayoutState {
  /** line key → open; absent = the line's default (open unless it starts closed) */
  open: Map<string, boolean>
  /** switch key → chosen option index */
  picks: Map<string, number>
}
export const emptyState = (): LayoutState => ({ open: new Map(), picks: new Map() })

/**
 * How lines are grouped (viewer style). Blocks are always nested: a part (Body, Headers, a request section) holds its
 * fields one level in, inside its own collapsible block; a node's own details (description, rules, examples) stay with
 * the node, outside the block of its child fields.
 */
export interface LayoutOptions {
  /** show annotations: descriptions, examples, docs links, extensions (default true); rules always show */
  annotations?: boolean
  /** cycle lines open on demand (the viewer can lay their fields out); without it they are plain lines */
  cycles?: boolean
  /** changes: show the unchanged lines behind every fold (each fold also opens on its own) */
  unchanged?: boolean
  /** the chevron look: it sets the nesting step, so a child's chevron starts where its connector ends */
  chevron?: 'triangle' | 'chevron' | 'round'
  /** options of a choice: one at a time behind a switch (default), or every option listed under its caption */
  optionsList?: boolean
  /** example lines (bodies, responses, messages) in the lines (default true); false when a panel shows them */
  examples?: boolean
  /** the entry's error and warning counts on its title line (default true); false when a header shows them */
  problemSummary?: boolean
}

/** working item: a line plus what layout adds */
export interface Item {
  key: string
  line: Line
  role: LineRole
  depth: number
  tokens: ViewToken[]
  hidden?: boolean
  /** px the line moves left (operation details) */
  shift?: number
  title?: string
  subtitle?: string
}

// ---- pass 1: responses → one heading with a switch -----------------------------------------------------------------
function responses(items: Item[], state: LayoutState, view: ViewMode, list = false) {
  for (let k = 0; k < items.length; k++) {
    const head = items[k]!
    if (!(head.line.kind === 'section' && head.line.response)) continue
    const groups: { item: Item; members: Item[] }[] = []
    let j = k
    for (; j < items.length; j++) {
      const x = items[j]!
      if (x.line.kind === 'section') {
        if (!x.line.response) break
        groups.push({ item: x, members: [] })
        continue
      }
      groups[groups.length - 1]!.members.push(x)
    }
    const options: SwitchOption[] = groups.map((g, index) => {
      const a = g.item.line.change.action
      let changes = 0
      let sev: Severity | undefined
      for (const m of g.members)
        if (m.line.change.action !== 'same' && m.line.change.severity) {
          changes++
          sev = worse(sev, m.line.change.severity)
        }
      const code = (g.item.line.title!.match(STATUS_RE) ?? [g.item.line.title!])[0]
      return {
        label: code,
        full: g.item.line.title!,
        selected: false,
        action: a === 'add' ? 'add' : a === 'remove' ? 'remove' : 'same',
        changes,
        severity: sev,
        index,
      }
    })
    const key = 'rs:' + head.key
    const usable = (o: SwitchOption) => !(view === 'docs' && o.action === 'remove')
    const picked = state.picks.get(key)
    const first = view === 'docs' ? options.findIndex(usable) : options.findIndex((o) => o.action !== 'same' || o.changes > 0)
    const sel =
      picked !== undefined && options[picked] && usable(options[picked]!) ? picked : first >= 0 ? first : options.findIndex(usable)
    options.forEach((o) => {
      o.selected = o.index === sel
    })
    const chosen = groups[sel] ?? groups[0]!
    const name = String(chosen.item.line.title ?? '')
      .slice(options[sel]?.label.length ?? 0)
      .trim()
    const sub = afterName(name, chosen.item.line.subtitle ?? '')
    const sw: SwitchModel = { kind: 'responses', key, options }
    const tail: ViewToken[] = [
      ...(name ? [{ kind: 'responseName' as const, text: name }] : []),
      ...(sub ? [{ kind: 'note' as const, text: sub }] : []),
    ]
    if (list) {
      // inline list: the codes as fixed segments; every response under its own line (code, name, description)
      const fixedSw: SwitchModel = { kind: 'responses', key, options: options.map((o) => ({ ...o, fixed: true, selected: false })) }
      const shown = groups.filter((_g, gi) => usable(options[gi]!))
      const heads = shown.map((g) => {
        const o = options[groups.indexOf(g)]!
        const nm = String(g.item.line.title ?? '')
          .slice(o.label.length)
          .trim()
        const sb = afterName(nm, g.item.line.subtitle ?? '')
        const mark = o.action === 'add' ? { mark: 'add' as const } : o.action === 'remove' ? { mark: 'remove' as const } : {}
        const item: Item = {
          key: g.item.key + ':rh',
          line: {
            kind: 'line',
            depth: 0,
            change: o.action === 'add' ? { action: 'add' } : o.action === 'remove' ? { action: 'remove' } : { action: 'same' },
            tokens: [],
          },
          role: 'detail',
          depth: 0,
          tokens: [
            { kind: 'status', text: o.label, ...mark },
            ...(nm ? [{ kind: 'responseName' as const, text: nm }] : []),
            ...(sb ? [{ kind: 'note' as const, text: sb }] : []),
          ],
        }
        return { g, item }
      })
      Object.assign(head, {
        role: 'heading' as LineRole,
        tokens: [
          { kind: 'heading', text: 'Responses' },
          { kind: 'switch', text: '', switch: fixedSw },
        ],
        depth: 0,
      })
      groups.forEach((g) => {
        if (g.item !== head) g.item.hidden = true
      })
      groups.forEach((g, gi) => {
        if (!usable(options[gi]!)) for (const m of g.members) m.hidden = true
      })
      // each response's line goes right before its members
      for (const { g, item } of heads.reverse()) {
        const at = g.members.length ? items.indexOf(g.members[0]!) : items.indexOf(g.item) + 1
        items.splice(at, 0, item)
      }
      j += heads.length
    } else {
      Object.assign(head, {
        role: 'heading' as LineRole,
        tokens: [
          { kind: 'heading', text: 'Responses' },
          { kind: 'switch', text: '', switch: sw },
          ...(tail.length ? [{ kind: 'break' as const, text: '' }, ...tail] : []),
        ],
        depth: 0,
      })
      groups.forEach((g, gi) => {
        if (g.item !== head) g.item.hidden = true
        if (gi !== sel) for (const m of g.members) m.hidden = true
      })
    }
    // parts of the chosen response: Headers / Cookies / Body become parts; their fields stay one level in
    for (const m of list ? groups.flatMap((g) => g.members) : chosen.members) {
      const f = m.line.tokens[0]
      if (m.line.kind === 'line' && m.depth === 0 && f && (f.kind === 'type' || f.kind === 'detailLabel') && RESPONSE_PARTS.has(f.text)) {
        m.role = 'part'
        m.tokens = m.tokens.map((t, i) => (i === 0 ? { kind: 'heading', text: f.text } : t))
        continue
      }
    }
    k = j - 1
  }
}

// ---- pass 2: request sections → bars, a Request heading ------------------------------------------------------------
function requests(items: Item[]): Item[] {
  let firstReq = -1
  for (let i = 0; i < items.length; i++) {
    const x = items[i]!
    if (x.line.kind !== 'section' || x.line.response || x.hidden || !REQUEST_PARTS[x.line.title ?? '']) continue
    const sub = String(x.line.subtitle ?? '')
      .split(' · ')
      .filter((s) => s && !/^\d+ parameters?$/.test(s))
    x.role = 'part'
    // "required" reads like a required field: on the right; media types as code
    x.tokens = [
      { kind: 'heading', text: REQUEST_PARTS[x.line.title!]! },
      ...sub
        .filter((s) => s !== 'required')
        .map((s): ViewToken => (/^[\w.+-]+\/[\w.*+-]+$/.test(s) ? { kind: 'code', text: s } : { kind: 'note', text: s })),
      ...(sub.includes('required') ? [{ kind: 'requiredText' as const, text: 'required' }] : []),
    ]
    if (firstReq < 0) firstReq = i
    // the section's lines go one level in, inside the part's block
    for (let j = i + 1; j < items.length && items[j]!.line.kind !== 'section'; j++) items[j]!.depth += 1
  }
  if (firstReq >= 0 && items.some((x) => x.role === 'heading' && !x.hidden)) {
    const req: Item = {
      key: 'request',
      line: { kind: 'line', depth: 0, change: { action: 'same' }, tokens: [] },
      role: 'heading',
      depth: 0,
      tokens: [{ kind: 'heading', text: 'Request' }],
    }
    return [...items.slice(0, firstReq), req, ...items.slice(firstReq)]
  }
  return items
}

// ---- pass 3: option strips and chip-only lines → a switch on the owner's line ---------------------------------------
function choices(items: Item[], state: LayoutState, list = false) {
  // the chosen option of each strip (by strip group), and the strips whose options carry their own lines
  const chosen = new Map<number, number>()
  const tagged = new Set<number>()
  for (const x of items) for (const [g] of x.line.opts ?? []) tagged.add(g)
  const captions: { at: Item; group: number; options: SwitchOption[] }[] = []
  for (let k = 0; k < items.length; k++) {
    const x = items[k]!
    if (x.hidden) continue
    let options: SwitchOption[] | undefined
    if (x.line.kind === 'choices') {
      options = (x.line.choices ?? []).map((o, index) => ({
        label: o.label,
        full: o.label,
        selected: !!o.selected,
        action: o.mark === 'add' ? 'add' : o.mark === 'remove' ? 'remove' : 'same',
        changes: o.changes ?? 0,
        severity: o.severity,
        index,
      }))
    } else if (isChoiceLine(x.line)) {
      options = x.line.tokens.map((t, index) => ({
        label: t.text,
        full: t.text,
        selected: t.kind === 'choiceOn',
        action: t.mark === 'add' ? 'add' : t.mark === 'remove' ? 'remove' : 'same',
        changes: 0,
        index,
      }))
    }
    if (!options) continue
    const key = 'ch:' + x.key
    const picked = state.picks.get(key)
    if (picked !== undefined && options[picked])
      options.forEach((o) => {
        o.selected = o.index === picked
      })
    const g = x.line.group
    // options without fields of their own (plain types) are shown, not selected; a strip of only those has no selection
    if (g !== undefined) {
      const has = new Set<number>()
      for (const y of items) for (const [gg, ii] of y.line.opts ?? []) if (gg === g) has.add(ii)
      const next = items.slice(k + 1).find((y) => !y.hidden)
      const bare = !!next && !next.line.opts && next.depth >= x.depth && next.line.kind === 'line'
      if (!bare)
        for (const o of options)
          if (!has.has(o.index)) {
            o.fixed = true
            o.selected = false
          }
      if (!options.some((o) => o.selected)) {
        const f = options.find((o) => !o.fixed)
        if (f) f.selected = true
      }
    } else if (!options.some((o) => o.selected) && options[0]) options[0].selected = true
    if (g !== undefined) chosen.set(g, options.find((o) => o.selected)?.index ?? -1)
    // inline list: no switch; each option is a caption over its own lines
    // inline list for options with fields; plain-type options stay fixed segments on the line
    const listed = list && g !== undefined && tagged.has(g)
    if (listed) captions.push({ at: x, group: g!, options })
    // inline list: the owner's line shows the options as fixed segments (nothing to select: every option is listed below)
    const names: ViewToken[] = [
      { kind: 'switch', text: '', switch: { kind: 'choices', key, options: options.map((o) => ({ ...o, fixed: true, selected: false })) } },
    ]
    const sw: ViewToken = { kind: 'switch', text: '', switch: { kind: 'choices', key, options } }
    // the owner: the closest line above with a smaller depth, or the line right above at the same depth when it is a field
    let host: Item | undefined
    for (let i = k - 1; i >= 0; i--) {
      const y = items[i]!
      if (y.hidden) continue
      if (y.line.kind === 'section' || y.role === 'heading' || y.role === 'part') {
        host = y
        break
      }
      if (y.depth < x.depth || (i === k - 1 && y.depth === x.depth && y.role !== 'detail')) {
        host = y
        break
      }
      if (y.line.kind !== 'line') break
    }
    const what: ViewToken[] = listed ? names : [sw]
    if (!host) {
      if (listed) {
        x.hidden = true
        continue
      }
      x.line = { ...x.line, kind: 'line' }
      x.role = 'field'
      x.tokens = [sw]
      continue
    }
    if (host.line.kind === 'section' && host.role === 'section') {
      host.role = 'heading'
      host.tokens = [{ kind: 'heading', text: host.line.title ?? '' }, ...what]
    } else if (host.role === 'part' || host.role === 'heading') {
      // several media types read like a oneOf: "one of" then the switch, before any right-hand badge
      const media = options.length > 1 && options.every((o) => /^[\w.+-]+\/[\w.*+-]+/.test(o.label))
      const at = host.tokens.findIndex((t) => t.kind === 'requiredText')
      const add: ViewToken[] = media ? [{ kind: 'type', text: 'one of' }, ...what] : what
      host.tokens = at >= 0 ? [...host.tokens.slice(0, at), ...add, ...host.tokens.slice(at)] : [...host.tokens, ...add]
    } else host.tokens = insertAfterWords(host.tokens, ...what)
    x.hidden = true
  }
  // lines of options that are not chosen are not shown (inline list: every option is)
  const listedGroups = new Set(captions.map((c) => c.group))
  for (const x of items)
    if ((x.line.opts ?? []).some(([g, i]) => !listedGroups.has(g) && chosen.has(g) && chosen.get(g) !== i)) x.hidden = true
  // inline list: a caption before each option's first line
  for (const cap of captions) {
    const level = (x: Item) => (x.line.opts ?? []).findIndex(([g]) => g === cap.group)
    let pos = items.indexOf(cap.at) + 1
    for (const o of cap.options) {
      const first = items.findIndex((x, j) => j >= pos && level(x) >= 0 && x.line.opts![level(x)]![1] === o.index)
      const tokens: ViewToken[] = [
        {
          kind: 'label',
          text: o.label,
          ...(o.action === 'add' ? { mark: 'add' as const } : o.action === 'remove' ? { mark: 'remove' as const } : {}),
        },
        ...(o.changes ? [{ kind: 'note' as const, text: '● ' + o.changes }] : []),
      ]
      const item: Item = {
        key: cap.at.key + ':o' + o.index,
        line: {
          kind: 'line',
          depth: cap.at.depth,
          change: o.action === 'add' ? { action: 'add' } : o.action === 'remove' ? { action: 'remove' } : { action: 'same' },
          tokens: [],
        },
        role: 'caption',
        depth: cap.at.depth,
        tokens,
      }
      const at = first >= 0 ? first : pos
      items.splice(at, 0, item)
      pos = at + 1
    }
  }
}

// ---- pass 4b: in a node's details the description comes first (after the summary, the endpoint's title) -------------
function descriptionsFirst(items: Item[]) {
  // a node's own attributes (detail lines one level in) sit right under its line, before its child items, even when
  // they come after the children (Key names after Keys matching)
  for (let i = 0; i < items.length; i++) {
    const o = items[i]!
    if (o.hidden || (o.role !== 'field' && o.role !== 'part') || o.line.kind !== 'line') continue
    let end = i + 1
    while (end < items.length && (items[end]!.hidden || (items[end]!.line.kind !== 'section' && items[end]!.depth > o.depth))) end++
    let lead = i + 1
    while (lead < end && (items[lead]!.hidden || (items[lead]!.role === 'detail' && items[lead]!.depth === o.depth + 1))) lead++
    const late: Item[] = []
    const rest: Item[] = []
    for (let k = lead; k < end; k++) {
      const y = items[k]!
      if (!y.hidden && y.role === 'detail' && y.depth === o.depth + 1 && y.tokens[0]?.kind === 'detailLabel') late.push(y)
      else rest.push(y)
    }
    if (late.length) replaceRange(items, lead, end - lead, [...late, ...rest])
  }

  const rank = (x: Item) => {
    const f = x.tokens[0]
    if (f?.kind === 'detailLabel' && f.text === 'Summary') return 0
    return f?.kind === 'description' ? 1 : 2
  }
  for (let i = 0; i < items.length;) {
    const x = items[i]!
    if (x.hidden || x.role !== 'detail') {
      i++
      continue
    }
    let j = i
    while (j < items.length && !items[j]!.hidden && items[j]!.role === 'detail' && items[j]!.depth === x.depth) j++
    const run = items.slice(i, j)
    const sorted = run
      .map((y, k) => ({ y, k }))
      .sort((a, b) => rank(a.y) - rank(b.y) || a.k - b.k)
      .map((e) => e.y)
    replaceRange(items, i, run.length, sorted)
    i = j
  }
}

const isBadgeLine = (x: Item) => x.role === 'detail' && x.tokens.length > 0 && x.tokens.every((t) => t.kind === 'badge')
function compact(items: Item[], view: ViewMode) {
  for (const x of items) {
    if (x.hidden || x.role !== 'detail') continue
    const f = x.tokens[0]
    if (f?.kind !== 'detailLabel') continue
    if (PLAIN_LABELS.has(f.text)) {
      x.tokens = x.tokens.slice(1)
      continue
    }
    const words = BADGE_LABELS[f.text]
    if (!words) continue
    x.tokens = x.tokens
      .slice(1)
      .flatMap((t) =>
        t.kind === 'switch' ? [t] : words(t).map((w): ViewToken => ({ kind: 'badge', text: w, ...(t.mark ? { mark: t.mark } : {}) })),
      )
  }
  // the badges of one node share a line (lines with their own change keep theirs, so the gutter still says what changed)
  const plain = (x: Item) => view === 'docs' || x.line.change.action === 'same'
  let host: Item | undefined
  for (const x of items) {
    if (x.hidden) continue
    if (host && isBadgeLine(x) && x.depth === host.depth && plain(x)) {
      host.tokens = [...host.tokens, ...x.tokens]
      x.hidden = true
      continue
    }
    host = isBadgeLine(x) && plain(x) ? x : undefined
  }
}

// ---- pass 6: the entry counts its problems: `(!) 3 errors (!) 1 warning` at the right end of its title line ------------
function problemSummary(items: Item[], view: ViewMode) {
  let errors = 0
  let warnings = 0
  for (const x of items) {
    if (x.hidden || x.line.kind !== 'line') continue
    for (const t of x.line.tokens) {
      // documentation counts what the document says; changes count both versions' problems once each
      if (view === 'docs' && t.mark === 'remove') continue
      if (t.kind === 'error') errors++
      else if (t.kind === 'warning') warnings++
    }
  }
  if (!errors && !warnings) return
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`
  // the counts sit at the right end of the entry's title: its operation line, else its first line
  const op = items.find((x) => !x.hidden && x.role === 'operation')
  const title = op ?? items.find((x) => !x.hidden)
  if (!title) return
  title.tokens = [
    ...title.tokens,
    ...(errors ? [{ kind: 'errorCount' as const, text: n(errors, 'error') }] : []),
    ...(warnings ? [{ kind: 'warningCount' as const, text: n(warnings, 'warning') }] : []),
  ]
}

/**
 * The whole pipeline: responses, request bars, choices, badges, roles, blocks, view projection, frames.
 */
/**
 * The structure of a layout: the passes that do not depend on which lines are open (responses, requests, choices,
 * badges, roles, blocks). Cached per lines, view, options, chosen options and open folds, so opening or closing a line
 * re-runs only the projection below.
 */
export interface Structure {
  vis: Item[]
  parentOf: number[]
  isParent: boolean[]
  capHost: boolean[]
  barHasContent: boolean[]
  foldable: Set<string>
  foldOpen: Set<string>
}
const structures = new WeakMap<Line[], Map<string, Structure>>()

/** what the structure depends on besides the lines: the view, the options, the chosen options and the open folds */
function structureKey(lines: Line[], view: ViewMode, state: LayoutState, opts: LayoutOptions): string {
  const folds: string[] = []
  if (view !== 'docs')
    lines.forEach((l, i) => {
      if (l.kind === 'fold' && state.open.get('L' + i)) folds.push(String(i))
    })
  return [
    view,
    opts.annotations,
    opts.examples,
    opts.optionsList,
    opts.unchanged,
    opts.problemSummary,
    opts.cycles,
    [...state.picks].map(([k, v]) => k + '=' + v).join(','),
    folds.join(','),
  ].join('|')
}

export function layout(lines: Line[], view: ViewMode, state: LayoutState = emptyState(), opts: LayoutOptions = {}): LineView[] {
  let byKey = structures.get(lines)
  if (!byKey) structures.set(lines, (byKey = new Map()))
  // the lines this view draws at all (line keys are given after this)
  const shownLines = shownLinesOf(lines, opts)
  const key = structureKey(shownLines, view, state, opts)
  let st = byKey.get(key)
  if (!st) {
    st = structure(shownLines, view, state, opts)
    // one structure per lines is kept at a time besides the current one (switching views back and forth)
    if (byKey.size > 4) byKey.clear()
    byKey.set(key, st)
  }
  return project(st, view, state, opts)
}

const shownLinesOf = (lines: Line[], opts: LayoutOptions): Line[] =>
  opts.annotations === false
    ? lines.filter((l) => !l.example && !(l.kind === 'line' && isAnnotation(l)))
    : opts.examples === false
      ? lines.filter((l) => !l.example)
      : lines

function structure(lines: Line[], view: ViewMode, state: LayoutState, opts: LayoutOptions): Structure {
  let items: Item[] = lines.map((line, i) => ({
    key: 'L' + i,
    line,
    role: roleOf(line),
    depth: line.depth,
    tokens: line.kind === 'fold' ? [{ kind: 'text', text: (line.folded ?? '') + ' unchanged' }] : (line.tokens as ViewToken[]),
    title: line.title,
    subtitle: line.subtitle,
  }))
  // what this view shows at all
  // changes: an open fold shows the unchanged lines it stands for (the documentation-only lines right after it)
  const revealed = new Set<string>()
  const foldOpen = new Set<string>()
  if (view !== 'docs')
    for (let i = 0; i < items.length; i++) {
      const x = items[i]!
      if (x.line.kind !== 'fold' || !(opts.unchanged || state.open.get(x.key))) continue
      let any = false
      for (let j = i + 1; j < items.length && items[j]!.line.docOnly; j++) {
        revealed.add(items[j]!.key)
        any = true
      }
      if (any) foldOpen.add(x.key)
    }
  const foldable = new Set<string>()
  if (view !== 'docs')
    items.forEach((x, i) => {
      if (x.line.kind === 'fold' && items[i + 1]?.line.docOnly) foldable.add(x.key)
    })
  // a shown fold gives its place to the lines it stood for
  items = items.filter((x) =>
    view === 'docs'
      ? x.line.kind !== 'fold' && !(x.line.change.action === 'remove')
      : (!x.line.docOnly || revealed.has(x.key)) && !foldOpen.has(x.key),
  )
  responses(items, state, view, !!opts.optionsList)
  items = requests(items)
  choices(items, state, !!opts.optionsList)
  for (const x of items) if (x.line.kind === 'line') x.tokens = badges(typeSegments(x.tokens))
  descriptionsFirst(items)
  compact(items, view)
  if (opts.problemSummary !== false) problemSummary(items, view)
  // roles of lines that became part of the structure
  for (const x of items) if (x.role === 'section' && x.tokens.length) x.role = 'heading'
  // every other section (Arguments, Returns, Message · Name, Reply, Channel parameters, bindings, Servers…) is a heading
  // bar like Request and Responses: the kind in capitals, a name after it as written, the subtitle as a note
  for (const x of items)
    if (x.role === 'section' && x.line.kind === 'section' && !x.hidden) {
      const [kind, ...name] = String(x.title ?? '').split(' · ')
      const sub = String(x.subtitle ?? '')
      x.role = 'heading'
      x.tokens = [
        { kind: 'heading', text: kind ?? '' },
        ...(name.length ? [{ kind: 'responseName' as const, text: name.join(' · ') }] : []),
        ...(sub ? [{ kind: 'note' as const, text: sub }] : []),
      ]
    }
  // the operation block: its details move one step left of the usual indent
  let inOp = false
  for (const x of items) {
    if (x.hidden) continue
    if (x.role === 'operation') {
      inOp = true
      continue
    }
    if (x.role !== 'field' && x.role !== 'detail' && x.role !== 'fold') {
      inOp = false
      continue
    }
    if (x.depth === 0) inOp = false
    if (inOp && x.depth > 0) x.shift = OP_SHIFT
  }
  const vis = items.filter((x) => !x.hidden)
  // blocks: a line whose next lines go deeper with at least one field (or fold, caption) opens a block
  const rowLike = (x: Item) =>
    x.role === 'field' || x.role === 'detail' || x.role === 'operation' || x.role === 'caption' || x.role === 'fold'
  const parentOf: number[] = []
  const isParent: boolean[] = vis.map(() => false)
  const stack: number[] = []
  vis.forEach((x, i) => {
    // a part (Body, Headers, a request section) is the parent of the lines one level in
    if (x.role === 'part') {
      stack.length = 0
      parentOf[i] = -1
      stack.push(i)
      return
    }
    if (!rowLike(x)) {
      stack.length = 0
      parentOf[i] = -1
      return
    }
    // a caption (Arguments, Returns inside a field) heads the lines at its own depth: it counts half a level up
    const eff = (k: number) => (vis[k]!.role === 'caption' ? vis[k]!.depth - 0.5 : vis[k]!.depth)
    while (stack.length && eff(stack[stack.length - 1]!) >= eff(i)) stack.pop()
    parentOf[i] = stack.length ? stack[stack.length - 1]! : -1
    if (parentOf[i]! >= 0 && x.role !== 'detail') isParent[parentOf[i]!] = true
    stack.push(i)
  })
  // a field whose lines are grouped by captions: its own block is not drawn, each caption draws one for its lines
  const capHost: boolean[] = vis.map(() => false)
  vis.forEach((x, i) => {
    if (x.role === 'caption' && parentOf[i]! >= 0) capHost[parentOf[i]!] = true
  })
  const isBar = (x: Item) => x.role === 'heading' || x.role === 'section'
  const barHasContent: boolean[] = vis.map((x, i) => isBar(x) && i + 1 < vis.length && !isBar(vis[i + 1]!))
  return { vis, parentOf, isParent, capHost, barHasContent, foldable, foldOpen }
}

/** the lines of a structure as drawn with the current open state: visibility, chevrons, cells and block frames */
function project(st: Structure, view: ViewMode, state: LayoutState, opts: LayoutOptions): LineView[] {
  const M = METRICS[opts.chevron ?? 'triangle']
  const { vis, parentOf, isParent, capHost, barHasContent, foldable, foldOpen } = st
  const rowLike = (x: Item) =>
    x.role === 'field' || x.role === 'detail' || x.role === 'operation' || x.role === 'caption' || x.role === 'fold'
  // open / closed: lines under a closed parent are not shown; a caption does not close (its field's chevron does)
  const openOf = (i: number) => {
    const x = vis[i]!
    if (x.role === 'caption') return true
    const s = state.open.get(x.key)
    return s !== undefined ? s : !x.line.closed
  }
  const shown: boolean[] = vis.map(() => true)
  // a closed node keeps its own details in view, only its child fields fold away
  vis.forEach((x, i) => {
    let p = parentOf[i]!
    while (p >= 0) {
      if (isParent[p] && !openOf(p) && !(p === parentOf[i] && x.role === 'detail')) {
        shown[i] = false
        break
      }
      p = parentOf[p]!
    }
  })
  // a bar (Overview, Servers, Sign-in, Request body, a message) folds everything up to the next bar
  // (every section is a heading bar by now; a bar opens on its own, so its toggle never closes another bar)
  const isBar = (x: Item) => x.role === 'heading' || x.role === 'section'
  let closedBar = false
  vis.forEach((x, i) => {
    if (isBar(x)) {
      closedBar = barHasContent[i]! && !openOf(i)
      return
    }
    if (closedBar) shown[i] = false
  })
  // view lines
  const out: { x: Item; i: number }[] = []
  vis.forEach((x, i) => {
    if (shown[i]) out.push({ x, i })
  })
  // the block (its parent's index) each frame stands for, until the frame edges are set
  const frameAnc = new Map<Frame, number>()
  const views: LineView[] = out.map(({ x, i }, n) => {
    const change: Change = view === 'docs' ? { action: 'same' } : x.line.change
    // a cycle whose fields are not laid out yet: closed, and opening it asks for its fields
    const cyc = opts.cycles && x.line.cycle && !isParent[i] ? x.line.cycle : undefined
    const fold = x.role === 'fold' && foldable.has(x.key)
    const expandable = !!cyc || fold || barHasContent[i]! || (x.role !== 'caption' && (isParent[i]! || (!!x.line.closed && rowLike(x))))
    const expanded = fold ? foldOpen.has(x.key) : !cyc && expandable && openOf(i)
    // a caption under a field sits like the field's details (an empty chevron column, at the name's text)
    const capOfField = x.role === 'caption' && parentOf[i]! >= 0 && vis[parentOf[i]!]!.role === 'field'
    const bar = x.role === 'heading' || x.role === 'part' || (x.role === 'caption' && !capOfField) || x.role === 'operation'
    const chevron: ChevronState =
      bar && !(x.role === 'part' && expandable) && !barHasContent[i]
        ? 'none'
        : x.role === 'fold'
          ? 'space'
          : expandable
            ? expanded
              ? 'open'
              : 'closed'
            : 'space'
    const ancestors: number[] = []
    // a node's own detail lines sit outside the block of its child fields
    // a field grouped by captions draws no block of its own: its captions do
    for (let p = parentOf[i]!; p >= 0; p = parentOf[p]!)
      if (isParent[p] && !capHost[p] && !(p === parentOf[i] && x.role === 'detail')) ancestors.unshift(p)
    const frames = (side: 'before' | 'after' | 'both'): Frame[] =>
      ancestors
        .map((a, k): Frame & { anc: number } => {
          const pa = vis[a]!.line.change.action
          const d = vis[a]!.role === 'caption' ? vis[a]!.depth - 1 : vis[a]!.depth
          // a block inside the operation block moves left with its lines
          return {
            left: BASE + d * M.step + M.frame - (x.shift ?? 0),
            level: d,
            first: false,
            last: false,
            deep: k >= 4,
            ...(view !== 'docs' && (pa === 'add' || pa === 'remove') ? { action: pa } : {}),
            anc: a,
          }
        })
        .filter((f) => (side === 'before' ? f.action !== 'add' : side === 'after' ? f.action !== 'remove' : true))
        .map(({ anc, ...f }) => {
          frameAnc.set(f, anc)
          return f
        })
    // a node's own detail lines start where the node's name does, not one level in
    const owner = parentOf[i]! >= 0 ? vis[parentOf[i]!]! : undefined
    const alignDetail =
      (x.role === 'detail' || capOfField) &&
      !x.shift &&
      owner &&
      owner.depth === x.depth - 1 &&
      (owner.role === 'field' || owner.role === 'part')
    const indent = alignDetail ? BASE + owner!.depth * M.step + DETAIL_ALIGN : BASE + x.depth * M.step - (x.shift ?? 0)
    const prev = n > 0 ? out[n - 1]!.x : undefined
    const inh = !!x.line.change.inherited
    const firstOfRun = !(
      inh &&
      prev &&
      prev.line.change.action === x.line.change.action &&
      (x.line.change.action === 'add' || x.line.change.action === 'remove')
    )
    // a closed heading draws its bar only: the line after its break is part of what it folds
    const own = x.role === 'heading' ? headingTokens(x.tokens, expandable && !expanded) : x.tokens
    const cell = (side: 'docs' | 'before' | 'after' | 'inline'): Cell => {
      const missing = (side === 'before' && x.line.change.action === 'add') || (side === 'after' && x.line.change.action === 'remove')
      return {
        indent,
        frames: missing ? [] : frames(side === 'before' ? 'before' : side === 'after' ? 'after' : 'both'),
        chevron,
        tokens: missing ? [] : sideTokens(own, side),
        missing,
      }
    }
    const cells = view === 'docs' ? [cell('docs')] : view === 'inline' ? [cell('inline')] : [cell('before'), cell('after')]
    return {
      key: x.key,
      role: x.role,
      depth: x.depth,
      change,
      glyph: view === 'docs' ? '' : glyphOf(change),
      hint: view === 'docs' ? '' : hintOf(change),
      firstOfRun,
      expandable,
      expanded,
      title: x.title,
      subtitle: x.subtitle,
      cells,
      parent: isParent[i]!,
      ...(cyc ? { cycle: cyc } : {}),
      ...(x.line.example ? { example: true } : {}),
      ...((n === 0 && x.depth === 0 && x.role === 'field' && isParent[i]) || x.line.entity ? { root: true } : {}),
    }
  })
  // a comparison: each example line's place in its example block (one block per section, each example's status)
  if (view !== 'docs' && views.some((v) => v.example)) {
    const L: ExampleLines = {
      count: views.length,
      isExample: (k) => !!views[k]!.example,
      isHead: (k) => {
        const t = out[k]!.x.tokens[0]
        return t?.kind === 'detailLabel' && t.text === 'Example'
      },
      depth: (k) => views[k]!.depth,
      action: (k) => views[k]!.change.action,
    }
    views.forEach((v, k) => {
      if (v.example) v.ex = exampleRow(L, k)
    })
  }
  // frame edges from the lines actually shown; a fold that holds all of a block's fields sits inside its frame
  const cellsCount = views[0]?.cells.length ?? 1
  for (let c = 0; c < cellsCount; c++) {
    const lefts = views.map((v) => new Set((v.role === 'section' ? [] : (v.cells[c]?.frames ?? [])).map((f) => f.left)))
    // the block each frame of a line stands for (a missing line has none)
    const ancs: number[][] = views.map((v) => (v.cells[c]?.frames ?? []).map((f) => frameAnc.get(f)!))
    views.forEach((v, i) => {
      const cell = v.cells[c]
      if (!cell) return
      cell.frames = cell.frames.map((f) => ({
        ...f,
        first: !(i > 0 && lefts[i - 1]!.has(f.left)),
        last: !(i < views.length - 1 && lefts[i + 1]!.has(f.left)),
      }))
    })
    // tree style: a block's last direct child on this side, over all its lines shown (not only the run of its frame a
    // line missing on the side cuts: a field after that line is still a following sibling)
    const lastOf = new Map<number, number>()
    views.forEach((v, k) => {
      const a = ancs[k]!
      if (a.length && (v.role === 'field' || v.role === 'fold')) lastOf.set(a[a.length - 1]!, k)
    })
    // tree style: which lines of a block are its direct children, the last of them, and the lines below it
    const innermost = (v: LineView) => {
      const fr = v.cells[c]?.frames ?? []
      return fr.length ? fr[fr.length - 1]!.left : undefined
    }
    const directChild = (v: LineView, left: number) => innermost(v) === left && (v.role === 'field' || v.role === 'fold')
    views.forEach((v, i) => {
      for (const f of v.cells[c]?.frames ?? []) {
        if (!f.first) continue
        let end = i
        while (end < views.length - 1 && (views[end]!.cells[c]?.frames ?? []).some((g) => g.left === f.left && !g.last)) end++
        for (let k = i; k <= end; k++) {
          const fr = views[k]!.cells[c]?.frames ?? []
          const at = fr.findIndex((h) => h.left === f.left)
          if (at < 0) continue
          const g = fr[at]!
          const lastChild = lastOf.get(ancs[k]![at]!) ?? -1
          g.elbow = directChild(views[k]!, f.left)
          g.end = k === lastChild
          g.after = lastChild >= 0 && k > lastChild
        }
      }
    })
  }
  return views
}

export const tokensOf = (l: Line): Token[] => l.tokens
