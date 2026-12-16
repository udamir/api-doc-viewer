// UI regression tests over the built Storybook: every story opened in Chrome, its rendered DOM normalized to text and
// compared with the baselines under test/ui/__snapshots__ (DOM snapshots, not pixels: fonts and antialiasing differ
// between machines, the DOM does not). Also: the global toolbar variants over a stable sample of stories, and
// interaction scenarios (toggles, switches, Show more, folds, dropdowns, stacked entries, expand / collapse, next change).
//
// usage: node test/ui/run.mjs [--update] [--only default|variants|interactions] [--filter <text>] [--jobs N]
//                                [--no-build] [--shots]
//   --update      write the baselines instead of comparing
//   --filter      only the cases whose story id contains the text (with --update: the other baselines are kept)
//   --shots       also save a screenshot of every case under test/ui/__shots__ (not compared, not committed: a report)
// Baselines: test/ui/__snapshots__/<default|variants|interactions>/<file>.txt, one `### <case>` section per case: the
// story's DOM as text, one line per line row (a pane's rows, stack bars, outline entries) and per block element, `<`
// plus sorted classes and attributes (`<span>` is written `<`), `</>` to close. Each snapshot of a case (its first
// render, every step, every scrolled pane) keeps its lines in full up to a byte budget, then one hash per 50 lines.
// Steps (test/ui/cases.mjs): `click` / `focus` (+ `key`, `type`), `pane` + `scroll` (px), `resize` (the viewport's width),
// `check` (an in-page report of page.js, with `record: name` to remember it or `same: name` to compare it with one, and
// `expect: [text, …]`: lines the report must contain, else a `! expected` line), `key` alone (pressed where the focus is).
// A scenario's `omit` (a selector): those elements are left out of its snapshots, one marker line each (a part the
// case is not about whose drawing depends on timing). `keepPlace: true`: the report of every line a step adds in a live
// story (it scrolls the lines through) leaves them where they were, not at the top (a case about the place, T-23).
// A scenario's `touch: true` runs it in a context with `hasTouch: true` (Chrome then reports `(pointer: coarse)` and
// `(hover: none)`; clicks are taps): the case records `! pointer not coarse` when the media query does not match, and
// `touch: false` records `! pointer not fine` when it does (a case about the fine pointer, T-20). Cases without `touch`
// run in the default context as before.
// A step `tabs: n` (with `from`, a selector to focus first) presses Tab n times and writes where the focus is after each
// press (page.js focus()), no snapshot; `forbid: [text, …]` on a check or a `tabs` step writes `! forbidden "text" in …` for
// each text found in a line of its report.
// Playwright: PLAYWRIGHT=<path to playwright-core/index.mjs>; default: the playwright-core devDependency, else
// /private/tmp/p084/node_modules/playwright-core/index.mjs. Chrome: the installed Google Chrome (channel 'chrome'),
// no browser download.
import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_OMIT, SCENARIOS, VARIANTS, variantStories } from './cases.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const STATIC = path.join(ROOT, 'storybook-static')
const SNAP = path.join(ROOT, 'test/ui/__snapshots__')
const SHOTS = path.join(ROOT, 'test/ui/__shots__')
const LOCAL_PLAYWRIGHT = '/private/tmp/p084/node_modules/playwright-core/index.mjs'
/**
 * Size of a stored case: its lines are kept in full up to BUDGET bytes, the rest as one hash per CHUNK lines (a
 * difference there is still caught, and the report shows the current lines of that chunk). The variants repeat
 * stories of the default run, so they keep less in full.
 */
const BUDGET = { default: 24000, interactions: 12000, variants: 8000 }
// UI_FULL=1: every line in full (a report that compares two builds line by line; not for baselines)
if (process.env.UI_FULL) for (const k of Object.keys(BUDGET)) BUDGET[k] = Number.POSITIVE_INFINITY
const CHUNK = 50

