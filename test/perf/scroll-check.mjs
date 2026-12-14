// Fast-scroll regression check of the live viewer in Chrome: open a long entry (single pane and stacked pane, worker and
// `worker: false`), scroll it fast with real input (large wheel deltas, PageDown spam, End / Home, a drag of the minimap's
// thumb, jumps) and check on every animation frame that the pane's viewport is covered by drawn lines (no blank band
// beyond a tolerance) and that stacked entries do not cover one another, then that the first line's top is where it
// was before any scroll once the pane is back at the top.
//
// Also: every scrollbar of the page spans its pane's viewport (track height == viewport height), before and after.
// A thin ('standard') bar shows exactly while its content overflows the view, and takes no room while hidden (every
// frame); a short entry's bar is hidden, shown when the entry is expanded past the view, hidden when it is collapsed.
// Stacked with examples per entry (examples=sidebar; documentation and comparisons, whose columns show the examples
// made from the schema too): in every frame each examples column in view is inside its entry's
// lines (8 px in) and at the top of the viewport (8 px down) while its entry spans it, within 1 px of where the lines
// drawn in that frame put it.
// Examples 'block' beside each section (documentation and inline changes): in every frame each column in view spans
// its section (its top on the first line of its section, its bottom on the section's end) and its example is inside it:
// at the top of the viewport while the section spans it, at the section's top above, pushed up by its end; an example
// taller than the viewport covers the viewport while the section does (it moves with the lines until its end is in
// view). Those scenarios also step through the changes (n / p), drag the column's divider, resize the window and fold
// unchanged fields while the monitor runs.
//
// usage: node test/perf/scroll-check.mjs [dir=docs/.vitepress/dist] [only=<scenario name part>] [tolerance=40] [docs=1]
//                                          [scroll=preview|standard]
//   scroll     the panes' scrollbar for the run (default: each shell's default, 'preview' in the viewer); with a width:
//              scroll=standard:12
//   dir        the built portal to serve (pnpm docs:build), at its base path: its demo page (/demo) for the demo
//              scenarios; BASE=<url> checks a running demo page instead (pnpm dev:
//              http://localhost:5173/api-doc-viewer/demo)
//   docs=1     also the docs portal's live viewers (on the built portal of dir; docsDir=<dir> is the same option)
//   tolerance  the largest blank run (px) a frame may show (gaps between stacked entries are smaller)
//   EXTRA_Q    (environment) more demo parameters for every demo scenario, e.g. EXTRA_Q=wordDiff=1
// Exit code 1 when a scenario shows a blank frame or a top offset. Playwright: the playwright-core devDependency (or
// PLAYWRIGHT=<path>), Chrome (channel 'chrome').
import fs from 'node:fs'
import path from 'node:path'
import { DOCS_BASE, DOCS_DIST, ROOT, serve } from './demo-page.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const arg = Object.fromEntries(process.argv.slice(2).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
const TOL = Number(arg.tolerance ?? 40)

