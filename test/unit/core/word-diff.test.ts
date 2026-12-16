// wordDiffHtml (api-viewer-next#004 Phase 1): T-01 small edit, T-02 per-side text, T-03 links, T-04 code spans,
// T-05 emphasis and paragraphs, T-06 lists, T-07 code blocks, T-08 well-formed output (property), T-09 threshold,
// T-11 pathological input, T-13 entities and unicode. Inputs are #001's renderMarkdown output, never hand-written HTML.
import { describe, expect, it } from 'vite-plus/test'
import { WORD_DIFF_THRESHOLD, wordDiffHtml } from '../../../src/core/word-diff'
import { EDGE, ORDER, PET, REALISTIC, RICH, RICH_BASES, plain, resolver, rich } from '../../fixtures/word-diff/cases'
import { DEL, INS, dom, problems, rawText, seeded, squash, textOf, textOutsideMarks, withoutDel, withoutIns } from '../../helpers/word-diff'

// shared CI runners are about 2x slower: the time limits there get a 3x margin; they still catch super-linear blow-ups
const SLOW = process.env.CI ? 3 : 1

const ALL = [...EDGE.map(([n, a, b]) => [n, a, b] as const), ...REALISTIC.map(([w, a, b], i) => [`realistic ${i + 1} ${w}`, a, b] as const)]
const diff = (a: string, b: string, render: (s: string) => string = plain) => wordDiffHtml(render(a), render(b))
/** the diff marks of an output element, as text */
const marks = (el: Element, sel: string) => textOf(el.querySelectorAll(sel))
/** the text a mark of `sel` holds in an inline element: all of it when a run's mark holds the element (#006), else the marks inside */
const marked = (el: Element, sel: string) => (el.closest(sel) ? textOf([el]) : marks(el, sel))
/** an inline element's text outside every mark (none when a run's mark holds the element) */
const outside = (el: Element) => (el.closest('ins,del') ? '' : textOutsideMarks(el))

describe('T-01 small edit, merged', () => {
  it('t01 one ins around the added words, nothing else marked', () => {
    const d = diff("The pet's name, as the owner calls it.", "The pet's name, as the owner calls it (max 40 chars).")
    expect(d.fallback).toBe(false)
    expect(d.html('inline')).toBe('<p>The pet&#39;s name, as the owner calls it<ins class="lb-wda"> (max 40 chars)</ins>.</p>')
    expect(d.html('inline')).not.toContain('<del')
  })
})

describe('T-02 each side keeps its own text', () => {
  for (const [mode, render] of [
    ['plain', plain],
    ['rich', rich],
  ] as const) {
    it(`t02 ${mode}: before/after text equal the inputs' text for all ${ALL.length} fixture pairs`, () => {
      expect(ALL).toHaveLength(56)
      let checked = 0
      for (const [name, a, b] of ALL) {
        const [ha, hb] = [render(a), render(b)]
        const d = wordDiffHtml(ha, hb)
        const [before, after, inline] = [d.html('before'), d.html('after'), d.html('inline')]
        const why = `${name} (${mode})`
        // each side's text is exactly its own, whitespace included
        expect(rawText(before), why).toBe(rawText(ha))
        expect(rawText(after), why).toBe(rawText(hb))
        expect(before, why).not.toMatch(/<ins class="lb-wda"/)
        expect(after, why).not.toMatch(/<del class="lb-wdr"/)
        if (ha === hb) {
          expect(inline, why).not.toMatch(/<(ins|del)/)
        } else if (!d.fallback) {
          // the merged text is the old text plus the added words, and the new text plus the removed words
          expect(squash(rawText(withoutIns(inline))), why).toBe(squash(rawText(ha)))
          expect(squash(rawText(withoutDel(inline))), why).toBe(squash(rawText(hb)))
          // a whitespace-only change is no change (t09); a changed word or a changed tag around a word is
          if (squash(rawText(ha)) !== squash(rawText(hb)) || squash(ha.replace(/<[^>]+>/g, '|')) !== squash(hb.replace(/<[^>]+>/g, '|'))) {
            expect(inline, why).toMatch(/<(ins|del) class="lb-wd[ar](?: lb-wdc)?"/)
          }
        }
        checked++
      }
      expect(checked).toBe(56)
    })
  }
})

