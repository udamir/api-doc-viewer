/** Children: choices (one of), merged parts and folds of unchanged fields. (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { topType, total } from '../../../core/diff-types'
import { isObject, join, keysOf } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import type { Pointer } from '../../../core/types'
import type { ChoiceOption, Line, Token } from '../../model'
import { type Ctx, keepTag, keyOf, refShort, roleOf, type Side, tagLine, tagUntagged, type TNode, tok, type Whole, worst } from './context'
import { allowedLine, closedLine, detailLines } from './details'
import { protoBody } from './embed'
import { acceptsLine, chainSeverity, fieldLine, ownAct, rowNotes, sentLine } from './fields'
import { gqlType, jsType, kid, labelOf, mapBody, protoMapRow, renumbered, schemaOf, typeOf } from './phrases'
import { enumOptionLines, protoFieldDetails, protoMemberExample } from './protobuf'
import { type Act, innerSeverity, lineOf, push } from './tokens'
import { at, gone, marksFrom, sevAt, sevBelow, sevUnder, shared, sideOf } from './values'
import { combinerRenamed, impossible, plainChoice, plainWords, valueText } from './words'

const unchanged = (l: Line) =>
  l.change.action === 'same' && !l.tokens.some((t) => t.mark) && !(l.choices ?? []).some((o) => o.mark || o.changes)

/** runs of two or more unchanged fields fold into one line in changes; their lines stay for documentation */
export function fold(c: Ctx, groups: Line[][], depth: number, inh: Whole | undefined): Line[] {
  if (!c.diff || c.whole || inh) return groups.flat()
  const out: Line[] = []
  for (let i = 0; i < groups.length;) {
    let j = i
    while (j < groups.length && groups[j]!.every(unchanged)) j++
    foldRun(groups.slice(i, j), depth, out)
    if (j < groups.length) append(out, groups[j]!)
    i = j + 1
  }
  return out
}

/**
 * fold() over groups as they come (the streaming producer): a run of unchanged groups waits until the next changed
 * group or the end decides it, every other group is passed on at once. Yields the same lines as fold() in the same order.
 */
export function* foldGen(c: Ctx, groups: Iterable<Line[]>, depth: number, inh: Whole | undefined): Generator<Line[]> {
  if (!c.diff || c.whole || inh) {
    yield* groups
    return
  }
  let run: Line[][] = []
  for (const g of groups) {
    if (g.every(unchanged)) {
      run.push(g)
      continue
    }
    if (run.length) {
      const out: Line[] = []
      foldRun(run, depth, out)
      run = []
      yield out
    }
    yield g
  }
  if (run.length) {
    const out: Line[] = []
    foldRun(run, depth, out)
    yield out
  }
}

/** one run of unchanged groups: a fold line and its documentation-only lines (two or more), or the group itself */
function foldRun(run: Line[][], depth: number, out: Line[]): void {
  if (run.length >= 2) {
    const values = run.every(
      (g) => g[0]!.tokens.some((t) => t.kind === 'chip') && !g[0]!.tokens.some((t) => t.kind === 'name' || t.kind === 'deprecatedName'),
    )
    out.push({
      kind: 'fold',
      depth: depth,
      change: { action: 'same' },
      tokens: [],
      folded: `${run.length} ${values ? 'values' : 'fields'}`,
    })
    // the folded lines stay for documentation; a fold inside them is a changes-only line, a choice strip becomes a
    // line of choice chips (the DSL can mark only content lines as documentation only)
    for (const g of run)
      for (const l of g) {
        if (l.kind === 'fold') continue
        if (l.kind === 'choices')
          out.push({
            kind: 'line',
            depth: l.depth,
            change: { action: 'same' },
            tokens: (l.choices ?? []).map((o) => tok(o.selected ? 'choiceOn' : 'choice', o.label)),
            docOnly: true,
          })
        else out.push(keepTag(l, { ...l, docOnly: true }))
      }
  } else if (run.length === 1) {
    const g = run[0]!
    const head = g[0]!
    if (
      head.kind === 'line' &&
      g.some((l, k) => k > 0 && l.depth > head.depth && l.tokens[0]?.kind !== 'detailLabel' && l.tokens[0]?.kind !== 'description')
    )
      out.push(keepTag(head, { ...head, closed: true }), ...g.slice(1))
    else append(out, g)
  }
}

