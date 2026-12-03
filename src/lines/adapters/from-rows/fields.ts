/** Field lines: a field's own line (name, type phrase, notes, badges). (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { get, isObject, join, keysOf, parent, refToPointer } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import type { Line, Severity, Token } from '../../model'
import { contentOf } from './children'
import { type Ctx, keyOf, roleOf, type Side, type TNode, tok, type Whole, worst } from './context'
import { labelled } from './details'
import { flagsOf } from './flags'
import { mediaWord } from './openapi'
import { gqlType, jsType, kid, oneOfInput, protoFlags, protoNotes, protoType, renumbered, schemaOf, syntaxOf } from './phrases'
import { type Act, innerSeverity, line, lineOf } from './tokens'
import { at, gone, sevAt, sevBelow, sevUnder, shared, sideOf } from './values'

/** the worst own change of a field and of the list items or map values its line stands for */
export function chainSeverity(n: TNode): Severity | undefined {
  const content = contentOf(n)
  let sev: Severity | undefined
  for (let cur: TNode | undefined = n; cur && cur !== content; cur = kid(cur, 'items') ?? kid(cur, 'ap')) sev = worst(sev, cur.row.change)
  return worst(sev, content.row.change)
}

export function ownAct(r: Row, sev?: Severity, inh?: Whole): Act {
  if (r.inherited ?? inh) return { inh: r.inherited ?? inh }
  const own = r.mark && r.mark.action !== 'replace' ? r.mark : undefined
  return { own, sev: worst(r.change, r.mark?.type, sev) }
}

