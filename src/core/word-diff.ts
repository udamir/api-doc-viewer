/**
 * Word diff of two descriptions (api-viewer-next#004). Both inputs are description HTML as #001's renderer
 * (`renderMarkdown`, `RenderContext.md`) returns it: a closed tag set with every attribute value escaped, so the small
 * `<[^>]+>|[^<]+` tokenizer below is exact over it.
 *
 * The HTML is split into blocks (paragraphs, lists, list items, code blocks, tables, cells) and the leaf blocks into
 * atoms (words and punctuation runs that carry their inline context, whole code spans, opaque elements such as the
 * rule-link icon). jsdiff's `diffArrays` diffs the block arrays and the atom arrays; this module only pairs changed
 * blocks, measures how much the two texts share and writes the HTML back with `ins.lb-wda` / `del.lb-wdr` marks, in
 * three forms: merged (inline), and each side with its own marks (side by side).
 *
 * Pure: no DOM and no globals, so it runs on the page, in Node and for SSR. Text and tags are re-emitted exactly as
 * the input has them (no decoding, no re-encoding): the output holds the inputs' tags plus the two marks.
 */
import { diffArrays } from 'diff'

/** below this containment the description keeps the whole old / new display (D-05) */
export const WORD_DIFF_THRESHOLD = 0.3
/** the edit length past which jsdiff gives up: unrelated long texts cost a bounded time (D-14) */
export const WORD_DIFF_MAX_EDITS = 2000

export interface WordDiff {
  /** true: too little in common (or too large): draw today's whole old / new display */
  fallback: boolean
  /** containment over the whole description, 0..1 */
  similarity: number
  /** the description drawn: merged (inline), or one side with its own marks (side by side) */
  html(side: 'inline' | 'before' | 'after'): string
}

type Side = 'inline' | 'before' | 'after'
type Mark = 'ins' | 'del'

const TOKEN = /<[^>]+>|[^<]+/g
const TAG = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/
/** elements that hold blocks or are blocks; any other element is inline */
const BLOCKS = new Set([
  'p',
  'ul',
  'ol',
  'li',
  'pre',
  'blockquote',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'div',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'dl',
  'dt',
  'dd',
])
const VOID = new Set(['br', 'hr', 'img', 'wbr'])
/** inline elements that are context of the words inside them; any other inline element is one opaque atom */
const CONTEXT = new Set(['a', 'strong', 'em', 's', 'b', 'i'])
/** blocks paired by position when a change replaces as many of them as it adds: list items and table cells */
const POSITIONAL = new Set(['li', 'td', 'th'])
/** a mark's open tag; a replace (a removed part next to an added one) also `lb-wdc` (api-viewer-next#006) */
const markOpen = (m: Mark, rep: boolean): string =>
  m === 'ins'
    ? rep
      ? '<ins class="lb-wda lb-wdc">'
      : '<ins class="lb-wda">'
    : rep
      ? '<del class="lb-wdr lb-wdc">'
      : '<del class="lb-wdr">'
const ENTITY = '&#?[a-zA-Z0-9]+;'
/**
 * a word (character references stay inside it) or one punctuation character, with the whitespace after it: `chars).`
 * is `chars`, `)`, `.`, so text added before a full stop leaves the full stop unchanged
 */
const WORDS = new RegExp(`((?:[\\p{L}\\p{N}_]|${ENTITY})+|(?!${ENTITY})[^\\s\\p{L}\\p{N}_])(\\s*)`, 'gu')
/** inside a code block whitespace runs are atoms too, so each side keeps its layout */
const PRE_WORDS = new RegExp(`\\s+|(?:[\\p{L}\\p{N}_]|${ENTITY})+|(?!${ENTITY})[^\\s\\p{L}\\p{N}_]`, 'gu')

class Malformed extends Error {}

/** the characters a containment counts: text without tags and whitespace */
const charsOf = (html: string): number => html.replace(/<[^>]+>|\s+/g, '').length
const tagOf = (tok: string): { close: boolean; name: string } | undefined => {
  const m = TAG.exec(tok)
  return m ? { close: !!m[1], name: m[2]!.toLowerCase() } : undefined
}
const attr = (tag: string, name: string): string => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? ''
/** the index of the token that closes the element opened at `i` */
function closing(toks: string[], i: number): number {
  let depth = 0
  for (let j = i; j < toks.length; j++) {
    const t = tagOf(toks[j]!)
    if (!t || VOID.has(t.name)) continue
    depth += t.close ? -1 : 1
    if (depth === 0) return j
  }
  throw new Malformed()
}

