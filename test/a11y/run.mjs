// Accessibility audit: axe-core (through @axe-core/playwright) over the built Storybook's key stories in the installed
// Chrome: the main shell in its layouts (single, stacked, sidebar, examples column, actions, change paths), the
// overview, a comparison, the embed, the changes bar, a workspace, the shadow root, light and dark. WCAG 2.0 / 2.1
// A and AA and axe's best practices, without the rules about a whole page (a landmark, a level-one heading, content in
// regions): the stories show a component, which a host places in its own page. Each story is audited once loaded and
// again after a step that opens what starts closed (the change list, a stack entry, a sidebar menu).
//
// A step may be a list of selectors clicked in turn; a fifth item `true` runs the story in a touch context (hasTouch).
// usage: node test/a11y/run.mjs [--filter <text>] [--no-build]
// Builds Storybook when its sources are newer than storybook-static (as test/ui/run.mjs). The report (every violation,
// its nodes) is written to temp/a11y-report.json; the exit code is 1 when there is a violation.
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium } from 'playwright-core'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const STATIC = path.join(ROOT, 'storybook-static')
const argv = process.argv.slice(2)
const FILTER = argv.includes('--filter') ? argv[argv.indexOf('--filter') + 1] : undefined

/** the stories audited, and a step that opens what starts closed (a selector clicked once loaded) */
const STORIES = [
  ['shells-layouts--stacked-with-sidebar'],
  ['shells-layouts--stacked-with-sidebar', '.av-stk-h'],
  ['shells-layouts--single-without-sidebar', '.av-cb-exp'],
  ['shells-layouts--single-with-examples-column'],
  ['shells-layouts--single-with-examples-column-changes'],
  ['shells-layouts--stacked-with-examples-dark', '.av-stk-h'],
  ['shells-layouts--single-with-actions'],
  ['shells-layouts--stacked-with-actions'],
  ['shells-layouts--single-with-change-paths', '.av-cb-exp'],
  ['shells-layouts--control-tokens'],
  ['shells-overview--open-api-docs'],
  ['shells-overview--open-api-changes-expanded'],
  ['shells-overview--open-api-changes-dark'],
  ['shells-sidebar--open-api-changes-tags'],
  ['shells-sidebar--open-api-dark'],
  ['shells-sidebar--open-api-tags', '.av-sb-more'],
  ['shells-entry-head--changes-bar'],
  ['shells-entry-head--changes-bar-paths'],
  ['shells-embed--open-api-operation-changes'],
  ['shells-embed--open-api-whole-document'],
  ['shells-embed--open-api-with-examples-panel'],
  ['shells-examples--block-dark'],
  ['shells-examples--tab-documentation'],
  ['shells-multi-file--documentation'],
  ['shells-multi-file--comparison-dark'],
  ['shells-multi-file--set-missing-references'],
  ['shells-shadow-root--viewer'],
  // links in descriptions (schema links, ticket links), light and dark (the third item: the story's globals)
  ...[
    'ticket-id',
    'link-kinds',
    'cross-file',
    'stays-plain',
    'unresolved',
    'compare-side-by-side',
    'compare-inline',
    'stacked',
    'embed',
    'overview-as-text',
    'search-as-text',
  ].flatMap((s) => [[`shells-description-links--${s}`], [`shells-description-links--${s}`, undefined, 'theme:dark']]),
  // t31: changed descriptions by words (marks on the changed rows' colours), light and dark; the toggle pressed
  ['shells-entry-head--changes-bar-by-words'],
  ['shells-entry-head--changes-bar-by-words', '.av-cb-wd'],
  ['shells-entry-head--changes-bar-by-words', '.av-cb-wd', 'theme:dark'],
  ['shells-layouts--single-word-diff'],
  ['shells-layouts--single-word-diff-inline'],
  ['shells-layouts--single-word-diff-dark'],
  ...['long-text', 'long-text-inline', 'enum-values', 'list-and-code-block-inline', 'stacked'].flatMap((s) => [
    [`shells-word-diff--${s}`],
    [`shells-word-diff--${s}`, undefined, 'theme:dark'],
  ]),
  ['shells-word-diff--toggle', '.av-entry-head .av-cb-wd'],
  // #006: change marks, both modes, both themes
  ...[
    'changed',
    'changed-inline',
    'changed-dark',
    'changed-inline-dark',
    'added-removed',
    'added-removed-inline',
    'added-removed-dark',
    'added-removed-inline-dark',
    'word-runs',
    'word-runs-inline-dark',
    'word-runs-added-removed',
    'word-runs-added-removed-dark',
  ].map((s) => [`shells-change-marks--${s}`]),
  // the Links tab (design 002): the list, the tab pressed, a group closed, a comparison's marks, the embed
  ['shells-examples--links-operation'],
  ['shells-examples--links-operation-examples-tab', '.av-expane [role="tab"][data-tab="links"]'],
  // T-34: the Links stories, with the Links tab pressed and a section closed
  ['shells-examples--links-many-users', '.av-expane button.av-lk-sh[data-s="usedInOperations"]'],
  ['shells-examples--links-schema'],
  ['shells-examples--links-schema-compare'],
  ['shells-examples--links-compare-dark'],
  ['shells-examples--links-files'],
  ['shells-examples--links-stacked', '.av-stk-ex [role="tab"][data-tab="links"]'],
  ['shells-examples--schema-examples'],
  // the examples sidebar's control row in a comparison: one Before | After | Diff, one JSON | YAML
  ['shells-examples--sidebar-dark'],
  ['shells-embed--open-api-with-links'],
  // api-viewer-next#008: the compact bar, the drawer, the bottom and side sheets and the rail (the fourth item: args)
  ['shells-adaptive--operation', undefined, undefined, 'width:390px'],
  ['shells-adaptive--operation', '.av-tb-menu', undefined, 'width:390px'],
  ['shells-adaptive--operation', '.av-tb-search', 'theme:dark', 'width:390px'],
  ['shells-adaptive--operation', '.av-sheet-grab', undefined, 'width:390px'],
  ['shells-adaptive--operation', '.av-sheet-grab', 'theme:dark', 'width:390px'],
  ['shells-adaptive--operation', '.av-tb-panel', undefined, 'width:768px'],
  ['shells-adaptive--operation', '.av-sb-rail', undefined, 'width:1024px'],
  ['shells-adaptive--operation', '.av-sb-rail', 'theme:dark', 'width:1024px'],
  ['shells-adaptive--host-header', '[data-host="panel"]', undefined, 'width:390px'],
  // Phase 4: the changes bar's compact row with its menu open, the overview's cards, the stack on a phone
  ['shells-adaptive--changes', '.av-entry-head .av-cb-more', undefined, 'width:390px'],
  ['shells-adaptive--changes', '.av-entry-head .av-cb-more', 'theme:dark', 'width:390px'],
  ['shells-adaptive--overview-changes', undefined, undefined, 'width:390px'],
  ['shells-adaptive--overview-changes', undefined, 'theme:dark', 'width:390px'],
  ['shells-adaptive--stacked', undefined, undefined, 'width:390px'],
  // Phase 6: the embed with its examples panel under the lines
  ['shells-adaptive--embedded', undefined, undefined, 'width:390px'],
  ['shells-adaptive--embedded-changes', undefined, undefined, 'width:390px'],
  ['shells-adaptive--embedded-changes', undefined, 'theme:dark', 'width:768px'],
  // Phase 7 (design.md T-24; R-02, R-03, R-05, R-07, R-10, R-11): the overlays at 390 and 768, light and dark. A step may be a
  // list of selectors clicked in turn; the fifth item `touch` runs the story in a context with a coarse pointer
  ...['theme:light', 'theme:dark'].flatMap((g) =>
    ['390px', '768px'].flatMap((w) => [
      ['shells-adaptive--operation', '.av-tb-menu', g, `width:${w}`], // the drawer open
      ['shells-adaptive--operation', '.av-tb-search', g, `width:${w}`], // the drawer in search mode
      ['shells-adaptive--operation', ['.av-tb-menu', '.av-outline .av-o-entry:not(.av-o-sel)'], g, `width:${w}`], // the pick closes it
    ]),
  ),
  // the sheet open, each tab: the bottom sheet at 390 (Links, then Examples), the side sheet at 768 and 1100
  ...['theme:light', 'theme:dark'].flatMap((g) => [
    ['shells-adaptive--operation', ['.av-sheet-grab', '.av-expane [role="tab"][data-tab="links"]'], g, 'width:390px'],
    ['shells-adaptive--operation', ['.av-sheet-grab', '.av-expane [role="tab"][data-tab="examples"]'], g, 'width:390px'],
    ['shells-adaptive--operation', ['.av-tb-panel', '.av-expane [role="tab"][data-tab="links"]'], g, 'width:768px'],
    ['shells-adaptive--operation', ['.av-tb-panel', '.av-expane [role="tab"][data-tab="examples"]'], g, 'width:768px'],
    ['shells-adaptive--operation', '.av-tb-panel', g, 'width:1100px'],
    // the rail at 1100 (900-1199: the folded column)
    ['shells-adaptive--operation', '.av-sb-rail', g, 'width:1100px'],
    ['shells-adaptive--operation', undefined, g, 'width:1100px'],
    // the host's header with the drawer open
    ['shells-adaptive--host-header', '[data-host="nav"]', g, 'width:390px'],
    ['shells-adaptive--host-header', '[data-host="nav"]', g, 'width:768px'],
  ]),
  // the compact changes bar's menu, light and dark at 390, and the full bar at 768
  ['shells-adaptive--changes', undefined, 'theme:dark', 'width:768px'],
  // touch context (hasTouch: a coarse pointer, 44 px targets): the drawer, the sheet, the bar menu and the overview's cards
  ['shells-adaptive--operation', '.av-tb-menu', undefined, 'width:390px', true],
  ['shells-adaptive--operation', '.av-tb-menu', 'theme:dark', 'width:768px', true],
  ['shells-adaptive--operation', ['.av-sheet-grab', '.av-expane [role="tab"][data-tab="links"]'], undefined, 'width:390px', true],
  ['shells-adaptive--operation', '.av-tb-panel', undefined, 'width:768px', true],
  ['shells-adaptive--changes', '.av-entry-head .av-cb-more', undefined, 'width:390px', true],
  ['shells-adaptive--overview-changes', undefined, undefined, 'width:768px', true],
  ['shells-adaptive--operation', '.av-sb-rail', undefined, 'width:1024px', true],
  // api-viewer-next#008 Phase 8: history on the narrow shells (the two-row bar, a picker's full-width list, the History
  // tab in the sheet; the exit an icon named by its aria-label, the status kept for screen readers)
  ...['light', 'dark'].flatMap((t) => {
    const g = t === 'dark' ? 'theme:dark' : undefined
    return [
      ['shells-adaptive--history-view', undefined, g, 'width:390px'],
      ['shells-adaptive--history-diff', undefined, g, 'width:390px'],
      ['shells-adaptive--history-diff', '.av-hb-pick[data-side="before"]', g, 'width:390px'],
      ['shells-adaptive--history-view', undefined, g, 'width:768px'],
      ['shells-adaptive--history-diff', undefined, g, 'width:768px'],
      ['shells-adaptive--history-tab', '.av-expane [role="tab"][data-tab="history"]', g, 'width:390px'],
      ['shells-adaptive--history-tab', ['.av-tb-panel', '.av-expane [role="tab"][data-tab="history"]'], g, 'width:768px'],
    ]
  }),
  ['shells-adaptive--history-diff', undefined, undefined, 'width:390px', true],
  ['shells-adaptive--history-tab', '.av-expane [role="tab"][data-tab="history"]', undefined, 'width:390px', true],
  // T-41 (task 007): the History tab's states, the Overview, View, Diff with a picker open, the embed and the stack,
  // light and dark
  ...[
    'tab-normal',
    'list-operation',
    'list-loading',
    'list-empty',
    'list-error',
    'list-long',
    'list-long-loading-more',
    'list-schema',
    'overview',
    'view',
    'view-examples-tab',
    'diff',
    'diff-picker-open',
    'diff-past',
    'changes-list',
    'changes-diff',
    'stacked',
    'stacked-diff',
    'embed',
    'embed-view',
    'embed-diff',
    'absent',
    'block-column',
  ].flatMap((s) => [[`shells-history--${s}`], [`shells-history--${s}-dark`]]),
  ['shells-history--tab-normal', '.av-expane [role="tab"][data-tab="history"]'],
]
/** page-level rules: a story is a component in a host's page, not a page (the story's caption, .sb-cap, is Storybook's
 * frame, not the library: left out, its tag keeps the light colours under the dark toolbar theme) */
