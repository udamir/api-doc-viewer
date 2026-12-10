// Rendering performance of the live viewer (the docs portal's demo page): load, open, scroll, toggle, expand/collapse, single and stacked.
// usage: node test/perf/perf.mjs [throttle=1] [only=<example id,...>] [q=<query, e.g. store=1>] [single=1] [stacked=1]
//                                [dir=docs/.vitepress/dist] [out=<file>] [layout=inline|side-by-side] [mode=diff|before|after]
// The demo page: BASE=<url> a running one (pnpm dev: http://localhost:5173/api-doc-viewer/demo, or an older
// checkout's demo with the same hooks); else the built portal (pnpm docs:build, or dir=<a built portal>) served here.
// Playwright: PLAYWRIGHT=<path to playwright-core/index.mjs> when it is not installed here
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
import fs from 'node:fs'
import { demoPage } from './demo-page.mjs'
const arg = Object.fromEntries(process.argv.slice(2).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
const THROTTLE = Number(arg.throttle ?? 1)
const demo = await demoPage({ url: process.env.BASE, dir: arg.dir })
const BASE = demo.url
// a query for the demo (worker=0: everything on the page, time-sliced; examples=sidebar: examples per stacked entry), for
// both displays; single=1 skips the stacked display, stacked=1 the single one; layout= and mode= the single display's
const Q = arg.q ? '?' + arg.q : ''
const SCEN = [
  { ex: 'openapi', name: 'Pet store (OpenAPI, 14 entries)', entry: 'List pets' },
  { ex: 'cyclic', name: '30 mutually recursive schemas', entry: '/entitys/{id}', nth: 1 },
  { ex: 'big-6000', name: 'Generated OpenAPI, 6,000 operations', entry: null, search: ['name', 'description'] },
  { ex: 'huge-op-20k', name: 'One huge PUT, ~19k schema nodes', entry: null, search: ['name', 'Item'] },
  { ex: 'huge-op-100k', name: 'One huge PUT, ~100k schema nodes', entry: null },
  { ex: 'multi', name: 'Workspace: 5 files compared (multi)', entry: 'Find a pet', search: ['pet', 'category'] },
].filter((s) => !arg.only || arg.only.split(',').includes(s.ex))

const stats = (xs) => { if (!xs.length) return {}; const s = [...xs].sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: s.length, p50: +q(0.5).toFixed(1), p95: +q(0.95).toFixed(1), max: +s[s.length - 1].toFixed(1), mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1) } }

async function session(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  if (THROTTLE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  page.on('pageerror', (e) => console.log('  PAGE ERROR', e.message))
  // long tasks from the first script on (a load is measured across a navigation)
  await page.addInitScript(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration) }).observe({ type: 'longtask', buffered: true }) })
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  // measure a block: wall time, long tasks, layouts, style recalcs, script and layout time
  const measure = async (label, fn) => {
    await page.evaluate(() => { if (window.__lt) window.__lt.length = 0 }).catch(() => {})
    const m0 = await metrics()
    const t0 = Date.now()
    const extra = await fn()
    const wall = Date.now() - t0
    const m1 = await metrics()
    const lt = (await page.evaluate(() => window.__lt)) ?? []
    const d = (k) => +(m1[k] - m0[k]).toFixed(3)
    return { label, wallMs: wall, longTasks: lt.length, longTaskMs: Math.round(lt.reduce((a, b) => a + b, 0)), maxLongTaskMs: Math.round(Math.max(0, ...lt)), layouts: d('LayoutCount'), styleRecalcs: d('RecalcStyleCount'), scriptMs: Math.round(d('ScriptDuration') * 1000), layoutMs: Math.round(d('LayoutDuration') * 1000), styleMs: Math.round(d('RecalcStyleDuration') * 1000), heapMB: +(m1.JSHeapUsedSize / 1048576).toFixed(1), domNodes: m1.Nodes, ...(extra ?? {}) }
  }
  // the page's JS heap after a full garbage collection
  const heapAfterGc = async () => { await cdp.send('HeapProfiler.collectGarbage'); return +((await metrics()).JSHeapUsedSize / 1048576).toFixed(1) }
  return { page, measure, heapAfterGc }
}

const idle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))))

