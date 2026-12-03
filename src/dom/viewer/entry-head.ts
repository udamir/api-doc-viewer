// The open entry's head: its status, its counts per severity, and its change list (virtualized: a huge operation can
// have hundreds of distinct changes). A click on a change (or Enter on it) shows its line; a change seen at several
// usages goes to the next usage on each click.
import { DIFF_LABEL, DIFF_TYPES } from '../../core/diff-types'
import { HeightIndex } from '../../core/heights'
import type { ChangeGroup, EntryRef } from '../../core/types'
import { esc } from '../html'
import { VirtualList } from '../virtual-list'
import type { ViewerCtx } from './context'
import { distinctOf } from './filters'

export class EntryHead {
  /** the change list of the open entry (it comes with the entry's first lines) */
  groupsOfEntry: ChangeGroup[] = []
  private groups: ChangeGroup[] = []
  private list: VirtualList | undefined
  /** the usage each change of the list was last shown at */
  private groupPos = new Map<string, number>()
  private entry: string | undefined
  readonly el: HTMLElement

  constructor(
    private c: ViewerCtx,
    onChange: (g: ChangeGroup, usage: number) => void,
  ) {
    this.el = c.$('.av-entry-head')
    const pick = (el: HTMLElement) => {
      const g = this.groups[Number(el.dataset.i)]
      if (!g) return
      // the next usage of a change seen at several places
      const pos = g.pointers.length > 1 ? ((this.groupPos.get(g.key) ?? -1) + 1) % g.pointers.length : 0
      if (g.pointers.length > 1) this.groupPos.set(g.key, pos)
      this.list?.refresh()
      onChange(g, pos)
    }
    this.el.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement).closest('.av-group[data-i]') as HTMLElement | null
      if (el) pick(el)
    })
    this.el.addEventListener('keydown', (ev) => {
      const el = (ev.target as HTMLElement).closest('.av-group[data-i]') as HTMLElement | null
      if (el && (ev.key === 'Enter' || ev.key === ' ')) {
        ev.preventDefault()
        pick(el)
      }
    })
  }

  clear(): void {
    this.el.innerHTML = ''
  }

  render(e: EntryRef): void {
    const c = this.c
    if (e.id !== this.entry) this.groupPos.clear()
    this.entry = e.id
    const s = c.state.mode === 'diff' ? c.loaded!.summary?.entries.get(e.id) : undefined
    const status = s && s.status !== 'unchanged' ? `<span class="av-status av-s-${s.status}">${s.status}</span>` : ''
    // each change once, as the list below has it (a change seen at several usages counts once)
    const n = s ? distinctOf(s) : undefined
    const counts = n
      ? DIFF_TYPES.map((t, i) =>
          n[i] ? `<span class="av-cnt" title="${DIFF_LABEL[t]}"><span class="av-dot av-t-${t}"></span>${n[i]}</span>` : '',
        ).join('')
      : ''
    const groups = (this.groups = this.groupsOfEntry.filter((g) => c.state.filters.has(g.type)))
    const list = groups.length
      ? `<details class="av-changes"${groups.length <= 12 ? ' open' : ''}><summary>${groups.length} change${groups.length === 1 ? '' : 's'} in this entry</summary><div class="av-glist" style="height:${Math.min(groups.length, 8) * 26 + 2}px"></div></details>`
      : ''
    // the operation line is the title: the head keeps the status, counts and change list
    this.el.innerHTML = (status || counts ? `<div class="av-eh-row">${status}${counts}</div>` : '') + list
    this.list?.destroy()
    this.list = undefined
    const box = this.el.querySelector<HTMLElement>('.av-glist')
    if (box) {
      const gh = new HeightIndex()
      gh.build(groups.map(() => 26))
      this.list = new VirtualList({
        host: box,
        label: 'Changes',
        heights: () => gh,
        count: () => this.groups.length,
        keyOf: (i) => this.groups[i]!.key,
        render: (el, i) => this.renderGroup(el, this.groups[i]!),
        overscanPx: 200,
      })
      // render once the details element is open and sized
      requestAnimationFrame(() => this.list?.refresh())
      this.el.querySelector('details')?.addEventListener('toggle', () => this.list?.refresh())
    }
  }

  private renderGroup(el: HTMLElement, g: ChangeGroup): void {
    const pos = this.groupPos.get(g.key)
    el.className = `av-group${g.unresolved && !g.pointers.length ? ' av-unres' : ''}`
    el.tabIndex = 0
    el.setAttribute('role', 'button')
    el.title = g.pointers.length ? 'Show this change' : 'Not located in the document'
    el.innerHTML = `<span class="av-dot av-t-${g.type}"></span><span class="av-cdesc">${esc(g.description)}</span>${g.count > 1 ? `<span class="av-times" title="the same change at ${g.count} usages">×${g.count.toLocaleString()}${pos !== undefined ? ` · ${pos + 1}/${g.pointers.length}` : ''}</span>` : ''}${g.origin ? `<span class="av-corigin" title="declared at ${esc(g.origin)}">via ${esc(g.origin.split('/').slice(0, 4).join('/'))}</span>` : ''}`
  }

  destroy(): void {
    this.list?.destroy()
    this.list = undefined
  }
}