describe('T-03 links', () => {
  const links = (el: Element) => [...el.querySelectorAll('a')]
  it('t03 external target changed, same text: old link removed, new link added, both links', () => {
    const d = diff(
      'See [the guide](https://a.example.com/g) for details on the topic.',
      'See [the guide](https://b.example.com/g) for details on the topic.',
    )
    expect(d.fallback).toBe(false)
    const a = links(dom(d.html('inline')))
    expect(a.map((x) => x.getAttribute('href'))).toEqual(['https://a.example.com/g', 'https://b.example.com/g'])
    expect(a.every((x) => x.hasAttribute('data-av-link'))).toBe(true)
    expect(a[0]!.querySelectorAll(INS)).toHaveLength(0)
    expect(outside(a[0]!)).toBe('')
    expect(marked(a[0]!, DEL)).toBe('the guide')
    expect(outside(a[1]!)).toBe('')
    expect(marked(a[1]!, INS)).toBe('the guide')
    // the sides keep one link each
    expect(links(dom(d.html('before')))).toHaveLength(1)
    expect(links(dom(d.html('after')))).toHaveLength(1)
  })
  it('t03 ref link: same text, data-entry differs (href is # on both): old removed, new added', () => {
    const r = (s: string) => rich(s)
    const d = diff(
      'Each order lists [the pet](#/components/schemas/Pet) it contains.',
      'Each order lists [the pet](#/components/schemas/Order) it contains.',
      r,
    )
    expect(d.fallback).toBe(false)
    const a = links(dom(d.html('inline')))
    expect(a.map((x) => x.getAttribute('data-entry'))).toEqual([PET.entry, ORDER.entry])
    expect(a.every((x) => x.getAttribute('href') === '#' && x.hasAttribute('data-av-link'))).toBe(true)
    expect(a[0]!.querySelectorAll(INS)).toHaveLength(0)
    expect(marked(a[0]!, DEL)).toBe('the pet')
    expect(a[1]!.querySelectorAll(DEL)).toHaveLength(0)
    expect(marked(a[1]!, INS)).toBe('the pet')
    expect(outside(a[0]!) + outside(a[1]!)).toBe('')
  })
  it('t03 link text changed, same target: one link, marks only on the changed words', () => {
    const d = diff(
      'See [the guide](https://a.example.com/g) for details on the topic.',
      'See [the manual](https://a.example.com/g) for details on the topic.',
    )
    const el = dom(d.html('inline'))
    expect(links(el)).toHaveLength(1)
    const a = links(el)[0]!
    expect(marks(a, DEL)).toBe('guide')
    expect(marks(a, INS)).toBe('manual')
    expect(textOutsideMarks(a)).toBe('the ')
    expect(el.querySelectorAll('ins,del')).toHaveLength(2)
  })
  it('t03 link added: the link words are added, the plain words removed', () => {
    const d = diff('See the guide for details on the topic.', 'See [the guide](https://a.example.com/g) for details on the topic.')
    const el = dom(d.html('inline'))
    const a = links(el)
    expect(a).toHaveLength(1)
    expect(outside(a[0]!)).toBe('')
    expect(marked(a[0]!, INS)).toBe('the guide')
    expect(marks(el, DEL)).toBe('the guide')
    expect(links(dom(d.html('before')))).toHaveLength(0)
  })
  it('t03 link removed: the link words are removed, the plain words added', () => {
    const d = diff('See [the guide](https://a.example.com/g) for details on the topic.', 'See the guide for details on the topic.')
    const el = dom(d.html('inline'))
    const a = links(el)
    expect(a).toHaveLength(1)
    expect(outside(a[0]!)).toBe('')
    expect(marked(a[0]!, DEL)).toBe('the guide')
    expect(marks(el, INS)).toBe('the guide')
    expect(links(dom(d.html('after')))).toHaveLength(0)
  })
  it('t03 autolink URL changed: old link removed, new link added', () => {
    const d = diff(
      'Docs at https://a.example.com/x here and in the other place.',
      'Docs at https://b.example.com/x here and in the other place.',
    )
    const a = links(dom(d.html('inline')))
    expect(a.map((x) => x.getAttribute('href'))).toEqual(['https://a.example.com/x', 'https://b.example.com/x'])
    expect(a[0]!.querySelectorAll(INS)).toHaveLength(0)
    expect(a[1]!.querySelectorAll(DEL)).toHaveLength(0)
    expect(outside(a[0]!) + outside(a[1]!)).toBe('')
  })
  it('t03 ticket id BLR-11 to BLR-12: each side keeps its own link and its own icon; the rest is plain', () => {
    const d = diff(
      'Fixed in BLR-11 and released with the next build of the service.',
      'Fixed in BLR-12 and released with the next build of the service.',
      rich,
    )
    expect(d.fallback).toBe(false)
    const inline = d.html('inline')
    const el = dom(inline)
    const a = links(el)
    expect(a.map((x) => x.getAttribute('href'))).toEqual(['https://yt.example.com/issue/BLR-11', 'https://yt.example.com/issue/BLR-12'])
    expect(a.every((x) => x.classList.contains('lb-rl') && x.hasAttribute('data-av-link'))).toBe(true)
    expect(marks(a[0]!, DEL)).toBe('BLR-11')
    expect(a[0]!.querySelectorAll(INS)).toHaveLength(0)
    expect(marks(a[1]!, INS)).toBe('BLR-12')
    expect(a[1]!.querySelectorAll(DEL)).toHaveLength(0)
    for (const x of a) {
      const icons = x.querySelectorAll('span.lb-ext')
      expect(icons).toHaveLength(1)
      expect(icons[0]!.outerHTML).toBe('<span class="lb-ext" aria-hidden="true"></span>')
      expect(x.lastChild).toBe(icons[0])
    }
    // nothing after the links is marked or inside a link
    expect(el.querySelectorAll('ins,del')).toHaveLength(2)
    expect(inline.endsWith(' and released with the next build of the service.</p>')).toBe(true)
    // each side: one link, one icon
    for (const side of ['before', 'after'] as const) {
      const s = dom(d.html(side))
      expect(s.querySelectorAll('a')).toHaveLength(1)
      expect(s.querySelectorAll('span.lb-ext')).toHaveLength(1)
    }
  })
})

