/**
 * Segmented controls with an overflow (the lines' response / options switch):
 * markup `.lb-swseg` holding `.lb-swi` segments (`data-i`), a `.lb-swmore` "+N more" button and a `.lb-swpop` list of
 * `.lb-swo` options (`data-i`). Fitted after render: the segments that do not fit on their line (after what precedes
 * the control, before what follows it) hide behind "+N more", whose list shows only them; the chosen segment always
 * stays. The list opens in one layer above the page (`#lb-layer`, in the component's root node: the document or its
 * shadow root; or in a `portal`), so no line or column paints over it.
 *
 * Keyboard: ← / → / Home / End move between the shown segments and "+N more" (a segment is chosen as it is reached);
 * Enter, Space or ↓ on "+N more" opens its list; in the list ↑ / ↓ / Home / End move, Enter or Space chooses, Escape
 * closes it (back to "+N more"), Tab closes it.
 */
import { activeIn, inPath, portalOf, rootOf } from './root'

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
  // what follows the control on its line; the lines' hover line to required / optional stretches (it counts at its
  // minimum)
  for (let n = sw.nextElementSibling; n; n = n.nextElementSibling) {
    if (n.classList.contains('lb-brk')) break
    if (n.classList.contains('lb-lead')) {
      after += 16 + gap
      continue
    }
    const w = n.getBoundingClientRect().width
    if (w) after += w + gap
  }
  const avail = right - left - after
  const prev = sw.previousElementSibling
  const wrapped = () => !!prev && sw.getBoundingClientRect().top > prev.getBoundingClientRect().bottom - 4
  // a line that does not wrap: the control never takes a line of its own
  const wraps = cs.flexWrap !== 'nowrap' || cs.display !== 'flex'
  return { full: right - start - 2, wraps, fits: () => sw.scrollWidth + 4 <= avail && !wrapped() }
}

/** whether a control fits its line as drawn; undefined when it is not laid out (fitted before: measured again) */
function segFits(sw: HTMLElement): boolean | undefined {
  const more = sw.querySelector<HTMLElement>(':scope > .lb-swmore')
  if (!more) return undefined
  if (!more.hidden || sw.querySelector(':scope > .lb-swi[hidden]')) return false
  const m = space(sw)
  return m ? m.fits() : undefined
}

/** a segment that says it changed: its change mark has text */
const changedSeg = (s: HTMLElement) => !!s.querySelector('.lb-mk')?.textContent?.trim()

/** "+N more"'s mark: the hidden segments that changed, `● n` in the worst severity */
function markMore(mk: HTMLElement, changed: readonly HTMLElement[], n: number) {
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
  mk.textContent = segs.some(changedSeg) ? '● ' + segs.length : ''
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
  markMore(mk, changed, changed.length)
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

/**
 * The layer above the page the lists open in: one per root node (the document's body, or the shadow root the component
 * is in, so the component's stylesheet applies to it), or in the component's `portal`. Only a direct child is the
 * layer (a portal element inside the page keeps its own); it is removed once no list is open in it.
 */
function layerFor(el: HTMLElement): HTMLElement {
  const at = layerAt(el)
  const found = layerIn(at)
  if (found) return found
  const layer = parentOf(at).appendChild(Object.assign((el.ownerDocument ?? document).createElement('div'), { id: 'lb-layer' }))
  layerHooks.get(at)?.forEach((cb) => cb(layer))
  return layer
}

/** where the lists of the component at `el` open: its portal, else its root node (the document or its shadow root) */
export const layerAt = (el: Node): Document | ShadowRoot | HTMLElement => portalOf(el) ?? rootOf(el)
/** the document: its body; a shadow root or a portal element: itself */
const parentOf = (at: Document | ShadowRoot | HTMLElement): ParentNode => (at as Document).body ?? at
/** the layer open at `at` (a direct child of its parent), if any */
export const layerIn = (at: Document | ShadowRoot | HTMLElement): HTMLElement | undefined =>
  [...parentOf(at).children].find((c): c is HTMLElement => c.id === 'lb-layer')

/** who follows the layer of a place (api-viewer-next#008 D-14: a focus trap takes it in while it exists) */
const layerHooks = new Map<Node, Set<(layer: HTMLElement | undefined) => void>>()

/**
 * @internal `cb` with the layer at `at` (`layerAt`) after it is added, and with undefined after it is removed. Returns
 * the unsubscribe.
 */
export function onLayer(at: Document | ShadowRoot | HTMLElement, cb: (layer: HTMLElement | undefined) => void): () => void {
  let set = layerHooks.get(at)
  if (!set) layerHooks.set(at, (set = new Set()))
  set.add(cb)
  return () => {
    set.delete(cb)
    if (!set.size) layerHooks.delete(at)
  }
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
      /**
       * the element whose width and left edge the list takes when it opens (default none: the list keeps its own width,
       * under its button). Asked at each opening; undefined or null keeps the default for that one.
       */
      matchWidth?: () => Element | null | undefined
    },
  ) {
    document.addEventListener('click', this.onOutside, true)
    window.addEventListener('scroll', this.onScroll, { passive: true, capture: true })
  }

  /** the layer the open list is in */
  private layerEl: HTMLElement | null = null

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
    const t = this.o.theme()
    const l = layerFor(t)
    this.layerEl = l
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
    const m = this.o.matchWidth?.()?.getBoundingClientRect()
    if (m && m.width > 0) {
      pop.style.boxSizing = 'border-box'
      pop.style.width = `${m.width}px`
      pop.style.minWidth = '0'
      pop.style.maxWidth = 'none'
    }
    const left = m && m.width > 0 ? m.left : r.left
    pop.style.left = Math.max(8, Math.min(left, innerWidth - pop.offsetWidth - 8)) + 'px'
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
    // the layer goes with its last list (another component's list open in it keeps it)
    const l = this.layerEl
    this.layerEl = null
    if (l && !l.firstElementChild) {
      const at = l.parentNode === l.ownerDocument.body ? l.ownerDocument : (l.parentNode as ShadowRoot | HTMLElement | null)
      l.remove()
      if (at) layerHooks.get(at)?.forEach((cb) => cb(undefined))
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
    const i = opts.indexOf(activeIn(pop) as HTMLElement)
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
    if (!this.from) return
    // a click in the list's layer, or on a button that opens a list (it toggles its own): the path across shadow roots
    if (inPath(e, this.layerEl)) return
    if (e.composedPath().some((n) => n instanceof Element && n.getAttribute('data-act') === 'pop')) return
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