/** the line of a field (name, type phrase, badges) */
export function fieldLine(c: Ctx, n: TNode, depth: number, notes0: Token[] = [], inh?: Whole): Line | undefined {
  const r = n.row
  const deprecated =
    !gone(r, 'before') && !gone(r, 'after')
      ? flagsOf(c, r, 'before').deprecated && flagsOf(c, r, 'after').deprecated
      : flagsOf(c, r, gone(r, 'after') ? 'before' : 'after').deprecated
  const key = keyOf(r)
  const role = roleOf(r)
  const side = (s: Side): Token[] => {
    let notes = notes0
    if (gone(r, s)) return []
    const name = r.mark?.action === 'rename' && s === 'before' ? String(r.mark.replaced) : r.label
    const flags = flagsOf(c, r, s).tokens
    if (c.family === 'graphql') {
      const args = n.kids.filter((k) => k.row.prefix === 'arg' && !gone(k.row, s)).map((k) => tok('argument', k.row.label))
      const g = gqlType(c, n, s)
      const head =
        role === 'enum-value' ? tok(deprecated ? 'deprecatedName' : 'chip', name) : tok(deprecated ? 'deprecatedName' : 'name', name)
      const one = r.shape?.through && oneOfInput(c, r.shape.through, s) ? [tok('note', 'exactly one field')] : []
      return [head, ...args, ...g.type, ...one, ...notes, ...g.badges, ...flags, ...(c.problems.get(r.id) ?? [])]
    }
    if (c.family === 'proto') {
      const later = renumbered(c, r)
      const no = later && s === 'after' ? later : at(c, join(r.dataPtr ?? r.ptr, 'number'), s)
      const badge = typeof no === 'number' ? [tok('note', role === 'enum-value' ? String(no) : '#' + no)] : []
      const head = tok(deprecated ? 'deprecatedName' : role === 'enum-value' ? 'chip' : 'name', name)
      const pn = protoNotes(c, n, s)
      if (role === 'enum-value') {
        const enumPtr = (r.dataPtr ?? r.ptr).replace(/\/values\/[^/]+$/, '')
        const def = at(c, enumPtr, s) as any
        const vals = isObject(def?.values) ? keysOf(def.values) : []
        const closed = def?.closed === true || syntaxOf(c, def, s) === 'proto2'
        const first = vals[0]
        if ((closed && name === first) || (!closed && no === 0)) pn.pills.push(tok('pill', 'Default'))
        const alias = vals.find((k) => k !== name && (def.values[k] as any)?.number === no && vals.indexOf(k) < vals.indexOf(name))
        if (alias) pn.notes.push(tok('note', `alias of ${alias}`))
      }
      return [
        ...badge,
        head,
        ...protoType(c, n, s),
        ...pn.notes,
        ...notes,
        ...protoFlags(c, r, flags, s),
        ...pn.pills,
        ...(c.problems.get(r.id) ?? []),
      ]
    }
    const type = jsType(c, n, s)
    const extra = role === 'parameter' ? paramNotes(c, n, s, sentChanged(c, n)) : partNotes(c, n, s)
    append(extra.tokens, xmlNotes(c, n, s))
    if (extra.ignored) return [tok('deprecatedName', name), ...type, ...notes, ...extra.tokens, ...flags]
    notes = [...notes, ...extra.tokens]
    // extra keys in the name's place: `any key` (a map), `key ~ ^x-` (a pattern), `other keys` (besides patterns)
    if (key === 'ap') return [tok('chip', hasPatterns(c, n, s) ? 'other keys' : 'any key'), ...type, ...notes]
    if (key.startsWith('pp:')) return [tok('chip', 'key ~ ' + key.slice(3)), ...type, ...notes]
    // a positional multipart (3.2 prefixEncoding / itemEncoding): parts by position, each with its encoding
    const part = positionalPart(c, n, s)
    if (key.startsWith('pi:') || key.startsWith('i:')) {
      const t = (schemaOf(c, r, s).s as any)?.title
      const words = jsType(c, n, s, !!(typeof t === 'string' && t))
      return [
        tok('note', '#' + Number(key.split(':')[1])),
        ...(typeof t === 'string' && t ? [tok('name', t)] : []),
        ...(part ? part.type : words),
        ...notes,
        ...(part?.notes ?? []),
      ]
    }
    if (key === 'items' && isTupleRest(c, n))
      return part
        ? [tok('note', 'Each further part'), ...part.type, ...notes, ...part.notes]
        : [tok('note', 'Other items:'), ...type, ...notes]
    if (key === 'rest') return [tok('note', 'Other items:'), ...type, ...notes]
    if (key === 'items') return [tok('note', 'Each item'), ...type, ...notes]
    return [tok(deprecated ? 'deprecatedName' : 'name', name), ...type, ...notes, ...flags, ...(c.problems.get(r.id) ?? [])]
  }
  // a type list item added or removed (`+t:or null`) is drawn on this line, next to the row's own changes
  const typeSev = c.family === 'json' && c.diff ? sevBelow(c, join(contentOf(n).row.dataPtr ?? contentOf(n).row.ptr, 'type')) : undefined
  const argSev = worst(
    typeSev,
    ...n.kids.filter((k) => k.row.prefix === 'arg').map((k) => k.row.mark?.type),
    c.family === 'graphql' && r.shape?.through ? sevUnder(c, join(r.shape.through, 'directives')) : undefined,
  )
  const act =
    c.family === 'proto' && renumbered(c, r) !== undefined ? { sev: r.mark!.type } : ownAct(r, worst(chainSeverity(n), argSev), inh)
  const l =
    c.family === 'proto' && renumbered(c, r) !== undefined
      ? line(
          depth,
          side('before'),
          side('after').length
            ? side('after')
            : side('before').map((t, i) =>
                i === 0 && t.kind === 'note' && /^#?\d+$/.test(t.text)
                  ? tok('note', (t.text.startsWith('#') ? '#' : '') + renumbered(c, r))
                  : t,
              ),
          act,
        )
      : lineOf(depth, side, act)
  if (l && l.change.severity === 'unclassified' && !act.own)
    l.change.severity = innerSeverity(c, n) ?? innerSeverity(c, contentOf(n)) ?? 'unclassified'
  return l
}