const argv = process.argv.slice(2)
const flag = (f) => argv.includes(f)
const opt = (f, d) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : d)
const UPDATE = flag('--update')
const ONLY = opt('--only')
const FILTER = opt('--filter')
const JOBS = Number(opt('--jobs', 6))
const SHOT = flag('--shots')

// ------------------------------------------------------------------------------------------------ build if needed
function newest(dir) {
  let t = 0
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
  }
  return t
}
if (!flag('--no-build')) {
  const built = fs.existsSync(path.join(STATIC, 'index.json')) ? fs.statSync(path.join(STATIC, 'index.json')).mtimeMs : 0
  const src = Math.max(...['src', 'stories', '.storybook', 'docs/.vitepress/examples'].map((d) => newest(path.join(ROOT, d))))
  if (src > built) {
    console.log('building Storybook (sources are newer than storybook-static)…')
    execSync('pnpm -s build-storybook --quiet', { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] })
  }
}

// ------------------------------------------------------------------------------------------------ static server
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
}
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const f = path.join(STATIC, path.normalize(u === '/' ? '/index.html' : u))
  if (!f.startsWith(STATIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
    res.writeHead(u === '/favicon.ico' ? 204 : 404).end()
    return
  }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}`

// ------------------------------------------------------------------------------------------------ cases
const index = JSON.parse(fs.readFileSync(path.join(STATIC, 'index.json'), 'utf8'))
const stories = Object.values(index.entries)
  // local private stories (a build made with AV_PRIVATE=1) have no baselines here: never compared or recorded
  .filter((e) => e.type === 'story' && !e.importPath.startsWith('./private/'))
  .sort((a, b) => (a.id < b.id ? -1 : 1))
const byId = new Map(stories.map((s) => [s.id, s]))
const fileOf = (s) =>
  s.importPath
    .replace(/^\.\/stories\//, '')
    .replace(/\.stories\.ts$/, '')
    .replace(/\//g, '__')
const isLive = (s) => s.importPath.startsWith('./stories/real/') || s.importPath.startsWith('./stories/shells/')
const isChanges = (s) => /changes|--s-|whole-operation|overview|components/.test(s.id) && !/--documentation$/.test(s.id)
const isDocs = (s) => !/--changes$/.test(s.id) && !/-changes-/.test(s.id)

const cases = []
if (!ONLY || ONLY === 'default')
  for (const s of stories) cases.push({ group: 'default', file: fileOf(s), key: s.id, story: s, omit: DEFAULT_OMIT[s.id] })
if (!ONLY || ONLY === 'variants')
  for (const s of variantStories(stories))
    for (const [name, v] of Object.entries(VARIANTS)) {
      if ((v.changesOnly && !isChanges(s)) || (v.docsOnly && !isDocs(s))) continue
      cases.push({ group: 'variants', file: name, key: s.id, story: s, globals: v.globals })
    }
if (!ONLY || ONLY === 'interactions')
  for (const sc of SCENARIOS) {
    const s = byId.get(sc.id)
    if (!s) {
      console.error(`interaction scenario: no story ${sc.id}`)
      process.exitCode = 1
      continue
    }
    cases.push({
      group: 'interactions',
      file: fileOf(s),
      key: s.id + (sc.name ? ` [${sc.name}]` : ''),
      story: s,
      globals: sc.globals,
      args: sc.args,
      omit: sc.omit,
      keepPlace: sc.keepPlace,
      touch: sc.touch,
      steps: sc.steps,
    })
  }
const todo = FILTER ? cases.filter((c) => c.key.includes(FILTER)) : cases

// ------------------------------------------------------------------------------------------------ browser
let pw = process.env.PLAYWRIGHT
if (!pw)
  try {
    await import('playwright-core')
    pw = 'playwright-core'
  } catch {
    pw = LOCAL_PLAYWRIGHT
  }
const { chromium } = await import(pw)
const browser = await chromium.launch({ channel: 'chrome', args: ['--font-render-hinting=none', '--disable-lcd-text'] })
/**
 * One browser context per worker: the viewer style is page-wide and kept in localStorage (a style set by one story
 * would reach the stories of every other page through the storage event), so every worker has its own storage and
 * every case starts with it empty.
 */
async function newContext(touch = false) {
  // en-US: what a story formats by locale (the History rows' dates) is the same on every machine
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'en-US',
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    ...(touch ? { hasTouch: true } : {}),
  })
  await context.addInitScript(() => {
    try {
      localStorage.clear()
      sessionStorage.clear()
    } catch {
      /* no storage */
    }
  })
  await context.addInitScript({ path: path.join(ROOT, 'test/ui/page.js') })
  return context
}

async function render(page, c) {
  const errors = []
  const onErr = (e) => errors.push('! page error: ' + String(e.message).split('\n')[0])
  const onConsole = (m) => {
    if (m.type() === 'error' || (m.type() === 'warning' && /^\[/.test(m.text())))
      errors.push(`! console ${m.type()}: ${m.text().split('\n')[0]}`)
  }
  page.on('pageerror', onErr)
  page.on('console', onConsole)
  const live = isLive(c.story)
  const url = `${BASE}/iframe.html?viewMode=story&id=${c.story.id}${c.globals ? '&globals=' + c.globals : ''}${c.args ? '&args=' + c.args : ''}`
  const out = []
  const maxMs = live ? 120000 : 20000
  try {
    // a case that resized the page leaves the next one at the default size
    if (page.viewportSize()?.width !== 1280) await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(url, { timeout: 60000 })
    const r = await page.evaluate((o) => window.__ui.ready(o), { live, maxMs })
    if (r === 'timeout') out.push('! not ready (timeout)')
    // the pointer a `touch` case is about (a context with `hasTouch` reports a coarse pointer)
    if (c.touch !== undefined) {
      const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
      if (c.touch && !coarse) out.push('! pointer not coarse')
      if (!c.touch && coarse) out.push('! pointer not fine')
    }
    out.push(...(await page.evaluate((o) => window.__ui.snap(o), c.omit)))
    if (live) await addScrolled(page, out, c.keepPlace)
    if (SHOT) await shot(page, c, 0)
    /** the outputs of checks remembered by `record` (compared by `same`) */
    const recorded = new Map()
    for (const [i, st] of (c.steps ?? []).entries()) {
      out.push(`## step ${i + 1}: ${st.name}`)
      // a resize: the page's viewport becomes `resize` x `height` (default 900; a shell at the page's width follows), then a snapshot (not
      // of every line: collecting them scrolls the panes, and the place reached must stay for the steps that follow)
      if (st.resize) {
        await page.setViewportSize({ width: st.resize, height: st.height ?? 900 })
        const q = await page.evaluate((o) => window.__ui.ready(o), { live, maxMs })
        if (q === 'timeout') out.push('! not quiet (timeout)')
        out.push(...(await page.evaluate((o) => window.__ui.snap(o), c.omit)))
        if (SHOT) await shot(page, c, i + 1)
        continue
      }
      // a scroll: a pane moved through its scroller by `scroll` px (as a wheel moves it), then a snapshot
      if (st.scroll) {
        const ok = await page.evaluate(
          ([sel, dy]) => {
            const sc = document.querySelector(sel)?.__scroller
            if (!sc) return false
            sc.scrollTo(sc.y + dy)
            sc.flush()
            return true
          },
          [st.pane, st.scroll],
        )
        if (!ok) out.push(`! no scroller ${st.pane}`)
        await page.evaluate((o) => window.__ui.ready(o), { live, maxMs })
        out.push(...(await page.evaluate((o) => window.__ui.snap(o), c.omit)))
        continue
      }
      // a check: what an in-page function reports (geometry the DOM snapshot leaves out), no action
      if (st.check) {
        const lines = await page.evaluate((n) => window.__ui[n](), st.check)
        // `expect`: texts the report must contain (a line holding each); a missing one is written as a `!` line, so the case differs
        for (const want of st.expect ?? []) if (!lines.some((l) => l.includes(want))) out.push(`! expected "${want}" in ${st.check}`)
        for (const bad of st.forbid ?? []) if (lines.some((l) => l.includes(bad))) out.push(`! forbidden "${bad}" in ${st.check}`)
        // `record`: remembered under its name (and written); `same`: only the verdict against the one remembered
        if (st.record) recorded.set(st.record, lines)
        if (st.same) {
          const was = recorded.get(st.same)
          if (!was) out.push(`! nothing recorded as ${st.same}`)
          else if (was.join('\n') === lines.join('\n')) out.push(`-- ${st.check} same as ${st.same}`)
          else out.push(`! ${st.check} differs from ${st.same}`, ...lines)
        } else out.push(...lines)
        continue
      }
      // Tab pressed `tabs` times from `from`: where the focus is after each press (no snapshot)
      if (st.tabs) {
        const from = page.locator(st.from).filter({ visible: true }).first()
        if (!(await from.count())) {
          out.push(`! no element ${st.from}`)
          continue
        }
        await from.focus()
        const seen = []
        for (let n = 1; n <= st.tabs; n++) {
          await page.keyboard.press(st.shift ? 'Shift+Tab' : 'Tab')
          await page.evaluate(() => window.__ui.frames?.(1))
          const at = await page.evaluate(() => window.__ui.focus())
          seen.push(...at.map((l) => l.replace('-- focus:', `-- ${st.shift ? 'shift+tab' : 'tab'} ${n}:`)))
        }
        for (const bad of st.forbid ?? []) if (seen.some((l) => l.includes(bad))) out.push(`! forbidden "${bad}" in the tab order`)
        for (const want of st.expect ?? []) if (!seen.some((l) => l.includes(want))) out.push(`! expected "${want}" in the tab order`)
        out.push(...seen)
        continue
      }
      // a key alone: pressed where the focus is (Escape in an open overlay), then a snapshot
      if (!st.click && !st.focus && st.key) {
        await page.keyboard.press(st.key)
        const q = await page.evaluate((o) => window.__ui.ready(o), { live, maxMs })
        if (q === 'timeout') out.push('! not quiet (timeout)')
        out.push(...(await page.evaluate((o) => window.__ui.snap(o), c.omit)))
        if (SHOT) await shot(page, c, i + 1)
        continue
      }
      const found = page
        .locator(st.click ?? st.focus)
        .filter({ visible: true })
        .nth(st.nth ?? 0)
      // `inner`: the part of the element the step clicks (a line's chevron, a clamp's Show more: only it opens or closes);
      // an element without that part is clicked itself
      const part = st.inner ? found.locator(st.inner).filter({ visible: true }).first() : undefined
      const loc = part && (await part.count()) ? part : found
      if (!(await loc.count())) {
        out.push(`! no element ${st.click ?? st.focus} #${st.nth ?? 0}`)
        continue
      }
      // a touch case taps (touch events, as a finger) where the others click
      if (st.click)
        await (c.touch ? loc.tap({ timeout: 5000 }) : loc.click({ timeout: 5000 })).catch((e) =>
          out.push((c.touch ? '! tap failed: ' : '! click failed: ') + e.message.split('\n')[0]),
        )
      if (st.focus) await loc.focus()
      if (st.key) await page.keyboard.press(st.key)
      if (st.type) await page.keyboard.type(st.type)
      const q = await page.evaluate((o) => window.__ui.ready(o), { live, maxMs })
      if (q === 'timeout') out.push('! not quiet (timeout)')
      out.push(...(await page.evaluate((o) => window.__ui.snap(o), c.omit)))
      if (live) await addScrolled(page, out, c.keepPlace)
      if (SHOT) await shot(page, c, i + 1)
    }
  } catch (e) {
    out.push('! failed: ' + String(e.message).split('\n')[0])
  }
  page.off('pageerror', onErr)
  page.off('console', onConsole)
  return [...errors, ...out]
}

