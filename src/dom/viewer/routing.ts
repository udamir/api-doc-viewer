// The open entry and mode in location.hash (`#mode=diff&entry=GET%20%2Fpets`); other hash parameters are kept.

export type Mode = 'diff' | 'before' | 'after'

/** the entry and mode a hash names */
export function readRoute(hash: string): { entry?: string; mode?: Mode } {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  const m = p.get('mode')
  return { entry: p.get('entry') ?? undefined, mode: m === 'diff' || m === 'before' || m === 'after' ? m : undefined }
}

/** the hash with this entry and mode (the mode only for a comparison), other parameters as they were */
export function writeRoute(hash: string, route: { entry?: string; mode?: Mode }): string {
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  p.delete('entry')
  p.delete('mode')
  if (route.mode) p.set('mode', route.mode)
  if (route.entry) p.set('entry', route.entry)
  return `#${p.toString()}`
}
