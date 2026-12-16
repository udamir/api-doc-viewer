// The compact changes bar below 640 px (api-viewer-next#008 D-05, D-22; design.md T-06): a chip with the count, summary
// dots, previous / position / next and a "Filters and view options" button. The menu behind it (a disclosure, not a
// dialog) holds the type counts and By words and the note that replaces the layout switch; filter taps keep it open,
// Escape and a tap outside close it and return the focus. The markup of a bar that is not compact is the one of 0.3.5.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { type ChangesBar, type ChangesBarData, type ChangesBarEvents, createChangesBar } from '../../../src/dom/changes-bar'
import type { ChangeGroup, DiffType } from '../../../src/core/types'
import { host } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

/** `setCompact` is `@internal`: it is not on the public `ChangesBar` type */
type Compact = ChangesBar & { setCompact(on: boolean): void }

const g = (i: number, type: DiffType, o: Partial<ChangeGroup> = {}): ChangeGroup => ({
  key: 'g' + i,
  type,
  action: 'replace',
  description: `change ${i}`,
  scope: '',
  count: 1,
  path: '/p/' + i,
  pointers: ['/p/' + i],
  ...o,
})
const DATA: ChangesBarData = {
  status: 'changed',
  counts: [2, 0, 1, 0, 1, 0],
  groups: [g(0, 'breaking'), g(1, 'breaking'), g(2, 'non-breaking'), g(3, 'annotation')],
  layout: 'side-by-side',
  wordDiff: true,
  position: { position: 2, total: 4 },
}

function make(o: { compact?: boolean } = {}) {
  const h = host()
  const bar = createChangesBar(h, { expanded: false }) as Compact
  const ev: { [K in keyof ChangesBarEvents]?: ChangesBarEvents[K][] } = {}
  for (const e of ['filters', 'layout', 'step', 'wordDiff'] as const) bar.on(e, (x: any) => ((ev[e] as any[]) ??= []).push(x))
  bar.update(DATA)
  if (o.compact) bar.setCompact(true)
  return { h, bar, ev }
}
const click = (el: Element, o: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...o }))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const q = <T extends HTMLElement = HTMLElement>(bar: ChangesBar, sel: string) => bar.root.querySelector<T>(sel)
const more = (bar: ChangesBar) => q<HTMLButtonElement>(bar, '.av-cb-more')!
const menu = (bar: ChangesBar) => q(bar, '.av-cb-opts')
/** the menu is shown: the button says so, and the menu is there and not hidden */
const shown = (bar: ChangesBar) => more(bar).getAttribute('aria-expanded') === 'true' && !!menu(bar) && !menu(bar)!.hidden

describe('the compact changes bar', () => {
  it('t06_compact_row: the chip, the dots, previous / next and the menu button; the counts and the layout switch are not on the row', () => {
    const { bar } = make({ compact: true })
    expect(q(bar, '.av-cb-row > .av-cb-exp')).toBeTruthy()
    expect(q(bar, '.av-cb-sumdots')!.getAttribute('aria-hidden')).toBe('true')
    expect(q(bar, '.av-cb-nav')).toBeTruthy()
    expect(bar.root.querySelectorAll('.av-cb-nav .av-cb-step').length).toBe(2)
    expect(q(bar, '.av-cb-pos')!.textContent).toContain('2')
    const m = more(bar)
    expect(m).toBeTruthy()
    expect(m.getAttribute('aria-expanded')).toBe('false')
    expect(m.getAttribute('aria-controls')).toBeTruthy()
    expect(m.getAttribute('aria-label') ?? m.textContent).toMatch(/filters and view options/i)
    // the counts, By words and the note live in the menu only; the layout switch is gone
    for (const sel of ['.av-cb-cnt', '.av-cb-wd'])
      for (const el of bar.root.querySelectorAll(sel)) expect(el.closest('.av-cb-opts')).toBeTruthy()
    expect(q(bar, '.av-cb-lay')).toBeNull()
  })

  it('t06_menu: opens with aria-expanded, holds the counts and By words and the note, not the layout switch', () => {
    const { bar } = make({ compact: true })
    expect(shown(bar)).toBe(false)
    click(more(bar))
    expect(shown(bar)).toBe(true)
    const m = menu(bar)!
    expect(m.id).toBe(more(bar).getAttribute('aria-controls'))
    expect(m.getAttribute('role')).toBe('group')
    expect(m.querySelectorAll('.av-cb-cnt').length).toBe(3)
    expect(m.querySelector('.av-cb-wd')).toBeTruthy()
    expect(m.textContent).toMatch(/side by side needs a wider screen/i)
    expect(m.textContent).toMatch(/shown inline here/i)
    expect(m.querySelector('.av-cb-lay')).toBeNull()
    // the button again closes it
    click(more(bar))
    expect(shown(bar)).toBe(false)
    expect(more(bar).getAttribute('aria-expanded')).toBe('false')
  })

  it('t06_filters_keep_open: a count tap filters and the menu stays; By words too; a redraw keeps it open', () => {
    const { bar, ev } = make({ compact: true })
    click(more(bar))
    click(q(bar, '.av-cb-opts .av-cb-cnt[data-type="breaking"]')!)
    expect(ev.filters).toEqual([{ types: ['breaking'] }])
    expect(shown(bar)).toBe(true)
    // the host answers with the new filters: the bar redraws, the menu is still open
    bar.update({ ...DATA, filters: ['breaking'] })
    expect(shown(bar)).toBe(true)
    expect(q(bar, '.av-cb-opts .av-cb-cnt[data-type="breaking"]')!.getAttribute('aria-pressed')).toBe('true')
    click(q(bar, '.av-cb-opts .av-cb-wd')!)
    expect(ev.wordDiff).toEqual([{ on: false }])
    expect(shown(bar)).toBe(true)
    // no layout event can come from a compact bar
    expect(ev.layout).toBeUndefined()
  })

  it('t06_escape: Escape closes the menu and the focus returns to the button', () => {
    const { bar } = make({ compact: true })
    click(more(bar))
    const cnt = q<HTMLElement>(bar, '.av-cb-opts .av-cb-cnt')!
    cnt.focus()
    expect(key(cnt, 'Escape')).toBe(false)
    expect(shown(bar)).toBe(false)
    expect(document.activeElement).toBe(more(bar))
  })

  it('t06_outside: a click outside closes the menu and returns the focus; a click inside does not', () => {
    const { bar, h } = make({ compact: true })
    click(more(bar))
    click(q(bar, '.av-cb-opts')!)
    expect(shown(bar)).toBe(true)
    const outside = document.createElement('button')
    h.after(outside)
    click(outside)
    expect(shown(bar)).toBe(false)
    expect(document.activeElement).toBe(more(bar))
  })

  it('t06_not_compact: the markup of a bar that is not compact is the 0.3.5 one, also after being compact', () => {
    const plain = make()
    const html = plain.bar.root.innerHTML
    expect(html).toContain('av-cb-lay')
    expect(html).not.toContain('av-cb-more')
    expect(html).not.toContain('av-cb-opts')
    expect(html).not.toContain('av-cb-sumdots')
    expect(html).toContain('av-cb-counts')
    const was = make({ compact: true })
    expect(was.bar.root.innerHTML).not.toBe(html)
    was.bar.setCompact(false)
    // the list id differs per bar: compare with it blanked
    const norm = (s: string) => s.replace(/av-cb-\d+/g, 'av-cb-N')
    expect(norm(was.bar.root.innerHTML)).toBe(norm(html))
    expect(was.bar.root.querySelector('.av-cb-more')).toBeNull()
  })
})
