/** Protobuf: files, messages, enums, extensions and rpcs. (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { get, isObject, join, keysOf, lastKey, parent, refToPointer } from '../../../core/pointer'
import { protoOneofs, protoSampleOf } from '../../../core/sample'
import { type Pointer } from '../../../core/types'
import type { Line, Token } from '../../model'
import { bodyLines, bodyLinesGen, contentOf, deferLines, partLine } from './children'
import { type Ctx, refShort, type Side, type TNode, tok, type TSection, type Whole, worst } from './context'
import { capital, labelled } from './details'
import { descriptionLine, keyvalue, operationLine, sectionLine, sectionOf } from './entries'
import { ownerDef, syntaxOf } from './phrases'
import { examples, generatedLine } from './openapi'
import { lineOf, push } from './tokens'
import { at, remapped, sevAt, sevUnder } from './values'
import { valueText } from './words'

/** whether a declaration is local to its file (edition 2024): `local`, or by the file's default_symbol_visibility */
export function protoLocal(c: Ctx, def: any, title: string, s: Side): boolean {
  if (!isObject(def)) return false
  const own = (def.options as any)?.visibility
  if (own === 'local') return true
  if (own === 'export') return false
  const file = typeof def.file === 'string' ? (at(c, join('/files', def.file), s) as any) : undefined
  if (String(file?.syntax ?? '') < '2024') return false
  const dflt = String(file?.options?.features?.default_symbol_visibility ?? 'EXPORT_TOP_LEVEL')
  const fqn = c.in.view.ref.subtitle ?? title
  const nested = String(fqn)
    .slice(String(file?.package ?? '').length + 1)
    .includes('.')
  return dflt === 'LOCAL_ALL' || (dflt === 'EXPORT_TOP_LEVEL' && nested) || (dflt === 'STRICT' && nested)
}

/** message-level features that differ from the default (json_format) */
export function protoMessageDetails(c: Ctx, ptr: Pointer, depth: number): Line[] {
  const out: Line[] = []
  push(
    out,
    lineOf(
      depth,
      (s) => {
        const v = at(c, join(ptr, 'jsonFormat'), s)
        return typeof v === 'string' && v !== 'ALLOW' && syntaxOf(c, at(c, ptr, s), s) !== 'proto2'
          ? labelled('Features', [tok('code', `json_format = ${v}`)])
          : []
      },
      { sev: sevAt(c, join(ptr, 'jsonFormat')) },
    ),
  )
  return out
}

/** in changes, the options of the enum a field uses when they changed (`allow_alias` added): the enum entry lists them */
export function enumOptionLines(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): Line[] {
  if (!c.diff || inh || c.whole) return []
  const ep = [n.row.shape?.through, contentOf(n).row.shape?.through].find(
    (p): p is Pointer => typeof p === 'string' && /^\/components\/enums\/[^/]+$/.test(p),
  )
  if (!ep || !sevUnder(c, join(ep, 'options'))) return []
  const opts = (s: Side) => (at(c, join(ep, 'options'), s) ?? {}) as Record<string, unknown>
  const out: Line[] = []
  for (const k of [...new Set([...keysOf(opts('before')), ...keysOf(opts('after'))])]) {
    if (k === 'features' || !sevUnder(c, join(join(ep, 'options'), k))) continue
    push(
      out,
      lineOf(depth, (s) => (opts(s)[k] !== undefined ? labelled(k, [tok('code', valueText(opts(s)[k]))]) : []), {
        sev: sevUnder(c, join(join(ep, 'options'), k)),
      }),
    )
  }
  return out
}