// ---- blocks ----

interface Block {
  /** element name; '#text' for inline content between blocks */
  tag: string
  open: string
  close: string
  inner: string
  html: string
  chars: number
  kids?: Block[]
  atoms?: Atom[]
}

const textBlock = (html: string): Block => ({ tag: '#text', open: '', close: '', inner: html, html, chars: charsOf(html) })

/** the top-level blocks of HTML; inline content between them is one '#text' block */
function split(html: string): Block[] {
  const toks = html.match(TOKEN) ?? []
  const out: Block[] = []
  let text = ''
  let inline = 0
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    const t = tok[0] === '<' ? tagOf(tok) : undefined
    if (t && !inline && !t.close && BLOCKS.has(t.name)) {
      if (text) out.push(textBlock(text))
      text = ''
      if (VOID.has(t.name)) {
        out.push({ tag: t.name, open: tok, close: '', inner: '', html: tok, chars: 0 })
        continue
      }
      const j = closing(toks, i)
      const inner = toks.slice(i + 1, j).join('')
      out.push({ tag: t.name, open: tok, close: toks[j]!, inner, html: tok + inner + toks[j], chars: charsOf(inner) })
      i = j
      continue
    }
    if (t && !VOID.has(t.name)) {
      inline += t.close ? -1 : 1
      if (inline < 0) throw new Malformed()
    }
    text += tok
  }
  if (inline) throw new Malformed()
  if (text) out.push(textBlock(text))
  return out
}

/** a block's child blocks, or undefined for a leaf (inline content only) */
function kidsOf(b: Block): Block[] | undefined {
  if (b.tag === '#text' || b.tag === 'pre' || VOID.has(b.tag)) return undefined
  b.kids ??= split(b.inner)
  return b.kids.some((k) => k.tag !== '#text') ? b.kids : undefined
}

// ---- atoms ----

interface Ctx {
  /** what identifies it across the sides: the tag name, for a link its href and data-entry (D-10) */
  key: string
  /** the open tag as written */
  raw: string
  name: string
  /** a code span is its own element: never merged with a neighbouring one */
  uid: number
}
interface Atom {
  /** HTML written for it: escaped text, a code span's content, or an opaque element */
  text: string
  key: string
  ctx: Ctx[]
  /** text-free markup (the rule-link icon, `br`): written as is, never inside a mark */
  bare: boolean
  /** a whitespace run inside a code block */
  space: boolean
  /** the whitespace after it (outside code blocks) and the context depth that whitespace sits at */
  ws: string
  wsAt: number
  chars: number
}

let uids = 0
const ctxKey = (ctx: Ctx[]): string => ctx.map((c) => c.key).join('\u0001')

/** a leaf block's atoms (D-10) */
function atomsOf(b: Block): Atom[] {
  if (b.atoms) return b.atoms
  const pre = b.tag === 'pre'
  const toks = b.inner.match(TOKEN) ?? []
  const out: Atom[] = []
  const ctx: Ctx[] = []
  const push = (text: string, key: string, extra: Partial<Atom> & { ctx?: Ctx[] } = {}) =>
    out.push({
      text,
      key: ctxKey(ctx) + '\0' + key,
      ctx: ctx.slice(),
      bare: false,
      space: false,
      ws: '',
      wsAt: ctx.length,
      chars: charsOf(text),
      ...extra,
    })
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!
    if (tok[0] === '<') {
      const t = tagOf(tok)
      if (!t) throw new Malformed()
      if (t.close) {
        if (ctx.pop()?.name !== t.name) throw new Malformed()
        continue
      }
      if (VOID.has(t.name)) {
        push(tok, tok, { bare: true })
        continue
      }
      if (t.name === 'code' && !pre) {
        // a code span is one atom: a changed identifier is one removed and one added span (D-10)
        const j = closing(toks, i)
        const inner = toks.slice(i + 1, j).join('')
        const code: Ctx = { key: 'code', raw: tok, name: 'code', uid: ++uids }
        push(inner, 'code\0' + inner, { ctx: [...ctx, code], wsAt: ctx.length })
        i = j
        continue
      }
      if (CONTEXT.has(t.name) || t.name === 'code') {
        ctx.push({ key: t.name === 'a' ? `a ${attr(tok, 'href')} ${attr(tok, 'data-entry')}` : t.name, raw: tok, name: t.name, uid: 0 })
        continue
      }
      // the rule-link icon and any other element: one opaque atom, verbatim
      const j = closing(toks, i)
      const raw = toks.slice(i, j + 1).join('')
      push(raw, t.name === 'span' && /\sclass="lb-ext"/.test(tok) ? 'span.lb-ext' : raw, { bare: !charsOf(raw) })
      i = j
      continue
    }
    if (pre) {
      for (const m of tok.match(PRE_WORDS)!) push(m, m, { space: !m.trim() })
      continue
    }
    const lead = /^\s+/.exec(tok)
    const prev = out[out.length - 1]
    if (lead && prev && !prev.ws) {
      prev.ws = lead[0]
      prev.wsAt = ctx.length
    }
    for (const m of tok.matchAll(WORDS)) push(m[1]!, m[1]!, { ws: m[2]! })
  }
  return (b.atoms = out)
}

