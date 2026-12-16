// The changes bar: counters that filter, the layout switch, previous / next with the position, the change list
// (expand / collapse, a row per change: dot, description, ×N; a click reveals the next usage), its height set with the
// handle (keys, double click, bounds) and kept page-wide.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  CHANGE_ROW,
  type ChangesBarEvents,
  clampListHeight,
  createChangesBar,
  LIST_MAX_ROWS,
  LIST_MIN_ROWS,
  LIST_ROWS,
  readListHeight,
  writeListHeight,
} from '../../../src/dom/changes-bar'
import type { ChangeGroup, DiffType } from '../../../src/core/types'
import { frames, host } from '../../helpers/geometry'
import { createController } from '../../../src/dom/controller'
import { createSession } from '../../../src/session/session'
import { compared } from '../../helpers/word-diff-session'

afterEach(() => {
  document.body.innerHTML = ''
  localStorage.clear()
})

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
const GROUPS = [
  g(0, 'breaking'),
  g(1, 'breaking', { count: 3, pointers: ['/a', '/b', '/c'], origin: '/components/schemas/Pet' }),
  g(2, 'non-breaking'),
  g(3, 'annotation'),
]
const click = (el: Element, o: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, ...o }))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

function make(o: Parameters<typeof createChangesBar>[1] = { expanded: true }) {
  const h = host()
  const bar = createChangesBar(h, o)
  const ev: { [K in keyof ChangesBarEvents]?: ChangesBarEvents[K][] } = {}
  for (const e of ['filters', 'layout', 'step', 'reveal', 'expand', 'resize'] as const)
    bar.on(e, (x: any) => ((ev[e] as any[]) ??= []).push(x))
  bar.update({
    status: 'changed',
    counts: [2, 0, 1, 0, 1, 0],
    groups: GROUPS,
    layout: 'side-by-side',
    position: { position: 0, total: 5 },
  })
  return { h, bar, ev }
}

