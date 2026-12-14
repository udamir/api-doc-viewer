/**
 * Line components (docs/architecture/05 §5.4): one renderer for every format. Each component is a function from view
 * data to HTML; behaviour is one delegated listener on the root (see view.ts).
 */
import type { Cell, Change, ExampleTabsModel, Frame, TitleAction, LineView, SwitchModel, SwitchOption, ViewMode, ViewToken } from './model'
import { type ExView, formatHtml, formatsOf, prettyBody } from './example-view'
import { glyphOf, hintOf } from './passes'
import type { ViewerStyle } from './style'
import { renderMarkdown } from '../core/md-render'
import type { WordDiff } from '../core/word-diff'

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export interface RenderContext {
  view: ViewMode
  style: ViewerStyle
  /** Show more / Show less state, per line key (shared by both sides) */
  more: ReadonlySet<string>
  /** how an example's JSON value shows (JSON or YAML) and whether its JSON | YAML toggle shows */
  exFormat?: { format: 'json' | 'yaml'; toggle: boolean }
  /** renders a description's Markdown (the shell's cached renderer; default `renderMarkdown`) */
  md?: (markdown: string) => string
  /**
   * the word diff of a replaced description (the view's cached differ, over both sides' rendered HTML): present when
   * the view's `disableWordDiff` option is off and the view is a comparison
   */
  words?: (before: string, after: string) => WordDiff
}

/** a description drawn from a word diff instead of its own text (side by side: each side's own marks) */
interface WordDrawn {
  html: string
  /** clamped: either side's text is long or has a line break */
  long: boolean
}

/** the word diff of two description texts, or undefined when it falls back (or fails: today's display) */
function wordsOf(ctx: RenderContext, before: string, after: string): WordDiff | undefined {
  if (!ctx.words) return undefined
  const md = ctx.md ?? renderMarkdown
  try {
    const d = ctx.words(md(before), md(after))
    return d.fallback ? undefined : d
  } catch {
    return undefined
  }
}
const isLong = (text: string) => text.length > LONG_TEXT || text.includes('\n')

/**
 * a token's change classes: `lb-ins` added, `lb-del` removed; a replaced value's new and old side also `lb-now` /
 * `lb-was` (api-viewer-next#006: the change marks' colours, amber by default, or added / removed with 'added-removed')
 */
const markClass = (t: { mark?: 'add' | 'remove'; replaced?: boolean }): string =>
  !t.mark ? '' : t.mark === 'add' ? (t.replaced ? ' lb-ins lb-now' : ' lb-ins') : t.replaced ? ' lb-del lb-was' : ' lb-del'

const SEV_CLASS: Record<string, string> = {
  breaking: 'lb-sev-b',
  risky: 'lb-sev-r',
  'non-breaking': 'lb-sev-n',
  deprecated: 'lb-sev-d',
  annotation: 'lb-sev-a',
  unclassified: 'lb-sev-u',
}
const LONG_TEXT = 150
const LONG_CODE = 80

// ---- tokens --------------------------------------------------------------------------------------------------------
const TOKEN_CLASS: Record<string, string> = {
  name: 'lb-tk-n',
  deprecatedName: 'lb-tk-n lb-tk-dep',
  type: 'lb-tk-t',
  label: 'lb-tk-l',
  note: 'lb-tk-o',
  text: 'lb-tk-x',
  description: 'lb-tk-q',
  detailLabel: 'lb-tk-h',
  code: 'lb-tk-c',
  chip: 'lb-tk-e',
  choice: 'lb-tk-v',
  choiceOn: 'lb-tk-v lb-tk-on',
  pill: 'lb-tk-p',
  info: 'lb-tk-p lb-tk-info',
  deprecated: 'lb-tk-p lb-tk-warn',
  required: 'lb-tk-p lb-tk-req',
  error: 'lb-tk-err',
  warning: 'lb-tk-wrn',
  errorCount: 'lb-tk-err lb-tk-pcount',
  warningCount: 'lb-tk-wrn lb-tk-pcount',
  argument: 'lb-tk-arg',
  caption: 'lb-tk-cap',
  star: 'lb-tk-star',
  requiredText: 'lb-tk-reqi',
  heading: 'lb-tk-rh',
  responseName: 'lb-tk-rn',
  method: 'lb-tk-m',
  status: 'lb-tk-s',
  badge: 'lb-tk-e',
}
/** details whose values are values (a default, an example): drawn like allowed values, not like code */
const VALUE_LABELS = new Set(['Default', 'Always', 'Example', 'Examples', 'Item example', 'Allowed'])
/** details whose values are examples (a field's, a parameter's): a long or multi-line value is collapsed like a body's */
const EXAMPLE_LABELS = new Set(['Example', 'Examples', 'Item example'])
const RIGHT_KINDS = new Set(['pill', 'info', 'deprecated', 'requiredText', 'errorCount', 'warningCount', 'actions'])

