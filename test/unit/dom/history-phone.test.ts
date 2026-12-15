// History on a phone, fix cycle 1 of api-viewer-next#008 Phase 8 (work/verify-phase8.md):
// - F1  below 640 px the bar's status is hidden (for screen readers only) once the version is shown, never while it
//       loads: `data-status` on `.av-hb-status` and the stylesheet's rule (T-29).
// - F2  at 320 px the side's badge keeps its width, only `current` ellipsizes (the stylesheet; geometry: UI case).
// - F4  `SegPop`'s opt-in `matchWidth`: the list takes the element's width and left edge; without it, its own width.
//       The embed's history bar below 640 px passes the pickers' row, at 768 nothing.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createEmbed } from '../../../src/dom/embed'
import { SegPop } from '../../../src/lines/seg-fit'
import { createSession, type Session } from '../../../src/session/session'
import { deferred, fakeHistory, petsInput, THREE } from '../../helpers/history-provider'
import { scanCss } from '../../helpers/css-rules'
import { host } from '../../helpers/geometry'
import { narrow, tick, until } from '../../helpers/narrow'
import { widths } from '../../helpers/widths'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function petsSession(): Promise<Session> {
  const s = createSession(petsInput(3), { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  return s
}

/** happy-dom has no layout: the pickers' row 354 px wide at 18 px, a picker 160 px at 18 px */
function stubRects() {
  const own = Element.prototype.getBoundingClientRect
  const rect = (left: number, width: number) =>
    ({ top: 100, left, right: left + width, bottom: 136, width, height: 36, x: left, y: 100, toJSON() {} }) as DOMRect
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.classList?.contains('av-hb-picks')) return rect(18, 354)
    if (this.classList?.contains('av-hb-pick')) return rect(18, 160)
    return own.call(this)
  }
  cleanups.push(() => {
    Element.prototype.getBoundingClientRect = own
  })
}

describe('F1 the loading status stays visible below 640 px', () => {
  it('f1 the status says loading (data-status="loading") while the read is held, then ready', async () => {
    const h = fakeHistory({ versions: THREE })
    const s = await petsSession()
    const { el, v } = await narrow(390, cleanups, { session: s, history: h.provider, entry: 'GET /pets' })
    const gate = deferred()
    h.gate.read = gate
    void v.openHistory({ version: 'v2' })
    const status = () => el.querySelector<HTMLElement>('.av-hb .av-hb-status')
    await until(() => status()?.dataset.status === 'loading')
    expect(status()!.textContent).toMatch(/^Loading /)
    gate.resolve()
    await until(() => status()?.dataset.status === 'ready')
    expect(status()!.textContent).toMatch(/^Showing /)
  })

  it('f1 the stylesheet hides the status below 640 px only when it is ready; loading takes a line of its own', () => {
    const rules = scanCss('src/dom/styles.css')
    const phone = (r: { at: string[] }) => r.at.some((a) => /^@container av/.test(a) && a.replace(/\s+/g, '').includes('width<640px'))
    const hidden = rules.filter((r) => r.selectors.some((x) => x.includes('.av-hb-status')) && r.decls['clip-path'] === 'inset(50%)')
    expect(hidden.length).toBeGreaterThan(0)
    for (const r of hidden) {
      expect(phone(r)).toBe(true)
      expect(r.selectors.every((x) => x.includes('[data-status=ready]'))).toBe(true)
    }
    const loading = rules.filter((r) => phone(r) && r.selectors.some((x) => x.includes('.av-hb-status[data-status=loading]')))
    expect(loading.some((r) => r.decls['flex-basis'] === '100%')).toBe(true)
  })
})

