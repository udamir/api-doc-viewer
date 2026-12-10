// Real documents to Line DSL: drives the worker handler headlessly over the examples (docs/.vitepress/examples) of
// every format, converts each entry with src/lines/adapters/from-rows.ts and writes
// stories/fixtures/real/<format>-<example>.json (documentation cases for every example, change cases for before / after
// pairs). Every case is checked: DSL round trip and layout.
// usage: npx vpx test/fixtures/gen-real-fixtures.ts
import fs from 'node:fs'
import { stringify } from 'yaml'
import { DIFF_TYPES } from '../../src/core/diff-types'
import { hydrateSummary } from '../../src/core/diff-index'
import { get } from '../../src/core/pointer'
import type { EntryRef, EntrySummary, FormatAdapter, FormatId, Group } from '../../src/core/types'
import { loadAdapter } from '../../src/formats/registry'
import { handle } from '../../src/worker/handle'
import { loadProtoParser } from '../../src/core/proto-parse'
import { toDocument } from '../../src/worker/convert'
import { protoSource } from '../helpers/proto-source'
import { fileDeclarations } from '../../src/formats/protoapi'
import { graphqlSource } from '../helpers/graphql-source'
import type { EntrySource } from '../../src/lines/entry-lines'
import { fixtureLines, sessionSource } from '../helpers/fixture-lines'
import { linesToDsl, parseLines, toDsl } from '../helpers/dsl'
import { layout } from '../../src/lines/layout'
import type { ViewMode } from '../../src/lines/model'
import { EXAMPLES } from '../../docs/.vitepress/examples/examples'
// Protobuf payloads inside AsyncAPI documents are parsed while their lines are built: the full parser covers every import
await loadProtoParser(['import "google/protobuf/empty.proto";'])

/** entries per example, so the output stays reviewable */
const CAP = 12

const FORMAT: Record<FormatId, [string, string]> = {
  openapi: ['openapi', 'OpenAPI'],
  asyncapi: ['asyncapi', 'AsyncAPI'],
  graphapi: ['graphql', 'GraphQL'],
  protoapi: ['protobuf', 'Protobuf'],
  jsonschema: ['json-schema', 'JSON Schema'],
}

import { JSON_SCHEMA } from '../../docs/.vitepress/examples/jsonschema-example'

/** the hand-written examples of every format, and two generated ones with cycles; the huge generated ones are skipped */
const PICK: Record<string, number> = {
  openapi: CAP,
  asyncapi: CAP,
  graphql: CAP,
  proto: CAP,
  'docs-openapi': CAP,
  'docs-graphql': CAP,
  'docs-proto': CAP,
  grpc: CAP,
  'docs-grpc': CAP,
  cyclic: 3,
  'cyclic-graphql': 3,
}
const examples = [...EXAMPLES.filter((e) => e.id in PICK), ...JSON_SCHEMA]

// ---- one entry ------------------------------------------------------------------------------------------------------------

const caseTitle = (e: EntryRef) => {
  const badge = e.badge?.token === 'delete' ? 'DELETE' : (e.badge?.text ?? '')
  return `${badge} ${e.kind === 'operation' || e.kind === 'webhook' || e.kind === 'async-operation' ? (e.subtitle ?? e.title) : e.title}`.trim()
}

const countsText = (s: EntrySummary | undefined) => {
  if (!s) return ''
  const parts = DIFF_TYPES.map((t, i) => (s.counts[i] ? `${s.counts[i]} ${t}` : '')).filter(Boolean)
  return `${s.status}${parts.length ? ' · ' + parts.join(', ') : ''}`
}

/** a Protobuf entry's source: its .proto declaration (the protoapi document is what the viewer reads, not what was written) */
const protoDocs = new WeakMap<object, unknown>()
async function protoSourceFor(format: string, input: any, e: EntryRef): Promise<string | undefined> {
  if (format === 'graphapi' && input && 'graphql' in input) return graphqlSource(input.graphql, e)
  if (format !== 'protoapi' || !input || !('proto' in input)) return undefined
  if (!protoDocs.has(input)) protoDocs.set(input, await toDocument(input))
  return protoSource(input.proto, protoDocs.get(input), e)
}

/** the entry's value as YAML (the source next to a documentation case), without diff meta */
function sourceOf(doc: unknown, e: EntryRef): string {
  const v = JSON.parse(JSON.stringify(get(doc, e.pointer) ?? null, (k, x) => (k === '$diff' ? undefined : x)))
  const lines = stringify(v, { lineWidth: 0 }).split('\n')
  return lines.length > 80 ? [...lines.slice(0, 80), `# … ${lines.length - 80} more lines`].join('\n') : lines.join('\n').trimEnd()
}