describe('T-04 code spans are one unit; stable link targets are not marked', () => {
  it('t04 a changed identifier is one removed and one added code span', () => {
    const d = diff('Returns the `shop.v1.Order` object for the request.', 'Returns the `shop.v2.Order` object for the request.')
    expect(d.html('inline')).toContain(
      '<del class="lb-wdr lb-wdc"><code>shop.v1.Order</code></del> <ins class="lb-wda lb-wdc"><code>shop.v2.Order</code></ins>',
    )
    // each side keeps its own span; a replace's mark holds the whole code element (#006: one mark per run)
    expect(d.html('before')).toContain('<del class="lb-wdr lb-wdc"><code>shop.v1.Order</code></del>')
    expect(d.html('after')).toContain('<ins class="lb-wda lb-wdc"><code>shop.v2.Order</code></ins>')
    expect(d.html('before')).not.toContain('shop.v2.Order')
    expect(d.html('after')).not.toContain('shop.v1.Order')
  })
  it('t04 the same schema link (same data-entry) is not marked, even when its title differs', () => {
    const a = rich('Returns `Pet` always for the request and the reply.', { resolve: resolver(PET) })
    const b = rich('Returns `Pet` often for the request and the reply.', { resolve: resolver({ ...PET, title: 'Pet (renamed)' }) })
    expect(a).not.toBe(b.replace('often', 'always'))
    const d = wordDiffHtml(a, b)
    expect(d.fallback).toBe(false)
    const el = dom(d.html('inline'))
    const link = el.querySelector('a[data-entry]')!
    expect(link.getAttribute('data-entry')).toBe(PET.entry)
    expect(link.querySelectorAll('ins,del')).toHaveLength(0)
    expect(el.querySelectorAll('a[data-entry]')).toHaveLength(1)
    expect(marks(el, DEL)).toBe('always')
    expect(marks(el, INS)).toBe('often')
  })
})

