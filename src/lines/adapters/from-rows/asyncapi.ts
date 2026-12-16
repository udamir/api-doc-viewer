/** AsyncAPI: the document, operations, messages, bindings, servers and security. (Part of the rows → lines converter, see ./index.ts.) */
import { append, replaceRange } from '../../../core/array'
import { topType, total } from '../../../core/diff-types'
import { get, isObject, join, keysOf, parent, refToPointer } from '../../../core/pointer'
import { type MarkMeta, type Pointer } from '../../../core/types'
import type { ChoiceOption, Line, Token } from '../../model'
import { bodyLines, bodyLinesGen, deferLines, nodeLines, partLine, withOptions } from './children'
import { type Ctx, keepTag, refShort, roleOf, type Side, type TNode, tok, type TSection, worst } from './context'
import { capital, isScalarExample, labelled } from './details'
import { embeddedProto } from './embed'
import { descriptionLine, sectionInh, sectionLine, sectionOf, tagsOf } from './entries'
import { chainSeverity, ownAct } from './fields'
import { containerMark, docsLine, exampleOption, examples, generatedLine, generatedSample, namedExamples, runtimeWords } from './openapi'
import { lineOf, push } from './tokens'
import { at, gone, sevAt, sevUnder } from './values'
import { impossible, plainWords, valueText } from './words'

/** a local reference followed on one side */
export const derefAt = (c: Ctx, v: unknown, s: Side): unknown => {
  for (let i = 0; i < 8 && isObject(v) && typeof v.$ref === 'string' && refToPointer(v.$ref) !== undefined; i++)
    v = at(c, refToPointer(v.$ref)!, s)
  return v
}

const refPtr = (v: unknown, fallback: Pointer) =>
  isObject(v) && typeof v.$ref === 'string' && refToPointer(v.$ref) !== undefined ? refToPointer(v.$ref)! : fallback

/** an AsyncAPI security scheme as a phrase (AS-D3) */
function asyncSchemeWords(sc: any, name: string, scopes: string[] = []): Token[] {
  const chips = scopes.map((x) => tok('code', x))
  if (!isObject(sc)) return [tok('text', name)]
  switch (sc.type) {
    case 'userPassword':
      return [tok('text', 'user and password')]
    case 'apiKey':
      return [tok('text', `API key as ${sc.in ?? 'user'}`)]
    case 'X509':
      return [tok('text', 'client certificate (X.509)')]
    case 'symmetricEncryption':
    case 'asymmetricEncryption':
      return [tok('text', 'end-to-end encryption')]
    case 'httpApiKey':
      return [tok('text', `API key in ${sc.in ?? 'header'}`), ...(sc.name ? [tok('code', String(sc.name))] : [])]
    case 'http':
      return [tok('text', `HTTP ${sc.scheme ?? ''}`.trim()), ...(sc.bearerFormat ? [tok('note', String(sc.bearerFormat))] : [])]
    case 'oauth2': {
      const all = chips.length ? chips : (sc.scopes ?? []).map((x: string) => tok('code', x))
      return [tok('text', all.length ? 'OAuth 2 with' : 'OAuth 2'), ...all]
    }
    case 'openIdConnect': {
      const all = chips.length ? chips : (sc.scopes ?? []).map((x: string) => tok('code', x))
      return [tok('text', all.length ? 'OpenID Connect with' : 'OpenID Connect'), ...all]
    }
    case 'plain':
      return [tok('text', 'SASL / PLAIN')]
    case 'scramSha256':
      return [tok('text', 'SASL / SCRAM-SHA-256')]
    case 'scramSha512':
      return [tok('text', 'SASL / SCRAM-SHA-512')]
    case 'gssapi':
      return [tok('text', 'SASL / GSSAPI (Kerberos)')]
    default:
      return [tok('text', name)]
  }
}

/** a security scheme component by name on one side (before a rename, by its old name) */
function schemeAt(c: Ctx, name: string, s: Side): unknown {
  const v = at(c, join('/components/securitySchemes', name), s)
  if (v !== undefined || s === 'after') return v
  const now = keysOf(get(c.doc, '/components/securitySchemes')).find((k) => {
    const m = c.marks.get(join('/components/securitySchemes', k))
    return m?.action === 'rename' && String(m.replaced) === name
  })
  return now ? at(c, join('/components/securitySchemes', now), 'before') : undefined
}

/** the requirements of an operation or server: 3.0 a list of schemes (or references), 2.x a list of { name: scopes } */
function asyncAccess(c: Ctx, list: unknown, s: Side): Token[] {
  if (!Array.isArray(list) || !list.length) return []
  return list.flatMap((req, i) => {
    const or = i ? [tok('note', 'or')] : []
    if (isObject(req) && typeof req.$ref === 'string') return [...or, ...asyncSchemeWords(derefAt(c, req, s), refShort(req.$ref))]
    if (isObject(req) && typeof req.type === 'string') return [...or, ...asyncSchemeWords(req, 'scheme')]
    return [
      ...or,
      ...keysOf(req).flatMap((k, j) => [
        ...(j ? [tok('note', 'and')] : []),
        ...asyncSchemeWords(schemeAt(c, k, s), k, Array.isArray((req as any)[k]) ? (req as any)[k] : []),
      ]),
    ]
  })
}

/** a server as words: `c:host | o:Kafka 3.6`, its security appended */
function asyncServerWords(c: Ctx, srv: any, s: Side): Token[] {
  if (!isObject(srv)) return []
  const url = srv.host !== undefined ? `${srv.host}${srv.pathname ?? ''}` : String(srv.url ?? '')
  return [
    tok('code', url),
    ...(srv.protocol ? [tok('note', protocolWords(String(srv.protocol), srv.protocolVersion))] : []),
    ...asyncAccess(c, srv.security, s),
  ]
}

/** a server protocol in words: the protocol's own name and version, `over TLS` for a secure variant (`kafka-secure`,
 *  `mqtts`, `wss`) */
function protocolWords(p: string, version: unknown): string {
  const low = p.toLowerCase()
  const secure = /-secure$|^secure-/.test(low) || /^(mqtt|amqp|ws|http|stomp)s$/.test(low)
  const base = low.replace(/-secure$|^secure-/, '').replace(/^(mqtt|amqp|ws|http|stomp)s$/, '$1')
  const word = BINDING_WORD[base] ?? p.charAt(0).toUpperCase() + p.slice(1)
  return `${word}${version !== undefined ? ' ' + String(version) : ''}${secure ? ' over TLS' : ''}`
}