function optionLabel(c: Ctx, k: TNode, i: number): string {
  const s: Side = gone(k.row, 'after') ? 'before' : 'after'
  if (c.family === 'graphql') return refShort((sideOf(c, k.row.value, k.row.dataPtr ?? k.row.ptr, s) as any)?.$ref) || k.row.label
  const sch = schemaOf(c, k.row, s)
  const label = labelOf(c, k.row, s, sch.s, sch.ref)
  if (label) return label
  const words = jsType(c, k, s)
    .map((t) => t.text)
    .join(' ')
  return words || `#${i + 1}`
}

/** oneOf / anyOf variants, union members: an option strip, then the chosen option's fields */
/** option strips of one conversion, numbered */

/** an option strip and every option's lines, each tagged with its option (the view shows the chosen one, or all) */
export function withOptions(strip: Line, perOption: Line[][]): Line[] {
  const group = ++shared.groupSeq
  const out: Line[] = [keepTag(strip, { ...strip, group })]
  perOption.forEach((lines, i) => {
    for (const l of lines) out.push(keepTag(l, { ...l, opts: [[group, i] as [number, number], ...(l.opts ?? [])] }))
  })
  return out
}

export function choiceLines(c: Ctx, variants: TNode[], depth: number, inh: Whole | undefined): Line[] {
  // options read by what they are; two unnamed objects read `object, object` (no invented numbers)
  const labels = variants.map((v, i) => optionLabel(c, v, i).replace(/\|/g, '∣'))
  const replacedAt = new Map<number, string>()
  const choices: ChoiceOption[] = variants.map((v, i) => {
    const o: ChoiceOption = { label: labels[i]! }
    if (!c.diff || inh || c.whole) return o
    const own = v.row.mark?.action
    // a variant replaced at the same position (api-smart-diff compares variants by position): one out, one in
    // (a reference replaced, or, where the merged document inlines it, the variant's title replaced)
    const rm =
      c.marks.get(join(v.row.ptr, '$ref')) ??
      (c.marks.get(join(v.row.dataPtr ?? v.row.ptr, 'title'))?.type ? c.marks.get(join(v.row.dataPtr ?? v.row.ptr, 'title')) : undefined)
    if (rm?.action === 'replace' && typeof rm.replaced === 'string' && refShort(rm.replaced) !== labels[i]) {
      replacedAt.set(i, refShort(rm.replaced))
      o.mark = 'add'
      return o
    }
    if (own === 'add' || own === 'remove') o.mark = own
    else if (total(v.row.counts)) {
      o.changes = total(v.row.counts)
      o.severity = topType(v.row.counts)
    } else {
      // a member that names a type (a GraphQL union member): the changes inside that type
      const tp = v.row.shape?.through
      const inside = tp ? marksFrom(c, tp + '/') : []
      if (inside.length) {
        o.changes = inside.length
        o.severity = worst(...inside.map((p) => c.marks.get(p)!.type))
      }
    }
    return o
  })
  const first = c.diff ? choices.findIndex((o) => o.mark === 'add' || o.changes) : -1
  const sel =
    first >= 0
      ? first
      : Math.max(
          0,
          choices.findIndex((o) => o.mark !== 'remove'),
        )
  choices[sel]!.selected = true
  const shown: ChoiceOption[] = []
  choices.forEach((o, i) => {
    if (replacedAt.has(i)) shown.push({ label: replacedAt.get(i)!, mark: 'remove' })
    shown.push(o)
  })
  const group = ++shared.groupSeq
  const strip: Line = {
    kind: 'choices',
    depth: depth,
    change: inh ? { action: inh } : { action: 'same' },
    tokens: [],
    choices: shown,
    group,
  }
  // every option's lines, each tagged with its option (the view shows the chosen one, or all of them listed)
  const out: Line[] = [strip]
  shown.forEach((o, si) => {
    // a replaced variant shows as two options: the old one has no lines of its own
    const vi = choices.indexOf(o)
    const v = vi >= 0 ? variants[vi] : undefined
    const vInh = v ? (inh ?? (v.row.mark?.action === 'add' || v.row.mark?.action === 'remove' ? v.row.mark.action : undefined)) : undefined
    const lines = v ? bodyLines(c, v, depth, vInh, true) : []
    for (const l of lines) out.push(keepTag(l, { ...l, opts: [[group, si] as [number, number], ...(l.opts ?? [])] }))
  })
  return out
}

