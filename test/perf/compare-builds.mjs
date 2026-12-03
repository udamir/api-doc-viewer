// Versions side by side in Chrome, one harness: open the huge PUT, toggles, expand all, heap.
// usage: node test/perf/compare-builds.mjs <throttle> [reps=2] [examples=huge-op-20k,huge-op-100k]
// The docs portal's demo page (test/perf/demo-page.mjs). CURRENT_URL or CURRENT_PORT: the demo of this checkout (a page
// URL, or a running portal; default the built portal, pnpm docs:build, served here); BEFORE_URL or BEFORE_PORT: the demo
// of another checkout (an older commit) to compare with; ONLY: the variants whose name starts with it
if (!process.argv[2] || process.argv[2] === '--help') {
  console.log(`usage: node test/perf/compare-builds.mjs <throttle> [reps=2] [examples=huge-op-20k,huge-op-100k]
  Opens each example in Chrome on the served demo builds and prints their timings and heap side by side.
  CURRENT_URL   the demo page of this checkout (default: the built portal, pnpm docs:build, served here)
  CURRENT_PORT  or the port of this checkout's running portal (pnpm dev / docs:preview): its /api-doc-viewer/demo
  BEFORE_URL    the demo page of another checkout (an older commit) to compare with (an older standalone demo too)
  BEFORE_PORT   or the port of that checkout's running portal; BEFORE_Q: its query string
  ONLY          only the variants whose name starts with it (current, before)
  PLAYWRIGHT    the playwright-core module to load (default playwright-core)`)
  process.exit(0)
}
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const { demoPage } = await import('./demo-page.mjs')
const THROTTLE = Number(process.argv[2] ?? 1), REPS = Number(process.argv[3] ?? 2)
const ONLY = process.env.ONLY
const current = await demoPage({ url: process.env.CURRENT_URL, port: process.env.CURRENT_PORT })
const CUR = current.url
const BEFORE = process.env.BEFORE_URL || process.env.BEFORE_PORT ? (await demoPage({ url: process.env.BEFORE_URL, port: process.env.BEFORE_PORT })).url : undefined
const VARIANTS = [
  { name: 'current', base: CUR, q: '' },
  { name: 'current, worker: false', base: CUR, q: '?worker=0' },
  ...(BEFORE ? [{ name: 'before', base: BEFORE, q: process.env.BEFORE_Q ?? '' }] : []),
].filter((v) => !ONLY || v.name.startsWith(ONLY))
const EXAMPLES = (process.argv[4] ?? 'huge-op-20k,huge-op-100k').split(',')
const browser = await chromium.launch({ channel: 'chrome' })
const out = []
for (let rep = 0; rep < REPS; rep++) for (const ex of EXAMPLES) for (const v of VARIANTS) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await page.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([e.startTime, e.duration]) }).observe({ type: 'longtask', buffered: true }) })
  const metric = async (k) => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === k).value
  await page.goto(`${v.base}${v.q}#example=${ex}`)
  await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 300000 })
  const id = await page.evaluate(() => [...document.querySelectorAll('[data-entry]')].map((e) => e.dataset.entry).find((x) => /^PUT /.test(x)))
  // open: first lines on screen, then done when the line count has not changed for 800 ms
  const target = { 'huge-op-20k': 103774, 'huge-op-100k': 178629 }[ex] ?? 0
  const r = await page.evaluate(async ([id, target]) => {
    const t0 = performance.now()
    window.viewer.navigate({ entry: id })
    let first = 0, last = 0, n = -1, stable = 0
    for (;;) {
      await new Promise((res) => requestAnimationFrame(res))
      const now = performance.now()
      const drawn = document.querySelectorAll('.av-lines [role="tree"] > [data-k]').length
      if (drawn && !first) first = now - t0
      const lines = window.viewer.stats().rows
      if (drawn && lines !== n) { n = lines; last = now - t0; stable = now }
      if (first && (target ? n >= target && now - stable > 300 : now - stable > 800)) break
      if (now - t0 > 120000) break
    }
    const lt = window.__lt.filter(([s]) => s >= t0)
    return { first: Math.round(first), done: Math.round(last), lines: n, longest: Math.round(Math.max(0, ...lt.map((x) => x[1]))), longSum: Math.round(lt.reduce((a, x) => a + x[1], 0)) }
  }, [id, target])
  await cdp.send('HeapProfiler.collectGarbage')
  r.heapMB = +((await metric('JSHeapUsedSize')) / 1048576).toFixed(1)
  // toggles: click to the second frame, and script time per toggle
  const s0 = await metric('ScriptDuration')
  const tg = await page.evaluate(async () => {
    const ts = []
    for (let i = 0; i < 10; i++) {
      const el = document.querySelector('.av-lines [data-act="toggle"]')
      if (!el) break
      const t = performance.now()
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)))
      ts.push(performance.now() - t)
    }
    ts.sort((a, b) => a - b)
    return { p50: +ts[Math.floor(ts.length / 2)].toFixed(1), n: ts.length }
  })
  r.toggleP50 = tg.p50
  r.toggleScriptMs = +(((await metric('ScriptDuration')) - s0) * 1000 / tg.n).toFixed(1)
  const e0 = Date.now()
  await page.evaluate(() => window.viewer.expandAll())
  await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))))
  r.expandAll = Date.now() - e0
  out.push({ rep, ex, variant: v.name, ...r })
  console.log(JSON.stringify(out[out.length - 1]))
  await page.close()
}
await browser.close()
current.close()
// medians over reps
const keys = ['first', 'done', 'longest', 'longSum', 'heapMB', 'toggleP50', 'toggleScriptMs', 'expandAll']
const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]
console.log('\nMEDIANS throttle ' + THROTTLE + 'x')
for (const ex of EXAMPLES) for (const v of VARIANTS) {
  const rs = out.filter((x) => x.ex === ex && x.variant === v.name)
  console.log(ex.padEnd(14), v.name.padEnd(26), 'lines', rs[0].lines, keys.map((k) => `${k}=${med(rs.map((x) => x[k]))}`).join(' '))
}