// the pane's scroll position: the component's own scroller (its viewport's `__scroller`), or a native scroller (an
// older build); both give the position, the largest one and a way to set it
const PANE = `(sel) => {
  const pane = document.querySelector(sel)
  const sc = pane.querySelector('.lb-vp')?.__scroller
  return sc
    ? { get y() { return sc.y }, set y(v) { sc.scrollTo(v) }, get max() { return sc.max }, get height() { return sc.max + sc.view }, el: pane }
    : { get y() { return pane.scrollTop }, set y(v) { pane.scrollTop = v }, get max() { return pane.scrollHeight - pane.clientHeight }, get height() { return pane.scrollHeight }, el: pane }
}`

// scroll the pane by `step` px per frame for `frames` frames; frame times: the intervals between the frames' start
// times (the rAF timestamp: a dropped frame shows as 33 ms; the time a callback ran would add its own jitter)
const scrollRun = (page, sel, step, frames) => page.evaluate(async ({ sel, step, frames, PANE }) => {
  const sc = eval(PANE)(sel)
  const ts = []
  let last = await new Promise((r) => requestAnimationFrame(r))
  for (let i = 0; i < frames; i++) {
    sc.y = sc.y + step
    const now = await new Promise((r) => requestAnimationFrame(r))
    ts.push(now - last); last = now
    if (sc.y >= sc.max - 2) sc.y = 0
  }
  return { frames: ts, scrollHeight: Math.round(sc.height), dom: sc.el.querySelectorAll('*').length, lines: sc.el.querySelectorAll('[role="tree"] > [data-k]').length }
}, { sel, step, frames, PANE })

// jump to random positions; time from the jump to the second frame after it
const jumpRun = (page, sel, n) => page.evaluate(async ({ sel, n, PANE }) => {
  const sc = eval(PANE)(sel)
  const ts = []
  for (let i = 0; i < n; i++) {
    const t = performance.now()
    sc.y = Math.random() * sc.max
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    ts.push(performance.now() - t)
  }
  return ts
}, { sel, n, PANE })

