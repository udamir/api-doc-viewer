/** OpenAPI: the document (info, security, servers), operations, parameters, bodies, responses, links, callbacks. (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { protoSampleOf, sampleOf as schemaSample } from '../../../core/sample'
import { protoDocOf } from '../../../core/proto-parse'
import { topType, total } from '../../../core/diff-types'
import { get, isObject, join, keysOf, parent, refToPointer } from '../../../core/pointer'
import { type MarkMeta, type Pointer } from '../../../core/types'
import type { ChoiceOption, Line, Token } from '../../model'
import { derefAt, entity } from './asyncapi'
import { bodyLines, bodyLinesGen, fold, kidGroups, partLine, withOptions } from './children'
import { type Ctx, oneLine, roleOf, type Side, type TNode, tok, type TSection, type Whole, worst } from './context'
import { labelled } from './details'
import { protoMessageOf, protoSource } from './embed'
import {
  deprecatedOn,
  deprecationPtrs,
  descriptionLine,
  entryValue,
  keyvalue,
  kv,
  operationLine,
  sectionInh,
  sectionLine,
  sectionOf,
  tagsOf,
} from './entries'
import { chainSeverity, IGNORED_HEADERS, ownAct, rowNotes, xmlNotes } from './fields'
import { typeOf, unescapeKey } from './phrases'
import { lineOf, push } from './tokens'
import { at, gone, remapped, sevAt, sevUnder, shared } from './values'
import { statusTitle, valueText } from './words'

/** one security requirement in words: every scheme it needs, joined with `and` */
function requirementWords(c: Ctx, req: unknown, s: Side): Token[] {
  if (!isObject(req)) return []
  const names = keysOf(req)
  if (!names.length) return [tok('text', 'no sign-in')]
  return names.flatMap((name, i) => {
    const scheme = at(c, join('/components/securitySchemes', name), s) as any
    const scopes = Array.isArray(req[name]) ? (req[name] as unknown[]).map(String) : []
    return [...(i ? [tok('note', 'and')] : []), ...schemeWords(scheme, name, scopes)]
  })
}

/** a security scheme as a phrase: `API key in header | c:X-Api-Key`, `OAuth 2 with | c:pets:read`, `client certificate` */
function schemeWords(scheme: any, name: string, scopes: string[]): Token[] {
  const chips = scopes.map((x) => tok('code', x))
  const dep = isObject(scheme) && scheme.deprecated === true
  const words = (text: string, ...rest: Token[]): Token[] => [
    tok(dep ? 'deprecatedName' : 'text', text),
    ...rest,
    ...(dep ? [tok('deprecated', 'Deprecated')] : []),
  ]
  // roles on schemes other than OAuth 2 / OpenID Connect (3.1)
  const roles = chips.length ? [tok('text', 'with'), ...chips] : []
  if (!isObject(scheme)) return words(name, ...roles)
  switch (scheme.type) {
    case 'apiKey':
      return words(`API key in ${scheme.in ?? 'header'}`, ...(scheme.name ? [tok('code', String(scheme.name))] : []), ...roles)
    case 'http': {
      const sc = String(scheme.scheme ?? '').toLowerCase()
      if (sc === 'basic') return words('HTTP basic', ...roles)
      if (sc === 'bearer')
        return words('bearer token', ...(scheme.bearerFormat ? [tok('code', String(scheme.bearerFormat))] : []), ...roles)
      return words('HTTP', tok('code', String(scheme.scheme ?? name)), ...roles)
    }
    case 'oauth2':
      return words(chips.length ? 'OAuth 2 with' : 'OAuth 2', ...chips)
    case 'openIdConnect':
      return words(chips.length ? 'OpenID Connect with' : 'OpenID Connect', ...chips)
    case 'mutualTLS':
      return words('client certificate', ...roles)
    default:
      return words(name, ...roles)
  }
}

/** the Access line of an operation: its own requirements, else the document's (never for webhooks) */
function accessLine(c: Ctx, sec: TSection | undefined, opPtr: Pointer, webhook: boolean): Line | undefined {
  const own = join(opPtr, 'security')
  const side = (s: Side): Token[] => {
    let list = at(c, own, s)
    if (list === undefined && !webhook) list = at(c, '/security', s)
    if (!Array.isArray(list)) return []
    if (!list.length) return labelled('Access', [tok('text', 'public, no sign-in')])
    return labelled(
      'Access',
      list.flatMap((req, i) => [...(i ? [tok('note', 'or')] : []), ...requirementWords(c, req, s)]),
    )
  }
  const named = new Set<string>()
  for (const s of ['before', 'after'] as Side[]) {
    const list = at(c, own, s) ?? (webhook ? undefined : at(c, '/security', s))
    if (Array.isArray(list)) for (const req of list) for (const k of keysOf(req)) named.add(join('/components/securitySchemes', k))
  }
  const inScheme = (p: Pointer) => [...named].some((q) => p === q || p.startsWith(q + '/'))
  const sev = worst(sevUnder(c, own), webhook ? undefined : sevUnder(c, '/security'), ...[...named].map((q) => sevUnder(c, q)))
  void inScheme
  void sec
  return lineOf(1, side, { sev })
}

/** `h:Server | c:url | o:name | o:or | …`, then each variable as a field one step in */
function serverLines(c: Ctx, ptr: Pointer, depth: number): Line[] {
  const out: Line[] = []
  const list = (s: Side) => at(c, ptr, s)
  const sev = sevUnder(c, ptr)
  push(
    out,
    lineOf(
      depth,
      (s) => {
        const v = list(s)
        if (!Array.isArray(v) || !v.length) return []
        return labelled(
          'Server',
          v.flatMap((srv: any, i: number) => [
            ...(i ? [tok('note', 'or')] : []),
            ...(isObject(srv)
              ? [
                  tok('code', String(srv.url ?? '')),
                  ...(srv.name
                    ? [tok('note', String(srv.name))]
                    : srv.description && !srv.name
                      ? [tok('note', oneLine(srv.description))]
                      : []),
                ]
              : []),
          ]),
        )
      },
      { sev },
    ),
  )
  const after = list('after') ?? list('before')
  if (Array.isArray(after))
    after.forEach((srv: any, i: number) => {
      for (const name of keysOf(isObject(srv) ? srv.variables : undefined)) {
        const vp = join(join(join(ptr, i), 'variables'), name)
        const vsev = sevUnder(c, vp)
        push(
          out,
          lineOf(depth + 1, (s) => (at(c, vp, s) !== undefined ? [tok('name', name), tok('type', 'string')] : []), {
            sev: c.marks.get(vp)?.type,
          }),
        )
        push(
          out,
          lineOf(
            depth + 2,
            (s) => {
              const v = at(c, vp, s) as any
              if (!isObject(v)) return []
              return [
                ...labelled('Allowed', Array.isArray(v.enum) ? v.enum.map((e: unknown) => tok('chip', valueText(e))) : []),
                ...labelled('Default', v.default !== undefined ? [tok('code', valueText(v.default))] : []),
              ]
            },
            { sev: vsev },
          ),
        )
        push(
          out,
          lineOf(
            depth + 2,
            (s) => {
              const d = (at(c, vp, s) as any)?.description
              return typeof d === 'string' && d.trim() ? [tok('description', d.trim())] : []
            },
            { sev: sevAt(c, join(vp, 'description')) },
          ),
        )
      }
    })
  return out
}

