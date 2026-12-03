/**
 * Engine rows to the common line model (docs/architecture/05 §5.5): one entry of any format, as the existing engine
 * reads it (EntryView, the RowModel rows and, when comparing, the diff marks), becomes Line[] for the line layout and
 * components. Pure: it reads only its input, so it runs in the worker, in scripts and in tests.
 *
 * Every line is computed once per side (before, after) from the values the rows point at, then the two token lists are
 * diffed, so a change marks only the words that changed (`-t:integer | +t:string`).
 */
import { append } from '../../../core/array'
import type { Row } from '../../../core/rows'
import type { Change, Line, Severity, Token, TokenMark } from '../../model'
import { asyncDocument, asyncOperation } from './asyncapi'
import { type Ctx, keepTag, type RowsInput, tok, type TSection, worst } from './context'
import { graphqlRoot, graphqlSchema } from './graphql'
import { openapiDocument, openapiOperation, openapiOperationGen } from './openapi'
import { deferredPieces, isDeferred } from './children'
import { protoFile, protoRpc } from './protobuf'
import { tree } from './tree'
import { typeEntry } from './types'
import { shared } from './values'

/** the entry's own add / remove mark: on its pointer or the nearest container that holds it */
export function wholeSeverity(c: Ctx): Severity {
  let p = c.in.view.ref.pointer
  for (;;) {
    const m = c.marks.get(p)
    if (m && (m.action === 'add' || m.action === 'remove')) return m.type
    if (!p) break
    p = p.slice(0, p.lastIndexOf('/'))
  }
  for (const p of c.in.view.ref.statusPointers ?? []) {
    const m = c.marks.get(p)
    if (m) return m.type
  }
  return worst(...(c.in.diff?.groups ?? []).map((g) => g.type)) ?? 'unclassified'
}

/**
 * One entry to lines. In documentation (no diff) every line is `same`; in changes lines carry their action and
 * severity, changed words are token marks and unchanged runs fold.
 */
export function fromRows(input: RowsInput): Line[] {
  const { c, loose, secs } = prepare(input)
  // fromRows is re-entered for an embedded Protobuf body: the outer call's one-side rule and remap are restored after
  const outer = { onlySide: shared.onlySide, remap: shared.remap, reads: shared.reads }
  shared.onlySide = c.whole === 'add' ? 'after' : c.whole === 'remove' ? 'before' : undefined
  shared.remap = undefined
  shared.reads = []
  let lines: Line[]
  try {
    lines = entryLines(c, secs)
  } finally {
    shared.onlySide = outer.onlySide
    shared.remap = outer.remap
    shared.reads = outer.reads
  }
  if (loose.length && lines[0]) lines[0] = keepTag(lines[0], { ...lines[0], tokens: [...lines[0].tokens, ...loose] })
  if (c.whole) {
    const sev = wholeSeverity(c)
    lines = lines.map((l, i) => wholeLine(c, l, i, sev))
  }
  return capLines(lines, input.maxLines ?? 400)
}

/** an entry's lines by its format and kind (with `c.stream`, its large parts deferred) */
function entryLines(c: Ctx, secs: TSection[]): Line[] {
  const format = c.in.format
  const kind = c.in.view.ref.kind
  return kind === 'file' && format === 'protoapi'
    ? protoFile(c)
    : kind === 'document' && format === 'openapi'
      ? openapiDocument(c)
      : kind === 'document' && format === 'asyncapi'
        ? asyncDocument(c)
        : kind === 'document' && format === 'graphapi'
          ? graphqlSchema(c)
          : kind === 'operation' || kind === 'webhook'
            ? openapiOperation(c, secs)
            : kind === 'async-operation'
              ? asyncOperation(c, secs)
              : kind === 'graphql-field'
                ? graphqlRoot(c, secs)
                : kind === 'rpc'
                  ? protoRpc(c, secs)
                  : typeEntry(c, secs)
}

