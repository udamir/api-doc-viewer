// Description Markdown, old against new (design.md T-32): the 0.3.5 converter (taken from git at run time into
// temp/bench/) against renderMarkdown on marked with 0 rules, with 5 rules and schema links, and a second pass through
// the page's cache (createDescriptions). Corpus A: every description of the huge-op-100k example; corpus B: the same
// count of seeded Markdown-rich descriptions (tickets, code spans naming schemas, links, emphasis, lists, fences).
// One warm-up pass, median of 7, in one process; p99 per description from a separate timed pass.
// usage: npx vpx test/perf/markdown.ts
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { generateHugeOperationPair } from '../../docs/.vitepress/examples/generate-huge'
import { compileLinkRules } from '../../src/core/link-rules'
import { renderMarkdown } from '../../src/core/md-render'
import { schemaIndex } from '../../src/core/schema-index'
import type { EntryRef } from '../../src/core/types'
import { createDescriptions } from '../../src/dom/descriptions'
import type { Session } from '../../src/session/session'

const ROOT = path.resolve(import.meta.dirname, '../..')
const BASELINE = '156739b'
// the 0.3.5 converter, as it was (its own imports are next to it in git)
const dir = path.join(ROOT, 'temp/bench/markdown-0.3.5')
fs.mkdirSync(dir, { recursive: true })
const old = path.join(dir, 'markdown.ts')
fs.writeFileSync(old, execSync(`git show ${BASELINE}:src/core/markdown.ts`, { cwd: ROOT, encoding: 'utf8' }))
const { markdownToHtml } = (await import(old)) as { markdownToHtml(s: string): string }

// ------------------------------------------------------------------------------------------------ corpora
function corpusA(): string[] {
  const { before } = generateHugeOperationPair({ breadth: 300, depth: 5, fanout: 12 })
  const out: string[] = []
  const walk = (v: unknown) => {
    if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (k === 'description' && typeof x === 'string') out.push(x)
        else walk(x)
      }
  }
  walk(before)
  return out
}
const NAMES = Array.from(
  { length: 300 },
  (_, i) => ['Pet', 'Order', 'Money', 'Address', 'Audit', 'Entity', 'Item', 'Customer', 'Invoice', 'Shipment'][i % 10]! + (i >= 10 ? i : ''),
)
function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** the PoC's seeded corpus (temp/poc-custom-markdown/corpus.mjs) */
function corpusB(n: number): string[] {
  const r = rng(7)
  const pick = <T>(a: readonly T[]) => a[Math.floor(r() * a.length)]!
  const words = 'the entity is returned when request was accepted by service and value must be set before update otherwise conflict occurs for each customer order'.split(' ')
  const sent = (k: number) => Array.from({ length: k }, () => pick(words)).join(' ')
  const doc = () => {
    let s = sent(6 + Math.floor(r() * 10))
    if (r() < 0.3) s += ` See ${pick(['BLR', 'ABC', 'PAY', 'CORE'])}-${1 + Math.floor(r() * 9999)} for details.`
    if (r() < 0.25) s += ' Returns `' + pick(NAMES) + '`.'
    if (r() < 0.15) s += ' Not `' + pick(['foo', 'bar', 'string', 'Unknown1']) + '`.'
    if (r() < 0.1) s += ` Read [the guide](https://docs.example.com/g/${Math.floor(r() * 99)}) or https://example.com/issue/BLR-${Math.floor(r() * 99)}.`
    if (r() < 0.3) s += ` **${pick(words)}** and *${pick(words)}* and __${pick(words)} BLR-${Math.floor(r() * 99)}__.`
    if (r() < 0.1) s += '\n\n- ' + sent(5) + ' `' + pick(NAMES) + '`\n- ' + sent(4) + ' PAY-' + Math.floor(r() * 999)
    if (r() < 0.05) s += '\n\n```json\n{"id": "BLR-1", "pet": "Pet"}\n```\n'
    return s
  }
  return Array.from({ length: n }, doc)
}