// ---------------------------------------------------------------------------------------------- in the page
/** installed in every page: a frame monitor that samples the pane's viewport after every frame */
function monitor() {
  const LINE = '[data-k], .ph, .lb-cols, .av-stk-h, .av-stk-g, .av-stk-title, .lb-legend, .av-stk-wait, .lb-ph, .av-stk-sp'
  const m = (window.__cov = { on: false, frames: 0, blank: 0, overlap: 0, worst: 0, worstAt: '', sel: '', maxY: 0, mmBlank: 0, mmWorst: 0, mmAt: '', col: 0, colBad: 0, colWorst: 0, colAt: '', fitBad: 0, fitAt: '' })
  /**
   * The examples columns of the open entries in view: inside their entry's lines and at the top of the view while the
   * entry spans it (STICK px), in the frame that placed the lines. The lines' top and bottom are the lines view's root
   * where its drawn window reaches the entry's first or last line (else they are out of view, beyond the margin).
   */
  function columnCheck(vp, r) {
    const STICK = 8
    for (const col of vp.querySelectorAll('.av-stk-ex')) {
      const c = col.getBoundingClientRect()
      if (!c.height || c.bottom < r.top || c.top > r.bottom) continue
      const body = col.parentElement
      const root = body.querySelector(':scope > .lb-root')
      const pane = root?.querySelector(':scope > .lb-pane')
      if (!root || !pane) continue
      const lr = root.getBoundingClientRect()
      const top = pane.classList.contains('lb-win-mid') ? -Infinity : lr.top
      const bottom = pane.classList.contains('lb-win-more') ? Infinity : lr.bottom
      const want = Math.max(top + STICK, Math.min(r.top + STICK, bottom - STICK - c.height))
      const off = Math.abs(c.top - want)
      m.col++
      if (off > 1 || c.top < top + STICK - 1 || c.bottom > bottom - STICK + 1) {
        m.colBad++
        if (off > m.colWorst) {
          m.colWorst = off
          m.colAt = `${m.phase}: ${col.dataset.id} ${off.toFixed(1)}px off (column ${c.top.toFixed(1)}, want ${want.toFixed(1)})`
        }
      }
    }
  }
  /**
   * The examples columns beside their sections (examples 'block'): each spans its section (its top on a line's top, the
   * first of its section; its bottom on the section's end), its example inside it, at the viewport's top while the
   * section spans it (an example taller than the viewport: covering the viewport), in the frame that placed the lines
   */
  const prev = new WeakMap()
  function blockCheck(vp, r) {
    const bad = (off, what) => {
      m.colBad++
      if (window.__debugBlank && (m.colList ??= []).length < 20) m.colList.push(`${m.phase}: ${what}`)
      if (off > m.colWorst) {
        m.colWorst = off
        m.colAt = `${m.phase}: ${what}`
      }
    }
    for (const col of vp.querySelectorAll('.lb-xcol')) {
      const c = col.getBoundingClientRect()
      const inner = col.firstElementChild
      if (!inner || !c.height || c.bottom < r.top || c.top > r.bottom) continue
      const i = inner.getBoundingClientRect()
      const name = col.getAttribute('aria-label')
      m.col++
      // the section's first line starts where the column does, the line before it is not in the column's group
      if (c.top >= r.top && c.top < r.bottom) {
        const rows = [...col.closest('.lb-pane').querySelectorAll(':scope > [data-k]')]
        const at = rows.findIndex((e) => Math.abs(e.getBoundingClientRect().top - c.top) <= 1)
        if (at < 0) bad(99, `${name} top ${c.top.toFixed(1)} is on no line's top`)
        else if (at > 0 && rows[at - 1].classList.contains('lb-rexc') && rows[at].classList.contains('lb-rexc'))
          bad(98, `${name} starts inside its section (${rows[at].dataset.k})`)
      }
      if (i.top < c.top - 1 || i.bottom > c.bottom + 1)
        bad(Math.max(c.top - i.top, i.bottom - c.bottom), `${name} out of its section (${i.top.toFixed(1)}..${i.bottom.toFixed(1)} in ${c.top.toFixed(1)}..${c.bottom.toFixed(1)})`)
      else if (i.height <= r.height + 1) {
        const want = Math.max(c.top, Math.min(r.top, c.bottom - i.height))
        const off = Math.abs(i.top - want)
        if (off > 1) bad(off, `${name} ${off.toFixed(1)}px off (example ${i.top.toFixed(1)}, ${i.height.toFixed(1)} px tall; want ${want.toFixed(1)}; viewport ${r.height.toFixed(1)} px)`)
      } else {
        // taller than the viewport: no gap between it and the viewport's edges inside the section
        const gap = Math.max(i.top - Math.max(r.top, c.top), Math.min(r.bottom, c.bottom) - i.bottom)
        if (gap > 1) bad(gap, `${name} leaves ${gap.toFixed(1)}px of the viewport (example ${i.top.toFixed(1)}..${i.bottom.toFixed(1)})`)
        // … and it moves with the lines until its far end is in view: when it moved in its section (the section and
        // the example the same height as in the last frame), it did so at the viewport's edge it is scrolled towards
        const was = prev.get(col)
        if (was && Math.abs(was.h - c.height) <= 1 && Math.abs(was.ih - i.height) <= 1) {
          const moved = i.top - c.top - was.off
          const dc = c.top - was.top
          if (Math.abs(moved) > 1 && dc < -1 && Math.abs(i.bottom - Math.min(r.bottom, c.bottom)) > 1)
            bad(Math.abs(moved), `${name} moved ${moved.toFixed(1)}px in its section scrolling down, its end not at the viewport's bottom (${i.bottom.toFixed(1)})`)
          if (Math.abs(moved) > 1 && dc > 1 && Math.abs(i.top - Math.max(r.top, c.top)) > 1)
            bad(Math.abs(moved), `${name} moved ${moved.toFixed(1)}px in its section scrolling up, its top not at the viewport's top (${i.top.toFixed(1)})`)
        }
      }
      prev.set(col, { top: c.top, h: c.height, ih: i.height, off: i.top - c.top })
    }
  }
  /**
   * The preview scrollbar of the pane: every 8 px of its rows in the track (rows at the preview's scale from its top,
   * as VS Code's minimap: min(rows × scale − its own scroll, the track)) must be covered by a chunk canvas that is drawn (a chunk canvas
   * gets its size when it is first drawn) in every frame; a frame with an uncovered band is a blank (or blinking) preview
   */
  function previewCheck(pane) {
    const mm = pane.querySelector('.lb-mm-preview')
    if (!mm) return
    const r = mm.getBoundingClientRect()
    const g = pane.querySelector('.lb-vp')?.__scroller?.minimap?.geometry
    const bottom = g ? Math.min(r.bottom, r.top + g.content - g.scroll) : r.bottom
    const cvs = [...mm.querySelectorAll('.lb-mm-pc')].filter((c) => c.style.height && c.isConnected).map((c) => c.getBoundingClientRect())
    let miss = 0
    for (let y = Math.max(0, r.top) + 1; y < Math.min(innerHeight, bottom) - 1; y += 8) if (!cvs.some((c) => c.top <= y && c.bottom >= y)) miss += 8
    if (miss) {
      m.mmBlank++
      if (miss > m.mmWorst) {
        m.mmWorst = miss
        m.mmAt = m.phase
      }
    }
  }
  /** the element that shows the lines: the component's viewport, or (before) the native scroller */
  const viewport = () => {
    const pane = m.sel && document.querySelector(m.sel)
    if (!pane) return undefined
    return pane.querySelector('.lb-vp') ?? pane
  }
  // at the end: the space under the last line is the content's end (its bottom padding), no gap; content that grows
  // under a reader at the end (a stacked entry loading) leaves them a few px above it
  const atEnd = (vp) =>
    vp.__scroller ? vp.__scroller.max - vp.__scroller.y <= 64 : vp.scrollTop + vp.clientHeight >= vp.scrollHeight - 64
  const atTop = (vp) => (vp.classList.contains('lb-vp') ? vp.dataset.top === '1' : vp.scrollTop <= 0)
  function check() {
    const vp = viewport()
    if (!vp) return
    const r = vp.getBoundingClientRect()
    // a standard bar shows exactly while the content overflows the view, and takes no room while hidden
    const sc = vp.__scroller
    const bar = sc?.minimap
    if (bar?.mode === 'standard' && bar.hidden !== undefined) {
      const over = sc.max > 0.5
      if (over === bar.hidden || (bar.hidden && bar.el.getClientRects().length)) {
        m.fitBad++
        if (!m.fitAt) m.fitAt = `${m.phase}: max ${Math.round(sc.max)}, bar ${bar.hidden ? 'hidden' : 'shown'}`
      }
    }
    // how far the pane got (the check is only worth something if it scrolled)
    m.maxY = Math.max(m.maxY, vp.__scroller ? vp.__scroller.y : vp.scrollTop)
    const top = Math.max(0, r.top)
    const bottom = Math.min(innerHeight, r.bottom)
    // the drawn content's ends: blank above the first line at the top, or below the last at the end, is no gap
    const rows = vp.querySelectorAll('[role="tree"] > [data-k], .av-stk-h')
    const first = rows[0]?.getBoundingClientRect()
    const last = rows[rows.length - 1]?.getBoundingClientRect()
    const lo = atTop(vp) && first ? Math.max(top, first.top) : top
    let hi = atEnd(vp) && last ? Math.min(bottom, last.bottom) : bottom
    // a stack's last entry drawn: under it is the stack's end (its height may still hold estimates of lines loading)
    const st = vp.closest('.av-stk')?.__stack
    const bars = vp.querySelectorAll('.av-stack-list > .av-stk-w')
    const lastItem = bars[bars.length - 1]
    if (st && lastItem && Number(lastItem.dataset.i) === st.opts.items.length - 1) hi = Math.min(hi, lastItem.getBoundingClientRect().bottom)
    const x = r.left + Math.min(r.width * 0.4, 360)
    // examples 'block': a section grown to its example's height ends in a spacer (no pointer events: not hit)
    const spacers = [...vp.querySelectorAll('.lb-xsp')].map((e) => e.getBoundingClientRect()).filter((q) => q.height && q.bottom > r.top && q.top < r.bottom)
    let run = 0
    let worst = 0
    let what = ''
    for (let y = lo + 2; y < hi - 2; y += 6) {
      const el = document.elementFromPoint(x, y)
      // a stack item's own spacing (around its group heading, under its bar) is drawn content, not a gap; inside its
      // body only lines count
      if (el && (el.closest(LINE) || el.matches('.av-stk-w') || spacers.some((q) => q.top <= y && q.bottom >= y))) run = 0
      else {
        run += 6
        if (run > worst) {
          worst = run
          what = `${el?.className || el?.tagName} at ${Math.round(y - r.top)}px`
          if (window.__debugBlank && run > m.tol) {
            const sc = vp.__scroller
            what += ` y=${Math.round(sc?.y ?? vp.scrollTop)} max=${Math.round(sc?.max ?? 0)} drawn=` + [...vp.querySelectorAll('.av-stack-list > *')].slice(0, 12).map((e) => { const q = e.getBoundingClientRect(); return `${e.dataset.i ?? e.dataset.k}:${Math.round(q.top - r.top)}..${Math.round(q.bottom - r.top)}` }).join(',')
          }
        }
      }
    }
    m.frames++
    previewCheck(vp.closest('.lb-sc') ?? vp)
    columnCheck(vp, r)
    blockCheck(vp, r)
    // stacked: the items drawn follow one another (an item placed at a stale height would cover the next)
    const items = [...vp.querySelectorAll('.av-stack-list > .av-stk-w')].map((e) => e.getBoundingClientRect())
    for (let i = 1; i < items.length; i++)
      // in view only: under the viewport an item not measured yet is placed at its estimate until it comes in
      if (items[i].top < items[i - 1].bottom - 1 && items[i].top < r.bottom && items[i - 1].bottom > r.top) {
        m.overlap++
        if (window.__debugBlank) m.overlapAt = `${m.phase}: ${Math.round(items[i - 1].bottom - items[i].top)}px at ${Math.round(items[i].top - r.top)}`
        break
      }
    if (worst > m.tol) {
      m.blank++
      if (worst > m.worst) {
        m.worst = worst
        m.worstAt = m.phase + ': ' + what
      }
    }
  }
  const ch = new MessageChannel()
  ch.port1.onmessage = () => m.on && check()
  const loop = () => {
    if (m.on) ch.port2.postMessage(0)
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

// ---------------------------------------------------------------------------------------------- scenarios
const SCEN = [
  { name: 'huge-op-20k single', ex: 'huge-op-20k', entry: 'PUT ', pane: 'single' },
  { name: 'huge-op-20k single worker:false', ex: 'huge-op-20k', entry: 'PUT ', pane: 'single', q: 'worker=0' },
  { name: 'cyclic single', ex: 'cyclic', entry: '/entitys/{id}', nth: 1, pane: 'single', mode: 'diff' },
  { name: 'cyclic single worker:false', ex: 'cyclic', entry: '/entitys/{id}', nth: 1, pane: 'single', q: 'worker=0' },
  { name: 'huge-op-20k stacked', ex: 'huge-op-20k', entry: 'PUT ', pane: 'stacked' },
  { name: 'huge-op-20k stacked worker:false', ex: 'huge-op-20k', entry: 'PUT ', pane: 'stacked', q: 'worker=0' },
  { name: 'cyclic stacked', ex: 'cyclic', entry: '/entitys/{id}', nth: 1, pane: 'stacked' },
  { name: 'cyclic stacked expand all', ex: 'cyclic', pane: 'stacked', expandAll: true },
  { name: 'pet store stacked expand all', ex: 'openapi', pane: 'stacked', expandAll: true },
  // examples per entry: a column in each open entry, sticky within it (documentation and comparisons)
  { name: 'pet store stacked examples per entry', ex: 'openapi', pane: 'stacked', expandAll: true, q: 'examples=sidebar', columns: true },
  { name: 'pet store docs stacked examples per entry', ex: 'docs-openapi', pane: 'stacked', expandAll: true, q: 'examples=sidebar', columns: true },
  { name: 'big-6000 stacked examples per entry', ex: 'big-6000', pane: 'stacked', expandAll: true, q: 'examples=sidebar', columns: true },
  // many entries (the preview's bars), and the largest entry
  { name: 'big-6000 stacked', ex: 'big-6000', entry: '/', pane: 'stacked' },
  { name: 'big-6000 stacked worker:false', ex: 'big-6000', entry: '/', pane: 'stacked', q: 'worker=0' },
  { name: 'big-6000 single', ex: 'big-6000', entry: '/', pane: 'single' },
  { name: 'huge-op-100k single', ex: 'huge-op-100k', entry: 'PUT ', pane: 'single' },
  // examples 'block': a column beside each section, sticky in it (inline changes and documentation; an example that
  // fits the viewport, and one taller than it)
  { name: 'huge-op-20k GET inline examples block', ex: 'huge-op-20k', entry: 'GET ', pane: 'single', q: 'examples=block', layout: 'inline', block: true },
  { name: 'huge-op-20k PUT inline examples block (taller than the view)', ex: 'huge-op-20k', entry: 'PUT ', pane: 'single', q: 'examples=block', layout: 'inline', block: true },
  { name: 'huge-op-20k GET documentation examples block', ex: 'huge-op-20k', entry: 'GET ', pane: 'single', q: 'examples=block', mode: 'after', block: true },
  { name: 'huge-op-20k PUT documentation examples block (taller than the view)', ex: 'huge-op-20k', entry: 'PUT ', pane: 'single', q: 'examples=block', mode: 'after', block: true },
  // a section taller than the viewport, its example shorter than it (a low window)
  { name: 'pet store docs GET /pets examples block', ex: 'docs-openapi', entry: 'List pets', pane: 'single', q: 'examples=block', expandAll: true, block: true, height: 640 },
  // a short entry: its scrollbar still spans the pane (it was drawn as a short strip at the top)
  { name: 'pet store single POST /pets', ex: 'openapi', entry: 'Create a pet', pane: 'single' },
].filter((s) => !arg.only || s.name.includes(arg.only))

/** a short entry's thin bar: hidden while it fits, shown when expanded past the view, hidden when collapsed */
const FIT = [{ name: 'pet store short entry: standard bar hidden, then shown when expanded', ex: 'openapi', entry: 'Create a pet' }].filter(
  (s) => !arg.only || s.name.includes(arg.only),
)

const DOCS = [
  { name: 'docs: huge-op-20k live viewer', page: 'examples/large', nth: 1, entry: 'PUT ', pane: 'single' },
  { name: 'docs: cyclic live viewer', page: 'examples/large', nth: 2, entry: '/entitys/{id}', entryNth: 1, pane: 'single' },
  { name: 'docs: big-6000 stacked live viewer', page: 'examples/large', nth: 0, pane: 'stacked' },
  { name: 'docs: pet store documentation POST /pets', page: 'examples/openapi', nth: 2, entry: 'Create a pet', pane: 'single' },
].filter((s) => !arg.only || s.name.includes(arg.only))

const settle = (page, ms = 250) => page.waitForTimeout(ms)

/** every scrollbar shown spans its viewport: the track's height is the viewport's (a short track is a bug) */
const bars = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.lb-mm')]
      // a hidden bar (a standard one whose content fits) has no track
      .filter((m) => m.getClientRects().length)
      .map((m) => {
        const vp = m.parentElement.querySelector(':scope > .lb-vp')
        const a = m.getBoundingClientRect()
        const v = vp?.getBoundingClientRect()
        // the preview, as VS Code's minimap: its rows at its scale from the top of the track, drawn over min(rows × scale, track)
        // (a short entry leaves the rest empty); the box over the rows in view, at their scale, inside what is drawn
        const g = vp?.__scroller?.minimap?.geometry
        let drawn = a.height
        let want = a.height
        let box = true
        if (g) {
          want = Math.min(a.height, g.content - g.scroll)
          const cvs = [...m.querySelectorAll('.lb-mm-pc')].map((c) => c.getBoundingClientRect()).filter((c) => c.height)
          drawn = cvs.length ? Math.min(a.top + want, Math.max(...cvs.map((c) => c.bottom))) - Math.max(a.top, Math.min(...cvs.map((c) => c.top))) : 0
          const t = m.querySelector('.lb-mm-th').getBoundingClientRect()
          box = Math.abs(t.top - a.top - g.boxTop) <= 1 && Math.abs(t.height - g.boxH) <= 1 && g.boxTop + g.boxH <= want + 1
        }
        return { mode: m.className.match(/lb-mm-(standard|preview)/)?.[1], track: Math.round(a.height), drawn: Math.round(drawn), want: Math.round(want), box, viewport: v ? Math.round(v.height) : -1 }
      })
      .filter((b) => b.viewport > 0 && (Math.abs(b.track - b.viewport) > 1 || Math.abs(b.want - b.drawn) > 1 || !b.box)),
  )

/** the panes of the shell under `sel` get the scrollbar asked for (scroll=…) */
const setScroll = (page, sel) =>
  arg.scroll &&
  page.evaluate(
    ([sel, mode]) => {
      // the demo's viewer by its API; a docs portal's live viewer by its panes' scrollers
      if (window.viewer?.setScroll) return window.viewer.setScroll(mode)
      for (const vp of document.querySelector(sel)?.querySelectorAll('.lb-vp') ?? []) vp.__scroller?.setScroll(mode)
    },
    // scroll=standard:12: a mode and a width
    [sel, arg.scroll.includes(':') ? { mode: arg.scroll.split(':')[0], width: Number(arg.scroll.split(':')[1]) } : arg.scroll],
  )

/** scroll the pane by real input, phase by phase; the monitor counts blank frames */
async function exercise(page, sel, out, columns = false, block = false) {
  const box = await page.evaluate((sel) => {
    const pane = document.querySelector(sel)
    const vp = pane.querySelector('.lb-vp') ?? pane
    const r = vp.getBoundingClientRect()
    return { x: r.left + Math.min(r.width * 0.4, 360), y: r.top + r.height / 2, top: r.top, bottom: r.bottom, right: r.right }
  }, sel)
  const phase = (p) => page.evaluate((p) => (window.__cov.phase = p), p)
  // the first line's top before any scroll
  const firstTop = () =>
    page.evaluate((sel) => {
      const pane = document.querySelector(sel)
      const row = pane.querySelector('[role="tree"] > [data-k], .av-stk-h')
      // before: the top spacer of a windowed pane (its height should be 0 at the top)
      const sp = pane.querySelector('[role="tree"] > .lb-sp')
      return row
        ? { key: row.dataset.k ?? row.textContent.slice(0, 40), top: +row.getBoundingClientRect().top.toFixed(1), ...(sp ? { spacer: sp.style.height } : {}) }
        : undefined
    }, sel)
  await setScroll(page, sel)
  await settle(page)
  const short = await bars(page)
  const before = await firstTop()
  await page.evaluate(([tol, sel]) => Object.assign(window.__cov, { on: true, tol, sel, phase: 'at the start', frames: 0, blank: 0, overlap: 0, worst: 0, worstAt: '', maxY: 0, mmBlank: 0, mmWorst: 0, mmAt: '', col: 0, colBad: 0, colWorst: 0, colAt: '', fitBad: 0, fitAt: '' }), [TOL, sel])
  await page.mouse.move(box.x, box.y)
  await phase('wheel down fast')
  for (let i = 0; i < 60; i++) await page.mouse.wheel(0, 2400)
  await settle(page)
  await phase('wheel up fast')
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, -3600)
  await settle(page)
  await phase('wheel small steps')
  for (let i = 0; i < 80; i++) await page.mouse.wheel(0, i % 20 < 10 ? 120 : -100)
  await settle(page)
  // keys: the focus in the pane (the component's viewport, or the native scroller)
  await page.evaluate((sel) => {
    const pane = document.querySelector(sel)
    ;(pane.querySelector('.lb-vp') ?? pane).focus({ preventScroll: true })
  }, sel)
  await phase('PageDown spam')
  for (let i = 0; i < 40; i++) await page.keyboard.press('PageDown')
  await settle(page)
  await phase('End')
  await page.keyboard.press('End')
  await settle(page, 600)
  await phase('PageUp spam')
  for (let i = 0; i < 25; i++) await page.keyboard.press('PageUp')
  await settle(page)
  await phase('Home')
  await page.keyboard.press('Home')
  await settle(page, 400)
  // the minimap's thumb (the component's scrollbar) dragged to the end and back; before: the scroll position set per
  // frame (a native scrollbar is hidden in headless Chrome)
  await phase('scrollbar drag')
  const th = await page.evaluate((sel) => {
    const t = document.querySelector(sel)?.querySelector('.lb-mm-th')
    if (!t?.getClientRects().length) return undefined
    const r = t.getBoundingClientRect()
    const mm = t.parentElement.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + Math.min(4, r.height / 2), bottom: mm.bottom }
  }, sel)
  if (th) {
    await page.mouse.move(th.x, th.y)
    await page.mouse.down()
    for (let k = 1; k <= 30; k++) await page.mouse.move(th.x, th.y + ((th.bottom - th.y) * k) / 30)
    for (let k = 29; k >= 0; k--) await page.mouse.move(th.x, th.y + ((th.bottom - th.y) * k) / 30)
    await page.mouse.up()
  } else
    await page.evaluate(async (sel) => {
      const sc = document.querySelector(sel)
      const max = sc.scrollHeight - sc.clientHeight
      for (let k = 1; k <= 30; k++) {
        sc.scrollTop = (max * k) / 30
        await new Promise((r) => requestAnimationFrame(r))
      }
      for (let k = 29; k >= 0; k--) {
        sc.scrollTop = (max * k) / 30
        await new Promise((r) => requestAnimationFrame(r))
      }
    }, sel)
  await settle(page)
  if (block) await blockPhases(page, sel, box, phase)
  await phase('wheel to the top')
  await page.mouse.move(box.x, box.y)
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -100000)
  await settle(page, 800)
  const res = await page.evaluate(() => ({ ...window.__cov }))
  await page.evaluate(() => (window.__cov.on = false))
  const after = await firstTop()
  out.frames = res.frames
  out.blankFrames = res.blank
  out.overlapFrames = res.overlap
  if (res.overlapAt) out.overlapAt = res.overlapAt
  out.worstBlankPx = res.worst
  out.worstPhase = res.worstAt
  out.maxScrolledPx = Math.round(res.maxY)
  out.firstLine = before?.key
  out.topBefore = before?.top
  out.topAfter = after?.top
  if (after?.spacer !== undefined) out.topSpacerAfter = after.spacer
  out.topOffset = before && after && before.key === after.key ? +(after.top - before.top).toFixed(1) : 'first line changed: ' + after?.key
  short.push(...(await bars(page)))
  out.shortTracks = short.length
  if (short.length) out.shortTrack = short[0]
  out.mode = await page.evaluate((sel) => document.querySelector(sel)?.querySelector('.lb-mm')?.className.match(/lb-mm-(standard|preview)/)?.[1], sel)
  // the preview's canvases in view hold a drawing (pixels), not only a flag
  out.previewPainted = await page.evaluate((sel) => {
    const mm = document.querySelector(sel)?.querySelector('.lb-mm-preview')
    if (!mm) return undefined
    for (const c of mm.querySelectorAll('.lb-mm-pc')) {
      if (!c.isConnected || !c.width || !c.height) continue
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      for (let i = 3; i < d.length; i += 4) if (d[i]) return true
    }
    return false
  }, sel)
  if (res.col) {
    out.columnChecks = res.col
    out.columnBad = res.colBad
    if (res.colBad) out.columnWorst = res.colAt
    if (res.colList) out.columnList = res.colList
  }
  // the preview's auto zoom: the entry fills the track (min(6 px per line, track ÷ lines)): a short entry zoomed in to
  // at most 6 px per line, a long one (huge-op-100k) fitted whole, nothing scrolled in the bar
  out.zoom = await page.evaluate((sel) => {
    const pane = document.querySelector(sel)
    const m = pane?.querySelector('.lb-vp')?.__scroller?.minimap
    const g = m?.geometry
    if (!m || m.mode !== 'preview' || !g) return undefined
    // the pane's own bar (a nested scroller, an examples column, comes first in the DOM)
    const track = m.el.getBoundingClientRect().height
    const want = Math.min(6, track / Math.max(1, g.rows))
    return { zoom: m.zoom, scale: +g.scale.toPrecision(4), rows: g.rows, track: Math.round(track), content: Math.round(g.content), fills: m.zoom !== 'auto' || (Math.abs(g.scale - want) <= want * 0.025 && g.scroll === 0) }
  }, sel)
  if (out.zoom && !out.zoom.fills) out.zoomBad = true
  out.barFitBad = res.fitBad
  if (res.fitBad) out.barFitAt = res.fitAt
  out.previewBlankFrames = res.mmBlank
  if (res.mmBlank) out.previewWorst = `${res.mmWorst}px in ${res.mmAt}`
  out.ok = out.blankFrames === 0 && out.overlapFrames === 0 && out.topOffset === 0 && out.maxScrolledPx > 0 && short.length === 0 && res.mmBlank === 0 && out.previewPainted !== false && !res.colBad && (!(columns || block) || res.col > 0) && !out.zoomBad && !res.fitBad
}