/** whether fromRowsChunks streams this entry (a line cap needs every line first: it comes in one chunk) */
export const streams = (input: RowsInput): boolean => (input.maxLines ?? 400) === Infinity

/** an entry's lines in pieces: OpenAPI operations section by section; any other its head, then its deferred parts */
function* entryPieces(c: Ctx, secs: TSection[]): Generator<Line[]> {
  const kind = c.in.view.ref.kind
  if (kind === 'operation' || kind === 'webhook') {
    yield* openapiOperationGen(c, secs, true)
    return
  }
  c.stream = true
  let lines: Line[]
  try {
    lines = entryLines(c, secs)
  } finally {
    c.stream = false
  }
  let run: Line[] = []
  for (const l of lines) {
    if (!isDeferred(l)) {
      run.push(l)
      continue
    }
    if (run.length) yield run
    run = []
    yield* deferredPieces(l)
  }
  if (run.length) yield run
}

/**
 * fromRows() as chunks in document order (option C): each chunk is cut at a node
 * boundary once it holds `size` lines. Concatenated, the chunks are fromRows(input). An OpenAPI operation (or webhook)
 * streams its request body and responses one top-level field group at a time; every other entry its large parts (a
 * schema's, a type's or a message's fields, a payload, an rpc's messages) the same way, after its head. An entry with
 * a line cap comes in one chunk.
 */
export function* fromRowsChunks(input: RowsInput, size = 2000): Generator<Line[], void, void> {
  if (!streams(input)) {
    yield fromRows(input)
    return
  }
  const { c, loose, secs } = prepare(input)
  const sev = c.whole ? wholeSeverity(c) : undefined
  // the converter's module state (one-side rule, remap) belongs to this conversion while it runs, and to whoever else
  // converts between two chunks (another entry, an embedded Protobuf body) the rest of the time
  const own = {
    onlySide: (c.whole === 'add' ? 'after' : c.whole === 'remove' ? 'before' : undefined) as typeof shared.onlySide,
    remap: undefined as typeof shared.remap,
    reads: [] as typeof shared.reads,
  }
  const gen = entryPieces(c, secs)
  const step = (): IteratorResult<Line[]> => {
    const outer = { onlySide: shared.onlySide, remap: shared.remap, reads: shared.reads }
    shared.onlySide = own.onlySide
    shared.remap = own.remap
    shared.reads = own.reads
    try {
      return gen.next()
    } finally {
      own.onlySide = shared.onlySide
      own.remap = shared.remap
      own.reads = shared.reads
      shared.onlySide = outer.onlySide
      shared.remap = outer.remap
      shared.reads = outer.reads
    }
  }
  let n = 0
  let batch: Line[] = []
  for (let r = step(); !r.done; r = step()) {
    for (const l of r.value) {
      let x = l
      if (n === 0 && loose.length) x = keepTag(x, { ...x, tokens: [...x.tokens, ...loose] })
      if (c.whole) x = wholeLine(c, x, n, sev!)
      batch.push(x)
      n++
    }
    if (batch.length >= size) {
      yield batch
      batch = []
    }
  }
  if (batch.length || n === 0) yield batch
}