// ---- checks ---------------------------------------------------------------------------------------------------------------

let errors = 0
let checkedLines = 0
function check(where: string, dsl: string, views: ViewMode[]) {
  try {
    const parsed = parseLines(dsl)
    if (JSON.stringify(parseLines(toDsl(parsed))) !== JSON.stringify(parsed)) throw new Error('DSL round trip differs')
    if (/^\S{3}\s*$/m.test(dsl)) throw new Error('empty line')
    for (const v of views) checkedLines += layout(parsed, v).length
  } catch (e) {
    errors++
    console.log('ERROR', where, (e as Error).message)
  }
}

// ---- main -----------------------------------------------------------------------------------------------------------------

interface Case {
  title: string
  note: string
  dsl: string
  source: string
  stack?: StackCase[]
}
/** a Protobuf file case: the entries it declares, stacked under its line (each with its own lines) */
async function fileStack(src: EntrySource, adapter: FormatAdapter, doc: unknown, ref: EntryRef): Promise<StackCase[] | undefined> {
  if (adapter.id !== 'protoapi' || ref.kind !== 'file') return undefined
  const out: StackCase[] = []
  for (const d of fileDeclarations(doc, ref.title)) {
    const b = await fixtureLines(src, 'after', src.outlines.after?.entries.get(d.id))
    if (!b) continue
    const r = b.view.ref
    out.push({
      id: r.id,
      kind: r.kind,
      title: r.title,
      ...(r.subtitle ? { subtitle: r.subtitle } : {}),
      ...(r.badge ? { badge: r.badge } : {}),
      ...(d.heading ? { heading: d.heading } : {}),
      dsl: linesToDsl(b.lines),
    })
  }
  return out.length ? out : undefined
}
/** the document case: every other entry of the API stacked under it, grouped as the outline (each with its own lines) */
async function documentStack(src: EntrySource, adapter: FormatAdapter, doc: unknown, ref: EntryRef): Promise<StackCase[] | undefined> {
  if (ref.kind !== 'document') return undefined
  const o = adapter.outline(doc)
  const order: { id: string; heading?: string }[] = []
  const seen = new Set<string>()
  const walk = (gs: Group[], path: string[]) => {
    for (const g of gs) {
      const label = [...path, g.label].join(' · ')
      let first = true
      for (const id of g.entries) {
        const e = o.entries.get(id)
        if (!e || seen.has(id) || e.kind === 'document') continue
        seen.add(id)
        order.push({ id, ...(first ? { heading: label } : {}) })
        first = false
      }
      walk(g.children, [...path, g.label])
    }
  }
  walk(o.groups[o.groupings[0] ?? ''] ?? [], [])
  const out: StackCase[] = []
  // a big document stacks its first entries (the fixture stays small)
  for (const d of order.slice(0, 60)) {
    const b = await fixtureLines(src, 'after', src.outlines.after?.entries.get(d.id))
    if (!b) continue
    const r = b.view.ref
    out.push({
      id: r.id,
      kind: r.kind,
      title: r.title,
      ...(r.subtitle ? { subtitle: r.subtitle } : {}),
      ...(r.badge ? { badge: r.badge } : {}),
      ...(d.heading ? { heading: d.heading } : {}),
      dsl: linesToDsl(b.lines),
    })
  }
  return out.length ? out : undefined
}
interface StackCase {
  id: string
  kind: string
  title: string
  subtitle?: string
  badge?: EntryRef['badge']
  heading?: string
  dsl: string
}

const outDir = new URL('../../stories/fixtures/real/', import.meta.url)
fs.rmSync(outDir, { recursive: true, force: true })
fs.mkdirSync(outDir, { recursive: true })
let files = 0
let docsCases = 0
let changeCases = 0