describe('F2 at 320 px only `current` ellipsizes', () => {
  it('f2 the side badge keeps its width (min-content) and is never ellipsized; current is', () => {
    const rules = scanCss('src/dom/styles.css')
    const side = rules.filter((r) => r.selectors.some((x) => /\.av-hs-tag-(before|after)/.test(x) && x.includes('.av-hb-pick')))
    expect(side.some((r) => r.decls['min-width'] === 'min-content' || r.decls.flex === 'none')).toBe(true)
    expect(side.some((r) => r.decls['text-overflow'] === 'ellipsis')).toBe(false)
    const cur = rules.filter((r) => r.selectors.some((x) => x.includes('.av-hb-pick > .av-hs-tag-current')))
    expect(cur.some((r) => r.decls['text-overflow'] === 'ellipsis')).toBe(true)
  })
})

describe('F4 SegPop matchWidth', () => {
  function control() {
    const theme = document.createElement('div')
    theme.className = 'lb-root'
    const row = document.createElement('div')
    row.innerHTML =
      '<button type="button" data-act="pop">pick</button>' +
      '<div class="lb-swpop" role="listbox" hidden><div role="option" class="lb-swo" data-act="x" tabindex="-1">a</div><div role="option" class="lb-swo" data-act="x" tabindex="-1">b</div></div>'
    document.body.append(theme, row)
    const btn = row.querySelector('button')!
    const match = document.createElement('div')
    document.body.append(match)
    const own = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this === match) return { top: 50, left: 18, right: 372, bottom: 90, width: 354, height: 40, x: 18, y: 50, toJSON() {} } as DOMRect
      if (this === btn) return { top: 50, left: 200, right: 280, bottom: 80, width: 80, height: 30, x: 200, y: 50, toJSON() {} } as DOMRect
      return own.call(this)
    }
    cleanups.push(() => {
      Element.prototype.getBoundingClientRect = own
    })
    return { theme, btn, match }
  }
  const list = () => document.querySelector<HTMLElement>('#lb-layer .lb-swpop')!

  it('f4 with matchWidth the list takes the element’s width and left edge', () => {
    const { theme, btn, match } = control()
    const pop = new SegPop({ theme: () => theme, pick: () => undefined, matchWidth: () => match })
    cleanups.push(() => pop.destroy())
    pop.toggle(btn)
    expect(list().style.width).toBe('354px')
    expect(list().style.left).toBe('18px')
    expect(list().style.maxWidth).toBe('none')
  })

  it('f4 without it (and when it gives nothing) the list keeps its own width, under its button', () => {
    const { theme, btn } = control()
    const a = new SegPop({ theme: () => theme, pick: () => undefined })
    cleanups.push(() => a.destroy())
    a.toggle(btn)
    expect(list().style.width).toBe('')
    expect(list().style.left).toBe('200px')
    a.close()
    const b = new SegPop({ theme: () => theme, pick: () => undefined, matchWidth: () => undefined })
    cleanups.push(() => b.destroy())
    b.toggle(btn)
    expect(list().style.width).toBe('')
  })
})

describe('F4 the embed’s history bar below 640 px', () => {
  it('f4 390: the picker’s list is as wide as the pickers’ row; 768: its own width', async () => {
    for (const [w, full] of [
      [390, true],
      [768, false],
    ] as const) {
      widths(w, cleanups)
      const h = fakeHistory({ versions: THREE })
      const s = await petsSession()
      const el = host()
      el.style.height = '600px'
      const e = createEmbed(el, { session: s, worker: false, pointer: '#/paths/~1pets/get', history: h.provider } as never)
      cleanups.push(() => e.destroy())
      await until(() => !!el.querySelector('.av-embed-in [data-k]'))
      await tick()
      stubRects()
      await (e as unknown as { openHistory(r: { from: string }): Promise<boolean> }).openHistory({ from: 'v1' })
      await until(() => !!el.querySelector('.av-hb-pick[data-side="before"]'))
      el.querySelector<HTMLElement>('.av-hb-pick[data-side="before"]')!.click()
      await until(() => !!document.querySelector('#lb-layer .lb-swpop'))
      const pop = document.querySelector<HTMLElement>('#lb-layer .lb-swpop')!
      if (full) expect(pop.style.width).toBe('354px')
      else expect(pop.style.width).toBe('')
      document.body.click()
      e.destroy()
    }
  })
})
