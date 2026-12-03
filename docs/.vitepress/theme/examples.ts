// The examples of the portal: the examples of docs/.vitepress/examples/examples.ts and the JSON Schema one, by id.
import type { ApiInput } from '../../../src/core/types'

export interface PortalExample {
  id: string
  label: string
  group: string
  before?: () => ApiInput | Promise<ApiInput>
  after: () => ApiInput | Promise<ApiInput>
  labels?: [string, string]
}

/** every example, loaded on demand (the generated ones are large) */
export async function examples(): Promise<PortalExample[]> {
  const [{ EXAMPLES }, { JSON_SCHEMA }] = await Promise.all([import('../examples/examples'), import('../examples/jsonschema-example')])
  return [...EXAMPLES, ...JSON_SCHEMA]
}

export async function example(id: string): Promise<PortalExample | undefined> {
  return (await examples()).find((e) => e.id === id)
}
