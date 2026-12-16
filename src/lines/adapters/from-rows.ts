// Engine rows to lines: the converter lives in ./from-rows/ (one module per concern and per format); this is its
// public surface.
export { capLines, fromRows, fromRowsChunks, rowNames, rowValues, streams } from './from-rows/index'
export type { RowsInput } from './from-rows/context'
export { diffTokens, pairMarks } from './from-rows/tokens'
