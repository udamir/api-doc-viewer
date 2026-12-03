// End-to-end fixtures: every specification document under test/e2e/specs/<family>/<version>/<name>/ (after/, optional
// before/, meta.json) goes through the real engine (worker handler: parse, convert, compare with api-smart-diff,
// slice, rows) and the line converter, into stories/fixtures/e2e/*.json. Nothing is hand-written: what the stories
// show is what the viewer would show. A document the engine cannot read is kept as an error case.
// usage: npx vpx test/fixtures/gen-e2e-fixtures.ts
import fs from 'node:fs'
import { stringify } from 'yaml'
import { DIFF_TYPES } from '../../src/core/diff-types'
import { hydrateSummary } from '../../src/core/diff-index'
import { get } from '../../src/core/pointer'
import type { ApiInput, EntryRef, EntrySummary, FormatAdapter, FormatId, Group } from '../../src/core/types'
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
// Protobuf payloads inside AsyncAPI documents are parsed while their lines are built: the full parser covers every import
await loadProtoParser(['import "google/protobuf/empty.proto";'])

/** entries per document (e2e documents are small kitchen sinks, so this is a guard, not a sample) */
const CAP = 60
const FORMAT: Record<FormatId, [string, string]> = {
  openapi: ['openapi', 'OpenAPI'],
  asyncapi: ['asyncapi', 'AsyncAPI'],
  graphapi: ['graphql', 'GraphQL'],
  protoapi: ['protobuf', 'Protobuf'],
  jsonschema: ['json-schema', 'JSON Schema'],
}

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
/** a side of a spec folder: one document (.yaml / .json / .graphql) or several .proto files */
function inputOf(dir: URL): ApiInput | undefined {
  if (!fs.existsSync(dir)) return undefined
  const files = fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith('.'))
    .sort()
  if (!files.length) return undefined
  const read = (f: string) => fs.readFileSync(new URL(f, dir), 'utf8')
  if (files.every((f) => f.endsWith('.proto'))) return { proto: Object.fromEntries(files.map((f) => [f, read(f)])) }
  // the document, and the files it references ($ref to a .proto schema or a .md description) beside it
  const f = files.find((x) => /\.(ya?ml|json|graphql|gql)$/.test(x)) ?? files[0]!
  if (/\.(graphql|gql)$/.test(f)) return { graphql: read(f) }
  const rest = files.filter((x) => x !== f && /\.(proto|md|markdown)$/.test(x))
  return { text: read(f), name: f, ...(rest.length ? { files: Object.fromEntries(rest.map((x) => [x, read(x)])) } : {}) }
}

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

const specs = new URL('../e2e/specs/', import.meta.url)
const outDir = new URL('../../stories/fixtures/e2e/', import.meta.url)
// --family <name>: rebuild only that family's fixtures (agents run in parallel); default: all
const only = process.argv.includes('--family') ? process.argv[process.argv.indexOf('--family') + 1] : undefined
fs.mkdirSync(outDir, { recursive: true })
for (const f of fs.readdirSync(outDir)) if (!only || f.startsWith(only + '-')) fs.rmSync(new URL(f, outDir))
let files = 0,
  docsCases = 0,
  changeCases = 0,
  failed = 0