/** the field groups of a list of child rows (one group per field, with its details and children) */
export function kidGroups(c: Ctx, kids: TNode[], depth: number, inh: Whole | undefined): Line[][] {
  const groups: Line[][] = []
  const n0 = kids
  for (const k of kids) {
    if (k.row.prefix === 'allOf') {
      // allOf is merged: the member's fields are the owner's, each says which member it came from
      const s: Side = gone(k.row, 'after') ? 'before' : 'after'
      const sch = schemaOf(c, k.row, s)
      const named = n0.some((x) => x.row.prefix === 'allOf' && labelOf(c, x.row, s, schemaOf(c, x.row, s).s))
      const from = labelOf(c, k.row, s, sch.s, sch.ref) ?? (named ? 'this schema' : undefined)
      const mInh = inh ?? (k.row.mark?.action === 'add' || k.row.mark?.action === 'remove' ? k.row.mark.action : undefined)
      for (const g of kidGroups(c, contentOf(k).kids, depth, mInh)) {
        if (from && g[0]?.kind === 'line') g[0] = keepTag(g[0], { ...g[0], tokens: [...g[0].tokens, tok('note', 'from ' + from)] })
        groups.push(g)
      }
      continue
    }
    const one = c.family === 'proto' ? oneofOf(k.row) : undefined
    if (one) {
      if (groups.some((x) => (x as any).oneof === one)) continue
      const members = kids.filter((x) => oneofOf(x.row) === one)
      const g: Line[] = oneofLines(c, one, members, depth, inh)
      ;(g as any).oneof = one
      groups.push(g)
      continue
    }
    const g = kidGroup(c, k, depth, inh)
    if (g.length) groups.push(g)
  }
  return groups
}

/** the group of one plain child (not an allOf member, not a Protobuf oneof member) */
function kidGroup(c: Ctx, k: TNode, depth: number, inh: Whole | undefined): Line[] {
  const role = roleOf(k.row)
  return role === 'conditional'
    ? conditionalLines(c, k, depth, inh)
    : role === 'content'
      ? contentLines(c, k, depth, inh)
      : keyOf(k.row) === 'not'
        ? notLines(c, k, depth, inh)
        : nodeLines(c, k, depth, inh)
}

/**
 * kidGroups() one group at a time (the streaming producer): the same groups in the same order, each produced only when
 * the consumer asks for it. `seen` carries the oneofs already drawn across allOf members, as kidGroups' look-back does.
 */
export function* kidGroupsGen(
  c: Ctx,
  kids: TNode[],
  depth: number,
  inh: Whole | undefined,
  seen: Set<string> = new Set(),
): Generator<Line[]> {
  for (const k of kids) {
    if (k.row.prefix === 'allOf') {
      const s: Side = gone(k.row, 'after') ? 'before' : 'after'
      const sch = schemaOf(c, k.row, s)
      const named = kids.some((x) => x.row.prefix === 'allOf' && labelOf(c, x.row, s, schemaOf(c, x.row, s).s))
      const from = labelOf(c, k.row, s, sch.s, sch.ref) ?? (named ? 'this schema' : undefined)
      const mInh = inh ?? (k.row.mark?.action === 'add' || k.row.mark?.action === 'remove' ? k.row.mark.action : undefined)
      // the inner call starts with its own look-back (as kidGroups does); what it draws counts for this level after
      const inner = new Set<string>()
      for (const g of kidGroupsGen(c, contentOf(k).kids, depth, mInh, inner)) {
        if (from && g[0]?.kind === 'line') g[0] = keepTag(g[0], { ...g[0], tokens: [...g[0].tokens, tok('note', 'from ' + from)] })
        yield g
      }
      for (const x of inner) seen.add(x)
      continue
    }
    const one = c.family === 'proto' ? oneofOf(k.row) : undefined
    if (one) {
      if (seen.has(one)) continue
      const members = kids.filter((x) => oneofOf(x.row) === one)
      const g: Line[] = oneofLines(c, one, members, depth, inh)
      ;(g as any).oneof = one
      seen.add(one)
      yield g
      continue
    }
    const g = kidGroup(c, k, depth, inh)
    if (g.length) yield g
  }
}

