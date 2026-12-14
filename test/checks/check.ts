/**
 * Headless check of the core pipeline for every example (docs/.vitepress/examples), through the same request handler
 * the worker runs: conversion, api-smart-diff, diff index, outlines, per-entry slices, entry views and row models.
 * Run: pnpm check
 */
import { DIFF_TYPES, total } from '../../src/core/diff-types'
import { hydrateEntryDiff, hydrateSummary, mergeEntryDiff } from '../../src/core/diff-index'
import { get } from '../../src/core/pointer'
import { graft, hasStubMember, isStub } from '../../src/core/slice'
import type { DiffMarks } from '../../src/core/types'
import { RowModel } from '../../src/core/rows'
import { loadAdapter } from '../../src/formats/registry'
import { handle } from '../../src/worker/handle'
import { EXAMPLES, type Example } from '../../docs/.vitepress/examples/examples'
import { DOCS_LINKS } from '../../docs/.vitepress/examples/links-example'

/** the viewer's stub handling, headless: reveal a pointer, loading stubbed parts through the worker handler */
async function revealWithStubs(
  model: RowModel,
  doc: any,
  diff: DiffMarks | undefined,
  key: 'merged' | 'after',
  ptr: string,
): Promise<number> {
  let i = model.revealPointer(ptr)
  for (let guard = 0; guard < 32 && i >= 0; guard++) {
    const r = model.rows[i]!
    if (!r.stub || r.ptr === ptr || r.dataPtr === ptr) break
    const res = await handle({ id: 3, type: 'subtree', doc: key, pointers: [r.stub] })
    if (res.type !== 'slice') return -1
    const sub_roots = res.roots
    graft(doc, res.doc)
    if (diff && res.diff) mergeEntryDiff(diff, res.diff, sub_roots, (p) => isStub(get(doc, p)))
    model.reloadResolved(
      sub_roots,
      (p) => {
        const v = get(doc, p)
        return v !== undefined && !isStub(v) && !hasStubMember(v)
      },
      r.id,
    )
    i = model.revealPointer(ptr)
  }
  return i
}

let failures = 0
const fail = (msg: string) => {
  failures++
  console.log(`  ✗ ${msg}`)
}

/** the files of the docs-links workspace, each checked as one document (design.md T-35) */
const LINK_FILES: Example[] = DOCS_LINKS.after().map((f, i) => ({
  id: `docs-links/${f.path}`,
  label: f.path!,
  group: 'Several files',
  before: () => DOCS_LINKS.before()[i]!.source!,
  after: () => f.source!,
}))

