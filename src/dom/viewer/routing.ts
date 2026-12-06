// The open entry and mode in location.hash (`#mode=diff&entry=GET%20%2Fpets`); other hash parameters are kept. A
// workspace of several files names the entry's file too (`#file=petstore&entry=GET%20%2Fpets`), the entry by its id in
// the file.

export type Mode = 'diff' | 'before' | 'after'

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
