// Shared by the Phase 4 history tests (history-bar, history-routing, history-links): a viewer on a session with a fake
// history provider, the bar's and the tab's DOM, and documents large enough to scroll. Provider: ./history-provider.
import { createViewer, type Viewer } from '../../src/dom/viewer'
import type { Controller } from '../../src/dom/controller'
import { writeStyle } from '../../src/lines/style'
import { createSession, type Session, type SessionInput } from '../../src/session/session'
import { frames, host as geometryHost, wheel } from './geometry'
import { petsInput } from './history-provider'

export const cleanups: (() => void)[] = []
/** an `afterEach` body */
export function reset(): void {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
  writeStyle({ sideTab: undefined })
  location.hash = ''
}

/** a host with the geometry fixes (a scroller has a viewport) */
export function host(): HTMLElement {
  const el = geometryHost()
  el.style.height = '800px'
  return el
}
export async function page(input: SessionInput | undefined = petsInput(3)): Promise<Session> {
  const s = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  if (input !== undefined) await s.whenReady()
  return s
}

export type HViewer = Viewer & { ready: Promise<void> }
export function viewerOn(el: HTMLElement, o: Record<string, unknown>): HViewer {
  const v = createViewer(el, { routing: 'none', examples: 'sidebar', ...o } as never)
  cleanups.push(() => v.destroy())
  const ready = new Promise<void>((r) => v.on('ready', () => r()))
  return Object.assign(v, { ready })
}

export interface HistoryRouteLike {
  version?: string
  from?: string
}
export interface HistoryStateLike extends HistoryRouteLike {
  mode: 'view' | 'diff'
  status: 'loading' | 'ready' | 'error'
  changes?: boolean
  absent?: boolean
  error?: { kind: string; message: string }
}
/** the controller's history API (typed loosely: the Phase 4 viewer adds its own, the controller has it since Phase 2) */
export const api = (c: Controller | { controller: Controller }) => {
  const ctl = 'controller' in c ? c.controller : c
  return ctl as unknown as { openHistory(r: HistoryRouteLike): Promise<boolean>; closeHistory(): Promise<void> }
}
export const histOf = (c: Controller | { controller: Controller }): HistoryStateLike | undefined =>
  ((('controller' in c ? c.controller : c) as Controller).state() as { history?: HistoryStateLike }).history

export const until = async (ok: () => boolean, ms = 4000): Promise<void> => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
export const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms))

// ---- the sidebar's tabs and the History list
const TABLIST = '[role="tablist"][aria-label="Sidebar view"]'
export const tabs = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>(`${TABLIST} [role="tab"]`)]
export const tabNamed = (el: ParentNode, name: string) => tabs(el).find((t) => t.textContent!.trim().startsWith(name))
export const rowsOf = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>('ol.av-hs-list > li.av-hs-i')]
export const rowMain = (li: Element) => li.querySelector<HTMLButtonElement>('button.av-hs-main')!

// ---- the history bar
export const barOf = (el: ParentNode) => el.querySelector<HTMLElement>('.av-hb')
/** the bar is in the DOM and not hidden */
export const barShown = (el: ParentNode): boolean => {
  const b = barOf(el)
  return !!b && !b.hidden && b.getAttribute('aria-hidden') !== 'true'
}
export const picks = (el: ParentNode) => [...el.querySelectorAll<HTMLButtonElement>('.av-hb-picks button[aria-haspopup="listbox"]')]
export const segBtn = (el: ParentNode, name: 'View' | 'Diff') =>
  [...el.querySelectorAll<HTMLElement>('.av-hb [role="radiogroup"] [role="radio"]')].find((b) => b.textContent!.trim() === name)
export const exitBtn = (el: ParentNode) => el.querySelector<HTMLButtonElement>('.av-hb-exit')
export const swapBtn = (el: ParentNode) => el.querySelector<HTMLButtonElement>('.av-hb-swap')
export const statusOf = (el: ParentNode) => el.querySelector<HTMLElement>('.av-hb-status')
export const text = (e: Element | null | undefined) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim()
/** the open picker's options (a `SegPop` list in the page layer) */
export const options = () => [...document.querySelectorAll<HTMLElement>('#lb-layer [role="option"]')]
export const optionNamed = (label: string) => options().find((o) => text(o).includes(label))

// ---- documents large enough to scroll
/** `ops` operations (tags `Core`, `Core/Inner`, `Other`) and a schema `Big` of `props` string properties */
export function bigDoc(title: string, o: { ops?: number; props?: number } = {}) {
  const ops = o.ops ?? 120
  const props = o.props ?? 150
  const paths: Record<string, unknown> = {}
  for (let i = 0; i < ops; i++) {
    paths[`/p${i}`] = {
      get: {
        tags: [i % 3 === 0 ? 'Core' : i % 3 === 1 ? 'Core/Inner' : 'Other'],
        summary: `Op ${i}`,
        responses: { '200': { description: 'ok' } },
      },
    }
  }
  return {
    openapi: '3.1.0',
    info: { title, version: title },
    tags: [{ name: 'Core' }, { name: 'Core/Inner' }, { name: 'Other' }],
    paths,
    components: {
      schemas: {
        Big: { type: 'object', properties: Object.fromEntries(Array.from({ length: props }, (_, i) => [`p${i}`, { type: 'string' }])) },
      },
    },
  }
}
/**
 * scroll a component's scroller from the top by a wheel event (happy-dom has no layout: the scroller keeps its own
 * offset, which its scrollbar reports as `aria-valuenow`)
 */
export async function scrollTo(vp: HTMLElement, top: number): Promise<void> {
  vp.dispatchEvent(wheel(top))
  await frames(4)
}
/** a component's scroll offset: its scrollbar's `aria-valuenow` */
export function posOf(scroller: ParentNode, sel: string): number {
  const sc = scroller.querySelector(sel)!.closest('.lb-sc')!
  return Number(sc.querySelector('.lb-mm[role="scrollbar"]')!.getAttribute('aria-valuenow'))
}