/** headers a client never sets as a parameter, and what sets them instead */
export const IGNORED_HEADERS: Record<string, string> = {
  accept: 'set by the response media types',
  'content-type': 'set by the request body media type',
  authorization: 'set by Access',
}

/** sample values for how a parameter is written in the URL */
export const sampleOf = (v: any, i: number): string =>
  isObject(v) && Array.isArray(v.enum)
    ? String(v.enum[i % v.enum.length])
    : isObject(v) && v.example !== undefined
      ? String(v.example)
      : isObject(v) && (v.type === 'integer' || v.type === 'number')
        ? String(i + 1)
        : ['a', 'b', 'c'][i % 3]!

/** notes on a parameter line: how its value is written, where it comes from, whether it is ignored */
export function paramNotes(c: Ctx, n: TNode, s: Side, sentApart = false): { tokens: Token[]; ignored?: boolean } {
  const r = n.row
  const p = (s === 'before' && r.mark?.action === 'replace' ? r.mark.replaced : sideOf(c, r.value, r.dataPtr ?? r.ptr, s)) as any
  if (!isObject(p)) return { tokens: [] }
  const hname = String(p.name ?? r.label).toLowerCase()
  if (p.in === 'header' && IGNORED_HEADERS[hname]) return { tokens: [tok('note', 'ignored: ' + IGNORED_HEADERS[hname])], ignored: true }
  const out: Token[] = sentApart ? [] : sentNotes(c, n, p, s)
  // shared by the path item, or overriding a parameter of the path item
  const item = c.in.view.ref.pointer.slice(0, c.in.view.ref.pointer.lastIndexOf('/'))
  const shared = r.ptr.startsWith(item + '/parameters/')
  const itemParams = at(c, join(item, 'parameters'), s)
  const methods = keysOf(at(c, item, s)).filter((k) =>
    ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query'].includes(k),
  ).length
  if (shared && methods > 1) out.push(tok('note', 'from the path, all methods'))
  else if (
    !shared &&
    Array.isArray(itemParams) &&
    itemParams.some((q: any) => {
      const v = isObject(q) && typeof q.$ref === 'string' && refToPointer(q.$ref) ? (get(c.doc, refToPointer(q.$ref)!) as any) : q
      return isObject(v) && v.name === p.name && v.in === p.in
    })
  )
    out.push(tok('note', 'overrides the path-level one'))
  // moved to or from another location (the same parameter under another name or place)
  const moved = c.moved.get(r.id)
  if (moved) out.push(tok('note', moved))
  return { tokens: out }
}

/** the parameter object of a row on one side */
export const paramOf = (c: Ctx, r: Row, s: Side): any =>
  s === 'before' && r.mark?.action === 'replace' ? r.mark.replaced : sideOf(c, r.value, r.dataPtr ?? r.ptr, s)

/** how a parameter's value is written, as the keywords say it (defaults filled in), to compare the two sides */
export function sentKey(p: any): string {
  if (!isObject(p)) return ''
  const where = String(p.in ?? '')
  const style = String(p.style ?? (where === 'path' || where === 'header' ? 'simple' : 'form'))
  const explode = p.explode ?? style === 'form'
  return JSON.stringify([
    isObject(p.content) ? keysOf(p.content)[0] : '',
    style,
    explode,
    p.allowReserved === true,
    p.allowEmptyValue === true,
  ])
}

/** the serialization of a parameter changed between the two sides (in changes): it reads as a `Sent as` line */
export function sentChanged(c: Ctx, n: TNode): boolean {
  if (!c.diff || shared.onlySide || gone(n.row, 'before') || gone(n.row, 'after') || roleOf(n.row) !== 'parameter') return false
  const b = paramOf(c, n.row, 'before')
  const a = paramOf(c, n.row, 'after')
  return isObject(b) && isObject(a) && sentKey(b) !== sentKey(a)
}

