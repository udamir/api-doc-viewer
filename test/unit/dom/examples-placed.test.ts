// A lines view's examples out of its lines (examples 'block' | 'tab' | 'sidebar'): the projection's replaced parts,
// the block row after a section, the column beside it (its rows, its spacer, sticky), the Schema | Example tabs, the
// sidebar, previous / next change, the worker's valueDiff request.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { stickTo } from '../../../src/lines/example-host'
import type { Projection } from '../../../src/lines/store/projection'
import { LinesView, type LinesViewOptions } from '../../../src/lines/view'
import { handle } from '../../../src/worker/handle'
import { parseLines } from '../../helpers/dsl'
import { frames, host } from '../../helpers/geometry'

afterEach(() => {
  document.body.innerHTML = ''
})

const j = (v: unknown) => JSON.stringify(v)
const DSL = `=_0 m:PATCH | n:/pets/{id}
S_0 Request body :: application/json
=_0 n:name | t:string
=_0 n:status | t:string
~a0 z:example | h:Example | -c:${j({ name: 'Rex', status: 'available' })} | +c:${j({ name: 'Rex', status: 'sold' })}
R~a 200 OK
=_0 z:▾ | t:Body | c:application/json
=_1 n:id | t:integer
=_1 n:status | t:string
~a1 z:example | h:Example | -c:${j({ id: 1, status: 'a' })} | +c:${j({ id: 1, status: 'b', tags: ['x'] })}
R=_ 404 Not found
=_0 z:▾ | t:Body | c:application/json
=_1 n:code | t:integer
=_1 z:example | h:Example | c:${j({ code: 404 })}`

const make = (o: Partial<LinesViewOptions>) => {
  const h = host()
  const view = new LinesView(h, parseLines(DSL), { view: 'inline', ...o } as LinesViewOptions)
  return { h, view }
}
const proj = (v: LinesView) => (v as unknown as { proj: Projection }).proj
const keys = (h: HTMLElement) => [...h.querySelectorAll<HTMLElement>('.lb-pane > [data-k]')].map((e) => e.dataset.k!)
/** the value diffs answered (the page's differ: a dynamic import, then a frame) */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 5))
  await frames(2)
}

describe('the projection: parts replaced by their example', () => {
  it('a replaced part keeps its line and hides its lines; it still opens and closes (its chevron)', () => {
    const { view } = make({ examples: 'block' })
    const p = proj(view)
    const body = p.itemOf('L6')
    const before = p.count
    expect(p.setReplaced(new Set([body]))).toBe(true)
    expect(p.setReplaced(new Set([body]))).toBe(false)
    expect(p.posOf(body)).toBeGreaterThan(0)
    expect(p.posOf(p.itemOf('L7'))).toBe(-1)
    expect(p.count).toBeLessThan(before)
    const v = p.viewAt(p.posOf(body))
    expect(v.expandable).toBe(true)
    expect(v.cells[0]!.chevron).toBe('open')
    // closed and opened again: its lines stay hidden while it is replaced
    p.toggle(body, false)
    expect(p.viewAt(p.posOf(body)).cells[0]!.chevron).toBe('closed')
    expect(p.posOf(p.itemOf('L7'))).toBe(-1)
    p.toggle(body, true)
    expect(p.posOf(p.itemOf('L7'))).toBe(-1)
    p.setReplaced(new Set())
    expect(p.count).toBe(before)
  })
})

