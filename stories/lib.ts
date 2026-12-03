import { LinesView } from '../src/lines/view'
import type { ViewMode } from '../src/lines/model'
import { parseLines } from '../test/helpers/dsl'
import { EntryStack, documentTitle, problemCounts, sectionItems, type StackItem } from '../src/dom/stack'
import type { EntryRef } from '../src/core/types'
import { component } from './frame'

/** an entry stacked under a case (what a Protobuf file declares), with its own lines */
export interface StackCase {
  id: string
  kind: string
  title: string
  subtitle?: string
  badge?: { text: string; tone: string; token?: string }
  heading?: string
  dsl: string
}
export interface CaseData {
  title: string
  note?: string
  dsl: string
  source?: string
  stack?: StackCase[]
}
type Globals = Record<string, string>

const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (text !== undefined) e.textContent = text
  return e
}
const theme = (g: Globals) => (g.theme === 'dark' ? 'dark' : 'light') as 'light' | 'dark'

/** one viewer pane for some line DSL, as tall as its lines (a story shows every line: no max height, no scrollbar) */
export function pane(dsl: string, view: ViewMode, g: Globals, labels?: [string, string]): HTMLElement {
  const host = el('div')
  new LinesView(host, parseLines(dsl), { view, theme: theme(g), labels, legend: false, height: 'auto', maxHeight: 'none', scroll: 'none' })
  return component(host, 'LinesView')
}

/** the views a changes story shows: the toolbar picks side by side, inline or both */
const changeViews = (g: Globals): ViewMode[] =>
  g.layout === 'inline' ? ['inline'] : g.layout === 'side-by-side' ? ['side-by-side'] : ['side-by-side', 'inline']

/** a case: title and note, the pane(s), the source and the line DSL it is drawn from */
export function renderCase(c: CaseData, kind: 'docs' | 'changes', g: Globals): HTMLElement {
  const root = el('div', 'sb-case' + (kind === 'changes' ? ' wide' : ''))
  const head = el('div', 'sb-head')
  head.append(el('b', '', c.title))
  if (c.note) head.append(el('span', '', c.note))
  root.append(head)
  const panes = el('div', 'sb-panes')
  // a document case is one stack, as the viewer draws it: its parts (Info open, Security, ...), then its entries
  const docStack = kind === 'docs' && !!c.stack?.length && /^S/.test(c.dsl)
  if (!docStack) for (const v of kind === 'docs' ? (['docs'] as ViewMode[]) : changeViews(g)) panes.append(pane(c.dsl, v, g))
  // a file case: its declarations stacked under its line, each opening to its lines (the viewer's stack)
  if (c.stack?.length && kind === 'docs') {
    const parts: StackItem[] = docStack ? sectionItems(parseLines(c.dsl), 'doc') : []
    const title = documentTitle(parts)
    if (parts[0]) parts[0].open = true
    const host = el('div', 'av-root sb-stack-host')
    host.dataset.theme = theme(g)
    const byId = new Map(c.stack.map((x) => [x.id, x]))
    new EntryStack(host, {
      items: [
        ...parts,
        ...c.stack.map((x) => ({
          e: { id: x.id, kind: x.kind, title: x.title, subtitle: x.subtitle, badge: x.badge as EntryRef['badge'], pointer: '' } as EntryRef,
          ...(x.heading ? { heading: x.heading } : {}),
          problems: problemCounts(parseLines(x.dsl)),
        })),
      ],
      load: async (e) => parseLines(byId.get(e.id)!.dsl),
      lines: () => ({ view: 'docs', theme: theme(g), legend: false }),
      // a story shows every line: the stack is as tall as its items, with no limit
      height: 'auto',
      maxHeight: 'none',
      // nothing to scroll: no scrollbar (the pane keeps the page's width)
      scroll: 'none',
      ...(title ? { title } : {}),
    })
    // (a file case: under the file's lines, in the lines view's host, as before the frames)
    ;(docStack ? panes : (panes.firstElementChild?.firstElementChild ?? panes)).append(component(host, 'EntryStack'))
  }
  root.append(panes)
  const side = el('div', 'sb-src')
  if (c.source) {
    side.append(el('div', 'sb-lab', 'Source'))
    side.append(el('pre', 'sb-code', c.source))
  }
  const dsl = el('details', 'sb-dsl')
  dsl.append(el('summary', 'sb-lab', 'Line DSL'))
  dsl.append(el('pre', 'sb-code', c.dsl))
  side.append(dsl)
  if (kind === 'docs') root.append(side)
  else panes.append(side)
  return root
}
