/**
 * Segmented controls with an overflow (the lines' response / options switch, an example section's named examples):
 * markup `.lb-swseg` holding `.lb-swi` segments (`data-i`), a `.lb-swmore` "+N more" button and a `.lb-swpop` list of
 * `.lb-swo` options (`data-i`). Fitted after render: the segments that do not fit on their line (after what precedes
 * the control, before what follows it) hide behind "+N more", whose list shows only them; the chosen segment always
 * stays. The list opens in one layer above the page (`#lb-layer`), so no line or column paints over it.
 *
 * Keyboard: ← / → / Home / End move between the shown segments and "+N more" (a segment is chosen as it is reached);
 * Enter, Space or ↓ on "+N more" opens its list; in the list ↑ / ↓ / Home / End move, Enter or Space chooses, Escape
 * closes it (back to "+N more"), Tab closes it.
 */

/** what precedes and follows a control on its line, and whether it fits (measured without changing anything) */
function space(sw: HTMLElement) {
  const cell = sw.parentElement
  if (!cell) return undefined
  const box = cell.getBoundingClientRect()
  if (!box.width) return undefined
  const cs = getComputedStyle(cell)
  const right = box.right - (parseFloat(cs.paddingRight) || 0)
  const gap = parseFloat(cs.columnGap) || 7
  const start = box.left + (parseFloat(cs.paddingLeft) || 0)
  let left = start
  for (let p = sw.previousElementSibling; p; p = p.previousElementSibling) {
    const b = p.getBoundingClientRect()
    if (b.width) {
      left = Math.max(left, b.right + gap)
      break
    }
  }
  let after = 0
  // an example's picker: a sibling wrapped to the next line (the sidebar's controls) is not on its line
  const pick = sw.classList.contains('lb-xpick')
  const own = sw.getBoundingClientRect()
  // what follows the control on its line; the lines' hover line to required / optional stretches (it counts at its
  // minimum), an example header's gap stretches to nothing
  for (let n = sw.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.classList.contains('lb-brk')) break
    if (n.classList.contains('lb-lead')) {
      after += 16 + gap
      continue
    }
    if (n.classList.contains('lb-xgap')) continue
    const nb = n.getBoundingClientRect()
    if (pick && nb.height && own.height && nb.top >= own.bottom - 2) break
    const w = nb.width
    if (w) after += w + gap
  }
  const avail = right - left - after
  const prev = sw.previousElementSibling
  const wrapped = () => !!prev && sw.getBoundingClientRect().top > prev.getBoundingClientRect().bottom - 4
  // a line that does not wrap (an example's title line): the control never takes a line of its own
  const wraps = !sw.classList.contains('lb-xpick') && (cs.flexWrap !== 'nowrap' || cs.display !== 'flex')
  // a picker that grows into the room left is as wide as that room: what it holds is what is measured
  const width = () => {
    if (!pick) return sw.scrollWidth
    const kids = [...sw.children].filter((c) => !(c as HTMLElement).hidden && !c.classList.contains('lb-swpop')) as HTMLElement[]
    const sum = kids.reduce((w, k) => w + k.offsetWidth, 0)
    return sum ? Math.min(sw.scrollWidth, sum + 2 * kids.length + 4) : sw.scrollWidth
  }
  return { full: right - start - 2, wraps, fits: () => width() + 4 <= avail && !wrapped() }
}

/** whether a control fits its line as drawn; undefined when it is not laid out (fitted before: measured again) */
export function segFits(sw: HTMLElement): boolean | undefined {
  const more = sw.querySelector<HTMLElement>(':scope > .lb-swmore')
  if (!more) return undefined
  if (!more.hidden || sw.querySelector(':scope > .lb-swi[hidden]')) return false
  const m = space(sw)
  return m ? m.fits() : undefined
}

/** a segment that says it changed: a change mark with text (the lines), or a change dot (examples) */
const changedSeg = (s: HTMLElement) => !!s.querySelector('.lb-mk')?.textContent?.trim() || !!s.querySelector('.lb-xdot')

/** the change dot's colour of segments: one kind, or a change */
const dotKind = (segs: readonly HTMLElement[]): 'add' | 'rem' | 'chg' => {
  const ks = new Set(segs.map((s) => (s.querySelector('.lb-xdot-add') ? 'add' : s.querySelector('.lb-xdot-rem') ? 'rem' : 'chg')))
  return ks.size === 1 ? ([...ks][0] as 'add' | 'rem' | 'chg') : 'chg'
}