/** `h:Docs | x:<description> | c:<url>` */
export function docsLine(c: Ctx, ptr: Pointer, depth: number): Line | undefined {
  return lineOf(
    depth,
    (s) => {
      const v = at(c, ptr, s) as any
      return isObject(v) && v.url
        ? labelled('Docs', [...(v.description ? [tok('text', oneLine(v.description))] : []), tok('code', String(v.url))])
        : []
    },
    { sev: sevUnder(c, ptr) },
  )
}

/** the document entry: title and version, summary, description, specification, contact, license, terms, docs, servers, sign-in */
export function openapiDocument(c: Ctx): Line[] {
  const out: Line[] = []
  const info = (s: Side) => (at(c, '/info', s) ?? {}) as any
  // the overview: a bar that folds the API's info, as Sign-in and Servers fold theirs
  out.push(sectionLine('Info', '', undefined))
  // the API's title: a named thing, not a field (no optional badge)
  push(
    out,
    entity(
      lineOf(
        0,
        (s) => [
          tok('name', String(info(s).title ?? 'API')),
          ...(info(s).version !== undefined ? [tok('chip', String(info(s).version))] : []),
        ],
        { sev: worst(sevAt(c, '/info/title'), sevAt(c, '/info/version')) },
      ),
    ),
  )
  // the summary is an attribute, as an operation's (a bare note would read as a field)
  push(
    out,
    lineOf(1, (s) => (typeof info(s).summary === 'string' ? labelled('Summary', [tok('text', oneLine(info(s).summary))]) : []), {
      sev: sevAt(c, '/info/summary'),
    }),
  )
  push(
    out,
    lineOf(
      1,
      (s) =>
        typeof info(s).description === 'string' && info(s).description.trim() ? [tok('description', info(s).description.trim())] : [],
      { sev: sevAt(c, '/info/description') },
    ),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const v = at(c, '/openapi', s)
        return v !== undefined ? labelled('Specification', [tok('code', `OpenAPI ${v}`)]) : []
      },
      { sev: sevAt(c, '/openapi') },
    ),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const v = info(s).contact
        return isObject(v)
          ? labelled('Contact', [
              ...(v.name ? [tok('text', String(v.name))] : []),
              ...(v.email ? [tok('code', String(v.email))] : []),
              ...(v.url ? [tok('code', String(v.url))] : []),
            ])
          : []
      },
      { sev: sevUnder(c, '/info/contact') },
    ),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const v = info(s).license
        return isObject(v) ? labelled('License', [tok('code', String(v.identifier ?? v.name ?? ''))]) : []
      },
      { sev: sevUnder(c, '/info/license') },
    ),
  )
  push(
    out,
    lineOf(1, (s) => (info(s).termsOfService ? labelled('Terms', [tok('code', String(info(s).termsOfService))]) : []), {
      sev: sevAt(c, '/info/termsOfService'),
    }),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const v = at(c, '/jsonSchemaDialect', s)
        return typeof v === 'string' && v !== 'https://spec.openapis.org/oas/3.1/dialect/base'
          ? labelled('Schema dialect', [tok('code', v)])
          : []
      },
      { sev: sevAt(c, '/jsonSchemaDialect') },
    ),
  )
  push(out, docsLine(c, '/externalDocs', 1))
  append(out, serverLines(c, '/servers', 1))
  // in changes, the global requirement when it changed (operations show it as their Access)
  if (c.diff && sevUnder(c, '/security')) push(out, accessLine(c, undefined, '', false))
  // the sign-in schemes the document declares
  const schemes = (s: Side) => (at(c, '/components/securitySchemes', s) ?? {}) as Record<string, any>
  const names = [...new Set([...keysOf(schemes('before')), ...keysOf(schemes('after'))])]
  if (names.length) {
    out.push(
      sectionLine('Security', `${keysOf(schemes('after')).length} scheme${keysOf(schemes('after')).length === 1 ? '' : 's'}`, undefined),
    )
    for (const name of names) {
      const sp = join('/components/securitySchemes', name)
      const m = c.marks.get(sp)
      // a sign-in scheme is a named thing, not a field: no optional badge
      push(
        out,
        entity(
          lineOf(
            0,
            (s) => {
              const v = schemes(s)[name]
              return isObject(v)
                ? [
                    tok(v.deprecated ? 'deprecatedName' : 'name', name),
                    ...schemeWords({ ...v, deprecated: false }, name, []).filter((t) => t.kind !== 'code'),
                    ...(v.deprecated ? [tok('deprecated', 'Deprecated')] : []),
                  ]
                : []
            },
            {
              own: m && m.action !== 'replace' ? m : undefined,
              sev: worst(m?.type, sevAt(c, join(sp, 'type')), sevAt(c, join(sp, 'deprecated'))),
            },
          ),
        ),
      )
      push(
        out,
        lineOf(
          1,
          (s) => {
            const d = schemes(s)[name]?.description
            return typeof d === 'string' && d.trim() ? [tok('description', d.trim())] : []
          },
          { sev: sevAt(c, join(sp, 'description')) },
        ),
      )
      for (const [key, word] of [
        ['in', 'In'],
        ['name', 'Name'],
        ['bearerFormat', 'Format'],
        ['openIdConnectUrl', 'Discovery URL'],
        ['oauth2MetadataUrl', 'Metadata URL'],
      ] as const)
        push(
          out,
          lineOf(
            1,
            (s) => {
              const v = schemes(s)[name]?.[key]
              return v !== undefined && !(key === 'name' || key === 'in') ? labelled(word, [tok('code', String(v))]) : []
            },
            { sev: sevAt(c, join(sp, key)) },
          ),
        )
      // (read at their own pointers: marks this deep are past what a side of the whole map applies)
      const flows = (s: Side) => (at(c, join(sp, 'flows'), s) ?? {}) as Record<string, any>
      for (const f of [...new Set([...keysOf(flows('before')), ...keysOf(flows('after'))])]) {
        const fp = join(join(sp, 'flows'), f)
        const FLOW: Record<string, string> = {
          authorizationCode: 'authorization code',
          clientCredentials: 'client credentials',
          implicit: 'implicit',
          password: 'password',
          deviceAuthorization: 'device authorization',
        }
        push(
          out,
          lineOf(1, (s) => (isObject(flows(s)[f]) ? labelled('Flow', [tok('text', FLOW[f] ?? f)]) : []), {
            own: (() => {
              const fm = c.marks.get(fp)
              return fm && fm.action !== 'replace' ? fm : undefined
            })(),
            sev: c.marks.get(fp)?.type,
          }),
        )
        // the lines of a flow added or removed as a whole carry its tint
        const fm = c.marks.get(fp)
        const fInh = fm?.action === 'add' || fm?.action === 'remove' ? (fm.action as Whole) : undefined
        for (const [key, word] of [
          ['authorizationUrl', 'Authorization URL'],
          ['deviceAuthorizationUrl', 'Device URL'],
          ['tokenUrl', 'Token URL'],
          ['refreshUrl', 'Refresh URL'],
        ] as const)
          push(
            out,
            lineOf(
              2,
              (s) => {
                const v = flows(s)[f]?.[key]
                return v !== undefined ? labelled(word, [tok('code', String(v))]) : []
              },
              { inh: fInh, sev: sevAt(c, join(fp, key)) },
            ),
          )
        const scopes = (s: Side) => (isObject(flows(s)[f]) ? (at(c, join(fp, 'scopes'), s) ?? {}) : {}) as Record<string, any>
        push(
          out,
          lineOf(
            2,
            (s) =>
              labelled(
                'Scopes',
                keysOf(scopes(s)).map((k) => tok('chip', k)),
              ),
            { inh: fInh, sev: sevUnder(c, join(fp, 'scopes')) },
          ),
        )
        for (const k of [...new Set([...keysOf(scopes('before')), ...keysOf(scopes('after'))])])
          push(
            out,
            lineOf(3, (s) => (scopes(s)[k] !== undefined ? [tok('chip', k), tok('text', oneLine(scopes(s)[k]))] : []), {
              inh: fInh,
              sev: c.marks.get(join(join(fp, 'scopes'), k))?.type,
            }),
          )
      }
    }
  }
  return out
}