/** the oneof a Protobuf field belongs to (from its flag) */
const oneofOf = (r: Row): string | undefined => r.shape?.flags.find((f) => f.text.startsWith('oneof '))?.text.slice(6)

/** a oneof: `n:<name> | t:one of | o:or none`, a switch of its members (`name · #n`), the chosen member's line and body */
function oneofLines(c: Ctx, name: string, members: TNode[], depth: number, inh: Whole | undefined): Line[] {
  const label = (m: TNode) => {
    const no = at(c, join(m.row.dataPtr ?? m.row.ptr, 'number'), gone(m.row, 'after') ? 'before' : 'after')
    return `${m.row.label}${typeof no === 'number' ? ' · #' + no : ''}`
  }
  const choices: ChoiceOption[] = members.map((m) => {
    const o: ChoiceOption = { label: label(m) }
    if (c.diff && !inh && !c.whole) {
      const mk = m.row.mark
      // a member that joined or left the oneof reads as added to / removed from the choice
      const om = c.marks.get(join(m.row.dataPtr ?? m.row.ptr, 'oneof'))
      if (mk?.action === 'add' || mk?.action === 'remove') o.mark = mk.action
      else if (om?.action === 'add' || (om?.action === 'replace' && !om.replaced)) o.mark = 'add'
      else if (total(m.row.counts)) {
        o.changes = total(m.row.counts)
        o.severity = topType(m.row.counts)
      }
    }
    return o
  })
  const first = c.diff ? choices.findIndex((o) => o.mark === 'add' || o.changes) : -1
  const sel =
    first >= 0
      ? first
      : Math.max(
          0,
          choices.findIndex((o) => o.mark !== 'remove'),
        )
  choices[sel]!.selected = true
  const head: Line = {
    kind: 'line',
    depth: depth,
    change: inh ? { action: inh, inherited: true } : { action: 'same' },
    tokens: [tok('name', name), tok('type', 'one of'), tok('note', 'or none')],
    // not a field: it says `or none` itself, no optional word (which would wrap under its member switch)
    entity: true,
  }
  const strip: Line = { kind: 'choices', depth: depth + 1, change: inh ? { action: inh } : { action: 'same' }, tokens: [], choices }
  const member = (m: TNode) =>
    nodeLines(
      c,
      {
        ...m,
        row: {
          ...m.row,
          shape: m.row.shape ? { ...m.row.shape, flags: m.row.shape.flags.filter((f) => !f.text.startsWith('oneof ')) } : m.row.shape,
        },
      },
      depth + 1,
      inh,
    )
  // an rpc's message: each member's example under its option (the examples follow the member chosen)
  return [
    head,
    ...withOptions(
      strip,
      members.map((m) => [...member(m), ...protoMemberExample(c, name, m, depth + 1, inh)]),
    ),
  ]
}

/** the condition of an if as words: `When | country | is | US`, `When | billing | is present` */
function conditionWords(
  cond: unknown,
  prop: (k: string) => unknown = (k) => (isObject(cond) ? (cond.properties as any)?.[k] : undefined),
): Token[] {
  if (!isObject(cond)) return [tok('note', 'When the value matches')]
  const parts: Token[][] = []
  for (const k of keysOf(cond.properties)) {
    const p = prop(k) as any
    if (isObject(p) && p.const !== undefined) parts.push([tok('name', k), tok('note', 'is'), tok('code', valueText(p.const))])
    else if (isObject(p) && Array.isArray(p.enum))
      parts.push([tok('name', k), tok('note', 'is one of'), ...p.enum.map((e: unknown) => tok('chip', valueText(e)))])
    else return [tok('note', 'When the value matches')]
  }
  for (const k of Array.isArray(cond.required) ? cond.required : [])
    if (!parts.some((x) => x[0]!.text === k)) parts.push([tok('name', String(k)), tok('note', 'is present')])
  const extra = keysOf(cond).filter((k) => !['properties', 'required', 'type', '$comment', 'description', 'title'].includes(k))
  if (!parts.length || extra.length) return [tok('note', 'When the value matches')]
  return [tok('note', 'When'), ...parts.flatMap((x, i) => [...(i ? [tok('note', 'and')] : []), ...x])]
}