/** "+N more"'s mark: the hidden segments that changed (the lines: `● n` in the worst severity; examples: a dot and n) */
function markMore(sw: HTMLElement, mk: HTMLElement, changed: readonly HTMLElement[], n: number) {
  if (sw.classList.contains('lb-xpick')) {
    mk.className = 'lb-mk lb-xmk'
    mk.innerHTML = changed.length ? `<span class="lb-xdot lb-xdot-${dotKind(changed)}" aria-hidden="true"></span>${n}` : ''
    return
  }
  mk.textContent = changed.length ? '● ' + n : ''
  const worst = changed
    .map((s) =>
      s.classList.contains('lb-rem')
        ? 'lb-sev-b'
        : ((s.querySelector('.lb-mk')!.className.match(/lb-sev-\w/) ?? [])[0] ??
          (s.classList.contains('lb-add') ? 'lb-sev-n' : 'lb-sev-u')),
    )
    .sort((a, b) => 'brdnau'.indexOf(a[7]!) - 'brdnau'.indexOf(b[7]!))[0]
  mk.className = 'lb-mk ' + (worst ?? '')
}

/** fit one control from scratch: every segment shown, then hidden one by one (the last first) until it fits */
export function fitSegments(sw: HTMLElement): void {
  const segs = [...sw.querySelectorAll<HTMLElement>(':scope > .lb-swi')]
  const more = sw.querySelector<HTMLElement>(':scope > .lb-swmore')
  if (!more) return
  segs.forEach((s) => {
    s.hidden = false
  })
  more.hidden = true
  more.classList.remove('lb-swdrop')
  const m = space(sw)
  if (!m || m.fits()) return
  const order = segs.filter((s) => !s.classList.contains('lb-on')).reverse()
  more.hidden = false
  // measured with the widest label "+N more" will have (and its change mark), so filling it in later cannot push it over
  const mk = more.querySelector<HTMLElement>('.lb-mk')!
  more.querySelector('.lb-label')!.textContent = '+' + segs.length + ' more'
  if (sw.classList.contains('lb-xpick')) markMore(sw, mk, segs.filter(changedSeg), segs.length)
  else mk.textContent = segs.some(changedSeg) ? '● ' + segs.length : ''
  let hidden = 0
  for (const s of order) {
    if (m.fits()) break
    s.hidden = true
    hidden++
  }
  if (!m.fits() && m.wraps) {
    // a narrow cell: the control takes its own line and fits that (on a line that does not wrap, the chosen one and
    // "+N more" stay: the chosen name ellipsizes)
    segs.forEach((s) => {
      s.hidden = false
    })
    hidden = 0
    for (const s of order) {
      if (sw.scrollWidth + 4 <= m.full) break
      s.hidden = true
      hidden++
    }
  }
  if (!hidden) {
    more.hidden = true
    return
  }
  // a line that does not wrap with no room even for the chosen one and "+N more": the chosen one's name opens the list
  // of them all (a dropdown)
  const on = segs.find((s) => s.classList.contains('lb-on'))
  const pick = !m.fits() && !m.wraps && on ? on : undefined
  if (pick) pick.hidden = true
  const hid = new Set(segs.filter((s) => s.hidden).map((s) => s.dataset.i))
  const changed = segs.filter((s) => s.hidden && changedSeg(s))
  more.classList.toggle('lb-swdrop', !!pick)
  more.querySelector('.lb-label')!.textContent = pick ? (pick.querySelector('.lb-label')?.textContent ?? '') : '+' + hid.size + ' more'
  markMore(sw, mk, changed, changed.length)
  showOptions(sw, hid)
}

/** the list behind "+N more" shows the hidden segments' options (and the headings of the groups that have one) */
function showOptions(sw: HTMLElement, hid: ReadonlySet<string | undefined>) {
  sw.querySelectorAll<HTMLElement>('.lb-swpop .lb-swo').forEach((o) => {
    o.hidden = !hid.has(o.dataset.i)
  })
  sw.querySelectorAll<HTMLElement>('.lb-swpop .lb-swg').forEach((g) => {
    let n = g.nextElementSibling as HTMLElement | null
    let any = false
    while (n && !n.classList.contains('lb-swg')) {
      if (!n.hidden) any = true
      n = n.nextElementSibling as HTMLElement | null
    }
    g.hidden = !any
  })
}

/** fit every control of `roots` that does not fit (reads first, then the hide-one-by-one fitting of each one that does not) */
export function fitAll(roots: readonly Element[], sel = '.lb-swseg'): void {
  const all = roots.flatMap((r) => [...(r.matches(sel) ? [r as HTMLElement] : []), ...r.querySelectorAll<HTMLElement>(sel)])
  // fresh markup (every segment shown, no "+N more") is measured as it is; a control fitted before starts over
  const tight = all.filter((sw) => segFits(sw) === false)
  for (const sw of tight) fitSegments(sw)
}

/** ← / → / Home / End on a segment or "+N more": the element to go to (shown segments, then "+N more"), or undefined */
export function segKey(e: KeyboardEvent, el: HTMLElement): HTMLElement | undefined {
  const sw = el.closest<HTMLElement>('.lb-swseg')
  if (!sw) return undefined
  const stops = [...sw.querySelectorAll<HTMLElement>(':scope > .lb-swi[role="tab"]:not([hidden]), :scope > .lb-swmore:not([hidden])')]
  const i = stops.indexOf(el)
  if (i < 0) return undefined
  if (e.key === 'ArrowRight') return stops[(i + 1) % stops.length]
  if (e.key === 'ArrowLeft') return stops[(i - 1 + stops.length) % stops.length]
  if (e.key === 'Home') return stops[0]
  if (e.key === 'End') return stops[stops.length - 1]
  return undefined
}

