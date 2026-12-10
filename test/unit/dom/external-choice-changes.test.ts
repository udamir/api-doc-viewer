// File sets of every format that references other files, compared where only a file no spec file names directly
// changed: its declarations reached 2+ references deep from the members of a choice (OpenAPI oneOf / anyOf / oneOf with
// a discriminator, AsyncAPI 2 message oneOf, AsyncAPI 3 payload oneOf and channel messages with a reply, JSON Schema
// oneOf). The entry lists every change, attributed to the declaring file; the members that reach them carry their
// count in their most severe type's colour, are listed under Changed, the first is picked; previous / next count every
// change of the list (as the list does) and each step picks the member that shows it; the lines mark each of them.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { FileSet } from '../../../src/core/sets'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import * as X from '../../helpers/external-choices'
import { host } from '../../helpers/geometry'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

interface Case {
  name: string
  set: (v2: boolean) => FileSet
  entry: string
  /** a member's label on the switch */
  label: (m: string) => string
}
const schema = (m: string) => `members.${m}`
const CASES: Case[] = [
  { name: 'OpenAPI oneOf', set: (v) => X.openapiSet(v), entry: X.OPENAPI_ENTRY, label: schema },
  { name: 'OpenAPI anyOf', set: (v) => X.openapiSet(v, 'anyOf'), entry: X.OPENAPI_ENTRY, label: schema },
  {
    name: 'OpenAPI oneOf with a discriminator, declared in the other file',
    set: X.openapiEnvelopeSet,
    entry: X.OPENAPI_ENTRY,
    label: schema,
  },
  { name: 'AsyncAPI 2 message oneOf', set: X.asyncapi2Set, entry: 'api/asyncapi.yaml:subscribe:events', label: (m) => m },
  { name: 'AsyncAPI 3 payload oneOf', set: X.asyncapi3Set, entry: 'api/asyncapi.yaml:op:onEvent', label: schema },
  {
    name: 'AsyncAPI 3 channel messages and reply',
    set: X.asyncapi3MessagesSet,
    entry: 'api/asyncapi.yaml:op:onEvent',
    label: (m) => m,
  },
  { name: 'JSON Schema oneOf', set: X.jsonschemaSet, entry: 'api/envelope.yaml:root', label: schema },
]

async function open(c: Case) {
  const s: Session = createSession(undefined, { worker: false })
  cleanups.push(() => s.destroy())
  await s.load({ before: c.set(false), after: c.set(true) })
  const el = host()
  el.style.height = '3000px'
  const v = createViewer(el, { session: s, routing: 'none' })
  cleanups.push(() => v.destroy())
  await until(() => !!el.querySelector('.av-outline .av-o-entry'))
  v.navigate({ entry: c.entry, mode: 'diff' })
  const pos = () => el.querySelector('.av-entry-head .av-cb-pos')?.textContent ?? ''
  await until(() => /\/ [1-9]/.test(pos()))
  return { s, el, pos, v }
}

describe.each(CASES)('$name', (c) => {
  it('the entry lists every change of the other file, at its declaration there', async () => {
    const { s } = await open(c)
    const groups = (await s.changes([c.entry])).get(c.entry)!
    const base = c.name.startsWith('JSON') ? '$defs' : 'components/schemas'
    expect(groups.map((g) => `${g.type} ${g.address!.replace(/^.*#\//, '')}`).sort()).toEqual([
      `annotation ${base}/Rate/description`,
      `breaking ${base}/Total/type`,
      `non-breaking ${base}/Detail/properties/code`,
      `non-breaking ${base}/Rate/properties/digits`,
    ])
    for (const g of groups) expect(g.address).toMatch(/^api\/data\.yaml#/)
  })

  it('the members that reach them are marked in their most severe type, listed first and the first picked', async () => {
    const { el, pos } = await open(c)
    // previous / next counts the list: every change, whichever member shows it
    expect(pos()).toBe('– / 4')
    const sw = [...el.querySelectorAll<HTMLElement>('.lb-swseg')].find((x) =>
      [...x.querySelectorAll<HTMLElement>(':scope > .lb-swi')].some((t) => t.title === c.label('Event')),
    )!
    const tab = (m: string) => [...sw.querySelectorAll<HTMLElement>(':scope > .lb-swi')].find((t) => t.title === c.label(m))!
    const mark = (m: string) => {
      const mk = tab(m).querySelector('.lb-mk')!
      return `${mk.textContent}|${(mk.className.match(/lb-sev-\w/) ?? [''])[0]}`
    }
    expect(tab('Event').getAttribute('aria-selected')).toBe('true')
    expect(mark('Event')).toBe('● 2|lb-sev-n')
    expect(mark('Done')).toBe('● 1|lb-sev-b')
    expect(mark('Failure')).toBe('● 1|lb-sev-n')
    for (const m of ['Auth', 'Closed', 'Metrics', 'Ping']) expect(mark(m)).toBe('|lb-sev-u')
    const list = sw.querySelector(':scope > .lb-swpop')!
    expect(
      [...list.children].map((x) => (x.classList.contains('lb-swg') ? `# ${x.textContent}` : x.querySelector('.lb-label')!.textContent)),
    ).toEqual([
      '# Changed',
      ...['Event', 'Done', 'Failure'].map(c.label),
      '# No changes',
      ...['Auth', 'Closed', 'Metrics', 'Ping'].map(c.label),
    ])
  })

  it("the picked member's lines mark each change it reaches", async () => {
    const { el } = await open(c)
    const pane = el.querySelector('.lb-pane')!
    const changed = [...pane.querySelectorAll<HTMLElement>('.lb-r')]
      .filter((r) => /lb-r-(add|chg|rem)/.test(r.className) || r.querySelector('.lb-del, .lb-ins'))
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim())
    expect(changed.some((t) => t.startsWith('~The rate in US dollars') && t.endsWith('rounded'))).toBe(true)
    expect(changed.some((t) => t.startsWith('+digits'))).toBe(true)
  })

  it('next visits every change of the list: the member that shows it is picked, its line highlighted', async () => {
    const { el, pos, v } = await open(c)
    const flashed = () => [...el.querySelectorAll<HTMLElement>('.lb-pane > .lb-flash')]
    for (let k = 1; k <= 4; k++) {
      v.nextChange(1)
      expect(pos()).toBe(`${k} / 4`)
      await until(() => flashed().some((r) => /lb-r-(add|chg|rem)/.test(r.className) || !!r.querySelector('.lb-del, .lb-ins')))
      for (const r of flashed()) r.classList.remove('lb-flash')
    }
    v.nextChange(1)
    expect(pos()).toBe('1 / 4')
  })
})
