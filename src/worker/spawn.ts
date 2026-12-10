/** the comparison worker, bundled from source (the docs portal, Storybook, apps that build this repository) */
export const defaultWorker = (): Worker => new Worker(new URL('./compare.worker.ts', import.meta.url), { type: 'module' })