/** labelled protocol settings of the bindings at a pointer: a section per protocol */
const BINDING_WORD: Record<string, string> = {
  kafka: 'Kafka',
  amqp: 'AMQP',
  mqtt: 'MQTT',
  ws: 'WebSocket',
  http: 'HTTP',
  sns: 'SNS',
  sqs: 'SQS',
  nats: 'NATS',
  jms: 'JMS',
  stomp: 'STOMP',
  redis: 'Redis',
  mercure: 'Mercure',
  ibmmq: 'IBM MQ',
  solace: 'Solace',
  anypointmq: 'Anypoint MQ',
  googlepubsub: 'Google Pub/Sub',
  pulsar: 'Pulsar',
}

/** the traits of an operation or message on one side, resolved, with their pointers and names (applied in order; a
 *  trait the merged document inlined, because it changed, has no name) */
function traitList(c: Ctx, owner: Pointer, s: Side): { value: any; ptr: Pointer; name: string }[] {
  const list = at(c, join(owner, 'traits'), s)
  if (!Array.isArray(list)) return []
  return list
    .map((t, i) => {
      const ptr = refPtr(t, join(join(owner, 'traits'), i))
      return { value: derefAt(c, t, s), ptr, name: isObject(t) && typeof t.$ref === 'string' ? refShort(t.$ref) : '' }
    })
    .filter((t) => isObject(t.value))
}

function bindingLines(c: Ctx, secs: TSection[], ptr: Pointer, where: string, owner?: Pointer, ownWins = true): Line[] {
  const out: Line[] = []
  const b = (s: Side) => (derefAt(c, at(c, ptr, s), s) ?? {}) as Record<string, any>
  const bp = refPtr(at(c, ptr, 'after') ?? at(c, ptr, 'before'), ptr)
  // bindings of the owner's traits: merged under the owner's own (3.0) or over them (2.x, JSON Merge Patch)
  const traits = (s: Side) =>
    (owner ? traitList(c, owner, s) : [])
      .map((t) => ({
        ...t,
        bp: refPtr(t.value.bindings, join(t.ptr, 'bindings')),
        b: (derefAt(c, t.value.bindings, s) ?? {}) as Record<string, any>,
      }))
      .filter((t) => isObject(t.b))
  /** where one setting comes from on one side: the owner, or the trait that sets it */
  const from = (s: Side, proto: string, k: string): { value: unknown; ptr: Pointer; trait?: string } | undefined => {
    const own = b(s)[proto]?.[k] !== undefined ? { value: b(s)[proto][k], ptr: join(join(bp, proto), k) } : undefined
    let tr: { value: unknown; ptr: Pointer; trait?: string } | undefined
    for (const t of traits(s))
      if (t.b[proto]?.[k] !== undefined) tr = { value: t.b[proto][k], ptr: join(join(t.bp, proto), k), trait: t.name }
    return ownWins ? (own ?? tr) : (tr ?? own)
  }
  const protos = (s: Side) => [...keysOf(b(s)), ...traits(s).flatMap((t) => keysOf(t.b))]
  for (const proto of [...new Set([...protos('before'), ...protos('after')])]) {
    const pp = join(bp, proto)
    const bar = out.length
    out.push(
      sectionLine(
        BINDING_WORD[proto] ?? proto,
        where === 'op' ? 'operation settings' : where === 'channel' ? 'channel settings' : 'protocol settings',
        undefined,
      ),
    )
    const v = (s: Side) => (b(s)[proto] ?? {}) as Record<string, any>
    const tkeys = (s: Side) => traits(s).flatMap((t) => keysOf(t.b[proto]))
    const keys = [...new Set([...keysOf(v('before')), ...keysOf(v('after')), ...tkeys('before'), ...tkeys('after')])].filter(
      (k) => k !== 'bindingVersion',
    )
    let any = false
    for (const k of keys) {
      const sec = sectionOf(secs, `bind-${where}-${proto}-${k}`)
      if (sec?.nodes[0]) {
        any = true
        const word = k === 'key' ? 'Message key' : k === 'query' ? 'Query' : 'Headers'
        push(
          out,
          partLine(c, sec.nodes[0], 0, () => [tok('type', word)]),
        )
        append(out, bodyLines(c, sec.nodes[0], 1, sectionInh(sec.nodes[0].row)))
        continue
      }
      any = true
      const label = SETTING_WORD[k] ?? k
      const words = settingWords
      const src = (s: Side) => from(s, proto, k)
      const sp = src('after')?.ptr ?? src('before')?.ptr ?? join(pp, k)
      push(
        out,
        lineOf(
          0,
          (s) => {
            const x = src(s)
            return x === undefined
              ? []
              : [
                  ...labelled(label, words(x.value)),
                  ...(x.trait !== undefined ? [tok('note', x.trait ? `from trait ${x.trait}` : 'from a trait')] : []),
                ]
          },
          {
            sev: worst(
              sevUnder(c, join(pp, k)),
              src('before') && src('before')!.ptr !== sp ? sevUnder(c, src('before')!.ptr) : undefined,
              sevUnder(c, sp),
            ),
            own: (() => {
              const m = c.marks.get(sp)
              return m && m.action !== 'replace' ? m : undefined
            })(),
          },
        ),
      )
    }
    // a protocol named with no settings (`kafka: {}`): nothing to read, no bar; in changes, a note keeps the change visible
    if (!any) {
      const changed = sevUnder(c, pp)
      if (changed) out.push({ kind: 'line', depth: 0, change: { action: 'same' }, tokens: [tok('note', 'no settings')] })
      else out.splice(bar)
    }
  }
  return out
}

/** a line that names a thing which is not a field (a server, a security scheme): no required / optional badge */
export function entity(l: Line | undefined): Line | undefined {
  if (l) l.entity = true
  return l
}

/** protocol settings at a pointer as attribute lines (`Keep alive: 60 · MQTT`), for owners without their own bar (servers) */
function settingLines(c: Ctx, ptr: Pointer, depth: number): Line[] {
  const out: Line[] = []
  const b = (s: Side) => (derefAt(c, at(c, ptr, s), s) ?? {}) as Record<string, any>
  const bp = refPtr(at(c, ptr, 'after') ?? at(c, ptr, 'before'), ptr)
  for (const proto of [...new Set([...keysOf(b('before')), ...keysOf(b('after'))])]) {
    const v = (s: Side) => (isObject(b(s)[proto]) ? b(s)[proto] : {}) as Record<string, any>
    for (const k of [...new Set([...keysOf(v('before')), ...keysOf(v('after'))])].filter((x) => x !== 'bindingVersion')) {
      // the setting, then the protocol as a note (`Keep alive: 60 · MQTT`)
      push(
        out,
        lineOf(
          depth,
          (s) =>
            v(s)[k] !== undefined
              ? [...labelled(SETTING_WORD[k] ?? k, settingWords(v(s)[k])), tok('note', BINDING_WORD[proto] ?? proto)]
              : [],
          { sev: sevUnder(c, join(join(bp, proto), k)) },
        ),
      )
    }
  }
  return out
}