describe("examples 'block'", () => {
  it('side by side: a block row after each section with examples, the before | after body', async () => {
    const { h } = make({ view: 'side-by-side', examples: 'block' })
    await settle()
    // after the request's last line (L3) and the shown response's (L8); none for the hidden 404
    expect(keys(h).filter((k) => k.endsWith(':ex'))).toEqual(['L3:ex', 'L8:ex'])
    expect(h.querySelectorAll('.lb-xr .lb-xb').length).toBe(2)
    expect(h.querySelector('.lb-xb .lb-xd-sbs')).toBeTruthy()
    // the sidebar's look: the Examples heading, then the example's title line (its section's title, once)
    expect(h.querySelector('.lb-xb > .lb-xhd > span')!.textContent).toBe('Examples')
    expect([...h.querySelectorAll('.lb-xb > .lb-xh > .lb-xs-t')].map((e) => e.textContent)).toEqual(['Request', '200 OK'])
    // no example line in the lines
    expect(h.querySelector('.lb-rex')).toBeNull()
  })

  it('inline changes: a column beside each section (its rows leave the room), a spacer after its last line', async () => {
    const { h } = make({ examples: 'block' })
    await settle()
    expect(h.querySelector('.lb-root')!.classList.contains('lb-xcols')).toBe(true)
    // the request's Body line and its fields are in the column's group; the operation and the bands are not
    const inGroup = [...h.querySelectorAll<HTMLElement>('.lb-pane > .lb-rexc')].map((e) => e.dataset.k)
    expect(inGroup).toEqual(['L1', 'L2', 'L3', 'L6', 'L7', 'L8'])
    expect(h.querySelectorAll('.lb-xcl > .lb-xcol').length).toBe(2)
    expect(h.querySelectorAll('.lb-xcl > .lb-xdiv[role="separator"]').length).toBe(2)
    expect(keys(h).filter((k) => k.endsWith(':ex'))).toEqual(['L3:ex', 'L8:ex'])
    expect(h.querySelector('.lb-xsp')).toBeTruthy()
    // the inline body: old → new on one row
    expect(h.querySelector('.lb-xcol .lb-xd-u .lb-xd-chg')!.textContent).toContain('"status": "available" → "sold"')
  })

  it('the response switch: the hidden response has no block; a closed Body hides its example', async () => {
    const { h, view } = make({ view: 'side-by-side', examples: 'block' })
    await settle()
    view.pickResponse('404')
    await settle()
    expect(keys(h).filter((k) => k.endsWith(':ex'))).toEqual(['L3:ex', 'L12:ex'])
    h.querySelector<HTMLElement>('.lb-pane > [data-k="L11"]')!.click()
    await frames(2)
    expect(keys(h).filter((k) => k.endsWith(':ex'))).toEqual(['L3:ex'])
  })

  it('previous / next change: one stop per section whose examples changed (an annotation), none with annotations filtered out', () => {
    const { view } = make({ examples: 'block' })
    const at = (k: number) => proj(view).keyOf(proj(view).visible[k]!)
    const stops = view.changeStops.map(at)
    expect(stops).toContain('L1')
    expect(stops).toContain('L6')
    view.update({ changeTypes: ['breaking'] })
    expect(view.changeStops.map(at)).not.toContain('L1')
  })

  it("the lines' left marker: the gutter of the example's lines (strip, sign, hint), the change type its lines have", async () => {
    const { h, view } = make({ view: 'side-by-side', examples: 'block' })
    await settle()
    const g = h.querySelector<HTMLElement>('.lb-pane > [data-k="L3:ex"] > .lb-g')!
    expect(g.textContent).toBe('~')
    expect(g.dataset.hint).toBe('Changed · annotation')
    expect(g.getAttribute('aria-label')).toBe('Changed · annotation')
    expect(g.getAttribute('style')).toContain('var(--sev-a)')
    // the type filtered out: no marker, as the stops
    view.update({ changeTypes: ['breaking'] })
    await settle()
    expect(h.querySelector('.lb-pane > [data-k="L3:ex"] > .lb-g')).toBeNull()
  })

  it("the column's marker: the same gutter on its left; an unchanged example has none", async () => {
    const { h } = make({ examples: 'block' })
    await settle()
    const cols = [...h.querySelectorAll<HTMLElement>('.lb-xcol')]
    expect(cols.map((c) => c.querySelector('.lb-xcin.lb-xcg > .lb-g')?.getAttribute('data-hint'))).toEqual([
      'Changed · annotation',
      'Changed · annotation',
    ])
  })

  it('sticky: at the top of the view while its section passes, pushed up by its end, never above its top', () => {
    // a section 1000 px tall from 200, an example 300 px tall
    expect(stickTo(0, 200, 1000, 300)).toBe(0)
    expect(stickTo(500, 200, 1000, 300)).toBe(300)
    expect(stickTo(1100, 200, 1000, 300)).toBe(700)
    expect(stickTo(5000, 200, 1000, 300)).toBe(700)
    // an example taller than its section (the section grew to it): it never moves
    expect(stickTo(500, 200, 300, 300)).toBe(0)
    // the same in a view taller than the example
    expect(stickTo(500, 200, 1000, 300, 400, 120)).toBe(300)
  })

  it('an example taller than the view moves with the lines until its far end is in view', () => {
    // a section 3000 px tall from 0, an example 1000 px tall, a view of 400 px
    const at = (viewTop: number, was?: number) => stickTo(viewTop, 0, 3000, 1000, 400, was)
    // just drawn: at the view's top
    expect(at(100)).toBe(100)
    // scrolling down from the top: it stays until its end reaches the view's bottom, then follows it
    expect(at(300, 0)).toBe(0)
    expect(at(600, 0)).toBe(0)
    expect(at(800, 0)).toBe(200)
    // scrolling back up: it stays until its top reaches the view's top, then follows it
    expect(at(500, 200)).toBe(200)
    expect(at(150, 200)).toBe(150)
    // never above its section's top, pushed up by its end
    expect(at(-50, 150)).toBe(0)
    expect(at(2900, 1500)).toBe(2000)
  })
})