/** the conversion context of an entry, its problems placed on rows (the rest are loose: on the first line), its sections */
function prepare(input: RowsInput): { c: Ctx; loose: Token[]; secs: TSection[] } {
  const format = input.format
  const c: Ctx = {
    in: input,
    doc: input.doc,
    marks: input.diff?.marks ?? new Map(),
    diff: !!input.diff,
    whole:
      input.diff && (input.status === 'added' || input.status === 'removed') ? (input.status === 'added' ? 'add' : 'remove') : undefined,
    byId: new Map(input.rows.filter((r) => r.kind === 'node').map((r) => [r.id, r])),
    family: format === 'graphapi' ? 'graphql' : format === 'protoapi' ? 'proto' : 'json',
    problems: new Map(),
    moved: new Map(),
  }
  // each problem on the deepest node row that holds its pointer; the rest on the entry's first line
  const loose: Token[] = []
  for (const p of input.problems ?? []) {
    let best: Row | undefined
    for (const r of input.rows) {
      if (r.kind !== 'node') continue
      const own = r.dataPtr ?? r.ptr
      if (
        (p.pointer === own || p.pointer.startsWith(own + '/') || p.pointer === r.ptr || p.pointer.startsWith(r.ptr + '/')) &&
        (!best || own.length > (best.dataPtr ?? best.ptr).length)
      )
        best = r
    }
    const t = tok(p.level === 'warning' ? 'warning' : 'error', p.message.charAt(0).toUpperCase() + p.message.slice(1))
    if (best) c.problems.set(best.id, [...(c.problems.get(best.id) ?? []), t])
    // a Protobuf file's line keeps the file's own problems: those of what it declares are in their own entries
    else if (
      input.view.ref.kind === 'file' &&
      format === 'protoapi' &&
      !(p.pointer === input.view.ref.pointer || p.pointer.startsWith(input.view.ref.pointer + '/'))
    )
      continue
    else loose.push(t)
  }
  return { c, loose, secs: tree(input.rows) }
}

/** an added or removed entry: its first line carries the change, everything else its tint */
function wholeLine(c: Ctx, l: Line, i: number, sev: Severity): Line {
  const keep: TokenMark = c.whole === 'add' ? 'add' : 'remove'
  const tokens = l.tokens.filter((t) => !t.mark || t.mark === keep).map((t) => tok(t.kind, t.text))
  const change: Change =
    i === 0 ? { action: c.whole!, severity: sev } : l.kind === 'line' ? { action: c.whole!, inherited: true } : { action: c.whole! }
  const out: Line = keepTag(l, { ...l, tokens, change })
  delete out.docOnly
  if (out.choices) out.choices = out.choices.map((o) => ({ label: o.label, ...(o.selected ? { selected: true } : {}) }))
  return out
}

/**
 * At most `max` lines, the structure kept: every section (Path, Request body, each response) keeps its own line and a
 * fair share of the budget (a small section keeps all of its lines, the big ones share the rest), each cut one ending
 * in a note. A huge request body no longer pushes the responses out.
 */
export function capLines(lines: Line[], max: number): Line[] {
  if (lines.length <= max) return lines
  const groups: { head?: Line; body: Line[] }[] = [{ body: [] }]
  for (const l of lines) l.kind === 'section' ? groups.push({ head: l, body: [] }) : groups[groups.length - 1]!.body.push(l)
  let budget = Math.max(0, max - groups.filter((g) => g.head).length)
  // water-filling: the smallest sections first, each up to an equal share of what is left
  const share = new Map<number, number>()
  const order = groups.map((_g, i) => i).sort((x, y) => groups[x]!.body.length - groups[y]!.body.length)
  order.forEach((gi, k) => {
    const fair = Math.floor(budget / (order.length - k))
    const n = Math.min(groups[gi]!.body.length, fair)
    share.set(gi, n)
    budget -= n
  })
  const out: Line[] = []
  groups.forEach((g, gi) => {
    if (g.head) out.push(g.head)
    const n = share.get(gi)!
    append(out, g.body.slice(0, n))
    const cut = g.body.length - n
    if (cut > 0)
      out.push({
        kind: 'line',
        depth: g.body[n]?.depth ?? 0,
        change: { action: 'same' },
        tokens: [tok('note', `… ${cut} more lines not shown`)],
      })
  })
  return out
}

/** row values of the after document by row id, for `RowsInput.names.afterValues` (renumbered Protobuf fields) */
export function rowValues(rows: Row[]): Map<string, unknown> {
  const out = new Map<string, unknown>()
  for (const r of rows) if (r.kind === 'node') out.set(r.id, r.value)
  return out
}

/** schema names of a row model, for `RowsInput.names` */
export function rowNames(rows: Row[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const r of rows) if (r.kind === 'node' && r.refName) out.set(r.id, r.refName)
  return out
}
