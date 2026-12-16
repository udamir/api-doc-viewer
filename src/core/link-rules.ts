/**
 * Link rules: declarative patterns that turn ids in description text (tickets, pull requests, ADRs) into links
 * (design.md D-01, D-13, D-16). Rules are trusted host configuration, plain JSON; their patterns are native RegExp
 * sources, bounded by the limits below. Compiling never throws: a bad rule is reported and skipped. Matching never
 * throws either: a run past a limit leaves text as text, and a slow rule is turned off. Pure: no DOM; the clock is
 * `performance.now` unless one is given.
 */
import { safeUrl } from './markdown'

/** a rule: text that matches `pattern` links to `href` */
export interface LinkRule {
  /** a RegExp source: '\\b[A-Z][A-Z0-9]+-\\d+\\b' */
  pattern: string
  /** RegExp flags: any of 'i', 'm', 's', 'u' ('g' and 'y' are ignored) */
  flags?: string
  /** the link's target: $0 the match, $1…$9 its groups (URL-encoded), $$ a dollar sign */
  href: string
  /** the link's tooltip, same substitutions (not encoded); default the href */
  title?: string
}

/** a problem with a rule: its index in the list and what is wrong */
export interface LinkRuleProblem {
  rule: number
  message: string
}

/** rules ready for rendering (`compileLinkRules`) */
export interface CompiledRules {
  /** how many rules are in use */
  readonly size: number
}

const MAX_RULES = 32
const MAX_PATTERN = 500
const MAX_TEMPLATE = 2000
/** a longer text run skips the rules */
export const MAX_TEXT = 100_000
/** matches linked in one description; the rest stays text */
export const MAX_MATCHES = 1000
/** a rule's cumulative `exec` time in one description, in ms, before it is turned off */
export const RULE_BUDGET_MS = 20

interface Rule {
  index: number
  re: RegExp
  href: string
  title?: string
  /** turned off: over its time budget */
  off: boolean
  /** problems already reported for this rule, by kind */
  reported: Set<string>
}

class RuleSet implements CompiledRules {
  constructor(
    readonly rules: Rule[],
    readonly report: (p: LinkRuleProblem) => void,
    readonly now: () => number,
  ) {}
  get size(): number {
    return this.rules.length
  }
  /** report a problem once per rule and kind */
  once(r: Rule, kind: string, message: string): void {
    if (r.reported.has(kind)) return
    r.reported.add(kind)
    this.report({ rule: r.index, message: `link rule ${r.index}: ${message}` })
  }
}

const isString = (x: unknown): x is string => typeof x === 'string'

/** why a rule cannot be used, or its compiled form */
function compileOne(x: unknown, i: number): string | Omit<Rule, 'off' | 'reported'> {
  if (i >= MAX_RULES) return `more than ${MAX_RULES} rules; this one is ignored`
  if (!x || typeof x !== 'object') return 'not an object'
  const r = x as Record<string, unknown>
  if (!isString(r.pattern)) return 'pattern is not a string'
  if (r.pattern.length > MAX_PATTERN) return `pattern is longer than ${MAX_PATTERN} characters`
  if (!isString(r.href)) return 'href is not a string'
  if (r.href.length > MAX_TEMPLATE) return `href is longer than ${MAX_TEMPLATE} characters`
  if (r.title !== undefined && !isString(r.title)) return 'title is not a string'
  if (isString(r.title) && r.title.length > MAX_TEMPLATE) return `title is longer than ${MAX_TEMPLATE} characters`
  if (r.flags !== undefined && !isString(r.flags)) return 'flags is not a string'
  // the engine scans by itself: `g` and `y` are dropped
  const flags = (r.flags ?? '').replace(/[gy]/g, '')
  if (!/^[imsu]*$/.test(flags)) return `flags may contain only i, m, s, u: ${JSON.stringify(r.flags)}`
  let re: RegExp
  try {
    re = new RegExp(r.pattern, `${flags}g`)
  } catch (e) {
    return `invalid pattern: ${e instanceof Error ? e.message : String(e)}`
  }
  return { index: i, re, href: r.href, title: r.title as string | undefined }
}