/** `h:Sent as | -c:?status=open,paid | +c:?status=open&status=paid` under a parameter whose serialization changed */
export function sentLine(c: Ctx, n: TNode, depth: number): Line | undefined {
  if (!sentChanged(c, n)) return undefined
  const base = n.row.dataPtr ?? n.row.ptr
  const words = (s: Side): Token[] => {
    const p = paramOf(c, n.row, s)
    const notes = sentNotes(c, n, p, s)
    const name = String(p.name ?? n.row.label)
    const where = String(p.in ?? '')
    const sample = notes.find((t) => /^[?.;]|=/.test(t.text) && !t.text.startsWith('may be sent empty'))
    const out: Token[] = []
    if (isObject(p.content)) out.push(tok('code', keysOf(p.content)[0] ?? ''))
    else
      out.push(
        tok(
          'code',
          sample?.text ??
            (where === 'query' ? `?${name}=…` : where === 'cookie' ? `${name}=…` : where === 'path' ? `{${name}}` : `${name}: …`),
        ),
      )
    const style = String(p.style ?? (where === 'path' || where === 'header' ? 'simple' : 'form'))
    if (where === 'cookie' && style === 'form' && !isObject(p.content)) out.push(tok('note', 'percent-encoded'))
    if (p.allowReserved === true) out.push(tok('note', 'reserved characters allowed'))
    if (p.allowEmptyValue === true) out.push(tok('note', 'may be empty'))
    return labelled('Sent as', out)
  }
  const sev =
    sevAt(c, ...['style', 'explode', 'allowReserved', 'allowEmptyValue'].map((k) => join(base, k))) ??
    sevUnder(c, join(base, 'content')) ??
    n.row.mark?.type ??
    chainSeverity(n)
  return lineOf(depth, words, { sev })
}

/** the notes that say how a parameter's value is written: the URL it produces, sent as JSON, reserved / empty values */
export function sentNotes(c: Ctx, n: TNode, p: any, s: Side): Token[] {
  const r = n.row
  if (!isObject(p)) return []
  const out: Token[] = []
  const name = String(p.name ?? r.label)
  const where = String(p.in ?? '')
  const sch = schemaOf(c, r, s).s as any
  const type = isObject(sch) ? (sch.type ?? (isObject(sch.properties) ? 'object' : sch.items ? 'array' : undefined)) : undefined
  if (isObject(p.content)) {
    const mt = keysOf(p.content)[0] ?? ''
    if (where !== 'querystring') out.push(tok('note', /json/.test(mt) ? 'sent as JSON' : `sent as ${mediaWord(mt)}`))
  } else if (where === 'query' || where === 'cookie' || where === 'path') {
    const style = String(p.style ?? (where === 'path' ? 'simple' : where === 'cookie' && type === 'object' ? 'form' : 'form'))
    const explode = p.explode ?? style === 'form'
    const items = isObject(sch) ? sch.items : undefined
    const props = isObject(sch) && isObject(sch.properties) ? keysOf(sch.properties) : []
    const vals = [...new Set([0, 1, 2].map((i) => sampleOf(items, i)))]
    let u = ''
    if (where === 'query' && type === 'array')
      u =
        style === 'pipeDelimited'
          ? `?${name}=${vals.join('|')}`
          : style === 'spaceDelimited'
            ? `?${name}=${vals.join('%20')}`
            : explode
              ? `?${name}=${vals[0]}&${name}=${vals[1]}`
              : `?${name}=${vals.join(',')}`
    else if (where === 'query' && type === 'object' && props.length)
      u =
        style === 'deepObject'
          ? '?' +
            props
              .slice(0, 2)
              .map((k) => `${name}[${k}]=…`)
              .join('&')
          : explode
            ? '?' +
              props
                .slice(0, 2)
                .map((k) => `${k}=…`)
                .join('&')
            : `?${name}=` +
              props
                .slice(0, 2)
                .map((k) => `${k},…`)
                .join(',')
    else if (where === 'cookie' && type === 'object' && props.length)
      u = props
        .slice(0, 2)
        .map((k) => `${k}=…`)
        .join(style === 'form' ? '&' : '; ')
    else if (where === 'cookie' && style === 'cookie') u = `${name}=…`
    else if (where === 'path' && style === 'label') u = `.${type === 'array' ? vals.join('.') : '5'}`
    else if (where === 'path' && style === 'matrix') u = type === 'array' ? `;${name}=${vals.join(',')}` : `;${name}=5`
    if (u) out.push(tok('note', u))
    if (p.allowReserved === true) out.push(tok('note', 'sent as is, reserved characters allowed'))
    if (p.allowEmptyValue === true) out.push(tok('note', `may be sent empty: ?${name}=`))
  }
  return out
}

