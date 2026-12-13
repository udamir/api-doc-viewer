/** Type entries of every format (schemas, messages, enums, GraphQL types). (Part of the rows → lines converter, see ./index.ts.) */
import { append } from '../../../core/array'
import { isObject, join } from '../../../core/pointer'
import type { Row } from '../../../core/rows'
import type { Line, TokenKind } from '../../model'
import { messageSection } from './asyncapi'
import { bodyLines, bodyLinesGen, choiceLines, deferLines, fold, foldGen, kidGroups, kidGroupsGen, nodeLines, partLine } from './children'
import { type Ctx, refShort, roleOf, type Side, tok, type TSection, worst } from './context'
import { directiveLines, labelled } from './details'
import { embeddedProto } from './embed'
import { descriptionLine, keyvalue, sectionInh, sectionOf } from './entries'
import { ownAct } from './fields'
import { flagsOf } from './flags'
import { containerMark, examples, generatedLine, generatedSample } from './openapi'
import { oneOfInput, schemaOf, syntaxOf } from './phrases'
import { protoFile, protoLocal, protoMessageDetails, protoMessageExample } from './protobuf'
import { lineOf, push } from './tokens'
import { at, gone, sevAt, sevUnder } from './values'
import { valueText } from './words'

const KIND_WORD: Record<string, string> = {
  unions: 'one of',
  enums: 'enum',
  inputObjects: 'input',
  interfaces: 'interface',
  scalars: 'scalar',
  directives: 'directive',
  extensions: 'extension',
}