describe('T-05 emphasis, strikethrough and paragraphs', () => {
  it('t05 bold added: the plain word is removed and the bold word added', () => {
    const el = dom(
      diff('This is important and must be read before the call.', 'This is **important** and must be read before the call.').html('inline'),
    )
    expect(marked(el.querySelector('strong')!, INS)).toBe('important')
    expect(marks(el, DEL)).toBe('important')
    expect(el.querySelector('strong')!.querySelectorAll(DEL)).toHaveLength(0)
  })
  it('t05 bold removed: the bold word is removed and the plain word added', () => {
    const el = dom(
      diff('This is **important** and must be read before the call.', 'This is important and must be read before the call.').html('inline'),
    )
    expect(marked(el.querySelector('strong')!, DEL)).toBe('important')
    expect(marks(el, INS)).toBe('important')
    expect(el.querySelector('strong')!.querySelectorAll(INS)).toHaveLength(0)
  })
  it('t05 italic inside a changed sentence keeps its em', () => {
    const el = dom(diff('The *quick* fox jumps over the lazy dog today.', 'The *slow* fox jumps over the lazy dog today.').html('inline'))
    const em = el.querySelectorAll('em')
    expect(em).toHaveLength(1)
    expect(marks(em[0]!, DEL)).toBe('quick')
    expect(marks(em[0]!, INS)).toBe('slow')
  })
  it('t05 author strikethrough stays <s>; only the changed word inside it is marked, never a mark in a mark', () => {
    const d = diff('Keep ~~old~~ text in the sentence for now.', 'Keep ~~older~~ text in the sentence for now.')
    expect(d.fallback).toBe(false)
    const inline = d.html('inline')
    const el = dom(inline)
    const s = el.querySelectorAll('s')
    expect(s).toHaveLength(1)
    expect(inline).toContain('<del class="lb-wdr lb-wdc">old</del>')
    expect(marks(s[0]!, DEL)).toBe('old')
    expect(marks(s[0]!, INS)).toBe('older')
    expect(el.querySelectorAll('del.lb-wdr')).toHaveLength(1)
    expect(el.querySelectorAll('ins ins, del del, ins del, del ins')).toHaveLength(0)
    expect(
      problems(inline, [plain('Keep ~~old~~ text in the sentence for now.'), plain('Keep ~~older~~ text in the sentence for now.')]),
    ).toEqual([])
  })
  it('t05 an author strikethrough removed shows as a removed <s> with one del inside', () => {
    const d = diff('Keep this ~~old~~ part of the sentence here.', 'Keep this part of the sentence here.')
    const el = dom(d.html('inline'))
    expect(el.querySelectorAll('s')).toHaveLength(1)
    expect(outside(el.querySelector('s')!)).toBe('')
    expect(marked(el.querySelector('s')!, DEL)).toBe('old')
    expect(el.querySelectorAll(INS)).toHaveLength(0)
    expect(dom(d.html('before')).querySelectorAll('s')).toHaveLength(1)
    expect(dom(d.html('after')).querySelectorAll('s')).toHaveLength(0)
  })
  it('t05 paragraph added: ins block in inline and after, absent from before', () => {
    const d = diff('First.', 'First.\n\nSecond paragraph.')
    expect(d.fallback).toBe(false)
    expect(d.html('inline')).toBe('<p>First.</p><p><ins class="lb-wda">Second paragraph.</ins></p>')
    expect(d.html('after')).toBe('<p>First.</p><p><ins class="lb-wda">Second paragraph.</ins></p>')
    expect(d.html('before')).toBe('<p>First.</p>')
  })
  it('t05 paragraph removed: del block in inline and before, absent from after', () => {
    const d = diff('First.\n\nSecond paragraph.', 'First.')
    expect(d.html('inline')).toBe('<p>First.</p><p><del class="lb-wdr">Second paragraph.</del></p>')
    expect(d.html('before')).toBe('<p>First.</p><p><del class="lb-wdr">Second paragraph.</del></p>')
    expect(d.html('after')).toBe('<p>First.</p>')
  })
  it('t05 heading text change stays a bold line with marks inside', () => {
    const el = dom(
      diff('## Pet name rules\n\nBody text stays the same here.', '## Pet title rules\n\nBody text stays the same here.').html('inline'),
    )
    const strong = el.querySelector('p > strong')!
    expect(marks(strong, DEL)).toBe('name')
    expect(marks(strong, INS)).toBe('title')
  })
})

