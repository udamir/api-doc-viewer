// Previous / next and the change list agree: the counter counts the list (of the change types kept), each step reveals
// the change's own line in the list's order, and a click on any row of the list shows that row's change. A Protobuf
// message that uses an enum of 90 values whose descriptions were added or replaced, a message laid out under a field,
// a oneof whose two members both changed: every change has a line of its own (an enum value whose description changed
// is drawn under the field's Allowed line, the description of the type a field names under the field), in both
// layouts, also with every line closed first. GraphQL draws a field's enum the same way.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { ApiInput, ChangeGroup } from '../../../src/core/types'
import { createViewer, type Viewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 6000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

/** a filter message: an enum of 90 values (each tenth value's description replaced, the others added), a nested message */
const proto = (v2: boolean) => {
  const vals: string[] = []
  for (let i = 0; i < 90; i++) {
    const c = i % 10 === 0 ? `  // value ${i} ${v2 ? 'replaced' : 'old'}\n` : v2 ? `  // value ${i} described\n` : ''
    vals.push(`${c}  V${i} = ${i};`)
  }
  const d = (s: string) => (v2 ? `  // ${s}\n` : '')
  return `syntax = "proto2";
package bl;

${v2 ? '// the item type\n' : ''}enum ItemType {
${vals.join('\n')}
}

${v2 ? '// a nested thing\n' : ''}message Inner {
${d('inner a')}  optional string a = 1;
${d('inner b')}  optional string b = 2;
}

${v2 ? '// the filter\n' : ''}message Filter {
  optional string f1 = 1;
  optional string f2 = 2;
  optional string f3 = 3;
  optional string f4 = 4;
${d('watchlists')}  repeated int64 watchlists = 5;
  repeated string assets = 6;
${d('symbols')}  repeated string symbols = 7;
${d('the type field')}  optional ItemType type = 8;
${d('the inner field')}  optional Inner inner = 9;
  optional Inner inner2 = 10;
  oneof pick {
${d('member one')}    string p1 = 11;
${d('member two')}    string p2 = 12;
  }
}
`
}

const sdl = (v2: boolean) => `${v2 ? '"""How a book is kept"""\n' : ''}enum Shelf {
${Array.from({ length: 30 }, (_, i) => `${v2 || i % 5 === 0 ? `  """shelf ${i}${v2 && i % 5 === 0 ? ' moved' : ''}"""\n` : ''}  S${i}`).join('\n')}
}

type Book {
  id: ID!
  shelf: Shelf
}

type Query {
  book(id: ID!): Book
}
`

async function open(input: { before: ApiInput; after: ApiInput }, entry: string, layout: 'side-by-side' | 'inline') {
  const s: Session = createSession(input, { worker: false })
  cleanups.push(() => s.destroy())
  await s.whenReady()
  const el = host()
  el.style.height = '700px'
  const v = createViewer(el, { session: s, routing: 'none', layout, showSchemas: true })
  cleanups.push(() => v.destroy())
  await until(() => !!el.querySelector('.av-outline .av-o-entry'))
  v.navigate({ entry, mode: 'diff' })
  await until(() => /\/ [1-9]/.test(pos(el)) && !!el.querySelector('.av-lines .lb-pane > [data-k]'))
  const groups = (await s.changes([entry])).get(entry)!
  return { s, v, el, groups }
}
const pos = (el: HTMLElement) => el.querySelector('.av-entry-head .av-cb-pos')?.textContent ?? ''
const flashed = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('.lb-pane > .lb-flash')]
/** a row's text as the new side reads it: a description by words (inline) holds the removed words too */
const newSide = (r: HTMLElement) => {
  const c = r.cloneNode(true) as HTMLElement
  for (const d of c.querySelectorAll('del.lb-wdr')) d.remove()
  return (c.textContent ?? '').replace(/\s+/g, ' ')
}
const unflash = (el: HTMLElement) => {
  for (const x of flashed(el)) x.classList.remove('lb-flash')
}
/** the text a description change leaves (added: its text; replaced: the new one) */
const newText = (g: ChangeGroup) => /(?:\[Added\] description `([^`]+)`|to `([^`]+)`$)/.exec(g.description)?.slice(1).find(Boolean)
/** the change's line was highlighted: a changed line that shows the change's new text */
async function shown(el: HTMLElement, g: ChangeGroup) {
  const want = newText(g)
  await until(() =>
    flashed(el).some((r) => /lb-r-(add|chg|rem)/.test(r.className) && (want === undefined || newSide(r).includes(want))),
  ).catch(() => {
    throw new Error(
      `not shown: ${g.description} → ${flashed(el)
        .map((r) => r.textContent)
        .join(' / ')}`,
    )
  })
}
/** step through every change with next: the counter says where, each lands on its own changed line */
async function stepAll(v: Viewer, el: HTMLElement, groups: readonly ChangeGroup[]) {
  for (let k = 0; k < groups.length; k++) {
    unflash(el)
    v.nextChange(1)
    expect(pos(el)).toBe(`${k + 1} / ${groups.length}`)
    await shown(el, groups[k]!)
  }
  // past the last: the first again; previous: the last
  v.nextChange(1)
  expect(pos(el)).toBe(`1 / ${groups.length}`)
  v.nextChange(-1)
  expect(pos(el)).toBe(`${groups.length} / ${groups.length}`)
}

const protoInput = { before: { proto: { 'bl.proto': proto(false) } }, after: { proto: { 'bl.proto': proto(true) } } }

describe.each(['side-by-side', 'inline'] as const)('Protobuf, %s', (layout) => {
  it('the counter counts the change list: 90 enum values, the enum, the nested message, the fields', async () => {
    const { el, groups } = await open(protoInput, 'messages:bl.Filter', layout)
    expect(groups).toHaveLength(101)
    expect(groups.filter((g) => /description of value/.test(g.description))).toHaveLength(9)
    expect(pos(el)).toBe(`– / ${groups.length}`)
    expect(Number(el.querySelector('.av-entry-head .av-cb-n')!.textContent)).toBe(groups.length)
  })

  it('next visits every change of the list, each on its own changed line', async () => {
    const { v, el, groups } = await open(protoInput, 'messages:bl.Filter', layout)
    await stepAll(v, el, groups)
  }, 60000)

  it('every line closed first: each step opens what hides its change (the oneof member that holds it too)', async () => {
    const { v, el, groups } = await open(protoInput, 'messages:bl.Filter', layout)
    v.collapseAll()
    const member = (n: string) => [...el.querySelectorAll<HTMLElement>('.lb-swi')].find((x) => x.title.startsWith(n))
    for (const name of ['member one', 'member two']) {
      const k = groups.findIndex((g) => g.description.includes(`\`${name}\``))
      unflash(el)
      await v.revealChange('messages:bl.Filter', groups[k]!)
      expect(pos(el)).toBe(`${k + 1} / ${groups.length}`)
      await shown(el, groups[k]!)
      expect(member(name === 'member one' ? 'p1' : 'p2')!.getAttribute('aria-selected')).toBe('true')
    }
  }, 60000)

  it('a click on a row of the list, row 18 and the last row show that change; next goes on from it', async () => {
    const { v, el, groups } = await open(protoInput, 'messages:bl.Filter', layout)
    el.querySelector<HTMLElement>('.av-entry-head .av-cb-exp')!.click()
    const row = () => el.querySelector<HTMLElement>('.av-entry-head .av-glist .av-group[data-i="2"]')
    await until(() => !!row())
    unflash(el)
    row()!.click()
    await shown(el, groups[2]!)
    expect(pos(el)).toBe(`3 / ${groups.length}`)
    // rows out of the list's view: what their click asks for (the bar's reveal event goes to revealChange)
    for (const i of [17, groups.length - 1]) {
      unflash(el)
      expect(await v.revealChange('messages:bl.Filter', groups[i]!)).toBe(true)
      await shown(el, groups[i]!)
      expect(pos(el)).toBe(`${i + 1} / ${groups.length}`)
    }
    unflash(el)
    el.querySelector<HTMLElement>('.av-entry-head .av-cb-step[data-dir="1"]')!.click()
    expect(pos(el)).toBe(`1 / ${groups.length}`)
    await shown(el, groups[0]!)
  }, 60000)
})

describe('the counter follows the change-type filters', () => {
  it('annotation only: the list and the counter keep the same changes', async () => {
    const { v, el, groups } = await open(protoInput, 'messages:bl.Filter', 'side-by-side')
    v.setFilters(['breaking'])
    await until(() => pos(el) === '– / 0')
    v.setFilters(['annotation'])
    await until(() => pos(el) === `– / ${groups.length}`)
  })
})

describe('GraphQL', () => {
  it("a field's enum: each value whose description changed and the enum's own description are steps on their lines", async () => {
    const { v, el, groups } = await open({ before: { graphql: sdl(false) }, after: { graphql: sdl(true) } }, 'type:objects/Book', 'inline')
    expect(groups.length).toBeGreaterThan(25)
    expect(pos(el)).toBe(`– / ${groups.length}`)
    await stepAll(v, el, groups)
  }, 60000)
})
