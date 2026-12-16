// Location labels of the usage index (design 002 D-10): a `$ref` site, relative to the unit that holds it, read token by
// token through one table per format. The head (`Response 201`, `Parameter limit`, `Payload`) names where in an
// operation or message the use is; the schema tail reads as a dotted path after the holder's name (`Order.items[]`).
// Combiners and media types are transparent; an unknown token appends its raw path (`Order/x-foo`).
import { get, isObject, lastKey, parent, refToPointer, unescape } from '../core/pointer'
import type { FormatId } from '../core/types'

export interface Place {
  /** the group a place belongs to when a head names one member of several (`Parameters`, `Arguments`, `Responses`) */
  section?: string
  place: string
}

const isIndex = (t: string | undefined) => t !== undefined && /^\d+$/.test(t)

/** the value at a pointer, through one `$ref` */
function deref(doc: unknown, p: string): unknown {
  const v = get(doc, p)
  if (isObject(v) && typeof v.$ref === 'string') {
    const t = refToPointer(v.$ref)
    if (t !== undefined) return get(doc, t)
  }
  return v
}

/** the name a `$ref` at a pointer gives (its target's last key) */
function refName(doc: unknown, p: string): string | undefined {
  const v = get(doc, p)
  return isObject(v) && typeof v.$ref === 'string' ? unescape(v.$ref.slice(v.$ref.lastIndexOf('/') + 1)) : undefined
}

/** the reading state over a site's tokens */
class Reader {
  heads: string[] = []
  section: string | undefined
  tail = ''
  /** a head that a later head replaces (an AsyncAPI channel reached on the way to a message) */
  weak = false
  i = 0
  readonly tk: string[]
  /** the pointer the tokens are relative to */
  readonly base: string
  constructor(tk: string[], base: string) {
    this.tk = tk
    this.base = base
  }
  get done() {
    return this.i >= this.tk.length
  }
  peek(n = 0) {
    return this.tk[this.i + n]
  }
  take() {
    return this.tk[this.i++]!
  }
  /** the pointer of the tokens read so far */
  at() {
    return (
      this.base +
      this.tk
        .slice(0, this.i)
        .map((t) => `/${t.replace(/~/g, '~0').replace(/\//g, '~1')}`)
        .join('')
    )
  }
  head(h: string, section?: string, weak = false) {
    if (this.weak) this.heads.pop()
    this.heads.push(h)
    this.weak = weak
    if (section !== undefined) this.section = section
  }
}

/** read the rest of the tokens as a schema tail (every format's schema shapes) */
function schemaTail(r: Reader, format: FormatId) {
  while (!r.done) {
    const t = r.take()
    if (t === 'properties' || (format === 'graphapi' && t === 'methods')) {
      if (!r.done) r.tail += `.${r.take()}`
    } else if (t === 'patternProperties') {
      if (!r.done) r.tail += `.<${r.take()}>`
    } else if (t === 'items') r.tail += '[]'
    else if (t === 'prefixItems') {
      if (isIndex(r.peek())) r.take()
      r.tail += '[]'
    } else if (t === 'additionalProperties') r.tail += '{}'
    else if (t === 'allOf' || t === 'oneOf' || t === 'anyOf') {
      if (isIndex(r.peek())) r.take()
    } else if (t === 'not' || t === 'schema' || t === 'content') {
      // transparent (a media type after `content`)
      if (t === 'content' && !r.done) r.take()
    } else if (t === '$defs' || t === 'definitions') {
      if (!r.done) r.take()
    } else if (format === 'graphapi' && t === 'args') {
      if (!r.done) r.tail += `(${r.take()})`
    } else if (format === 'graphapi' && t === 'interfaces') {
      if (isIndex(r.peek())) r.take()
      r.tail += ' implements'
    } else r.tail += `/${t}`
  }
}

function openapiHead(r: Reader, doc: unknown) {
  while (!r.done) {
    const t = r.peek()!
    if (t === 'requestBody') {
      r.take()
      r.head('Request body')
    } else if (t === 'responses' && r.peek(1) !== undefined) {
      r.take()
      r.head(`Response ${r.take()}`, 'Responses')
    } else if (t === 'parameters' && isIndex(r.peek(1))) {
      r.take()
      r.take()
      const p = deref(doc, r.at())
      const name = isObject(p) && typeof p.name === 'string' ? p.name : lastKey(r.at())
      r.head(`Parameter ${name}`, 'Parameters')
    } else if (t === 'headers' && r.peek(1) !== undefined) {
      r.take()
      const h = r.take()
      if (r.heads.length) r.heads[r.heads.length - 1] += ` · header ${h}`
      else r.head(`Header ${h}`, 'Headers')
    } else if (t === 'callbacks' && r.peek(1) !== undefined) {
      r.take()
      r.head(`Callback ${r.take()}`, 'Callbacks')
      // the callback's own operations are its place
      r.i = r.tk.length
    } else if (t === 'content') {
      r.take()
      if (!r.done) r.take()
    } else if (t === 'schema') {
      r.take()
      return schemaTail(r, 'openapi')
    } else return schemaTail(r, 'openapi')
  }
}

