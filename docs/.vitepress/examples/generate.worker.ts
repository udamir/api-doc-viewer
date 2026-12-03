/// <reference lib="webworker" />
import { generateOpenApiPair } from './generate'
import { generateHugeOperationPair, type HugeOptions } from './generate-huge'

// the examples' synthetic documents are generated off the main thread and handed over as JSON text
self.onmessage = (e: MessageEvent<number | HugeOptions>) => {
  const { before, after } = typeof e.data === 'number' ? generateOpenApiPair(e.data) : generateHugeOperationPair(e.data)
  ;(self as unknown as Worker).postMessage({ n: e.data, before: JSON.stringify(before), after: JSON.stringify(after) })
}
