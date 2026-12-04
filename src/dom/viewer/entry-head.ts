// The open entry's head: its changes bar (status, counters that filter, the layout switch, previous / next change and
// the change list), fed from the viewer's state; what the reader asks for there goes to the viewer. Hidden with the
// viewer's `changesBar: false`: the lines start right under the entry's title.
import type { ChangeGroup, DiffType, EntryRef } from '../../core/types'
import { type ChangesBar, type ChangesLayout, createChangesBar } from '../changes-bar'
import type { ViewerCtx } from './context'
import { distinctOf } from './filters'

export interface EntryHeadHooks {
  /** a change of the list: its line (the usage the list stepped to) */
  reveal(g: ChangeGroup, usage: number): void
  /** a counter: the change types to keep */
  filters(types: DiffType[]): void
  layout(layout: ChangesLayout): void
  /** previous / next change */
  step(dir: 1 | -1): void
  /** where previous / next stopped in the open entry (undefined: no lines yet) */
  position(): { position: number; total: number } | undefined
}

export class EntryHead {
  /** the change list of the open entry (it comes with the entry's first lines) */
  groupsOfEntry: ChangeGroup[] = []
  readonly el: HTMLElement
  private bar: ChangesBar | undefined
  private shown = true
  private last: EntryRef | undefined

  constructor(
    private c: ViewerCtx,
    private hooks: EntryHeadHooks,
  ) {
    this.el = c.$('.av-entry-head')
  }

  /** the changes bar shown (true) or left out of the layout */
  setShown(on: boolean): void {
    if (on === this.shown) return
    this.shown = on
    if (!on) this.clear()
    else if (this.last) this.render(this.last)
  }

  clear(): void {
    this.bar?.destroy()
    this.bar = undefined
    this.el.innerHTML = ''
  }

  render(e: EntryRef): void {
    this.last = e
    if (!this.shown) return
    const c = this.c
    const s = c.state.mode === 'diff' ? c.loaded!.summary?.entries.get(e.id) : undefined
    if (!s) {
      this.clear()
      return
    }
    if (!this.bar) {
      this.el.innerHTML = ''
      const bar = (this.bar = createChangesBar(this.el))
      bar.on('reveal', (r) => this.hooks.reveal(r.group, r.usage))
      bar.on('filters', (f) => this.hooks.filters(f.types))
      bar.on('layout', (l) => this.hooks.layout(l.layout))
      bar.on('step', (st) => this.hooks.step(st.dir))
    }
    this.bar.update({
      status: s.status,
      // each change once, as the list has it (a change seen at several usages counts once)
      counts: distinctOf(s),
      groups: this.groupsOfEntry,
      filters: [...c.state.filters],
      layout: c.state.layout,
      position: this.hooks.position() ?? { position: 0, total: 0 },
    })
  }

  /** where previous / next stopped */
  setPosition(p: { position: number; total: number } | undefined): void {
    this.bar?.setPosition(p ?? { position: 0, total: 0 })
  }

  /** the bar, while it is drawn (tests, a host's look) */
  get changesBar(): ChangesBar | undefined {
    return this.bar
  }

  destroy(): void {
    this.clear()
  }
}