for (const ex of examples) {
  const cap = PICK[ex.id] ?? CAP
  const docs: Case[] = []
  const changes: Case[] = []
  let inputAfter: any
  let format: FormatId
  let entries = 0
  if (ex.before) {
    const res = await handle({ id: 1, type: 'compare', before: await ex.before(), after: (inputAfter = await ex.after()) })
    if (res.type !== 'compared') throw new Error(`${ex.id}: ${res.type === 'error' ? res.message : res.type}`)
    format = res.format
    const adapter = await loadAdapter(format)
    const summary = hydrateSummary(res.summary)
    const src = sessionSource(format, adapter, res.outlines, summary)
    const merged = res.outlines.merged!
    entries = merged.entries.size
    for (const e of [...merged.entries.values()].slice(0, cap)) {
      const status = summary.entries.get(e.id)
      const m = await fixtureLines(src, 'merged', e)
      if (!m) continue
      const lines = m.lines
      const dsl = linesToDsl(lines)
      check(`${ex.id} changes ${e.id}`, dsl, ['side-by-side', 'inline'])
      const groups = m.slice.diff?.groups ?? []
      const source = groups.length
        ? groups.map((g) => `${g.type} · ${g.description}${g.count > 1 ? ` (×${g.count})` : ''}`).join('\n')
        : 'no changes'
      // the engine counts a change in a shared type once, at its declaration: the entries that use it read unchanged
      const inherited =
        status?.status === 'unchanged' && lines.some((l) => l.change.action !== 'same')
          ? ' · the changes shown are in referenced types'
          : ''
      changes.push({
        title: caseTitle(e),
        note: [e.kind === 'operation' || e.kind === 'async-operation' ? e.title : '', countsText(status) + inherited]
          .filter(Boolean)
          .join(' · '),
        dsl,
        source,
      })
    }
    // documentation of the new version (of the old one for a removed entry)
    const afterIds = [...res.outlines.after!.entries.keys()].slice(0, cap)
    for (const id of afterIds) {
      const d = src && (await fixtureLines(src, 'after', src.outlines.after?.entries.get(id)))
      if (!d) continue
      const dsl = linesToDsl(d.lines)
      check(`${ex.id} docs ${id}`, dsl, ['docs'])
      docs.push({
        title: caseTitle(d.view.ref),
        note:
          d.view.ref.kind === 'operation' || d.view.ref.kind === 'async-operation' ? d.view.ref.title : String(d.view.ref.subtitle ?? ''),
        dsl,
        source: (await protoSourceFor(format, inputAfter, d.view.ref)) ?? sourceOf(d.slice.doc, d.view.ref),
        ...(await (async () => {
          const st =
            (await fileStack(src, adapter, protoDocs.get(inputAfter) ?? d.slice.doc, d.view.ref)) ??
            (d.view.ref.kind === 'document'
              ? await documentStack(
                  src,
                  adapter,
                  protoDocs.get(inputAfter) ?? (protoDocs.set(inputAfter, await toDocument(inputAfter)), protoDocs.get(inputAfter)),
                  d.view.ref,
                )
              : undefined)
          return st ? { stack: st } : {}
        })()),
      })
    }
  } else {
    const res = await handle({ id: 1, type: 'load', input: (inputAfter = await ex.after()) })
    if (res.type !== 'loaded') throw new Error(`${ex.id}: ${res.type === 'error' ? res.message : res.type}`)
    format = res.format
    const adapter = await loadAdapter(format)
    const src = sessionSource(format, adapter, res.outlines)
    const outline = res.outlines.after!
    entries = outline.entries.size
    for (const id of [...outline.entries.keys()].slice(0, cap)) {
      const d = src && (await fixtureLines(src, 'after', src.outlines.after?.entries.get(id)))
      if (!d) continue
      const dsl = linesToDsl(d.lines)
      check(`${ex.id} docs ${id}`, dsl, ['docs'])
      docs.push({
        title: caseTitle(d.view.ref),
        note:
          d.view.ref.kind === 'operation' || d.view.ref.kind === 'async-operation' ? d.view.ref.title : String(d.view.ref.subtitle ?? ''),
        dsl,
        source: (await protoSourceFor(format, inputAfter, d.view.ref)) ?? sourceOf(d.slice.doc, d.view.ref),
        ...(await (async () => {
          const st =
            (await fileStack(src, adapter, protoDocs.get(inputAfter) ?? d.slice.doc, d.view.ref)) ??
            (d.view.ref.kind === 'document'
              ? await documentStack(
                  src,
                  adapter,
                  protoDocs.get(inputAfter) ?? (protoDocs.set(inputAfter, await toDocument(inputAfter)), protoDocs.get(inputAfter)),
                  d.view.ref,
                )
              : undefined)
          return st ? { stack: st } : {}
        })()),
      })
    }
  }
  const [slug, label] = FORMAT[format]
  const file = `${slug}-${ex.id}.json`
  fs.writeFileSync(
    new URL(file, outDir),
    JSON.stringify({ format: label, example: ex.id, label: ex.label, labels: ex.labels ?? null, entries, docs, changes }, null, 1) + '\n',
  )
  files++
  docsCases += docs.length
  changeCases += changes.length
  const changed = changes.filter((x) => !x.note.startsWith('unchanged')).length
  console.log(
    `${file.padEnd(34)} entries ${String(entries).padStart(3)}  docs ${String(docs.length).padStart(2)}  changes ${String(changes.length).padStart(2)}${changes.length ? ` (${changed} with changes)` : ''}`,
  )
}
console.log({ files, docsCases, changeCases, checkedLines, errors })
process.exit(errors ? 1 : 0)