/**
 * Examples 'block': what moves the columns besides scrolling, with the monitor on: the changes stepped through (n / p),
 * the column's divider dragged, the window resized, unchanged fields folded and shown (a comparison)
 */
async function blockPhases(page, sel, box, phase) {
  await page.evaluate((sel) => document.querySelector(sel).querySelector('.lb-vp')?.focus({ preventScroll: true }), sel)
  await phase('n / p')
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('n')
    await settle(page, 60)
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('p')
    await settle(page, 60)
  }
  await settle(page)
  // into a section, its column in view
  await phase('wheel into a section')
  await page.keyboard.press('Home')
  await settle(page, 300)
  await page.mouse.move(box.x, box.y)
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 240)
  await settle(page)
  await phase('divider drag')
  const div = await page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect()
    for (const d of document.querySelector(sel).querySelectorAll('.lb-xdiv')) {
      const q = d.getBoundingClientRect()
      const y = Math.max(q.top, r.top) + 40
      if (y < Math.min(q.bottom, r.bottom) - 10) return { x: q.left + q.width / 2, y }
    }
  }, sel)
  if (div) {
    await page.mouse.move(div.x, div.y)
    await page.mouse.down()
    for (let k = 1; k <= 15; k++) await page.mouse.move(div.x - k * 10, div.y)
    for (let k = 14; k >= 0; k--) await page.mouse.move(div.x - k * 10, div.y)
    await page.mouse.up()
  }
  await settle(page)
  await phase('window resize')
  const vs = page.viewportSize()
  for (const w of [1300, 1180, 1300, vs.width]) {
    await page.setViewportSize({ width: w, height: vs.height })
    await settle(page, 150)
  }
  for (const h of [760, vs.height]) {
    await page.setViewportSize({ width: vs.width, height: h })
    await settle(page, 150)
  }
  await phase('hide unchanged')
  await page.evaluate(async () => {
    const v = window.viewer
    if (v.state().mode !== 'diff') return
    const was = !!v.state().showUnchanged
    v.setShowUnchanged(!was)
    await new Promise((r) => setTimeout(r, 300))
    v.setShowUnchanged(was)
  })
  await settle(page)
  await phase('wheel through the section')
  await page.mouse.move(box.x, box.y)
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 120)
  await settle(page)
}