/**
 * every member the removed response had is still a member of the added one (object keys, outside references), so
 * drawing the added response's rows with the removed one as their before side loses nothing
 */
function keeps(a: unknown, b: unknown): boolean {
  if (!isObject(a)) return true
  if (!isObject(b)) return false
  if (typeof a.$ref === 'string' || typeof b.$ref === 'string') return a.$ref === b.$ref
  return keysOf(a).every(
    (k) => k === 'description' || k === 'summary' || k === 'example' || k === 'examples' || (k in b ? keeps(a[k], b[k]) : !isObject(a[k])),
  )
}

export function openapiOperation(c: Ctx, secs: TSection[]): Line[] {
  const out: Line[] = []
  for (const piece of openapiOperationGen(c, secs, false)) append(out, piece)
  return out
}

/** a request body or a response: its lines, the body's fields last (`stream`: one top-level field group at a time) */
function* bodySection(c: Ctx, p: { out: Line[]; body?: BodyPart }, stream: boolean): Generator<Line[]> {
  if (!p.body) yield p.out
  else if (!stream) yield append(p.out, bodyLines(c, p.body.n, p.body.depth, p.body.inh))
  else {
    yield p.out
    yield* bodyLinesGen(c, p.body.n, p.body.depth, p.body.inh)
  }
}

/**
 * The operation's lines in document order, in pieces: the operation's own lines, then section by section; with
 * `stream` the request body and the responses come one top-level field group at a time (option C).
 * Everything that needs the whole entry (moved parameters, replaced responses) is
 * read from the row tree before the first piece.
 */
