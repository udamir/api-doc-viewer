// History check (task 007) in Chrome on the portal's demo with its history provider (?history=1,
// docs/.vitepress/theme/demo/history.ts):
//   flow (T-42)     #example=openapi: the History tab, a row clicked (View), a row's Diff icon, a version picked in the
//                   bar, swap, exit; history mode again from another entry, a reload (it reopens), Back (it exits to
//                   that entry); no
//                   console errors, the bar and the rows as expected at each step
//   rows (T-61)     every row is --av-hs-row-h (48 px) high in every state: rows with and without author and message, a
//                   long label and message; hover, keyboard focus on the main button and on the Diff icon, View of the
//                   row, Diff with it, Diff of two past versions; again with `hover: none` (a touch context) and in the dark
//                   theme. The label's and the main button's widths do not change when the Diff icon shows; the icon's
//                   opacity is 1 on hover, on focus and with `hover: none`, else 0
//   focus           after the bar's exit the focus is on a shown element: the Overview's table, a stacked column's
//                   History tab (Phase 5); the stack's entries open before history mode are open again and the stack
//                   is where it was (the same entry at the top, about as far into it)
//   perf (T-43)     ?historyDelay=0#example=big-2000: View, Diff and restore ×5, each timed to the first lines of the
//                   new document; the heap after 10 switches against the first (after a GC)
//
// usage: pnpm test:history, or node test/perf/history-check.mjs [dir=docs/.vitepress/dist] [only=flow|rows|focus|perf] [runs=5]
//   dir   the built portal (pnpm docs:build), served at its base path; BASE=<demo page URL> a running one
// Prints every check and the perf medians; exit code 1 when a check fails or a median is over its budget (View 400 ms,
// Diff 800 ms, restore 800 ms to the first lines; heap within +10 MB). Playwright: the playwright-core devDependency
// (or PLAYWRIGHT=<path>), Chrome (channel 'chrome').
import fs from 'node:fs'
import path from 'node:path'
import { DOCS_BASE, DOCS_DIST, ROOT, serve } from './demo-page.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const arg = Object.fromEntries(process.argv.slice(2).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
const RUNS = Number(arg.runs ?? 5)
const ONLY = arg.only

let base = process.env.BASE
let server
if (!base) {
  const dir = path.resolve(ROOT, arg.dir ?? DOCS_DIST)
  if (!fs.existsSync(path.join(dir, 'demo.html'))) throw new Error(`no built portal in ${dir}: run pnpm docs:build`)
  const s = await serve(dir, DOCS_BASE)
  server = s.server
  base = `${s.base}demo`
}

const fails = []
const check = (name, ok, info) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info !== undefined ? ` (${typeof info === 'string' ? info : JSON.stringify(info)})` : ''}`)
  if (!ok) fails.push(name)
}

const browser = await chromium.launch({ channel: 'chrome' })
const PET = 'GET /pets/{petId}'
const OTHER = 'GET /pets'

/** a demo page; console errors and page errors collected in `errors` */
async function open(query, hash, viewport = { width: 1440, height: 900 }, more = {}) {
  const context = await browser.newContext({ viewport, locale: 'en-US', reducedMotion: 'reduce', ...more })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().split('\n')[0]))
  await page.goto(`${base}?${query}#${hash}`)
  await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 120000 })
  return { page, context, errors }
}
/** wait for history mode in a state: 'ready', or undefined (normal view) */
const historyIs = (page, want) =>
  page.waitForFunction((w) => typeof window.viewer?.state === 'function' && (w ? window.viewer.state().history?.status === w : !window.viewer.state().history), want, { timeout: 60000 })
const historyOf = (page) => page.evaluate(() => window.viewer.state().history)
/** the open entry's lines drawn */
const linesDrawn = (page) => page.waitForSelector('.av-lines .lb-pane > [data-k], .av-hb-absent', { timeout: 60000 })
const listed = (page) => page.waitForSelector('.av-expane li.av-hs-i', { timeout: 60000 })
const historyTab = (page) => page.locator('.av-expane [role="tab"][data-tab="history"]').click()