async function demoScenario(browser, base, s) {
  const page = await browser.newPage({ viewport: { width: 1440, height: s.height ?? 900 } })
  await page.addInitScript(monitor)
  if (process.env.DEBUG_BLANK) await page.addInitScript(() => (window.__debugBlank = 1))
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  // EXTRA_Q: more demo parameters for every scenario (EXTRA_Q=wordDiff=1)
  const q = [s.q, s.pane === 'stacked' ? 'pane=stacked' : '', process.env.EXTRA_Q].filter(Boolean).join('&')
  await page.goto(`${base}${q ? '?' + q : ''}#example=${s.ex}`)
  await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 300000 })
  const out = { scenario: s.name }
  let sel
  if (s.pane === 'single') {
    const id = await page.evaluate(({ text, nth }) => {
      const items = [...document.querySelectorAll('[data-entry]')].filter((e) => e.textContent.includes(text) || e.dataset.entry.includes(text))
      return items[nth ?? 0]?.dataset.entry
    }, { text: s.entry, nth: s.nth })
    if (s.layout) await page.evaluate((l) => window.viewer.setLayout(l), s.layout)
    await page.evaluate(([entry, mode]) => window.viewer.navigate(mode ? { entry, mode } : { entry }), [id, s.mode])
    if (s.expandAll) {
      await page.waitForFunction(() => document.querySelector('.av-lines [role="tree"] > [data-k]'), null, { timeout: 300000 })
      await page.evaluate(() => window.viewer.expandAll())
    }
    sel = '.av-lines'
  } else {
    sel = '.av-stackpane'
    await page.waitForFunction(() => document.querySelector('.av-stackpane .av-stk-h'), null, { timeout: 300000 })
    if (s.expandAll) await page.evaluate(() => window.viewer.expandAll())
    else
      await page.evaluate(({ text, nth }) => {
        const bars = [...document.querySelectorAll('.av-stackpane .av-stk-h')].filter((b) => b.textContent.replace(/\s+/g, ' ').includes(text.trim()))
        bars[nth ?? 0]?.click()
      }, { text: s.entry, nth: s.nth })
  }
  await waitDrawn(page, sel)
  await exercise(page, sel, out, !!s.columns, !!s.block)
  out.pageErrors = errors.length
  if (errors.length) out.ok = false
  await page.close()
  return out
}

