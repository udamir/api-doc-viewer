// File sets in the worker's handler (src/worker/workspace.ts, store.ts): a folder of 200 files (20 OpenAPI roots, 180
// fragments of shared schemas, about 10 MB) loaded cold, loaded again with the same contents, loaded with 20 fragments
// changed, and two versions compared (20 fragments changed) cold and again. The reuse by content id is what the
// second loads measure: no parse, no bundle and no diff for what did not change.
// usage: npx vpx test/perf/file-sets.ts [repeat]
import { createSession } from '../../src/session/session'
import type { SetFile } from '../../src/core/sets'
import { store } from '../../src/worker/store'

const repeat = Number(process.argv[2] ?? 3)
const ROOTS = 20
const PER_ROOT = 9
const SCHEMAS = 40

/** a fragment of shared schemas: `SCHEMAS` objects of a dozen properties (`v` changes every description) */
function fragment(i: number, v: number): string {
  const lines = ['components:', '  schemas:']
  for (let s = 0; s < SCHEMAS; s++) {
    lines.push(`    S${i}_${s}:`, '      type: object', `      description: Schema ${s} of fragment ${i}, version ${v}`, '      required: [id, name]', '      properties:')
    for (let p = 0; p < 12; p++)
      lines.push(`        p${p}: { type: ${p % 3 ? 'string' : 'integer'}, description: 'Property ${p} of schema ${s}, a sentence long enough to weigh' }`)
  }
  return lines.join('\n') + '\n'
}

/** a root: one path per fragment it uses, each returning a schema of that fragment */
function root(r: number): string {
  const lines = ['openapi: 3.1.0', `info: { title: API ${r}, version: '1' }`, 'paths:']
  for (let k = 0; k < PER_ROOT; k++) {
    const f = r * PER_ROOT + k
    lines.push(
      `  /r${r}/f${k}:`,
      '    get:',
      '      responses:',
      "        '200':",
      '          description: ok',
      '          content:',
      '            application/json:',
      `              schema: { $ref: '../fragments/f${f}.yaml#/components/schemas/S${f}_0' }`,
    )
  }
  return lines.join('\n') + '\n'
}

/** the folder at a version: fragments listed in `changed` have version 2 */
function set(changed: ReadonlySet<number> = new Set()): SetFile[] {
  const files: SetFile[] = []
  for (let r = 0; r < ROOTS; r++) files.push({ path: `specs/roots/api${r}.yaml`, text: root(r), content: `root-${r}` })
  for (let f = 0; f < ROOTS * PER_ROOT; f++) {
    const v = changed.has(f) ? 2 : 1
    files.push({ path: `specs/fragments/f${f}.yaml`, text: fragment(f, v), content: `frag-${f}-v${v}` })
  }
  return files
}

const changed = new Set(Array.from({ length: 20 }, (_, i) => i * 9))
const base = set()
const next = set(changed)
const chars = base.reduce((n, f) => n + f.text!.length, 0)
console.log(`file set: ${base.length} files, ${(chars / 1e6).toFixed(1)} M characters; 20 fragments changed in the next version`)

const time = async (fn: () => Promise<unknown>) => {
  const t0 = performance.now()
  await fn()
  return performance.now() - t0
}
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!

const rows: Record<string, number[]> = { cold: [], same: [], changed20: [], compareCold: [], compareAgain: [] }
for (let i = 0; i < repeat; i++) {
  store.clear()
  const s = createSession(undefined, { worker: false })
  rows.cold!.push(await time(() => s.load({ set: { files: base, root: 'specs' } })))
  rows.same!.push(await time(() => s.load({ set: { files: base, root: 'specs' } })))
  rows.changed20!.push(await time(() => s.load({ set: { files: next, root: 'specs' } })))
  s.destroy()
  store.clear()
  const c = createSession(undefined, { worker: false })
  rows.compareCold!.push(await time(() => c.load({ before: { files: base, root: 'specs' }, after: { files: next, root: 'specs' } })))
  rows.compareAgain!.push(await time(() => c.load({ before: { files: base, root: 'specs' }, after: { files: next, root: 'specs' } })))
  c.destroy()
}
const m = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, med(v)]))
for (const [k, v] of Object.entries(m)) console.log(`${k.padEnd(14)} ${v.toFixed(0).padStart(6)} ms`)
console.log(`second load, same contents: ${(m.cold! / m.same!).toFixed(1)}x faster than the first`)
console.log(`second load, 20 contents changed: ${(m.cold! / m.changed20!).toFixed(1)}x faster than the first`)
console.log(`comparison again: ${(m.compareCold! / m.compareAgain!).toFixed(1)}x faster than the first`)