// ------------------------------------------------------------------------------------------------ flow (T-42)
async function flow() {
  const { page, context, errors } = await open('history=1', 'example=openapi')
  await page.evaluate((e) => window.viewer.navigate({ entry: e }), PET)
  await linesDrawn(page)
  await historyTab(page)
  await listed(page)
  const rows = await page.$$eval('.av-expane li.av-hs-i', (ls) => ls.map((l) => l.dataset.v))
  check('flow: the tab lists the versions, newest first', rows.join() === 'v2.0.0,v1.5.0,v1.4.0', rows.join())
  // a row clicked: View
  await page.locator('.av-expane li.av-hs-i[data-v="v1.5.0"] .av-hs-main').click()
  await historyIs(page, 'ready')
  let h = await historyOf(page)
  check('flow: a row click views the version', h.mode === 'view' && h.version === 'v1.5.0', h)
  check('flow: the bar shows it', (await page.locator('.av-hb .av-hb-pick[data-side="view"]').textContent()).includes('v1.5.0'))
  check('flow: the row is marked viewing', !!(await page.$('.av-expane li.av-hs-i[data-v="v1.5.0"] .av-hs-main[aria-current="true"]')))
  // a row's Diff icon: Diff with the current version
  await page.locator('.av-expane li.av-hs-i[data-v="v1.4.0"]').hover()
  await page.locator('.av-expane li.av-hs-i[data-v="v1.4.0"] .av-hs-diff').click()
  await page.waitForFunction(() => window.viewer.state().history?.mode === 'diff' && window.viewer.state().history?.status === 'ready')
  h = await historyOf(page)
  check('flow: the Diff icon compares with the current version', h.mode === 'diff' && h.from === 'v1.4.0' && !h.version, h)
  check('flow: before and after badges', !!(await page.$('.av-expane li[data-v="v1.4.0"] .av-hs-tag-before')) && !!(await page.$('.av-expane li[data-v="v2.0.0"] .av-hs-tag-after')))
  // a version picked in the bar: before v1.5.0
  await page.locator('.av-hb-pick[data-side="before"]').click()
  await page.locator('#lb-layer .av-hb-opt[data-id="v1.5.0"]').click()
  await page.waitForFunction(() => window.viewer.state().history?.from === 'v1.5.0' && window.viewer.state().history?.status === 'ready')
  check('flow: the before picker sets the before side', (await historyOf(page)).from === 'v1.5.0')
  // swap
  await page.locator('.av-hb-swap').click()
  await page.waitForFunction(() => window.viewer.state().history?.version === 'v1.5.0' && window.viewer.state().history?.status === 'ready')
  h = await historyOf(page)
  check('flow: swap exchanges before and after', h.from === 'v2.0.0' && h.version === 'v1.5.0', h)
  // exit
  await page.locator('.av-hb-exit').click()
  await historyIs(page, undefined)
  check('flow: exit returns to the entry', (await page.evaluate(() => window.viewer.state().entry)) === PET && !(await page.$('.av-hb')))
  // another entry, history mode from it, a reload reopens it (Back must then return to this entry, not to PET)
  await page.evaluate((e) => window.viewer.navigate({ entry: e }), OTHER)
  await page.waitForFunction((e) => window.viewer.state().entry === e, OTHER)
  await linesDrawn(page)
  if (!(await page.$('.av-expane li.av-hs-i'))) await historyTab(page)
  await listed(page)
  await page.locator('.av-expane li.av-hs-i[data-v="v1.5.0"] .av-hs-main').click()
  await historyIs(page, 'ready')
  check('flow: the route keeps history mode', /history=v1\.5\.0/.test(new URL(page.url()).hash), page.url())
  await page.reload()
  await historyIs(page, 'ready')
  h = await historyOf(page)
  check('flow: a reload reopens history mode at the entry', h.version === 'v1.5.0' && (await page.evaluate(() => window.viewer.state().entry)) === OTHER, h)
  // Back exits (the entry before history mode)
  await page.goBack()
  await historyIs(page, undefined)
  check('flow: Back exits history mode', !(await page.$('.av-hb')) && !/history=/.test(new URL(page.url()).hash), page.url())
  const back = await page.evaluate(() => window.viewer.state().entry)
  check('flow: the restored entry is the one before (not the first one opened)', back === OTHER, back)
  check('flow: no console errors', !errors.length, errors.join(' | '))
  await context.close()
}