const SETTING_WORD: Record<string, string> = {
  groupId: 'Consumer group',
  clientId: 'Client id',
  topic: 'Topic',
  partitions: 'Partitions',
  replicas: 'Replicas',
  qos: 'Delivery',
  retain: 'Retain',
  is: 'Kind',
  exchange: 'Exchange',
  queue: 'Queue',
  deliveryMode: 'Delivery',
  expiration: 'Expires after',
  method: 'Method',
  statusCode: 'Status code',
  type: 'Type',
  destination: 'Destination',
  destinationType: 'Destination type',
  messageRetentionDuration: 'Keep for',
  schemaIdLocation: 'Schema id',
  namespace: 'Namespace',
  retention: 'Keep for',
  cleanSession: 'Clean session',
  keepAlive: 'Keep alive',
  lastWill: 'Last will',
  maximumPacketSize: 'Max packet size',
  sessionExpiryInterval: 'Session expires after',
  schemaRegistryUrl: 'Schema registry',
  schemaRegistryVendor: 'Schema registry vendor',
  queueManager: 'Queue manager',
  ccdtQueueManagerName: 'CCDT queue manager',
  cipherSpec: 'Cipher spec',
  heartBeatInterval: 'Heartbeat interval',
  tenant: 'Tenant',
  userId: 'User id',
  cc: 'Copy to',
  bcc: 'Blind copy to',
  priority: 'Priority',
  mandatory: 'Mandatory',
  ack: 'Acknowledge',
  replyTo: 'Reply to',
  timestamp: 'Timestamp',
  messageType: 'Message type',
  contentEncoding: 'Content encoding',
  bindingKey: 'Binding key',
}

/** a setting's value in words: a scalar as code, a schema by its allowed values or type, an object as name and flags */
function settingWords(x: any): Token[] {
  // a list of values (AMQP cc / bcc): each one a chip
  if (Array.isArray(x) && x.every((e) => !isObject(e) && !Array.isArray(e)))
    return x.map((e) => tok('code', typeof e === 'string' ? e : valueText(e)))
  if (!isObject(x)) return [tok('code', typeof x === 'string' ? x : valueText(x))]
  // a setting given as a schema (Kafka groupId / clientId): its allowed values, else its type; an object with a name
  // (an AMQP exchange or queue) is not a schema even when it has a `type`
  const SCHEMA_TYPES = ['string', 'number', 'integer', 'boolean', 'object', 'array', 'null']
  const named = (x as any).name !== undefined || (x as any).topic !== undefined || (x as any).queue !== undefined
  if (!named && (SCHEMA_TYPES.includes((x as any).type) || Array.isArray((x as any).type) || Array.isArray((x as any).enum)))
    return Array.isArray((x as any).enum) ? (x as any).enum.map((e: unknown) => tok('code', valueText(e))) : [tok('type', plainWords(x))]
  const o = x as Record<string, any>
  const name = o.name ?? o.topic ?? o.queue
  const rest = keysOf(o).filter((kk) => !['name', 'topic', 'queue'].includes(kk))
  // flags in words: `durable`, `not auto delete`, `vhost /`; an exchange's type is its kind (`topic exchange`)
  const words = (kk: string) => kk.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  const flag = (kk: string) =>
    kk === 'type'
      ? String(o[kk])
      : typeof o[kk] === 'boolean'
        ? o[kk]
          ? words(kk)
          : `not ${words(kk)}`
        : `${words(kk)} ${typeof o[kk] === 'object' ? valueText(o[kk]) : o[kk]}`
  return [...(name !== undefined ? [tok('code', String(name))] : []), ...(rest.length ? [tok('text', rest.map(flag).join(', '))] : [])]
}