describe("examples 'tab'", () => {
  it('a Schema | Example tab list on each Body line; Example (default) replaces the lines with a tabpanel', async () => {
    const { h } = make({ examples: 'tab' })
    await settle()
    const strips = h.querySelectorAll('.lb-xtabs[role="tablist"]')
    expect(strips.length).toBe(2)
    const ex = strips[0]!.querySelector<HTMLElement>('[data-tab="example"]')!
    expect(ex.getAttribute('aria-selected')).toBe('true')
    expect(ex.tabIndex).toBe(0)
    expect(strips[0]!.querySelector<HTMLElement>('[data-tab="schema"]')!.tabIndex).toBe(-1)
    const panel = h.querySelector<HTMLElement>(`#${CSS.escape(ex.getAttribute('aria-controls')!)}`)!
    expect(panel.getAttribute('role')).toBe('tabpanel')
    expect(panel.getAttribute('aria-labelledby')).toBe(ex.id)
    // the request's fields are replaced; a change dot on Example (a comparison)
    expect(keys(h)).not.toContain('L2')
    expect(ex.querySelector('.lb-xdot')).toBeTruthy()
    // no count on the tab: the dot, its words in a tooltip and label
    expect(ex.textContent).toBe('Example')
    expect(ex.title).toBe('Example changed: 1 change')
    expect(ex.querySelector('.lb-xdot')!.getAttribute('aria-label')).toBe('Example changed: 1 change')
    // the panel has the lines' marker
    expect(h.querySelector('.lb-xr > .lb-g + .lb-xtp')).toBeTruthy()
  })

  it('Schema shows the lines again; the choice is kept per section kind (another response keeps it); ← / → move', async () => {
    const { h, view } = make({ examples: 'tab' })
    await settle()
    const resp = () => [...h.querySelectorAll<HTMLElement>('.lb-xtabs')][1]!
    resp().querySelector<HTMLElement>('[data-tab="schema"]')!.click()
    await frames(2)
    expect(keys(h)).toContain('L7')
    view.pickResponse('404')
    await frames(2)
    expect(resp().querySelector('[data-tab="schema"]')!.getAttribute('aria-selected')).toBe('true')
    expect(keys(h)).toContain('L12')
    // the request kept Example
    expect(keys(h)).not.toContain('L2')
    const t = resp().querySelector<HTMLElement>('[data-tab="schema"]')!
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await frames(2)
    expect(resp().querySelector('[data-tab="example"]')!.getAttribute('aria-selected')).toBe('true')
    expect(keys(h)).not.toContain('L12')
  })

  it('the Body line collapses and expands its section whichever tab is shown; the tab is kept; Expand / Collapse all and revealLine', async () => {
    const { h, view } = make({ examples: 'tab' })
    await settle()
    const line = () => h.querySelector<HTMLElement>('.lb-pane > [data-k="L6"]')!
    const panel = () => h.querySelector('.lb-pane > [data-k="L6:ex"] .lb-xtp')
    const tab = (t: string) => line().querySelector<HTMLElement>(`[data-tab="${t}"]`)!
    const p = proj(view)
    const height = () => p.sums[p.count]!
    // Example tab: the panel shows; the line closes it (its tabs stay, Example still picked)
    expect(panel()).toBeTruthy()
    expect(line().getAttribute('aria-expanded')).toBe('true')
    const open = height()
    line().click()
    await frames(2)
    expect(panel()).toBeNull()
    expect(line().getAttribute('aria-expanded')).toBe('false')
    expect(tab('example').getAttribute('aria-selected')).toBe('true')
    expect(height()).toBeLessThan(open)
    line().click()
    await frames(2)
    expect(panel()).toBeTruthy()
    // Schema tab: the line closes its schema lines; Example again while closed shows nothing until it opens
    tab('schema').click()
    await frames(2)
    expect(keys(h)).toContain('L7')
    line().click()
    await frames(2)
    expect(keys(h)).not.toContain('L7')
    expect(tab('schema').getAttribute('aria-selected')).toBe('true')
    tab('example').click()
    await frames(2)
    expect(panel()).toBeNull()
    line().click()
    await frames(2)
    expect(panel()).toBeTruthy()
    // Collapse all / Expand all
    view.collapseAll()
    await frames(2)
    expect(panel()).toBeNull()
    view.expandAll()
    await frames(2)
    expect(panel()).toBeTruthy()
    // a schema line of a closed section under the Example tab: opened, on Schema
    view.collapseAll()
    await frames(2)
    expect(await view.revealLine('L7')).toBe(true)
    await frames(2)
    expect(keys(h)).toContain('L7')
    expect(tab('schema').getAttribute('aria-selected')).toBe('true')
  })

  it("'examplesTab: schema' opens on the schema", () => {
    const { h } = make({ examples: 'tab', examplesTab: 'schema' })
    expect(keys(h)).toContain('L2')
    expect(h.querySelector('.lb-xtp')).toBeNull()
  })
})