/** the detail lines of a Protobuf field: custom options, features that differ from the edition default */
export function protoFieldDetails(c: Ctx, n: TNode, depth: number, inh: Whole | undefined): Line[] {
  const out: Line[] = []
  const base = n.row.dataPtr ?? n.row.ptr
  const v = (s: Side) => (at(c, base, s) ?? {}) as any
  const opts = (s: Side) => (isObject(v(s).options) ? v(s).options : {}) as Record<string, unknown>
  for (const k of [...new Set([...keysOf(opts('before')), ...keysOf(opts('after'))])]) {
    if (k === 'features' || k === 'pb.cpp') continue
    push(
      out,
      lineOf(
        depth,
        (s) =>
          opts(s)[k] !== undefined
            ? labelled(k.includes('.') ? `(${k.split('.').pop()})` : k, [
                tok('code', typeof opts(s)[k] === 'string' ? String(opts(s)[k]) : valueText(opts(s)[k])),
              ])
            : [],
        { inh, sev: sevUnder(c, join(join(base, 'options'), k)) },
      ),
    )
  }
  const feats = (s: Side): Token[] => {
    const f: Token[] = []
    const val = v(s)
    const items = val.type === 'array' && isObject(val.items) ? val.items : val
    if ((val.utf8Validation === false || items?.utf8Validation === false) && syntaxOf(c, ownerDef(c, n.row), s) !== 'proto2')
      f.push(tok('code', 'utf8_validation = NONE'))
    const fcpp = at(c, join(join(join(base, 'options'), 'features'), 'pb.cpp'), s)
    const cpp = (opts(s) as any)['pb.cpp'] ?? fcpp ?? val['pb.cpp']
    if (isObject(cpp)) for (const k of keysOf(cpp)) f.push(tok('code', `(pb.cpp).${k} = ${cpp[k]}`))
    if (typeof val.jsonFormat === 'string' && val.jsonFormat !== 'ALLOW') f.push(tok('code', `json_format = ${val.jsonFormat}`))
    return f
  }
  push(
    out,
    lineOf(depth, (s) => labelled('Features', feats(s)), {
      inh,
      sev: worst(
        sevAt(c, join(base, 'utf8Validation')),
        sevUnder(c, join(base, 'pb.cpp')),
        sevUnder(c, join(join(join(base, 'options'), 'features'), 'pb.cpp')),
        sevAt(c, join(base, 'jsonFormat')),
      ),
    }),
  )
  return out
}

/** a .proto file: syntax or edition, package, description, imports with public / weak / option, options, features */
export function protoFile(c: Ctx): Line[] {
  const ref = c.in.view.ref
  const f = (s: Side) => (at(c, ref.pointer, s) ?? {}) as any
  const out: Line[] = []
  const syntaxWord = (x: unknown) => (/^\d{4}$/.test(String(x)) ? `edition ${x}` : String(x ?? ''))
  push(
    out,
    lineOf(
      0,
      (s) => [tok('label', ref.title), tok('type', syntaxWord(f(s).syntax)), ...(f(s).package ? [tok('code', String(f(s).package))] : [])],
      { sev: worst(sevAt(c, join(ref.pointer, 'syntax')), sevAt(c, join(ref.pointer, 'package'))) },
    ),
  )
  push(
    out,
    lineOf(1, (s) => (typeof f(s).description === 'string' ? [tok('description', f(s).description.trim())] : []), {
      sev: sevAt(c, join(ref.pointer, 'description')),
    }),
  )
  // its imports, each a line (the merged list: an import added or removed is on its side only)
  const ip = join(ref.pointer, 'imports')
  const merged = get(c.doc, ip)
  if (Array.isArray(merged))
    merged.forEach((_x, i) => {
      const q = join(ip, i)
      push(
        out,
        lineOf(1, (s) => (at(c, q, s) !== undefined ? labelled('import', [tok('code', String(at(c, q, s)))]) : []), {
          sev: sevUnder(c, q),
        }),
      )
    })
  // its options as written (custom ones by their short name in parentheses), a message-valued one (features) a line
  // per field: `features.field_presence  IMPLICIT`
  const op = join(ref.pointer, 'options')
  const obj = (v: unknown) => (isObject(v) ? v : {}) as Record<string, unknown>
  const name = (k: string) => (k.includes('.') ? `(${k.split('.').pop()})` : k)
  const text = (v: unknown) => (typeof v === 'string' ? v : valueText(v))
  const optionLine = (q: Pointer, label: string, v: (s: Side) => unknown) =>
    push(
      out,
      lineOf(1, (s) => (v(s) !== undefined ? labelled(label, [tok('code', text(v(s)))]) : []), { sev: sevUnder(c, q) }),
    )
  const opts = (s: Side) => obj(at(c, op, s))
  for (const k of [...new Set([...keysOf(opts('before')), ...keysOf(opts('after'))])]) {
    const q = join(op, k)
    if ([opts('before')[k], opts('after')[k]].some(isObject)) {
      const sub = (s: Side) => obj(opts(s)[k])
      for (const f of [...new Set([...keysOf(sub('before')), ...keysOf(sub('after'))])])
        optionLine(join(q, f), `option ${name(k)}.${f}`, (s) => sub(s)[f])
    } else optionLine(q, `option ${name(k)}`, (s) => opts(s)[k])
  }
  // what the file declares is stacked under it (each its own entry): no lists here
  return out
}