function asyncapiHead(r: Reader, doc: unknown) {
  while (!r.done) {
    const t = r.peek()!
    if (t === 'channel') {
      r.take()
      r.head('Channel', undefined, true)
    } else if (t === 'messages' && r.peek(1) !== undefined) {
      r.take()
      const m = r.take()
      r.head(`Message ${(isIndex(m) && refName(doc, r.at())) || m}`, 'Messages')
    } else if (t === 'message') {
      r.take()
      // a message, or one of several (`oneOf`)
      if (r.peek() === 'oneOf' && isIndex(r.peek(1))) {
        r.take()
        r.take()
      }
      const name = refName(doc, r.at())
      r.head(name ? `Message ${name}` : 'Message', 'Messages')
    } else if (t === 'payload') {
      r.take()
      r.head('Payload')
      return schemaTail(r, 'asyncapi')
    } else if (t === 'headers') {
      r.take()
      r.head('Headers')
      return schemaTail(r, 'asyncapi')
    } else if (t === 'reply') {
      r.take()
      r.head('Reply', undefined, true)
    } else if (t === 'oneOf' && isIndex(r.peek(1))) {
      r.take()
      r.take()
    } else if (t === 'subscribe' || t === 'publish' || t === 'operations') {
      // a v2 channel's operation, a channel's operations: transparent
      r.take()
    } else return schemaTail(r, 'asyncapi')
  }
}

function graphqlHead(r: Reader) {
  if (r.peek() === 'args' && r.peek(1) !== undefined) {
    r.take()
    r.head(`Argument ${r.take()}`, 'Arguments')
    while (r.peek() === 'items') r.take()
    return schemaTail(r, 'graphapi')
  }
  // the root field's own type (a list's items)
  while (r.peek() === 'items') r.take()
  r.head('Returns')
  schemaTail(r, 'graphapi')
}

function protobufHead(r: Reader) {
  const t = r.peek()
  if (t === 'request' || t === 'response') {
    r.take()
    r.head(t === 'request' ? 'Request' : 'Response')
    if (r.peek() === 'schema') r.take()
  }
  schemaTail(r, 'protoapi')
}

/** where the fields of Protobuf `extend` blocks are */
const EXTENSIONS = '/components/extensions/'

/** whether a holder is read with heads (an operation, a message, a root field, an rpc) or as a schema */
function headed(format: FormatId, holder: string): boolean {
  switch (format) {
    case 'openapi':
      return /^\/(paths|webhooks|components\/(pathItems|callbacks))\//.test(holder)
    case 'asyncapi':
      return /^\/(operations|channels|components\/(messages|operations|channels))\//.test(holder)
    case 'graphapi':
      return /^\/(queries|mutations|subscriptions)\//.test(holder)
    case 'protoapi':
      return holder.startsWith('/services/')
    default:
      return false
  }
}

/**
 * The place of a `$ref` site inside its holder unit: a section (when the head names one of several members) and the
 * place. `viewed`: the holder is the entry being viewed (else a head is prefixed with the holder's name).
 */
export function placeOf(format: FormatId, doc: unknown, holderPtr: string, holderName: string, site: string, viewed: boolean): Place {
  // a site outside the holder: an operation's path-item parameters (in its parent), else the whole pointer
  let base = holderPtr
  if (!(site === holderPtr || site.startsWith(`${holderPtr}/`))) {
    const up = parent(holderPtr)
    base = site.startsWith(`${up}/`) ? up : ''
  }
  const rel = site.slice(base.length)
  const tk = rel ? rel.split('/').slice(1).map(unescape) : []
  const r = new Reader(tk, base)
  // a Protobuf `extend` block: its fields are its members (`/components/extensions/<fqn>`), read as `extend .f`
  if (format === 'protoapi' && holderPtr.startsWith(EXTENSIONS)) {
    const at = site.startsWith(EXTENSIONS) ? site.slice(EXTENSIONS.length).split('/').map(unescape) : []
    if (at[0]) {
      const field = at[0].slice(at[0].lastIndexOf('.') + 1)
      const x = new Reader(at.slice(1), EXTENSIONS + at[0])
      schemaTail(x, format)
      return { place: `${viewed ? '' : `${holderName} · `}extend .${field}${x.tail}` }
    }
  }
  if (headed(format, holderPtr)) {
    if (format === 'openapi') openapiHead(r, doc)
    else if (format === 'asyncapi') asyncapiHead(r, doc)
    else if (format === 'graphapi') graphqlHead(r)
    else protobufHead(r)
  } else schemaTail(r, format)
  const head = r.heads.join(' · ')
  if (!head) return { place: holderName + r.tail }
  const tail = r.tail.startsWith('.') ? r.tail.slice(1) : r.tail
  const place = (viewed ? head : `${holderName} · ${head}`) + (tail ? ` · ${tail}` : '')
  return r.section !== undefined ? { section: r.section, place } : { place }
}