/** the layer above the page the lists open in (one per page) */
function layer(): HTMLElement {
  return document.getElementById('lb-layer') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'lb-layer' }))
}

/**
 * The list of a "+N more" (or of a dropdown) open in the layer: a copy of the control's `.lb-swpop`, placed under its
 * button (above it when there is no room), the first option shown focused. One list open per component.
 */
export class SegPop {
  private from: HTMLElement | null = null
  private pop: HTMLElement | null = null

  constructor(
    private o: {
      /** the element whose classes and theme the layer takes (the list's colours are the lines' tokens) */
      theme: () => HTMLElement
      /** an option chosen (a click, Enter or Space): its element in the list */
      pick: (option: HTMLElement) => void
    },
  ) {
    document.addEventListener('click', this.onOutside, true)
    window.addEventListener('scroll', this.onScroll, { passive: true, capture: true })
  }

  /** the button whose list is open */
  get button(): HTMLElement | null {
    return this.from
  }

  toggle(btn: HTMLElement): void {
    if (this.from === btn) {
      this.close()
      return
    }
    this.close()
    const src = btn.parentElement?.querySelector<HTMLElement>(':scope > .lb-swpop')
    if (!src) return
    const l = layer()
    const t = this.o.theme()
    l.className = t.className
    if (t.hasAttribute('data-theme')) l.setAttribute('data-theme', t.getAttribute('data-theme')!)
    else l.removeAttribute('data-theme')
    const pop = src.cloneNode(true) as HTMLElement
    pop.hidden = false
    pop.addEventListener('click', (e) => {
      const opt = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
      if (opt) this.choose(opt)
    })
    pop.addEventListener('keydown', this.onKey)
    l.innerHTML = ''
    l.appendChild(pop)
    this.pop = pop
    this.from = btn
    btn.setAttribute('aria-expanded', 'true')
    const r = btn.getBoundingClientRect()
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px'
    pop.style.top = (r.bottom + 4 + pop.offsetHeight > innerHeight ? Math.max(8, r.top - 4 - pop.offsetHeight) : r.bottom + 4) + 'px'
    ;(
      pop.querySelector<HTMLElement>('.lb-swo:not([hidden])[aria-selected="true"]') ??
      pop.querySelector<HTMLElement>('.lb-swo:not([hidden])')
    )?.focus({
      preventScroll: true,
    })
  }

  /** close the list (`focus`: back to its button) */
  close(focus = false): void {
    const btn = this.from
    if (btn) btn.setAttribute('aria-expanded', 'false')
    this.from = null
    if (this.pop) {
      this.pop.remove()
      this.pop = null
    }
    if (focus && btn?.isConnected) btn.focus({ preventScroll: true })
  }

  private choose(opt: HTMLElement) {
    this.close()
    this.o.pick(opt)
  }

  private onKey = (e: KeyboardEvent) => {
    const pop = this.pop
    if (!pop) return
    const opts = [...pop.querySelectorAll<HTMLElement>('.lb-swo:not([hidden])')]
    const i = opts.indexOf(document.activeElement as HTMLElement)
    let to: HTMLElement | undefined
    switch (e.key) {
      case 'ArrowDown':
        to = opts[i < 0 ? 0 : (i + 1) % opts.length]
        break
      case 'ArrowUp':
        to = opts[i < 0 ? opts.length - 1 : (i - 1 + opts.length) % opts.length]
        break
      case 'Home':
        to = opts[0]
        break
      case 'End':
        to = opts[opts.length - 1]
        break
      case 'Enter':
      case ' ':
        if (i >= 0) {
          e.preventDefault()
          this.choose(opts[i]!)
        }
        return
      case 'Escape':
        e.preventDefault()
        e.stopPropagation()
        this.close(true)
        return
      case 'Tab':
        this.close(true)
        return
      default:
        return
    }
    e.preventDefault()
    to?.focus({ preventScroll: true })
  }

  private onOutside = (e: MouseEvent) => {
    const t = e.target as HTMLElement
    if (!this.from || t.closest?.('#lb-layer') || t.closest?.('[data-act="pop"]')) return
    this.close()
  }

  private onScroll = (e: Event) => {
    // the list itself scrolling (a long list) keeps it open
    if (this.pop && e.target instanceof Node && this.pop.contains(e.target)) return
    if (this.from) this.close()
  }

  destroy(): void {
    this.close()
    document.removeEventListener('click', this.onOutside, true)
    window.removeEventListener('scroll', this.onScroll, true)
  }
}
