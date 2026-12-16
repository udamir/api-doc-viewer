// t35: the word diff's fallback threshold re-checked on real documents (api-viewer-next#004, D-05). Every replaced
// description pair the viewer draws for the e2e specs (`stories/fixtures/e2e`, made from `test/e2e/specs`) and the
// example corpus (`stories/fixtures/real`, made from `docs/.vitepress/examples`), through #001's renderer and the
// word diff: a similarity histogram, the fallbacks, every pair near the threshold with both texts. Writes
// `temp/word-diff-threshold.json`; exits 1 when an output is not well formed.
// usage: npx vpx test/checks/word-diff-threshold.ts
import fs from 'node:fs'
import { parseLines } from '../helpers/dsl'
import { renderMarkdown } from '../../src/core/md-render'
import { WORD_DIFF_THRESHOLD, wordDiffHtml } from '../../src/core/word-diff'

const root = new URL('../../', import.meta.url)
const dirs = ['stories/fixtures/e2e/', 'stories/fixtures/real/']

/** every `dsl` string anywhere in a fixture */
const dsls = (v: unknown, out: string[] = []): string[] => {
  if (Array.isArray(v)) for (const x of v) dsls(x, out)
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      if (k === 'dsl' && typeof x === 'string') out.push(x)
      else dsls(x, out)
    }
  return out
}

interface Pair {
  file: string
  before: string
  after: string
  similarity: number
  fallback: boolean
}
const pairs: Pair[] = []
const seen = new Set<string>()
let bad = 0
for (const d of dirs) {
  const dir = new URL(d, root)
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))
    for (const src of dsls(j)) {
      for (const l of parseLines(src)) {
        const rem = l.tokens.filter((t) => t.kind === 'description' && t.mark === 'remove')
        const add = l.tokens.filter((t) => t.kind === 'description' && t.mark === 'add')
        for (let k = 0; k < Math.min(rem.length, add.length); k++) {
          const [before, after] = [rem[k]!.text, add[k]!.text]
          const key = f + '\u0000' + before + '\u0000' + after
          if (seen.has(key)) continue
          seen.add(key)
          const w = wordDiffHtml(renderMarkdown(before), renderMarkdown(after))
          // well formed: the three outputs exist and carry balanced marks
          if (!w.fallback)
            for (const side of ['inline', 'before', 'after'] as const) {
              const h = w.html(side)
              const open = (h.match(/<(ins|del)\b/g) ?? []).length
              const close = (h.match(/<\/(ins|del)>/g) ?? []).length
              if (open !== close || (side === 'before' && /<ins\b/.test(h)) || (side === 'after' && /<del\b/.test(h))) {
                bad++
                console.error('malformed', side, f, before.slice(0, 60))
              }
            }
          pairs.push({ file: d + f, before, after, similarity: Math.round(w.similarity * 1000) / 1000, fallback: w.fallback })
        }
      }
    }
  }
}

const bins = Array.from({ length: 10 }, (_, i) => ({ from: i / 10, pairs: 0 }))
for (const p of pairs) bins[Math.min(9, Math.floor(p.similarity * 10))]!.pairs++
const report = {
  threshold: WORD_DIFF_THRESHOLD,
  pairs: pairs.length,
  fallbacks: pairs.filter((p) => p.fallback).length,
  byFile: Object.fromEntries([...new Set(pairs.map((p) => p.file))].map((f) => [f, pairs.filter((p) => p.file === f).length])),
  histogram: bins,
  nearThreshold: pairs.filter((p) => p.similarity >= 0.2 && p.similarity < 0.4),
  fallbackPairs: pairs.filter((p) => p.fallback),
  malformed: bad,
}
fs.mkdirSync(new URL('temp/', root), { recursive: true })
fs.writeFileSync(new URL('temp/word-diff-threshold.json', root), JSON.stringify(report, null, 1) + '\n')
console.log(
  `word diff threshold ${WORD_DIFF_THRESHOLD}: ${report.pairs} replaced descriptions, ${report.fallbacks} fall back, ${report.nearThreshold.length} in 0.2-0.4, ${bad} malformed → temp/word-diff-threshold.json`,
)
process.exit(bad ? 1 : 0)