/** a multipart part: its media types (Accepts), JSON parts, part headers (from the media type's encoding) */
export function partNotes(c: Ctx, n: TNode, s: Side): { tokens: Token[]; ignored?: boolean } {
  const parentRow = c.byId.get(n.row.origin?.parentId ?? '')
  if (!parentRow || roleOf(parentRow) !== 'media' || !/^multipart\/|^application\/x-www-form-urlencoded/.test(parentRow.label))
    return { tokens: [] }
  const enc = at(c, join(join(parent(parentRow.ptr), 'encoding'), keyOf(n.row).replace(/^p:/, '')), s) as any
  if (!isObject(enc)) return { tokens: [] }
  const out: Token[] = []
  const ct = typeof enc.contentType === 'string' ? enc.contentType : ''
  const sch = schemaOf(c, n.row, s).s as any
  const binary =
    isObject(sch) &&
    (sch.format === 'binary' || (isObject(sch.items) && (sch.items as any).format === 'binary') || sch.contentMediaType !== undefined)
  if (ct && binary) {
    /* Accepts: a detail line of its own (acceptsLine) */
  } else if (/json/.test(ct)) out.push(tok('note', 'sent as JSON part'))
  else if (ct) out.push(tok('note', `sent as ${ct}`))
  for (const h of keysOf(enc.headers)) out.push(tok('note', `part header ${h}`))
  return { tokens: out }
}

/** the media type a row is shown under (walking up the row's parents) */
export function mediaOfRow(c: Ctx, r: Row): Row | undefined {
  for (let cur: Row | undefined = r; cur; cur = c.byId.get(cur.origin?.parentId ?? '')) if (roleOf(cur) === 'media') return cur
  return undefined
}

/** XML names under an XML media type: `element <animal>`, `attribute`, `wrapped: <tags><tag/></tags>`, text, CDATA */
export function xmlNotes(c: Ctx, n: TNode, s: Side): Token[] {
  const media = mediaOfRow(c, n.row)
  if (!media || !/xml/.test(media.label)) return []
  const sch = schemaOf(c, n.row, s).s as any
  if (!isObject(sch)) return []
  const x = isObject(sch.xml) ? sch.xml : {}
  const name = (v: any, fallback: string) => `${v.prefix ? v.prefix + ':' : ''}${v.name ?? fallback}`
  const out: Token[] = []
  const type = x.nodeType ?? (x.attribute === true ? 'attribute' : undefined)
  if (type === 'attribute') out.push(tok('note', 'attribute'))
  else if (type === 'text') out.push(tok('note', 'text content'))
  else if (type === 'cdata') out.push(tok('note', 'CDATA'))
  else if (sch.type === 'array' && x.wrapped === true) {
    const item = isObject(sch.items) && isObject((sch.items as any).xml) ? (sch.items as any).xml : {}
    out.push(tok('note', `wrapped: <${name(x, n.row.label)}><${name(item, n.row.label)}/></${name(x, n.row.label)}>`))
  } else if (type !== 'none' && (x.name || x.prefix) && n.row === media) out.push(tok('note', `element <${name(x, n.row.label)}>`))
  else if (type !== 'none' && (x.name || x.prefix) && sch.type !== 'array') out.push(tok('note', `element <${name(x, n.row.label)}>`))
  return out
}

