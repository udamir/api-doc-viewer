import { generateOpenApiPair } from './generate'
import { generateHugeOperationPair, type HugeOptions } from './generate-huge'

const pending = new Map<number, Promise<{ before: string; after: string }>>()
let worker: Worker | undefined

/** generated pair as JSON text, produced in a worker of its own (synchronously where workers do not exist, e.g. Node) */
export function generatedText(n: number): Promise<{ before: string; after: string }> {
  let p = pending.get(n)
  if (p) return p
  if (typeof Worker === 'undefined') {
    const { before, after } = generateOpenApiPair(n)
    p = Promise.resolve({ before: JSON.stringify(before), after: JSON.stringify(after) })
  } else {
    worker ??= new Worker(new URL('./generate.worker.ts', import.meta.url), { type: 'module' })
    const w = worker
    p = new Promise((resolve) => {
      const on = (e: MessageEvent<{ n: number; before: string; after: string }>) => {
        if (e.data.n !== n) return
        w.removeEventListener('message', on)
        resolve(e.data)
      }
      w.addEventListener('message', on)
      w.postMessage(n)
    })
  }
  pending.set(n, p)
  return p
}

const hugePending = new Map<string, Promise<{ before: string; after: string }>>()
let hugeWorker: Worker | undefined

/** one huge operation (generate-huge.ts) as JSON text, produced in a worker of its own */
export function generatedHugeText(o: HugeOptions): Promise<{ before: string; after: string }> {
  const key = JSON.stringify(o)
  let p = hugePending.get(key)
  if (p) return p
  if (typeof Worker === 'undefined') {
    const { before, after } = generateHugeOperationPair(o)
    p = Promise.resolve({ before: JSON.stringify(before), after: JSON.stringify(after) })
  } else {
    hugeWorker ??= new Worker(new URL('./generate.worker.ts', import.meta.url), { type: 'module' })
    const w = hugeWorker
    p = new Promise((resolve) => {
      const on = (e: MessageEvent<{ n: unknown; before: string; after: string }>) => {
        if (JSON.stringify(e.data.n) !== key) return
        w.removeEventListener('message', on)
        resolve(e.data)
      }
      w.addEventListener('message', on)
      w.postMessage(o)
    })
  }
  hugePending.set(key, p)
  return p
}