export function protoRpc(c: Ctx, secs: TSection[]): Line[] {
  const ref = c.in.view.ref
  const out: Line[] = []
  const service = refShort(ref.id.replace(/^rpc:/, '').split('/')[0])
  out.push(
    operationLine(
      c,
      'RPC',
      () => `${service}.${ref.title}`,
      () => [],
      [],
    ),
  )
  push(out, descriptionLine(c, sectionOf(secs, 'description'), 1))
  const http = sectionOf(secs, 'http')
  for (const r of http?.items ?? []) {
    const verb = ['get', 'put', 'post', 'delete', 'patch'].includes(r.label)
    push(
      out,
      lineOf(
        1,
        (s) =>
          keyvalue(c, r, s) !== undefined
            ? verb
              ? [tok('detailLabel', 'HTTP'), tok('method', r.label.toUpperCase()), tok('code', keyvalue(c, r, s)!)]
              : [tok('detailLabel', r.label === 'body' ? 'HTTP body' : capital(r.label)), tok('code', keyvalue(c, r, s)!)]
            : [],
        { own: r.mark?.action === 'add' || r.mark?.action === 'remove' ? r.mark : undefined, sev: worst(r.change) },
      ),
    )
  }
  for (const id of ['idem', 'options'])
    for (const r of sectionOf(secs, id)?.items ?? []) {
      const label = id === 'idem' ? 'Safe to retry' : r.label
      const IDEM: Record<string, string> = { NO_SIDE_EFFECTS: 'yes, no side effects', IDEMPOTENT: 'yes', IDEMPOTENCY_UNKNOWN: 'not known' }
      push(
        out,
        lineOf(
          1,
          (s) =>
            keyvalue(c, r, s) !== undefined
              ? [
                  tok('detailLabel', label),
                  id === 'idem' ? tok('text', IDEM[keyvalue(c, r, s)!] ?? keyvalue(c, r, s)!) : tok('code', keyvalue(c, r, s)!),
                ]
              : [],
          { own: r.mark?.action === 'add' || r.mark?.action === 'remove' ? r.mark : undefined, sev: worst(r.change) },
        ),
      )
    }
  for (const [id, word] of [
    ['request', 'Request'],
    ['response', 'Returns'],
  ] as const) {
    const node = sectionOf(secs, id)?.nodes[0]
    if (!node) continue
    // a REQUEST / RETURNS bar with the message (and "a stream of") in its caption, the fields under it; when the type
    // itself changed, a Type line under the bar carries the change
    const part = partLine(c, node, 0, () => [tok('detailLabel', 'Type')])
    const same = !part || part.change.action === 'same'
    out.push(
      sectionLine(
        word,
        same && part
          ? part.tokens
              .slice(1)
              .map((t, k) => (k && t.kind !== 'type' && t.kind !== 'label' ? '· ' : '') + t.text)
              .join(' ')
          : '',
        node.row,
      ),
    )
    if (!same) out.push(part!)
    const inh0 =
      node.row.inherited ?? (node.row.mark?.action === 'add' || node.row.mark?.action === 'remove' ? node.row.mark.action : undefined)
    append(out, rpcExampleLines(c, node, inh0))
    const inh =
      node.row.inherited ?? (node.row.mark?.action === 'add' || node.row.mark?.action === 'remove' ? node.row.mark.action : undefined)
    append(
      out,
      deferLines(
        c,
        () => bodyLinesGen(c, node, 0, inh, true),
        () => bodyLines(c, node, 0, inh, true),
      ),
    )
  }
  return out
}