export function asyncOperation(c: Ctx, secs: TSection[]): Line[] {
  const ref = c.in.view.ref
  const out: Line[] = []
  const v3 = String(at(c, '/asyncapi', 'after') ?? at(c, '/asyncapi', 'before') ?? '').startsWith('3')
  const op = (s: Side) => (at(c, ref.pointer, s) ?? {}) as any
  // the words: 2.x publish = your app receives, subscribe = your app sends; 3.0 action
  const method = (s: Side) =>
    v3 ? (String(op(s).action ?? 'send') === 'receive' ? 'RECEIVE' : 'SEND') : ref.id.startsWith('publish:') ? 'RECEIVE' : 'SEND'
  const chPtr = v3
    ? refPtr(op('after').channel ?? op('before').channel, join(ref.pointer, 'channel'))
    : ref.pointer.slice(0, ref.pointer.lastIndexOf('/'))
  const ch = (s: Side) => (at(c, chPtr, s) ?? {}) as any
  const chKey = v3 ? chPtr.split('/').pop()! : String(ref.subtitle ?? '')
  const summaryOf = (s: Side) => (typeof op(s).summary === 'string' && op(s).summary ? String(op(s).summary) : undefined)
  const head = (s: Side): Token[] => {
    const o = op(s)
    if (!isObject(o) || !keysOf(o).length) return []
    const addr = v3 ? (ch(s).address === null ? undefined : ch(s).address) : String(ref.subtitle ?? '')
    return [
      tok('method', method(s)),
      addr === undefined ? tok('note', 'address set at runtime') : tok('name', String(addr)),
      // a summary carries the Deprecated badge beside it: this line stays one line
      ...(o.deprecated && !summaryOf(s) ? [tok('deprecated', 'Deprecated')] : []),
    ]
  }
  push(
    out,
    lineOf(0, head, {
      sev: worst(
        sevAt(c, join(ref.pointer, 'action'), join(chPtr, 'address')),
        c.marks.get(ref.pointer)?.action === 'rename' ? c.marks.get(ref.pointer)!.type : undefined,
      ),
    }),
  )
  // title and summary: attribute lines under the operation, not words on its line
  push(
    out,
    lineOf(1, (s) => labelled('Title', typeof op(s).title === 'string' && op(s).title ? [tok('text', op(s).title)] : []), {
      sev: sevAt(c, join(ref.pointer, 'title')),
    }),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const sm = summaryOf(s)
        return labelled('Summary', sm ? [tok('text', sm), ...(op(s).deprecated ? [tok('deprecated', 'Deprecated')] : [])] : [])
      },
      { sev: sevAt(c, join(ref.pointer, 'summary'), join(ref.pointer, 'deprecated')) },
    ),
  )
  push(out, descriptionLine(c, sectionOf(secs, 'description'), 1))
  const opId = (s: Side) =>
    v3
      ? c.marks.get(ref.pointer)?.action === 'rename' && s === 'before'
        ? String(c.marks.get(ref.pointer)!.replaced)
        : ref.id.replace(/^op:/, '')
      : op(s).operationId
  push(
    out,
    lineOf(1, (s) => (opId(s) ? labelled('Operation', [tok('code', String(opId(s)))]) : []), {
      sev: sevAt(c, join(ref.pointer, 'operationId')),
    }),
  )
  // the channel: its key, title, summary, description, tags
  // 2.x: the channel is the operation's address, already the title; a Channel line only when the channel has a title
  const chLine = (s: Side) => keysOf(ch(s)).length && (v3 || ch(s).title)
  const cd = chLine('after') || chLine('before') ? 2 : 1
  push(
    out,
    lineOf(
      1,
      (s) =>
        chLine(s)
          ? labelled('Channel', [
              ...(v3 ? [tok('code', chKey)] : []),
              ...(ch(s).title ? [tok(v3 ? 'type' : 'text', String(ch(s).title))] : []),
            ])
          : [],
      { sev: sevAt(c, join(chPtr, 'title')) },
    ),
  )
  // the channel's summary is a description line under it (a type token would make it a field and open a block)
  push(
    out,
    lineOf(cd, (s) => (typeof ch(s).summary === 'string' && ch(s).summary.trim() ? [tok('description', ch(s).summary.trim())] : []), {
      sev: sevAt(c, join(chPtr, 'summary')),
    }),
  )
  push(
    out,
    lineOf(
      cd,
      (s) => (typeof ch(s).description === 'string' && ch(s).description.trim() ? [tok('description', ch(s).description.trim())] : []),
      { sev: sevAt(c, join(chPtr, 'description')) },
    ),
  )
  push(
    out,
    lineOf(
      cd,
      (s) =>
        labelled(
          cd === 1 ? 'Channel tags' : 'Tags',
          tagsOf(ch(s).tags).map((t) => tok('chip', t)),
        ),
      { sev: sevUnder(c, join(chPtr, 'tags')) },
    ),
  )
  // operation tags, from the operation and its traits
  const tagsWith = (s: Side) => [
    ...tagsOf(op(s).tags),
    ...(Array.isArray(op(s).traits) ? op(s).traits.flatMap((t: unknown) => tagsOf((derefAt(c, t, s) as any)?.tags)) : []),
  ]
  push(
    out,
    lineOf(
      1,
      (s) =>
        labelled(
          'Tags',
          [...new Set(tagsWith(s))].map((t) => tok('chip', t)),
        ),
      { sev: sevUnder(c, join(ref.pointer, 'tags')) },
    ),
  )
  // servers the channel is available on (all servers when it names none are on the document entry)
  const srvs = (s: Side): any[] => {
    const list = ch(s).servers
    if (!Array.isArray(list)) return []
    return list.map((x: unknown) => (typeof x === 'string' ? at(c, join('/servers', x), s) : derefAt(c, x, s)))
  }
  push(
    out,
    lineOf(
      1,
      (s) => {
        const l = srvs(s)
        return l.length
          ? labelled(
              'Server',
              l.flatMap((x, i) => [...(i ? [tok('note', 'or')] : []), ...asyncServerWords(c, x, s)]),
            )
          : []
      },
      { sev: worst(sevUnder(c, join(chPtr, 'servers')), sevUnder(c, '/servers')) },
    ),
  )
  // a channel that names no servers is on every server of the document
  push(
    out,
    lineOf(
      1,
      (s) => {
        const all = keysOf(at(c, '/servers', s))
        return !srvs(s).length && all.length
          ? labelled(
              'Servers',
              all.map((x) => tok('chip', x)),
            )
          : []
      },
      { sev: !srvs('after').length ? sevUnder(c, '/servers') : undefined },
    ),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const a = asyncAccess(c, op(s).security, s)
        return a.length ? labelled('Access', a) : []
      },
      { sev: worst(sevUnder(c, join(ref.pointer, 'security')), sevUnder(c, '/components/securitySchemes')) },
    ),
  )
  push(out, docsLine(c, join(ref.pointer, 'externalDocs'), 1))
  for (const k of keysOf(op('after')))
    if (k.startsWith('x-'))
      push(
        out,
        lineOf(1, (s) => (op(s)[k] !== undefined ? labelled(k, [tok('code', valueText(op(s)[k]))]) : []), {
          sev: sevAt(c, join(ref.pointer, k)),
        }),
      )
  // channel parameters, with where their value is taken from
  const params = sectionOf(secs, 'params')
  if (params) {
    out.push(sectionLine('Channel parameters', `${params.nodes.length} parameter${params.nodes.length === 1 ? '' : 's'}`, params.row))
    for (const n of params.nodes) {
      append(out, nodeLines(c, n, 0))
      const pp = n.row.ptr.endsWith('/schema') ? parent(n.row.ptr) : n.row.ptr
      push(
        out,
        lineOf(
          1,
          (s) => {
            const l = (at(c, pp, s) as any)?.location
            return typeof l === 'string' ? labelled('Taken from', [tok('code', runtimeWords(l).replace(/^message\./, ''))]) : []
          },
          { sev: sevAt(c, join(pp, 'location')) },
        ),
      )
    }
  }
  append(out, bindingLines(c, secs, join(ref.pointer, 'bindings'), 'op', ref.pointer, v3))
  append(out, bindingLines(c, secs, join(chPtr, 'bindings'), 'channel'))
  // messages: one, or a switch of several
  const msgs = secs.filter((x) => x.section.id.startsWith('msg-'))
  if (msgs.length > 1) {
    out.push(sectionLine('Messages', `one of ${msgs.length}`, undefined))
    const choices = messageChoices(c, msgs, (m) => m.section.title.replace(/^Message ?/, '') || 'Message')
    append(
      out,
      withOptions(
        { kind: 'choices', depth: 0, change: { action: 'same' }, tokens: [], choices },
        msgs.map((m) => messageSection(c, m, '', true)),
      ),
    )
  } else
    for (const m of msgs) {
      const t = m.section.title.replace(/^Message ?/, '')
      append(out, messageSection(c, m, t ? `Message · ${t}` : 'Message'))
    }
  // the reply: where it goes, and its messages
  const reply = sectionOf(secs, 'reply')
  if (reply) {
    const rp = reply.section.pointer!
    const r = (s: Side) => (at(c, rp, s) ?? {}) as any
    const where = (s: Side) => {
      const addr = derefAt(c, r(s).address, s) as any
      if (isObject(addr) && typeof addr.location === 'string')
        return `sent to the address in ${runtimeWords(addr.location).replace(/^message\./, '')}`
      const rc = derefAt(c, r(s).channel, s) as any
      return isObject(rc) && rc.address ? `sent to ${rc.address}` : rc ? `sent to ${refShort(r(s).channel?.$ref)}` : ''
    }
    out.push(sectionLine('Reply', where('after') || where('before'), reply.row))
    if (c.diff && where('before') !== where('after'))
      push(
        out,
        lineOf(
          0,
          (s) => {
            const w = where(s)
            if (!w) return []
            const i = w.indexOf(' in ')
            return i >= 0
              ? [tok('note', 'Reply'), tok('text', w.slice(0, i + 3)), tok('code', w.slice(i + 4))]
              : [tok('note', 'Reply'), tok('text', w)]
          },
          { sev: sevUnder(c, rp) },
        ),
      )
    const rmsgs = secs.filter((x) => x.section.id.startsWith('reply-'))
    for (const m of rmsgs.slice(0, 1)) {
      const name = m.section.title
      const payload = m.nodes.find((n) => n.row.label === 'payload')
      if (!payload) continue
      const label = rmsgs.length > 1 ? [tok('type', 'one of')] : [tok('label', name)]
      push(
        out,
        lineOf(0, (s) => (gone(payload.row, s) ? [] : [tok('type', 'Message'), ...label]), ownAct(payload.row, chainSeverity(payload))),
      )
      const strip: Line = {
        kind: 'choices',
        depth: 1,
        change: { action: 'same' },
        tokens: [],
        choices: messageChoices(c, rmsgs, (x) => x.section.title),
      }
      if (rmsgs.length > 1)
        append(
          out,
          withOptions(
            strip,
            rmsgs.map((x) => {
              const pl = x.nodes.find((n) => n.row.label === 'payload')
              return pl ? bodyLines(c, pl, 1, sectionInh(pl.row)) : []
            }),
          ),
        )
      else
        append(
          out,
          deferLines(
            c,
            () => bodyLinesGen(c, payload, 1, sectionInh(payload.row)),
            () => bodyLines(c, payload, 1, sectionInh(payload.row)),
          ),
        )
    }
  }
  return out
}

