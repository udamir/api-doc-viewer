// Resize regression check of the examples' handles in Chrome, over the built Storybook (as test/ui): the example
// column's divider (examples 'block' beside inline lines), an example block's bottom edge (a block after its section)
// and the examples sidebar's inner edge, dragged with real pointer input over several sizes (and the divider moved with
// ← / →). Checked after every frame that was painted:
//   - every example column in view is fully drawn: it has its example, and the example (where its sticky placement
//     puts it) is inside its column, never cut at its section's lines (the spacer that grows the section is there in
//     the same frame);
//   - a column ends where its section ends: at the bottom of its spacer row, when that row is drawn;
//   - the line at the top of the view stays where it was (the same line, within 1 px);
//   - the scrollbar follows: the preview's box spans the rows in view, the thumb is inside its track;
//   - the size followed the pointer (the drag did not stop after its first frame);
// and once the drag is over, the content's height is the one the lines settle at once every line was drawn at the new
// width (scrolled to the end and back) within 3 %: the minimap's marks are not placed by estimates.
//
// usage: node test/perf/resize-check.mjs [--no-build]   BASE=<storybook url> checks a running Storybook instead
// Exit code 1 when a scenario fails. Playwright: the playwright-core devDependency (or PLAYWRIGHT=<path>), Chrome.
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { ROOT } from './demo-page.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const STATIC = path.join(ROOT, 'storybook-static')