/** a live viewer draws only the lines in view: every line of its open entry (or stack), by scrolling it */
async function addScrolled(page, out, keepPlace = false) {
  for (const sel of ['.av-lines', '.av-stackpane', '.av-embed-in']) {
    const rows = await page.evaluate(([s, k]) => window.__ui.scrolled(s, 4000, k), [sel, keepPlace])
    if (rows) out.push(`-- every line of ${sel} (scrolled): ${rows.length}`, ...rows)
  }
}

async function shot(page, c, step) {
  const dir = path.join(SHOTS, c.group, c.file)
  fs.mkdirSync(dir, { recursive: true })
  const name = c.key.replace(/[^\w.-]+/g, '_') + (step ? `.step${step}` : '') + '.png'
  await page.screenshot({ path: path.join(dir, name), fullPage: !isLive(c.story) }).catch(() => undefined)
}

// ------------------------------------------------------------------------------------------------ storage
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16)
/**
 * A case as stored: each of its snapshots (the first render, every step, every scrolled pane) keeps its lines in full up
 * to the budget, then one hash per CHUNK lines.
 */
function compact(lines, group) {
  const out = []
  let bytes = 0
  let hashed = []
  let from = 0
  const flush = (i) => {
    if (hashed.length) out.push(`#hash lines ${from + 1}-${i} ${sha(hashed.join('\n'))}`)
    hashed = []
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (l.startsWith('## ') || l.startsWith('-- every line')) {
      flush(i)
      bytes = 0
    }
    if ((bytes += l.length + 1) <= BUDGET[group]) {
      out.push(l)
      continue
    }
    if (!hashed.length) from = i
    hashed.push(l)
    if (hashed.length === CHUNK) flush(i + 1)
  }
  flush(lines.length)
  return out
}
const HEAD = '### '
function readFile(f) {
  const m = new Map()
  if (!fs.existsSync(f)) return m
  let cur
  for (const l of fs.readFileSync(f, 'utf8').split('\n')) {
    if (l.startsWith(HEAD)) m.set(l.slice(HEAD.length), (cur = []))
    else if (cur && l !== '') cur.push(l)
  }
  return m
}
function writeFile(f, m) {
  fs.mkdirSync(path.dirname(f), { recursive: true })
  const keys = [...m.keys()].sort()
  fs.writeFileSync(f, keys.map((k) => HEAD + k + '\n' + m.get(k).join('\n') + '\n').join('\n'))
}
const snapPath = (c) => path.join(SNAP, c.group, c.file + '.txt')