// ---- diff ----

type Part = [op: -1 | 0 | 1, count: number]
interface LeafDiff {
  leaf: true
  o: Atom[]
  n: Atom[]
  parts: Part[]
  common: number
}
/** `rep`: a block removed or added whole in a change run that also adds or removes blocks it was not paired with (a replace) */
type Op =
  | { op: 0; o: Block; n: Block }
  | { op: -1; o: Block; rep: boolean }
  | { op: 1; n: Block; rep: boolean }
  | { op: 2; o: Block; n: Block; d: Diff }
interface BlocksDiff {
  leaf: false
  ops: Op[]
  common: number
}
type Diff = LeafDiff | BlocksDiff

/**
 * jsdiff over two key arrays. Every item one side holds more often than the other is at least one edit, so when those
 * alone pass the guard jsdiff would return undefined after its full bounded search: return it at once.
 */
function partsOf(a: string[], b: string[]): Part[] | undefined {
  const count = new Map<string, number>()
  for (const k of a) count.set(k, (count.get(k) ?? 0) + 1)
  let edits = 0
  for (const k of b) {
    const c = count.get(k)
    if (c) count.set(k, c - 1)
    else edits++
  }
  for (const c of count.values()) edits += c
  if (edits > WORD_DIFF_MAX_EDITS) return undefined
  return diffArrays(a, b, { maxEditLength: WORD_DIFF_MAX_EDITS })?.map((c): Part => [c.added ? 1 : c.removed ? -1 : 0, c.count])
}

function diffAtoms(o: Atom[], n: Atom[]): LeafDiff | undefined {
  const parts = partsOf(
    o.map((a) => a.key),
    n.map((a) => a.key),
  )
  if (!parts) return undefined
  let common = 0
  let j = 0
  for (const [op, c] of parts) {
    if (op === 0) for (let k = 0; k < c; k++) common += n[j++]!.chars
    else if (op === 1) j += c
  }
  return { leaf: true, o, n, parts, common }
}

/** containment: shared characters over the shorter side's; two empty texts are equal */
const similarity = (common: number, o: number, n: number): number => (o && n ? common / Math.min(o, n) : o || n ? 0 : 1)

/** the diff inside two blocks; `bound`: none when their words alone already share too little to pair them */
function diffPair(o: Block, n: Block, bound = false): Diff | undefined {
  const ok = kidsOf(o)
  const nk = kidsOf(n)
  if (!ok && !nk) {
    const [oa, na] = [atomsOf(o), atomsOf(n)]
    // the atoms both blocks hold bound what a diff can find in common: skip the diff when even that is too little
    if (bound && similarity(shared(oa, na), o.chars, n.chars) < WORD_DIFF_THRESHOLD) return undefined
    return diffAtoms(oa, na)
  }
  return diffBlocks(ok ?? [textBlock(o.inner)], nk ?? [textBlock(n.inner)])
}

/** the characters of the atoms two blocks both hold, counted as a multiset: no diff finds more in common */
function shared(o: Atom[], n: Atom[]): number {
  const count = new Map<string, number>()
  for (const a of o) count.set(a.key, (count.get(a.key) ?? 0) + 1)
  let common = 0
  for (const a of n) {
    const c = count.get(a.key)
    if (!c) continue
    count.set(a.key, c - 1)
    common += a.chars
  }
  return common
}

