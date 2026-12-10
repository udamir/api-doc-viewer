import { defaultWorker } from './spawn'

/** makes the session's worker (a Blob worker in a sandboxed frame, a worker from the host's own URL) */
export type WorkerFactory = () => Worker

/** the factory used where a session is made without one (set by `setWorkerFactory`) */
let factory: WorkerFactory | undefined

/**
 * The worker factory every session uses unless its own `worker` option names one: the custom element, a viewer or
 * an embed made without `worker`. `undefined` goes back to the package's worker file. `useInlineWorker()` of
 * `api-doc-viewer/worker-inline` sets a factory of Blob workers.
 */
export function setWorkerFactory(f: WorkerFactory | undefined): void {
  factory = f
}

/** a worker: the factory set with `setWorkerFactory`, else the package's worker file */
export const spawnWorker = (): Worker => (factory ?? defaultWorker)()