export function* openapiOperationGen(c: Ctx, secs: TSection[], stream: boolean): Generator<Line[]> {
  const ref = c.in.view.ref
  let out: Line[] = []
  // a parameter removed in one place and added in another under the same name (case, X- prefix and dashes aside)
  if (c.diff) {
    const norm = (x: string) =>
      x
        .toLowerCase()
        .replace(/^x-/, '')
        .replace(/[^a-z0-9]/g, '')
    const params = secs
      .filter((x) => x.section.id.startsWith('params-'))
      .flatMap((x) => x.nodes.map((n) => ({ n, loc: x.section.id.slice(7) })))
    const word = (l: string) => (l === 'querystring' ? 'Query string' : l.charAt(0).toUpperCase() + l.slice(1))
    for (const a of params)
      for (const b of params) {
        if (
          a.loc === b.loc ||
          a.n.row.mark?.action !== 'remove' ||
          b.n.row.mark?.action !== 'add' ||
          norm(a.n.row.label) !== norm(b.n.row.label)
        )
          continue
        c.moved.set(a.n.row.id, `moved to ${word(b.loc)}`)
        c.moved.set(b.n.row.id, `moved from ${word(a.loc)}`)
      }
  }
  const method = (ref.badge?.token && ref.badge.token !== 'other' ? ref.badge.token : (ref.badge?.text ?? 'OP')).toUpperCase()
  const path = String(c.in.view.header.path ?? ref.subtitle ?? '').replace(/^webhook /, '')
  const op = sectionOf(secs, 'operation')
  const summary = kv(op, 'summary')
  if (ref.kind === 'webhook') out.push(sectionLine(`Webhook · ${path}`, 'we call the URL you registered', undefined))
  const badges = (s: Side) => {
    const declared = (at(c, '/tags', s) ?? []) as any[]
    const kinds = new Map(
      (Array.isArray(declared) ? declared : [])
        .filter((d) => isObject(d) && typeof d.kind === 'string' && d.kind !== 'nav')
        .map((d) => [String(d.name), d]),
    )
    return tagsOf(entryValue(c, 'tags', s))
      .filter((t) => kinds.has(t))
      .map((t) => tok('chip', t))
  }
  out.push(
    operationLine(
      c,
      method,
      () => path,
      (s) => [...(ref.kind === 'webhook' ? [tok('note', 'webhook')] : []), ...badges(s)],
      [join(ref.pointer, 'tags')],
      (s) => !!keyvalue(c, summary, s),
    ),
  )
  // the summary is the endpoint's title: an attribute line, not words on the method line; a deprecated endpoint's
  // badge stands beside it (the method line stays one line)
  const bothSummarized = !!keyvalue(c, summary, 'before') && !!keyvalue(c, summary, 'after')
  push(
    out,
    lineOf(
      1,
      (s) =>
        labelled(
          'Summary',
          keyvalue(c, summary, s)
            ? [tok('text', keyvalue(c, summary, s)!), ...(deprecatedOn(c, s) ? [tok('deprecated', 'Deprecated')] : [])]
            : [],
        ),
      { sev: worst(summary?.change, summary?.mark?.type, bothSummarized ? sevAt(c, ...deprecationPtrs(c)) : undefined) },
    ),
  )
  push(out, descriptionLine(c, sectionOf(secs, 'description'), 1))
  const id = kv(op, 'operationId')
  push(
    out,
    lineOf(1, (s) => labelled('Operation', keyvalue(c, id, s) ? [tok('code', keyvalue(c, id, s)!)] : []), {
      sev: worst(id?.change, id?.mark?.type),
    }),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        // navigation tags by their summary (3.2); badge tags are chips on the operation line instead
        const declared = (at(c, '/tags', s) ?? []) as any[]
        const info = (t: string) => (Array.isArray(declared) ? declared.find((d) => isObject(d) && d.name === t) : undefined)
        return labelled(
          'Tags',
          tagsOf(entryValue(c, 'tags', s))
            .filter((t) => {
              const d = info(t)
              return !(isObject(d) && typeof d.kind === 'string' && d.kind !== 'nav')
            })
            .map((t) => tok('chip', String(info(t)?.summary ?? t))),
        )
      },
      { sev: sevAt(c, join(ref.pointer, 'tags')) ?? worst(kv(op, 'tags')?.change) },
    ),
  )
  push(out, accessLine(c, sectionOf(secs, 'security'), ref.pointer, ref.kind === 'webhook'))
  // servers that override the document's: the operation's, else its path item's
  const opServers = join(ref.pointer, 'servers')
  const itemServers = join(ref.pointer.slice(0, ref.pointer.lastIndexOf('/')), 'servers')
  append(
    out,
    serverLines(c, at(c, opServers, 'after') !== undefined || at(c, opServers, 'before') !== undefined ? opServers : itemServers, 1),
  )
  push(out, docsLine(c, join(ref.pointer, 'externalDocs'), 1))
  // a response removed and one added with the same description: a replaced status, one line; the body is compared
  // as one (changes behind a reference keep their marks, inline ones are diffed by value)
  const pairs = new Map<TSection, TSection>()
  if (c.diff && !c.whole) {
    const rs = secs.filter((x) => x.section.id.startsWith('response-'))
    for (const a of rs)
      for (const b of rs) {
        if (a.row.mark?.action !== 'remove' || b.row.mark?.action !== 'add' || pairs.has(a) || [...pairs.values()].includes(b)) continue
        const da = at(c, join(a.section.pointer!, 'description'), 'before')
        const db = at(c, join(b.section.pointer!, 'description'), 'after')
        if (da === db && keeps(at(c, a.section.pointer!, 'before'), at(c, b.section.pointer!, 'after'))) pairs.set(a, b)
      }
  }
  const paired = new Set([...pairs.values()])
  for (const s of secs) {
    if (out.length) {
      yield out
      out = []
    }
    const id = s.section.id
    if (paired.has(s)) continue
    if (pairs.has(s)) {
      const b = pairs.get(s)!
      const sev = worst(s.row.mark?.type, b.row.mark?.type) ?? 'unclassified'
      const desc = at(c, join(b.section.pointer!, 'summary'), 'after') ?? at(c, join(b.section.pointer!, 'description'), 'after')
      out.push({
        kind: 'line',
        depth: 0,
        change: { action: 'change', severity: sev },
        tokens: [
          tok('status', statusTitle(s.section.id.slice(9)), 'remove'),
          tok('status', statusTitle(b.section.id.slice(9)), 'add'),
          ...(desc ? [tok('type', oneLine(desc))] : []),
        ],
      })
      // the added response as if it had been there before, its before side read from the removed one
      // (a member the removed response did not have stays added)
      shared.remap = { from: b.section.pointer!, to: s.section.pointer! }
      const keep = (n: TNode): TNode => {
        const q = remapped(n.row.dataPtr ?? n.row.ptr)
        if (q !== undefined && get(c.doc, q) === undefined)
          return { ...n, row: { ...n.row, inherited: undefined, mark: { action: 'add', type: 'unclassified' } } }
        return {
          row: { ...n.row, inherited: n.row.inherited === 'add' ? undefined : n.row.inherited },
          details: n.details.map((d) => ({ ...d, inherited: d.inherited === 'add' ? undefined : d.inherited })),
          kids: n.kids.map(keep),
        }
      }
      try {
        append(out, response(c, { ...b, row: { ...b.row, mark: undefined }, nodes: b.nodes.map(keep) }).slice(1))
      } finally {
        shared.remap = undefined
      }
      continue
    }
    if (id.startsWith('params-')) {
      const loc = id.slice(7)
      const title = loc === 'querystring' ? 'Query string' : loc.charAt(0).toUpperCase() + loc.slice(1)
      const n = s.nodes.length
      const ignored = loc === 'header' ? s.nodes.filter((x) => IGNORED_HEADERS[x.row.label.toLowerCase()]).length : 0
      // a query string parameter (3.2) names its media type; its fields are the parameters
      const qs = loc === 'querystring' && n === 1 ? (s.nodes[0]!.row.value as any) : undefined
      const sub =
        qs && isObject(qs.content)
          ? mediaWord(keysOf(qs.content)[0] ?? '')
          : `${n} parameter${n === 1 ? '' : 's'}${ignored ? `, ${ignored} ignored` : ''}`
      out.push(sectionLine(title, sub, s.row))
      if (qs && isObject(qs.content)) {
        append(out, bodyLines(c, s.nodes[0]!, 0, sectionInh(s.nodes[0]!.row)))
        continue
      }
      append(out, fold(c, kidGroups(c, s.nodes, 0, undefined), 0, undefined))
    } else if (id === 'request') yield* bodySection(c, requestBodyParts(c, s), stream)
    else if (id.startsWith('response-')) yield* bodySection(c, responseParts(c, s), stream)
    else if (id.startsWith('callback-')) append(out, callbackLines(c, s))
  }
  if (out.length) yield out
}