/** the protoapi document an example is made from on one side: documentation, the entry's slice; a comparison, that side's own */
const protoDocAt = (c: Ctx, s: Side): unknown => (c.diff ? c.in.sideDocs?.(s) : c.doc)
/** a pointer of the merged document on one side (the before side's may have moved) */
const sidePtr = (c: Ctx, p: Pointer, s: Side): Pointer => (c.diff && s === 'before' ? (remapped(p) ?? p) : p)

/** the message an rpc's request or response names on one side (its pointer in that side's document) */
function rpcMessage(c: Ctx, node: TNode, s: Side): { doc: unknown; ptr: Pointer } | undefined {
  const doc = protoDocAt(c, s)
  if (doc === undefined) return undefined
  const ref = (get(doc, sidePtr(c, node.row.ptr, s)) as any)?.schema?.$ref
  const ptr = typeof ref === 'string' ? refToPointer(ref) : undefined
  return ptr !== undefined ? { doc, ptr } : undefined
}

const exampleTokens = (v: unknown, name?: string): Token[] => [
  tok('detailLabel', 'Example'),
  tok('note', 'generated'),
  ...(name !== undefined ? [tok('text', name)] : []),
  tok('code', valueText(v)),
]

/**
 * The example of an rpc's request or response, made from its message in the Protobuf JSON mapping (one message of a
 * stream: its place says so). A message with a oneof has an example per member of its first oneof instead, each under
 * its member's option (see `protoMemberExample`).
 */
function rpcExampleLines(c: Ctx, node: TNode, inh: Whole | undefined): Line[] {
  const l = generatedLine(c, 0, inh, (s) => {
    const m = rpcMessage(c, node, s)
    if (!m || protoOneofs(m.doc, m.ptr).length) return []
    return exampleTokens(protoSampleOf(m.doc, m.ptr))
  })
  return l ? examples([l]) : []
}

/**
 * A member of the first oneof of an rpc's request or response message: the message's example with that member set,
 * titled by the member's name. Its line goes under the member's option, so the examples follow the member chosen in
 * the lines (empty for any other oneof, and outside an rpc's message).
 */
export function protoMemberExample(c: Ctx, oneof: string, m: TNode, depth: number, inh: Whole | undefined): Line[] {
  if (!c.in.view.ref.id.startsWith('rpc:') || !/^(request|response)\/\1\/f:[^/]+$/.test(m.row.id)) return []
  const fp = m.row.dataPtr ?? m.row.ptr
  const field = lastKey(fp)
  const owner = parent(parent(fp))
  const l = generatedLine(c, depth, inh, (s) => {
    const doc = protoDocAt(c, s)
    if (doc === undefined) return []
    const msg = sidePtr(c, owner, s)
    const first = protoOneofs(doc, msg)[0]
    if (first?.name !== oneof || !first.members.includes(field)) return []
    return exampleTokens(protoSampleOf(doc, msg, undefined, undefined, { [oneof]: field }), field)
  })
  return l ? examples([l]) : []
}

/**
 * A message entry's generated example (design 002 D-18, `schemaExamples`): the message in the Protobuf JSON mapping, its
 * first oneof's first member set, made from each side's own document.
 */
export function protoMessageExample(c: Ctx, ptr: Pointer, depth: number): Line[] {
  const l = generatedLine(c, depth, c.whole, (s) => {
    const doc = protoDocAt(c, s)
    if (doc === undefined) return []
    const msg = sidePtr(c, ptr, s)
    return get(doc, msg) === undefined ? [] : exampleTokens(protoSampleOf(doc, msg))
  })
  return l ? examples([l]) : []
}