describe('T-06 lists are diffed per block', () => {
  const lis = (el: Element) => [...el.querySelectorAll('li')]
  it('t06 item text changed: marks only inside that li', () => {
    const el = dom(diff('- one apple\n- two pears\n- three plums', '- one apple\n- two peaches\n- three plums').html('inline'))
    const items = lis(el)
    expect(items).toHaveLength(3)
    expect(items[0]!.querySelectorAll('ins,del')).toHaveLength(0)
    expect(items[2]!.querySelectorAll('ins,del')).toHaveLength(0)
    expect(marks(items[1]!, DEL)).toBe('pears')
    expect(marks(items[1]!, INS)).toBe('peaches')
  })
  it('t06 item added in the middle: a whole added li in place', () => {
    const d = diff('- one apple\n- three plums', '- one apple\n- two pears\n- three plums')
    for (const side of ['inline', 'after'] as const) {
      const items = lis(dom(d.html(side)))
      expect(items, side).toHaveLength(3)
      expect(textOutsideMarks(items[1]!), side).toBe('')
      expect(marks(items[1]!, INS), side).toBe('two pears')
    }
    const before = dom(d.html('before'))
    expect(lis(before)).toHaveLength(2)
    expect(before.querySelectorAll('ins')).toHaveLength(0)
  })
  it('t06 item removed: its own li with del, not merged into a neighbour', () => {
    const d = diff('- one apple\n- two pears\n- three plums', '- one apple\n- three plums')
    for (const side of ['inline', 'before'] as const) {
      const items = lis(dom(d.html(side)))
      expect(items, side).toHaveLength(3)
      expect(textOutsideMarks(items[1]!), side).toBe('')
      expect(marks(items[1]!, DEL), side).toBe('two pears')
      expect(items[0]!.querySelectorAll('ins,del'), side).toHaveLength(0)
      expect(items[2]!.querySelectorAll('ins,del'), side).toHaveLength(0)
    }
    const after = dom(d.html('after'))
    expect(lis(after)).toHaveLength(2)
    expect(after.querySelectorAll('del')).toHaveLength(0)
  })
  it('t06 nested list item changed: marks only inside the nested li', () => {
    const el = dom(
      diff('- a1 alpha\n  - b1 beta\n  - c1 gamma\n- d1 delta', '- a1 alpha\n  - b1 beta\n  - c1 omega\n- d1 delta').html('inline'),
    )
    expect(lis(el)).toHaveLength(4)
    const all = [...el.querySelectorAll('ins,del')]
    expect(all.length).toBeGreaterThan(0)
    for (const m of all) {
      let n: Element | null = m
      while (n && !(n.tagName === 'LI' && textOutsideMarks(n).includes('c1'))) n = n.parentElement
      expect(n, `mark ${m.textContent}`).not.toBeNull()
    }
    expect(marks(el, DEL)).toBe('gamma')
    expect(marks(el, INS)).toBe('omega')
  })
  it('t06 ul to ol: the whole removed list and the whole added list', () => {
    const d = diff('Intro text for the list below.\n\n- one\n- two', 'Intro text for the list below.\n\n1. one\n2. two')
    expect(d.fallback).toBe(false)
    const el = dom(d.html('inline'))
    const [ul, ol] = [el.querySelector('ul')!, el.querySelector('ol')!]
    expect(textOutsideMarks(ul)).toBe('')
    expect(ul.querySelectorAll(INS)).toHaveLength(0)
    expect(ul.querySelectorAll('del')).not.toHaveLength(0)
    expect(textOutsideMarks(ol)).toBe('')
    expect(ol.querySelectorAll(DEL)).toHaveLength(0)
    expect(dom(d.html('before')).querySelectorAll('ol')).toHaveLength(0)
    expect(dom(d.html('after')).querySelectorAll('ul')).toHaveLength(0)
  })
  it('t06 list to paragraph: the whole removed list and the whole added paragraph', () => {
    const d = diff('Intro text for the list below.\n\n- one\n- two', 'Intro text for the list below.\n\none two')
    expect(d.fallback).toBe(false)
    const el = dom(d.html('inline'))
    expect(textOutsideMarks(el.querySelector('ul')!)).toBe('')
    const ps = [...el.querySelectorAll('p')]
    expect(ps).toHaveLength(2)
    expect(textOutsideMarks(ps[1]!)).toBe('')
    expect(marks(ps[1]!, INS)).toBe('one two')
  })
})