/** the differing part of two cases: common head and tail cut, the middle of both shown (current lines for a hashed chunk) */
function diff(base, cur, full) {
  let a = 0
  while (a < base.length && a < cur.length && base[a] === cur[a]) a++
  let b = 0
  while (b < base.length - a && b < cur.length - a && base[base.length - 1 - b] === cur[cur.length - 1 - b]) b++
  const show = (l) => (l.length > 400 ? l.slice(0, 400) + '…' : l)
  const out = [`  @@ line ${a + 1}: ${base.length - a - b} baseline line(s) → ${cur.length - a - b} current line(s)`]
  const del = base.slice(a, base.length - b)
  const add = cur.slice(a, cur.length - b)
  for (const l of del.slice(0, 12)) out.push('  - ' + show(l))
  if (del.length > 12) out.push(`  - … ${del.length - 12} more`)
  for (const l of add.slice(0, 12)) {
    const m = /^#hash lines (\d+)-(\d+)/.exec(l)
    if (m) out.push(`  + ${l}  (now: ${show(full[Number(m[1]) - 1] ?? '')} …)`)
    else out.push('  + ' + show(l))
  }
  if (add.length > 12) out.push(`  + … ${add.length - 12} more`)
  return out
}

// ------------------------------------------------------------------------------------------------ run
const t0 = Date.now()
const results = new Map()
let next = 0
let done = 0
async function worker() {
  // the default context, and one with touch (made when a touch case comes up): each with its own storage
  const contexts = new Map()
  const pages = new Map()
  const pageFor = async (touch) => {
    const k = touch === true
    if (!contexts.has(k)) contexts.set(k, await newContext(k))
    if (!pages.has(k)) pages.set(k, await contexts.get(k).newPage())
    return [k, pages.get(k)]
  }
  while (next < todo.length) {
    const c = todo[next++]
    const [k, page] = await pageFor(c.touch)
    const lines = await render(page, c)
    results.set(c, lines)
    if (++done % 100 === 0) console.log(`  ${done}/${todo.length} (${Math.round((Date.now() - t0) / 1000)} s)`)
    // a fresh page now and then: the live viewer's workers and the story module graph are let go
    if (done % 50 === 0 || isLive(c.story)) {
      await page.close()
      pages.set(k, await contexts.get(k).newPage())
    }
  }
  for (const context of contexts.values()) await context.close()
}
console.log(`${todo.length} cases (${stories.length} stories) on ${BASE}, ${JOBS} pages`)
await Promise.all(Array.from({ length: Math.min(JOBS, todo.length) }, worker))
await browser.close()
server.close()
const secs = ((Date.now() - t0) / 1000).toFixed(1)