describe("examples 'sidebar'", () => {
  it('a changed example: Before | After | Diff, Diff by default (inline body even beside side-by-side lines)', async () => {
    const { h } = make({ view: 'side-by-side', examples: 'sidebar' })
    await settle()
    const items = h.querySelectorAll('.lb-xs .lb-xs-i')
    expect(items.length).toBe(2)
    // one Before | After | Diff for every example, on the control row under the heading (none in an item)
    expect(h.querySelector('.lb-xs > .lb-xs-hd')!.nextElementSibling!.classList.contains('lb-xbar')).toBe(true)
    expect(h.querySelector('.lb-xs-hd .lb-xfmt')).toBeNull()
    expect(items[0]!.querySelector('[data-act="ex-side"]')).toBeNull()
    const radios = [...h.querySelectorAll<HTMLElement>('.lb-xbar [data-act="ex-side"]')]
    expect(radios.map((t) => t.getAttribute('aria-checked'))).toEqual(['false', 'false', 'true'])
    expect(items[0]!.querySelector('.lb-xd-u')).toBeTruthy()
    expect(items[0]!.querySelector('.lb-xd-sbs')).toBeNull()
    radios[0]!.click()
    expect(h.querySelector('.lb-xbar [data-tab="before"]')!.getAttribute('aria-checked')).toBe('true')
  })

  it('documentation: the pretty example, no control', () => {
    const { h } = make({ view: 'docs', examples: 'sidebar' })
    expect(h.querySelector('.lb-xs .lb-xs-i')).toBeTruthy()
    expect(h.querySelector('.lb-xs .lb-xseg')).toBeNull()
  })
})

describe('the worker: valueDiff', () => {
  it('needs no loaded document; answers each pair in order; a pair asked again is the same result (kept)', async () => {
    const pairs = [
      { before: '{"a":1}', after: '{"a":2}' },
      { before: '{"a":1,"b":2}', after: '{"b":2,"a":1}' },
      { before: 'x: 1', after: 'x: 2' },
    ]
    const r = await handle({ id: 1, type: 'valueDiff', pairs })
    if (r.type !== 'valueDiff') throw new Error(r.type)
    expect(r.diffs.map((d) => d.kind)).toEqual(['diff', 'same', 'diff'])
    const again = await handle({ id: 2, type: 'valueDiff', pairs: [pairs[0]!] })
    if (again.type !== 'valueDiff') throw new Error(again.type)
    expect(again.diffs[0]).toBe(r.diffs[0])
  })
})

