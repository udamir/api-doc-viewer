// Every line fixture of the repository (stories/fixtures: the format pages, the edge cases, the whole operation, the
// e2e specs and the live documents), as cases of Line[] with the views each is drawn in; plus the local private
// fixture private/tbapi/tbapi.json when it is there (gitignored third-party material, see private/tbapi/README.md).
import fs from 'node:fs'
import path from 'node:path'
import { parseLines } from './dsl'
import type { Line, ViewMode } from '../../src/lines/model'

export interface FixtureCase {
  file: string
  name: string
  lines: Line[]
  views: ViewMode[]
}

// from the repository root (the test runner's working directory: import.meta.url is not a file URL under happy-dom)
const ROOT = path.join(process.cwd(), 'stories/fixtures')
const PRIVATE = path.join(process.cwd(), 'private')
/** the private fixture's name among the files (read from PRIVATE, not from ROOT) */
const PRIVATE_TBAPI = 'private:tbapi/tbapi.json'
const DOCS: ViewMode[] = ['docs']
const CHANGES: ViewMode[] = ['side-by-side', 'inline']

function casesOf(file: string, j: any): { name: string; dsl: string; views: ViewMode[] }[] {
  if (j.parts)
    return j.parts.flatMap((p: any) => [
      ...p.docs.flatMap((g: any) => g.cases.map((c: any) => ({ name: `${p.title} · ${c.title}`, dsl: c.dsl, views: DOCS }))),
      ...p.changes.flatMap((g: any) => g.cases.map((c: any) => ({ name: `${p.title} · ${c.title}`, dsl: c.dsl, views: CHANGES }))),
    ])
  if (j.ops)
    return j.ops.flatMap((o: any) => [
      { name: o.id + ' docs', dsl: o.docs, views: DOCS },
      { name: o.id + ' changes', dsl: o.changes, views: CHANGES },
    ])
  if (Array.isArray(j.docs) && Array.isArray(j.changes))
    return [
      ...j.docs.map((c: any) => ({ name: c.title, dsl: c.dsl, views: DOCS })),
      ...j.changes.map((c: any) => ({ name: c.title, dsl: c.dsl, views: CHANGES })),
    ]
  if (typeof j.dsl === 'string') return [{ name: j.title ?? file, dsl: j.dsl, views: ['docs', ...CHANGES] }]
  throw new Error(`fixtures: unknown layout of ${file}`)
}

/** the fixture files, relative to stories/fixtures (`e2e/…`, `real/…`, top level) */
export function fixtureFiles(): string[] {
  const out: string[] = []
  for (const sub of ['', 'e2e/', 'real/'])
    for (const f of fs.readdirSync(path.join(ROOT, sub)).sort()) if (f.endsWith('.json')) out.push(sub + f)
  // the local private operations last (the largest file), only where they are
  if (fs.existsSync(path.join(PRIVATE, 'tbapi/tbapi.json'))) out.push(PRIVATE_TBAPI)
  return out
}

const cache = new Map<string, FixtureCase[]>()

/** the cases of one fixture file */
export function fixtureCases(file: string): FixtureCase[] {
  let hit = cache.get(file)
  if (!hit) {
    const at = file.startsWith('private:') ? path.join(PRIVATE, file.slice('private:'.length)) : path.join(ROOT, file)
    const j = JSON.parse(fs.readFileSync(at, 'utf8'))
    hit = casesOf(file, j).map((c) => ({ file, name: c.name, lines: parseLines(c.dsl), views: c.views }))
    cache.set(file, hit)
  }
  return hit
}