const files = new Map()
for (const c of todo) {
  const f = snapPath(c)
  if (!files.has(f)) files.set(f, [])
  files.get(f).push(c)
}
if (UPDATE) {
  // a full update rewrites the groups it ran (files of removed stories go); a filtered one only touches its cases
  if (!FILTER) for (const g of new Set(todo.map((c) => c.group))) fs.rmSync(path.join(SNAP, g), { recursive: true, force: true })
  for (const [f, cs] of files) {
    const m = FILTER ? readFile(f) : new Map()
    for (const c of cs) m.set(c.key, compact(results.get(c), c.group))
    writeFile(f, m)
  }
  console.log(`baselines written: ${todo.length} cases in ${files.size} files, ${secs} s`)
} else {
  let bad = 0
  let missing = 0
  const report = []
  for (const [f, cs] of files) {
    const base = readFile(f)
    for (const c of cs) {
      const full = results.get(c)
      const cur = compact(full, c.group)
      const b = base.get(c.key)
      if (!b) {
        missing++
        report.push(`NEW ${c.group} ${c.key} (no baseline)`)
        continue
      }
      if (b.join('\n') === cur.join('\n')) continue
      bad++
      report.push(`DIFF ${c.group} ${c.key}${c.globals ? ' globals=' + c.globals : ''}`, ...diff(b, cur, full))
    }
    // baselines of stories that no longer exist (only when every case of the group ran)
    if (!FILTER)
      for (const k of base.keys())
        if (!cs.some((c) => c.key === k)) {
          report.push(`GONE ${path.relative(SNAP, f)} ${k}`)
          bad++
        }
  }
  if (!FILTER) {
    const ran = new Set([...files.keys()])
    for (const g of new Set(todo.map((c) => c.group))) {
      const dir = path.join(SNAP, g)
      if (fs.existsSync(dir))
        for (const f of fs.readdirSync(dir))
          if (!ran.has(path.join(dir, f))) {
            report.push(`GONE ${g}/${f} (no story uses it)`)
            bad++
          }
    }
  }
  console.log(report.join('\n'))
  console.log(`${todo.length} cases: ${todo.length - bad - missing} same, ${bad} different, ${missing} without a baseline; ${secs} s`)
  if (bad || missing) process.exitCode = 1
}