describe('an AsyncAPI message', () => {
  it("its payload's example in a column beside the Payload line (headers outside it)", async () => {
    const h = host()
    new LinesView(
      h,
      parseLines(`S_0 Message · OrderCreated :: application/json
=_0 z:▾ | t:Headers
=_1 n:traceId | t:string
=_0 z:▾ | t:Payload | l:Order
=_1 n:orderId | t:string
~a0 z:example | h:Example | -c:${j({ orderId: 'a' })} | +c:${j({ orderId: 'b' })}`),
      { view: 'inline', examples: 'block' },
    )
    await settle()
    expect(h.querySelectorAll('.lb-xcol').length).toBe(1)
    const inGroup = [...h.querySelectorAll<HTMLElement>('.lb-pane > .lb-rexc')].map((e) => e.dataset.k)
    expect(inGroup).toEqual(['L3', 'L4'])
  })
})

describe('an AsyncAPI message, tab', () => {
  it('Schema | Example on the Payload line; Example replaces the payload, not the headers', async () => {
    const h = host()
    new LinesView(
      h,
      parseLines(`S_0 Message · OrderCreated :: application/json
=_0 z:▾ | t:Headers
=_1 n:traceId | t:string
=_0 z:▾ | t:Payload | l:Order
=_1 n:orderId | t:string
~a0 z:example | h:Example | -c:${j({ orderId: 'a' })} | +c:${j({ orderId: 'b' })}`),
      { view: 'inline', examples: 'tab' },
    )
    await settle()
    expect(h.querySelector('.lb-pane > [data-k="L3"] .lb-xtabs')).toBeTruthy()
    expect(keys(h)).toContain('L2')
    expect(keys(h)).not.toContain('L4')
    expect(h.querySelector('.lb-xtp .lb-xd-chg')!.textContent).toContain('"orderId": "a" → "b"')
  })
})

describe('revealing a line the Example tab hides', () => {
  it('its section shows its schema again, and the line is shown', async () => {
    const { h, view } = make({ examples: 'tab' })
    expect(keys(h)).not.toContain('L2')
    expect(await view.revealLine('L2')).toBe(true)
    expect(keys(h)).toContain('L2')
    expect(h.querySelector('.lb-xtabs [data-tab="schema"]')!.getAttribute('aria-selected')).toBe('true')
  })
})

describe("the chosen response's name under the Responses band", () => {
  // the name ("OK") is an attribute of the response beside its Body: it never takes the band's change
  const sub = (h: HTMLElement) => h.querySelector<HTMLElement>('.lb-pane > .lb-rhsub')!
  const band = (h: HTMLElement) => sub(h).previousElementSibling as HTMLElement

  it('only the example changed (out of the lines): the band keeps its mark, "OK" has none', async () => {
    for (const examples of ['sidebar', 'block', 'tab'] as const) {
      const { h } = make({ view: 'side-by-side', examples })
      await settle()
      expect(sub(h).textContent).toContain('OK')
      const g = sub(h).querySelector<HTMLElement>('.lb-g')!
      expect(g.textContent).toBe('')
      expect(g.dataset.hint).toBe('')
      expect(sub(h).classList.contains('lb-r-chg')).toBe(false)
      expect(band(h).querySelector<HTMLElement>('.lb-g')!.dataset.hint).toBe('Changed · annotation')
      document.body.innerHTML = ''
    }
  })

  it('a field of the response changed: the band is marked, "OK" is not; an added response: its name follows the band', async () => {
    const dsl = `=_0 m:GET | n:/pets/{id}
R~b 200 OK
=_0 z:▾ | t:Body | c:application/json
~b1 n:id | -t:integer | +t:string
R+_ 201 Created
+_0 z:▾ | t:Body | c:application/json
+_1 n:id | t:integer`
    const h = host()
    const view = new LinesView(h, parseLines(dsl), { view: 'inline', examples: 'block' } as LinesViewOptions)
    await settle()
    expect(sub(h).querySelector<HTMLElement>('.lb-g')!.dataset.hint).toBe('')
    expect(band(h).querySelector<HTMLElement>('.lb-g')!.dataset.hint).toBe('Changed · breaking')
    view.pickResponse('201')
    await settle()
    expect(sub(h).textContent).toContain('Created')
    // added as a whole: the band says so, and so does the name (the response's own change)
    if (band(h).querySelector<HTMLElement>('.lb-g')!.textContent === '+') {
      expect(sub(h).querySelector<HTMLElement>('.lb-g')!.textContent).toBe('+')
      expect(sub(h).classList.contains('lb-r-add')).toBe(true)
    } else expect(sub(h).querySelector<HTMLElement>('.lb-g')!.dataset.hint).toBe('')
  })
})