for (const ex of [...EXAMPLES, ...LINK_FILES]) {
  const t0 = performance.now()
  const res = ex.before
    ? await handle({ id: 1, type: 'compare', before: await ex.before(), after: await ex.after() })
    : await handle({ id: 1, type: 'load', input: await ex.after() })
  if (res.type !== 'compared' && res.type !== 'loaded') {
    fail(`${ex.id}: ${res.type === 'error' ? `${res.kind} ${res.message}` : 'unexpected'}`)
    continue
  }
  const t1 = performance.now()
  const adapter = await loadAdapter(res.format)
  const key = res.type === 'compared' ? 'merged' : 'after'
  const outline = res.outlines[key]!
  const index = res.type === 'compared' ? hydrateSummary(res.summary) : undefined
  let rows = 0
  let maxRows = 0
  let stops = 0
  let buildMs = 0
  let sliceMs = 0
  let sliceBytes = 0
  let unreachable = 0
  const ids = [...outline.entries.keys()]
  const sample = ids.length > 400 ? ids.filter((_, i) => i % Math.ceil(ids.length / 400) === 0) : ids
  for (const id of sample) {
    const s0 = performance.now()
    const sl = await handle({ id: 2, type: 'slice', doc: key, entry: id })
    sliceMs += performance.now() - s0
    if (sl.type !== 'slice') {
      fail(`${ex.id}: slice ${id}: ${sl.type === 'error' ? sl.message : sl.type}`)
      continue
    }
    sliceBytes += JSON.stringify(sl).length
    const diff = sl.diff ? hydrateEntryDiff(sl.diff) : undefined
    const view = adapter.entry(sl.doc, id)
    if (!view) {
      fail(`${ex.id}: no view for ${id} from its slice`)
      continue
    }
    const b0 = performance.now()
    const model = new RowModel(view, sl.doc, adapter.dialect, {
      diff,
      filters: new Set(DIFF_TYPES),
      hideUnchanged: true,
      detailed: true,
      expanded: new Map(),
      revealed: new Set(),
    })
    buildMs += performance.now() - b0
    rows += model.rows.length
    maxRows = Math.max(maxRows, model.rows.length)
    stops += model.changeRows.length
    // every change of the entry is reachable as a row of the sliced document
    let expanded: RowModel | undefined
    const holds = (r: RowModel['rows'][number], ptr: string) =>
      r.ptr === ptr || r.dataPtr === ptr || ptr.startsWith(`${r.dataPtr ?? r.ptr}/`) || ptr.startsWith(`${r.ptr}/`)
    for (const g of diff?.groups ?? []) {
      for (const ptr of g.pointers.slice(0, 3)) {
        const i = await revealWithStubs(model, sl.doc, diff, key, ptr)
        const r = model.rows[i]
        // reachable: the row of the pointer, or of the closest ancestor that holds it (a primitive keyword)
        let ok = !(i < 0 || !r || (!holds(r, ptr) && r.kind !== 'section')) && !(r!.stub && r!.ptr !== ptr && r!.dataPtr !== ptr)
        // a change of a root member shared by every entry (global security, servers, info): drawn on the entry's own
        // Access / Server lines and on the document entry, not as a row under the entry
        if (
          !ok &&
          /^\/(security|servers|info|externalDocs|tags|defaultContentType|id|openapi|asyncapi|description|queryTypeName|mutationTypeName|subscriptionTypeName|directives|files)(\/|$)/.test(
            ptr,
          )
        )
          ok = true
        if (!ok && /^\/components\/securitySchemes(\/|$)/.test(ptr)) ok = true
        // a change inside a type the entry refers to: its pointer is the type's, reached by expanding the reference
        if (!ok) {
          expanded ??= (() => {
            const state = {
              diff,
              filters: new Set(DIFF_TYPES),
              hideUnchanged: false,
              detailed: true,
              expanded: new Map<string, boolean>(),
              revealed: new Set<string>(),
              expandDepth: 8,
            }
            const m = new RowModel(view, sl.doc, adapter.dialect, state)
            for (let pass = 0; pass < 4; pass++) {
              const rep = m.rows.filter((x) => x.kind === 'node' && x.repeat && x.expandable && !x.expanded && !x.stub)
              if (!rep.length || m.rows.length > 4_000) break
              for (const x of rep) state.expanded.set(x.id, true)
              m.setState({})
            }
            return m
          })()
          ok = expanded.rows.some(
            (x) => x.kind !== 'section' && x.ptr !== view.ref.pointer && (holds(x, ptr) || (x.dataPtr ?? x.ptr).startsWith(ptr + '/')),
          )
        }
        if (!ok) {
          unreachable++
          if (process.env.VERBOSE) console.log('    unreachable', id, ptr, g.description)
        }
      }
    }
    if (diff && (index?.entries.get(id)?.changes.length ?? 0) && !diff.groups.length) unreachable++
    // expand all terminates (cycles cut) and stays under the row budget
    if (sample.length < 200) {
      const all = new RowModel(view, sl.doc, adapter.dialect, {
        diff,
        filters: new Set(DIFF_TYPES),
        hideUnchanged: false,
        detailed: true,
        expanded: new Map(),
        revealed: new Set(),
        expandDepth: 16,
      })
      if (all.truncated) {
        if (ex.id.startsWith('cyclic')) fail(`${ex.id}: expand-all of ${id} hit the row budget (cycles not bounded)`)
        else console.log(`  · ${id}: expand-all truncated at ${all.rows.length} rows`)
      }
      maxRows = Math.max(maxRows, all.rows.length)
    }
  }
  const n = sample.length
  console.log(
    `✓ ${ex.id.padEnd(14)} ${res.format.padEnd(10)} entries ${String(outline.entries.size).padStart(5)} (checked ${n})  rows/entry ${(rows / n).toFixed(0).padStart(4)} (max ${maxRows})  build ${(buildMs / n).toFixed(2)} ms/entry  slice ${(sliceMs / n).toFixed(2)} ms, ${(sliceBytes / n / 1024).toFixed(1)} KB/entry  pipeline ${(t1 - t0).toFixed(0)} ms`,
  )
  if (index) {
    const s = index.stats
    const changed = [...index.entries.values()].filter((x) => x.status !== 'unchanged')
    console.log(
      `  diffs ${s.diffs}, marks ${s.marks}, unresolved ${s.unresolved}, compare ${s.compareMs.toFixed(0)} ms, index ${s.indexMs.toFixed(0)} ms; changed entries ${changed.length} (${['added', 'removed', 'renamed', 'changed'].map((st) => `${st} ${changed.filter((x) => x.status === st).length}`).join(', ')}); stops ${stops}; totals ${index.totals.join('/')} (deduped ${index.totalsDeduped.join('/')}); transfer ${(JSON.stringify(res).length / 1e6).toFixed(2)} MB`,
    )
    if (s.unresolved) fail(`${ex.id}: ${s.unresolved} diff path(s) not translated to the merged document`)
    if (unreachable) fail(`${ex.id}: ${unreachable} change(s) not reachable as rows`)
    if (!total(index.totals)) fail(`${ex.id}: no diffs`)
  } else
    console.log(
      `  transfer ${(JSON.stringify({ ...res, outlines: { after: { ...outline, entries: [...outline.entries] } } }).length / 1e6).toFixed(2)} MB`,
    )
}
// T-39
// ---- the Links tab's request (src/worker/usage-request.ts), every entry of every example -----------------------------
// uses: the schemas an operation reaches; usedBy: the entries that use a schema; none: the rest (D-11)
const USES = new Set(['operation', 'webhook', 'async-operation', 'graphql-field', 'rpc'])
const USED_BY = new Set(['schema', 'type', 'message', 'messages', 'enums', 'extensions'])
for (const ex of EXAMPLES) {
  const res = ex.before
    ? await handle({ id: 1, type: 'compare', before: await ex.before(), after: await ex.after() })
    : await handle({ id: 1, type: 'load', input: await ex.after() })
  if (res.type !== 'compared' && res.type !== 'loaded') continue
  const doc = res.type === 'compared' ? 'merged' : 'after'
  const outline = res.outlines[doc]
  if (!outline) continue
  const t0 = performance.now()
  const seen = { uses: 0, usedBy: 0, none: 0, items: 0 }
  let bad = 0
  for (const e of outline.entries.values()) {
    const r = await handle({ id: 2, type: 'usage', doc, entry: e.id })
    if (r.type !== 'usage') {
      if (bad++ < 3) fail(`${ex.id}: usage of ${e.id}: ${r.type === 'error' ? r.message : r.type}`)
      continue
    }
    const want = USES.has(e.kind) ? 'uses' : USED_BY.has(e.kind) ? 'usedBy' : 'none'
    // the sections of each kind (R-11): an operation `uses`, a schema `uses` + `usedInOperations` + `usedInSchemas`
    const links = r.sections.map((x) => x.link).join()
    const wantLinks = { uses: 'uses', usedBy: 'uses,usedInOperations,usedInSchemas', none: '' }[want]
    if (links !== wantLinks) {
      if (bad++ < 3) fail(`${ex.id}: usage of ${e.id} (${e.kind}) has sections [${links}], expected [${wantLinks}]`)
      continue
    }
    const items = r.sections.flatMap((x) => x.items)
    if (items.some((i) => !outline.entries.has(i.entry))) {
      if (bad++ < 3) fail(`${ex.id}: usage of ${e.id} lists an entry the outline does not have`)
    }
    if (res.type === 'loaded' && items.some((i) => i.change)) fail(`${ex.id}: usage of ${e.id} marks a change without a comparison`)
    seen[want]++
    seen.items += items.length
  }
  console.log(
    `  usage ${ex.id.padEnd(14)} uses ${String(seen.uses).padStart(5)}  usedBy ${String(seen.usedBy).padStart(5)}  none ${String(seen.none).padStart(5)}  items ${String(seen.items).padStart(6)}  ${(performance.now() - t0).toFixed(0)} ms`,
  )
}

console.log(failures ? `\n${failures} failure(s)` : '\nall checks passed')
process.exit(failures ? 1 : 0)