describe('the changes bar', () => {
  it('status, a counter per type with changes, the layout switch, previous / next with the position, the list toggle', () => {
    const { h } = make()
    expect(h.querySelector('.av-cb-st')!.textContent).toBe('changed')
    expect([...h.querySelectorAll('.av-cb-cnt')].map((x) => `${(x as HTMLElement).dataset.type}:${x.textContent}`)).toEqual([
      'breaking:2',
      'non-breaking:1',
      'annotation:1',
    ])
    expect([...h.querySelectorAll('.av-cb-lay')].map((x) => `${x.textContent}:${x.getAttribute('aria-pressed')}`)).toEqual([
      'Side by side:true',
      'Inline:false',
    ])
    expect(h.querySelector('.av-cb-pos')!.textContent).toBe('– / 5')
    // opened by the option (closed by default)
    expect(h.querySelector('.av-cb-exp')!.getAttribute('aria-expanded')).toBe('true')
    // the status and the number of changes are one badge that opens and closes the list
    expect(h.querySelector('.av-cb-exp')!.textContent).toBe('changed: 4 changes▾')
  })

  it('a row per change: its dot, its description, ×N; no "via", where it is declared in the tooltip', async () => {
    const { h } = make()
    await frames()
    const rows = [...h.querySelectorAll<HTMLElement>('.av-glist .av-group')]
    expect(rows.map((r) => r.textContent)).toEqual(['change 0', 'change 1×3', 'change 2', 'change 3'])
    expect(rows[1]!.querySelector('.av-dot.av-t-breaking')).not.toBeNull()
    expect(h.textContent).not.toMatch(/\bvia\b/)
    expect(rows[1]!.title).toBe('Show this change · declared at /components/schemas/Pet\n/p/1')
  })

  it("where a change is: its path in the tooltip (default), on a second line from the entry ('inline'), or not at all", async () => {
    const at = '/paths/~1pets/post/requestBody/content/application~1json/schema/properties/name'
    const groups = [
      g(0, 'breaking', { path: at, pointers: [at] }),
      g(1, 'annotation', {
        path: '/components/schemas/Pet/properties/tag',
        address: 'common#/components/schemas/Pet/properties/tag',
        pointers: [],
      }),
    ]
    const { h, bar } = make()
    const draw = () => bar.update({ groups, base: '/paths/~1pets/post' })
    draw()
    await frames()
    const rows = () => [...h.querySelectorAll<HTMLElement>('.av-glist .av-group')]
    expect(rows()[0]!.title).toBe(`Show this change\n${at}`)
    // a workspace: the address in the file that declares it
    expect(rows()[1]!.title).toBe('Not located in the document\ncommon#/components/schemas/Pet/properties/tag')
    expect(h.querySelector('.av-cpath')).toBeNull()
    bar.setChangePath('inline')
    await frames()
    expect(rows().map((r) => r.querySelector('.av-cpath')?.textContent)).toEqual([
      'requestBody › content › application/json › schema › properties › name',
      'components › schemas › Pet › properties › tag',
    ])
    expect(rows()[0]!.classList.contains('av-group-path')).toBe(true)
    // two rows high: the list's height follows
    expect(h.querySelector<HTMLElement>('.av-glist')!.style.height).toBe(`${2 * 2 * CHANGE_ROW + 2}px`)
    bar.setChangePath('none')
    await frames()
    expect(rows()[0]!.title).toBe('Show this change')
    expect(h.querySelector('.av-cpath')).toBeNull()
  })

  it('c on a change: its path for the host (the copyPath event)', async () => {
    const { h, bar } = make()
    const copied: string[] = []
    bar.on('copyPath', (c) => copied.push(c.path))
    await frames()
    key(h.querySelector('.av-glist .av-group[data-i="2"]')!, 'c')
    expect(copied).toEqual(['/p/2'])
  })

  it('counters filter: one type only, again every type; Shift+click adds or removes one', () => {
    const { h, bar, ev } = make()
    click(h.querySelector('.av-cb-cnt[data-type="non-breaking"]')!)
    expect(ev.filters!.at(-1)!.types).toEqual(['non-breaking'])
    // the host applies it: the counters show what is kept, the list lists it
    bar.update({ counts: [2, 0, 1, 0, 1, 0], groups: GROUPS, filters: ['non-breaking'] })
    expect([...h.querySelectorAll('.av-cb-cnt')].map((x) => x.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false'])
    expect(h.querySelector('.av-cb-exp')!.textContent).toMatch(/^1 change[▸▾]$/)
    click(h.querySelector('.av-cb-cnt[data-type="non-breaking"]')!)
    expect(ev.filters!.at(-1)!.types).toEqual(['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified'])
    click(h.querySelector('.av-cb-cnt[data-type="breaking"]')!, { shiftKey: true })
    expect(ev.filters!.at(-1)!.types).toEqual(['breaking', 'non-breaking'])
  })

  it('the layout switch, previous / next, the position', () => {
    const { h, bar, ev } = make()
    click(h.querySelector('.av-cb-lay[data-layout="inline"]')!)
    click(h.querySelector('.av-cb-lay[data-layout="side-by-side"]')!)
    expect(ev.layout).toEqual([{ layout: 'inline' }])
    click(h.querySelector('.av-cb-step[data-dir="1"]')!)
    click(h.querySelector('.av-cb-step[data-dir="-1"]')!)
    expect(ev.step).toEqual([{ dir: 1 }, { dir: -1 }])
    bar.setPosition({ position: 3, total: 5 })
    expect(h.querySelector('.av-cb-pos')!.textContent).toBe('3 / 5')
  })

  it('a click on a change reveals it, the next usage on each click (Enter too)', async () => {
    const { h, ev } = make()
    await frames()
    const row = () => h.querySelector<HTMLElement>('.av-glist .av-group[data-i="1"]')!
    click(row())
    click(row())
    key(row(), 'Enter')
    click(row())
    expect(ev.reveal!.map((r) => `${r.group.key}@${r.usage}`)).toEqual(['g1@0', 'g1@1', 'g1@2', 'g1@0'])
    await frames()
    expect(row().textContent).toBe('change 1×3 · 1/3')
  })

  it('the list expands and collapses', () => {
    const { h, bar, ev } = make()
    click(h.querySelector('.av-cb-exp')!)
    expect(bar.expanded).toBe(false)
    expect(h.querySelector('.av-cb-list')).toBeNull()
    expect(h.querySelector('.av-cb-exp')!.getAttribute('aria-expanded')).toBe('false')
    click(h.querySelector('.av-cb-exp')!)
    expect(h.querySelector('.av-cb-list')).not.toBeNull()
    expect(ev.expand).toEqual([{ expanded: false }, { expanded: true }])
  })

  it('the list is resized with its handle: keys within bounds, a double click resets; kept page-wide', () => {
    const { h, bar, ev } = make()
    const grip = h.querySelector<HTMLElement>('.av-cb-grip')!
    expect(grip.getAttribute('role')).toBe('separator')
    expect(bar.listHeight).toBe(LIST_ROWS * CHANGE_ROW)
    key(grip, 'ArrowDown')
    expect(bar.listHeight).toBe((LIST_ROWS + 1) * CHANGE_ROW)
    expect(grip.getAttribute('aria-valuenow')).toBe(String((LIST_ROWS + 1) * CHANGE_ROW))
    expect(grip.getAttribute('aria-valuetext')).toBe(`${LIST_ROWS + 1} rows`)
    expect(readListHeight()).toBe((LIST_ROWS + 1) * CHANGE_ROW)
    key(grip, 'End')
    expect(bar.listHeight).toBe(LIST_MAX_ROWS * CHANGE_ROW)
    key(grip, 'Home')
    expect(bar.listHeight).toBe(LIST_MIN_ROWS * CHANGE_ROW)
    // the list never taller than its rows
    expect(h.querySelector<HTMLElement>('.av-glist')!.style.height).toBe(`${LIST_MIN_ROWS * CHANGE_ROW}px`)
    grip.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(bar.listHeight).toBe(LIST_ROWS * CHANGE_ROW)
    expect(ev.resize!.length).toBe(4)
    // a new bar starts with the reader's height
    key(grip, 'ArrowUp')
    const next = createChangesBar(host())
    expect(next.listHeight).toBe((LIST_ROWS - 1) * CHANGE_ROW)
    expect(clampListHeight(1)).toBe(LIST_MIN_ROWS * CHANGE_ROW)
    expect(clampListHeight(1e6)).toBe(LIST_MAX_ROWS * CHANGE_ROW)
  })

  it('the options: listHeight and expanded at the start; forgetHeight neither reads nor keeps the height', () => {
    writeListHeight(10 * CHANGE_ROW)
    const own = createChangesBar(host(), { listHeight: 3 * CHANGE_ROW, expanded: false })
    expect(own.listHeight).toBe(3 * CHANGE_ROW)
    own.update({ groups: GROUPS })
    expect(own.expanded).toBe(false)
    expect(own.root.querySelector('.av-cb-list')).toBeNull()
    // the API sets it within the bounds, not as the reader's
    own.setListHeight(1)
    expect(own.listHeight).toBe(LIST_MIN_ROWS * CHANGE_ROW)
    expect(readListHeight()).toBe(10 * CHANGE_ROW)
    const h = host()
    const bar = createChangesBar(h, { forgetHeight: true, expanded: true })
    expect(bar.listHeight).toBe(LIST_ROWS * CHANGE_ROW)
    bar.update({ groups: GROUPS })
    key(h.querySelector('.av-cb-grip')!, 'ArrowDown')
    expect(bar.listHeight).toBe((LIST_ROWS + 1) * CHANGE_ROW)
    expect(readListHeight()).toBe(10 * CHANGE_ROW)
  })

  it('the list starts closed, whatever the number of changes; the badge opens it; nothing to show: the bar is hidden', () => {
    const h = host()
    const bar = createChangesBar(h)
    bar.update({ groups: GROUPS, counts: [2, 0, 1, 0, 1, 0] })
    expect(bar.expanded).toBe(false)
    expect(h.querySelector('.av-cb-list')).toBeNull()
    expect(h.querySelector('.av-cb-exp')!.textContent).toBe('4 changes▸')
    click(h.querySelector('.av-cb-exp')!)
    expect(bar.expanded).toBe(true)
    expect(h.querySelector('.av-cb-list')).not.toBeNull()
    bar.update({ groups: Array.from({ length: 20 }, (_, i) => g(i, 'risky')), counts: [0, 20, 0, 0, 0, 0] })
    expect(bar.expanded).toBe(true)
    bar.update({ groups: [] })
    expect(bar.root.hidden).toBe(true)
    bar.destroy()
    expect(h.querySelector('.av-cb')).toBeNull()
  })
})

// T-23 (api-viewer-next#004): the By words toggle
describe('T-23 the By words toggle', () => {
  const wd = (h: HTMLElement) => h.querySelector<HTMLButtonElement>('.av-cb-wd')

  it('t23 a button before the layout group, not pressed; a click emits wordDiff with the opposite value', () => {
    const h = host()
    const bar = createChangesBar(h, { expanded: true })
    const seen: unknown[] = []
    bar.on('wordDiff' as never, ((e: unknown) => seen.push(e)) as never)
    bar.update({ status: 'changed', counts: [2, 0, 1, 0, 1, 0], groups: GROUPS, layout: 'side-by-side', wordDiff: false } as never)
    const b = wd(h)!
    expect(b).not.toBeNull()
    expect(b.textContent).toBe('By words')
    expect(b.getAttribute('aria-pressed')).toBe('false')
    expect(b.type).toBe('button')
    const tools = h.querySelector('.av-cb-tools')!
    expect(b.closest('.av-cb-tools')).toBe(tools)
    const lay = h.querySelector('.av-cb-lay')!
    expect(b.compareDocumentPosition(lay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(b.closest('.av-cb-seg')).not.toBe(lay.closest('.av-cb-seg'))
    expect(b.closest('.av-cb-seg')!.getAttribute('role')).toBe('group')
    click(b)
    expect(seen).toEqual([{ on: true }])
    bar.update({ status: 'changed', counts: [2, 0, 1, 0, 1, 0], groups: GROUPS, layout: 'side-by-side', wordDiff: true } as never)
    expect(wd(h)!.getAttribute('aria-pressed')).toBe('true')
    click(wd(h)!)
    expect(seen).toEqual([{ on: true }, { on: false }])
  })

  it('t23 no button when the data has no wordDiff', () => {
    const { h } = make()
    expect(wd(h)).toBeNull()
  })

  it('t23 on a controller: a click flips ctl.state().wordDiff and the button; focus stays on it after the redraw; the keys work', async () => {
    const s = createSession(compared(), { worker: false })
    await s.whenReady()
    const ctl = createController(s)
    const h = host()
    const bar = createChangesBar(h, { controller: ctl })
    try {
      ctl.navigate({ entry: 'GET /pets' })
      await vi.waitFor(() => expect(wd(h)).not.toBeNull())
      // on by default
      expect(wd(h)!.getAttribute('aria-pressed')).toBe('true')
      wd(h)!.focus()
      click(wd(h)!)
      expect(ctl.state().wordDiff).toBe(false)
      await vi.waitFor(() => expect(wd(h)!.getAttribute('aria-pressed')).toBe('false'))
      await frames()
      expect(document.activeElement).toBe(wd(h))
      // a keyboard press on a button is a click
      wd(h)!.click()
      await frames()
      expect(ctl.state().wordDiff).toBe(true)
      expect(document.activeElement).toBe(wd(h))
    } finally {
      bar.destroy()
      ctl.destroy()
      s.destroy()
    }
  })

  it('t23 not in documentation (no comparison)', async () => {
    const s = createSession({ document: compared().after.document }, { worker: false })
    await s.whenReady()
    const ctl = createController(s)
    const h = host()
    const bar = createChangesBar(h, { controller: ctl })
    ctl.navigate({ entry: 'GET /pets' })
    await frames()
    expect(h.querySelector('.av-cb-wd')).toBeNull()
    bar.destroy()
    ctl.destroy()
    s.destroy()
  })
})
