// The live viewer in a story: a real document converted and compared in the worker, drawn by createViewer with its own
// scroll (only the lines on screen are in the DOM) and entries opened on demand, as an embedding shows it.
import { createViewer, type Viewer } from '../src'
import { EXAMPLES, type Example } from '../docs/.vitepress/examples/examples'
import { JSON_SCHEMA } from '../docs/.vitepress/examples/jsonschema-example'
import { component } from './frame'

export const LIVE_EXAMPLES: Example[] = [...EXAMPLES, ...JSON_SCHEMA]

export interface LiveArgs {
  /** layout axis: one entry at a time, or every entry stacked */
  pane: 'single' | 'stacked'
  /** layout axis: no outline beside the entries */
  hideSidebar: boolean
  /** layout axis: examples as the viewer style says, in the lines, or in a column */
  examples: 'style' | 'block' | 'tab' | 'sidebar'
  /** schemas, types and messages listed in the outline and the stack ('default': the format's own, Protobuf's listed) */
  showSchemas: 'default' | 'on' | 'off'
}

export const liveArgTypes = {
  pane: { control: 'inline-radio' as const, options: ['single', 'stacked'] },
  hideSidebar: { control: 'boolean' as const },
  examples: { control: 'inline-radio' as const, options: ['style', 'block', 'tab', 'sidebar'] },
  showSchemas: { control: 'inline-radio' as const, options: ['default', 'on', 'off'] },
}
export const liveArgs: LiveArgs = { pane: 'single', hideSidebar: false, examples: 'style', showSchemas: 'default' }

// one viewer at a time: a story switch destroys the one before (its worker goes with it)
let current: Viewer | undefined

export function liveViewer(id: string, kind: 'docs' | 'changes', args: LiveArgs, g: Record<string, string>): HTMLElement {
  current?.destroy()
  current = undefined
  const ex = LIVE_EXAMPLES.find((e) => e.id === id)
  const host = document.createElement('div')
  host.className = 'sb-live'
  if (!ex) {
    host.textContent = `No example ${id}`
    return host
  }
  const viewer = createViewer(host, {
    routing: 'none',
    pane: args.pane,
    hideSidebar: args.hideSidebar,
    examples: args.examples,
    ...(args.showSchemas !== 'default' ? { showSchemas: args.showSchemas === 'on' } : {}),
    theme: g.theme === 'dark' ? 'dark' : 'light',
    layout: g.layout === 'inline' ? 'inline' : 'side-by-side',
  })
  current = viewer
  viewer.on('error', (e) => console.warn(`[${id}] ${e.kind}: ${e.message}`))
  void (async () => {
    if (kind === 'changes' && ex.before) {
      const [before, after] = await Promise.all([ex.before(), ex.after()])
      if (current === viewer) await viewer.setCompare(before, after, ex.labels)
    } else {
      const after = await ex.after()
      if (current === viewer) await viewer.setSource(after)
    }
  })()
  return component(host, 'Viewer')
}