/**
 * The options of a switch of messages: each added or removed as a whole, else marked with its changes, those of the
 * declarations it reaches included (a payload that is a reference); the first one that changed is chosen
 */
function messageChoices(c: Ctx, msgs: readonly TSection[], label: (m: TSection) => string): ChoiceOption[] {
  const choices: ChoiceOption[] = msgs.map((m) => {
    const o: ChoiceOption = { label: label(m) }
    if (c.diff && !c.whole) {
      const mk = m.row.mark ?? containerMark(c, m.section.pointer!)
      if (mk?.action === 'add' || mk?.action === 'remove') o.mark = mk.action
      else if (total(m.row.counts)) {
        o.changes = total(m.row.counts)
        o.severity = topType(m.row.counts)
      }
    }
    return o
  })
  const first = choices.findIndex((o) => o.mark === 'add' || o.changes)
  const sel =
    first >= 0
      ? first
      : Math.max(
          0,
          choices.findIndex((o) => o.mark !== 'remove'),
        )
  if (choices[sel]) choices[sel].selected = true
  return choices
}

/** a message: its bar, summary and description, id, correlation, headers and payload, examples, docs */
export function messageSection(c: Ctx, s: TSection, title: string, noBar = false): Line[] {
  const mp = s.section.pointer!
  const m = (sd: Side) => (at(c, mp, sd) ?? {}) as any
  const dflt = (sd: Side) => at(c, '/defaultContentType', sd) as string | undefined
  const ctype = (sd: Side) => m(sd).contentType ?? dflt(sd)
  const named = (sd: Side) => String(m(sd).title ?? m(sd).name ?? title.replace(/^Message · ?/, ''))
  const barTitle = m('after').title
    ? `Message · ${m('after').title}`
    : title || (named('after') ? `Message · ${named('after')}` : 'Message')
  const out: Line[] = noBar ? [] : [sectionLine(barTitle, String(ctype(sectionInh(s.row) === 'remove' ? 'before' : 'after') ?? ''), s.row)]
  const inh = sectionInh(s.row)
  // what a bar cannot show: the content type replaced
  if (c.diff && !inh && !c.whole && ctype('before') !== ctype('after'))
    push(
      out,
      lineOf(
        0,
        (sd) => [
          tok('note', named(sd) ? `Message · ${named(sd)}` : 'Message'),
          ...(ctype(sd) ? [tok('code', String(ctype(sd)))] : []),
          ...(m(sd).contentType === undefined && dflt(sd) ? [tok('note', 'document default')] : []),
        ],
        { sev: worst(sevAt(c, join(mp, 'contentType')), sevAt(c, '/defaultContentType')) },
      ),
    )
  else if (m('after').contentType === undefined && dflt('after'))
    out.push({
      kind: 'line',
      depth: 0,
      change: inh ? { action: inh, inherited: true } : { action: 'same' },
      tokens: [tok('note', 'document default')],
    })
  // the summary is prose: a description line (a type token would read "on or off" as a choice of types)
  push(
    out,
    lineOf(0, (sd) => (typeof m(sd).summary === 'string' ? [tok('description', m(sd).summary)] : []), {
      inh,
      sev: sevAt(c, join(mp, 'summary')),
    }),
  )
  push(
    out,
    lineOf(
      1,
      (sd) => (typeof m(sd).description === 'string' && m(sd).description.trim() ? [tok('description', m(sd).description.trim())] : []),
      { inh, sev: sevAt(c, join(mp, 'description')) },
    ),
  )
  push(
    out,
    lineOf(0, (sd) => (m(sd).messageId !== undefined ? labelled('Message id', [tok('code', String(m(sd).messageId))]) : []), {
      inh,
      sev: sevAt(c, join(mp, 'messageId')),
    }),
  )
  // the machine name, when the bar shows the title
  push(
    out,
    lineOf(
      0,
      (sd) =>
        m(sd).title && typeof m(sd).name === 'string' && m(sd).name !== m(sd).title ? labelled('Name', [tok('code', m(sd).name)]) : [],
      { inh, sev: sevAt(c, join(mp, 'name')) },
    ),
  )
  push(
    out,
    lineOf(
      0,
      (sd) =>
        labelled(
          'Tags',
          tagsOf(m(sd).tags).map((t) => tok('chip', t)),
        ),
      { inh, sev: sevUnder(c, join(mp, 'tags')) },
    ),
  )
  const corr = (sd: Side) => derefAt(c, m(sd).correlationId, sd) as any
  push(
    out,
    lineOf(
      0,
      (sd) =>
        isObject(corr(sd)) && corr(sd).location
          ? labelled('Matched by', [tok('code', runtimeWords(corr(sd).location).replace(/^message\./, ''))])
          : [],
      { inh, sev: sevUnder(c, refPtr(m('after').correlationId, join(mp, 'correlationId'))) },
    ),
  )
  push(
    out,
    lineOf(
      1,
      (sd) => (isObject(corr(sd)) && typeof corr(sd).description === 'string' ? [tok('description', corr(sd).description.trim())] : []),
      { inh },
    ),
  )
  const isBind = (n: TNode) => /\/bindings\//.test(n.row.dataPtr ?? n.row.ptr)
  // headers and payload come last: the attributes (bindings, examples, docs) are gathered first and moved above them
  const fieldsAt = out.length
  // the payload first, then the headers
  const parts = [...s.nodes].sort((a, b) => Number(a.row.label === 'headers') - Number(b.row.label === 'headers'))
  for (const n of parts) {
    if (isBind(n)) continue
    const word = n.row.label === 'headers' ? 'Headers' : n.row.label === 'payload' ? 'Payload' : capital(n.row.label)
    if (impossible(n.row)) continue
    const fmtWord = n.row.prefix ? [tok('code', n.row.prefix)] : []
    if (roleOf(n.row) === 'proto') {
      const ep = embeddedProto(c, n, 1, inh ?? n.row.inherited ?? sectionInh(n.row))
      const head = lineOf(
        0,
        (sd) => (gone(n.row, sd) ? [] : [tok('type', word), ...fmtWord, ...(ep.name ? [tok('label', ep.name)] : [])]),
        ownAct(n.row),
      )
      if (!head) continue
      out.push(inh ? keepTag(head, { ...head, change: { action: inh, inherited: true } }) : head)
      append(out, ep.lines)
      continue
    }
    const opaque = roleOf(n.row) === 'opaque'
    const head = partLine(c, n, 0, () => [tok('type', word), ...fmtWord, ...(opaque ? [tok('info', 'not expanded')] : [])])
    if (!head) continue
    out.push(inh ? keepTag(head, { ...head, change: { action: inh, inherited: true } }) : head)
    // headers that come from a message trait: each field says so
    const hp = n.row.dataPtr ?? n.row.ptr
    const trait =
      n.row.label === 'headers'
        ? [...traitList(c, mp, 'after'), ...traitList(c, mp, 'before')].find((t) => join(t.ptr, 'headers') === hp)
        : undefined
    const bInh = inh ?? n.row.inherited ?? sectionInh(n.row)
    // a message of its own (not an option of a strip): its body may come later, while the entry streams
    const body =
      !noBar && !trait
        ? deferLines(
            c,
            () => bodyLinesGen(c, n, 1, bInh),
            () => bodyLines(c, n, 1, bInh),
          )
        : bodyLines(c, n, 1, bInh)
    if (trait)
      for (const l of body)
        if (l.kind === 'line' && l.depth === 1 && (l.tokens[0]?.kind === 'name' || l.tokens[0]?.kind === 'deprecatedName'))
          l.tokens.push(tok('note', trait.name ? `from trait ${trait.name}` : 'from a trait'))
    append(out, body)
  }
  const fieldsEnd = out.length
  // protocol settings of the message: a block per protocol after Payload and Headers, its settings as key rows
  // (`key | string`, like an additional property), a schema setting with its details or fields under it
  const mb = (sd: Side) => (derefAt(c, m(sd).bindings, sd) ?? {}) as Record<string, any>
  const bp = refPtr(m('after').bindings ?? m('before').bindings, join(mp, 'bindings'))
  const bind: Line[] = []
  for (const proto of [...new Set([...keysOf(mb('before')), ...keysOf(mb('after'))])]) {
    const v = (sd: Side) => (isObject(mb(sd)[proto]) ? mb(sd)[proto] : {}) as Record<string, any>
    const keys = [...new Set([...keysOf(v('before')), ...keysOf(v('after'))])].filter((x) => x !== 'bindingVersion')
    if (!keys.length) continue
    const pp = join(bp, proto)
    push(
      bind,
      lineOf(0, (sd) => (isObject(mb(sd)[proto]) ? [tok('type', `${BINDING_WORD[proto] ?? proto} bindings`)] : []), {
        inh,
        own: (() => {
          const mk = c.marks.get(pp)
          return mk && mk.action !== 'replace' ? mk : undefined
        })(),
      }),
    )
    const pin =
      inh ??
      (() => {
        const mk = c.marks.get(pp)
        return mk?.action === 'add' || mk?.action === 'remove' ? mk.action : undefined
      })()
    for (const k of keys) {
      const node = s.nodes.find((n) => isBind(n) && n.row.label === `${proto} ${k}`)
      if (node) {
        const head = partLine(c, node, 1, () => [tok('chip', k)])
        if (!head) continue
        bind.push(pin ? keepTag(head, { ...head, change: { action: pin, inherited: true } }) : head)
        append(bind, bodyLines(c, node, 2, pin ?? node.row.inherited ?? sectionInh(node.row)))
        continue
      }
      push(
        bind,
        lineOf(1, (sd) => (v(sd)[k] !== undefined ? [tok('chip', k), ...settingWords(v(sd)[k])] : []), {
          inh: pin,
          sev: sevUnder(c, join(pp, k)),
          own: (() => {
            const mk = c.marks.get(join(pp, k))
            return mk && mk.action !== 'replace' ? mk : undefined
          })(),
        }),
      )
    }
  }
  // examples: a scalar one on one line; one with object headers or payload as an Example line, then Headers / Payload
  // as one-line JSON (their place pretty-prints them)
  const exAt = out.length
  const ex = (sd: Side) => (Array.isArray(m(sd).examples) ? m(sd).examples : []) as any[]
  const nEx = Math.max(ex('before').length, ex('after').length)
  for (let i = 0; i < nEx; i++)
    push(
      out,
      lineOf(
        0,
        (sd) => {
          const e = ex(sd)[i]
          if (
            !isObject(e) ||
            (e.payload !== undefined && !isScalarExample(e.payload)) ||
            (e.headers !== undefined && !isScalarExample(e.headers))
          )
            return []
          const name = [e.name, e.summary].filter(Boolean).join(' — ')
          return labelled('Example', [
            ...(name ? [tok('text', String(name))] : []),
            ...(e.headers !== undefined ? [tok('note', 'headers'), tok('code', valueText(e.headers))] : []),
            ...(e.payload !== undefined ? [tok('note', 'payload'), tok('code', valueText(e.payload))] : []),
          ])
        },
        {
          inh,
          sev: sevUnder(c, join(join(mp, 'examples'), i)),
          own: (() => {
            const mk = c.marks.get(join(join(mp, 'examples'), i))
            return mk && mk.action !== 'replace' ? mk : undefined
          })(),
        },
      ),
    )
  // several examples: one `Example` line, a switch of their names (the lines' option strip), then the chosen one's
  // lines; one: its title line, then its headers and payload
  const objAt = (i: number, sd: Side) => {
    const e = ex(sd)[i]
    return isObject(e) &&
      ((e.payload !== undefined && !isScalarExample(e.payload)) || (e.headers !== undefined && !isScalarExample(e.headers)))
      ? e
      : undefined
  }
  const shown = [...Array(nEx).keys()].filter((i) => objAt(i, 'before') || objAt(i, 'after'))
  const several = shown.length > 1
  const perEx: Line[][] = []
  const choices: ChoiceOption[] = []
  for (const i of shown) {
    const ep = join(join(mp, 'examples'), i)
    const obj = (sd: Side) => objAt(i, sd)
    const mk = c.marks.get(ep)
    const own = mk && mk.action !== 'replace' ? mk : undefined
    const lines: Line[] = []
    if (!several)
      push(
        lines,
        lineOf(
          0,
          (sd) => {
            const e = obj(sd)
            if (!e) return []
            const name = [e.name, e.summary].filter(Boolean).join(' — ')
            return name ? labelled('Example', [tok('text', name)]) : [tok('detailLabel', 'Example')]
          },
          { inh, sev: sevUnder(c, ep), own },
        ),
      )
    for (const [part, word] of [
      ['headers', 'Headers'],
      ['payload', 'Payload'],
    ] as const)
      push(
        lines,
        lineOf(
          1,
          (sd) => {
            const e = obj(sd)
            return e && e[part] !== undefined ? labelled(word, [tok('code', valueText(e[part]))]) : []
          },
          { inh: inh ?? (own?.action === 'add' || own?.action === 'remove' ? own.action : undefined), sev: sevUnder(c, join(ep, part)) },
        ),
      )
    perEx.push(lines)
    const e = obj('after') ?? obj('before')
    choices.push(exampleOption(c, String(e?.name ?? e?.summary ?? `Example ${i + 1}`), own, lines, inh))
  }
  namedExamples(out, 0, inh, choices, perEx)
  // no example: one made from the payload and headers schemas (a comparison: from each side's)
  if (out.length === exAt) {
    const part = (w: string) => s.nodes.find((n) => n.row.label === w && roleOf(n.row) !== 'opaque')
    const pay = part('payload')
    const hdr = part('headers')
    // each side's value made once (the heading line and the part's line both read it)
    const once = (n: TNode | undefined) => {
      const m = new Map<Side, unknown>()
      return (sd: Side) => {
        if (!m.has(sd)) m.set(sd, n ? generatedSample(c, n, undefined, sd) : undefined)
        return m.get(sd)
      }
    }
    const pv = once(pay)
    const hv = once(hdr)
    const ls = [
      generatedLine(c, 0, inh, (sd) =>
        pv(sd) !== undefined || hv(sd) !== undefined ? [tok('detailLabel', 'Example'), tok('note', 'generated')] : [],
      ),
      generatedLine(c, 1, inh, (sd) => {
        const v = hv(sd)
        return v !== undefined ? labelled('Headers', [tok('code', valueText(v))]) : []
      }),
      generatedLine(c, 1, inh, (sd) => {
        const v = pv(sd)
        return v !== undefined ? labelled('Payload', [tok('code', valueText(v))]) : []
      }),
    ]
    for (const l of ls) if (l) out.push(l)
  }
  examples(out.slice(exAt))
  push(out, docsLine(c, join(mp, 'externalDocs'), 0))
  for (const k of keysOf(m('after')))
    if (k.startsWith('x-'))
      push(
        out,
        lineOf(0, (sd) => (m(sd)[k] !== undefined ? labelled(k, [tok('code', valueText(m(sd)[k]))]) : []), {
          inh,
          sev: sevAt(c, join(mp, k)),
        }),
      )
  replaceRange(out, fieldsAt, 0, out.splice(fieldsEnd))
  append(out, bind)
  return out
}

