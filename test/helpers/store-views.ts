// The store path for tests: lines → StructureBuilder (one push, or chunks) → wire → EntryStore → Projection, and the
// mapping between layout()'s keys (positions after the view's filter) and the store's (production indices).
import { emptyState, type LayoutOptions, type LayoutState } from '../../src/lines/layout'
import type { Line, LineView, ViewMode } from '../../src/lines/model'
import { Projection } from '../../src/lines/store/projection'
import { EntryStore } from '../../src/lines/store/store'
import { chunkBuffers, StructureBuilder, type StoreChunk, type Variant } from '../../src/lines/store/structure'

export const variantOf = (view: ViewMode, o: LayoutOptions): Variant => ({
  docs: view === 'docs',
  annotations: o.annotations !== false,
  examples: o.examples !== false,
  optionsList: !!o.optionsList,
})

/** through the wire: buffers moved by structured clone with a transfer list, as postMessage does */
export const viaWire = (c: StoreChunk): StoreChunk => structuredClone(c, { transfer: chunkBuffers(c) })

/** the store of `lines` for a variant, pushed in chunks of `size` lines (default: one push) */
export function storeOf(lines: Line[], v: Variant, size = Number.POSITIVE_INFINITY, wire = true) {
  const b = new StructureBuilder(v)
  const s = new EntryStore()
  if (size === Number.POSITIVE_INFINITY) s.apply(wire ? viaWire(b.push(lines, true)) : b.push(lines, true))
  else {
    for (let i = 0; i < lines.length; i += size) {
      const c = b.push(lines.slice(i, i + size), false)
      s.apply(wire ? viaWire(c) : c)
    }
    s.apply(b.push([], true))
  }
  return { store: s, builder: b }
}

/**
 * The store of `lines` pushed in chunks of `size` with a projection kept up to date chunk by chunk (as LinesView does
 * while a stream fills), with options and (store) picks
 */
export function streamed(lines: Line[], view: ViewMode, o: LayoutOptions, size: number, picks: [string, number][] = []) {
  const b = new StructureBuilder(variantOf(view, o))
  const s = new EntryStore()
  let p: Projection | undefined
  const feed = (c: StoreChunk) => {
    const w = viaWire(c)
    const ch = s.apply(w)
    if (!p) {
      p = new Projection(s, {
        view,
        chevron: o.chevron ?? 'triangle',
        cycles: !!o.cycles,
        unchanged: !!o.unchanged,
        problemSummary: o.problemSummary !== false,
      })
      for (const [k, v] of picks) p.picks.set(k, v)
      p.refresh()
    } else p.storeChanged({ ...ch, ...(w.at ? { at: w.at } : {}) })
  }
  for (let i = 0; i < lines.length; i += size) feed(b.push(lines.slice(i, i + size), false))
  feed(b.push([], true))
  return { store: s, projection: p! }
}

/** layout()'s line keys → the store's: `L<n>` is the n-th line the view's filter keeps */
export function keyMap(lines: Line[], o: LayoutOptions): (k: string) => string {
  const isAnnotation = (l: Line) => {
    const f = l.tokens[0]
    if (!f) return false
    if (f.kind === 'description') return true
    return (
      f.kind === 'detailLabel' && (['Example', 'Examples', 'Item example', 'Docs', 'Sent as'].includes(f.text) || f.text.startsWith('x-'))
    )
  }
  const prod: number[] = []
  lines.forEach((l, i) => {
    if (o.annotations === false ? l.example || (l.kind === 'line' && isAnnotation(l)) : o.examples === false && l.example) return
    prod.push(i)
  })
  return (k) => k.replace(/^((?:ch|rs):)?L(\d+)/, (_m, pre: string | undefined, n: string) => (pre ?? '') + 'L' + prod[Number(n)])
}

/** layout()'s views with the store's keys */
export function mapViews(views: LineView[], map: (k: string) => string): LineView[] {
  return views.map((v) => ({
    ...v,
    key: map(v.key),
    cells: v.cells.map((c) => ({
      ...c,
      tokens: c.tokens.map((t) => (t.kind === 'switch' ? { ...t, switch: { ...t.switch, key: map(t.switch.key) } } : t)),
    })),
  }))
}

/** a layout state with the store's keys */
export function mapState(state: LayoutState, map: (k: string) => string): LayoutState {
  const out = emptyState()
  for (const [k, v] of state.open) out.open.set(map(k), v)
  for (const [k, v] of state.picks) out.picks.set(map(k), v)
  return out
}

/** the projection of a store for a view, options and a state (store keys) */
export function project(store: EntryStore, view: ViewMode, o: LayoutOptions, state: LayoutState = emptyState()): Projection {
  const p = new Projection(store, {
    view,
    chevron: o.chevron ?? 'triangle',
    cycles: !!o.cycles,
    unchanged: !!o.unchanged,
    problemSummary: o.problemSummary !== false,
  })
  for (const [k, v] of state.picks) p.picks.set(k, v)
  p.setOpenFrom(state.open)
  p.refresh()
  return p
}

/** every item of a store as plain data (chunk equivalence); option strip numbers by order of appearance */
export function dumpStore(s: EntryStore): unknown[] {
  const out: unknown[] = []
  const ids = new Map<number, number>()
  const g = (x: number) => {
    if (!ids.has(x)) ids.set(x, ids.size + 1)
    return ids.get(x)!
  }
  for (let i = 0; i < s.n; i++) {
    const opts: number[] = []
    for (let o = s.optStart[i]!; o < s.optStart[i + 1]!; o++) opts.push(g(s.optGroup[o]!), s.optIndex[o]!)
    out.push({
      key: s.keyOf(i),
      role: s.role[i],
      depth: s.depth[i],
      shift: s.shift[i],
      kind: s.kind[i],
      action: s.action[i],
      severity: s.severity[i],
      flags: s.flags[i],
      title: s.titleOf(i),
      subtitle: s.subtitleOf(i),
      cycle: s.cycleOf(i),
      rs: s.rs[i],
      fold: s.fold[i],
      probs: s.probs[i],
      opts,
      tokens: s.tokens(i).map((t) => {
        const d = (t as unknown as { desc?: number }).desc
        const desc = d !== undefined ? (s.side[d] as { group?: number }) : undefined
        return desc ? { switch: { ...desc, ...(desc.group !== undefined ? { group: g(desc.group) } : {}) } } : t
      }),
    })
  }
  return out
}