/** `h:Accepts | c:image/png | …` under a file part of a multipart body */
export function acceptsLine(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): Line | undefined {
  const parentRow = c.byId.get(n.row.origin?.parentId ?? '')
  if (!parentRow || roleOf(parentRow) !== 'media' || !/^multipart\//.test(parentRow.label)) return undefined
  const ep = join(join(join(parent(parentRow.ptr), 'encoding'), keyOf(n.row).replace(/^p:/, '')), 'contentType')
  return lineOf(
    depth,
    (s) => {
      const ct = at(c, ep, s)
      const sch = schemaOf(c, n.row, s).s as any
      const binary =
        isObject(sch) &&
        (sch.format === 'binary' || (isObject(sch.items) && (sch.items as any).format === 'binary') || sch.contentMediaType !== undefined)
      return typeof ct === 'string' && binary
        ? labelled(
            'Accepts',
            ct.split(',').map((x) => tok('code', x.trim())),
          )
        : []
    },
    { inh, sev: sevAt(c, ep) },
  )
}

/** a part of a positional multipart body: its type (a file for a media type) and its encoding */
export function positionalPart(c: Ctx, n: TNode, s: Side): { type: Token[]; notes: Token[] } | undefined {
  const parentRow = c.byId.get(n.row.origin?.parentId ?? '')
  if (!parentRow || roleOf(parentRow) !== 'media' || !/^multipart\//.test(parentRow.label)) return undefined
  const key = keyOf(n.row)
  const base = parent(parentRow.ptr)
  const enc = (
    key.startsWith('pi:')
      ? (at(c, join(base, 'prefixEncoding'), s) as any)?.[Number(key.slice(3))]
      : key === 'items'
        ? at(c, join(base, 'itemEncoding'), s)
        : undefined
  ) as any
  const sch = schemaOf(c, n.row, s).s as any
  const ct =
    isObject(enc) && typeof enc.contentType === 'string'
      ? enc.contentType
      : isObject(sch) && typeof sch.contentMediaType === 'string'
        ? sch.contentMediaType
        : ''
  const fileish =
    isObject(sch) &&
    (sch.format === 'binary' || sch.contentMediaType !== undefined || (!sch.type && !sch.$ref && !isObject(sch.properties)))
  const type = fileish ? [tok('type', 'file')] : jsType(c, n, s).filter((t) => !(t.kind === 'type' && t.text === 'object'))
  const notes = /json/.test(ct) ? [tok('note', 'sent as JSON part')] : ct ? [tok('detailLabel', 'Accepts'), tok('code', ct)] : []
  return { type, notes }
}

/** an object with pattern keys: its additionalProperties are the other keys */
export function hasPatterns(c: Ctx, n: TNode, side: Side): boolean {
  const p = c.byId.get(n.row.origin?.parentId ?? '')
  const pv = p ? schemaOf(c, p, side).s : undefined
  return isObject(pv) && isObject((pv as any).patternProperties) && keysOf((pv as any).patternProperties).length > 0
}

/** `items` after prefixItems: the rest of a tuple, not every item */
export function isTupleRest(c: Ctx, n: TNode): boolean {
  const p = c.byId.get(n.row.origin?.parentId ?? '')
  const pv = p ? (p.value as any) : undefined
  return isObject(pv) && Array.isArray(pv.prefixItems)
}

/** notes a field line carries about rows the reader cannot open here */
export function rowNotes(_c: Ctx, r: Row): Token[] {
  // a cycle: a badge at the right end of the line; the line opens on demand to show the fields again
  if (r.cycle) return [tok('pill', 'recursive')]
  if (r.stubWhole) return [tok('note', 'not loaded')]
  if (r.expandable && !r.expanded) {
    const count = r.shape?.children.length ?? 0
    return [tok('note', `${count} field${count === 1 ? '' : 's'}${r.repeat ? ', shown above' : ''}`)]
  }
  return []
}