/** the AsyncAPI document entry: info, servers, access schemes */
export function asyncDocument(c: Ctx): Line[] {
  const out: Line[] = []
  const info = (s: Side) => (at(c, '/info', s) ?? {}) as any
  out.push(sectionLine('Info', [info('after').title, info('after').version].filter(Boolean).join(' · '), undefined))
  if (c.diff && info('before').version !== info('after').version)
    push(
      out,
      lineOf(0, (s) => labelled('Version', [tok('chip', String(info(s).version ?? ''))]), { sev: sevAt(c, '/info/version') }),
    )
  push(
    out,
    lineOf(
      0,
      (s) =>
        typeof info(s).description === 'string' && info(s).description.trim() ? [tok('description', info(s).description.trim())] : [],
      { sev: sevAt(c, '/info/description') },
    ),
  )
  push(
    out,
    lineOf(
      0,
      (s) => {
        const v = at(c, '/id', s)
        return v !== undefined ? labelled('Document id', [tok('code', String(v))]) : []
      },
      { sev: sevAt(c, '/id') },
    ),
  )
  push(
    out,
    lineOf(
      0,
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
      0,
      (s) => {
        const v = info(s).license
        return isObject(v)
          ? labelled('License', [...(v.name ? [tok('text', String(v.name))] : []), ...(v.url ? [tok('code', String(v.url))] : [])])
          : []
      },
      { sev: sevUnder(c, '/info/license') },
    ),
  )
  push(
    out,
    lineOf(0, (s) => (info(s).termsOfService ? labelled('Terms', [tok('code', String(info(s).termsOfService))]) : []), {
      sev: sevAt(c, '/info/termsOfService'),
    }),
  )
  push(
    out,
    lineOf(
      0,
      (s) =>
        labelled(
          'Tags',
          tagsOf(info(s).tags ?? at(c, '/tags', s)).map((t) => tok('chip', t)),
        ),
      { sev: worst(sevUnder(c, '/info/tags'), sevUnder(c, '/tags')) },
    ),
  )
  push(
    out,
    lineOf(
      0,
      (s) => {
        const v = at(c, '/defaultContentType', s)
        return v !== undefined ? labelled('Content type', [tok('code', String(v)), tok('note', 'messages without their own')]) : []
      },
      { sev: sevAt(c, '/defaultContentType') },
    ),
  )
  push(out, docsLine(c, at(c, '/info/externalDocs', 'after') !== undefined ? '/info/externalDocs' : '/externalDocs', 0))
  const servers = (s: Side) => (at(c, '/servers', s) ?? {}) as Record<string, any>
  const names = [...new Set([...keysOf(servers('before')), ...keysOf(servers('after'))])]
  if (names.length) {
    out.push(
      sectionLine('Servers', `${keysOf(servers('after')).length} server${keysOf(servers('after')).length === 1 ? '' : 's'}`, undefined),
    )
    for (const n of names) {
      const sp = join('/servers', n)
      const mk = c.marks.get(sp)
      const srv = (s: Side) => derefAt(c, servers(s)[n], s) as any
      push(
        out,
        entity(
          lineOf(0, (s) => (isObject(srv(s)) ? [tok('name', n), ...asyncServerWords(c, { ...srv(s), security: undefined }, s)] : []), {
            own: mk && mk.action !== 'replace' ? mk : undefined,
            sev: sevUnder(c, sp),
          }),
        ),
      )
      push(
        out,
        lineOf(
          1,
          (s) => (isObject(srv(s)) && (srv(s).title ?? srv(s).summary) ? [tok('type', String(srv(s).title ?? srv(s).summary))] : []),
          { sev: worst(sevAt(c, join(sp, 'title')), sevAt(c, join(sp, 'summary'))) },
        ),
      )
      push(
        out,
        lineOf(
          1,
          (s) => (isObject(srv(s)) && typeof srv(s).description === 'string' ? [tok('description', srv(s).description.trim())] : []),
          { sev: sevAt(c, join(sp, 'description')) },
        ),
      )
      push(
        out,
        lineOf(
          1,
          (s) => {
            const a = isObject(srv(s)) ? asyncAccess(c, srv(s).security, s) : []
            return a.length ? labelled('Access', a) : []
          },
          { sev: sevUnder(c, join(sp, 'security')) },
        ),
      )
      for (const vn of keysOf(srv('after')?.variables ?? srv('before')?.variables)) {
        const vp = join(join(sp, 'variables'), vn)
        // a URL variable is always filled in: required
        push(
          out,
          lineOf(1, () => [tok('name', vn), tok('type', 'string'), tok('required', 'Required')], {}),
        )
        push(
          out,
          lineOf(
            2,
            (s) => {
              const v = derefAt(c, srv(s)?.variables?.[vn], s) as any
              return isObject(v) && typeof v.description === 'string' && v.description.trim()
                ? [tok('description', v.description.trim())]
                : []
            },
            { sev: sevAt(c, join(vp, 'description')) },
          ),
        )
        push(
          out,
          lineOf(
            2,
            (s) => {
              const v = derefAt(c, srv(s)?.variables?.[vn], s) as any
              return isObject(v) && Array.isArray(v.enum)
                ? labelled(
                    'Allowed',
                    v.enum.map((e: unknown) => tok('chip', valueText(e))),
                  )
                : []
            },
            { sev: sevUnder(c, join(vp, 'enum')) },
          ),
        )
        push(
          out,
          lineOf(
            2,
            (s) => {
              const v = derefAt(c, srv(s)?.variables?.[vn], s) as any
              return isObject(v) && v.default !== undefined ? labelled('Default', [tok('code', valueText(v.default))]) : []
            },
            { sev: sevAt(c, join(vp, 'default')) },
          ),
        )
      }
      // the server's protocol settings: one attribute line per setting, named with the protocol
      append(out, settingLines(c, join(sp, 'bindings'), 1))
    }
  }
  const schemes = (s: Side) => (at(c, '/components/securitySchemes', s) ?? {}) as Record<string, any>
  const sn = [...new Set([...keysOf(schemes('before')), ...keysOf(schemes('after'))])]
  if (sn.length) {
    out.push(
      sectionLine('Security', `${keysOf(schemes('after')).length} scheme${keysOf(schemes('after')).length === 1 ? '' : 's'}`, undefined),
    )
    // a renamed scheme is one line: the old name on the before side (its other changes on the same line)
    const merged = keysOf(get(c.doc, '/components/securitySchemes'))
    const renamed = new Map(
      merged
        .map((n) => [n, c.marks.get(join('/components/securitySchemes', n))])
        .filter(([, mk]) => (mk as MarkMeta | undefined)?.action === 'rename')
        .map(([n, mk]) => [String((mk as MarkMeta).replaced), n as string]),
    )
    for (const n of sn) {
      if (renamed.has(n)) continue
      const sp = join('/components/securitySchemes', n)
      const mk = c.marks.get(sp)
      const old = mk?.action === 'rename' ? String(mk.replaced) : n
      push(
        out,
        entity(
          lineOf(
            0,
            (s) => {
              const k = s === 'before' ? old : n
              return isObject(schemes(s)[k]) ? [tok('name', k), ...asyncSchemeWords(schemes(s)[k], k)] : []
            },
            {
              sev: sevUnder(c, sp),
              own: mk && mk.action !== 'replace' ? { ...mk, type: worst(mk.type, sevUnder(c, sp)) ?? mk.type } : undefined,
            },
          ),
        ),
      )
      // the details: description, OAuth flows with their URLs and scopes, the OpenID Connect URL
      const sch = (s: Side) => schemes(s)[s === 'before' ? old : n] as any
      push(
        out,
        lineOf(
          1,
          (s) =>
            isObject(sch(s)) && typeof sch(s).description === 'string' && sch(s).description.trim()
              ? [tok('description', sch(s).description.trim())]
              : [],
          { sev: sevAt(c, join(sp, 'description')) },
        ),
      )
      push(
        out,
        lineOf(
          1,
          (s) => (isObject(sch(s)) && sch(s).openIdConnectUrl ? labelled('Discovery', [tok('code', String(sch(s).openIdConnectUrl))]) : []),
          { sev: sevAt(c, join(sp, 'openIdConnectUrl')) },
        ),
      )
      const FLOW: Record<string, string> = {
        implicit: 'Implicit flow',
        password: 'Password flow',
        clientCredentials: 'Client credentials flow',
        authorizationCode: 'Authorization code flow',
      }
      for (const f of [...new Set([...keysOf(sch('before')?.flows), ...keysOf(sch('after')?.flows)])]) {
        const fp = join(join(sp, 'flows'), f)
        const fl = (s: Side) => (isObject(sch(s)?.flows?.[f]) ? sch(s).flows[f] : undefined) as any
        push(
          out,
          lineOf(1, (s) => (fl(s) ? [tok('detailLabel', FLOW[f] ?? f)] : []), { sev: sevUnder(c, fp) }),
        )
        for (const [k, word] of [
          ['authorizationUrl', 'Sign-in URL'],
          ['tokenUrl', 'Token URL'],
          ['refreshUrl', 'Refresh URL'],
        ] as const)
          push(
            out,
            lineOf(2, (s) => (fl(s)?.[k] ? labelled(word, [tok('code', String(fl(s)[k]))]) : []), { sev: sevAt(c, join(fp, k)) }),
          )
        push(
          out,
          lineOf(
            2,
            (s) => {
              const sc = fl(s)?.availableScopes ?? fl(s)?.scopes
              return isObject(sc) && keysOf(sc).length
                ? labelled(
                    'Scopes',
                    keysOf(sc).map((x) => tok('code', x)),
                  )
                : []
            },
            { sev: worst(sevUnder(c, join(fp, 'scopes')), sevUnder(c, join(fp, 'availableScopes'))) },
          ),
        )
      }
    }
  }
  return out
}