describe('T-07 code blocks are diffed per block', () => {
  const pre = (html: string) => dom(html).querySelector('pre')!
  const fenced = (body: string) => `Example of the request body:\n\n\`\`\`\n${body}\n\`\`\``
  it('t07 one edited word: marks inside pre, each side keeps its layout exactly', () => {
    const d = diff(fenced('const a = 1\nconst b = 2'), fenced('const a = 1\nconst b = 3'))
    expect(d.fallback).toBe(false)
    expect(marks(pre(d.html('inline')), DEL)).toBe('2')
    expect(marks(pre(d.html('inline')), INS)).toBe('3')
    expect(pre(d.html('before')).textContent).toBe('const a = 1\nconst b = 2\n')
    expect(pre(d.html('after')).textContent).toBe('const a = 1\nconst b = 3\n')
  })
  it('t07 indentation changed: every space and newline of each side is preserved', () => {
    const d = diff(fenced('fn()\n  return x'), fenced('fn()\n    return x'))
    expect(pre(d.html('before')).textContent).toBe('fn()\n  return x\n')
    expect(pre(d.html('after')).textContent).toBe('fn()\n    return x\n')
  })
  it('t07 unrelated code: a whole removed pre and a whole added pre', () => {
    const d = diff(fenced('SELECT name FROM pets WHERE id = 1'), fenced('for (const x of list) console.log(x)'))
    expect(d.fallback).toBe(false)
    const pres = [...dom(d.html('inline')).querySelectorAll('pre')]
    expect(pres).toHaveLength(2)
    expect(textOutsideMarks(pres[0]!)).toBe('')
    expect(pres[0]!.querySelectorAll(INS)).toHaveLength(0)
    expect(textOutsideMarks(pres[1]!)).toBe('')
    expect(pres[1]!.querySelectorAll(DEL)).toHaveLength(0)
  })
})

describe('T-08 well-formed output (property)', () => {
  const edit = (md: string, rnd: () => number): string => {
    const words = md.split(' ')
    const at = Math.floor(rnd() * words.length)
    const w = words[at]!
    const plainWord = /^[A-Za-z]{3,}$/.test(w)
    switch (Math.floor(rnd() * 9)) {
      case 0:
        words[at] = 'swapped'
        break
      case 1:
        words.splice(at, 0, 'inserted', 'words')
        break
      case 2:
        words.splice(at, 1)
        break
      case 3:
        if (plainWord) words[at] = `[${w}](https://t.example.com/${Math.floor(rnd() * 3)})`
        break
      case 4:
        if (plainWord) words[at] = `\`${w}\``
        break
      case 5:
        if (plainWord) words[at] = `**${w}**`
        break
      case 6:
        if (plainWord) words[at] = `~~${w}~~`
        break
      case 7:
        words[at] = `${w}\n\n`
        break
      default:
        return md.replace('\n\n', ' ')
    }
    return words.join(' ')
  }

  it('t08 56 fixture pairs and 500 seeded edits give balanced, mark-clean, verbatim-icon output', () => {
    const rnd = seeded(2026)
    const bases = [...ALL.map(([, , b]) => b), ...RICH_BASES]
    const pairs: [string, string][] = ALL.map(([, a, b]) => [a, b])
    for (let i = 0; i < 500; i++) {
      const base = bases[Math.floor(rnd() * bases.length)]!
      pairs.push([base, edit(edit(base, rnd), rnd)])
    }
    for (const base of RICH_BASES) pairs.push([base, base.replace(/BLR-(\d+)/g, 'BLR-9$1')])
    let diffed = 0
    for (const [a, b] of pairs) {
      for (const render of [plain, rich]) {
        const [ha, hb] = [render(a), render(b)]
        const d = wordDiffHtml(ha, hb)
        if (d.fallback) continue
        diffed++
        const why = JSON.stringify([a, b])
        for (const side of ['inline', 'before', 'after'] as const) {
          expect(problems(d.html(side), [ha, hb]), `${side} ${why}`).toEqual([])
        }
        // the icons: each side shows exactly its own
        const icons = (h: string) => (h.match(/<span class="lb-ext"/g) ?? []).length
        expect(icons(d.html('before')), why).toBe(icons(ha))
        expect(icons(d.html('after')), why).toBe(icons(hb))
      }
    }
    // the property is only worth something when most pairs are really diffed
    expect(diffed).toBeGreaterThan(600)
    // the time is the checker's (a happy-dom parse per output, about 2 ms each), not the diff's (about 30 µs a pair)
  }, 60_000)
})