/**
 * The thin bar of a short entry: hidden while the entry fits (no thumb, no track, no room: the viewport spans the pane),
 * shown in the frame it is expanded past the view, hidden again when it is collapsed; every frame between drawn (no
 * blank band) with the bar matching the overflow. The preview stays shown for the same short entry.
 */
async function fitScenario(browser, base, s) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(monitor)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}?scroll=standard#example=${s.ex}`)
  await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 300000 })
  const out = { scenario: s.name }
  const sel = '.av-lines'
  const id = await page.evaluate((text) => [...document.querySelectorAll('[data-entry]')].find((e) => e.textContent.includes(text))?.dataset.entry, s.entry)
  await page.evaluate((entry) => window.viewer.navigate({ entry }), id)
  await page.waitForFunction(() => document.querySelector('.av-lines [role="tree"] > [data-k]'), null, { timeout: 300000 })
  await page.evaluate(() => window.viewer.collapseAll())
  await settle(page, 500)
  const state = () =>
    page.evaluate((sel) => {
      const vp = document.querySelector(sel).querySelector('.lb-vp')
      const sc = vp.__scroller
      const mm = sc.minimap
      const shown = mm.el.getClientRects().length > 0
      return { mode: mm.mode, max: Math.round(sc.max), shown, barWidth: shown ? Math.round(mm.el.getBoundingClientRect().width) : 0, fullWidth: Math.abs(vp.getBoundingClientRect().width - sc.root.getBoundingClientRect().width) < 1 }
    }, sel)
  const fits = await state()
  await page.evaluate(([tol, sel]) => Object.assign(window.__cov, { on: true, tol, sel, phase: 'expand all', frames: 0, blank: 0, overlap: 0, worst: 0, worstAt: '', maxY: 0, mmBlank: 0, mmWorst: 0, mmAt: '', col: 0, colBad: 0, colWorst: 0, colAt: '', fitBad: 0, fitAt: '' }), [TOL, sel])
  await page.evaluate(() => window.viewer.expandAll())
  await settle(page, 600)
  const grown = await state()
  await page.evaluate(() => (window.__cov.phase = 'collapse all'))
  await page.evaluate(() => window.viewer.collapseAll())
  await settle(page, 600)
  const shrunk = await state()
  const res = await page.evaluate(() => ({ ...window.__cov }))
  await page.evaluate(() => (window.__cov.on = false))
  // the preview for the same short entry: shown (its miniature is the entry's outline)
  await page.evaluate(() => window.viewer.setScroll('preview'))
  await settle(page, 400)
  const preview = await state()
  Object.assign(out, { fits, grown, shrunk, preview, frames: res.frames, blankFrames: res.blank, worstBlankPx: res.worst, barFitBad: res.fitBad, pageErrors: errors.length })
  if (res.fitBad) out.barFitAt = res.fitAt
  out.ok =
    fits.mode === 'standard' && fits.max === 0 && !fits.shown && fits.fullWidth &&
    grown.max > 0 && grown.shown && !grown.fullWidth &&
    shrunk.max === 0 && !shrunk.shown && shrunk.fullWidth &&
    preview.mode === 'preview' && preview.shown && preview.barWidth > 0 &&
    res.frames > 0 && res.blank === 0 && res.fitBad === 0 && !errors.length
  await page.close()
  return out
}

