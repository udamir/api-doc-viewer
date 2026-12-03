// Runs the line layout over every Storybook fixture in every view: no exceptions, structure counts.
import fs from 'node:fs'
import { parseLines, toDsl } from '../helpers/dsl'
import { layout } from '../../src/lines/layout'
import type { ViewMode } from '../../src/lines/model'

const dir = new URL('../../stories/fixtures/', import.meta.url)
let cases = 0,
  lines = 0,
  errors = 0
const roles: Record<string, number> = {}
const roundTrip: string[] = []
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const j = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))
  const all: { title: string; dsl: string; views: ViewMode[] }[] = j.parts
    ? j.parts.flatMap((p: any) => [
        ...p.docs.flatMap((g: any) => g.cases.map((c: any) => ({ ...c, views: ['docs'] }))),
        ...p.changes.flatMap((g: any) => g.cases.map((c: any) => ({ ...c, views: ['side-by-side', 'inline'] }))),
      ])
    : j.ops
      ? j.ops.flatMap((o: any) => [
          { title: o.id + ' docs', dsl: o.docs, views: ['docs'] },
          { title: o.id + ' changes', dsl: o.changes, views: ['side-by-side', 'inline'] },
        ])
      : [{ title: j.title, dsl: j.dsl, views: ['docs', 'side-by-side', 'inline'] }]
  for (const c of all) {
    cases++
    try {
      const parsed = parseLines(c.dsl)
      const again = parseLines(toDsl(parsed))
      if (JSON.stringify(again) !== JSON.stringify(parsed)) roundTrip.push(f + ' · ' + c.title)
      for (const v of c.views)
        for (const l of layout(parsed, v)) {
          lines++
          roles[l.role] = (roles[l.role] ?? 0) + 1
        }
    } catch (e) {
      errors++
      console.log('ERROR', f, c.title, (e as Error).message)
    }
  }
}
console.log({ cases, lines, errors, roles, roundTripMismatches: roundTrip.length })
if (roundTrip.length) console.log(roundTrip.slice(0, 5))
if (errors || roundTrip.length) process.exit(1)
