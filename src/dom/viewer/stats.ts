// The viewer's stats: lines of the open entry, DOM nodes, build and comparison times, the change navigation stopped at.
import type { ViewerCtx } from './context'

/** update the stats and emit them; `lines`: whether an entry's lines view is open, `change`: where `n` / `p` stopped */
export function updateStats(c: ViewerCtx, lines: boolean, change: { position: number; total: number } | undefined): void {
  const idx = c.loaded?.summary
  const s = (c.stats = {
    ...c.stats,
    format: c.loaded?.format,
    rows: lines ? c.stats.rows : 0,
    dom: c.host.getElementsByTagName('*').length,
    convertMs: c.loaded?.convertMs,
    compareMs: idx?.stats.compareMs,
    indexMs: idx?.stats.indexMs,
    diffs: idx?.stats.diffs,
    marks: idx?.stats.marks,
    unresolved: idx?.stats.unresolved,
    change: lines ? change : undefined,
  })
  c.emit('stats', s)
}
