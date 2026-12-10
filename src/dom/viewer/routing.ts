// The open entry and mode in location.hash (`#mode=diff&entry=GET%20%2Fpets`); other hash parameters are kept. A
// workspace of several files names the entry's file too (`#file=petstore&entry=GET%20%2Fpets`), the entry by its id in
// the file.

type Mode = 'diff' | 'before' | 'after'

/** the entry and mode a hash names (a workspace: and the entry's file) */
export function readRoute(hash: string): { entry?: string; mode?: Mode; file?: string } {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  const m = p.get('mode')
  const f = p.get('file')
  return {
    entry: p.get('entry') ?? undefined,
    mode: m === 'diff' || m === 'before' || m === 'after' ? m : undefined,
    ...(f ? { file: f } : {}),
  }
}

/** the hash with this entry and mode (the mode only for a comparison) and file (a workspace), other parameters as they were */
export function writeRoute(hash: string, route: { entry?: string; mode?: Mode; file?: string }): string {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  p.delete('entry')
  p.delete('mode')
  p.delete('file')
  if (route.mode) p.set('mode', route.mode)
  if (route.file) p.set('file', route.file)
  if (route.entry) p.set('entry', route.entry)
  return `#${p.toString()}`
}

/** where a viewer is: the open entry (a workspace: its id in `file`), or a file's overview, and the mode */
export interface ViewerRoute {
  entry?: string
  file?: string
  mode?: Mode
}

/**
 * The host's router: where each load starts, and where the reader moved. `how`: 'push' a navigation (an entry, a
 * file or a mode opened), 'replace' a move within the view (where a load landed, an entry revealed in place).
 */
export interface RouteAdapter {
  /** the route a load starts at (called on every load) */
  read(): ViewerRoute
  /** the reader moved */
  write(route: ViewerRoute, how: 'push' | 'replace'): void
  /** history moves (the browser's back / forward): `cb` opens the route; returns the unsubscribe */
  listen?(cb: (route: ViewerRoute) => void): () => void
}

/** the route in `location.hash` (`#mode=diff&file=…&entry=…`), back / forward through `popstate` */
export const hashAdapter = (): RouteAdapter => ({
  read: () => readRoute(location.hash),
  write(route, how) {
    const h = writeRoute(location.hash, route)
    if (h === location.hash) return
    if (how === 'push') history.pushState(null, '', h)
    // a replace keeps the entry's state (a host router's data)
    else history.replaceState(history.state, '', h)
  },
  listen(cb) {
    const on = () => cb(readRoute(location.hash))
    window.addEventListener('popstate', on)
    return () => window.removeEventListener('popstate', on)
  },
})

/** no router: the first load starts at `initial`, later loads keep what is open (`current`); nothing is written */
export const noneAdapter = (initial: ViewerRoute | undefined, current: () => ViewerRoute): RouteAdapter => {
  let first = true
  return {
    read() {
      if (!first) return current()
      first = false
      return initial ?? {}
    },
    write() {},
  }
}