const dirs = (u: URL) =>
  fs.existsSync(u)
    ? fs
        .readdirSync(u, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : []
for (const family of dirs(specs).filter((f) => !only || f === only))
  for (const version of dirs(new URL(family + '/', specs)))
    for (const name of dirs(new URL(`${family}/${version}/`, specs))) {
      const dir = new URL(`${family}/${version}/${name}/`, specs)
      const meta = fs.existsSync(new URL('meta.json', dir)) ? JSON.parse(fs.readFileSync(new URL('meta.json', dir), 'utf8')) : {}
      const before = inputOf(new URL('before/', dir))
      const after = inputOf(new URL('after/', dir))
      let protoDoc: unknown
      const out: any = {
        family,
        version,
        name,
        title: meta.title ?? name,
        notes: meta.notes ?? '',
        covers: meta.covers ?? [],
        labels: meta.labels ?? null,
        entries: 0,
        docs: [] as Case[],
        changes: [] as Case[],
      }
      try {
        if (!after) throw new Error('no after/ document')
        let format: FormatId
        let src: EntrySource | undefined
        if (before) {
          const res = await handle({ id: 1, type: 'compare', before, after })
          if (res.type !== 'compared') throw new Error(res.type === 'error' ? res.message : res.type)
          format = res.format
          const adapter = await loadAdapter(format)
          const summary = hydrateSummary(res.summary)
          src = sessionSource(format, adapter, res.outlines, summary)
          const merged = res.outlines.merged!
          out.entries = merged.entries.size
          for (const e of [...merged.entries.values()].slice(0, CAP)) {
            const status = summary.entries.get(e.id)
            const m = await fixtureLines(src, 'merged', e)
            if (!m) continue
            const lines = m.lines
            const dsl = linesToDsl(lines)
            check(`${family}/${version}/${name} changes ${e.id}`, dsl, ['side-by-side', 'inline'])
            const groups = m.slice.diff?.groups ?? []
            const source = groups.length
              ? groups.map((g) => `${g.type} · ${g.description}${g.count > 1 ? ` (×${g.count})` : ''}`).join('\n')
              : 'no changes'
            out.changes.push({
              title: caseTitle(e),
              note: [e.kind === 'operation' || e.kind === 'async-operation' ? e.title : '', countsText(status)].filter(Boolean).join(' · '),
              dsl,
              source,
            })
          }
        } else {
          const res = await handle({ id: 1, type: 'load', input: after })
          if (res.type !== 'loaded') throw new Error(res.type === 'error' ? res.message : res.type)
          format = res.format
        }
        const adapter = await loadAdapter(format)
        const res2 = before ? undefined : await handle({ id: 1, type: 'load', input: after })
        const outline = res2 && res2.type === 'loaded' ? res2.outlines.after! : undefined
        // the documentation reads the session's after document (the comparison's, or the one just loaded)
        if (res2 && res2.type === 'loaded') src = sessionSource(format, adapter, res2.outlines)
        const ids = outline ? [...outline.entries.keys()] : undefined
        if (outline) out.entries = outline.entries.size
        // documentation of the after document (compare keeps it as "after"; load as "after" too)
        const afterIds = ids ?? [
          ...(await (async () => {
            const r = await handle({ id: 1, type: 'load', input: after })
            return r.type === 'loaded' ? r.outlines.after!.entries.keys() : []
          })()),
        ]
        for (const id of afterIds.slice(0, CAP)) {
          const d = src && (await fixtureLines(src, 'after', src.outlines.after?.entries.get(id)))
          if (!d) continue
          const dsl = linesToDsl(d.lines)
          check(`${family}/${version}/${name} docs ${id}`, dsl, ['docs'])
          // a Protobuf or GraphQL entry's source is its .proto / SDL declaration, not the protoapi / graphapi document
          const protoText =
            format === 'protoapi' && 'proto' in after
              ? protoSource(after.proto, (protoDoc ??= await toDocument(after)), d.view.ref)
              : format === 'graphapi' && 'graphql' in after
                ? graphqlSource(after.graphql, d.view.ref)
                : undefined
          out.docs.push({
            title: caseTitle(d.view.ref),
            note:
              d.view.ref.kind === 'operation' || d.view.ref.kind === 'async-operation'
                ? d.view.ref.title
                : String(d.view.ref.subtitle ?? ''),
            dsl,
            source: protoText ?? sourceOf(d.slice.doc, d.view.ref),
            ...(await (async () => {
              const st =
                (await fileStack(src!, adapter, protoDoc ?? d.slice.doc, d.view.ref)) ??
                (d.view.ref.kind === 'document'
                  ? await documentStack(src!, adapter, (protoDoc ??= await toDocument(after)), d.view.ref)
                  : undefined)
              return st ? { stack: st } : {}
            })()),
          })
        }
        out.format = FORMAT[format][1]
      } catch (e) {
        out.error = String((e as Error).message ?? e)
        failed++
      }
      fs.writeFileSync(new URL(`${family}-${version}-${name}.json`, outDir), JSON.stringify(out, null, 1) + '\n')
      files++
      docsCases += out.docs.length
      changeCases += out.changes.length
      console.log(
        `${(family + '/' + version + '/' + name).padEnd(46)} ${out.error ? 'ERROR ' + out.error.slice(0, 90) : `entries ${String(out.entries).padStart(3)}  docs ${String(out.docs.length).padStart(2)}  changes ${String(out.changes.length).padStart(2)}`}`,
      )
    }
console.log({ files, docsCases, changeCases, checkedLines, errors, unsupportedOrFailed: failed })
process.exit(errors ? 1 : 0)
