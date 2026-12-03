// The e2e spec folders (test/e2e/specs/<family>/<version>/<name>/{before,after}/) as viewer inputs, for tests.
import fs from 'node:fs'
import type { ApiInput } from '../../src/core/types'

const specs = new URL('../e2e/specs/', import.meta.url)
const dirs = (u: URL) =>
  fs.existsSync(u)
    ? fs
        .readdirSync(u, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort()
    : []

/** one side of a spec folder: one document (.yaml / .json / .graphql) with the files it references, or .proto files */
export function inputOf(dir: URL): ApiInput | undefined {
  if (!fs.existsSync(dir)) return undefined
  const files = fs
    .readdirSync(dir)
    .filter((f) => !f.startsWith('.'))
    .sort()
  if (!files.length) return undefined
  const read = (f: string) => fs.readFileSync(new URL(f, dir), 'utf8')
  if (files.every((f) => f.endsWith('.proto'))) return { proto: Object.fromEntries(files.map((f) => [f, read(f)])) }
  const f = files.find((x) => /\.(ya?ml|json|graphql|gql)$/.test(x)) ?? files[0]!
  if (/\.(graphql|gql)$/.test(f)) return { graphql: read(f) }
  const rest = files.filter((x) => x !== f && /\.(proto|md|markdown)$/.test(x))
  return { text: read(f), name: f, ...(rest.length ? { files: Object.fromEntries(rest.map((x) => [x, read(x)])) } : {}) }
}

export interface Spec {
  id: string
  before?: ApiInput
  after: ApiInput
}

/** every spec folder with an after/ document */
export function allSpecs(): Spec[] {
  const out: Spec[] = []
  for (const family of dirs(specs))
    for (const version of dirs(new URL(family + '/', specs)))
      for (const name of dirs(new URL(`${family}/${version}/`, specs))) {
        const dir = new URL(`${family}/${version}/${name}/`, specs)
        const after = inputOf(new URL('after/', dir))
        if (!after) continue
        const before = inputOf(new URL('before/', dir))
        out.push({ id: `${family}/${version}/${name}`, after, ...(before ? { before } : {}) })
      }
  return out
}
