// The oneof-over-imports Protobuf set of the demo (docs/.vitepress/examples/multi-relations.ts) in the shapes tests load.
import { oneofImports } from '../../docs/.vitepress/examples/multi-relations'
import type { FileSet } from '../../src/core/sets'

/** the files as one input (`{ proto: { path: text } }`) */
export const importFiles = oneofImports

/** the files as a set: each .proto a file of its own */
export const importSet = (v2: boolean): FileSet => ({
  root: 'proto',
  files: Object.entries(importFiles(v2)).map(([p, text]) => ({ path: `proto/${p}`, text })),
})

export const RPC = 'rpc:tmc.v1.TraderMetricsService/MetricsMessage'