// ------------------------------------------------------------------------------------------------ rows (T-61)
/** an in-page provider: rows with and without author and message, a long label and message (contents: the fixtures) */
function rowsProvider(texts) {
  const LONG = 'release-candidate-2026-10-the-longest-label-a-host-may-give'
  const versions = [
    { id: 'cur', label: 'v2.0.0', date: '2026-12-02T10:00:00Z', author: 'Anna Keller', message: 'UUID ids for pets', current: true },
    { id: 'long', label: LONG, date: '2026-10-14T10:00:00Z', author: 'Marcus Webb with a long name', message: 'A long message: '.repeat(12) + 'end' },
    { id: 'bare', label: 'v1.4.1', date: '2026-09-01T10:00:00Z' },
    { id: 'noauthor', label: 'v1.4.0', date: '2026-08-21T10:00:00Z', message: 'No author on this one' },
    { id: 'nomsg', label: 'a91c3e2', date: '2026-08-02T10:00:00Z', author: 'Tomás Rivera' },
  ]
  const text = { long: texts[1], bare: texts[0], noauthor: texts[0], nomsg: texts[0] }
  window.viewer.setHistory({
    list: async () => ({ versions }),
    read: async ({ version }) => ({ text: text[version], name: 'pets.yaml' }),
  })
}
/** every row's height, the hovered or focused row's label and main widths, every Diff icon's opacity */
const rowState = (page) =>
  page.evaluate(() => {
    const rows = [...document.querySelectorAll('.av-expane li.av-hs-i')]
    const token = parseFloat(getComputedStyle(rows[0]).getPropertyValue('--av-hs-row-h')) || 48
    return {
      token,
      heights: rows.map((r) => Math.round(r.getBoundingClientRect().height * 100) / 100),
      widths: rows.map((r) => [r.querySelector('.av-hs-main').getBoundingClientRect().width, r.querySelector('.av-hs-lab').getBoundingClientRect().width]),
      opacity: Object.fromEntries(rows.map((r) => [r.dataset.v, r.querySelector('.av-hs-diff') ? getComputedStyle(r.querySelector('.av-hs-diff')).opacity : '-'])),
    }
  })
async function rowsScenario(page, name, touch) {
  const texts = [1, 2].map((n) => fs.readFileSync(path.join(ROOT, `test/unit/fixtures/history/pets-${n}.yaml`), 'utf8'))
  await page.evaluate(rowsProvider, texts)
  await historyTab(page).catch(() => undefined)
  await listed(page)
  await page.waitForTimeout(200)
  const ids = await page.$$eval('.av-expane li.av-hs-i', (ls) => ls.map((l) => l.dataset.v))
  const rest = await rowState(page)
  const heightsOk = (s) => s.heights.every((h) => Math.abs(h - s.token) < 0.5)
  check(`rows ${name}: every row is ${rest.token} px at rest`, heightsOk(rest), rest.heights)
  check(
    `rows ${name}: Diff icons at rest`,
    Object.entries(rest.opacity).every(([, o]) => o === '-' || o === (touch ? '1' : '0')),
    rest.opacity,
  )
  const off = async () => {
    await page.mouse.move(2, 2)
    await page.evaluate(() => document.activeElement?.blur())
  }
  for (const [i, id] of ids.entries()) {
    if (id === 'cur') continue
    const sel = `.av-expane li.av-hs-i[data-v="${id}"]`
    // hover
    await off()
    await page.locator(`${sel} .av-hs-main`).hover()
    let s = await rowState(page)
    check(`rows ${name} ${id}: hover keeps the height, shows the icon`, heightsOk(s) && s.opacity[id] === '1', { h: s.heights, o: s.opacity[id] })
    check(`rows ${name} ${id}: hover keeps the label and button widths`, JSON.stringify(s.widths[i]) === JSON.stringify(rest.widths[i]), [s.widths[i], rest.widths[i]])
    // keyboard focus on the main button, then on the icon
    await off()
    await page.locator(`${sel} .av-hs-main`).focus()
    s = await rowState(page)
    check(`rows ${name} ${id}: focus on the row keeps the height, shows the icon`, heightsOk(s) && s.opacity[id] === '1', { h: s.heights, o: s.opacity[id] })
    await page.locator(`${sel} .av-hs-diff`).focus()
    s = await rowState(page)
    check(`rows ${name} ${id}: focus on the icon keeps the height, shows it`, heightsOk(s) && s.opacity[id] === '1', { h: s.heights, o: s.opacity[id] })
    // View of the row (viewing), Diff with it (before, current after)
    await page.locator(`${sel} .av-hs-main`).click()
    await historyIs(page, 'ready')
    await page.waitForTimeout(100)
    s = await rowState(page)
    check(`rows ${name} ${id}: viewing keeps every height`, heightsOk(s), s.heights)
    await page.locator(`${sel}`).hover()
    await page.locator(`${sel} .av-hs-diff`).click()
    await page.waitForFunction((v) => window.viewer.state().history?.from === v && window.viewer.state().history?.status === 'ready', id)
    await page.waitForTimeout(100)
    s = await rowState(page)
    check(`rows ${name} ${id}: Diff with current keeps every height`, heightsOk(s), s.heights)
  }
  // Diff of two past versions (the range marked)
  await page.evaluate(() => window.viewer.openHistory({ from: 'nomsg', version: 'long' }))
  await historyIs(page, 'ready')
  await page.waitForTimeout(100)
  const s = await rowState(page)
  check(`rows ${name}: Diff of two past versions keeps every height`, heightsOk(s), s.heights)
  await page.evaluate(() => window.viewer.closeHistory())
  await historyIs(page, undefined)
}
async function rows() {
  for (const [name, touch, theme] of [
    ['light', false, 'light'],
    ['hover:none', true, 'light'],
    ['dark', false, 'dark'],
  ]) {
    // hover: none: a touch screen (Chrome then matches `(hover: none)`; the CDP media feature alone does not)
    const { page, context, errors } = await open('history=1&historyDelay=0', 'example=openapi', undefined, touch ? { hasTouch: true } : {})
    if (touch) {
      const cdp = await context.newCDPSession(page)
      await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }] })
      check('rows hover:none: (hover: none) matches', await page.evaluate(() => matchMedia('(hover: none)').matches))
    }
    await page.evaluate((t) => window.viewer.setTheme(t), theme)
    await page.evaluate((e) => window.viewer.navigate({ entry: e }), PET)
    await linesDrawn(page)
    await rowsScenario(page, name, touch)
    check(`rows ${name}: no console errors`, !errors.length, errors.join(' | '))
    await context.close()
  }
}