/** the built-in icons of a host's buttons (14 px, the text colour) */
const ACTION_ICON: Record<NonNullable<TitleAction['icon']>, string> = {
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
}

/** a host's buttons on an entry's title line: icons with their label as the accessible name */
export const ActionsHtml = (actions: readonly TitleAction[], cls = 'lb-acts'): string =>
  `<span class="${cls}" role="group" aria-label="Actions">${actions
    .map(
      (a) =>
        `<button type="button" class="lb-act" data-act="action" data-id="${esc(a.id)}" aria-label="${esc(a.label)}" title="${esc(a.label)}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ACTION_ICON[a.icon ?? 'more'] ?? ACTION_ICON.more}</svg></button>`,
    )
    .join('')}</span>`

/** a method's class suffix: a known word (get, post, link, ...) or `other`; never raw document text (3.2 additionalOperations keys are arbitrary) */
export const methodClass = (m: unknown): string => {
  const s = String(m ?? '').toLowerCase()
  return /^[a-z]{1,20}$/.test(s) ? s : 'other'
}
/** a number for a style or aria attribute: never text from a document */
const num = (n: unknown) => (Number.isFinite(Number(n)) ? Number(n) : 0)

/** Token: one word or value of a line */
export function Token(
  t: ViewToken,
  lineKey: string,
  i: number,
  ctx: RenderContext,
  parent: boolean,
  /** a value of an Example detail (a parameter's or a schema's example) */
  example = false,
  /** a value of a value detail (Default, Allowed, Example): a long one wraps at its <wbr> points */
  value = false,
  /** a replaced description drawn from its word diff */
  wd?: WordDrawn,
): string {
  if (t.kind === 'switch') return Switch(t.switch, ctx)
  if (t.kind === 'exampleTabs') return ExampleTabs(t.tabs)
  // alternative types: fixed segments, nothing to select
  if (t.kind === 'types' && t.parts.length === 1)
    return `<span class="lb-tk-t${ctx.view !== 'docs' ? markClass(t.parts[0]!) : ''}">${esc(t.parts[0]!.text)}</span>`
  if (t.kind === 'types')
    return `<span class="lb-tk-t">one of</span><span class="lb-tk-sw lb-swseg lb-tk-tys">${t.parts.map((p) => `<span class="lb-swi lb-fx${ctx.view !== 'docs' && p.mark ? (p.mark === 'add' ? ' lb-add' : ' lb-rem') : ''}"><span class="lb-label">${esc(p.text)}</span>${ctx.view !== 'docs' && p.mark ? `<span class="lb-mk ${p.mark === 'add' ? 'lb-mk-add' : 'lb-mk-rem'}">${p.mark === 'add' ? '+' : '−'}</span>` : ''}</span>`).join('')}</span>`
  if (t.kind === 'break') return '<span class="lb-brk" aria-hidden="true"></span>'
  if (t.kind === 'actions') return ActionsHtml(t.actions)
  let c = TOKEN_CLASS[t.kind] ?? 'lb-tk-x'
  if (t.kind === 'method') c += ' lb-tk-m-' + methodClass(t.text)
  if (t.kind === 'status') c += ' lb-tk-s' + (/^[2-5]/.test(t.text) ? t.text[0] : 'd')
  if (t.kind === 'name' && parent) c += ' lb-tk-par'
  // a cycle's badge: as large as required / optional, in the accent colour
  if (t.kind === 'pill' && t.text === 'recursive') c += ' lb-tk-rec'
  // a position (#1 in a tuple, a Protobuf field number) leads the line: it reads as part of the field's name
  if (t.kind === 'note' && i === 0 && /^#\d+$/.test(String(t.text))) c += ' lb-tk-pos'
  if (ctx.view !== 'docs') c += markClass(t)
  const text = String(t.text)
  // one open state per line for its old and new values (one Show more in the inline view)
  if (t.kind === 'description') return wd ? WordDiffDescription(wd, lineKey + ':q', ctx) : Markdown(c, text, lineKey + ':q', ctx)
  // a parameter's or a schema's example: pretty, JSON indented and coloured (or as YAML, by the same JSON | YAML rule
  // and rows as the examples' own places), a long or multi-line text whole
  if (t.kind === 'code' && example) {
    const json = prettyJson(text, true)
    if (json || text.includes('\n') || text.length > LONG_CODE) {
      const f = ctx.exFormat ?? { format: 'json', toggle: true }
      const xv = json ? detailExView(lineKey + ':j', text) : undefined
      return ExampleValue({
        cls: c,
        text,
        pretty: json,
        ...(xv && f.format === 'yaml' && formatsOf(xv) ? { yaml: prettyBody(text, 'yaml') } : {}),
        ...(xv ? { fmt: formatHtml(xv, f.format, f.toggle) } : {}),
      })
    }
  }
  // a JSON object or list (a default): one line, Show pretty indents it
  const json = t.kind === 'code' ? prettyJson(text) : undefined
  if (json) {
    // one line until the reader asks for it indented
    const key = lineKey + ':j'
    const open = ctx.more.has(key)
    return `<span class="lb-clamp lb-jc${open ? ' lb-open' : ''}" role="button" tabindex="0" aria-expanded="${open}" data-act="more" data-key="${esc(key)}">${open ? `<span class="${c} lb-tk-json">${esc(json)}</span>` : `<span class="${c} lb-tk-json1">${esc(text.trim())}</span>`}<span class="lb-more">${open ? 'Show less' : 'Show pretty'}</span></span>`
  }
  if (t.kind === 'code' && text.length > LONG_CODE) return Clamp(c + ' lb-cx', text, lineKey + ':c', ctx)
  return `<span class="${c}">${t.kind === 'chip' || t.kind === 'badge' || (t.kind === 'code' && value) ? breakable(text) : esc(text)}</span>`
}

/** a value longer than a short word: escaped, with break points (<wbr>) after `_ . / - :` and between camelCase words */
const WRAP_AT = /(?<=[_./:-])(?=[^_./:-])|(?<=[a-z0-9])(?=[A-Z])/
export function breakable(text: string): string {
  if (text.length <= 16) return esc(text)
  return text.split(WRAP_AT).map(esc).join('<wbr>')
}

/** a JSON object or list longer than a short value, indented (undefined when the text is not one) */
export function prettyJson(text: string, any = false): string | undefined {
  const s = text.trim()
  // a short value stays on its line, except an example's (every object or list of an example is indented)
  if ((!any && s.length <= 40) || !/^[[{]/.test(s) || s === '{}' || s === '[]') return undefined
  try {
    return JSON.stringify(JSON.parse(s), null, 2)
  } catch {
    return undefined
  }
}

// ---- example values ------------------------------------------------------------------------------------------------
/** a short, id-safe hash of a key (FNV-1a) */
export function hashKey(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return (h >>> 0).toString(36)
}

const JSON_TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g

/** indented JSON as HTML, coloured: keys, strings, numbers, true / false / null (`lb-j-k`, `lb-j-s`, `lb-j-n`, `lb-j-l`) */
export function jsonHtml(pretty: string): string {
  let out = ''
  let at = 0
  JSON_TOKEN.lastIndex = 0
  for (let m = JSON_TOKEN.exec(pretty); m; m = JSON_TOKEN.exec(pretty)) {
    out += esc(pretty.slice(at, m.index))
    if (m[1] !== undefined)
      out += m[2] !== undefined ? `<span class="lb-j-k">${esc(m[1])}</span>${esc(m[2])}` : `<span class="lb-j-s">${esc(m[1])}</span>`
    else if (m[3] !== undefined) out += `<span class="lb-j-n">${esc(m[3])}</span>`
    else out += `<span class="lb-j-l">${esc(m[4])}</span>`
    at = m.index + m[0].length
  }
  return out + esc(pretty.slice(at))
}

interface ExampleValueProps {
  /** the value's token classes */
  cls: string
  /** the value as written */
  text: string
  /** the value indented, when it is JSON (else the text as written, on as many lines as it has) */
  pretty?: string
  /** the value as YAML rows (the example renderer's), drawn instead of the indented JSON */
  yaml?: string
  /** the JSON | YAML toggle, above the value */
  fmt?: string
}

/** a detail's example value as the example renderer reads it (its JSON | YAML rule) */
const detailExView = (key: string, text: string): ExView => ({
  id: key,
  where: '',
  status: 'unchanged',
  parts: [{ label: '', before: text, after: text }],
})

/**
 * A parameter's or a schema's example value, whole (no one-line state): JSON indented and coloured (or YAML rows) or
 * the text as written, scrolled inside a box past a screen's height; the JSON | YAML toggle (when there is one) above it.
 */
function ExampleValue(x: ExampleValueProps): string {
  const body = x.yaml
    ? `<span class="${x.cls} lb-tk-json lb-jx-v lb-jx-y">${x.yaml}</span>`
    : `<span class="${x.cls} lb-tk-json lb-jx-v">${x.pretty ? jsonHtml(x.pretty) : esc(x.text)}</span>`
  const head = x.fmt ? `<span class="lb-jhd">${x.fmt}</span>` : ''
  return `<span class="lb-jc lb-jx${x.pretty ? '' : ' lb-jx-txt'}">${head}${body}</span>`
}

/** Description: markdown, clamped to three lines with Show more / Show less when it is longer */
function Markdown(cls: string, text: string, key: string, ctx: RenderContext): string {
  return MdClamp(`${cls} lb-md`, (ctx.md ?? renderMarkdown)(text), isLong(text), key, ctx)
}

/**
 * A replaced description drawn from its word diff (merged inline, each side's own marks side by side): no whole-block
 * colour (the marks carry the change), the same clamp and one Show more state per line as a description
 */
function WordDiffDescription(wd: WordDrawn, key: string, ctx: RenderContext): string {
  return MdClamp('lb-tk-q lb-md lb-wd', wd.html, wd.long, key, ctx)
}

function MdClamp(cls: string, md: string, long: boolean, key: string, ctx: RenderContext): string {
  const html = `<div class="${cls}">${md}</div>`
  if (!long) return html
  const open = ctx.more.has(key)
  const label = open ? 'Show less' : 'Show more'
  // links inside (design.md D-15): a button may not hold links, so the toggle is Show more; the text still toggles
  // on a click outside its links
  if (HAS_LINK.test(md))
    return `<span class="lb-clamp lb-mdc lb-lk${open ? ' lb-open' : ''}" data-act="more" data-key="${esc(key)}">${html}<span class="lb-more" role="button" tabindex="0" aria-expanded="${open}" data-act="more" data-key="${esc(key)}">${label}</span></span>`
  return `<span class="lb-clamp lb-mdc${open ? ' lb-open' : ''}" role="button" tabindex="0" aria-expanded="${open}" data-act="more" data-key="${esc(key)}">${html}<span class="lb-more">${label}</span></span>`
}
/** a rendered description with a link (its text is escaped, so `<a` is always markup) */
const HAS_LINK = /<a [^>]*data-av-link/

/** Description / long code: clamped text with Show more / Show less, one state per line for both sides */
function Clamp(cls: string, text: string, key: string, ctx: RenderContext): string {
  const open = ctx.more.has(key)
  return `<span class="lb-clamp${open ? ' lb-open' : ''}" role="button" tabindex="0" aria-expanded="${open}" data-act="more" data-key="${esc(key)}"><span class="${cls}">${esc(text)}</span><span class="lb-more">${open ? 'Show less' : 'Show more'}</span></span>`
}

// ---- switch ----------------------------------------------------------------------------------------------------------
const optMark = (o: SwitchOption, docs: boolean) =>
  docs ? '' : o.action === 'add' ? '+' : o.action === 'remove' ? '−' : o.changes ? '● ' + o.changes : ''
const optMarkClass = (o: SwitchOption) =>
  'lb-mk ' + (o.action === 'add' ? 'lb-mk-add' : o.action === 'remove' ? 'lb-mk-rem' : SEV_CLASS[o.severity ?? 'unclassified'])
const optClass = (o: SwitchOption, docs: boolean) =>
  (o.selected ? ' lb-on' : '') + (docs ? '' : o.action === 'add' ? ' lb-add' : o.action === 'remove' ? ' lb-rem' : '')

/** the list of a switch: grouped by change in changes views */
function OptionList(sw: SwitchModel, docs: boolean): string {
  const opt = (o: SwitchOption) =>
    `<div role="option" tabindex="-1" class="lb-swo${optClass(o, docs)}" aria-selected="${!!o.selected}" data-i="${num(o.index)}" data-act="pick" data-key="${esc(sw.key)}"><span class="lb-ck">${o.selected ? '✓' : ''}</span><span class="lb-label">${esc(o.full)}</span><span class="${optMarkClass(o)}">${esc(optMark(o, docs))}</span></div>`
  if (docs) return sw.options.map(opt).join('')
  const groups: [string, SwitchOption[]][] = [
    ['Changed', sw.options.filter((o) => o.action === 'same' && o.changes > 0)],
    ['Added', sw.options.filter((o) => o.action === 'add')],
    ['Removed', sw.options.filter((o) => o.action === 'remove')],
    ['No changes', sw.options.filter((o) => o.action === 'same' && !o.changes)],
  ]
  return groups
    .filter(([, l]) => l.length)
    .map(([t, l]) => `<div class="lb-swg">${t}</div>` + l.map(opt).join(''))
    .join('')
}

/** Switch: segments (with "+N more", fitted after render) or a dropdown */
function Switch(sw: SwitchModel, ctx: RenderContext): string {
  if (!sw.options.length) return ''
  const docs = ctx.view === 'docs'
  const list = `<div class="lb-swpop" role="listbox" hidden>${OptionList(sw, docs)}</div>`
  if (ctx.style.options === 'dropdown') {
    const cur = sw.options.find((o) => o.selected) ?? sw.options[0]!
    const others = sw.options.filter((o) => o !== cur && !docs && (o.action !== 'same' || o.changes > 0))
    const worst = others.some((o) => o.action === 'remove')
      ? 'lb-sev-b'
      : (others.map((o) => SEV_CLASS[o.severity ?? 'unclassified']!).sort((a, b) => 'brdnau'.indexOf(a[7]!) - 'brdnau'.indexOf(b[7]!))[0] ??
        '')
    return `<span class="lb-tk-sw lb-swdd"><span class="lb-swdd-b${optClass(cur, docs).replace(' lb-on', '')}" role="button" tabindex="0" aria-haspopup="listbox" aria-expanded="false" data-act="pop"><span class="lb-label">${esc(cur.label)}</span><span class="${optMarkClass(cur)}">${esc(optMark(cur, docs))}</span><span class="lb-swn">${sw.options.length > 1 ? sw.options.length - 1 + ' more' : ''}</span>${others.length ? `<span class="lb-mk ${worst}">● ${others.length}</span>` : ''}<span class="lb-cv" aria-hidden="true"></span></span>${list}</span>`
  }
  const seg = (o: SwitchOption) =>
    o.fixed
      ? `<span class="lb-swi lb-fx${optClass(o, docs).replace(' lb-on', '')}" title="${esc(o.full)}"><span class="lb-label">${esc(o.label)}</span><span class="${optMarkClass(o)}">${esc(optMark(o, docs))}</span></span>`
      : `<span role="tab" class="lb-swi${optClass(o, docs)}" aria-selected="${!!o.selected}" title="${esc(o.full)}" data-i="${num(o.index)}" data-act="pick" data-key="${esc(sw.key)}"><span class="lb-label">${esc(o.label)}</span><span class="${optMarkClass(o)}">${esc(optMark(o, docs))}</span></span>`
  return `<span class="lb-tk-sw lb-swseg" role="tablist">${sw.options.map(seg).join('')}<span class="lb-swmore" role="tab" aria-selected="false" tabindex="0" aria-haspopup="listbox" aria-expanded="false" data-act="pop" hidden><span class="lb-label"></span><span class="lb-mk"></span></span>${list}</span>`
}

/**
 * A section's Schema | Example tabs (examples 'tab'): ARIA tabs on its Body / Payload line (roving tabindex; the view
 * moves between them with ← / → / Home / End); the Example tab controls the panel in place of the section's lines and
 * carries a dot in the colour of its examples' change (a comparison; no count: its tooltip and label say it in words).
 */
function ExampleTabs(t: ExampleTabsModel): string {
  const dotTitle = t.dotTitle ?? 'Example changed'
  const tab = (v: 'schema' | 'example', label: string) =>
    `<button type="button" role="tab" class="lb-xtab" id="${esc(t.id)}-${v[0]}" aria-selected="${t.on === v}" tabindex="${t.on === v ? 0 : -1}"${v === 'example' && t.on === 'example' ? ` aria-controls="${esc(t.id)}-p"` : ''} data-act="ex-tab" data-key="${esc(t.kind)}" data-tab="${v}"${v === 'example' && t.dot ? ` title="${esc(dotTitle)}"` : ''}>${label}${v === 'example' && t.dot ? `<span class="lb-xdot lb-xdot-${t.dot}" role="img" aria-label="${esc(dotTitle)}"></span>` : ''}</button>`
  return `<span class="lb-xtabs" role="tablist" aria-label="${esc(t.label)}: schema or example">${tab('schema', 'Schema')}${tab('example', 'Example')}</span>`
}

// ---- cells and lines ------------------------------------------------------------------------------------------------
/** BlockFrame: one frame (or gutter line) of an open block */
const BlockFrame = (f: Frame) =>
  `<span class="lb-nbx lb-lv${(f.level % 4) + 1}${f.first ? ' lb-f' : ''}${f.last ? ' lb-l' : ''}${f.deep ? ' lb-nd' : ''}${f.elbow ? ' lb-e' : ''}${f.end ? ' lb-en' : ''}${f.after ? ' lb-af' : ''}" style="left: ${num(f.left)}px"></span>`

/** Chevron: open / closed / spacer; bars have none */
const Chevron = (state: Cell['chevron']) =>
  state === 'none'
    ? ''
    : `<span class="lb-nbc${state === 'open' ? ' lb-open' : state === 'space' ? ' lb-space' : ''}" aria-hidden="true"></span>`

/** a cell's content: its tokens, a detail line's values hung after its label, a field's optional word */
function cellBody(toks: ViewToken[], line: LineView, ctx: RenderContext, wds?: Map<ViewToken, WordDrawn>): string {
  let body: string
  const firstRight = toks.findIndex((t) => RIGHT_KINDS.has(t.kind))
  // a field's line to its required / optional word, drawn on hover (CSS)
  const lead = line.role === 'field' ? '<span class="lb-lead" aria-hidden="true"></span>' : ''
  const example = line.role === 'detail' && toks[0]?.kind === 'detailLabel' && EXAMPLE_LABELS.has(String(toks[0].text))
  const value = line.role === 'detail' && toks[0]?.kind === 'detailLabel' && VALUE_LABELS.has(String(toks[0].text))
  const tok = (t: ViewToken, i: number) => {
    const html = Token(t, line.key, i, ctx, line.parent, example, value, wds?.get(t))
    return i === firstRight ? lead + html.replace('class="', 'class="lb-tk-right ') : html
  }
  /**
   * tokens from `from` on; inline changes stack a replaced description: the old one above the new one, each the
   * line's whole width with its own Show more (the old one's state apart from the new one's)
   */
  const run = (from: number) => {
    let out = ''
    for (let i = from; i < toks.length; i++) {
      const t = toks[i]!
      const n = toks[i + 1]
      if (ctx.view === 'inline' && t.kind === 'description' && n?.kind === 'description' && t.mark && n.mark && t.mark !== n.mark) {
        const [o, ni] = t.mark === 'remove' ? [i, i + 1] : [i + 1, i]
        const [ot, nt] = [String(toks[o]!.text), String(toks[ni]!.text)]
        const d = wordsOf(ctx, ot, nt)
        // the word diff: one merged text under the new one's key; else the old one stacked above the new one
        if (d) out += WordDiffDescription({ html: d.html('inline'), long: isLong(ot) || isLong(nt) }, line.key + ':q', ctx)
        else out += `<div class="lb-qrep">${Token(toks[o]!, line.key + ':old', o, ctx, line.parent, example)}${tok(toks[ni]!, ni)}</div>`
        i++
      } else out += tok(t, i)
    }
    return out
  }
  if (line.role === 'detail' && toks[0]?.kind === 'detailLabel') {
    const vals = run(1)
    // many badges (allowed values, examples): two rows, then Show more; the button shows only when they overflow (view.ts)
    if (toks.filter((t) => t.kind === 'chip' || t.kind === 'code').length > 3) {
      const key = line.key + ':vals'
      const open = ctx.more.has(key)
      body =
        tok(toks[0], 0) +
        `<span class="lb-vwrap"><span class="lb-vals lb-vc${open ? ' lb-open' : ''}${VALUE_LABELS.has(String(toks[0].text)) ? ' lb-vv' : ''}">${vals}</span><span class="lb-more lb-vmore" role="button" tabindex="0" aria-expanded="${open}" data-act="more" data-key="${esc(key)}" hidden>${open ? 'Show less' : 'Show more'}</span></span>`
    } else body = tok(toks[0], 0) + `<span class="lb-vals${VALUE_LABELS.has(String(toks[0].text)) ? ' lb-vv' : ''}">${vals}</span>`
  } else body = run(0)
  // a field that is not required says optional (not parts, positions, conditions or notes)
  if (
    line.role === 'field' &&
    !line.root &&
    (toks[0]?.kind === 'name' || toks[0]?.kind === 'deprecatedName') &&
    !toks.some((t) => t.kind === 'required' || t.kind === 'requiredText' || t.kind === 'star')
  )
    body += (firstRight < 0 ? lead : '') + '<span class="lb-tk-opt">optional</span>'
  return body
}

/** Cell: indent, frames, chevron and tokens; a detail line hangs its values after the label */
function CellView(
  cls: string,
  cell: Cell,
  line: LineView,
  ctx: RenderContext,
  wds?: Map<ViewToken, WordDrawn>,
  body = cellBody(cell.tokens, line, ctx, wds),
): string {
  return `<span class="${cls}${cell.missing ? ' lb-hatch' : ''}" style="padding-left: ${num(cell.indent)}px; --d: ${num(line.depth)}">${cell.frames.map(BlockFrame).join('')}${cell.missing ? '' : Chevron(cell.chevron)}${body}</span>`
}

/** a line's switch (a run of responses on its heading): the first switch token of its cells */
function switchOf(l: LineView): SwitchModel | undefined {
  for (const c of l.cells) for (const t of c.tokens) if (t.kind === 'switch') return t.switch
  return undefined
}

/** Gutter: change glyph, severity strip, hint */
export function Gutter(line: Pick<LineView, 'change' | 'glyph' | 'hint'>): string {
  const sev = line.change.severity
    ? `var(--sev-${SEV_CLASS[line.change.severity]!.slice(7)})`
    : line.change.action === 'add'
      ? 'var(--add-fg)'
      : line.change.action === 'remove'
        ? 'var(--rem-fg)'
        : 'transparent'
  return `<span class="lb-g" style="--s: ${sev}" data-hint="${esc(line.hint)}" aria-label="${esc(line.hint)}">${esc(line.glyph)}</span>`
}

const ROLE_CLASS: Record<string, string> = {
  field: ' lb-rfield',
  heading: ' lb-rhline',
  part: ' lb-rpart',
  caption: ' lb-rcap',
  operation: ' lb-rop',
  detail: ' lb-rdet',
  fold: ' lb-rfold',
}
const changeClass = (l: LineView) =>
  (l.change.action === 'add'
    ? ' lb-r-add'
    : l.change.action === 'remove'
      ? ' lb-r-rem'
      : l.change.action === 'change' || l.change.action === 'rename'
        ? ' lb-r-chg'
        : '') +
  (l.change.inherited ? ' lb-r-inh' : '') +
  (l.change.inherited && !l.firstOfRun ? ' lb-r-inh2' : '')

/**
 * side by side: the before cell's removed descriptions paired with the after cell's added ones, k-th with k-th; each
 * pair that does not fall back is drawn from its word diff, the old one with its removed words, the new one with its
 * added words
 */
function sideWords(before: Cell, after: Cell, ctx: RenderContext): Map<ViewToken, WordDrawn> | undefined {
  if (!ctx.words) return undefined
  const rem = before.tokens.filter((t) => t.kind === 'description' && t.mark === 'remove')
  const add = after.tokens.filter((t) => t.kind === 'description' && t.mark === 'add')
  let out: Map<ViewToken, WordDrawn> | undefined
  for (let k = 0; k < Math.min(rem.length, add.length); k++) {
    const [ot, nt] = [String(rem[k]!.text), String(add[k]!.text)]
    const d = wordsOf(ctx, ot, nt)
    if (!d) continue
    const long = isLong(ot) || isLong(nt)
    out ??= new Map()
    out.set(rem[k]!, { html: d.html('before'), long })
    out.set(add[k]!, { html: d.html('after'), long })
  }
  return out
}

/** Line: one row of the viewer in the current view */
export function Line(l: LineView, ctx: RenderContext): string {
  // a bar folds its content (up to the next bar): the whole bar is the toggle
  if (l.role === 'section')
    return `<div class="lb-sec${l.expandable ? ' lb-tg' : ''}" style="padding-left: ${ctx.view === 'docs' ? 12 : 34}px"${l.expandable ? ` role="button" tabindex="0" data-act="toggle" data-key="${esc(l.key)}" aria-expanded="${!!l.expanded}"` : ''}>${l.expandable ? Chevron(l.expanded ? 'open' : 'closed') : ''}${esc(l.title)}<small>${esc(l.subtitle ?? '')}</small></div>`
  const two = ctx.view === 'side-by-side'
  const cls =
    'lb-r' +
    (two ? '' : ' lb-r1') +
    (ROLE_CLASS[l.role] ?? '') +
    changeClass(l) +
    (l.expandable ? ' lb-tg' : '') +
    (l.exCol ? ' lb-rexc' : '')
  const act = l.cycle
    ? ` data-act="cycle" data-key="${esc(l.key)}" data-cycle="${esc(l.cycle)}" aria-expanded="false" title="Show the fields of this type here"`
    : l.expandable
      ? ` data-act="toggle" data-key="${esc(l.key)}" aria-expanded="${!!l.expanded}"`
      : ''
  if (l.role === 'fold') {
    const c = (cell: Cell) =>
      `<span class="lb-c lb-foldc${cell.missing ? ' lb-hatch' : ''}" style="padding-left: ${num(cell.indent)}px; --d: ${num(l.depth)}">${cell.frames.map(BlockFrame).join('')}${Chevron(cell.chevron)}⋯ ${esc(String(cell.tokens[0]?.text ?? ''))}${l.expandable ? `<span class="lb-fact" role="button" tabindex="0" data-act="toggle" data-key="${esc(l.key)}" aria-expanded="false">show</span>` : ''}</span>`
    return `<div class="${cls.replace(' lb-tg', '')}" role="treeitem" aria-level="${num(l.depth) + 1}" data-k="${esc(l.key)}"><span class="lb-g"></span>${l.cells.map(c).join('')}</div>`
  }
  // a heading whose line goes on after a break (Responses · 200 404, then "OK The patient"): the bar, and the rest
  // as a line of its own under it
  const brk = l.role === 'heading' ? l.cells.map((c) => c.tokens.findIndex((t) => t.kind === 'break')) : []
  if (brk.some((i) => i >= 0)) {
    const part = (from: 'head' | 'tail'): LineView => ({
      ...l,
      cells: l.cells.map((c, k) => ({
        ...c,
        tokens: brk[k]! < 0 ? (from === 'head' ? c.tokens : []) : from === 'head' ? c.tokens.slice(0, brk[k]) : c.tokens.slice(brk[k]! + 1),
      })),
    })
    const tail = part('tail')
    // the tail is the chosen response's name ("OK"), an attribute of the response beside its Body, not the band: it
    // never takes the band's change (rolled up from the response's lines, an example's among them), only the
    // response's own: the band's change when it is the response added or removed as a whole, else unchanged
    const chosen = ctx.view === 'docs' ? undefined : switchOf(l)?.options.find((o) => o.selected)
    const whole = chosen?.action === 'add' || chosen?.action === 'remove' ? chosen.action : undefined
    const change: Change = whole && l.change.action === whole ? l.change : { action: 'same' }
    return (
      Line(part('head'), ctx) +
      Line(
        {
          ...tail,
          change,
          glyph: glyphOf(change),
          hint: hintOf(change),
          cells: tail.cells.map((c) => ({ ...c, chevron: 'none' as const })),
          role: 'detail',
          key: l.key + ':sub',
          expandable: false,
        },
        ctx,
      ).replace('<div class="lb-r', '<div class="lb-r lb-rhsub')
    )
  }
  // a host's buttons once, in the after column
  const before = l.cells[0]!
  const b =
    two && before.tokens.some((t) => t.kind === 'actions')
      ? { ...before, tokens: before.tokens.filter((t) => t.kind !== 'actions') }
      : before
  const wds = two ? sideWords(b, l.cells[1]!, ctx) : undefined
  const cells = two
    ? CellView('lb-c lb-cb', b, l, ctx, wds) + CellView('lb-c lb-ca', l.cells[1]!, l, ctx, wds)
    : CellView('lb-c', l.cells[0]!, l, ctx)
  return `<div class="${cls}" role="treeitem" aria-level="${num(l.depth) + 1}" data-k="${esc(l.key)}"${act}>${ctx.view === 'docs' ? '<span class="lb-g"></span>' : Gutter(l)}${cells}</div>`
}

/**
 * Pane: column headers and the lines (all of them, or the window a scrolling view draws). A comparison labels its
 * columns (Before, After; Inline changes); documentation has one column and no label.
 */
export function Pane(
  lines: LineView[],
  ctx: RenderContext,
  labels: [string, string] = ['Before', 'After'],
  extra?: (l: LineView, k: number) => string,
): string {
  const ph =
    ctx.view === 'side-by-side'
      ? `<div class="lb-cols"><span></span><span>${esc(labels[0])}</span><span>${esc(labels[1])}</span></div>`
      : ctx.view === 'inline'
        ? `<div class="lb-cols lb-cols1"><span></span><span>Inline changes</span></div>`
        : ''
  const body = lines.map((l, k) => Line(l, ctx) + (extra?.(l, k) ?? '')).join('')
  return `<div class="lb-pane${ctx.view === 'side-by-side' ? '' : ' lb-inl'}${ctx.view === 'docs' ? ' lb-docs' : ''}" role="tree">${ph}${body}</div>`
}

/** Legend: how changes are marked */
export const Legend = () =>
  `<div class="lb-legend"><span><b>Gutter</b> + added · − removed · ~ changed · → renamed</span><span><b>Strip colour</b> severity; hover the gutter to read it</span><span><b>Hatched cell</b> the line does not exist on that side</span><span><b>Faded strip</b> inside an added or removed parent</span><span><b>⋯ N unchanged</b> unchanged fields, folded; a field's own details never fold</span></div>`