// ------------------------------------------------------------------------------------------------ the Storybook
function newest(dir) {
  let t = 0
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
  }
  return t
}
let server
let base = process.env.BASE
if (!base) {
  if (!process.argv.includes('--no-build')) {
    const built = fs.existsSync(path.join(STATIC, 'index.json')) ? fs.statSync(path.join(STATIC, 'index.json')).mtimeMs : 0
    const src = Math.max(...['src', 'stories', '.storybook'].map((d) => newest(path.join(ROOT, d))))
    if (src > built) {
      console.log('building Storybook (sources are newer than storybook-static)…')
      execSync('pnpm -s build-storybook --quiet', { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] })
    }
  }
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
  server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const f = path.join(STATIC, path.normalize(u === '/' ? '/index.html' : u))
    if (!f.startsWith(STATIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return void res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
    fs.createReadStream(f).pipe(res)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
}

// ------------------------------------------------------------------------------------------------ in the page
/** a monitor that checks the view after every painted frame (a task queued from the frame runs after its paint) */
function monitor() {
  const m = (window.__rz = { on: false, frames: 0, partial: 0, blank: 0, span: 0, anchor: 0, bar: 0, sizes: new Set(), at: [] })
  const note = (what) => m.at.length < 8 && m.at.push(`frame ${m.frames}: ${what}`)
  const vpOf = () => document.querySelector('.lb-main > .lb-vp, .lb-vp')
  /** the line at the top of the view: a line row with what it draws after it (a column's spacer, a block) */
  const topLine = () => {
    const vp = vpOf()
    if (!vp) return undefined
    const t = vp.getBoundingClientRect().top
    const lines = new Map()
    for (const e of vp.querySelectorAll('.lb-pane > [data-k]')) {
      const k = e.dataset.k.replace(/:(sub|ex)$/, '')
      const r = e.getBoundingClientRect()
      const l = lines.get(k)
      if (l) l.bottom = Math.max(l.bottom, r.bottom)
      else lines.set(k, { key: k, top: r.top, bottom: r.bottom })
    }
    const l = [...lines.values()].find((x) => x.bottom > t + 1)
    return l && { key: l.key, off: l.top - t }
  }
  m.anchorNow = () => (m.top = topLine())
  const check = () => {
    if (!m.on) return
    m.frames++
    const vh = innerHeight
    let partial = false
    let blank = false
    for (const c of document.querySelectorAll('.lb-xcol')) {
      const r = c.getBoundingClientRect()
      if (!r.height || r.bottom < 0 || r.top > vh) continue
      const inner = c.firstElementChild
      if (!inner || !inner.textContent.trim()) {
        blank = true
        note(`an empty column (${c.getAttribute('aria-label')})`)
        continue
      }
      const ty = new DOMMatrixReadOnly(getComputedStyle(inner).transform).m42
      if (inner.offsetHeight + ty > c.clientHeight + 1) {
        partial = true
        note(`${c.getAttribute('aria-label')} cut: column ${c.clientHeight}px, example ${inner.offsetHeight}px at ${ty.toFixed(0)}`)
      }
      // the column ends with its section: at the bottom of its spacer row (the first one under its top; drawn when
      // the section's last line is)
      const ends = [...c.closest('.lb-pane').querySelectorAll(':scope > .lb-xsp')].map((e) => e.getBoundingClientRect().bottom).filter((y) => y > r.top + 1)
      if (ends.length && Math.abs(Math.min(...ends) - r.bottom) > 1.5) {
        m.span++
        note(`${c.getAttribute('aria-label')} ends at ${r.bottom.toFixed(1)}, its section at ${Math.min(...ends).toFixed(1)}`)
      }
    }
    for (const b of document.querySelectorAll('.lb-xb')) {
      const r = b.getBoundingClientRect()
      if (r.bottom < 0 || r.top > vh) continue
      if (!b.textContent.trim() || !r.height) {
        blank = true
        note('an empty example block')
      }
    }
    if (partial) m.partial++
    if (blank) m.blank++
    // the line at the top of the view stays
    const t = topLine()
    if (m.top && t && (t.key !== m.top.key || Math.abs(t.off - m.top.off) > 1)) {
      m.anchor++
      note(`top line ${m.top.key}@${m.top.off.toFixed(1)} → ${t.key}@${t.off.toFixed(1)}`)
    }
    // the scrollbar: the preview's box over its rows, a thumb inside its track
    const vp = vpOf()
    const mm = vp?.parentElement.querySelector(':scope > .lb-mm')
    const th = mm?.querySelector('.lb-mm-th')
    if (mm && th && !mm.classList.contains('lb-mm-none')) {
      const a = mm.getBoundingClientRect()
      const h = th.getBoundingClientRect()
      const g = vp.__scroller?.minimap?.geometry
      const bad = g ? Math.abs(h.top - a.top - g.boxTop) > 1 || Math.abs(h.height - g.boxH) > 1 : h.top < a.top - 1 || h.bottom > a.bottom + 1
      if (bad) {
        m.bar++
        note('the scrollbar thumb off its place')
      }
    }
    const col = document.querySelector('.lb-xcol')
    const side = document.querySelector('.lb-exs')
    const blk = document.querySelector('.lb-xb')
    m.sizes.add(col ? col.clientWidth : side ? side.clientWidth : blk ? blk.clientHeight : 0)
    requestAnimationFrame(() => setTimeout(check, 0))
  }
  m.start = () => {
    Object.assign(m, { on: true, frames: 0, partial: 0, blank: 0, span: 0, anchor: 0, bar: 0, sizes: new Set(), at: [] })
    m.anchorNow()
    requestAnimationFrame(() => setTimeout(check, 0))
  }
  m.stop = () => {
    m.on = false
    return { frames: m.frames, partial: m.partial, blank: m.blank, span: m.span, anchor: m.anchor, bar: m.bar, sizes: m.sizes.size, at: m.at }
  }
}

// ------------------------------------------------------------------------------------------------ scenarios
const S = (id) => `${base}/iframe.html?id=components-examples-placed--${id}&viewMode=story`
const SCEN = [
  { name: 'column divider, short document', story: 'block-dark', handle: '.lb-xdiv', axis: 'x' },
  { name: 'column divider, tall document at its top', story: 'column-tall', handle: '.lb-xdiv', axis: 'x' },
  { name: 'column divider, tall document scrolled into its request', story: 'column-tall', handle: '.lb-xdiv', axis: 'x', scroll: 260 },
  { name: 'column divider, tall document scrolled to its response', story: 'column-tall', handle: '.lb-xdiv', axis: 'x', scroll: 'end' },
  { name: 'column divider, ← / →', story: 'column-tall', handle: '.lb-xdiv', keys: true, scroll: 260 },
  { name: 'column divider, a long example', story: 'block-long', handle: '.lb-xdiv', axis: 'x' },
  { name: 'block height handle', story: 'block-height', handle: '.lb-xrz', axis: 'y' },
  { name: 'sidebar width handle', story: 'sidebar-width', handle: '.lb-exs-rz', axis: 'x' },
]

const settle = (page, ms = 250) => page.waitForTimeout(ms)
/** the content's height and the scroll position (the view's own scroller) */
const total = (page) =>
  page.evaluate(() => {
    const sc = document.querySelector('.lb-vp')?.__scroller
    return sc ? { h: sc.content.height(), y: sc.y, max: sc.max } : undefined
  })

async function run(browser, s) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.addInitScript(monitor)
  await page.goto(S(s.story))
  await page.waitForSelector(`${s.handle}`, { state: 'attached', timeout: 30000 })
  await page.evaluate(() => document.fonts?.ready)
  await settle(page, 400)
  if (s.scroll !== undefined)
    await page.evaluate((y) => {
      const sc = document.querySelector('.lb-vp').__scroller
      sc.scrollTo(y === 'end' ? 1e9 : y)
      sc.flush()
    }, s.scroll)
  // every line drawn once (measured) and back: the heights after the drag are compared with these lines measured again
  await page.evaluate(async (y) => {
    const sc = document.querySelector('.lb-vp')?.__scroller
    if (!sc) return
    for (let t = 0; t <= sc.max + 400; t += 200) {
      sc.scrollTo(t)
      sc.flush()
      await new Promise((res) => requestAnimationFrame(res))
    }
    sc.scrollTo(y === undefined ? 0 : y === 'end' ? 1e9 : y)
    sc.flush()
  }, s.scroll)
  await settle(page)
  const out = { scenario: s.name }
  // a handle in view
  const box = await page.evaluate((sel) => {
    // inside the view (a column runs on below its viewport)
    const v = (document.querySelector('.lb-vp') ?? document.body).getBoundingClientRect()
    const lo = Math.max(v.top, 0) + 20
    const hi = Math.min(v.bottom, innerHeight) - 20
    const el = [...document.querySelectorAll(sel)].find((e) => {
      const r = e.getBoundingClientRect()
      return r.width && r.height && r.bottom > lo + 20 && r.top < hi - 20
    })
    if (!el) return undefined
    el.setAttribute('data-rz', '1')
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: (Math.max(r.top, lo) + Math.min(r.bottom, hi)) / 2 }
  }, s.handle)
  if (!box) {
    await page.close()
    return { ...out, ok: false, error: `no ${s.handle} in view` }
  }
  await page.evaluate(() => window.__rz.start())
  if (s.keys) {
    await page.evaluate(() => document.querySelector('[data-rz]').focus({ preventScroll: true }))
    for (const k of [...Array(8).fill('ArrowLeft'), ...Array(14).fill('ArrowRight'), ...Array(6).fill('ArrowLeft')]) {
      await page.keyboard.press(k)
      await page.waitForTimeout(34)
    }
  } else {
    const at = (d) => (s.axis === 'x' ? [box.x + d, box.y] : [box.x, box.y + d])
    await page.mouse.move(...at(0))
    await page.mouse.down()
    const path = s.axis === 'x' ? [-60, -120, -200, -280, -200, -80, 40, 160, 240, 120, 0] : [40, 100, 180, 260, 180, 60, -40, -80, 0]
    let d = 0
    for (const to of path) {
      // small steps, a frame apart (each a frame of the drag)
      for (let k = 1; k <= 6; k++) {
        await page.mouse.move(...at(d + ((to - d) * k) / 6))
        await page.waitForTimeout(17)
      }
      d = to
    }
    await page.mouse.up()
  }
  await settle(page, 400)
  const r = await page.evaluate(() => window.__rz.stop())
  Object.assign(out, r)
  // the content's height now, and once every line was drawn at this width (to the end and back to where it was)
  const now = await total(page)
  if (now) {
    await page.evaluate(async () => {
      const sc = document.querySelector('.lb-vp').__scroller
      const y = sc.y
      for (let t = 0; t <= sc.max + 400; t += 200) {
        sc.scrollTo(t)
        sc.flush()
        await new Promise((res) => requestAnimationFrame(res))
      }
      sc.scrollTo(y)
      sc.flush()
    })
    await settle(page)
    const done = await total(page)
    out.heightNow = Math.round(now.h)
    out.heightSettled = Math.round(done.h)
    out.heightOff = +((Math.abs(done.h - now.h) / done.h) * 100).toFixed(2)
  }
  out.pageErrors = errors.length
  out.ok = out.frames > 10 && !out.partial && !out.blank && !out.span && !out.anchor && !out.bar && out.sizes > 4 && !errors.length && !(out.heightOff > 3)
  if (!out.at.length) delete out.at
  await page.close()
  return out
}

const browser = await chromium.launch({ channel: 'chrome' })
const results = []
try {
  for (const s of SCEN) {
    const r = await run(browser, s).catch((e) => ({ scenario: s.name, ok: false, error: String(e.message).split('\n')[0] }))
    results.push(r)
    console.log(JSON.stringify(r))
  }
} finally {
  await browser.close()
  server?.close()
}
const bad = results.filter((r) => !r.ok)
const sum = (k) => results.reduce((n, r) => n + (r[k] ?? 0), 0)
console.log(
  `\n${results.length} resize scenarios: ${results.length - bad.length} passed, ${bad.length} failed; ${sum('frames')} frames: ${sum('partial')} partial, ${sum('blank')} blank, ${sum('span')} short columns, ${sum('anchor')} top line moved, ${sum('bar')} scrollbar off`,
)
if (bad.length) process.exitCode = 1
