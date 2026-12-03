/**
 * Classification rules the viewer applies on top of api-smart-diff 2.0.2, where its severity differs from the
 * reading the viewer documents (docs/coverage/decisions.md): Protobuf follows protobuf.dev, an OpenAPI operationId
 * change is risky because generated clients use it. Each rule names the change by its path and values, never by its
 * description text. When api-smart-diff ships the same rules, a rule here becomes a no-op and can be removed.
 */
import type { AsdDiff } from './diff-index'
import type { DiffType, FormatId } from './types'

/** Protobuf scalar types that are wire compatible with one another (protobuf.dev, "Updating A Message Type") */
const VARINT = new Set(['int32', 'uint32', 'int64', 'uint64', 'bool'])
const ZIGZAG = new Set(['sint32', 'sint64'])
const FIXED32 = new Set(['fixed32', 'sfixed32'])
const FIXED64 = new Set(['fixed64', 'sfixed64'])
const LENGTH = new Set(['string', 'bytes'])
const sameWire = (a: string, b: string) => [VARINT, ZIGZAG, FIXED32, FIXED64, LENGTH].some((g) => g.has(a) && g.has(b))

const last = (d: AsdDiff) => d.path[d.path.length - 1]
const at = (doc: unknown, path: (string | number)[]): any =>
  path.reduce<any>((v, k) => (v === undefined || v === null ? undefined : v[k as any]), doc)

/** the severity a rule gives a change, or undefined to keep api-smart-diff's */
export function reclassify(
  format: FormatId,
  d: AsdDiff & { before?: unknown; after?: unknown },
  before: unknown,
  after: unknown,
): DiffType | undefined {
  if (format === 'openapi') {
    // generated clients name methods after operationId: a rename breaks their callers' code
    if (d.action === 'replace' && last(d) === 'operationId' && d.path[0] === 'paths') return 'risky'
    if ((d.action === 'add' || d.action === 'remove') && last(d) === 'operationId' && d.path[0] === 'paths')
      return d.action === 'add' ? 'non-breaking' : 'risky'
  }
  if (format === 'protoapi') {
    const p = d.path
    // a scalar type replaced by a wire-compatible one: conditionally compatible (values may be truncated or reinterpreted)
    if (d.action === 'replace' && last(d) === 'type' && typeof d.before === 'string' && typeof d.after === 'string') {
      const a = d.before.replace(/^repeated\s+/, '')
      const b = d.after.replace(/^repeated\s+/, '')
      if (a !== b && sameWire(a, b) && d.before.startsWith('repeated') === d.after.startsWith('repeated')) return 'risky'
      // singular ↔ repeated of a length-delimited type (string, bytes, messages): compatible on the wire, not in code
      if (a === b && d.before.startsWith('repeated') !== d.after.startsWith('repeated') && (LENGTH.has(a) || !/^[a-z]+\d*$/.test(a)))
        return 'risky'
    }
    // a field or value renamed with the same number: the wire is unchanged, JSON and text format names change
    if (
      d.action === 'rename' &&
      (last(d) === 'properties' || last(d) === 'values' || p[p.length - 2] === 'properties' || p[p.length - 2] === 'values')
    )
      return 'risky'
    // a value added to an open enum: old readers keep it as an unknown number
    if (d.action === 'add' && p[0] === 'components' && p[1] === 'enums' && p[3] === 'values') {
      const def = at(after, ['components', 'enums', p[2]!])
      const file = def?.file ? at(after, ['files', def.file]) : undefined
      if (def && def.closed !== true && file?.syntax !== 'proto2') return 'non-breaking'
    }
    // the request or response message of an rpc replaced by another message: callers send or read the wrong type
    if (
      d.action === 'replace' &&
      p[0] === 'services' &&
      (last(d) === 'request' || last(d) === 'response' || ((p.includes('request') || p.includes('response')) && last(d) === '$ref'))
    )
      return 'breaking'
  }
  void before
  return undefined
}