// ------------------------------------------------------------------------------------------------ configurations
const RULES = [
  { pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', href: 'https://yt.example.com/issue/$0' },
  { pattern: '\\B#(\\d+)\\b', href: 'https://git.example.com/pull/$1' },
  { pattern: '\\bRFC ?(\\d{3,4})\\b', href: 'https://www.rfc-editor.org/rfc/rfc$1' },
  { pattern: '\\bCVE-\\d{4}-\\d{4,7}\\b', href: 'https://nvd.nist.gov/vuln/detail/$0' },
  { pattern: '\\bADR-(\\d+)\\b', href: 'https://wiki.example.com/adr/$1', title: 'ADR $1' },
]
const entries: EntryRef[] = NAMES.map((n) => ({ id: `schema ${n}`, kind: 'schema', title: n, pointer: `/components/schemas/${n}` }))
const index = schemaIndex(undefined, entries)
const compiled = compileLinkRules(RULES)
const fiveRules = (d: string) => renderMarkdown(d, { rules: compiled, resolve: (t, from) => index.resolve(t, from, undefined) })

/** the page's cache over a session that never changes (one generation): a second pass reads the cache */
const session = {
  info: { generation: 1 },
  outline: () => ({ entries: new Map(entries.map((e) => [e.id, e])) }),
  on: () => () => {},
} as unknown as Session
const descriptions = createDescriptions(session, () => 'after', () => {})
descriptions.setLinks({ rules: RULES })
const cached = descriptions.forFile(undefined)

const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]!

interface Row {
  label: string
  totalMs: number
  meanUs: number
  p99Us: number
}
function run(docs: string[], label: string, fn: (d: string) => string): Row {
  const pass = () => {
    const t = performance.now()
    for (const d of docs) fn(d)
    return performance.now() - t
  }
  pass()
  const ts = Array.from({ length: 7 }, pass)
  const each = docs.map((d) => {
    const t = performance.now()
    fn(d)
    return (performance.now() - t) * 1000
  })
  const ms = median(ts)
  return { label, totalMs: ms, meanUs: (ms * 1000) / docs.length, p99Us: pct(each, 0.99) }
}

const A = corpusA()
const B = corpusB(A.length)
for (const [name, docs] of [
  ['A: huge-op-100k', A],
  ['B: seeded, Markdown-rich', B],
] as const) {
  const rows = [
    run(docs, '0.3.5 converter', markdownToHtml),
    run(docs, 'marked, 0 rules, no schema links', (d) => renderMarkdown(d)),
    run(docs, 'marked, 5 rules + schema links', fiveRules),
  ]
  // the cache filled by the first call, then read: one pass over (at most) 8,000 descriptions, under the cache's
  // 10,000 entries (a corpus with more distinct texts than that refills it)
  const some = docs.slice(0, 8000)
  for (const d of some) cached(d)
  const t = performance.now()
  for (const d of some) cached(d)
  const second = performance.now() - t
  const base = rows[0]!.totalMs
  console.log(`\n== ${name}: ${docs.length} descriptions, avg ${(docs.reduce((s, d) => s + d.length, 0) / docs.length).toFixed(0)} chars`)
  console.log('config'.padEnd(36), 'total ms'.padStart(9), 'mean µs'.padStart(8), 'p99 µs'.padStart(8), '× 0.3.5'.padStart(8))
  for (const r of rows)
    console.log(r.label.padEnd(36), r.totalMs.toFixed(1).padStart(9), r.meanUs.toFixed(2).padStart(8), r.p99Us.toFixed(1).padStart(8), (r.totalMs / base).toFixed(2).padStart(8))
  console.log(`cached second pass (${some.length})`.padEnd(36), second.toFixed(1).padStart(9))
}
console.log(`\nnode ${process.version}`)