/** then / else / dependentSchemas: a When or Otherwise line, the part's fields and rules one step in */
function conditionalLines(c: Ctx, k: TNode, depth: number, inh: Whole | undefined): Line[] {
  const key = keyOf(k.row)
  const parentRow = c.byId.get(k.row.origin?.parentId ?? '')
  const ownerPtr = parentRow ? (parentRow.dataPtr ?? parentRow.ptr) : k.row.ptr.slice(0, k.row.ptr.lastIndexOf('/'))
  const head = (s: Side): Token[] => {
    if (gone(k.row, s)) return []
    if (key === 'if-else') return [tok('note', 'Otherwise')]
    if (key.startsWith('ds:')) return [tok('note', 'When'), tok('name', key.slice(3)), tok('note', 'is present')]
    // each property read at its own pointer: a side of the whole `if` keeps `properties` as merged
    return conditionWords(at(c, join(ownerPtr, 'if'), s), (p) => at(c, join(join(join(ownerPtr, 'if'), 'properties'), p), s))
  }
  const condSev = key === 'if-then' ? sevUnder(c, join(ownerPtr, 'if')) : undefined
  const l = lineOf(depth, head, { ...ownAct(k.row, condSev, inh) })
  const rInh = inh ?? (k.row.mark?.action === 'add' || k.row.mark?.action === 'remove' ? k.row.mark.action : undefined)
  // names the part makes required without describing them: a field line with the owner's type and Required
  const extra: Line[] = []
  const props = (s: Side) => {
    const v = at(c, k.row.ptr, s) as any
    return isObject(v) ? v : undefined
  }
  const names = [
    ...new Set([...((props('before')?.required as string[]) ?? []), ...((props('after')?.required as string[]) ?? [])]),
  ].filter((x) => !isObject(props('after')?.properties) || !(x in props('after')!.properties))
  const ownerRow = c.byId.get(k.row.origin?.parentId ?? '')
  for (const name of names) {
    push(
      extra,
      lineOf(
        depth + 1,
        (s) => {
          const v = props(s)
          if (gone(k.row, s) || !Array.isArray(v?.required) || !v!.required.includes(name)) return []
          const ov = ownerRow ? (sideOf(c, ownerRow.value, ownerRow.dataPtr ?? ownerRow.ptr, s) as any) : undefined
          const prop = isObject(ov) && isObject(ov.properties) ? ov.properties[name] : undefined
          return [
            tok('name', name),
            ...(isObject(prop) && prop.type !== undefined ? [tok('type', plainWords(prop))] : []),
            tok('required', 'Required'),
          ]
        },
        { inh: rInh, sev: sevAt(c, join(k.row.ptr, 'required')) ?? innerSeverity(c, k) },
      ),
    )
  }
  return [...(l ? [l] : []), ...extra, ...bodyLines(c, k, depth + 1, rInh)]
}

/** contentSchema: a Content caption, the decoded content's fields one step in */
function contentLines(c: Ctx, k: TNode, depth: number, inh: Whole | undefined): Line[] {
  const l = lineOf(
    depth,
    (s) =>
      gone(k.row, s) ? [] : [tok('caption', 'Content'), ...jsType(c, k, s).filter((t) => !(t.kind === 'type' && t.text === 'object'))],
    ownAct(k.row, chainSeverity(k), inh),
  )
  const rInh = inh ?? (k.row.mark?.action === 'add' || k.row.mark?.action === 'remove' ? k.row.mark.action : undefined)
  return [...(l ? [l] : []), ...bodyLines(c, k, depth + 1, rInh)]
}

