// The demo's status bar under a viewer, built on the package's public API only: lines of the open entry, DOM nodes,
// build and comparison times, the change `n` / `p` stopped at, and the viewer's keys. The library has no status bar:
// this is what a host writes. It follows the viewer with its `stats` and `state` events.
import type { Viewer, ViewerStats } from '../../../../src'
import './toolbar.css'

/** mount the status bar into `host` (the element under the viewer's host) */
export function mountStatusBar(host: HTMLElement, viewer: Viewer, opts: { extra?: HTMLElement } = {}): { destroy(): void } {
  const root = document.createElement('div')
  root.className = 'dsb'
  root.innerHTML = '<span class="dsb-stats"></span><span class="dsb-keys">n/p next change · e/E expand/collapse all · / search</span>'
  host.appendChild(root)
  const statsEl = root.querySelector<HTMLElement>('.dsb-stats')!
  // the host's own note after the stats (the demo's load time; kept by the host)
  if (opts.extra) statsEl.after(opts.extra)

  function render(s: ViewerStats): void {
    // nothing measured yet (the stacked pane reports no lines)
    if (!s.format) return void (statsEl.textContent = '')
    // an entry's lines are open: their count, the build time, where n / p stopped
    const lines = s.rows > 0 || s.change !== undefined
    const change = s.change ? (s.change.total ? ` · change ${s.change.position}/${s.change.total}` : ' · no changes') : ''
    statsEl.textContent =
      `${s.rows.toLocaleString()} lines · ${s.dom.toLocaleString()} DOM nodes` +
      (lines && s.buildMs !== undefined ? ` · build ${s.buildMs.toFixed(1)} ms` : '') +
      (lines ? change : '') +
      (s.compareMs !== undefined ? ` · compare ${s.compareMs.toFixed(0)} ms` : '')
  }
  const off = [
    viewer.on('stats', render),
    viewer.on('state', (st) => {
      root.dataset.theme = st.appliedTheme
    }),
  ]
  root.dataset.theme = viewer.state().appliedTheme
  render(viewer.stats())
  return {
    destroy() {
      for (const f of off) f()
      root.remove()
    },
  }
}