/** schemas, messages, types: a root line with the label, the members one step in */
export function typeEntry(c: Ctx, secs: TSection[]): Line[] {
  const ref = c.in.view.ref
  const out: Line[] = []
  const m = c.marks.get(ref.pointer)
  const short = (k: string) => (c.family === 'proto' ? refShort(k) : k)
  const name = (s: Side) => (m?.action === 'rename' && s === 'before' ? short(String(m.replaced)) : ref.title)
  const schema = secs.find((s) => s.section.id === 'schema')
  if (schema && schema.nodes[0]) {
    // a JSON Schema: label from the title, else the schema name
    const n = schema.nodes[0]
    // a schema written in Protobuf: the message drawn by the Protobuf lines, under its name and format
    if (roleOf(n.row) === 'proto') {
      const ep = embeddedProto(c, n, 1, sectionInh(n.row))
      push(
        out,
        lineOf(
          0,
          (sd) => (gone(n.row, sd) ? [] : [tok('label', name(sd)), ...(n.row.prefix ? [tok('code', n.row.prefix)] : [])]),
          ownAct(n.row),
        ),
      )
      append(out, ep.lines)
      return out
    }
    // a deprecated definition: its label struck, Deprecated at the right
    push(
      out,
      partLine(
        c,
        n,
        0,
        (s) => {
          const t = (schemaOf(c, n.row, s).s as any)?.title
          const dep = flagsOf(c, n.row, s).deprecated
          return [
            tok(dep ? 'deprecatedName' : 'label', typeof t === 'string' && t ? t : name(s)),
            ...(dep ? [tok('deprecated', 'Deprecated')] : []),
          ]
        },
        true,
      ),
    )
    append(
      out,
      deferLines(
        c,
        () => bodyLinesGen(c, n, 1, sectionInh(n.row)),
        () => bodyLines(c, n, 1, sectionInh(n.row)),
      ),
    )
    // schema examples (D-18): an example made from the schema, its own `example` first
    if (c.in.schemaExamples) {
      const l = generatedLine(c, 1, sectionInh(n.row), (s) => {
        const v = generatedSample(c, n, undefined, s)
        return v !== undefined ? [tok('detailLabel', 'Example'), tok('note', 'generated'), tok('code', valueText(v))] : []
      })
      if (l) append(out, examples([l]))
    }
    return out
  }
  const kind = ref.pointer.split('/')[2] ?? ''
  const word = KIND_WORD[kind] ?? (ref.kind === 'enums' ? 'enum' : ref.kind === 'extensions' ? 'extension' : '')
  const gql = c.family === 'graphql'
  const isOne = (s: Side) => gql && kind === 'inputObjects' && oneOfInput(c, ref.pointer, s)
  const repeatable = (s: Side) => gql && kind === 'directives' && at(c, join(ref.pointer, 'repeatable'), s) === true
  if (c.family === 'proto' && ref.kind === 'extensions') {
    // an `extend` block reads like a message: the message it extends (`Record · extend`), its fields one level under it
    const first = (s: Side) => at(c, ref.pointer, s) as any
    push(
      out,
      lineOf(
        0,
        (s) => (isObject(first(s)) && first(s).extendee ? [tok('label', refShort(first(s).extendee)), tok('type', 'extend')] : []),
        { sev: sevAt(c, join(ref.pointer, 'extendee')) },
      ),
    )
    for (const n of sectionOf(secs, 'members')?.nodes ?? []) append(out, nodeLines(c, n, 1))
    return out
  }
  if (c.family === 'proto' && ref.kind === 'file') return protoFile(c)
  // edition 2024 symbol visibility: a type other files cannot import reads local
  const local = (s: Side) =>
    c.family === 'proto' && (ref.kind === 'messages' || ref.kind === 'enums') && protoLocal(c, at(c, ref.pointer, s), ref.title, s)
  const closedEnum = (s: Side) =>
    c.family === 'proto' &&
    ref.kind === 'enums' &&
    (at(c, join(ref.pointer, 'closed'), s) === true || syntaxOf(c, at(c, ref.pointer, s), s) === 'proto2')
  if (ref.kind !== 'message')
    push(
      out,
      lineOf(
        0,
        (s) => [
          tok('label', name(s)),
          ...(word ? [tok('type', word)] : []),
          ...(repeatable(s) ? [tok('pill', 'repeatable')] : []),
          ...(isOne(s) ? [tok('note', 'exactly one field')] : []),
          ...(closedEnum(s) ? [tok('pill', 'closed')] : []),
          ...(local(s) ? [tok('pill', 'local')] : []),
        ],
        {
          own: m?.action === 'rename' ? m : undefined,
          sev: worst(
            m?.type,
            sevAt(c, join(ref.pointer, 'repeatable')),
            gql && kind === 'inputObjects' ? sevUnder(c, join(ref.pointer, 'directives')) : undefined,
            c.family === 'proto' && (local('before') !== local('after') || closedEnum('before') !== closedEnum('after'))
              ? (worst(sevUnder(c, join(ref.pointer, 'options')), sevAt(c, join(ref.pointer, 'closed'))) ?? sevUnder(c, '/files'))
              : undefined,
          ),
        },
      ),
    )
  if (gql) {
    append(out, directiveLines(c, join(ref.pointer, 'directives'), 1, undefined))
    push(
      out,
      lineOf(
        1,
        (s) => {
          const v = at(c, join(ref.pointer, 'implementedBy'), s)
          return Array.isArray(v)
            ? labelled(
                'Implemented by',
                v.map((x: any) => tok('label', refShort(x?.$ref))),
              )
            : []
        },
        { sev: sevUnder(c, join(ref.pointer, 'implementedBy')) },
      ),
    )
  }
  for (const s of secs) {
    const id = s.section.id
    if (id === 'description') push(out, descriptionLine(c, s, 1))
    else if (id === 'message') append(out, messageSection(c, s, `Message · ${ref.title}`))
    else if (id === 'members' || id === 'args') {
      if (id === 'args') out.push({ kind: 'line', depth: 1, change: { action: 'same' }, tokens: [tok('caption', 'Arguments')] })
      const members = s.nodes.filter((n) => roleOf(n.row) === 'member')
      if (members.length) append(out, choiceLines(c, members, 1, undefined))
      if (c.family === 'proto' && ref.kind === 'messages') append(out, protoMessageDetails(c, ref.pointer, 1))
      const kids = s.nodes.filter((n) => !members.includes(n))
      append(
        out,
        deferLines(
          c,
          () => foldGen(c, kidGroupsGen(c, kids, 1, undefined), 1, undefined),
          () => fold(c, kidGroups(c, kids, 1, undefined), 1, undefined),
        ),
      )
      if (c.family === 'proto')
        push(
          out,
          lineOf(
            1,
            (sd) => {
              const v = at(c, join(ref.pointer, 'extensions'), sd)
              return Array.isArray(v) && v.length
                ? labelled(
                    'Extensions',
                    v.map((x: any) =>
                      tok(
                        'code',
                        Array.isArray(x) ? (x[0] === x[1] ? String(x[0]) : `${x[0]} to ${x[1] >= 536870911 ? 'max' : x[1]}`) : String(x),
                      ),
                    ),
                  )
                : []
            },
            { sev: sevUnder(c, join(ref.pointer, 'extensions')) },
          ),
        )
    } else if (s.items.length) {
      // key / value sections: Implements, Locations, Reserved, Options, Specified by
      const label = id === 'interfaces' ? 'Implements' : id === 'locations' ? 'Locations' : id === 'spec' ? 'Spec' : s.section.title
      if (id === 'interfaces' || id === 'locations' || id === 'reserved') {
        const kindOf: TokenKind = id === 'interfaces' ? 'label' : id === 'locations' ? 'chip' : 'code'
        // locations in words: FIELD_DEFINITION → field, ENUM_VALUE → enum value
        const LOC: Record<string, string> = {
          FIELD_DEFINITION: 'field',
          ARGUMENT_DEFINITION: 'argument',
          INPUT_FIELD_DEFINITION: 'input field',
          ENUM_VALUE: 'enum value',
          INPUT_OBJECT: 'input',
          OBJECT: 'object',
          INTERFACE: 'interface',
          UNION: 'union',
          ENUM: 'enum',
          SCALAR: 'scalar',
          SCHEMA: 'schema',
          QUERY: 'query',
          MUTATION: 'mutation',
          SUBSCRIPTION: 'subscription',
          FIELD: 'field selection',
          FRAGMENT_DEFINITION: 'fragment',
          FRAGMENT_SPREAD: 'fragment spread',
          INLINE_FRAGMENT: 'inline fragment',
          VARIABLE_DEFINITION: 'variable',
        }
        const words = (x: string) => (id === 'locations' ? (LOC[x] ?? x.toLowerCase().replace(/_/g, ' ')) : x)
        const whole = s.section.pointer ? containerMark(c, s.section.pointer) : undefined
        const value = (r: Row, sd: Side) =>
          whole && ((whole.action === 'add' && sd === 'before') || (whole.action === 'remove' && sd === 'after'))
            ? undefined
            : keyvalue(c, r, sd)
        push(
          out,
          lineOf(
            1,
            (sd) =>
              labelled(
                label,
                s.items
                  .map((r) => value(r, sd))
                  .filter((x): x is string => x !== undefined)
                  .map((x) => tok(kindOf, words(x))),
              ),
            { own: whole, sev: worst(whole?.type, ...s.items.map((r) => r.change)) },
          ),
        )
      } else
        for (const r of s.items)
          if (!(c.family === 'proto' && id === 'options' && r.label === 'visibility'))
            push(
              out,
              lineOf(
                1,
                (sd) =>
                  keyvalue(c, r, sd) !== undefined
                    ? [tok('detailLabel', id === 'spec' ? label : r.label), tok('code', keyvalue(c, r, sd)!)]
                    : [],
                { own: r.mark?.action === 'add' || r.mark?.action === 'remove' ? r.mark : undefined, sev: worst(r.change) },
              ),
            )
    }
  }
  // schema examples (D-18): a Protobuf message's example in its JSON mapping
  if (c.in.schemaExamples && c.family === 'proto' && ref.kind === 'messages') append(out, protoMessageExample(c, ref.pointer, 1))
  return out
}
