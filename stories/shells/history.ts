// The history stories' fake provider (task 007): the demo's Pet store versions (v2.0.0 current, v1.5.0 derived,
// v1.4.0; docs/.vitepress/theme/demo/history.ts), answered at once, or held, failed, empty or longer for the list's
// states. `answered` resolves once the first page of a target was answered (a story waits for it when nothing is drawn).
import type { HistoryProvider, HistoryRoute } from '../../src'
import { type DemoVersion, demoVersions, versionsProvider } from '../../docs/.vitepress/theme/demo/history'
import { LIVE_EXAMPLES } from '../live'

export interface HistoryStory {
  /** the list's answer: the versions (default), held, a failure, none, a long list in pages of 10, the long list's next page held */
  list?: 'versions' | 'hang' | 'error' | 'empty' | 'long' | 'long-more-hang'
  /** the Overview's list answers null (no document history: no column) */
  noOverview?: boolean
  /** the sidebar tab the story starts on (default History) */
  tab?: 'examples' | 'links' | 'history'
  /** history mode opened once the entry is drawn */
  open?: HistoryRoute
  /** a picker of the bar opened once history mode is shown */
  picker?: 'view' | 'before' | 'after'
  /** Load more pressed once the list is drawn */
  more?: boolean
  /** the open entry is not in the version opened: its message instead of lines */
  absent?: boolean
  /** a row's main button focused once the list is drawn (by version id): its Diff icon shows */
  focus?: string
}

/** the provider of a story: the Pet store's versions of `example` (a comparison: v1.4.0 marked `before`) */
export function storyHistory(example: string, compare: boolean, o: HistoryStory): { provider: HistoryProvider; answered: Promise<void> } {
  const ex = LIVE_EXAMPLES.find((e) => e.id === example) ?? LIVE_EXAMPLES[0]!
  const all: DemoVersion[] = demoVersions(ex, { compare, older: o.list === 'long' || o.list === 'long-more-hang' })
  const base = versionsProvider(() => all, { pageSize: o.list === 'long' || o.list === 'long-more-hang' ? 10 : 30 })
  let done!: () => void
  const answered = new Promise<void>((r) => (done = r))
  const provider: HistoryProvider = {
    ...(base.pageSize ? { pageSize: base.pageSize } : {}),
    async list(ctx) {
      if (o.list === 'hang' || (o.list === 'long-more-hang' && ctx.cursor)) return new Promise(() => undefined)
      try {
        if (o.noOverview && ctx.target.kind === 'overview') return null
        if (o.list === 'error') throw new Error('The history service did not answer (503).')
        if (o.list === 'empty') return { versions: [] }
        return await base.list(ctx)
      } finally {
        setTimeout(done, 0)
      }
    },
    read: (ctx) => base.read(ctx),
  }
  return { provider, answered }
}
