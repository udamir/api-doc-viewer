// In-page part of the UI regression runner (test/ui/run.mjs): injected into every story frame with addInitScript.
// window.__ui.ready() waits until a story has rendered and the DOM is quiet; window.__ui.snap() returns the normalized
// DOM of the story as text lines; window.__ui.scrolled() collects every line of a windowed (virtual) pane by scrolling it.
;(() => {
  if (window.__ui) return
  /** block elements: printed on lines of their own; everything else stays on its parent's line */
  const BLOCK = new Set(
    'DIV SECTION ASIDE MAIN HEADER FOOTER NAV DETAILS SUMMARY UL OL LI TABLE THEAD TBODY TR PRE P H1 H2 H3 H4 H5 H6 FORM BLOCKQUOTE'.split(
      ' ',
    ),
  )
  /** story chrome, not rendering: the source and the line DSL beside a case, the story canvas's caption */
  const SKIP = '.sb-src, .sb-dsl, .sb-cap, script, style, link, noscript'
  /**
   * story wrappers (stories/frame.ts): the story canvas and the component frames are read through, their children
   * written where they are, so a story's snapshot is the same with or without them (only the component and the story's
   * own scaffolding are compared)
   */
  const THROUGH = '.sb-canvas, .sb-comp'
  /** style properties that depend on measured or estimated heights and on scroll positions (spacers, virtual lists) */
  const VOLATILE_STYLE = new Set(['height', 'min-height', 'max-height', 'top', 'transform', 'width', '--lb-flash-delay'])
  /** the one line per element: a line row of a pane, a section bar, a column header, a row of the overview's table */
  const ROW = '.lb-pane > *, .av-stk-h, .av-o-entry, .av-o-group, .av-ovt-row'
  const ATTRS = ['role', 'tabindex', 'title', 'hidden', 'open', 'type', 'href', 'placeholder', 'disabled', 'checked', 'selected', 'inert']

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const frames = (n = 2) =>
    new Promise((r) =>
      (function f(k) {
        k ? requestAnimationFrame(() => f(k - 1)) : r()
      })(n),
    )

  /** resolves once nothing in the document changed for `quietMs` (or after `maxMs`) */
  function quiet(quietMs = 150, maxMs = 15000) {
    return new Promise((resolve) => {
      const t0 = performance.now()
      let last = performance.now()
      // an attribute set to the value it has is no change (a stack re-opening its open entry on every frame)
      const mo = new MutationObserver((recs) => {
        for (const r of recs)
          if (r.type === 'childList' || (r.type === 'attributes' ? r.target.getAttribute(r.attributeName) : r.target.data) !== r.oldValue) {
            last = performance.now()
            return
          }
      })
      const shadows = [...document.querySelectorAll('#storybook-root *')].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)
      for (const r of [document.documentElement, ...shadows])
        mo.observe(r, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
          attributeOldValue: true,
          characterDataOldValue: true,
        })
      const tick = () => {
        const now = performance.now()
        if (now - last >= quietMs || now - t0 > maxMs) {
          mo.disconnect()
          resolve(now - t0 > maxMs ? 'timeout' : 'quiet')
        } else setTimeout(tick, 30)
      }
      setTimeout(tick, 30)
    })
  }

  const visible = (el) => !!el && el.offsetParent !== null && getComputedStyle(el).display !== 'none'

  /** the live viewer is done: no loading veil, and an overview, a stack or lines are drawn */
  function liveDone(root) {
    // a story that says when it is drawn (the shells and components stories)
    const flag = root.querySelector('[data-ui-ready]')
    if (flag) return flag.dataset.uiReady === '1' && !flag.querySelector('.av-stk-wait')
    const v = root.querySelector('.av-root, .sb-live')
    if (!v) return false
    if (v.classList.contains('sb-live') && !v.firstElementChild) return /No example/.test(v.textContent)
    const loading = v.querySelector('.av-loading')
    if (loading && loading.style.display !== 'none') return false
    if (v.querySelector('.av-stk-wait')) return false
    // "No document loaded." is the state before the load starts
    return !!v.querySelector('.av-ov > :not(.av-ov-empty), .av-stack-list > *, .av-lines-in > *')
  }

  async function ready({ live = false, maxMs = 20000 } = {}) {
    const t0 = performance.now()
    const root = document.getElementById('storybook-root')
    for (;;) {
      if (document.body.classList.contains('sb-show-errordisplay')) break
      if (root?.firstElementChild && (live ? liveDone(root) : true)) break
      if (performance.now() - t0 > maxMs) return 'timeout'
      await sleep(25)
    }
    await document.fonts?.ready
    await frames(2)
    const q = await quiet(live ? 300 : 150, maxMs)
    await frames(2)
    return q
  }

  const sortClass = (c) => c.split(/\s+/).filter(Boolean).sort().join('.')
  function normStyle(s) {
    return s
      .split(';')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => {
        const i = p.indexOf(':')
        return [p.slice(0, i).trim(), p.slice(i + 1).trim()]
      })
      .filter(([k]) => !VOLATILE_STYLE.has(k))
      .map(([k, v]) => `${k}:${v}`)
      .join(';')
  }
  const q = (s) => (/^[\w#:.,/+-]*$/.test(s) && s !== '' ? s : JSON.stringify(s))
  /** timings and DOM node counts (status bar, overview): they change from run to run */
  const normText = (t, el) => {
    let s = t.replace(/\n/g, '\\n')
    if (!el.closest('.lb-pane')) s = s.replace(/\d[\d,.]*\s*ms\b/g, '# ms').replace(/[\d,]+ DOM nodes/g, '# DOM nodes')
    return s
  }

  /**
   * The component's scroller: the viewport's position state and the minimap's values follow measured heights (they
   * differ between machines and as lines get measured), so they are left out; the minimap is written as what it is.
   */
  const VOLATILE_ATTR = new Set(['data-top', 'data-end', 'aria-valuenow', 'aria-valuemax', 'aria-controls'])
  // lb-flash: a revealed line's highlight for a moment (whether a snapshot sees it is a matter of timing)
  const VOLATILE_CLASS = new Set(['lb-mm-none', 'lb-mm-drag', 'lb-win-mid', 'lb-win-more', 'lb-flash'])
  /**
   * The scrollbar is written as what it is, on one line: its mode ('standard', 'preview') and role. Its inside (a canvas of
   * ticks, a thumb or box, the preview's chunk canvases attached as the miniature scrolls) is drawn after the frames and
   * follows measured heights: left out.
   */
  const bar = (el) =>
    `<div.lb-mm.lb-mm-${el.classList.contains('lb-mm-preview') ? 'preview' : 'standard'}.lb-theme role=scrollbar aria-orientation=vertical></>`
  function open(el) {
    if (el.classList?.contains('lb-mm')) return bar(el).slice(0, -3)
    // <span> is most elements: written as < with its classes only
    let s = '<' + (el.tagName === 'SPAN' ? '' : el.tagName.toLowerCase())
    const cls = el
      .getAttribute('class')
      ?.split(/\s+/)
      .filter((c) => !VOLATILE_CLASS.has(c))
      .join(' ')
    if (cls) s += '.' + sortClass(cls)
    for (const a of ATTRS) if (el.hasAttribute(a)) s += ' ' + a + (el.getAttribute(a) ? '=' + q(el.getAttribute(a)) : '')
    const extra = []
    for (const a of el.attributes)
      if ((a.name.startsWith('aria-') || (a.name.startsWith('data-') && a.name !== 'data-sb-theme')) && !VOLATILE_ATTR.has(a.name))
        extra.push(a)
    extra.sort((a, b) => (a.name < b.name ? -1 : 1))
    for (const a of extra) s += ' ' + a.name + '=' + q(a.value)
    const st = el.getAttribute('style')
    if (st) {
      const n = normStyle(st)
      if (n) s += ' style=' + q(n)
    }
    if (el.tagName === 'INPUT') s += ' value=' + q(el.type === 'checkbox' ? String(el.checked) : el.value)
    if (el.tagName === 'SELECT') s += ' value=' + q(el.value)
    return s + '>'
  }

  /** the children of an element read through (a story wrapper), on one line */
  function inlineChildren(el) {
    let s = ''
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        if (n.data.trim()) s += normText(n.data, el)
      } else if (n.nodeType === 1 && !n.matches(SKIP)) s += inline(n)
    }
    return s
  }

  /** the whole subtree on one line */
  function inline(el) {
    if (el.classList?.contains('lb-mm')) return bar(el)
    if (el.matches?.(THROUGH)) return inlineChildren(el)
    let s = open(el)
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        if (n.data.trim()) s += normText(n.data, el)
      } else if (n.nodeType === 1 && !n.matches(SKIP)) s += inline(n)
    }
    return s + '</>'
  }

  const hasBlock = (el) => {
    for (const c of el.querySelectorAll('*')) if (BLOCK.has(c.tagName)) return true
    return false
  }

  /** a scenario's `omit` selector: those elements are written as one marker line (set for one snapshot) */
  let omit
  function walk(el, depth, out) {
    if (el.matches(SKIP)) return
    if (omit && el.matches(omit)) {
      out.push(' '.repeat(Math.min(depth, 30)) + `-- omitted ${q(omit)}`)
      return
    }
    // a shadow host (the shell mounted in a shadow root): its root's children, under a marker line
    if (el.shadowRoot) {
      const pad = ' '.repeat(Math.min(depth, 30))
      out.push(pad + open(el), pad + ' #shadow-root')
      for (const n of el.shadowRoot.children) if (n.tagName !== 'STYLE') walk(n, depth + 2, out)
      return
    }
    if (el.matches(THROUGH)) {
      for (const n of el.childNodes) {
        if (n.nodeType === 3) {
          if (n.data.trim()) out.push(' '.repeat(Math.min(depth, 30)) + JSON.stringify(normText(n.data.trim(), el)))
        } else if (n.nodeType === 1) walk(n, depth, out)
      }
      return
    }
    const pad = ' '.repeat(Math.min(depth, 30))
    if (el.classList.contains('lb-mm')) {
      out.push(pad + bar(el))
      return
    }
    if (el.matches(ROW) || !hasBlock(el)) {
      out.push(pad + inline(el))
      return
    }
    out.push(pad + open(el))
    for (const n of el.childNodes) {
      if (n.nodeType === 3) {
        if (n.data.trim()) out.push(pad + ' ' + JSON.stringify(normText(n.data.trim(), el)))
      } else if (n.nodeType === 1) walk(n, depth + 1, out)
    }
  }

  /** the normalized DOM of the story (its root and the popup layer), as lines */
  function snap(leaveOut) {
    omit = leaveOut
    const out = []
    const root = document.getElementById('storybook-root')
    if (document.body.classList.contains('sb-show-errordisplay'))
      out.push('! story error: ' + (document.querySelector('#error-message')?.textContent ?? '').trim().slice(0, 300))
    if (root) for (const c of root.children) walk(c, 0, out)
    const layer = document.getElementById('lb-layer')
    if (layer?.childElementCount) {
      out.push('-- popup layer')
      walk(layer, 0, out)
    }
    const active = document.activeElement
    if (active && active !== document.body && root?.contains(active)) out.push('-- focus ' + open(active))
    return out
  }

  /**
   * Every line of a windowed pane, in order: scroll it from top to bottom collecting the drawn rows by key, then
   * back to the top. Independent of the window size and of how many lines are drawn ahead. The pane scrolls itself:
   * it is moved through its scroller (the viewport's `__scroller`), the way a wheel moves it.
   */
  async function scrolled(paneSel, maxRows = 4000, keepPlace = false) {
    const pane = document.querySelector(paneSel)
    const vp = pane?.querySelector('.lb-vp')
    const sc = vp?.__scroller
    if (!sc || !visible(vp) || !pane.querySelector('.lb-pane')) return null
    const rows = new Map()
    const keyOf = (r) => (r.closest('.av-stk-i')?.dataset.id ?? '') + '|' + (r.dataset.k ?? 'sec:' + r.textContent)
    // a pane can keep drawing at some positions (lines arriving): wait a little, then take the rows of a few frames
    const settle = async () => {
      await frames(2)
      await quiet(80, 1500)
    }
    const to = (y) => {
      sc.scrollTo(y)
      sc.flush()
    }
    const take = async () => {
      let met = false
      const fresh = []
      for (let f = 0; f < 3; f++) {
        for (const r of vp.querySelectorAll('.lb-pane > [data-k], .lb-pane > .lb-sec')) {
          const k = keyOf(r)
          if (rows.has(k)) met = true
          else if (!fresh.some(([x]) => x === k)) fresh.push([k, inline(r)])
        }
        await frames(1)
      }
      return { met, fresh }
    }
    // `keepPlace` (a case's option): the pane goes back where it was, so a later step starts where the reader left it
    const was = keepPlace ? sc.y : 0
    to(0)
    await settle()
    let step = Math.max(200, sc.view)
    for (let guard = 0; guard < 3000; guard++) {
      const { met, fresh } = await take()
      // the drawn rows must meet the ones collected so far: no row may slip between two positions
      if (rows.size && !met && step > 50) {
        to(sc.y - Math.floor(step / 2))
        step = Math.floor(step / 2)
        await settle()
        continue
      }
      for (const [k, v] of fresh) rows.set(k, v)
      if (rows.size >= maxRows || sc.y >= sc.max - 1) break
      to(sc.y + step)
      await settle()
    }
    to(was)
    await settle()
    return [...rows.values()]
  }

  /**
   * The stacked bars as placed: each one must start at or below the end of the one before it (a bar placed at a height
   * that was never measured, one with a group heading, overlaps the next). Positions differ between machines: only the
   * verdict and the overlapping bars are written.
   */
  function overlaps() {
    const ws = [...document.querySelectorAll('.av-stk-w')].sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i))
    const bad = []
    for (let i = 1; i < ws.length; i++) {
      const a = ws[i - 1].getBoundingClientRect()
      const b = ws[i].getBoundingClientRect()
      const name = (w) => w.querySelector('.av-stk-h')?.textContent.trim().slice(0, 60)
      if (b.top < a.bottom - 0.5) bad.push(`! bar ${q(name(ws[i]))} overlaps ${q(name(ws[i - 1]))}`)
      else if (b.top > a.bottom + 0.5) bad.push(`! gap above bar ${q(name(ws[i]))}`)
    }
    return [`-- stacked bars: ${ws.length}, ${bad.length ? bad.length + ' misplaced' : 'each where the one before it ends'}`, ...bad]
  }

  /**
   * Every value chip (an allowed value, a default) inside its line's column: none reaches past the right edge of its
   * cell (in side by side: over the divider into the other side, or clipped at the panel's edge). Positions differ
   * between machines: only the verdict and the chips that cross are written.
   */
  function chipsInColumn() {
    const chips = [...document.querySelectorAll('.lb-pane .lb-c .lb-tk-e, .lb-pane .lb-vals > .lb-tk-c')]
    const bad = []
    for (const ch of chips) {
      const a = ch.getBoundingClientRect()
      const c = ch.closest('.lb-c').getBoundingClientRect()
      if (a.width && (a.right > c.right + 0.5 || a.left < c.left - 0.5))
        bad.push(`! chip ${q(ch.textContent.slice(0, 60))} crosses its column`)
    }
    return [
      `-- value chips: ${chips.length}, ${bad.length ? bad.length + (bad.length === 1 ? ' crosses its' : ' cross their') + ' column' : 'each inside its column'}`,
      ...bad,
    ]
  }

  /**
   * Each stacked entry's examples column: at the top of its entry (fixed: the embed's) or further down (sticky: it
   * follows the view). Positions differ between machines: only where it is, in words.
   */
  function exColumns() {
    const out = []
    for (const c of document.querySelectorAll('.av-stk-ex')) {
      const body = c.closest('.av-stk-b')
      if (!body) continue
      // the entry's top: its body's, less the lines not drawn above the view (the body is placed that far down)
      const view = c.closest('.av-stk')?.__stack?.views?.get(c.dataset.id)
      const d = c.getBoundingClientRect().top - body.getBoundingClientRect().top + (view?.skipped ?? 0)
      out.push(
        `-- examples column of ${q(c.dataset.id ?? '')}: ${Math.abs(d - 8) <= 2 ? 'at the top of its entry' : d > 10 ? 'below the top of its entry (follows the view)' : 'above its entry'}`,
      )
    }
    return out.length ? out : ['-- no examples column']
  }

  /**
   * The examples panels and columns in words: their sections, the response selector (selected marked *) and the titles
   * shown; then the responses switch of each lines pane. What a pick in one changes in the other, in a few lines (the
   * DOM snapshot keeps a panel's content past its budget as hashes).
   */
  function exState() {
    const out = []
    for (const p of document.querySelectorAll('.lb-ex')) {
      const col = p.closest('.av-stk-ex')
      const where = col
        ? `column ${q(col.dataset.id ?? '')}`
        : p.closest('.av-expane')
          ? 'column'
          : p.closest('.lb-exs')
            ? 'panel'
            : 'block'
      const secs = [...p.querySelectorAll('.lb-ex-sn')].map((x) => x.textContent).join(', ')
      const sel = [...p.querySelectorAll('[data-act="ex-resp"]')].map(
        (b) => b.textContent + (b.getAttribute('aria-selected') === 'true' ? '*' : ''),
      )
      const shown = [...p.querySelectorAll('.lb-ex-i .lb-ex-w')].map((x) => x.textContent.trim())
      out.push(
        `-- examples ${where}: sections ${secs || 'none'}; responses ${sel.join(' ') || '(no selector)'}; shown ${shown.join(' | ') || 'none'}`,
      )
    }
    for (const pane of document.querySelectorAll('.lb-pane')) {
      const picks = [...pane.querySelectorAll('[data-act="pick"][data-key^="rs:"]')]
      if (picks.length)
        out.push(
          `-- lines' responses: ${picks.map((b) => b.querySelector('.lb-label')?.textContent + (b.getAttribute('aria-selected') === 'true' ? '*' : '')).join(' ')}`,
        )
    }
    return out.length ? out : ['-- no examples']
  }

  /**
   * The search's matches as marked: the ranges of the page's `av-find` highlight, how many lie in a shadow root, and
   * whether a stylesheet of that root carries the `::highlight(av-find)` rule (what paints them there).
   */
  function highlights() {
    const h = typeof CSS !== 'undefined' && CSS.highlights ? CSS.highlights.get('av-find') : undefined
    if (!h) return ['-- no highlight API: lines marked ' + document.querySelectorAll('[data-av-find]').length]
    const ranges = [...h]
    const roots = new Set(ranges.map((r) => r.startContainer.getRootNode()).filter((r) => r instanceof ShadowRoot))
    const ruled = [...roots].every((r) =>
      r.adoptedStyleSheets.some((s) => [...s.cssRules].some((c) => c.selectorText?.includes('::highlight(av-find)'))),
    )
    const inShadow = ranges.filter((r) => r.startContainer.getRootNode() instanceof ShadowRoot).length
    return [
      `-- highlight av-find: ${ranges.length ? 'ranges' : 'no ranges'}, ${inShadow === ranges.length && ranges.length ? 'all in a shadow root' : inShadow ? 'some in a shadow root' : 'none in a shadow root'}, ${roots.size ? (ruled ? 'its stylesheet has the rule' : '! no rule in its stylesheet') : ''}`,
    ]
  }

  /** the shells' roots in the story (the main viewer's and the embed's: the size containers of api-viewer-next#008) */
  const shellRoots = () =>
    [...document.querySelectorAll('#storybook-root .av-root')].filter((r) => r.matches(':has(> .av-body), .av-embed'))
  /** an element drawn (not hidden, not invisible, not empty) */
  const drawn = (el) => {
    if (el.hidden) return false
    const cs = getComputedStyle(el)
    const r = el.getBoundingClientRect()
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0
  }

  /**
   * Whether everything fits its width (api-viewer-next#008 AC-1): how far the page scrolls sideways, how far a shell's
   * root overflows, and how many of its panes drawn stick out of the root or overflow sideways (a viewport in the pane:
   * its lines, its tree; a resize handle straddling the pane's edge is no overflow). Overlays closed (hidden) are not counted. px, rounded: 0 is the verdict.
   */
  function fits() {
    const px = (n) => Math.max(0, Math.round(n))
    const de = document.documentElement
    const page = px(Math.max(de.scrollWidth, document.body.scrollWidth) - de.clientWidth)
    let root = 0
    const bad = []
    for (const r of shellRoots()) {
      const rr = r.getBoundingClientRect()
      root = Math.max(root, px(r.scrollWidth - r.clientWidth), px(rr.right - de.clientWidth))
      const panes = [...r.querySelectorAll(':scope > .av-body > *, :scope > .av-embed-in, :scope > .av-entry-head')].filter(drawn)
      for (const p of panes) {
        const b = p.getBoundingClientRect()
        const over = Math.max(
          px(b.right - rr.right),
          px(rr.left - b.left),
          ...[...p.querySelectorAll('.lb-vp')].filter(drawn).map((v) => px(v.scrollWidth - v.clientWidth)),
        )
        if (over) bad.push(`! pane .${p.classList[0]} overflows ${over} px`)
      }
    }
    return [`-- fits: page ${page} · root ${root} · panes ${bad.length}`, ...bad]
  }

  /**
   * The docked layout of the main shell (api-viewer-next#008 T-23): the boxes of the sidebar, its scroller, the entry
   * pane and the examples column (from the root's top left), and the examples layer's computed padding and min-height.
   * A shell that was narrow and is wide again must give the same lines as one that never was.
   */
  function docked() {
    const r = shellRoots()[0]
    if (!r) return ['-- docked: no shell']
    const rr = r.getBoundingClientRect()
    const box = (sel) => {
      const el = r.querySelector(sel)
      if (!el) return `-- docked ${sel}: none`
      const b = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      const at = `${Math.round(b.left - rr.left)},${Math.round(b.top - rr.top)} ${Math.round(b.width)}x${Math.round(b.height)}`
      return `-- docked ${sel}: ${at} ${cs.position}${cs.visibility === 'hidden' ? ' hidden' : ''}${el.hidden ? ' [hidden]' : ''}`
    }
    const out = ['.av-outline', '.av-outline-scroll', '.av-main', '.av-expane'].map(box)
    const ly = r.querySelector('.av-expane .lb-sc > .lb-vp > .lb-ly')
    if (ly) {
      const cs = getComputedStyle(ly)
      out.push(`-- docked examples layer: padding ${cs.padding} · min-height ${cs.minHeight}`)
    }
    return out
  }

  /**
   * Where each region of the main shell is (api-viewer-next#008 T-16, T-17, T-34), one line each, from the classes of the
   * root and what is drawn: `outline:` docked | rail | drawer closed | drawer open | drawer search | none; `sheet:` none |
   * docked | bottom peek <px> | bottom open | side closed | side open; `inert:` the parts of the body that are inert (main,
   * outline, pane, stack) or none; `scrim:` on | off; `compact bar:` on | off. The widths decide closed from docked.
   */
  function regions() {
    const r = shellRoots().find((x) => x.querySelector(':scope > .av-body'))
    if (!r) return ['-- regions: no shell']
    const has = (c) => r.classList.contains(c)
    const w = r.getBoundingClientRect().width
    const body = r.querySelector(':scope > .av-body')
    const outline = body.querySelector(':scope > .av-outline')
    const pane = body.querySelector(':scope > .av-expane')
    let o = 'none'
    if (outline)
      o = has('av-left-search')
        ? 'drawer search'
        : has('av-left-open')
          ? 'drawer open'
          : has('av-left-rail')
            ? 'rail'
            : w < 900
              ? 'drawer closed'
              : 'docked'
    let sh = 'none'
    if (pane && !pane.hidden) {
      const h = Math.round(pane.getBoundingClientRect().height)
      if (w >= 1200) sh = 'docked'
      else if (w < 640) sh = has('av-right-open') ? 'bottom open' : has('av-right-peek') ? `bottom peek ${h}` : 'bottom closed'
      else sh = has('av-right-open') ? 'side open' : 'side closed'
    }
    const names = { 'av-main': 'main', 'av-outline': 'outline', 'av-expane': 'pane', 'av-stackpane': 'stack' }
    const inert = [...body.children]
      .filter((c) => c.hasAttribute('inert'))
      .map((c) => names[[...c.classList].find((k) => names[k])] ?? c.className)
    const scrim = r.querySelector('.av-scrim')
    const bar = r.querySelector(':scope > .av-tb')
    return [
      '-- regions',
      `-- outline: ${o}`,
      `-- sheet: ${sh}`,
      `-- inert: ${inert.length ? inert.join(', ') : 'none'}`,
      `-- scrim: ${scrim && drawn(scrim) ? 'on' : 'off'}`,
      `-- compact bar: ${bar && drawn(bar) ? 'on' : 'off'}`,
    ]
  }

  /**
   * The phone peek (api-viewer-next#008 D-06, R-07): its height, the grab's and the tabs' sizes, and whether every tab
   * lies inside the peek. `-- peek: none` when the sheet is not at peek.
   */
  function peek() {
    const r = shellRoots().find((x) => x.querySelector(':scope > .av-body > .av-expane'))
    if (!r?.classList.contains('av-right-peek')) return ['-- peek: none']
    const pane = r.querySelector(':scope > .av-body > .av-expane').getBoundingClientRect()
    const size = (b) => `${Math.round(b.width)}x${Math.round(b.height)}`
    const grab = r.querySelector('.av-expane .av-sheet-grab')
    const tabs = [...r.querySelectorAll('.av-expane [role="tab"]')].filter(drawn).map((t) => t.getBoundingClientRect())
    const out = tabs.filter((b) => b.top < pane.top - 0.5 || b.bottom > pane.bottom + 0.5)
    return [
      `-- peek: ${Math.round(pane.height)}`,
      `-- grab: ${grab && drawn(grab) ? size(grab.getBoundingClientRect()) : 'none'}`,
      `-- tabs: ${tabs.map(size).join(', ') || 'none'}`,
      tabs.length && !out.length ? '-- tab row inside' : `! tab row outside the peek (${out.length} of ${tabs.length})`,
    ]
  }

  /**
   * The touch targets of the shell (api-viewer-next#008 T-19, R-07): every control drawn that the design lists (the
   * compact bar, the sidebar's buttons, tree rows, tabs, segments, steps, switch segments, toggle rows, folds, copy,
   * the sheet's close and grab, the overview's sort header and toggles) must be at least 44 × 44 px (rows: their
   * height; a row's width is the list's). One line `-- targets: N under 44 (of M)` and one `! WxH selector text` per
   * target under. Run it in a `touch` scenario: the sizes are those of the coarse pointer.
   */
  function targets() {
    const SELECTORS = [
      '.av-tb button',
      '.av-outline button',
      '.av-outline .av-sb-search input',
      '.av-o-entry',
      '.av-o-group',
      '.av-o-hit',
      '.av-o-ovw',
      '.av-sb-tab',
      '.lb-xs-t',
      '.av-lk-tabs > *',
      '.av-expane [role="tab"]',
      '.av-cb-lay',
      '.av-cb-wd',
      '.av-cb-step',
      '.av-cb-more',
      '.av-cb-cnt',
      '.lb-xseg button',
      '.lb-xfmt button',
      '.lb-swi',
      '.lb-swmore',
      '.lb-r[data-act="toggle"]',
      '.lb-tg',
      '.lb-fact',
      '.lb-xd-fold',
      '.lb-xcp',
      '.av-sheet-grab',
      '.av-sheet-x',
      '.av-ovt-sort',
      '.av-ovt-x',
      '.av-stk-h',
      // history (task 007, api-viewer-next#008 Phase 8): the bar's buttons, the rows and their Diff icons, Retry, Load more
      '.av-hb button',
      '.av-hs-main',
      '.av-hs-diff',
      '.av-hs-btn',
      '.av-hs-more',
    ]
    /** the box a tap hits: the element's, grown by an absolutely placed ::before with negative insets (a hit area) */
    const hit = (el) => {
      const b = el.getBoundingClientRect()
      const cs = getComputedStyle(el, '::before')
      if (cs.content === 'none' || cs.position !== 'absolute') return b
      const out = (v) => Math.max(0, -(parseFloat(v) || 0))
      return { width: b.width + out(cs.left) + out(cs.right), height: b.height + out(cs.top) + out(cs.bottom) }
    }
    const seen = new Set()
    const small = []
    for (const r of shellRoots())
      for (const el of r.querySelectorAll(SELECTORS.join(','))) {
        if (seen.has(el) || !drawn(el)) continue
        seen.add(el)
        // a control in a closed overlay, hidden to the reader, is not a target (its `visibility` is inherited: `drawn`)
        const b = hit(el)
        if (b.width + 0.5 >= 44 && b.height + 0.5 >= 44) continue
        const name = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24)
        small.push(`! ${Math.round(b.width)}x${Math.round(b.height)} ${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${name}"`)
      }
    return [`-- targets: ${small.length} under 44 (of ${seen.size})`, ...small]
  }

  /**
   * How the change paths are drawn where they are listed (api-viewer-next#008 T-19, D-20): the open change list's rows
   * (`.av-cb-list .av-group`, a path is `.av-cpath`) and the overview's change rows (`.av-ovt-change`, `.av-ovt-cp`).
   * `-- change paths (list): inline` when every row has its path (and there is one), else `not inline (n of m)`;
   * `-- change paths (overview): …` the same; `none listed` when nothing is open.
   */
  function paths() {
    const of = (rows, path) => {
      const all = [...document.querySelectorAll(rows)].filter(drawn)
      const inline = all.filter((r) => r.querySelector(path)).length
      return !all.length ? 'none listed' : inline === all.length ? 'inline' : `not inline (${inline} of ${all.length})`
    }
    return [
      `-- change paths (list): ${of('#storybook-root .av-cb-list .av-group', '.av-cpath')}`,
      `-- change paths (overview): ${of('#storybook-root .av-ovt-change', '.av-ovt-cp')}`,
    ]
  }

  /**
   * The resizers and the minimap that are drawn (api-viewer-next#008 T-20, R-08, D-21): `-- resizers: none` or one line
   * per visible one (`.av-sb-resize`, `.av-ex-resize`, `.lb-xdiv`, `.lb-exs-rz`, `.av-cb-grip`), and `-- minimap:
   * preview | standard | none` (the lines' scrollbar of the entry pane). Not part of `regions`, so the baselines of T-16,
   * T-17 and T-34 stay as they are.
   */
  function resizers() {
    const out = []
    for (const el of document.querySelectorAll('#storybook-root :is(.av-sb-resize, .av-ex-resize, .lb-xdiv, .lb-exs-rz, .av-cb-grip)'))
      if (drawn(el)) out.push(`-- resizer drawn: .${[...el.classList].join('.')}`)
    const mm = document.querySelector('#storybook-root .av-lines .lb-mm')
    const mode = !mm ? 'none' : mm.classList.contains('lb-mm-preview') ? 'preview' : 'standard'
    return [out.length ? `-- resizers: ${out.length}` : '-- resizers: none', ...out, `-- minimap: ${mode}`]
  }

  /**
   * Where the focus is (api-viewer-next#008 Phase 3 Lows): `body`, the shell's `root`, or the element as
   * `tag.classes`, with `[in the peek's clipped content]` for an element inside the phone peek's examples pane that is
   * not its tab row, grab or close (the pane shows only that), and `[resizer]` for a resizer. Used by the `tabs` step
   * (Tab order) and after an Escape (`focus: root`).
   */
  function focus() {
    const a = document.activeElement
    if (!a || a === document.body || a === document.documentElement) return ['-- focus: body']
    if (shellRoots().includes(a)) return ['-- focus: root']
    const flags = []
    const r = a.closest('.av-root')
    const pane = a.closest('.av-expane')
    if (r?.classList.contains('av-right-peek') && pane && !a.matches('[role="tab"], .av-sheet-grab, .av-sheet-x'))
      flags.push("[in the peek's clipped content]")
    if (a.matches('.av-sb-resize, .av-ex-resize, .lb-xdiv, .lb-exs-rz, .av-cb-grip')) flags.push('[resizer]')
    return [
      `-- focus: ${a.tagName.toLowerCase()}${a.classList.length ? '.' + [...a.classList].join('.') : ''}${flags.length ? ' ' + flags.join(' ') : ''}`,
    ]
  }

  /**
   * Where the reader is in the entry pane (api-viewer-next#008 AC-2): the line at the top of the view and how far it is
   * above the view's top (px), then every open row of the pane (collected by scrolling it, then put back exactly where
   * it was, so the place is unchanged).
   */
  async function place() {
    const vp = document.querySelector('.av-lines .lb-vp')
    const sc = vp?.__scroller
    if (!sc || !visible(vp)) return ['-- place: no lines']
    const top = vp.getBoundingClientRect().top
    const first = [...vp.querySelectorAll('.lb-pane > [data-k]')].find((r) => r.getBoundingClientRect().bottom > top + 0.5)
    const y = sc.y
    const out = [
      `-- place: top line ${first?.dataset.k ?? 'none'}, ${first ? Math.round(top - first.getBoundingClientRect().top) : 0} px above the view, scrolled ${y > 0 ? 'down' : 'to the top'}`,
    ]
    const open = new Set()
    const to = (v) => {
      sc.scrollTo(v)
      sc.flush()
    }
    for (let at = 0; ; at += Math.max(100, sc.view / 2)) {
      to(at)
      await frames(2)
      for (const r of vp.querySelectorAll('.lb-pane > [data-act="toggle"][aria-expanded="true"]')) open.add(r.dataset.k)
      if (sc.y >= sc.max - 1) break
    }
    to(y)
    await frames(2)
    out.push(`-- open rows: ${[...open].sort().join(' ') || 'none'}`)
    return out
  }

  /**
   * The history bar's layout (api-viewer-next#008 Phase 8, T-29, T-37): its rows (the parts drawn, grouped by their top),
   * whether the pickers fill a row of their own, the pickers' widths, the exit (label or icon), the status (visible and
   * not clipped, or kept for screen readers only), an open picker's list (as wide as the pickers' row or its own width),
   * and the compact changes row under the bar.
   */
  function hbar() {
    const bar = [...document.querySelectorAll('.av-hb')].find(drawn)
    if (!bar) return ['-- history bar: none']
    const PARTS = {
      chip: '.av-hb-chip',
      'View | Diff': '.av-hb-seg',
      pickers: '.av-hb-picks',
      status: '.av-hb-status',
      Retry: '.av-hb-retry',
      exit: '.av-hb-exit',
    }
    const parts = Object.entries(PARTS)
      .map(([name, sel]) => ({ name, el: bar.querySelector(`:scope > ${sel}`) }))
      .filter((p) => p.el && drawn(p.el) && p.el.getBoundingClientRect().width > 1)
      .map((p) => ({ ...p, b: p.el.getBoundingClientRect() }))
    const rows = []
    for (const p of [...parts].sort((a, b) => a.b.top - b.b.top || a.b.left - b.b.left)) {
      const row = rows.find((r) => Math.abs(r.top - p.b.top) < 8 || (p.b.top < r.bottom - 4 && p.b.bottom > r.top + 4))
      if (row) {
        row.parts.push(p)
        row.bottom = Math.max(row.bottom, p.b.bottom)
      } else rows.push({ top: p.b.top, bottom: p.b.bottom, parts: [p] })
    }
    const out = [`-- history bar: ${rows.length} row${rows.length === 1 ? '' : 's'}`]
    rows.forEach((r, i) =>
      out.push(
        `-- row ${i + 1}: ${r.parts
          .sort((a, b) => a.b.left - b.b.left)
          .map((p) => p.name)
          .join(', ')}`,
      ),
    )
    const cs = getComputedStyle(bar)
    const inner = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    const picks = bar.querySelector(':scope > .av-hb-picks')
    if (picks && drawn(picks)) {
      const pw = picks.getBoundingClientRect().width
      const alone = rows.find((r) => r.parts.some((p) => p.name === 'pickers'))?.parts.length === 1
      out.push(
        alone && Math.abs(pw - inner) <= 1
          ? '-- pickers: a full row of their own'
          : `-- pickers: ${Math.round(pw)} of ${Math.round(inner)} px${alone ? '' : ', beside other parts'}`,
      )
      const pk = [...picks.querySelectorAll(':scope > .av-hb-pick')].map((e) => e.getBoundingClientRect().width)
      if (pk.length === 2)
        out.push(Math.abs(pk[0] - pk[1]) <= 1 ? '-- pickers: two equal halves' : `-- pickers: ${pk.map(Math.round).join(' + ')} px`)
      for (const e of picks.querySelectorAll(':scope > .av-hb-pick :is(.av-hb-lab, .av-hs-tag)'))
        if (e.scrollWidth > e.clientWidth + 1) out.push(`! picker label clipped "${e.textContent}"`)
    }
    const exit = bar.querySelector(':scope > .av-hb-exit')
    if (exit)
      out.push(
        `-- exit: ${exit.querySelector('.av-hb-exit-l') && drawn(exit.querySelector('.av-hb-exit-l')) ? 'label' : 'icon'} "${exit.getAttribute('aria-label')}"`,
      )
    const st = bar.querySelector(':scope > .av-hb-status')
    if (st) {
      const b = st.getBoundingClientRect()
      if (b.width <= 1) out.push('-- status: for screen readers only')
      else if (st.scrollWidth > st.clientWidth + 1)
        out.push(`! status clipped (${st.clientWidth} of ${st.scrollWidth} px) "${st.textContent}"`)
      else out.push(`-- status: shown, not clipped "${st.textContent}"`)
    }
    const list = [...document.querySelectorAll('#lb-layer .lb-swpop')].find(drawn)
    if (list && picks) {
      const lb = list.getBoundingClientRect()
      const pb = picks.getBoundingClientRect()
      out.push(
        Math.abs(lb.width - pb.width) <= 1 && Math.abs(lb.left - pb.left) <= 1
          ? "-- list: as wide as the pickers' row"
          : '-- list: its own width',
      )
      if (lb.right > document.documentElement.clientWidth + 0.5)
        out.push(`! list past the page's right edge by ${Math.round(lb.right - document.documentElement.clientWidth)} px`)
    }
    const compact = [...bar.parentElement.querySelectorAll('.av-cb-compact')].find(drawn)
    if (compact)
      out.push(
        compact.getBoundingClientRect().top >= bar.getBoundingClientRect().bottom - 1
          ? '-- changes row: under the bar'
          : '! changes row not under the bar',
      )
    return out
  }

  /**
   * The History tab's rows (task 007 D-31, api-viewer-next#008 R-07): how many are drawn, their heights, and how many of
   * their Diff icons are shown (opacity 1) without a hover: on touch every one is.
   */
  function hrows() {
    const rows = [...document.querySelectorAll('.av-hs-list > .av-hs-i')].filter(drawn)
    if (!rows.length) return ['-- history rows: none']
    const hs = [...new Set(rows.map((r) => Math.round(r.getBoundingClientRect().height)))]
    const icons = rows.map((r) => r.querySelector('.av-hs-diff')).filter(Boolean)
    const shown = icons.filter((i) => getComputedStyle(i).opacity === '1')
    return [`-- history rows: ${rows.length}, ${hs.join(' / ')} px high`, `-- Diff icons shown: ${shown.length} of ${icons.length}`]
  }

  window.__ui = {
    hbar,
    hrows,
    ready,
    snap,
    scrolled,
    quiet,
    frames,
    overlaps,
    chipsInColumn,
    exColumns,
    exState,
    highlights,
    fits,
    docked,
    place,
    regions,
    targets,
    peek,
    paths,
    resizers,
    focus,
  }
})()