describe('named examples: one item per place, a dropdown under its title', () => {
  const LONG = [
    'a-very-long-example-name-number-one',
    'another-quite-long-example-name',
    'third-example-with-a-long-name',
    'fourth-example-with-a-long-name',
    'fifth-example-with-a-long-name',
    'sixth',
  ]
  const named = (names: string[], d: number, v: (i: number) => unknown) =>
    names.map((n, i) => `=_${d} z:example | h:Example | x:${n}\n=_${d + 1} z:example | h:Value | c:${j(v(i))}`).join('\n')
  const NAMED = `=_0 m:POST | n:/pets
S_0 Request body :: application/json
=_0 n:name | t:string
${named(['cat', 'dog', 'parrot'], 0, (i) => ({ name: ['Tom', 'Rex', 'Polly'][i] }))}
R=_ 200 OK
=_0 z:▾ | t:Body | c:application/json
=_1 n:id | t:integer
${named(LONG, 1, (i) => ({ id: i }))}
R=_ 201 Created
=_0 z:▾ | t:Body | c:application/json
=_1 n:id | t:integer
${named(['one', 'two'], 1, (i) => ({ id: i }))}`
  const docs = (examples: LinesViewOptions['examples']) => {
    const h = host()
    const view = new LinesView(h, parseLines(NAMED), { view: 'docs', examples } as LinesViewOptions)
    return { h, view }
  }
  /** the names a dropdown lists, and the one it shows */
  const names = (el: Element) => [...el.querySelectorAll<HTMLElement>('.lb-xpick .lb-swo .lb-label')].map((s) => s.textContent)
  const shownName = (el: Element) => el.querySelector('.lb-xpick > .lb-swdd-b > .lb-label')!.textContent

  it('documentation, sidebar: "Request" and "200 OK" are one item each, a dropdown of their names under the title', async () => {
    const { h } = docs('sidebar')
    await settle()
    const items = [...h.querySelectorAll<HTMLElement>('.lb-xs-i')]
    expect(items.map((i) => i.querySelector('.lb-xs-t')!.textContent)).toEqual(['Request', '200 OK'])
    // the title row holds the title; the dropdown is on the control row under it
    expect(items.every((i) => i.querySelector(':scope > .lb-xs-c > .lb-xpick.lb-swdd'))).toBe(true)
    expect(items.every((i) => !i.querySelector(':scope > .lb-xs-h .lb-xpick'))).toBe(true)
    expect(names(items[0]!)).toEqual(['cat', 'dog', 'parrot'])
    expect(shownName(items[0]!)).toBe('cat')
    expect(names(items[1]!)).toEqual(LONG)
    // one code block per item
    expect(items.map((i) => i.querySelectorAll('.lb-xcode').length)).toEqual([1, 1])
  })

  it('documentation, block: one block per section, its dropdown on a row under its title', async () => {
    const { h } = docs('block')
    await settle()
    const heads = [...h.querySelectorAll<HTMLElement>('.lb-xh')]
    expect(heads.length).toBeGreaterThanOrEqual(1)
    expect(heads.every((x) => x.nextElementSibling?.matches('.lb-xs-c') && x.nextElementSibling.querySelector('.lb-xpick'))).toBe(true)
    // JSON | YAML once, on the Examples heading: not on the title line
    expect(heads.every((x) => !x.querySelector('.lb-xfmt'))).toBe(true)
  })

  it('the example picked per response is kept while the responses switch', async () => {
    const { h, view } = docs('sidebar')
    await settle()
    const item = () => [...h.querySelectorAll<HTMLElement>('.lb-xs-i')][1]!
    item().querySelector<HTMLElement>('.lb-xpick .lb-swo[data-i="3"]')!.click()
    await settle()
    expect(shownName(item())).toBe(LONG[3])
    view.pickResponse('201')
    await settle()
    expect(names(item())).toEqual(['one', 'two'])
    view.pickResponse('200')
    await settle()
    expect(shownName(item())).toBe(LONG[3])
  })
})