const mediaOf = (s: TSection) => s.nodes.filter((n) => roleOf(n.row) === 'media')

/** media types in words for section subtitles */
const MEDIA_WORD: Record<string, string> = {
  'multipart/form-data': 'multipart form',
  'multipart/mixed': 'multipart mixed',
  'application/x-www-form-urlencoded': 'URL-encoded form',
  'application/octet-stream': 'raw bytes',
}

export const mediaWord = (mt: string) => MEDIA_WORD[mt.split(';')[0]!.trim()] ?? mt

/** the media type object a media node belongs to (the parent of its schema / itemSchema pointer) */
const mediaBase = (m: TNode) => parent(m.row.ptr)

/** the words after `Body | c:<media type>`: a stream of items, or any content when there is no schema */
function mediaWords(c: Ctx, m: TNode, s: Side): Token[] {
  if (m.row.prefix === 'noschema') return [tok('type', 'any content of this type')]
  if (m.row.prefix === 'proto') return []
  const t = typeOf(c, m, s).filter((x) => !(x.kind === 'type' && x.text === 'object'))
  if (m.row.prefix === 'stream')
    return [tok('type', 'a stream of'), ...t, ...(/jsonl|ndjson|json-seq/.test(m.row.label) ? [tok('note', 'one JSON per line')] : [])]
  return t
}

/** example, named examples (3.2 dataValue / serializedValue, externalValue) of a media type or a parameter */
/**
 * The examples of a body: the single `example`, then every named example (its title, description, value and how it is
 * sent); objects as one-line JSON (their place pretty-prints them). A body that documents none gets one generated from its
 * schema (in a comparison, from each side's schema: see `generatedLine`), unless `generate` is false: a body with several media types where
 * another one has an example of the document (that one is the body's example; no generated one beside it). Every
 * line is an example line: the viewer reads them out of the lines into their own place.
 */
function exampleLines(
  c: Ctx,
  base: Pointer,
  depth: number,
  inh: Whole | undefined,
  schema?: TNode,
  direction?: 'request' | 'response',
  generate = true,
): Line[] {
  const out: Line[] = []
  push(
    out,
    lineOf(
      depth,
      (s) => {
        const v = at(c, join(base, 'example'), s)
        return v !== undefined ? labelled('Example', [tok('code', valueText(v))]) : []
      },
      { inh, sev: sevUnder(c, join(base, 'example')) },
    ),
  )
  const named = (s: Side) => {
    const v = at(c, join(base, 'examples'), s)
    return isObject(v) ? v : undefined
  }
  const resolve = (v: any, s: Side): any =>
    isObject(v) && typeof v.$ref === 'string' && refToPointer(v.$ref) ? (at(c, refToPointer(v.$ref)!, s) ?? v) : v
  const keys = [...new Set([...keysOf(named('before')), ...keysOf(named('after'))])]
  // several named examples: one `Example` line, a switch of their names (the lines' option strip: "+N more" when they
  // do not fit), then the chosen one's lines; one named example: its title, then its value one step in
  const several = keys.length > 1
  const perKey: Line[][] = []
  const choices: ChoiceOption[] = []
  for (const k of keys) {
    const ep = join(join(base, 'examples'), k)
    const one = (s: Side) => resolve(named(s)?.[k], s)
    const mk = c.marks.get(ep)
    const own = mk && mk.action !== 'replace' ? mk : undefined
    // a lone untitled one: the value on the Example line
    const titled = several || [one('before'), one('after')].some((e) => isObject(e) && e.summary)
    const d = titled ? depth + 1 : depth
    const kInh = inh ?? (own?.action === 'add' || own?.action === 'remove' ? own.action : undefined)
    const lines: Line[] = []
    if (titled && !several)
      push(
        lines,
        lineOf(
          depth,
          (s) => {
            const e = one(s)
            return isObject(e) ? labelled('Example', [tok('text', String(e.summary ?? k))]) : []
          },
          { inh, own, sev: worst(sevAt(c, join(ep, 'summary')), own ? undefined : sevUnder(c, ep)) },
        ),
      )
    push(
      lines,
      lineOf(
        d,
        (s) => {
          const e = one(s)
          return isObject(e) && typeof e.description === 'string' && e.description.trim() ? [tok('description', e.description.trim())] : []
        },
        { inh: kInh, sev: sevAt(c, join(ep, 'description')) },
      ),
    )
    push(
      lines,
      lineOf(
        d,
        (s) => {
          const e = one(s)
          if (!isObject(e)) return []
          const word = titled ? 'Value' : 'Example'
          if (e.externalValue !== undefined) return labelled(word, [tok('text', 'at'), tok('code', String(e.externalValue))])
          const v = e.dataValue !== undefined ? e.dataValue : e.value
          return v !== undefined ? labelled(word, [tok('code', valueText(v))]) : []
        },
        {
          inh: titled ? kInh : inh,
          own: titled ? undefined : own,
          sev: worst(sevUnder(c, join(ep, 'value')), sevUnder(c, join(ep, 'dataValue')), sevAt(c, join(ep, 'externalValue'))),
        },
      ),
    )
    push(
      lines,
      lineOf(
        d,
        (s) => {
          const e = one(s)
          return isObject(e) && e.serializedValue !== undefined ? labelled('Sent as', [tok('code', String(e.serializedValue))]) : []
        },
        { inh: kInh, sev: sevAt(c, join(ep, 'serializedValue')) },
      ),
    )
    perKey.push(lines)
    choices.push(exampleOption(c, k, own, lines, inh))
  }
  namedExamples(out, depth, inh, choices, perKey)
  if (!out.length && schema && generate) {
    const l = generatedLine(c, depth, inh, (s) => {
      const v = generatedSample(c, schema, direction, s)
      return v !== undefined ? [tok('detailLabel', 'Example'), tok('note', 'generated'), tok('code', valueText(v))] : []
    })
    if (l) out.push(l)
  }
  return examples(out)
}