// ------------------------------------------------------------------------------------------------ focus after exit
const focusInfo = (page) =>
  page.evaluate(() => {
    const a = document.activeElement
    return {
      shown: !!a && a !== document.body && a.getClientRects().length > 0,
      what: a === document.body ? 'BODY' : `${a.tagName}.${a.className} ${a.dataset.tab ?? ''}`,
      table: !!a?.closest?.('.av-ovt'),
    }
  })
/**
 * the stack's entry at the top of its view, px of it above the view's top, and the line at the top (key@px below the
 * view's top): the place by line, as the restore keeps it (the lines above it in the entry may be measured anew)
 */
const stackTop = (page) =>
  page.evaluate(() => {
    const vp = document.querySelector('.av-stackpane .lb-vp')
    const top = vp.getBoundingClientRect().top
    const sec = [...vp.querySelectorAll('.av-stk-i[data-id]')]
      .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
      .find((x) => x.getBoundingClientRect().bottom > top + 1)
    const r = vp.getBoundingClientRect()
    const line = document.elementFromPoint(r.left + 200, r.top + 30)?.closest('[data-k]')
    return {
      id: sec?.dataset.id,
      into: sec ? Math.round(top - sec.getBoundingClientRect().top) : 0,
      line: line ? `${line.dataset.k}@${Math.round(line.getBoundingClientRect().top - top)}` : undefined,
    }
  })
async function focus() {
  // the Overview: its History-only column, a version viewed, exit
  let { page, context } = await open('history=1&historyDelay=0', 'example=openapi')
  await listed(page)
  await page.locator('.av-expane li.av-hs-i[data-v="v1.5.0"] .av-hs-main').click()
  await historyIs(page, 'ready')
  await page.locator('.av-hb-exit').click()
  await historyIs(page, undefined)
  await page.waitForTimeout(400)
  let f = await focusInfo(page)
  check('focus: the Overview exit leaves the focus on the table', f.shown && f.table, f.what)
  await context.close()
  // the stacked pane: a column's History tab, a version viewed, the bar's exit
  ;({ page, context } = await open('history=1&historyDelay=0&layout=stacked&examples=sidebar', 'example=openapi'))
  await page.evaluate((e) => window.viewer.navigate({ entry: e }), PET)
  await page.waitForSelector('.av-stk-ex [role="tab"][data-tab="history"]', { timeout: 60000 })
  await page.locator('.av-stk-ex [role="tab"][data-tab="history"]').first().click()
  await page.waitForSelector('.av-stk-ex li.av-hs-i')
  await page.locator('.av-stk-ex li.av-hs-i[data-v="v1.5.0"] .av-hs-main').first().click()
  await historyIs(page, 'ready')
  await page.locator('.av-stackpane > .av-hb .av-hb-exit').click()
  await historyIs(page, undefined)
  await page.waitForTimeout(800)
  f = await focusInfo(page)
  check('focus: the stacked exit leaves the focus on a shown History tab', f.shown && f.what.includes('history'), f.what)
  const opened = await page.$$eval('.av-stk-i', (ss) => ss.filter((x) => x.querySelector('.av-stk-h')?.getAttribute('aria-expanded') === 'true').map((x) => x.dataset.id))
  check('stacked: the entries open before history mode are open after it', opened.includes(PET), opened.join())
  // the stack's place (D-14, T-34): two more entries open, scrolled into them, history mode and back by the API
  await page.$$eval('.av-stk-h[aria-expanded="false"]', (hs) => hs.slice(0, 2).forEach((h) => h.click()))
  await page.waitForTimeout(800)
  const start = await stackTop(page)
  await page.mouse.move(500, 500)
  await page.mouse.wheel(0, 1500)
  await page.waitForTimeout(800)
  const was = await stackTop(page)
  await page.evaluate((e) => window.viewer.openHistory({ entry: e, version: 'v1.5.0' }), PET)
  await historyIs(page, 'ready')
  await page.evaluate(() => window.viewer.closeHistory())
  await historyIs(page, undefined)
  await page.waitForTimeout(1500)
  const now = await stackTop(page)
  check(
    'stacked: after the exit the stack is where it was (the same entry at the top, the same line at the same px)',
    !!was.id && (was.id !== start.id || was.into !== start.into) && was.id === now.id &&
      (was.line ? was.line === now.line : Math.abs(was.into - now.into) <= 4),
    { was, now },
  )
  await context.close()
}