describe('T-09 similarity and threshold', () => {
  it('t09 the 18 edit pairs score >= 0.5 and stay diffed; the 6 rewrites score <= 0.15 and fall back', () => {
    expect(REALISTIC).toHaveLength(24)
    expect(REALISTIC.filter(([w]) => w === 'word')).toHaveLength(18)
    for (const [want, a, b] of REALISTIC) {
      const d = diff(a, b)
      if (want === 'word') {
        expect(d.similarity, a).toBeGreaterThanOrEqual(0.5)
        expect(d.fallback, a).toBe(false)
      } else {
        expect(d.similarity, a).toBeLessThanOrEqual(0.15)
        expect(d.fallback, a).toBe(true)
      }
    }
  })
  it('t09 the threshold is 0.3 and a one-word swap in a one-word text falls back', () => {
    expect(WORD_DIFF_THRESHOLD).toBe(0.3)
    expect(diff('pet', 'order').fallback).toBe(true)
  })
  it('t09 identical and whitespace-only changes have no marks and similarity 1', () => {
    for (const [a, b] of [
      ['Same text here.', 'Same text here.'],
      ['A  b\n\nc', 'A b\n\nc'],
    ] as const) {
      const d = diff(a, b)
      expect(d.similarity).toBe(1)
      expect(d.fallback).toBe(false)
      for (const side of ['inline', 'before', 'after'] as const) expect(d.html(side)).not.toMatch(/<(ins|del)/)
    }
  })
  it('t09 an empty text against a text does not throw and keeps the new text on the after side', () => {
    const d = wordDiffHtml(plain(''), plain('New text.'))
    expect(squash(rawText(d.html('after')))).toBe('Newtext.')
    expect(rawText(d.html('before')).trim()).toBe('')
  })
})

describe('T-11 pathological input is bounded', () => {
  const words = (rnd: () => number, n: number, alphabet: string) =>
    Array.from({ length: n }, () =>
      Array.from({ length: 3 + Math.floor(rnd() * 6) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join(''),
    ).join(' ')

  it('t11 two unrelated 50 KB texts fall back in under 50 ms', () => {
    const rnd = seeded(11)
    const a = plain(words(rnd, 8000, 'abcdefghijkl'))
    const b = plain(words(rnd, 8000, 'mnopqrstuvwxyz'))
    expect(a.length).toBeGreaterThan(40_000)
    // the fastest of 5 runs: a slow machine or a GC pause in one run is not the module being slow
    let ms = Infinity
    let fb = false
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now()
      fb = wordDiffHtml(a, b).fallback
      ms = Math.min(ms, performance.now() - t0)
    }
    expect(fb).toBe(true)
    expect(ms).toBeLessThan(50 * SLOW)
  })
  it('t11 a 20,000-item list with every 3rd item changed returns in under 200 ms, fallback or well formed', () => {
    const list = (f: (i: number) => string) => Array.from({ length: 20_000 }, (_, i) => `- ${f(i)}`).join('\n')
    const a = plain(list((i) => `item number ${i} stays`))
    const b = plain(list((i) => (i % 3 === 0 ? `item number ${i} changed` : `item number ${i} stays`)))
    // the fastest of 3 runs
    let ms = Infinity
    let d = wordDiffHtml(a, b)
    let out = ''
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      d = wordDiffHtml(a, b)
      out = d.fallback ? '' : d.html('inline')
      ms = Math.min(ms, performance.now() - t0)
    }
    expect(ms).toBeLessThan(200 * SLOW)
    if (!d.fallback) expect(problems(out, [a, b])).toEqual([])
  })
})

