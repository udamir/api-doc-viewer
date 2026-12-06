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
  const [{ EXAMPLES }, { JSON_SCHEMA }, multi] = await Promise.all([
    import('../examples/examples'),
    import('../examples/jsonschema-example'),
    import('../examples/multi-example'),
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
  return [...EXAMPLES, ...JSON_SCHEMA, files]
}

export async function example(id: string): Promise<PortalExample | undefined> {
  return (await examples()).find((e) => e.id === id)
}