/**
 * A line of an example generated from the schema: documentation, the after side's tokens; a comparison, each side's
 * (made from that side's schema, so the examples show in changes as in documentation). Its value changes with the
 * schema, whose change is already counted there: a line on both sides is never a change of its own (its value diff
 * still shows what differs); one on one side only follows its section (added or removed).
 */
export function generatedLine(c: Ctx, depth: number, inh: Whole | undefined, f: (s: Side) => Token[]): Line | undefined {
  if (!c.diff) {
    const t = f('after')
    return t.length ? { kind: 'line', depth, change: { action: 'same' }, tokens: t } : undefined
  }
  // it stands for no pointer of the document: the reads waiting for the next line stay theirs
  const reads = shared.reads
  if (reads) shared.reads = []
  const l = lineOf(depth, f, inh ? { inh } : {})
  shared.reads = reads
  if (l && !l.change.inherited && l.change.action === 'change') l.change = { action: 'same' }
  return l
}

/** a named example's option on the switch of names: added or removed as a whole, else how many of its lines changed */
export function exampleOption(
  c: Ctx,
  label: string,
  own: MarkMeta | undefined,
  lines: readonly Line[],
  inh: Whole | undefined,
): ChoiceOption {
  const o: ChoiceOption = { label }
  if (!c.diff || inh) return o
  if (own?.action === 'add' || own?.action === 'remove') o.mark = own.action
  else {
    const changed = lines.filter((l) => l.change.action !== 'same' && !l.change.inherited)
    if (changed.length) {
      o.changes = changed.length
      const sev = changed.reduce<ChoiceOption['severity']>((w, l) => worst(w, l.change.severity), undefined)
      if (sev) o.severity = sev
    }
  }
  return o
}

/**
 * A place's named examples into `out`: several are one `Example` line, a switch of their names (the lines' option
 * strip, "+N more" when they do not fit; the first changed one chosen) and every example's lines under its option;
 * one is its lines as they are
 */
export function namedExamples(out: Line[], depth: number, inh: Whole | undefined, choices: ChoiceOption[], perExample: Line[][]): void {
  if (perExample.length < 2) {
    for (const lines of perExample) append(out, lines)
    return
  }
  const first = choices.findIndex((o) => o.mark === 'add' || o.changes)
  choices[
    first >= 0
      ? first
      : Math.max(
          0,
          choices.findIndex((o) => o.mark !== 'remove'),
        )
  ]!.selected = true
  const change: Line['change'] = inh ? { action: inh } : { action: 'same' }
  push(out, { kind: 'line', depth, change, tokens: [tok('detailLabel', 'Example')] })
  append(out, withOptions({ kind: 'choices', depth: depth + 1, change, tokens: [], choices }, perExample))
}

/** whether a media type (or a parameter) has an example of the document: `example`, or at least one of `examples` */
function documentsExample(c: Ctx, base: Pointer, side: Side = 'after'): boolean {
  if (at(c, join(base, 'example'), side) !== undefined) return true
  const named = at(c, join(base, 'examples'), side)
  return isObject(named) && keysOf(named).length > 0
}

/** mark lines as example lines (read out of the lines: the viewer shows them in their own place) */
export function examples(lines: Line[]): Line[] {
  for (const l of lines) l.example = true
  return lines
}

/** an example made from a node's schema on one side (default the after side), references resolved in the document */
export function generatedSample(c: Ctx, n: TNode, direction?: 'request' | 'response', side: Side = 'after'): unknown {
  if (roleOf(n.row) === 'proto' || n.row.prefix === 'proto') {
    const t = protoSource(c, n.row.dataPtr ?? n.row.ptr, side)?.text
    const pd = t !== undefined ? protoDocOf(t) : undefined
    const mp = protoMessageOf(pd)
    return mp ? protoSampleOf(pd, mp) : undefined
  }
  const ptr = n.row.dataPtr ?? n.row.ptr
  if (c.diff) {
    // a comparison: made from that side's own document, as its documentation makes it (the merged one inlines changed
    // references and holds both sides)
    const doc = c.in.sideDocs?.(side)
    if (doc === undefined) return undefined
    const raw = get(doc, side === 'before' ? (remapped(ptr) ?? ptr) : ptr)
    if (raw === undefined) return undefined
    const resolve = (v: unknown): unknown => {
      for (let i = 0; i < 8 && isObject(v) && typeof v.$ref === 'string' && refToPointer(v.$ref) !== undefined; i++)
        v = get(doc, refToPointer(v.$ref)!)
      return v
    }
    const v = schemaSample(raw, { resolve, direction })
    return v === '<binary>' ? undefined : v
  }
  const raw = (c.byId.get(n.row.id)?.value as unknown) ?? at(c, ptr, 'after')
  if (raw === undefined) return undefined
  const v = schemaSample(raw, { resolve: (v) => derefAt(c, v, 'after'), direction })
  // a file body has nothing to show
  return v === '<binary>' ? undefined : v
}

/** an add / remove mark on a container between a section and its rows (`content` of a response added) */
export function containerMark(c: Ctx, ...ps: Pointer[]): MarkMeta | undefined {
  for (const p of ps) {
    const m = c.marks.get(p)
    if (m && (m.action === 'add' || m.action === 'remove')) return m
  }
  return undefined
}

/** the body's fields, drawn last in a request body or a response (the streaming producer draws them in pieces) */
interface BodyPart {
  n: TNode
  depth: number
  inh: Whole | undefined
}

