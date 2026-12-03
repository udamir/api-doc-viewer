/** Flags: required, deprecated, read-only and the other badges of a field. (Part of the rows → lines converter, see ./index.ts.) */
import { get, join } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import type { Token } from '../../model'
import { type Ctx, roleOf, type Side, tok } from './context'

export function flagToken(text: string): Token | undefined {
  if (text === 'required') return tok('required', 'Required')
  if (text === 'deprecated') return tok('deprecated', 'Deprecated')
  if (text === 'read-only') return tok('info', 'Response only')
  if (text === 'write-only') return tok('info', 'Request only')
  if (text === 'optional') return tok('pill', 'may be unset')
  if (text.startsWith('oneof ')) return tok('pill', 'one of ' + text.slice(6))
  if (text === 'ignored-siblings') return tok('warning', 'Ignored next to $ref')
  return undefined
}

/** right-hand badges of a row on one side, and whether it is deprecated there */
export function flagsOf(c: Ctx, r: Row, side: Side): { tokens: Token[]; deprecated: boolean } {
  const tokens: Token[] = []
  for (const f of r.shape?.flags ?? []) {
    // ignored keywords are a documentation hint; their changes are not counted, so changes say nothing
    if (f.text === 'ignored-siblings' && c.diff) continue
    const m = f.pointer ? c.marks.get(f.pointer) : undefined
    if (side === 'before' && (m?.action === 'add' || (m?.action === 'replace' && !m.replaced))) continue
    if (side === 'after' && m?.action === 'remove') continue
    const text =
      side === 'before' && m?.action === 'replace' && typeof m.replaced === 'string' && f.text.startsWith('oneof ')
        ? 'oneof ' + m.replaced
        : f.text
    const t = text === 'required' && roleOf(r) === 'header' ? tok('required', 'Always sent') : flagToken(text)
    if (t) tokens.push(t)
  }
  // a boolean keyword that was true and is now false: the dialect no longer reports it
  if (side === 'before' && c.diff) {
    const base = r.dataPtr ?? r.ptr
    const keys: [string, string][] = [
      ['deprecated', 'deprecated'],
      ['readOnly', 'read-only'],
      ['writeOnly', 'write-only'],
      ['required', 'required'],
    ]
    for (const [k, text] of keys) {
      const m = c.marks.get(join(base, k))
      if (m?.action === 'replace' && m.replaced === true && typeof get(c.doc, join(base, k)) === 'boolean') {
        const t = flagToken(text)!
        if (!tokens.some((x) => x.kind === t.kind && x.text === t.text)) tokens.push(t)
      }
    }
  }
  return { tokens, deprecated: tokens.some((t) => t.kind === 'deprecated') }
}
