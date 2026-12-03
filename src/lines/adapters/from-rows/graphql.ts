/** GraphQL: the schema and root fields. (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { isObject, join } from '../../../core/pointer'
import type { Line } from '../../model'
import { bodyLines, bodyLinesGen, deferLines, fold, kidGroups } from './children'
import { type Ctx, type Side, tok, type TSection } from './context'
import { directiveLines, labelled } from './details'
import { entryValue, operationLine, sectionLine, sectionOf } from './entries'
import { ownAct } from './fields'
import { gqlType } from './phrases'
import { lineOf, push } from './tokens'
import { at, gone, sevAt } from './values'

/** the GraphQL schema entry: description, directives, root type names */
export function graphqlSchema(c: Ctx): Line[] {
  const out: Line[] = [
    sectionLine('Info', '', undefined),
    { kind: 'line', depth: 0, change: { action: 'same' }, tokens: [tok('label', 'Schema')] },
  ]
  push(
    out,
    lineOf(
      1,
      (s) => {
        const v = at(c, '/description', s)
        return typeof v === 'string' && v.trim() ? [tok('description', v.trim())] : []
      },
      { sev: sevAt(c, '/description') },
    ),
  )
  append(out, directiveLines(c, '/directives', 1, undefined))
  for (const [word, key, dflt] of [
    ['QUERY', 'queryTypeName', 'Query'],
    ['MUTATION', 'mutationTypeName', 'Mutation'],
    ['SUBSCRIPTION', 'subscriptionTypeName', 'Subscription'],
  ] as const)
    push(
      out,
      lineOf(
        1,
        (s) => {
          const v = at(c, `/${key}`, s)
          return v !== undefined || (s === 'after' && at(c, `/${key}`, 'before') !== undefined)
            ? v !== undefined
              ? [tok('method', word), tok('label', String(v ?? dflt))]
              : []
            : []
        },
        { sev: sevAt(c, `/${key}`) },
      ),
    )
  return out
}

export function graphqlRoot(c: Ctx, secs: TSection[]): Line[] {
  const ref = c.in.view.ref
  const out: Line[] = []
  const method = ref.badge?.text === 'SUB' ? 'SUBSCRIPTION' : (ref.badge?.text ?? 'QUERY')
  const args = sectionOf(secs, 'args')
  out.push(
    operationLine(
      c,
      method,
      () => ref.title,
      (s) =>
        (args?.nodes ?? [])
          .filter((n) => !gone(n.row, s))
          .map((n) => tok('argument', n.row.mark?.action === 'rename' && s === 'before' ? String(n.row.mark.replaced) : n.row.label)),
      (args?.nodes ?? []).map((n) => n.row.ptr),
    ),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const v = entryValue(c, 'description', s)
        return typeof v === 'string' && v.trim() ? [tok('description', v.trim())] : []
      },
      { sev: sevAt(c, join(ref.pointer, 'description')) },
    ),
  )
  push(
    out,
    lineOf(
      1,
      (s) => {
        const d = entryValue(c, 'deprecation', s) as any
        return isObject(d) && d.reason ? [tok('description', String(d.reason))] : []
      },
      { sev: sevAt(c, join(ref.pointer, 'deprecation')) },
    ),
  )
  append(out, directiveLines(c, join(ref.pointer, 'directives'), 1, undefined))
  if (args) {
    out.push(sectionLine('Arguments', String(args.nodes.length), args.row))
    append(out, fold(c, kidGroups(c, args.nodes, 0, undefined), 0, undefined))
  }
  const ret = sectionOf(secs, 'output')
  const node = ret?.nodes[0]
  if (ret && node) {
    const phrase = (s: Side) => {
      const g = gqlType(c, node, s)
      return [...g.type, ...g.badges]
    }
    const typeLine = lineOf(0, (s) => labelled('Type', phrase(s)), ownAct(node.row))
    const changed = !!typeLine && typeLine.change.action !== 'same'
    const g = gqlType(c, node, 'after')
    const stream = ref.badge?.text === 'SUB' ? 'a stream of ' : ''
    out.push(
      sectionLine(
        'Returns',
        changed ? '' : [stream + g.type.map((t) => t.text).join(' '), ...g.badges.map((t) => t.text)].join(' · '),
        ret.row,
      ),
    )
    if (changed) out.push(typeLine!)
    append(
      out,
      deferLines(
        c,
        () => bodyLinesGen(c, node, 0, node.row.inherited, true),
        () => bodyLines(c, node, 0, node.row.inherited, true),
      ),
    )
  }
  return out
}
