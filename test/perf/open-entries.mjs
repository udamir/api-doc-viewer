// Time to an entry's first lines, every entry of a demo example opened in turn (3 rounds): from navigate() to the first
// line in the DOM, to the main thread free again, to the next frame and the one after (medians).
// usage: node test/perf/open-entries.mjs [example=openapi]
// T-37: QUERY='?links=0' against the default (no `usage` request off; the Links count soon after the first lines on).
// QUERY: the demo's URL parameters (QUERY='?links=0' turns the Links tab off); with the Links tab on, also the time to its count (`badge`).
// `usage` counts the usage requests sent to the worker.
// The docs portal's demo page (test/perf/demo-page.mjs): CURRENT_URL (a page URL) or CURRENT_PORT (a running portal,
// pnpm dev / docs:preview), else the built portal (pnpm docs:build) served here. BEFORE_URL or BEFORE_PORT: an older
// build to compare with (BEFORE_URL also takes an older checkout's standalone demo, http://localhost:<port>/).
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
import { demoPage } from './demo-page.mjs'
const current = await demoPage({ url: process.env.CURRENT_URL, port: process.env.CURRENT_PORT })
const browser = await chromium.launch({ channel: 'chrome' })
const runs = [['current', current.url]]
if (process.env.BEFORE_URL || process.env.BEFORE_PORT) runs.push(['before', (await demoPage({ url: process.env.BEFORE_URL, port: process.env.BEFORE_PORT })).url])
for (const [name, base] of runs) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(() => {
    window.usageRequests = 0
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (m, ...rest) {
      if (m && m.type === 'usage') window.usageRequests++
      return post.call(this, m, ...rest)
    }
  })
  await page.goto(base + (process.env.QUERY ?? '') + '#example=' + (process.argv[2] ?? 'openapi'))
  await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 120000 })
  const r = await page.evaluate(async () => {
    const ids = [...document.querySelectorAll('[data-entry]')].map((e) => e.dataset.entry)
    const out = []
    const badges = []
    for (let rep = 0; rep < 3; rep++)
      for (const id of ids) {
        window.viewer.navigate({ entry: '' })
        await new Promise((r) => setTimeout(r, 30))
        const t0 = performance.now()
        window.viewer.navigate({ entry: id })
        await new Promise((res) => {
          const done = () => document.querySelector('.av-lines [role="tree"] > [data-k], .av-stack-list .av-stk-h')
          if (done()) return res()
          const mo = new MutationObserver(() => { if (done()) { mo.disconnect(); res() } })
          mo.observe(document.body, { childList: true, subtree: true })
        })
        const t1 = performance.now()
        await new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = r; ch.port2.postMessage(0) })
        const t2 = performance.now()
        await new Promise((r) => requestAnimationFrame(r))
        const t3 = performance.now()
        await new Promise((r) => requestAnimationFrame(r))
        out.push([t1 - t0, performance.now() - t0, t2 - t0, t3 - t0])
        if (document.querySelector('.av-lk-tabs')) {
          const badge = () => document.querySelector('.av-lk-tabs .av-lk-n')
          await new Promise((res) => {
            if (badge()) return res()
            const mo = new MutationObserver(() => { if (badge()) { mo.disconnect(); res() } })
            mo.observe(document.body, { childList: true, subtree: true, characterData: true })
            setTimeout(() => { mo.disconnect(); res() }, 3000)
          })
          if (badge()) badges.push(performance.now() - t0)
        }
      }
    const med = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
    return { n: out.length, firstDom: +med(out.map((x) => x[0])).toFixed(1), free: +med(out.map((x) => x[2])).toFixed(1), raf1: +med(out.map((x) => x[3])).toFixed(1), painted: +med(out.map((x) => x[1])).toFixed(1), badge: badges.length ? +med(badges).toFixed(1) : null, badgeMax: badges.length ? +Math.max(...badges).toFixed(1) : null, usage: window.usageRequests }
  })
  console.log(name, JSON.stringify(r))
  await page.close()
}
await browser.close()
current.close()