/** Compile host rules (`undefined` or anything that is not a list: no rules). Problems go to `report`, once each. */
export function compileLinkRules(
  rules: readonly unknown[] | undefined,
  o?: { report?(p: LinkRuleProblem): void; now?(): number },
): CompiledRules {
  const report = o?.report ?? (() => {})
  const out: Rule[] = []
  if (Array.isArray(rules))
    rules.forEach((x, i) => {
      const c = compileOne(x, i)
      if (isString(c)) report({ rule: i, message: `link rule ${i}: ${c}` })
      else out.push({ ...c, off: false, reported: new Set() })
    })
  return new RuleSet(out, report, o?.now ?? (() => performance.now()))
}

/** `$0`–`$9` from the match, `$$` a dollar sign; a missing group is empty */
const substitute = (template: string, m: RegExpExecArray, encode: boolean) =>
  template.replace(/\$([$\d])/g, (_s, d: string) => {
    if (d === '$') return '$'
    const v = m[+d] ?? ''
    return encode ? encodeURIComponent(v) : v
  })

/** the substituted href, or undefined when a capture cannot be URL-encoded (a lone surrogate) */
function hrefOf(r: Rule, m: RegExpExecArray): string | undefined {
  try {
    return substitute(r.href, m, true)
  } catch {
    return undefined
  }
}

/** a piece of linked text: `[start, end)` of the run, the final href and title */
export interface RuleMatch {
  start: number
  end: number
  href: string
  title: string
}

/** the state of one description's render: matches so far and each rule's time (by rule index) */
export interface RuleRun {
  matches: number
  time: number[]
}
export const newRuleRun = (): RuleRun => ({ matches: 0, time: [] })

/**
 * The links in one text run, in text order: rules apply in order, and a match that overlaps one already taken is
 * dropped, so the earlier rule wins. Empty matches and hrefs `safeUrl` refuses are skipped.
 */
export function matchRules(compiled: CompiledRules, text: string, run: RuleRun): RuleMatch[] {
  const set = compiled as RuleSet
  const rules = set.rules
  if (!rules?.length || !text) return []
  if (text.length > MAX_TEXT) {
    for (const r of rules) if (!r.off) set.once(r, 'text', `a text run of ${text.length} characters is over ${MAX_TEXT}; rules skipped`)
    return []
  }
  const taken: RuleMatch[] = []
  // one clock read per exec: each exec's time runs from the read before it (the run's start or the exec before)
  const clock = { t: set.now() }
  for (const r of rules) {
    if (r.off) continue
    const re = r.re
    re.lastIndex = 0
    for (;;) {
      if (run.matches >= MAX_MATCHES) {
        // one more match exists only if the scan finds it; look without linking it
        if (exec(set, r, re, text, run, clock))
          set.once(r, 'matches', `more than ${MAX_MATCHES} matches in one description; the rest stays text`)
        return taken.sort((a, b) => a.start - b.start)
      }
      const m = exec(set, r, re, text, run, clock)
      if (!m) break
      const start = m.index
      const end = start + m[0].length
      if (end === start) {
        re.lastIndex = start + (re.unicode && (text.codePointAt(start) ?? 0) > 0xffff ? 2 : 1)
        if (re.lastIndex > text.length) break
        continue
      }
      if (!taken.some((t) => start < t.end && t.start < end)) {
        const href = hrefOf(r, m)
        if (href !== undefined && safeUrl(href) === href) {
          taken.push({ start, end, href, title: r.title === undefined ? href : substitute(r.title, m, false) })
          run.matches++
        } else set.once(r, 'href', `the href ${JSON.stringify(href ?? r.href)} is not a safe link target; the match stays text`)
      }
      if (r.off) break
    }
  }
  return taken.length > 1 ? taken.sort((a, b) => a.start - b.start) : taken
}

/** one timed `exec`; a rule past its budget in this description is turned off and reported */
function exec(set: RuleSet, r: Rule, re: RegExp, text: string, run: RuleRun, clock: { t: number }): RegExpExecArray | null {
  if (r.off) return null
  const m = re.exec(text)
  const now = set.now()
  const spent = (run.time[r.index] ?? 0) + (now - clock.t)
  clock.t = now
  run.time[r.index] = spent
  if (spent > RULE_BUDGET_MS) {
    r.off = true
    set.once(r, 'slow', `matching took over ${RULE_BUDGET_MS} ms in one description; the rule is turned off`)
  }
  return m
}
