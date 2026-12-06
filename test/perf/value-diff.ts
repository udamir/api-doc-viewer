// The example value diff within its budgets: one comparison on large values (time per pair, median of 7 runs, in a
// fresh process), and a batch through the worker's handler (the longest task between two yields).
// usage: npx vpx test/perf/value-diff.ts
import { diffValueTexts } from '../../src/core/value-diff'
import { handleValueDiff } from '../../src/worker/value-diffs'

const users = (n: number, edit = false) =>
  Array.from({ length: n }, (_, i) => ({
    id: 1000 + i,
    name: `User ${i}`,
    email: `user${i}@example.com`,
    role: i % 5 === 0 ? 'admin' : 'member',
    quota: { used: i * 7, limit: edit && i % 97 === 0 ? 2000 : 1000 },
    tags: ['a', 'b', edit && i % 50 === 0 ? 'c' : 'd'],
  }))
const text = (v: unknown) => JSON.stringify(v)
const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1]!
const cases: [string, string, string][] = [
  ['500 users, 1 edit in 10 (80 KB)', text(users(500)), text(users(500, true))],
  ['1,000 users, 1 edit in 10 (165 KB)', text(users(1000)), text(users(1000, true))],
  ['1,500 users, reordered (250 KB)', text(users(1500)), text(users(1500).reverse())],
  ['5,000 strings, one inserted at the front', text(Array.from({ length: 5000 }, (_, i) => `v${i}`)), text(['new', ...Array.from({ length: 5000 }, (_, i) => `v${i}`)])],
  ['2,000-line YAML text, 20 lines edited', Array.from({ length: 2000 }, (_, i) => `key${i}: value ${i}`).join('\n'), Array.from({ length: 2000 }, (_, i) => `key${i}: value ${i % 100 === 0 ? 'edited' : i}`).join('\n')],
  ['300 KB (over the budget: skipped)', text(users(2000)), text(users(2000, true))],
]
for (const [name, b, a] of cases) {
  const ms: number[] = []
  let kind = ''
  for (let r = 0; r < 7; r++) {
    const t = performance.now()
    const d = diffValueTexts({ before: b, after: a })
    ms.push(performance.now() - t)
    kind = d.kind === 'diff' ? `${d.rows.length} rows, ${d.changes.length} changes${d.approximate ? ', approximate' : ''}` : d.kind === 'skip' ? `skip: ${d.reason}` : d.kind
  }
  console.log(`${name.padEnd(42)} ${median(ms).toFixed(1).padStart(7)} ms  (${kind})`)
}
// a batch of 20 large pairs through the worker's handler: it yields to the queue between pairs past 40 ms
let last = performance.now()
let longest = 0
const tick = setInterval(() => {
  const now = performance.now()
  longest = Math.max(longest, now - last)
  last = now
}, 1)
const pairs = Array.from({ length: 20 }, (_, i) => ({ before: text(users(600 + i)), after: text(users(600 + i, true)) }))
const t = performance.now()
await handleValueDiff({ id: 1, type: 'valueDiff', pairs })
clearInterval(tick)
console.log(`worker batch: 20 pairs of ~100 KB in ${(performance.now() - t).toFixed(0)} ms; longest task between yields ${longest.toFixed(0)} ms`)
