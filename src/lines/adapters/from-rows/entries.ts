/** Entry helpers shared by the formats: section lines, descriptions, key / value lines, the operation line. (Part of the rows → lines converter, see ./index.ts.) */
import { isObject, join, parent } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import { type Pointer } from '../../../core/types'
import type { Line, Token } from '../../model'
import { type Ctx, oneLine, type Side, tagLine, tok, type TSection, type Whole } from './context'
import { lineOf } from './tokens'
import { at, read, sevAt } from './values'

export const keyvalue = (_c: Ctx, r: Row | undefined, s: Side): string | undefined => {
  if (!r) return undefined
  if (r.ptr) read(r.ptr)
  if ((r.mark?.action === 'add' && s === 'before') || (r.mark?.action === 'remove' && s === 'after')) return undefined
  return r.mark?.action === 'replace' && s === 'before' ? String(r.mark.replaced) : r.text
}

export const sectionOf = (secs: TSection[], id: string) => secs.find((s) => s.section.id === id)

export const kv = (sec: TSection | undefined, key: string) => sec?.items.find((r) => r.kind === 'keyvalue' && r.label === key)

/** the line of a whole section's subtitle-free change (a section bar cannot carry token marks) */
export const sectionLine = (title: string, sub: string, r: Row | undefined, response = false): Line => {
  const a = r?.mark?.action
  const action = a === 'add' || a === 'remove' ? a : 'same'
  return tagLine<Line>(
    {
      kind: 'section',
      depth: 0,
      change: response && action !== 'same' ? { action, severity: r!.mark!.type } : { action },
      tokens: [],
      title: oneLine(title),
      subtitle: oneLine(sub),
      ...(response ? { response: true } : {}),
    },
    r?.ptr,
    r?.section?.pointer,
  )
}

export const sectionInh = (r: Row): Whole | undefined =>
  r.mark?.action === 'add' || r.mark?.action === 'remove' ? r.mark.action : undefined

/** description of the entry (markdown section), one step in */
export function descriptionLine(c: Ctx, sec: TSection | undefined, depth: number): Line | undefined {
  if (!sec) return undefined
  const p = sec.section.pointer
  const side = (s: Side): Token[] => {
    const v = p ? at(c, p, s) : sec.section.markdown
    return typeof v === 'string' && v.trim() ? [tok('description', v.trim())] : []
  }
  return tagLine(lineOf(depth, side, { sev: sevAt(c, p) }), p)
}

/** tags: names, or tag objects with a name */
export const tagsOf = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((t) => (isObject(t) ? String(t.name ?? '') : String(t))).filter(Boolean) : []

export function entryValue(c: Ctx, key: string, s: Side): unknown {
  return at(c, join(c.in.view.ref.pointer, key), s)
}

/** where an entry says it is deprecated (OpenAPI `deprecated`, a `deprecation` object) */
export const deprecationPtrs = (c: Ctx): Pointer[] => [
  join(c.in.view.ref.pointer, 'deprecated'),
  join(c.in.view.ref.pointer, 'deprecation'),
]

export const deprecatedOn = (c: Ctx, s: Side) => {
  const v = entryValue(c, 'deprecated', s) ?? entryValue(c, 'deprecation', s)
  return v === true || isObject(v)
}

/**
 * the operation line: method badge, path or name; deprecated names are struck. `summarized`: the sides whose summary
 * line carries the Deprecated badge (beside the summary), so this line keeps to one line without it
 */
export function operationLine(
  c: Ctx,
  method: string,
  name: (s: Side) => string,
  extra: (s: Side) => Token[],
  sevPtrs: Pointer[],
  summarized: (s: Side) => boolean = () => false,
): Line {
  const m = c.marks.get(c.in.view.ref.pointer)
  // the container renamed (a path whose parameter was renamed): the before side reads the old key
  const pm = c.marks.get(parent(c.in.view.ref.pointer))
  const renamedIn = pm?.action === 'rename' && m?.action !== 'rename' && c.in.format === 'openapi' ? pm : undefined
  if (renamedIn) {
    const before = String(renamedIn.replaced)
    const inner = name
    name = (s) => (s === 'before' ? before : inner(s))
  }
  const side = (s: Side): Token[] => {
    const dep = deprecatedOn(c, s)
    const depBoth = deprecatedOn(c, 'before') && deprecatedOn(c, 'after')
    const nm = m?.action === 'rename' && s === 'before' ? String(m.replaced) : name(s)
    return [
      tok('method', method),
      tok(depBoth ? 'deprecatedName' : 'name', nm),
      ...extra(s),
      ...(dep && !summarized(s) ? [tok('deprecated', 'Deprecated')] : []),
    ]
  }
  const depPtrs = summarized('before') && summarized('after') ? [] : deprecationPtrs(c)
  return tagLine(
    lineOf(0, side, {
      own: m?.action === 'rename' ? m : m ? undefined : renamedIn,
      sev: sevAt(c, ...sevPtrs, ...depPtrs),
    })!,
    c.in.view.ref.pointer,
  )
}