async function waitDrawn(page, sel) {
  await page.waitForFunction((sel) => document.querySelector(sel)?.querySelector('[role="tree"] > [data-k]'), sel, { timeout: 300000 })
  // the lines streamed in (or the time-sliced build done): the line count stops changing
  let last = -1
  for (let i = 0; i < 600; i++) {
    const n = await page.evaluate(() => window.viewer?.stats?.().rows ?? 0)
    if (n === last && i > 4) break
    last = n
    await page.waitForTimeout(300)
  }
  await page.evaluate((sel) => {
    const pane = document.querySelector(sel)
    const vp = pane.querySelector('.lb-vp')
    if (vp?.__scroller) vp.__scroller.scrollTo(0)
    else pane.scrollTop = 0
  }, sel)
  await page.waitForTimeout(300)
}

async function docsScenario(browser, base, s) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.addInitScript(monitor)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${base}${s.page}.html`)
  const out = { scenario: s.name }
  const host = `.live-viewer >> nth=${s.nth}`
  await page.locator(host).scrollIntoViewIfNeeded()
  // mark the live viewer for the monitor
  await page.waitForFunction((n) => document.querySelectorAll('.live-viewer')[n]?.querySelector('.av-root .av-body'), s.nth, { timeout: 120000 })
  await page.evaluate((n) => document.querySelectorAll('.live-viewer')[n].setAttribute('data-check', '1'), s.nth)
  await page.waitForFunction(() => document.querySelector('[data-check] [data-entry], [data-check] .av-stk-h'), null, { timeout: 300000 })
  let sel
  if (s.pane === 'single') {
    // the sidebar's folders start closed in documentation: a search opens the ones with matches
    await page.fill('[data-check] .av-search', s.entry.trim())
    await page.waitForTimeout(300)
    await page.evaluate(({ text, nth }) => {
      const items = [...document.querySelectorAll('[data-check] .av-o-entry')].filter((e) =>
        `${e.title} ${e.textContent}`.replace(/\s+/g, ' ').includes(text.trim()),
      )
      items[nth ?? 0]?.click()
    }, { text: s.entry, nth: s.entryNth })
    sel = '[data-check] .av-lines'
  } else {
    sel = '[data-check] .av-stackpane'
    await page.evaluate(() => [...document.querySelectorAll('[data-check] .av-stk-h')][3]?.click())
  }
  await page.waitForFunction((sel) => document.querySelector(sel)?.querySelector('[role="tree"] > [data-k]'), sel, { timeout: 300000 })
  await page.waitForTimeout(2500)
  await exercise(page, sel, out)
  out.pageErrors = errors.length
  if (errors.length) out.ok = false
  await page.close()
  return out
}

const browser = await chromium.launch({ channel: 'chrome' })
const results = []
let servers = []
try {
  // the built portal (its demo page, and its pages for docs=1), served at its base path (docs/.vitepress/config.ts)
  let portal
  const built = () => {
    if (!portal) portal = serve(path.resolve(ROOT, arg.dir ?? arg.docsDir ?? DOCS_DIST), DOCS_BASE).then((d) => (servers.push(d.server), d.base))
    return portal
  }
  const base = process.env.BASE ?? `${await built()}demo`
  for (const s of SCEN) {
    const r = await demoScenario(browser, base, s).catch((e) => ({ scenario: s.name, ok: false, error: String(e.message).split('\n')[0] }))
    results.push(r)
    console.log(JSON.stringify(r))
  }
  for (const s of FIT) {
    const r = await fitScenario(browser, base, s).catch((e) => ({ scenario: s.name, ok: false, error: String(e.message).split('\n')[0] }))
    results.push(r)
    console.log(JSON.stringify(r))
  }
  if (arg.docs) {
    const docsBase = await built()
    for (const s of DOCS) {
      const r = await docsScenario(browser, docsBase, s).catch((e) => ({ scenario: s.name, ok: false, error: String(e.message).split('\n')[0] }))
      results.push(r)
      console.log(JSON.stringify(r))
    }
  }
} finally {
  await browser.close()
  for (const s of servers) s.close()
}
const bad = results.filter((r) => !r.ok)
console.log(`\n${results.length} scenarios: ${results.length - bad.length} passed, ${bad.length} failed (tolerance ${TOL} px)`)
if (arg.out) fs.writeFileSync(arg.out, JSON.stringify(results, null, 1))
if (bad.length) process.exitCode = 1
