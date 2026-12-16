// t34: the word diff's cost in Chrome (api-viewer-next#004) on the demo's generated 6,000-operation comparison
// (#example=big-6000, ?showSchemas=1): the schemas whose descriptions changed opened one after another in the single and the stacked
// pane, `?wordDiff=0` against `?wordDiff=1` (worker on): time to the first lines, the longest task, the heap; then
// `setWordDiff(true)` on an open entry: the longest task. Medians over the reps. Needs the built portal (pnpm
// docs:build) or CURRENT_URL / CURRENT_PORT as test/perf/compare-builds.mjs. Writes temp/perf/word-diff-browser.json.
// usage: npx vpx test/perf/word-diff-browser.ts [reps=3] [entries=12]
import fs from 'node:fs'
import path from 'node:path'
import { generateOpenApiPair } from '../../docs/.vitepress/examples/generate'
// the demo page helper is plain JavaScript (no types): imported by a computed name
const DEMO_PAGE = './demo-page.mjs'
const { ROOT, demoPage } = (await import(DEMO_PAGE)) as {
  ROOT: string
  demoPage(o: { url?: string; port?: string }): Promise<{ url: string; close(): void }>
}

const REPS = Number(process.argv[2] ?? 3)
const N = Number(process.argv[3] ?? 12)
const { chromium } = (await import(process.env.PLAYWRIGHT ?? 'playwright-core')) as typeof import('playwright-core')

/** the schemas (entry ids, `schema X`, listed with ?showSchemas=1) whose properties' descriptions changed (the
 * generator changes descriptions in components only) */
function changedEntries(): string[] {
  const { before, after } = generateOpenApiPair(6000)
  const out = new Set<string>()
  for (const [name, s] of Object.entries<any>(before.components.schemas)) {
    const now = after.components.schemas[name]
    for (const [k, p] of Object.entries<any>(s?.properties ?? {}))
      if (typeof p?.description === 'string' && typeof now?.properties?.[k]?.description === 'string' && now.properties[k].description !== p.description)
        out.add(`schema ${name}`)
  }
  return [...out]
}
const entries = changedEntries().slice(0, N)

const demo = await demoPage({ url: process.env.CURRENT_URL, port: process.env.CURRENT_PORT })
const browser = await chromium.launch({ channel: 'chrome' })
interface Run {
  pane: string
  wordDiff: boolean
  first: number
  longest: number
  heapMB: number
  marks: number
  toggleLongest?: number
}
const runs: Run[] = []
for (let rep = 0; rep < REPS; rep++)
  for (const pane of ['single', 'stacked'])
    for (const on of [false, true]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Performance.enable')
      await page.addInitScript(() => {
        ;(window as any).__lt = []
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) (window as any).__lt.push([e.startTime, e.duration])
        }).observe({ type: 'longtask', buffered: true })
      })
      const q = [`wordDiff=${on ? 1 : 0}`, 'showSchemas=1', pane === 'stacked' ? 'layout=stacked' : ''].filter(Boolean).join('&')
      await page.goto(`${demo.url}?${q}#example=big-6000`)
      await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 300000 })
      const sel = pane === 'stacked' ? '.av-stk-b .lb-pane > [data-k]' : '.av-lines .lb-pane > [data-k]'
      // each entry opened: the first lines on screen, then quiet for 300 ms
      const r = await page.evaluate(
        async ([ids, sel]) => {
          const w = window as any
          const t0 = performance.now()
          const firsts: number[] = []
          for (const id of ids) {
            const t = performance.now()
            const before = document.querySelector(sel)
            w.viewer.navigate({ entry: id })
            let first = 0
            let stable = 0
            let n = -1
            for (;;) {
              await new Promise((res) => requestAnimationFrame(res))
              const now = performance.now()
              const el = document.querySelector(sel)
              if (el && el !== before && !first) first = now - t
              const k = document.querySelectorAll(sel).length
              if (k !== n) {
                n = k
                stable = now
              }
              if ((first && now - stable > 300) || now - t > 20000) break
            }
            firsts.push(first)
          }
          const lt = w.__lt.filter((x: number[]) => x[0]! >= t0)
          firsts.sort((a, b) => a - b)
          return {
            first: Math.round(firsts[firsts.length >> 1]!),
            longest: Math.round(Math.max(0, ...lt.map((x: number[]) => x[1]))),
            marks: document.querySelectorAll('.lb-wd').length,
          }
        },
        [entries, sel] as const,
      )
      await cdp.send('HeapProfiler.collectGarbage')
      const heap = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')!.value
      const run: Run = { pane, wordDiff: on, ...r, heapMB: +(heap / 1048576).toFixed(1) }
      // the option switched on an open entry (single pane, off at the start): the longest task until two frames later
      if (!on && pane === 'single')
        run.toggleLongest = await page.evaluate(async () => {
          const w = window as any
          const t0 = performance.now()
          w.viewer.setWordDiff(true)
          await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)))
          await new Promise((res) => setTimeout(res, 100))
          const lt = w.__lt.filter((x: number[]) => x[0]! >= t0)
          return Math.round(Math.max(0, ...lt.map((x: number[]) => x[1])))
        })
      runs.push(run)
      console.log(JSON.stringify(run))
      await page.close()
    }
await browser.close()
demo.close()
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[(xs.length - 1) >> 1]!
const summary = ['single', 'stacked'].flatMap((pane) =>
  [false, true].map((on) => {
    const rs = runs.filter((r) => r.pane === pane && r.wordDiff === on)
    return {
      pane,
      wordDiff: on,
      first: med(rs.map((r) => r.first)),
      longest: med(rs.map((r) => r.longest)),
      heapMB: med(rs.map((r) => r.heapMB)),
      marks: rs[0]!.marks,
      ...(rs[0]!.toggleLongest !== undefined ? { toggleLongest: med(rs.map((r) => r.toggleLongest!)) } : {}),
    }
  }),
)
console.log(`\n${entries.length} entries with changed descriptions, medians of ${REPS}`)
for (const s of summary) console.log(JSON.stringify(s))
fs.mkdirSync(path.join(ROOT, 'temp/perf'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'temp/perf/word-diff-browser.json'), JSON.stringify({ entries, runs, summary }, null, 1) + '\n')
