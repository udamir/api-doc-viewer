// The examples of the portal: the examples of docs/.vitepress/examples/examples.ts, the JSON Schema one and the
// workspace of several files, by id.
import type { ApiFile, FilePairing } from '../../../src/core/files'
import type { ApiInput } from '../../../src/core/types'

export interface PortalExample {
  id: string
  label: string
  group: string
  /** one document, or several files (a workspace) */
  before?: () => ApiInput | ApiFile[] | Promise<ApiInput | ApiFile[]>
  after: () => ApiInput | ApiFile[] | Promise<ApiInput | ApiFile[]>
  labels?: [string, string]
  /** several files compared: how their files pair */
  pairs?: FilePairing
}

/** every example, loaded on demand (the generated ones are large) */
export async function examples(): Promise<PortalExample[]> {
  const [{ EXAMPLES }, { JSON_SCHEMA }, multi, { MULTI_SETS }, { DOCS_LINKS }, { WORD_DIFF }] = await Promise.all([
    import('../examples/examples'),
    import('../examples/jsonschema-example'),
    import('../examples/multi-example'),
    import('../examples/multi-relations'),
    import('../examples/links-example'),
    import('../examples/word-diff-example'),
  ])
  const files: PortalExample = {
    id: 'multi',
    label: 'Pet store, events, billing, shop (5 files)',
    group: 'Several files',
    before: multi.MULTI_BEFORE,
    after: multi.MULTI_AFTER,
    labels: ['v1', 'v2'],
    pairs: multi.MULTI_PAIRS,
  }
  // the workspaces whose files relate to each other: shared, imported, extended, split
  const related: PortalExample[] = MULTI_SETS.map((m) => ({ ...m, group: 'Several files', labels: ['v1', 'v2'] }))
  // ticket ids and schema names linked in descriptions (the demo's link rule: AV-<n>)
  const links: PortalExample = { ...DOCS_LINKS, group: 'Several files', labels: ['v1', 'v2'] }
  // changed descriptions compared by words (the default; `?wordDiff=0` or the By words toggle shows them whole)
  const words: PortalExample = { ...WORD_DIFF, group: 'Several files', labels: ['v1', 'v2'] }
  return [...EXAMPLES, ...JSON_SCHEMA, files, ...related, links, words]
}

export async function example(id: string): Promise<PortalExample | undefined> {
  return (await examples()).find((e) => e.id === id)
}