function requestBodyParts(c: Ctx, s: TSection): { out: Line[]; body?: BodyPart } {
  const out: Line[] = []
  const inh = sectionInh(s.row)
  const p = s.section.pointer!
  let rb = get(c.doc, p) as any
  let base = p
  if (isObject(rb) && typeof rb.$ref === 'string' && refToPointer(rb.$ref) !== undefined) {
    base = refToPointer(rb.$ref)!
    rb = get(c.doc, base)
  }
  const media = mediaOf(s)
  const required = (sd: Side) => at(c, join(base, 'required'), sd) === true
  // the subtitle names the media type in words, and the shape when it is not a named schema (that one shows below)
  const words = media.length === 1 ? mediaWords(c, media[0]!, 'after') : []
  const phrase =
    words.some((t) => t.kind === 'label') || /^multipart\//.test(media[0]?.row.label ?? '') ? '' : words.map((t) => t.text).join(' ')
  const sub = [
    ...(media.length === 1 ? [mediaWord(media[0]!.row.label)] : []),
    ...(phrase ? [phrase] : []),
    ...(required('after') ? ['required'] : []),
  ].join(' · ')
  out.push(sectionLine('Request body', sub, s.row))
  push(
    out,
    lineOf(
      0,
      (sd) => {
        const v = at(c, join(base, 'description'), sd)
        return typeof v === 'string' && v.trim() ? [tok('description', v.trim())] : []
      },
      { inh, sev: sevAt(c, join(base, 'description')) },
    ),
  )
  if (c.diff && !inh && !c.whole) {
    // what a section bar cannot show: a changed body schema, a body that became required
    const summary =
      media.length === 1
        ? partLine(c, media[0]!, 0, (sd) => [
            tok('note', 'Body'),
            tok('code', media[0]!.row.label),
            ...(required(sd) ? [tok('required', 'Required')] : []),
          ])
        : lineOf(0, (sd) => [tok('note', 'Body'), ...(required(sd) ? [tok('required', 'Required')] : [])], {
            sev: sevAt(c, join(base, 'required')),
          })
    if (summary && summary.change.action !== 'same') out.push(summary)
  }
  if (media.length === 1) {
    const cm = containerMark(c, join(base, 'content'), join(join(base, 'content'), media[0]!.row.label))
    const mInh = inh ?? (cm?.action as Whole | undefined) ?? sectionInh(media[0]!.row)
    append(out, exampleLines(c, mediaBase(media[0]!), 0, mInh, media[0]!, 'request'))
    return { out, body: { n: media[0]!, depth: 0, inh: mInh } }
  } else if (media.length > 1) append(out, mediaChoice(c, media, 0, inh))
  return { out }
}