const PAGE_RULES = ['region', 'landmark-one-main', 'page-has-heading-one', 'bypass']
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']

// ------------------------------------------------------------------------------------------------ build if needed
const newest = (dir) => {
  let t = 0
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    t = Math.max(t, e.isDirectory() ? newest(p) : fs.statSync(p).mtimeMs)
  }
  return t
}
if (!argv.includes('--no-build')) {
  const index = path.join(STATIC, 'index.json')
  const built = fs.existsSync(index) ? fs.statSync(index).mtimeMs : 0
  const src = Math.max(...['src', 'stories', '.storybook'].map((d) => newest(path.join(ROOT, d))))
  if (src > built) {
    console.log('building Storybook…')
    execSync('pnpm -s build-storybook --quiet', { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] })
  }
}

// ------------------------------------------------------------------------------------------------ static server
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const f = path.join(STATIC, path.normalize(u === '/' ? '/index.html' : u))
  if (!f.startsWith(STATIC) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return void res.writeHead(404).end()
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const BASE = `http://127.0.0.1:${server.address().port}`

// ------------------------------------------------------------------------------------------------ audit
const browser = await chromium.launch({ channel: 'chrome' })
// en-US: what a story formats by locale (the History rows' dates) is the same on every machine
const contexts = {
  fine: await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' }),
  touch: await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', reducedMotion: 'reduce', hasTouch: true }),
}
for (const c of Object.values(contexts)) await c.addInitScript({ path: path.join(ROOT, 'test/ui/page.js') })
const report = []
let total = 0
for (const [id, step, globals, args, touch] of STORIES) {
  if (FILTER && !id.includes(FILTER)) continue
  const page = await contexts[touch ? 'touch' : 'fine'].newPage()
  await page.goto(`${BASE}/iframe.html?viewMode=story&id=${id}${globals ? `&globals=${globals}` : ''}${args ? `&args=${args}` : ''}`, {
    timeout: 60000,
  })
  await page.evaluate(() => window.__ui.ready({ live: true, maxMs: 60000 }))
  if (touch && !(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) {
    total++
    report.push({ story: `${id} (touch)`, violations: [{ id: 'pointer-not-coarse', nodes: [] }], passes: 0, incomplete: 0 })
    console.log(`✗ ${id}: the touch context does not report (pointer: coarse)`)
  }
  for (const sel of [step].flat().filter(Boolean)) {
    const loc = page.locator(sel).filter({ visible: true }).first()
    if (await loc.count()) {
      await (touch ? loc.tap() : loc.click())
      await page.evaluate(() => window.__ui.ready({ live: true, maxMs: 60000 }))
    } else {
      // a step that finds nothing to open is a failure: the story would be audited closed
      total++
      report.push({ story: `${id} [${sel}]`, violations: [{ id: 'no-step-target', nodes: [] }], passes: 0, incomplete: 0 })
      console.log(`✗ ${id}: no ${sel} to open`)
    }
  }
  const r = await new AxeBuilder({ page }).include('#storybook-root').exclude('.sb-cap').withTags(TAGS).disableRules(PAGE_RULES).analyze()
  // WCAG 2.5.8 "Equivalent": a scrollbar's drag target is narrow by design; wheel, touch and the keyboard scroll
  // the same content, so its target size is an accepted exception
  for (const v of r.violations) if (v.id === 'target-size') v.nodes = v.nodes.filter((n) => !/role="scrollbar"/.test(n.html))
  r.violations = r.violations.filter((v) => v.nodes.length)
  const name =
    (step ? `${id} [${[step].flat().join(' > ')}]` : id) +
    (globals ? ` (${globals})` : '') +
    (args ? ` (${args})` : '') +
    (touch ? ' (touch)' : '')
  report.push({ story: name, violations: r.violations, passes: r.passes.length, incomplete: r.incomplete.length })
  total += r.violations.length
  console.log(`${r.violations.length ? '✗' : '✓'} ${name}: ${r.violations.length} violations, ${r.passes.length} rules passed`)
  for (const v of r.violations) {
    console.log(`    ${v.id} (${v.impact}): ${v.help} — ${v.nodes.length} node(s)`)
    for (const n of v.nodes.slice(0, 3))
      console.log(`      ${n.target.join(' ')}: ${n.failureSummary?.split('\n').slice(1).join(' ').trim()}`)
  }
  await page.close()
}
await browser.close()
server.close()
fs.mkdirSync(path.join(ROOT, 'temp'), { recursive: true })
fs.writeFileSync(path.join(ROOT, 'temp/a11y-report.json'), JSON.stringify(report, null, 2))
console.log(`\n${report.length} stories audited, ${total} violations (temp/a11y-report.json)`)
process.exitCode = total ? 1 : 0