/** not: `Must not be` with the values, or with the type phrase and its details one step in */
function notLines(c: Ctx, k: TNode, depth: number, inh: Whole | undefined): Line[] {
  const words = (s: Side): Token[] => {
    if (gone(k.row, s)) return []
    const v = schemaOf(c, k.row, s).s as any
    if (isObject(v) && Array.isArray(v.enum))
      return [tok('detailLabel', 'Must not be'), ...v.enum.map((e: unknown) => tok('chip', valueText(e)))]
    if (isObject(v) && v.const !== undefined) return [tok('detailLabel', 'Must not be'), tok('code', valueText(v.const))]
    return [tok('detailLabel', 'Must not be'), ...jsType(c, k, s)]
  }
  const v = schemaOf(c, k.row, 'after').s as any
  const simple =
    isObject(v) &&
    (Array.isArray(v.enum) || v.const !== undefined) &&
    keysOf(v).every((x) => ['enum', 'const', 'type', 'description'].includes(x))
  const l = lineOf(depth, words, ownAct(k.row, chainSeverity(k) ?? innerSeverity(c, k), inh))
  if (simple) return l ? [l] : []
  const rInh = inh ?? (k.row.mark?.action === 'add' || k.row.mark?.action === 'remove' ? k.row.mark.action : undefined)
  return [...(l ? [l] : []), ...bodyLines(c, k, depth + 1, rInh)]
}

/** the node whose children a field shows: lists and maps show their items' fields */
export function contentOf(n: TNode): TNode {
  let cur = n
  for (let guard = 0; guard < 8; guard++) {
    const items = kid(cur, 'items')
    const ap = kid(cur, 'ap')
    void ap
    // lists show their items' fields; a map shows its key row (the values' fields open under it)
    if (items && cur.kids.length === 1) cur = items
    else break
  }
  return cur
}

const DEFERRED = Symbol('deferred lines')

/** a placeholder line the streaming producer expands where it stands, one piece at a time */
interface DeferredLine extends Line {
  [DEFERRED]: () => Iterable<Line[]>
}

export const isDeferred = (l: Line): l is DeferredLine => DEFERRED in l

/**
 * A large part of an entry (a body, a payload, a type's fields) at the end of what its caller returns: while streaming
 * (`c.stream`), one placeholder the producer expands in document order, one top-level field group at a time (the
 * caller must place it as it is: append it, never read or copy its lines); otherwise the lines themselves.
 */
export function deferLines(c: Ctx, gen: () => Iterable<Line[]>, eager: () => Line[]): Line[] {
  if (!c.stream) return eager()
  const l = { kind: 'line', depth: 0, change: { action: 'same' }, tokens: [] } as unknown as DeferredLine
  l[DEFERRED] = gen
  return [l]
}

/** the pieces a deferred line stands for */
export const deferredPieces = (l: DeferredLine): Iterable<Line[]> => l[DEFERRED]()

/** what hangs under a field: its details, the details of its list items, then its children */
export function bodyLines(c: Ctx, n: TNode, depth: number, inh: Whole | undefined, skipDetails = false): Line[] {
  const b = bodyHead(c, n, depth, inh, skipDetails)
  if (!b.kids) return b.out
  append(b.out, fold(c, kidGroups(c, b.kids, depth, inh), depth, inh))
  append(b.out, bodyTail(c, n, depth, inh))
  return b.out
}

/**
 * bodyLines() in pieces (the streaming producer): the lines before the fields, then the fields one top-level group at
 * a time (folds of unchanged runs decided as they come), then the closing line. Concatenated, the same lines.
 */
export function* bodyLinesGen(c: Ctx, n: TNode, depth: number, inh: Whole | undefined, skipDetails = false): Generator<Line[]> {
  const b = bodyHead(c, n, depth, inh, skipDetails)
  yield b.out
  if (!b.kids) return
  yield* foldGen(c, kidGroupsGen(c, b.kids, depth, inh), depth, inh)
  yield bodyTail(c, n, depth, inh)
}

/** what comes before a body's fields: its details and its items' details, its options, its arguments; `kids`: the fields
 * that follow (absent when nothing follows: a Protobuf body, a list of allowed values) */