const out = []
const browser = await chromium.launch({ channel: 'chrome' })
for (const sc of SCEN) {
  console.log(`\n== ${sc.name} (throttle ${THROTTLE}x)`)
  const res = { scenario: sc.name, ex: sc.ex, throttle: THROTTLE, single: [], stacked: [] }
  // ---- single display
  if (!arg.stacked) {
    const { page, measure, heapAfterGc } = await session(browser)
    const load = await measure('load + compare (to ready)', async () => {
      await page.goto(`${BASE}${Q}#example=${sc.ex}`)
      await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 300000 })
      return { status: await page.$eval('#status', (e) => e.textContent) }
    })
    res.single.push(load); console.log(' ', JSON.stringify(load))
    // the entry: by text in the overview, or the first operation listed. The overview is a table: an entry's link
    // (`[data-entry]`) holds its title only, its row the method and the path too, so rows are matched by their text
    const target = await page.evaluate(({ text, nth }) => {
      const items = [...document.querySelectorAll('[data-entry]')]
      const row = (e) => e.closest('[role="row"]')?.textContent ?? e.textContent
      const hit = text ? items.filter((e) => row(e).includes(text))[nth ?? 0] : items.find((e) => /GET|PUT|POST|DEL|PATCH/.test(row(e)))
      return hit?.dataset.entry
    }, { text: sc.entry, nth: sc.nth })
    if (!target) { console.log('  no entry found'); await page.close(); continue }
    const open = await measure('open entry (lines drawn)', async () => {
      if (arg.layout) await page.evaluate((l) => window.viewer.setLayout(l), arg.layout)
      await page.evaluate(([entry, mode]) => window.viewer.navigate(mode ? { entry, mode } : { entry }), [target, arg.mode])
      await page.waitForFunction(() => document.querySelector('.av-lines [role="tree"] > [data-k]') || document.querySelector('.av-row'), null, { timeout: 300000 })
      await idle(page)
      const st = await page.evaluate(() => window.viewer.stats())
      return { entry: target, lines: st.rows, buildMs: Math.round(st.buildMs ?? 0), sliceMs: Math.round(st.sliceMs ?? 0), ...(st.worker ? { worker: st.worker } : {}), renderer: await page.evaluate(() => (document.querySelector('.av-lines [role="tree"]') ? 'lines' : 'rows')) }
    })
    open.heapAfterGcMB = await heapAfterGc()
    res.single.push(open); console.log(' ', JSON.stringify(open))
    const sel = open.renderer === 'lines' ? '.av-lines' : '.av-rows'
    const scroll = await measure('scroll 300 frames x 120px', async () => { const r = await scrollRun(page, sel, 120, 300); return { frame: stats(r.frames), scrollHeight: r.scrollHeight, domInScroller: r.dom, linesInDom: r.lines } })
    res.single.push(scroll); console.log(' ', JSON.stringify(scroll))
    const fast = await measure('fast scroll 200 frames x 2000px', async () => { const r = await scrollRun(page, sel, 2000, 200); return { frame: stats(r.frames), linesInDom: r.lines } })
    res.single.push(fast); console.log(' ', JSON.stringify(fast))
    const jump = await measure('random jumps x30 (to 2nd frame)', async () => ({ jump: stats(await jumpRun(page, sel, 30)) }))
    res.single.push(jump); console.log(' ', JSON.stringify(jump))
    await page.evaluate(({ sel, PANE }) => { eval(PANE)(sel).y = 0 }, { sel, PANE }); await idle(page)
    const toggle = await measure('toggle a line x20 (click to 2nd frame)', async () => {
      const ts = await page.evaluate(async (sel) => {
        const out = []
        for (let i = 0; i < 20; i++) {
          const el = document.querySelector(`${sel} [data-act="toggle"]`)
          if (!el) break
          const t = performance.now()
          el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
          out.push(performance.now() - t)
        }
        return out
      }, sel)
      return { toggle: stats(ts) }
    })
    toggle.heapAfterGcMB = await heapAfterGc()
    res.single.push(toggle); console.log(' ', JSON.stringify(toggle))
    const ex = await measure('expand all', async () => { await page.evaluate(() => window.viewer.expandAll()); await idle(page); return { lines: (await page.evaluate(() => window.viewer.stats())).rows } })
    res.single.push(ex); console.log(' ', JSON.stringify(ex))
    const exScroll = await measure('scroll after expand all, 300 x 120px', async () => { const r = await scrollRun(page, sel, 120, 300); return { frame: stats(r.frames), scrollHeight: r.scrollHeight, linesInDom: r.lines } })
    res.single.push(exScroll); console.log(' ', JSON.stringify(exScroll))
    const col = await measure('collapse all', async () => { await page.evaluate(() => window.viewer.collapseAll()); await idle(page) })
    res.single.push(col); console.log(' ', JSON.stringify(col))
    const cyc = await measure('open a closed part on demand (recursive / repeat)', async () => {
      await page.evaluate(() => window.viewer.expandAll()); await idle(page)
      const t = await page.evaluate(async (sel) => {
        const el = document.querySelector(`${sel} [data-act="cycle"]`)
        if (!el) return null
        const t0 = performance.now()
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        const key = el.dataset.k
        for (let i = 0; i < 600; i++) { await new Promise((r) => setTimeout(r, 5)); const now = document.querySelector(`${sel} [data-k="${key}"]`); if (now && now.dataset.act === 'toggle') break }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        return performance.now() - t0
      }, sel)
      return { onDemandMs: t && Math.round(t) }
    })
    res.single.push(cyc); console.log(' ', JSON.stringify(cyc))
    // the sidebar's content search: typing a query to its matches listed (the first builds the index in the worker)
    for (const [k, text] of (sc.search ?? []).entries()) {
      const s = await measure(`content search "${text}"${k ? '' : ' (first: builds the index)'}`, async () => {
        const t = await page.evaluate(async (text) => {
          const input = document.querySelector('.av-search')
          input.value = ''
          input.dispatchEvent(new Event('input', { bubbles: true }))
          await new Promise((r) => setTimeout(r, 50))
          const t0 = performance.now()
          input.value = text
          input.dispatchEvent(new Event('input', { bubbles: true }))
          for (let i = 0; i < 6000; i++) {
            await new Promise((r) => setTimeout(r, 5))
            if (/match/.test(document.querySelector('.av-sb-status')?.textContent ?? '')) break
          }
          return { ms: performance.now() - t0, status: document.querySelector('.av-sb-status')?.textContent }
        }, text)
        return { toResultsMs: Math.round(t.ms), status: t.status, note: 'includes the 150 ms debounce' }
      })
      res.single.push(s); console.log(' ', JSON.stringify(s))
    }
    await page.close()
  }
  // ---- stacked display
  if (!arg.single) {
    const { page, measure } = await session(browser)
    const load = await measure('stacked: load + first bars', async () => {
      await page.goto(`${BASE}?pane=stacked${arg.q ? '&' + arg.q : ''}#example=${sc.ex}`)
      await page.waitForFunction(() => document.querySelector('.av-stackpane .av-stk-h'), null, { timeout: 300000 })
      await idle(page)
      return { bars: await page.$$eval('.av-stackpane .av-stk-w', (x) => x.length), entries: await page.evaluate(() => document.querySelectorAll('.av-stackpane .av-stk-h').length) }
    })
    res.stacked.push(load); console.log(' ', JSON.stringify(load))
    const sbar = await measure('stacked: scroll bars 300 x 120px', async () => { const r = await scrollRun(page, '.av-stackpane', 120, 300); return { frame: stats(r.frames), scrollHeight: r.scrollHeight, domInScroller: r.dom } })
    res.stacked.push(sbar); console.log(' ', JSON.stringify(sbar))
    await page.evaluate((PANE) => { eval(PANE)('.av-stackpane').y = 0 }, PANE); await idle(page)
    const open = await measure('stacked: open the entry bar', async () => {
      const ok = await page.evaluate(async ({ text, nth }) => {
        const bars = [...document.querySelectorAll('.av-stackpane .av-stk-h')]
        const b = text ? bars.filter((x) => x.textContent.includes(text))[nth ?? 0] : bars.find((x) => /GET|PUT|POST|DEL|PATCH/.test(x.textContent))
        if (!b) return false
        b.click()
        for (let i = 0; i < 6000; i++) { await new Promise((r) => setTimeout(r, 10)); const body = b.parentElement.querySelector('.av-stk-b'); if (body && body.querySelector('[role="tree"], .av-stk-wait:not(:empty)') && !/Loading/.test(body.textContent)) break }
        return true
      }, { text: sc.entry, nth: sc.nth })
      await idle(page)
      return { opened: ok, linesInDom: await page.$$eval('.av-stackpane [role="tree"] > [data-k]', (x) => x.length) }
    })
    res.stacked.push(open); console.log(' ', JSON.stringify(open))
    const sOpen = await measure('stacked: scroll with the entry open 300 x 120px', async () => { const r = await scrollRun(page, '.av-stackpane', 120, 300); return { frame: stats(r.frames), scrollHeight: r.scrollHeight, linesInDom: r.lines } })
    res.stacked.push(sOpen); console.log(' ', JSON.stringify(sOpen))
    await page.evaluate((PANE) => { eval(PANE)('.av-stackpane').y = 0 }, PANE); await idle(page)
    const ex = await measure('stacked: expand all', async () => { await page.evaluate(() => window.viewer.expandAll()); await page.waitForTimeout(500); await idle(page); return { linesInDom: await page.$$eval('.av-stackpane [role="tree"] > [data-k]', (x) => x.length) } })
    res.stacked.push(ex); console.log(' ', JSON.stringify(ex))
    const exS = await measure('stacked: scroll after expand all 300 x 120px', async () => { const r = await scrollRun(page, '.av-stackpane', 120, 300); return { frame: stats(r.frames), scrollHeight: r.scrollHeight, linesInDom: r.lines } })
    res.stacked.push(exS); console.log(' ', JSON.stringify(exS))
    const jump = await measure('stacked: random jumps x30', async () => ({ jump: stats(await jumpRun(page, '.av-stackpane', 30)) }))
    res.stacked.push(jump); console.log(' ', JSON.stringify(jump))
    const col = await measure('stacked: collapse all', async () => { await page.evaluate(() => window.viewer.collapseAll()); await idle(page); return { linesInDom: await page.$$eval('.av-stackpane [role="tree"] > [data-k]', (x) => x.length) } })
    res.stacked.push(col); console.log(' ', JSON.stringify(col))
    await page.close()
  }
  out.push(res)
}
await browser.close()
demo.close()
fs.writeFileSync(arg.out ?? `results-${THROTTLE}x${arg.only ? '-' + arg.only.replace(/,/g, '_') : ''}.json`, JSON.stringify(out, null, 1))
