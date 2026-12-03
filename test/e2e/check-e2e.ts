// Checks the end-to-end fixtures (stories/fixtures/e2e/*.json, written by gen-e2e-fixtures.ts) against
//  1. test/e2e/expect.json: per audit finding, lines a story must contain (`has`) and must not contain (`lacks`);
//     a line starting with `re:` is a regular expression, anything else an exact DSL line;
//  2. the invariant "no counted change without a line": a changed entry draws at least one marked line, and every
//     severity it counts appears on some line, response, choice tab or fold.
// usage: npx vpx test/e2e/check-e2e.ts [--strict] [--list]   (--strict: every invariant violation fails; --list: print them)
// Without --strict, the violations listed in test/e2e/known-invariant-violations.json are tolerated: a new one fails, and a
// listed one that no longer occurs fails too (remove it from the list).
import fs from 'node:fs'

interface Expect {
  id: string
  file: string
  view: 'docs' | 'changes'
  case: string
  has?: string[]
  lacks?: string[]
  order?: string[]
  note?: string
}
interface Case {
  title: string
  note: string
  dsl: string
  source: string
}

const dir = new URL('../../stories/fixtures/e2e/', import.meta.url)
const strict = process.argv.includes('--strict')
const list = process.argv.includes('--list')
const fixtures = new Map<string, any>()
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json')))
  fixtures.set(f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')))

// ---- 1. expectations ------------------------------------------------------------------------------------------------------
const expects: Expect[] = JSON.parse(fs.readFileSync(new URL('./expect.json', import.meta.url), 'utf8'))
let passed = 0
const failed: string[] = []
const matches = (lines: string[], want: string) =>
  want.startsWith('re:') ? lines.some((l) => new RegExp(want.slice(3)).test(l)) : lines.includes(want)
for (const e of expects) {
  const fx = fixtures.get(e.file)
  const c: Case | undefined = fx?.[e.view]?.find((x: Case) => x.title === e.case)
  if (!c) {
    failed.push(`${e.id}: no case "${e.case}" in ${e.file} ${e.view}`)
    continue
  }
  const lines = c.dsl.split('\n').map((l) => l.trim())
  const miss = (e.has ?? []).filter((w) => !matches(lines, w))
  const extra = (e.lacks ?? []).filter((w) => matches(lines, w))
  // order: regular expressions that must match lines in this order
  let at = 0
  for (const re of e.order ?? []) {
    const i = lines.findIndex((l, j) => j >= at && new RegExp(re).test(l))
    if (i < 0) {
      miss.push(`(in order) ${re}`)
      break
    }
    at = i + 1
  }
  if (miss.length || extra.length)
    failed.push(
      `${e.id} (${e.file} ${e.view} › ${e.case}):${miss.map((m) => `\n    missing  ${m}`).join('')}${extra.map((m) => `\n    present  ${m}`).join('')}`,
    )
  else passed++
}

// ---- 2. invariant -----------------------------------------------------------------------------------------------------------
const SEV: Record<string, string> = { breaking: 'b', risky: 'r', 'non-breaking': 'n', deprecated: 'd', annotation: 'a', unclassified: 'u' }
/** severity letters present in a case's lines, and whether any line is marked at all */
function marked(dsl: string) {
  const sev = new Set<string>()
  let any = false
  for (const raw of dsl.split('\n')) {
    const l = raw.trim()
    const a = l[0]
    if (a === 'R') {
      if (l[1] !== '=' || l[2] !== '_') any = true
      if (l[2] && l[2] !== '_') sev.add(l[2])
    } else if (a === 'S') {
      if (l[1] !== '_') any = true
    } else if (a === 'T') {
      for (const m of l.matchAll(/!(\w)\d+ /g)) {
        sev.add(m[1]!)
        any = true
      }
      if (/ [+-]\S/.test(l.slice(3)) || l[1] !== '=') any = true
    } else if (a === '.') {
      if (l[1] !== '_') {
        any = true
        sev.add(l[1]!)
      }
    } else if ('+-~>'.includes(a ?? '')) {
      any = true
      if (l[1] && l[1] !== '_') sev.add(l[1])
    } else if (a === '=' && /(^| )\| [+-][a-zA-Z]:/.test(l)) any = true
  }
  return { sev, any }
}
const violations: string[] = []
let changedEntries = 0
for (const [name, fx] of fixtures)
  for (const c of (fx.changes ?? []) as Case[]) {
    const m = c.note.match(/(changed|added|removed|renamed)(?: · (.*))?$/)
    if (!m) continue
    if (m[1] !== 'changed' || !m[2]) continue // added / removed entries are tinted by their status; no counts promise nothing
    changedEntries++
    const counted = (m[2] ?? '')
      .split(', ')
      .map((p) => p.replace(/^\d+ /, ''))
      .filter((t) => SEV[t])
    const { sev, any } = marked(c.dsl)
    if (!any) {
      violations.push(`${name} › ${c.title}: changed (${m[2]}) but no line is marked`)
      continue
    }
    const lost = counted.filter((t) => !sev.has(SEV[t]!))
    if (lost.length) violations.push(`${name} › ${c.title}: counts ${lost.join(', ')} but no line has that severity`)
  }

// ---- report -------------------------------------------------------------------------------------------------------------------
for (const f of failed) console.log('FAIL', f)
if (list) for (const v of violations) console.log('INVARIANT', v)
const byFamily: Record<string, number> = {}
for (const v of violations) {
  const fam = v.split('-')[0]!
  byFamily[fam] = (byFamily[fam] ?? 0) + 1
}
console.log({
  expectations: expects.length,
  passed,
  failed: failed.length,
  changedEntries,
  invariantViolations: violations.length,
  byFamily,
})
const known = new Set<string>(JSON.parse(fs.readFileSync(new URL('./known-invariant-violations.json', import.meta.url), 'utf8')))
const fresh = violations.filter((v) => !known.has(v))
const fixed = [...known].filter((v) => !violations.includes(v))
for (const v of fresh) console.log('NEW INVARIANT VIOLATION', v)
for (const v of fixed) console.log('FIXED (remove from test/e2e/known-invariant-violations.json)', v)
process.exit(failed.length || fresh.length || fixed.length || (strict && violations.length) ? 1 : 0)
