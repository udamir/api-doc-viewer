// A fake history provider (task 007): versions newest first paged by cursor, contents by id, a call log, gates that
// hold a `list` or a `read` until the test releases it, and replaceable handlers for failures.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type {
  HistoryContent,
  HistoryListContext,
  HistoryPage,
  HistoryProvider,
  HistoryReadContext,
  HistoryTarget,
  HistoryVersion,
} from '../../src/session/history'

export const fixtureText = (n: 1 | 2 | 3): string =>
  readFileSync(join(import.meta.dirname, `../unit/fixtures/history/pets-${n}.yaml`), 'utf8')
/** the Pet store versions as a host's `read` returns them */
export const petsInput = (n: 1 | 2 | 3) => ({ text: fixtureText(n), name: 'pets.yaml' })

export interface Deferred<T = void> {
  promise: Promise<T>
  resolve(v: T): void
  reject(e: unknown): void
}
export function deferred<T = void>(): Deferred<T> {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((a, b) => {
    resolve = a
    reject = b
  })
  return { promise, resolve, reject }
}

export const entryTarget = (title = 'GET /pets', pointer = '/paths/~1pets/get'): HistoryTarget => ({
  kind: 'entry',
  entry: { id: title, kind: 'operation', title, pointer },
  address: `#${pointer}`,
})
export const overviewTarget = (): HistoryTarget => ({ kind: 'overview', address: '#' })

export const version = (id: string, extra: Partial<HistoryVersion> = {}): HistoryVersion => ({
  id,
  label: id,
  date: '2026-01-01T00:00:00Z',
  ...extra,
})
/** `n` versions newest first: `n`, `n-1`… as `v70`, `v69`… (the first is current) */
export const manyVersions = (n: number): HistoryVersion[] =>
  Array.from({ length: n }, (_, i) => version(`v${n - i}`, { label: `v${n - i}.0.0`, ...(i === 0 ? { current: true } : {}) }))

export const THREE: HistoryVersion[] = [
  version('v3', { label: 'v3.0.0', current: true }),
  version('v2', { label: 'v2.0.0' }),
  version('v1', { label: 'v1.0.0' }),
]

export interface FakeHistory {
  provider: HistoryProvider
  calls: { list: HistoryListContext[]; read: HistoryReadContext[] }
  /** set to hold the next `list` / `read` calls until it resolves; `readFor[id]` holds one version only */
  gate: { list?: Deferred; read?: Deferred; readFor: Record<string, Deferred | undefined> }
  /** replace to change the behaviour (failures, null, synchronous throws) */
  impl: {
    list: (ctx: HistoryListContext) => Promise<HistoryPage | null> | HistoryPage | null
    read: (ctx: HistoryReadContext) => Promise<HistoryContent> | HistoryContent
  }
  contents: Record<string, HistoryContent>
}

export function fakeHistory(
  o: { versions?: HistoryVersion[]; contents?: Record<string, HistoryContent>; pageSize?: number } = {},
): FakeHistory {
  const versions = o.versions ?? THREE
  const contents: Record<string, HistoryContent> = o.contents ?? { v1: petsInput(1), v2: petsInput(2), v3: petsInput(3) }
  const fh: FakeHistory = {
    provider: undefined as unknown as HistoryProvider,
    calls: { list: [], read: [] },
    gate: { readFor: {} },
    contents,
    impl: {
      list: (ctx) => {
        const from = ctx.cursor ? Number(ctx.cursor) : 0
        const to = from + ctx.limit
        return { versions: versions.slice(from, to), ...(to < versions.length ? { next: String(to) } : {}) }
      },
      read: (ctx) => {
        const c = contents[ctx.version]
        if (!c) throw new Error(`no content for ${ctx.version}`)
        return c
      },
    },
  }
  fh.provider = {
    ...(o.pageSize !== undefined ? { pageSize: o.pageSize } : {}),
    async list(ctx) {
      fh.calls.list.push(ctx)
      await fh.gate.list?.promise
      return fh.impl.list(ctx)
    },
    async read(ctx) {
      fh.calls.read.push(ctx)
      await fh.gate.read?.promise
      await fh.gate.readFor[ctx.version]?.promise
      return fh.impl.read(ctx)
    },
  }
  return fh
}

/** wait for a condition (the core's loads run on timers) */
export async function until(ok: () => boolean, ms = 4000): Promise<void> {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 5))
  }
}
export const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms))