/** pairs inside one change run: [removed index, added index, diff] (D-06) */
function pairRun(rem: Block[], add: Block[]): [number, number, Diff][] {
  const pairs: [number, number, Diff][] = []
  if (rem.length === add.length && rem.every((b, k) => POSITIONAL.has(b.tag) && add[k]!.tag === b.tag)) {
    // a list item or table cell replaced in place is the same item edited: keep the list and the row in shape
    rem.forEach((b, k) => {
      const d = diffPair(b, add[k]!)
      if (d) pairs.push([k, k, d])
    })
    return pairs
  }
  let last = -1
  for (let r = 0; r < rem.length; r++) {
    let tries = 0
    for (let a = last + 1; a < add.length && tries < 4; a++) {
      if (add[a]!.tag !== rem[r]!.tag) continue
      tries++
      const d = diffPair(rem[r]!, add[a]!, true)
      if (d && similarity(d.common, rem[r]!.chars, add[a]!.chars) >= WORD_DIFF_THRESHOLD) {
        pairs.push([r, a, d])
        last = a
        break
      }
    }
  }
  return pairs
}

function diffBlocks(o: Block[], n: Block[]): BlocksDiff | undefined {
  const parts = partsOf(
    o.map((b) => b.html),
    n.map((b) => b.html),
  )
  if (!parts) return undefined
  const ops: Op[] = []
  let common = 0
  let i = 0
  let j = 0
  for (let p = 0; p < parts.length; p++) {
    const [op, c] = parts[p]!
    if (op === 0) {
      for (let k = 0; k < c; k++, i++, j++) {
        ops.push({ op: 0, o: o[i]!, n: n[j]! })
        common += o[i]!.chars
      }
      continue
    }
    // one change run: the removed and added blocks up to the next equal part
    let rc = 0
    let ac = 0
    for (; p < parts.length && parts[p]![0] !== 0; p++) parts[p]![0] === -1 ? (rc += parts[p]![1]) : (ac += parts[p]![1])
    p--
    const rem = o.slice(i, i + rc)
    const add = n.slice(j, j + ac)
    let r = 0
    let a = 0
    const pairs = pairRun(rem, add)
    // blocks left unpaired on both sides of the run replace each other
    const rep = rem.length > pairs.length && add.length > pairs.length
    for (const [pr, pa, d] of pairs) {
      for (; r < pr; r++) ops.push({ op: -1, o: rem[r]!, rep })
      for (; a < pa; a++) ops.push({ op: 1, n: add[a]!, rep })
      ops.push({ op: 2, o: rem[r++]!, n: add[a++]!, d })
      common += d.common
    }
    for (; r < rem.length; r++) ops.push({ op: -1, o: rem[r]!, rep })
    for (; a < add.length; a++) ops.push({ op: 1, n: add[a]!, rep })
    i += rc
    j += ac
  }
  return { leaf: false, ops, common }
}

// ---- rendering ----

interface Item {
  a: Atom
  m: Mark | null
  /** a marked atom of a replace: its removed part sits next to an added part */
  rep: boolean
  /** whitespace written after it, at `wsAt` */
  ws: string
  wsAt: number
  /** whitespace written at the start of its mark */
  lead: string
  /** the side it comes from in a change (for whitespace atoms at a run's edges) */
  from: Mark | null
}

const sameCtx = (x: Ctx, y: Ctx) => x.key === y.key && x.uid === y.uid
const sameCtxKeys = (x: Ctx[], y: Ctx[]) => x.length === y.length && x.every((c, k) => c.key === y[k]!.key)
const closeTag = (c: Ctx) => `</${c.name}>`

/**
 * whether the context at `level` of item i's atom (an element that opens there) holds only atoms of one run: marked `m`
 * (a replace or not, as `rep`) and none of them text-free, so the run's mark can hold the whole element
 */
function wholly(items: Item[], i: number, level: number, m: Mark, rep: boolean): boolean {
  const c = items[i]!.a.ctx[level]!
  for (let j = i; j < items.length; j++) {
    const x = items[j]!
    if (x.a.ctx.length <= level || !sameCtx(x.a.ctx[level]!, c)) break
    if (x.m !== m || x.rep !== rep || x.a.bare) return false
  }
  return true
}

/**
 * writes items: opens and closes inline context and marks, and places whitespace lazily so it lands outside closing
 * tags. A run (adjacent atoms with one mark) is one mark (api-viewer-next#006): the whitespace between its atoms and an
 * inline context (a code span, a link, bold) it holds whole are inside it; a context opened before the run closes it.
 */