function bodyHead(c: Ctx, n: TNode, depth: number, inh: Whole | undefined, skipDetails: boolean): { out: Line[]; kids?: TNode[] } {
  if (n.row.prefix === 'proto') return { out: protoBody(c, n, depth, inh) }
  const out: Line[] = []
  if (!skipDetails) append(out, detailLines(c, n.details, depth, inh))
  const content = contentOf(n)
  for (let cur = n; cur !== content;) {
    const next = kid(cur, 'items') ?? kid(cur, 'ap')!
    append(out, detailLines(c, next.details, depth, inh, true))
    cur = next
  }
  let kids = content.kids.filter((k) => !impossible(k.row))
  if (kids.length && kids.every((k) => roleOf(k.row) === 'enum-value')) {
    push(out, allowedLine(c, kids, depth, inh))
    // in changes, a value that changed but for being added or removed (its description, its deprecation): its line and
    // the change under it, as the enum's entry draws it (the Allowed line shows the values added, removed and renamed only)
    if (c.diff && !inh && !c.whole)
      for (const k of kids)
        if (
          !k.row.inherited &&
          k.row.mark?.action !== 'add' &&
          k.row.mark?.action !== 'remove' &&
          (k.details.some((d) => d.change) || (!!k.row.change && k.row.mark?.action !== 'rename'))
        )
          append(out, nodeLines(c, k, depth, inh))
    return { out }
  }
  const inline =
    c.family === 'json' &&
    !combinerRenamed(c, content.row) &&
    !!plainChoice(schemaOf(c, content.row, gone(content.row, 'after') ? 'before' : 'after').s)
  const variants = kids.filter((k) => k.row.prefix === 'oneOf' || k.row.prefix === 'anyOf' || roleOf(k.row) === 'member')
  if (variants.length && !inline) append(out, choiceLines(c, variants, depth, inh))
  const args = kids.filter((k) => k.row.prefix === 'arg')
  kids = kids.filter((k) => !variants.includes(k) && !args.includes(k))
  if (args.length) {
    const caption = (tokens: Token[]): Line => ({
      kind: 'line',
      depth: depth,
      change: inh ? { action: inh, inherited: true } : { action: 'same' },
      tokens,
    })
    out.push(caption([tok('caption', 'Arguments')]))
    for (const a of args) append(out, nodeLines(c, a, depth, inh))
    // the full returned type (`array[Photo]`), not only the type's name
    if (kids.length)
      out.push(
        caption([
          tok('caption', 'Returns'),
          ...gqlType(c, n, gone(n.row, 'after') ? 'before' : 'after').type.filter((t) => t.kind === 'label' || t.kind === 'type'),
        ]),
      )
  }
  return { out, kids }
}

/** what comes after a body's fields: the line that says no other fields are allowed */
function bodyTail(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): Line[] {
  const content = contentOf(n)
  const chain: TNode[] = [n]
  for (let cur = n; cur !== content;) chain.push((cur = kid(cur, 'items') ?? kid(cur, 'ap')!))
  return closedLine(c, chain, depth, inh)
}

/** a field: its line, then everything under it */
export function nodeLines(c: Ctx, k: TNode, depth: number, inh?: Whole): Line[] {
  const r = k.row
  if (r.kind === 'more')
    return [
      tagLine(
        { kind: 'fold', depth: depth, change: { action: 'same' }, tokens: [], folded: `${r.hidden} field${r.hidden === 1 ? '' : 's'}` },
        r.ptr,
      ),
    ]
  const eff = r.inherited ?? inh
  if (impossible(r) || (eff === 'add' && r.mark?.action === 'remove') || (eff === 'remove' && r.mark?.action === 'add')) return []
  const content = contentOf(k)
  const head = fieldLine(c, k, depth, [...rowNotes(c, r), ...(content !== k ? rowNotes(c, content.row) : [])], eff)
  if (!head) return []
  tagLine(head, r.ptr, r.dataPtr, content.row.ptr, content.row.dataPtr)
  // a cycle: its fields can be shown on demand (the viewer lays the reference out one level further)
  // so does any part left closed (a type laid out above, a level deeper): it opens when the reader opens it
  const closed = (x: Row) => x.kind === 'node' && x.expandable && !x.expanded && !x.stub
  const cyc = r.cycle ? r : content.row.cycle ? content.row : closed(r) ? r : content !== k && closed(content.row) ? content.row : undefined
  if (cyc) head.cycle = cyc.id
  const bInh = eff ?? (r.mark?.action === 'add' || r.mark?.action === 'remove' ? r.mark.action : undefined)
  const accepts = acceptsLine(c, k, depth + 1, bInh) ?? sentLine(c, k, depth + 1)
  // a removed Protobuf field whose number is not reserved: it can be reused by mistake
  if (c.family === 'proto' && r.mark?.action === 'remove' && !c.whole && roleOf(r) !== 'enum-value' && renumbered(c, r) === undefined) {
    const no = at(c, join(r.dataPtr ?? r.ptr, 'number'), 'before')
    const msg = r.ptr.replace(/\/properties\/[^/]+$/, '')
    const reserved = (at(c, join(join(msg, 'reserved'), 'numbers'), 'after') ?? []) as [number, number][]
    if (typeof no === 'number' && !reserved.some((x) => Array.isArray(x) && no >= x[0] && no <= x[1]))
      head.tokens.push(tok('note', `number ${no} not reserved`))
  }
  const protoDetails = c.family === 'proto' && roleOf(r) !== 'side' ? protoFieldDetails(c, k, depth + 1, bInh) : []
  // a map field: its key row after the field's own lines (`key: string | Money`)
  const mapLines: Line[] = []
  if (c.family === 'proto' && roleOf(r) !== 'side' && roleOf(r) !== 'enum-value') {
    const mapRow = (s: Side) => (gone(r, s) ? [] : (protoMapRow(sideOf(c, r.value, r.dataPtr ?? r.ptr, s)) ?? []))
    const ml =
      mapRow('before').length || mapRow('after').length
        ? lineOf(depth + 1, mapRow, { inh: bInh, sev: sevBelow(c, r.dataPtr ?? r.ptr) })
        : undefined
    if (ml) mapLines.push(ml)
  }
  const out = [
    head,
    ...(accepts ? [accepts] : []),
    ...typeDescriptionLines(c, k, depth + 1, bInh),
    ...protoDetails,
    ...mapBody(bodyLines(c, k, depth + 1, bInh), mapLines, depth + 1),
    ...(c.family === 'proto' ? enumOptionLines(c, k, depth + 1, bInh) : []),
  ]
  // what the field's own lines (accepts, options, a strip) do not say otherwise stands for the field
  for (const l of out) tagUntagged(l, r.dataPtr ?? r.ptr)
  return out
}

