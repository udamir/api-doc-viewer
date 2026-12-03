import type { Counts, DiffType } from './types'

/** api-smart-diff 2.0 severity order, most severe first */
export const DIFF_TYPES: readonly DiffType[] = ['breaking', 'risky', 'non-breaking', 'deprecated', 'annotation', 'unclassified']

export const DIFF_LABEL: Record<DiffType, string> = {
  breaking: 'Breaking',
  risky: 'Risky',
  'non-breaking': 'Non-breaking',
  deprecated: 'Deprecated',
  annotation: 'Annotation',
  unclassified: 'Unclassified',
}

export const typeIndex = (t: DiffType): number => DIFF_TYPES.indexOf(t)

export const emptyCounts = (): Counts => [0, 0, 0, 0, 0, 0]

export function addCounts(into: Counts, c: Counts): Counts {
  for (let i = 0; i < 6; i++) into[i]! += c[i]!
  return into
}

export const total = (c: Counts | undefined, filter?: ReadonlySet<DiffType>): number => {
  if (!c) return 0
  let n = 0
  for (let i = 0; i < 6; i++) if (!filter || filter.has(DIFF_TYPES[i]!)) n += c[i]!
  return n
}

/** most severe type with a non-zero count (within the filter) */
export function topType(c: Counts | undefined, filter?: ReadonlySet<DiffType>): DiffType | undefined {
  if (!c) return undefined
  for (let i = 0; i < 6; i++) if (c[i]! > 0 && (!filter || filter.has(DIFF_TYPES[i]!))) return DIFF_TYPES[i]
  return undefined
}