function write(items: Item[]): string {
  let s = ''
  const open: Ctx[] = []
  let mark: Mark | null = null
  let markRep = false
  /** how many contexts were open when the mark opened: the ones above it opened inside it */
  let markAt = 0
  let pend = ''
  let pendAt = 0
  const flush = () => {
    if (pend && pendAt === open.length) {
      s += pend
      pend = ''
    }
  }
  const closeMark = () => {
    if (!mark) return
    // the contexts opened inside the mark close inside it, with the whitespace pending in them
    while (open.length > markAt) {
      flush()
      s += closeTag(open.pop()!)
    }
    s += `</${mark}>`
    mark = null
  }
  const closeTo = (k: number) => {
    for (;;) {
      flush()
      if (open.length <= k) break
      s += closeTag(open.pop()!)
    }
    // whitespace that sat outside a context the next atom stays in has no place: dropped
    pend = ''
  }
  const common = (a: Atom) => {
    let k = 0
    while (k < open.length && k < a.ctx.length && sameCtx(open[k]!, a.ctx[k]!)) k++
    return k
  }
  const openCtx = (a: Atom, to: number) => {
    for (let k = open.length; k < to; k++) {
      s += a.ctx[k]!.raw
      open.push(a.ctx[k]!)
    }
  }
  for (let i = 0; i < items.length; i++) {
    const { a, m, rep, ws, wsAt, lead } = items[i]!
    let k = common(a)
    const goesOn =
      mark !== null && mark === m && markRep === rep && !a.bare && k >= markAt && (k === a.ctx.length || wholly(items, i, k, m, rep))
    if (goesOn) {
      // the run goes on: contexts down to the shared ones close inside the mark, the atom's own open inside it
      closeTo(k)
      openCtx(a, a.ctx.length)
      s += lead + a.text
    } else {
      closeMark()
      k = common(a)
      closeTo(k)
      if (m && !a.bare) {
        // contexts this run holds whole open inside its mark
        let at = k
        while (at < a.ctx.length && !wholly(items, i, at, m, rep)) at++
        openCtx(a, at)
        s += markOpen(m, rep) + lead
        mark = m
        markRep = rep
        markAt = open.length
        openCtx(a, a.ctx.length)
        s += a.text
      } else {
        openCtx(a, a.ctx.length)
        s += lead + a.text
      }
    }
    pend = ws
    pendAt = wsAt
  }
  closeMark()
  closeTo(0)
  return s
}

/**
 * a mark always holds text: a stretch of a marked run between text-free atoms (which are never marked) that holds
 * only whitespace atoms of a code block is written unmarked
 */
function trimRuns(items: Item[], inline: boolean): Item[] {
  for (let i = 0; i < items.length;) {
    const m = items[i]!.m
    let e = i
    while (e < items.length && items[e]!.m === m && !items[e]!.a.bare) e++
    if (m && e > i && items.slice(i, e).every((it) => it.a.space)) for (let x = i; x < e; x++) items[x]!.m = null
    i = Math.max(e, i + 1)
  }
  // inline: removed code-block whitespace (left unmarked above) followed by added text shows only the new side
  return inline ? items.filter((it, k) => it.m || it.from !== 'del' || items[k + 1]?.from !== 'ins') : items
}

function leafItems(d: LeafDiff, side: Side): Item[] {
  const items: Item[] = []
  const eq: [Atom, Atom][] = []
  // a part's atoms: whether it holds text (a whitespace run of a code block or a text-free atom alone is never marked)
  const texts: boolean[] = []
  for (let p = 0, oi = 0, ni = 0; p < d.parts.length; p++) {
    const [op, c] = d.parts[p]!
    const atoms = op === -1 ? d.o.slice(oi, oi + c) : op === 1 ? d.n.slice(ni, ni + c) : []
    texts.push(atoms.some((x) => !x.space && !x.bare))
    if (op !== 1) oi += c
    if (op !== -1) ni += c
  }
  let i = 0
  let j = 0
  d.parts.forEach(([op, c], p) => {
    // a removed part next to an added one (jsdiff writes them side by side), both with text, is a replace
    const near = (q: number) => d.parts[q] !== undefined && d.parts[q]![0] !== 0 && d.parts[q]![0] !== op && texts[q]!
    const rep = op !== 0 && texts[p]! && (near(p - 1) || near(p + 1))
    for (let k = 0; k < c; k++) {
      if (op === 0) {
        const [o, n] = [d.o[i++]!, d.n[j++]!]
        const a = side === 'before' ? o : n
        eq[items.length] = [o, n]
        items.push({ a, m: null, rep: false, ws: a.ws, wsAt: a.wsAt, lead: '', from: null })
      } else if (op === -1) {
        const o = d.o[i++]!
        if (side !== 'after') items.push({ a: o, m: 'del', rep, ws: o.ws, wsAt: o.wsAt, lead: '', from: 'del' })
      } else {
        const n = d.n[j++]!
        if (side !== 'before') items.push({ a: n, m: 'ins', rep, ws: n.ws, wsAt: n.wsAt, lead: '', from: 'ins' })
      }
    }
  })
  // the whitespace after an unchanged word that only the changed side has belongs to the change: it opens the mark
  items.forEach((it, k) => {
    const next = items[k + 1]
    const pair = eq[k]
    if (!pair || !next?.m || !sameCtxKeys(it.a.ctx, next.a.ctx)) return
    const [o, n] = pair
    const [mine, other] = next.m === 'ins' ? [n, o] : [o, n]
    if (mine.ws && !other.ws) {
      next.lead = mine.ws
      it.ws = ''
    }
  })
  if (side === 'inline' && !d.o.some((a) => a.space)) separate(items)
  return trimRuns(items, side === 'inline')
}