/**
 * In changes, the description of the type a field names (a Protobuf message or enum, a GraphQL type) when it changed:
 * a line under the field, labelled with the type's name, as the type's entry shows it. Its change has a line here.
 */
export function typeDescriptionLines(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): Line[] {
  if (!c.diff || inh || c.whole) return []
  const tp = [n.row.shape?.through, contentOf(n).row.shape?.through].find((p): p is Pointer => typeof p === 'string')
  if (!tp) return []
  const dp = join(tp, 'description')
  const sev = sevAt(c, dp)
  if (!sev) return []
  const text = (s: Side) => {
    const d = at(c, dp, s)
    return typeof d === 'string' && d.trim() ? [tok('detailLabel', refShort(tp)), tok('description', d.trim())] : []
  }
  const l = lineOf(depth, text, { sev })
  return l ? [tagLine(l, dp)] : []
}

/** a line that stands for a structural node (Body, Payload, a schema root): a heading word instead of a name */
export function partLine(c: Ctx, n: TNode, depth: number, head: (s: Side) => Token[], noLabel = false, act?: Act): Line | undefined {
  // "object" is implied by the fields under the line, unless it is what changed (`true` became an object schema)
  const isObj = (t: Token) => t.kind === 'type' && t.text === 'object'
  // a body in Protobuf has no type of its own here: its Schema line names the message
  const raw = (s: Side) => (gone(n.row, s) ? undefined : n.row.prefix === 'proto' ? [] : typeOf(c, n, s, noLabel))
  const rb = raw('before')
  const ra = raw('after')
  const keepObject = !!rb && !!ra && rb.some(isObj) !== ra.some(isObj)
  const side = (s: Side): Token[] => {
    const t = s === 'before' ? rb : ra
    if (!t) return []
    const type = keepObject ? t : t.filter((x) => !isObj(x))
    // the problems placed on this row (a body whose schema is a reference that could not be followed)
    return [...head(s), ...type, ...rowNotes(c, n.row), ...(c.problems.get(n.row.id) ?? [])]
  }
  const l = tagLine(lineOf(depth, side, act ?? ownAct(n.row, chainSeverity(n))), n.row.ptr, n.row.dataPtr)
  if (l && l.change.severity === 'unclassified' && !act?.own)
    l.change.severity = innerSeverity(c, n) ?? innerSeverity(c, contentOf(n)) ?? 'unclassified'
  return l
}