/** several media types: a switch of media types, then the chosen one's fields */
function mediaChoice(c: Ctx, media: TNode[], depth: number, inh: Whole | undefined): Line[] {
  const choices: ChoiceOption[] = media.map((m) => {
    const o: ChoiceOption = { label: m.row.label }
    if (c.diff && !inh && !c.whole) {
      const cm = containerMark(c, parent(m.row.ptr))
      if (m.row.mark?.action === 'add' || m.row.mark?.action === 'remove') o.mark = m.row.mark.action
      else if (cm) o.mark = cm.action as Whole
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
  // the body has an example of the document (in one of its media types): none is generated for the others
  const generate = !media.some((m) => documentsExample(c, mediaBase(m)))
  const lines = media.map((m, i) => {
    const mInh = inh ?? sectionInh(m.row) ?? (choices[i]!.mark as Whole | undefined)
    return [...exampleLines(c, mediaBase(m), depth, mInh, m, undefined, generate), ...bodyLines(c, m, depth, mInh)]
  })
  return withOptions({ kind: 'choices', depth, change: inh ? { action: inh } : { action: 'same' }, tokens: [], choices }, lines)
}

function response(c: Ctx, s: TSection): Line[] {
  const p = responseParts(c, s)
  return p.body ? append(p.out, bodyLines(c, p.body.n, p.body.depth, p.body.inh)) : p.out
}

function responseParts(c: Ctx, s: TSection): { out: Line[]; body?: BodyPart } {
  const out: Line[] = []
  const code = s.section.id.slice('response-'.length)
  const inh = sectionInh(s.row)
  let base = s.section.pointer!
  const r = get(c.doc, base) as any
  if (isObject(r) && typeof r.$ref === 'string' && refToPointer(r.$ref) !== undefined) base = refToPointer(r.$ref)!
  const showSide: Side = inh === 'remove' ? 'before' : 'after'
  const summary = at(c, join(base, 'summary'), showSide)
  const rm = s.row.mark
  if (rm?.action === 'rename' && !inh && !c.whole) {
    // a status renamed (422 folded into 4XX): one line with both statuses
    out.push({
      kind: 'line',
      depth: 0,
      change: { action: 'rename', severity: rm.type },
      tokens: [
        tok('status', statusTitle(String(rm.replaced)), 'remove'),
        tok('status', statusTitle(code), 'add'),
        ...(summary !== undefined ? [tok('note', oneLine(summary))] : []),
      ],
    })
  } else out.push(sectionLine(statusTitle(code), String(summary ?? ''), s.row, true))
  // the description (markdown) is a line of its own, never mixed into the status line
  // ("OK" under "200 OK" says nothing; "OK. Depending on…" goes on without repeating it)
  const statusName = statusTitle(code)
    .replace(/^\S+\s*/, '')
    .toLowerCase()
  const ownText = (v: string) =>
    statusName && v.toLowerCase().startsWith(statusName) ? v.slice(statusName.length).replace(/^[\s.:,;–—-]+/, '') : v
  push(
    out,
    lineOf(
      0,
      (sd) => {
        const v = at(c, join(base, 'description'), sd)
        const t = typeof v === 'string' ? ownText(v.trim()) : ''
        return t ? [tok('description', t)] : []
      },
      { inh, sev: sevAt(c, join(base, 'description')) },
    ),
  )
  if (c.diff && !inh && !c.whole && summary !== undefined) {
    const d = c.marks.get(join(base, 'summary'))
    if (d)
      push(
        out,
        lineOf(
          0,
          (sd) => {
            const v = at(c, join(base, 'summary'), sd)
            return typeof v === 'string' && v.trim() ? [tok('text', v.trim())] : []
          },
          { sev: d.type },
        ),
      )
  }
  const headers = s.nodes.filter((n) => n.row.prefix === 'header')
  const media = mediaOf(s)
  const part = (word: string): Line => ({
    kind: 'line',
    depth: 0,
    change: inh ? { action: inh, inherited: true } : { action: 'same' },
    tokens: [tok('type', word)],
  })
  if (headers.length) {
    const hm = inh ? undefined : containerMark(c, join(base, 'headers'))
    const hInh = inh ?? (hm?.action as Whole | undefined)
    out.push(hm ? { ...part('Headers'), change: { action: hm.action as Whole, severity: hm.type } } : part('Headers'))
    append(out, fold(c, kidGroups(c, headers, 1, hInh), 1, hInh))
  }
  if (media.length === 1) {
    const m = media[0]!
    const cm = inh ? undefined : containerMark(c, join(base, 'content'), join(join(base, 'content'), m.row.label))
    const mInh = inh ?? (cm?.action as Whole | undefined) ?? sectionInh(m.row) ?? m.row.inherited
    if (m.row.prefix === 'noschema')
      push(
        out,
        lineOf(
          0,
          () => [tok('type', 'Body'), tok('code', m.row.label), ...mediaWords(c, m, 'after')],
          cm ? { own: cm } : inh ? { inh } : {},
        ),
      )
    else if (m.row.prefix === 'stream')
      push(
        out,
        lineOf(
          0,
          (sd) => (gone(m.row, sd) ? [] : [tok('type', 'Body'), tok('code', m.row.label), ...mediaWords(c, m, sd), ...rowNotes(c, m.row)]),
          cm ? { own: cm } : inh ? { inh } : ownAct(m.row, chainSeverity(m)),
        ),
      )
    else
      push(
        out,
        partLine(
          c,
          m,
          0,
          (sd) => [tok('type', 'Body'), tok('code', m.row.label), ...xmlNotes(c, m, sd)],
          false,
          cm ? { own: cm } : inh ? { inh } : undefined,
        ),
      )
    append(out, exampleLines(c, mediaBase(m), 1, mInh, m, 'response'))
    append(out, linkLines(c, base, 0, inh))
    return { out, body: { n: m, depth: 1, inh: mInh } }
  } else if (media.length > 1) {
    out.push(part('Body'))
    append(out, mediaChoice(c, media, 1, inh))
    append(out, linkLines(c, base, 0, inh))
  } else {
    out.push({
      kind: 'line',
      depth: 0,
      change: inh ? { action: inh, inherited: true } : { action: 'same' },
      tokens: [tok('note', 'No body')],
    })
    append(out, linkLines(c, base, 0, inh))
  }
  return { out }
}

/** a runtime expression in reader words: `$response.body#/ownerId` → `body.ownerId` */
export const runtimeWords = (e: unknown) =>
  String(e ?? '')
    .replace(/^\$(request|response|message)\./, '')
    .replace(/^header(s)?(?=[.#])/, 'headers')
    .replace(/#\//, '.')
    .replace(/\//g, '.')

/** links of a response: `h:Next calls | x:<what> | c:<operation> | x:with | n:<param> | o:= | c:<value>` */
function linkLines(c: Ctx, base: Pointer, depth: number, inh: Whole | undefined): Line[] {
  const out: Line[] = []
  const links = (s: Side) => {
    const v = at(c, join(base, 'links'), s)
    return isObject(v) ? v : {}
  }
  for (const k of [...new Set([...keysOf(links('before')), ...keysOf(links('after'))])]) {
    const lp = join(join(base, 'links'), k)
    const m = c.marks.get(lp)
    const sevLink = sevUnder(c, lp)
    push(
      out,
      lineOf(
        depth,
        (s) => {
          let l = links(s)[k] as any
          if (isObject(l) && typeof l.$ref === 'string' && refToPointer(l.$ref)) l = at(c, refToPointer(l.$ref)!, s) ?? l
          if (!isObject(l)) return []
          const target =
            l.operationId ??
            (typeof l.operationRef === 'string'
              ? (() => {
                  const seg = (refToPointer(l.operationRef) ?? '').split('/')
                  return `${String(seg.pop()).toUpperCase()} ${unescapeKey(seg.pop() ?? '')}`
                })()
              : '')
          const params = keysOf(l.parameters)
            .flatMap((p) => [tok('text', 'with'), tok('name', p), tok('note', '='), tok('code', runtimeWords(l.parameters[p]))])
            .slice(0, 8)
          return labelled('Next calls', [
            tok('text', oneLine(l.description ?? k)),
            tok('code', String(target)),
            ...params,
            ...(l.requestBody !== undefined
              ? [
                  tok(
                    'text',
                    `body = ${typeof l.requestBody === 'string' ? runtimeWords(l.requestBody) : valueText(l.requestBody).replace(/"\$(request|response)\.([^"]+)"/g, (_, _a, b) => runtimeWords('$x.' + b))}`,
                  ),
                ]
              : []),
          ])
        },
        { inh, own: m && m.action !== 'replace' ? m : undefined, sev: sevLink },
      ),
    )
    push(
      out,
      lineOf(
        depth + 1,
        (s) => {
          const l = links(s)[k] as any
          return isObject(l) && isObject(l.server) && l.server.url ? labelled('Server', [tok('code', String(l.server.url))]) : []
        },
        { inh, sev: sevAt(c, join(join(lp, 'server'), 'url')) },
      ),
    )
  }
  return out
}

/** a callback: a caption, the operation the API calls, its body, the reply it expects */
function callbackLines(c: Ctx, s: TSection): Line[] {
  const out: Line[] = []
  const opPtr = s.section.pointer!
  const expr = String(s.section.subtitle ?? '')
  // `{$request.body#/callbackUrl}/reminder`: the field the URL comes from, and the URL in reader words
  const field =
    expr
      .match(/\{\$[^}#]*#\/([^}]+)\}/)?.[1]
      ?.split('/')
      .pop() ??
    expr.match(/\{\$[^}]*\.([^.}]+)\}/)?.[1] ??
    expr.replace(/[{}]/g, '')
  const url = expr.replace(/\{\$[^}]*\}/, `{${field}}`)
  const inh = sectionInh(s.row)
  out.push(sectionLine(`Callback · ${s.section.title}`, `we call the URL you sent in ${field}`, s.row))
  const method = opPtr.slice(opPtr.lastIndexOf('/') + 1).toUpperCase()
  push(
    out,
    lineOf(
      0,
      (sd) => {
        const op = at(c, opPtr, sd) as any
        return isObject(op) ? [tok('method', method), tok('name', url), ...(op.summary ? [tok('note', String(op.summary))] : [])] : []
      },
      { inh, sev: worst(sevAt(c, join(opPtr, 'summary'))) },
    ),
  )
  const media = mediaOf(s)
  for (const m of media.slice(0, 1)) {
    push(
      out,
      partLine(c, m, 1, () => [tok('type', 'Body'), tok('code', m.row.label)]),
    )
    append(out, bodyLines(c, m, 2, inh ?? sectionInh(m.row)))
  }
  push(
    out,
    lineOf(
      1,
      (sd) => {
        const rs = at(c, join(opPtr, 'responses'), sd) as any
        const codes = keysOf(rs)
        if (!codes.length) return []
        const code = codes[0]!
        const body = isObject(rs[code]) && isObject(rs[code].content) && keysOf(rs[code].content).length
        return labelled('Reply', [tok('text', `${statusTitle(code)} expected${body ? '' : ', no body'}`)])
      },
      { inh, sev: sevUnder(c, join(opPtr, 'responses')) },
    ),
  )
  return out
}