describe('T-13 entities and unicode', () => {
  it('t13 an entity never splits from its word and is emitted as written', () => {
    const d = diff(
      'Use List&lt;T&gt; here and Tom&copy; there for the sake of the test.',
      'Use List&lt;U&gt; here and Tim&copy; there for the sake of the test.',
    )
    const inline = d.html('inline')
    expect(inline).toContain('<del class="lb-wdr lb-wdc">List&lt;T&gt;</del> <ins class="lb-wda lb-wdc">List&lt;U&gt;</ins>')
    expect(inline).toContain('<del class="lb-wdr lb-wdc">Tom&copy;</del> <ins class="lb-wda lb-wdc">Tim&copy;</ins>')
    expect(inline).not.toContain('&amp;lt;')
    expect(inline).not.toMatch(/&[^;\s<]*<|<[^>]*&[^;\s<>]*>/)
  })
  it('t13 &amp; and &#39; in text pass through unchanged, no double escaping', () => {
    const d = diff('Tom &amp; Jerry, it&#39;s a fine day for a walk.', 'Tom &amp; Perry, it&#39;s a fine day for a walk.')
    const inline = d.html('inline')
    expect(inline).toContain('Tom &amp; ')
    expect(inline).toContain('it&#39;s')
    expect(inline).not.toContain('&amp;amp;')
    expect(inline).not.toContain('&amp;#39;')
    expect(marks(dom(inline), DEL)).toBe('Jerry')
  })
  it('t13 a code span with entities stays whole, its escaped text verbatim', () => {
    const [ha, hb] = [plain('Run `a &amp; b` for the full report of the day.'), plain('Run `a &amp; c` for the full report of the day.')]
    const inner = (h: string) => /<code>(.*?)<\/code>/.exec(h)![1]!
    const inline = wordDiffHtml(ha, hb).html('inline')
    expect(inline).toContain(`<del class="lb-wdr lb-wdc"><code>${inner(ha)}</code></del>`)
    expect(inline).toContain(`<ins class="lb-wda lb-wdc"><code>${inner(hb)}</code></ins>`)
  })
  it('t13 Cyrillic words are marked as words', () => {
    const d = diff('Возвращает список питомцев пользователя', 'Возвращает список заказов пользователя')
    expect(d.html('inline')).toBe(
      '<p>Возвращает список <del class="lb-wdr lb-wdc">питомцев</del> <ins class="lb-wda lb-wdc">заказов</ins> пользователя</p>',
    )
  })
  it('t13 a trailing punctuation change marks only the punctuation', () => {
    expect(diff('Returns the pet.', 'Returns the pet').html('inline')).toBe('<p>Returns the pet<del class="lb-wdr">.</del></p>')
    expect(diff('Returns the pet', 'Returns the pet.').html('inline')).toBe('<p>Returns the pet<ins class="lb-wda">.</ins></p>')
  })
})

describe('fixture sanity: real #001 output', () => {
  it('rich rendering of the ticket fixture has the contract shape the diff relies on', () => {
    const h = rich('Fixed in BLR-11 and [the pet](#/components/schemas/Pet).', RICH)
    expect(h).toContain('class="lb-rl"')
    expect(h).toContain('<span class="lb-ext" aria-hidden="true"></span></a>')
    expect(h).toContain('data-entry="pets.yaml:schemas/Pet"')
    // guard against the helper rendering something the diff would never see (this one passes before the module exists)
    expect(h).not.toContain('<ins')
  })
})
