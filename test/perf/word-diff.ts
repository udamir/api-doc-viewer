// t33: the description word diff's cost (api-viewer-next#004): wordDiffHtml plus the outputs a comparison draws
// (inline, or before and after side by side), over (a) the replaced descriptions of the generated 6,000-operation
// comparison, (b) every description of that document paired with a seeded edited copy, (c) one 5.8 KB Markdown-rich
// pair, (d) T-11's pathological inputs. Inputs are #001's rendered HTML, rendered once before timing (the page caches
// it). One warm-up pass, median of 7; p99 per pair from a separate timed pass. Writes temp/perf/word-diff.json.
// usage: npx vpx test/perf/word-diff.ts
import fs from 'node:fs'
import path from 'node:path'
import { generateOpenApiPair } from '../../docs/.vitepress/examples/generate'
import { renderMarkdown } from '../../src/core/md-render'
import { wordDiffHtml } from '../../src/core/word-diff'
import { seeded } from '../helpers/word-diff'

const ROOT = path.resolve(import.meta.dirname, '../..')
type Pair = [before: string, after: string]

/** every string at a `description` key, by its JSON path */
function descriptions(doc: unknown): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (v: unknown, at: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${at}/${i}`))
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (k === 'description' && typeof x === 'string') out.set(at, x)
        else walk(x, `${at}/${k}`)
      }
  }
  walk(doc, '')
  return out
}

const { before, after } = generateOpenApiPair(6000)
const old = descriptions(before)
const now = descriptions(after)
/** (a) the pairs the comparison shows as replaced descriptions */
const changed: Pair[] = [...old].filter(([k, v]) => now.has(k) && now.get(k) !== v).map(([k, v]) => [v, now.get(k)!])
/** (b) every description against a seeded edit of itself: a word replaced, one added, one removed */
const rnd = seeded(33)
const edit = (s: string) => {
  const w = s.split(' ')
  const i = Math.floor(rnd() * w.length)
  const k = rnd()
  if (k < 0.4) w[i] = 'changed'
  else if (k < 0.7) w.splice(i, 0, 'newly', 'added')
  else if (w.length > 2) w.splice(i, 1)
  return w.join(' ')
}
const all: Pair[] = [...old.values()].map((d) => [d, edit(d)])
/** (c) a long Markdown-rich description, a few edits through it */
const para = (n: number, v: boolean) =>
  `Paragraph ${n} of the order guide: the \`Order\` is created **pending** and moves to *paid* once the [payment](https://docs.example.com/pay/${v ? 'v2' : 'v1'}) settles. ` +
  `A clerk ${v ? 'or a vet ' : ''}confirms the intake; see BLR-${100 + n} for the rules and the limits (${v ? 60 : 30} per minute).`
const rich = (v: boolean) =>
  [
    ...Array.from({ length: 12 }, (_, i) => para(i, v && i % 3 === 0)),
    `- first item\n- ${v ? 'second item, changed' : 'second item'}\n- third item`,
    '```\nGET /orders?status=pending\n' + (v ? 'GET /orders?status=paid&limit=20\n' : 'GET /orders?status=paid\n') + '```',
  ].join('\n\n')
const big: Pair = [rich(false), rich(true)]
/** (d) T-11: two unrelated 50 KB texts; a 20,000-item list with every 3rd item changed */
const r11 = seeded(11)
const words = (n: number, alphabet: string) =>
  Array.from({ length: n }, () => Array.from({ length: 3 + Math.floor(r11() * 6) }, () => alphabet[Math.floor(r11() * alphabet.length)]).join('')).join(' ')
const list = (f: (i: number) => string) => Array.from({ length: 20_000 }, (_, i) => `- ${f(i)}`).join('\n')
const unrelated: Pair = [words(8000, 'abcdefghijkl'), words(8000, 'mnopqrstuvwxyz')]
const longList: Pair = [list((i) => `item number ${i} stays`), list((i) => (i % 3 === 0 ? `item number ${i} changed` : `item number ${i} stays`))]

const html = (pairs: Pair[]): Pair[] => pairs.map(([a, b]) => [renderMarkdown(a), renderMarkdown(b)])
/** what a comparison draws: the diff and, unless it falls back, the inline text and both sides */
const draw = ([a, b]: Pair) => {
  const d = wordDiffHtml(a, b)
  if (!d.fallback) {
    d.html('inline')
    d.html('before')
    d.html('after')
  }
  return d.fallback
}
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1]!
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]!

interface Row {
  label: string
  pairs: number
  avgChars: number
  fallbacks: number
  totalMs: number
  meanUs: number
  p99Us: number
}
function run(label: string, raw: Pair[]): Row {
  const pairs = html(raw)
  const pass = () => {
    const t = performance.now()
    for (const p of pairs) draw(p)
    return performance.now() - t
  }
  pass()
  const ts = Array.from({ length: 7 }, pass)
  const each = pairs.map((p) => {
    const t = performance.now()
    draw(p)
    return (performance.now() - t) * 1000
  })
  const ms = median(ts)
  return {
    label,
    pairs: pairs.length,
    avgChars: Math.round(raw.reduce((s, [a, b]) => s + a.length + b.length, 0) / (2 * raw.length)),
    fallbacks: pairs.filter((p) => wordDiffHtml(p[0], p[1]).fallback).length,
    totalMs: +ms.toFixed(2),
    meanUs: +((ms * 1000) / pairs.length).toFixed(2),
    p99Us: +pct(each, 0.99).toFixed(1),
  }
}

const rows = [
  run('(a) replaced descriptions, 6,000 operations', changed),
  run('(b) every description, seeded edit', all),
  run('(c) 5.8 KB Markdown-rich pair', [big]),
  run('(d) two unrelated 50 KB texts', [unrelated]),
  run('(d) 20,000-item list, every 3rd changed', [longList]),
]
console.log('case'.padEnd(46), 'pairs'.padStart(6), 'chars'.padStart(6), 'fallb.'.padStart(7), 'total ms'.padStart(9), 'mean µs'.padStart(8), 'p99 µs'.padStart(9))
for (const r of rows)
  console.log(
    r.label.padEnd(46),
    String(r.pairs).padStart(6),
    String(r.avgChars).padStart(6),
    String(r.fallbacks).padStart(7),
    r.totalMs.toFixed(2).padStart(9),
    r.meanUs.toFixed(2).padStart(8),
    r.p99Us.toFixed(1).padStart(9),
  )
console.log(`\nnode ${process.version}`)
fs.mkdirSync(path.join(ROOT, 'temp/perf'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'temp/perf/word-diff.json'), JSON.stringify({ node: process.version, rows }, null, 1) + '\n')