/**
 * one space between a removed run and the added run after it (D-17): the removed run's own whitespace where it can
 * stay outside the marks, else at the start of the added run; a plain space when the source has none there
 */
function separate(items: Item[]) {
  items.forEach((it, k) => {
    const next = items[k + 1]
    if (it.m !== 'del' || next?.m !== 'ins') return
    let at = 0
    while (at < it.a.ctx.length && at < next.a.ctx.length && sameCtx(it.a.ctx[at]!, next.a.ctx[at]!)) at++
    if (!it.ws) {
      it.ws = ' '
      it.wsAt = at
    } else if (it.wsAt < at) {
      next.lead = it.ws + next.lead
      it.ws = ''
    }
  })
}

function wholeItems(atoms: Atom[], m: Mark, rep: boolean): Item[] {
  return trimRuns(
    atoms.map((a) => ({ a, m, rep, ws: a.ws, wsAt: a.wsAt, lead: '', from: m })),
    false,
  )
}

/** a block shown whole as removed or added (`rep`: replaced by blocks of the other side): its own tags, its text in marks */
function whole(b: Block, m: Mark, rep: boolean): string {
  if (VOID.has(b.tag)) return b.html
  const kids = kidsOf(b)
  return b.open + (kids ? kids.map((k) => whole(k, m, rep)).join('') : write(wholeItems(atomsOf(b), m, rep))) + b.close
}

function renderDiff(d: Diff, side: Side): string {
  if (d.leaf) return write(leafItems(d, side))
  let s = ''
  for (const op of d.ops) {
    if (op.op === 0) s += side === 'before' ? op.o.html : op.n.html
    else if (op.op === -1) s += side === 'after' ? '' : whole(op.o, 'del', op.rep)
    else if (op.op === 1) s += side === 'before' ? '' : whole(op.n, 'ins', op.rep)
    else {
      const b = side === 'before' ? op.o : op.n
      s += b.open + renderDiff(op.d, side) + b.close
    }
  }
  return s
}

/** both arguments are description HTML as #001's renderer returns it */
export function wordDiffHtml(before: string, after: string): WordDiff {
  let ob: Block[] | undefined
  let nb: Block[] | undefined
  let d: BlocksDiff | undefined
  let sim = 0
  try {
    ob = split(before)
    nb = split(after)
    d = diffBlocks(ob, nb)
    if (d) sim = similarity(d.common, charsOf(before), charsOf(after))
  } catch {
    d = undefined
  }
  const fallback = !d || sim < WORD_DIFF_THRESHOLD
  const cache: Partial<Record<Side, string>> = {}
  const draw = (side: Side): string => {
    if (side === 'before') return fallback ? before : renderDiff(d!, side)
    if (side === 'after') return fallback ? after : renderDiff(d!, side)
    if (!fallback) return renderDiff(d!, side)
    // today's display as one text: the whole old text removed, the whole new text added
    return ob && nb ? ob.map((b) => whole(b, 'del', true)).join('') + nb.map((b) => whole(b, 'ins', true)).join('') : before + after
  }
  return {
    fallback,
    similarity: sim,
    html(side) {
      if (cache[side] === undefined) {
        try {
          cache[side] = draw(side)
        } catch {
          cache[side] = side === 'before' ? before : side === 'after' ? after : before + after
        }
      }
      return cache[side]
    },
  }
}