// ------------------------------------------------------------------------------------------------ perf (T-43)
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
async function perf() {
  const { page, context, errors } = await open('history=1&historyDelay=0', 'example=big-2000', { width: 1440, height: 900 })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  const heap = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    const m = await cdp.send('Performance.getMetrics')
    return m.metrics.find((x) => x.name === 'JSHeapUsedSize').value / 1048576
  }
  // the first operation of the outline
  await page.waitForSelector('.av-o-entry')
  await page.locator('.av-o-entry').first().click()
  await linesDrawn(page)
  const entry = await page.evaluate(() => window.viewer.state().entry)
  /** a call timed to the first line of the document it loads (a line not drawn before the call) */
  const timed = (call) =>
    page.evaluate(async (c) => {
      for (const el of document.querySelectorAll('.av-lines .lb-pane > [data-k]')) el.dataset.old = '1'
      const t0 = performance.now()
      const v = window.viewer
      const p = c.kind === 'open' ? v.openHistory(c.route) : v.closeHistory()
      const done = () =>
        (c.kind === 'open' ? v.state().history?.status === 'ready' : !v.state().history) &&
        !!document.querySelector('.av-lines .lb-pane > [data-k]:not([data-old])')
      await new Promise((r) => {
        const tick = () => (done() ? r() : requestAnimationFrame(tick))
        tick()
      })
      const ms = performance.now() - t0
      await p
      return ms
    }, call)
  const t = { view: [], diff: [], restore: [] }
  let first
  let switches = 0
  for (let i = 0; i < RUNS; i++) {
    t.view.push(await timed({ kind: 'open', route: { version: 'base' } }))
    if (++switches === 1) first = await heap()
    t.diff.push(await timed({ kind: 'open', route: { from: 'base' } }))
    switches++
    t.restore.push(await timed({ kind: 'close' }))
    switches++
  }
  const last = await heap()
  const m = { view: median(t.view), diff: median(t.diff), restore: median(t.restore) }
  console.log(`perf big-2000 ${entry}: View ${m.view.toFixed(0)} ms, Diff ${m.diff.toFixed(0)} ms, restore ${m.restore.toFixed(0)} ms (medians of ${RUNS})`)
  console.log(`perf heap after the first switch ${first.toFixed(1)} MB, after ${switches} switches ${last.toFixed(1)} MB`)
  check('perf: View to first lines ≤ 400 ms', m.view <= 400, m.view.toFixed(0))
  check('perf: Diff to first lines ≤ 800 ms', m.diff <= 800, m.diff.toFixed(0))
  check('perf: restore to first lines ≤ 800 ms', m.restore <= 800, m.restore.toFixed(0))
  check('perf: heap within +10 MB of the first switch', last - first <= 10, (last - first).toFixed(1))
  check('perf: no console errors', !errors.length, errors.join(' | '))
  await context.close()
}

for (const [name, fn] of Object.entries({ flow, rows, focus, perf })) {
  if (ONLY && ONLY !== name) continue
  try {
    await fn()
  } catch (e) {
    check(`${name}: ran to the end`, false, String(e.message).split('\n')[0])
  }
}
await browser.close()
server?.close()
console.log(fails.length ? `\n${fails.length} failed` : '\nall passed')
process.exit(fails.length ? 1 : 0)
