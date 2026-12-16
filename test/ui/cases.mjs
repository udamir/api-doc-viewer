// What the UI regression runner (test/ui/run.mjs) renders besides every story at its default globals: the global
// toolbar variants over a sample of stories, and the interaction scenarios. Everything here is deterministic.
import { createHash } from 'node:crypto'

/** the global parameters a variant changes (the rest stay at .storybook/preview.ts initialGlobals) */
export const VARIANTS = {
  'side-by-side': { globals: 'layout:side-by-side', changesOnly: true },
  inline: { globals: 'layout:inline', changesOnly: true },
  dark: { globals: 'theme:dark' },
  frame: { globals: 'blocks:frame' },
  gutter: { globals: 'blocks:gutter' },
  'options-list': { globals: 'options:list' },
  'options-dropdown': { globals: 'options:dropdown' },
  'annotations-off': { globals: 'annotations:off' },
  'examples-panel': { globals: 'examples:panel', docsOnly: true },
  look: { globals: 'colored:on;darken:off;rounded:off;chevron:round' },
}

const h = (s) => createHash('sha1').update(s).digest().readUInt32BE(0)

/**
 * The stories the variants run over: a stable sample, one in SAMPLE of every family by the hash of the story id (adding
 * or removing a story never changes which other stories are sampled), plus the first story of every family and every
 * live document story at its smallest (the huge and generated ones are left to the default run).
 */
const SAMPLE = 20
const LIVE_SAMPLE = new Set([
  'real-documents-changes-pet-store-openapi-3-1--changes',
  'real-documents-changes-pet-store-openapi-3-1--documentation',
  'real-documents-changes-account-events-asyncapi-3-0--changes',
  'real-documents-changes-library-graphql-sdl--changes',
  'real-documents-changes-shop-protocol-buffers--changes',
  'real-documents-changes-pet-shop-schemas-json-schema-2020-12--changes',
])
/**
 * Families whose stories never stand for their family as its first story: the adaptive stories (api-viewer-next#008)
 * sort first among the Shells and fix their own width and layout, so the family keeps the story it was sampled by.
 */
const NOT_FIRST = /^shells-adaptive--/
export function variantStories(stories) {
  const first = new Map()
  for (const s of stories) {
    if (NOT_FIRST.test(s.id)) continue
    const fam = s.title.split('/')[0]
    if (!first.has(fam)) first.set(fam, s.id)
  }
  const firsts = new Set(first.values())
  return stories.filter((s) =>
    s.importPath.startsWith('./stories/real/') ? LIVE_SAMPLE.has(s.id) : firsts.has(s.id) || h(s.id) % SAMPLE === 0,
  )
}

// a line opens or closes from its chevron only: the step clicks the nth line's chevron
const CHEV = '.lb-nbc:not(.lb-space)'
const T = (nth = 0) => ({ name: 'toggle a line', click: '.lb-pane [data-act="toggle"]:not(.lb-fact)', inner: CHEV, nth })
const PICK = { name: 'pick another option', click: '.lb-pane .lb-swseg [data-act="pick"][aria-selected="false"]' }
const MORE = { name: 'show more', click: '.lb-pane [data-act="more"]:not([hidden])', inner: '.lb-more' }
const FOLD = { name: 'open a fold', click: '.lb-pane .lb-fact' }
const POP = { name: 'open a dropdown', click: '.lb-pane [data-act="pop"]:not([hidden])' }
const POPPICK = { name: 'pick in the dropdown', click: '#lb-layer [data-act="pick"][aria-selected="false"]' }
const STK = (nth = 0) => ({ name: 'open a stacked entry', click: '.av-stk-h[aria-expanded="false"]', nth })
// the stacked bars' placement (page.js overlaps()): each bar where the one before it ends
const BARS = { name: 'bars in place', check: 'overlaps' }
// where each stacked entry's examples column is (page.js exColumns()): fixed at its entry's top, or following the view
// every value chip inside its line's column (page.js chipsInColumn()): long enum names wrap, never cross the divider
const CHIPS = { name: 'chips in their column', check: 'chipsInColumn' }
const EXCOL = { name: 'examples columns', check: 'exColumns' }
// the examples panels' sections, response selector and titles, and the lines' responses switch (page.js exState())
const EXST = { name: 'examples and responses', check: 'exState' }
const STK_DOWN = { name: 'scroll the stack 600 px', pane: '.av-stk .lb-vp', scroll: 600 }
// a response picked in an examples panel or column (the lines follow when they show one response at a time)
const EX_RESP = (sel = '', nth = 1) => ({ name: 'pick a response in the examples', click: `${sel} [data-act="ex-resp"]`.trim(), nth })
// a response picked in the lines' switch (the examples follow)
const RESP_PICK = { name: 'pick a response in the lines', click: '.lb-pane [data-act="pick"][data-key^="rs:"][aria-selected="false"]' }
const ENTRY = (nth = 0) => ({ name: 'open an entry', click: '.av-o-entry', nth })
// the sidebar's folders start closed in documentation (open in a comparison)
const FOLDER = (nth = 0) => ({ name: 'open a folder', click: '.av-o-group[aria-expanded="false"]', nth })
const FOLDER_T = (name) => ({ name: 'open a folder', click: `.av-o-group[aria-expanded="false"]:has(.av-sb-name:text-is("${name}"))` })
/** documentation opens the first level of folders: a step that closes one */
const CLOSE_FOLDER = (nth = 0) => ({ name: 'close a folder', click: '.av-o-group[aria-expanded="true"]', nth })
// an entry by its title (the sidebar orders entries by path and method within their folders)
const ENTRY_T = (title, nth = 0) => ({ name: 'open an entry', click: `.av-o-entry:has(.av-o-title:text-is("${title}"))`, nth })
const SB_FILTER = { name: 'open the change filters', click: '.av-sb-filter' }
const SB_PICK = (value) => ({ name: `filter ${value}`, click: `.av-sb-pop input[value="${value}"]` })
// the entry pane's keys are heard by its viewport (the component's scroller): the focus goes there
const NEXT = { name: 'next change (n)', focus: '.av-lines .lb-vp', key: 'n' }
// the viewer has no toolbar: expand / collapse all by its keys, e / E, in the entry pane or on a stack's bar
const EXPAND = { name: 'expand all', focus: '.av-lines .lb-vp', key: 'e' }
const COLLAPSE = { name: 'collapse all', focus: '.av-lines .lb-vp', key: 'E' }
const STK_EXPAND = { name: 'expand all', focus: '.av-stk-h', key: 'e' }
const STK_COLLAPSE = { name: 'collapse all', focus: '.av-stk-h', key: 'E' }

/**
 * Parts of a story's default snapshot left out (story id → selector), as a scenario's `omit`: a part the story is not
 * about whose drawing depends on timing. The adaptive Schema story opens its entry at once: the hidden overview behind
 * it has drawn none, one or two of its virtual rows by then (api-viewer-next#008 Phase 4). The history Changes stories
 * likewise: three or four of its rows (api-viewer-next#007 Phase 6, verify F1).
 */
export const DEFAULT_OMIT = {
  'shells-adaptive--schema': '.av-overview',
  ...Object.fromEntries(
    ['changes-list', 'changes-view', 'changes-diff'].flatMap((n) =>
      [n, n + '-dark'].map((id) => ['shells-history--' + id, '.av-overview']),
    ),
  ),
}

/**
 * Interaction scenarios: a story (with globals and args), the steps; a snapshot after each step. A step whose element
 * is missing is recorded as such in the snapshot (it is a difference too, not a crash).
 */
export const SCENARIOS = [
  // line components
  { id: 'components-blocks--s-01', steps: [T(1), T(1), T(0)] },
  { id: 'components-switch--s-01', steps: [PICK, T(0)] },
  // examples 'tab': the Body line's chevron closes and opens its section whichever tab is shown (the tab is kept)
  {
    id: 'components-examples-placed--tab-inline',
    name: 'collapse with either tab',
    steps: [
      { name: 'close the Body line (Example tab)', click: '.lb-pane > .lb-rpart:has(.lb-xtabs) .lb-nbc' },
      { name: 'open it again', click: '.lb-pane > .lb-rpart:has(.lb-xtabs) .lb-nbc' },
      { name: 'Schema tab', click: '.lb-pane > .lb-rpart:has(.lb-xtabs) [data-tab="schema"]' },
      { name: 'close the Body line (Schema tab)', click: '.lb-pane > .lb-rpart:has(.lb-xtabs) .lb-nbc' },
    ],
  },
  { id: 'components-switch--s-02', steps: [{ name: 'open +N more', click: '.lb-pane .lb-swmore' }, POPPICK] },
  { id: 'components-switch--s-02', name: 'dropdown', globals: 'options:dropdown', steps: [POP, POPPICK] },
  { id: 'components-description--s-02', steps: [MORE, MORE] },
  { id: 'overview-field-look--documentation', steps: [PICK, T(2), T(0)] },
  { id: 'overview-field-look--changes', steps: [PICK, T(1), T(0)] },
  { id: 'whole-operation--documentation', steps: [T(0), T(3), T(0)] },
  { id: 'whole-operation--side-by-side', steps: [PICK, FOLD, T(1)] },
  { id: 'whole-operation--inline', steps: [PICK, FOLD, T(1)] },
  { id: 'whole-operation--documentation', name: 'examples panel', globals: 'examples:panel', steps: [T(0), T(2)] },
  // an e2e story (lines of a real document) with its examples in the panel: the column is drawn and filled
  { id: 'e2e-openapi-3-0-pet-clinic-v1-to-v2-documentation--entry-02', name: 'examples panel', globals: 'examples:panel', steps: [T(0)] },
  {
    id: 'whole-operation--side-by-side',
    name: 'dropdown',
    globals: 'options:dropdown',
    steps: [POP, { ...POPPICK, click: '#lb-layer [data-act="pick"]', nth: 1 }],
  },
  // generated format stories (DSL fixtures): documentation, then changes, per family
  { id: 'json-schema-schema-structure-documentation-combinations--case-02', steps: [PICK, T(0)] },
  { id: 'json-schema-schema-values-documentation-text-examples-and-the-rest--case-02', steps: [T(0), MORE] },
  { id: 'json-schema-schema-structure-changes-combinations--case-04', steps: [PICK, T(0)] },
  { id: 'openapi-documentation-design-decisions--case-09', steps: [PICK, PICK] },
  { id: 'openapi-documentation-design-decisions--case-12', steps: [T(0), T(0)] },
  { id: 'openapi-changes-request-body--case-03', steps: [PICK, T(0)] },
  { id: 'asyncapi-documentation-coverage-additions--case-09', steps: [T(0), T(0)] },
  { id: 'asyncapi-changes-design-decisions--case-16', steps: [T(0), MORE] },
  { id: 'graphql-documentation-enums-inputs-scalars-directives--case-02', steps: [PICK, T(0)] },
  { id: 'graphql-changes-coverage-additions--case-09', steps: [PICK, T(0)] },
  { id: 'protobuf-documentation-messages-and-fields--case-03', steps: [PICK, T(0)] },
  { id: 'protobuf-changes-coverage-additions--case-05', steps: [PICK, T(0)] },
  { id: 'protobuf-changes-coverage-additions--case-07', globals: 'layout:side-by-side', steps: [CHIPS, MORE, CHIPS] },
  { id: 'protobuf-documentation-coverage-additions--case-05', steps: [MORE, CHIPS] },
  { id: 'edge-cases-documentation-parameters-edge-cases--case-11', steps: [T(1), T(1)] },
  // a schema link in pets.yaml's NewPet opens orders.proto's Order (design.md T-27)
  {
    id: 'shells-description-links--cross-file',
    steps: [{ name: 'open shop.v1.Order', click: '.lb-pane a.lb-sl[data-entry="orders:messages:shop.v1.Order"]' }],
  },
  // e2e entries (the engine's own output): changes with folds, documents as one stack
  { id: 'e2e-openapi-3-1-bookshop-v4-to-v5-changes--entry-02', steps: [FOLD, PICK, T(1)] },
  { id: 'e2e-openapi-3-0-pet-clinic-v1-to-v2-documentation--entry-03', steps: [T(0), PICK] },
  { id: 'e2e-openapi-3-1-bookshop-v4-to-v5-documentation--entry-14', steps: [STK(0), STK(1), T(0)] },
  // bars with a group heading are as tall as measured: none overlaps the next (the stack is built before it is in the
  // page); again after a bar opens and closes
  {
    id: 'e2e-openapi-3-2-newsroom-kitchen-sink-documentation--entry-14',
    name: 'bars in place',
    steps: [BARS, STK(1), BARS, { name: 'close it', click: '.av-stk-h[aria-expanded="true"]', nth: 1 }, BARS],
  },
  { id: 'e2e-graphql-2021-10-before-and-after-changes--entry-04', steps: [FOLD, T(0), PICK] },
  { id: 'e2e-asyncapi-3-0-kitchen-sink-documentation--entry-05', steps: [PICK, T(0)] },
  { id: 'e2e-asyncapi-3-0-changes-documentation--entry-06', steps: [STK(0), STK(0)] },
  { id: 'e2e-json-schema-draft-06-order-v1-to-v2-changes--entry-04', steps: [FOLD, PICK, T(0)] },
  { id: 'e2e-protobuf-proto3-changes-of-every-kind-changes--entry-01', steps: [FOLD, PICK, T(1)] },
  { id: 'e2e-protobuf-proto3-kitchen-sink-documentation--entry-08', steps: [STK(0), STK(0), T(0)] },
  // a oneof member reaching changes of an imported file: marked and picked, its changes counted (– / 5); the members'
  // list has the changed ones first, each marker in its most severe type; a member without changes picked in it leaves
  // none to step through (– / 0)
  {
    id: 'shells-multi-file--proto-oneof-imports-rpc',
    steps: [
      { name: 'open the member list', focus: '.lb-pane .lb-swmore', key: 'Enter' },
      { name: 'pick a member without changes', focus: '#lb-layer .lb-swo[aria-selected="false"]:has(.lb-mk:empty)', key: 'Enter' },
    ],
  },
  // AsyncAPI messages reaching the changes of an imported file: the message switch's list, Changed first; a message
  // without changes: none to step through
  {
    id: 'shells-multi-file--async-api-message-imports',
    steps: [
      { name: 'open the message list', focus: '.lb-pane .lb-swmore', key: 'Enter' },
      { name: 'pick a message without changes', focus: '#lb-layer .lb-swo[aria-selected="false"]:has(.lb-mk:empty)', key: 'Enter' },
    ],
  },
  // the live viewer (worker, own scroll, virtual lines): single display
  { id: 'real-documents-changes-pet-store-openapi-3-1--changes', steps: [ENTRY_T('List photos of a pet'), NEXT, NEXT, EXPAND, COLLAPSE] },
  {
    id: 'real-documents-changes-pet-store-openapi-3-1--documentation',
    steps: [FOLDER_T('photos'), ENTRY_T('List photos of a pet'), EXPAND, COLLAPSE],
  },
  {
    id: 'real-documents-changes-pet-store-openapi-3-1--changes',
    name: 'inline',
    globals: 'layout:inline',
    steps: [ENTRY_T('List photos of a pet'), NEXT, EXPAND],
  },
  { id: 'real-documents-changes-account-events-asyncapi-3-0--changes', steps: [ENTRY_T('A user signed up'), NEXT, EXPAND] },
  { id: 'real-documents-changes-library-graphql-sdl--changes', steps: [ENTRY_T('book'), NEXT, EXPAND] },
  { id: 'real-documents-changes-shop-protocol-buffers--changes', steps: [ENTRY_T('GetOrder'), NEXT, EXPAND] },
  { id: 'real-documents-changes-pet-shop-schemas-json-schema-2020-12--changes', steps: [ENTRY_T('Order'), NEXT, EXPAND] },
  {
    id: 'real-documents-cycles-30-mutually-recursive-schemas-ref--documentation',
    steps: [ENTRY_T('Get a Entity'), T(0)],
  },
  // the live viewer, stacked display (args)
  {
    id: 'real-documents-changes-pet-store-openapi-3-1--changes',
    name: 'stacked',
    args: 'pane:stacked;hideSidebar:!true',
    steps: [STK(0), STK(0), STK_EXPAND, STK_COLLAPSE],
  },
  {
    id: 'real-documents-changes-library-graphql-sdl--documentation',
    name: 'stacked',
    args: 'pane:stacked;hideSidebar:!true',
    steps: [STK(0), STK(1)],
  },
  {
    id: 'real-documents-changes-shop-protocol-buffers--documentation',
    name: 'stacked',
    args: 'pane:stacked;hideSidebar:!true',
    steps: [STK(0)],
  },
  // the shells and components (stories/shells): the sidebar beside a stack reveals an entry, the examples column
  // follows the open entry, the embed's lines, the standalone sidebar and examples block
  { id: 'shells-layouts--stacked-with-sidebar', steps: [ENTRY_T('List photos of a pet'), ENTRY_T('Create a pet')] },
  // the sidebar's resize handle: the keys move it (the root's --av-sidebar-w and the separator's value)
  {
    id: 'shells-layouts--resizable-sidebar',
    steps: [
      { name: 'wider', focus: '.av-sb-resize', key: 'ArrowRight' },
      { name: 'narrowest', focus: '.av-sb-resize', key: 'Home' },
    ],
  },
  {
    id: 'shells-layouts--single-with-examples-column',
    steps: [ENTRY_T('List pets'), EXST, EX_RESP('.av-expane'), EXST, RESP_PICK, EXST],
  },
  // the examples column: Request and Responses; listed responses (options list): the column's own selector, the lines
  // stay as they are
  {
    id: 'shells-layouts--single-with-examples-column',
    name: 'listed responses',
    globals: 'options:list',
    steps: [ENTRY_T('List pets'), EXST, EX_RESP('.av-expane'), EXST],
  },
  // examples 'panel' in the stacked pane: each open entry's own column; a click on an example goes to its line
  {
    id: 'shells-layouts--stacked-with-examples-per-entry',
    steps: [{ name: 'go to an example', click: '.av-stk-ex .lb-ex-go' }, STK(0)],
  },
  { id: 'shells-embed--open-api-whole-document-with-examples', steps: [STK(1), STK(1)] },
  // the embed's examples columns are fixed at the top of their entries (they scroll away with them); a response picked
  // in a column is shown in the entry's lines
  {
    id: 'shells-embed--open-api-whole-document-with-examples',
    name: 'fixed columns',
    steps: [STK(1), EXCOL, EXST, EX_RESP('.av-stk-ex'), EXST, STK_DOWN, EXCOL],
  },
  // the viewer's stacked pane keeps its columns at the top of the view while their entry spans it
  { id: 'shells-layouts--stacked-with-examples-per-entry', name: 'sticky columns', steps: [EXCOL, STK_DOWN, EXCOL] },
  { id: 'shells-embed--open-api-operation-changes', steps: [T(0), PICK] },
  { id: 'shells-embed--open-api-whole-document', steps: [STK(0), STK(1)] },
  { id: 'shells-components--sidebar', steps: [CLOSE_FOLDER(1)] },
  // the shell in a shadow root: a search result opened marks the query in the root's lines
  // the change list with each change's path on its row
  { id: 'shells-layouts--single-with-change-paths', steps: [{ name: 'open the change list', click: '.av-cb-exp' }] },
  {
    id: 'shells-shadow-root--viewer',
    steps: [
      { name: 'search "name"', focus: '.av-search', type: 'name' },
      { name: 'open a result', click: '.av-o-hit' },
      { name: 'highlights', check: 'highlights' },
    ],
  },
  // the sidebar on its own: the view options menu (grouping), search keys, the filter popover, keyboard in the tree
  {
    id: 'shells-sidebar--open-api-tags',
    steps: [
      FOLDER(0),
      { name: 'view options', click: '.av-sb-more' },
      { name: 'Paths', click: '.av-sb-menu [role="menuitemradio"]', nth: 1 },
      ENTRY(0),
    ],
  },
  {
    id: 'shells-sidebar--open-api-paths',
    steps: [
      { name: 'search "p"', focus: '.av-search', key: 'p' },
      { name: 'into the tree', focus: '.av-search', key: 'ArrowDown' },
      { name: 'End', focus: '.av-outline .lb-vp', key: 'End' },
      { name: 'Esc', focus: '.av-outline .lb-vp', key: 'Escape' },
    ],
  },
  {
    id: 'shells-sidebar--open-api-changes-tags',
    steps: [SB_FILTER, SB_PICK('removed'), SB_PICK('breaking'), { name: 'reset', click: '.av-sb-reset' }],
  },
  { id: 'shells-sidebar--open-api-changes-paths', steps: [FOLDER(0), { name: 'overview', click: '.av-o-ovw' }] },
  { id: 'shells-components--examples', steps: [EXST] },
  // the changes bar: a counter filters (again: every type), the list closes and opens, its handle resizes it (keys),
  // next change
  {
    id: 'shells-entry-head--changes-bar',
    steps: [
      { name: 'only breaking', click: '.av-cb-cnt[data-type="breaking"]' },
      { name: 'every type again', click: '.av-cb-cnt[data-type="breaking"]' },
      { name: 'close the list', click: '.av-cb-exp' },
      { name: 'open the list', click: '.av-cb-exp' },
      { name: 'taller list', focus: '.av-cb-grip', key: 'ArrowDown' },
      { name: 'next change', click: '.av-cb-step[data-dir="1"]' },
      { name: 'inline', click: '.av-cb-lay[data-layout="inline"]' },
    ],
  },
  // t32: the By words toggle by keyboard: Shift+Tab from the layout switch, Space, Enter; each press flips aria-pressed
  // and the focus stays on the redrawn button (the snapshot's focus line)
  {
    id: 'shells-entry-head--changes-bar-by-words',
    steps: [
      { name: 'Shift+Tab to By words', focus: '.av-cb-lay', key: 'Shift+Tab' },
      { name: 'Space: on', focus: '.av-cb-wd', key: 'Space' },
      { name: 'Enter: off', focus: '.av-cb-wd', key: 'Enter' },
    ],
  },
  // t29: the viewer's By words toggle (on by default): the changed descriptions whole and back by words; a long one's
  // Show more (its count of the marks below the fold), open and closed
  {
    id: 'shells-word-diff--toggle',
    steps: [
      { name: 'By words off', click: '.av-entry-head .av-cb-wd' },
      { name: 'inline', click: '.av-entry-head .av-cb-lay[data-layout="inline"]' },
      { name: 'By words on', click: '.av-entry-head .av-cb-wd' },
    ],
  },
  { id: 'shells-word-diff--long-text', steps: [MORE, MORE] },
  { id: 'shells-word-diff--long-text-inline', steps: [MORE] },
  // the viewer's changes bar: a counter filters the change list and the sidebar, next change, the layout switch
  {
    id: 'shells-layouts--single-without-sidebar',
    name: 'changes bar',
    steps: [
      { name: 'only one type', click: '.av-entry-head .av-cb-cnt' },
      { name: 'next change', click: '.av-entry-head .av-cb-step[data-dir="1"]' },
      { name: 'inline', click: '.av-entry-head .av-cb-lay[data-layout="inline"]' },
    ],
  },
  { id: 'shells-components--examples-async-api', steps: [EXST] },
  // the overview's table: an entry opened to its changes, a change shown at its line; an entry opened by its name
  {
    id: 'shells-overview--open-api-changes',
    steps: [
      { name: 'open the changes of an entry', click: '.av-ovt-entry .av-ovt-x', nth: 3 },
      { name: 'show a change', click: '.av-ovt-change', nth: 1 },
    ],
  },
  { id: 'shells-overview--open-api-docs', steps: [{ name: 'open an entry', click: '.av-ovt-name', nth: 1 }] },
  // sorting from the header row, the sticky headers once it scrolls away
  {
    id: 'shells-overview--generated-by-path',
    steps: [
      { name: 'sort by method', click: '.av-ovt-rows .av-ovt-cols [data-sort="method"]' },
      { name: 'to the last row', focus: '.av-ovt .lb-vp', key: 'End' },
      { name: 'sort by name from the sticky headers', click: '.av-ovt-sticky [data-sort="name"]' },
    ],
  },
  // the Links tab (design 002): pressed, its list walked; a long list filtered, a group closed; Show more
  {
    id: 'shells-examples--links-operation-examples-tab',
    steps: [
      { name: 'Links tab pressed', click: '.av-expane [role="tab"][data-tab="links"]' },
      { name: 'down to the second row', focus: '.av-expane a.av-lk-i', key: 'ArrowDown' },
      { name: 'Examples tab again', click: '.av-expane [role="tab"][data-tab="examples"]' },
    ],
  },
  {
    id: 'shells-examples--links-many-users',
    steps: [
      { name: 'show more', click: '.av-expane button.av-lk-more' },
      { name: 'filter typed', focus: '.av-expane .av-lk-filter input', type: 'Rask' },
      { name: 'a section closed', click: '.av-expane button.av-lk-sh[data-s="usedInOperations"]' },
    ],
  },
  // api-viewer-next#008 Phase 2 (design.md T-22, T-23). Stories: stories/shells/adaptive.stories.ts, sized by the `width`
  // arg (the host's width, so the container queries follow it). Steps and checks the runner learns in Phase 2.5:
  //   { resize: w, height?: h }     the page's viewport becomes w x h (default 900; a shell at the page's width follows), then a
  //                                 snapshot (without collecting every line, which would scroll the panes)
  //   { check: 'place' }            page.js place(): the line at the top of the entry pane, its offset, every open row
  //   { check: 'fits' }             page.js fits(): `fits: page 0 · root 0 · panes 0` (no horizontal overflow, no clipped pane)
  //   { check: 'docked' }           page.js docked(): the boxes of .av-outline, .av-outline-scroll, .av-main, .av-expane and the
  //                                 computed padding / min-height of the examples layer
  //   { record: 'x' }               with a check: remember its output under x
  //   { same: 'x' }                 with a check: its output must equal the remembered one (else `! docked differs from ...`)
  // T-22 compare by width: 768 starts inline and the click draws side by side; 1024 side by side; long values wrap
  {
    id: 'shells-adaptive--changes-side',
    name: '768 starts inline',
    args: 'width:768px',
    steps: [
      { name: 'fits', check: 'fits' },
      { name: 'Side by side', click: '.av-entry-head .av-cb-lay[data-layout="side-by-side"]' },
      { name: 'fits', check: 'fits' },
    ],
  },
  { id: 'shells-adaptive--changes-side', name: '1024 side by side', args: 'width:1024px', steps: [{ name: 'fits', check: 'fits' }] },
  {
    id: 'shells-adaptive--long-values',
    name: '390',
    args: 'width:390px',
    steps: [{ name: 'fits', check: 'fits' }, CHIPS, { name: 'next change (n)', focus: '.av-lines .lb-vp', key: 'n' }, CHIPS],
  },
  {
    id: 'shells-adaptive--long-values',
    name: '768',
    args: 'width:768px',
    steps: [{ name: 'fits', check: 'fits' }, CHIPS],
  },
  // T-23 resize keeps the place: a row opened, the lines scrolled, then narrower and wider; the line at the top, its offset
  // and the open rows (page.js place()) stay; wide again at 1280 x 900, the docked layout equals the first render's
  {
    id: 'shells-adaptive--changes',
    name: 'resize keeps the place',
    // the Overview hidden behind the open entry: its virtual rows depend on when it was last laid out (not on this case)
    omit: '.av-overview',
    // a click's scrolled report leaves the lines where they were (else every click would scroll them to the top)
    keepPlace: true,
    steps: [
      { name: 'docked at the first 1280 render', check: 'docked', record: 'docked' },
      { name: 'open the closed row', click: '.lb-pane [data-act="toggle"][aria-expanded="false"]:not(.lb-fact)', inner: CHEV },
      // a shorter page: the lines have room to scroll at every width (a wider pane wraps less, so its lines are shorter)
      { name: 'resize 1280 x 480', resize: 1280, height: 480 },
      { name: 'scroll the lines 300 px', pane: '.av-lines .lb-vp', scroll: 300 },
      { name: 'the place at 1280', check: 'place', record: 'place' },
      { name: 'resize 768', resize: 768, height: 480 },
      { name: 'the place at 768', check: 'place', same: 'place' },
      { name: 'fits at 768', check: 'fits' },
      { name: 'resize 1024', resize: 1024, height: 480 },
      { name: 'the place at 1024', check: 'place', same: 'place' },
      { name: 'fits at 1024', check: 'fits' },
      { name: 'resize 390', resize: 390, height: 480 },
      { name: 'the place at 390', check: 'place', same: 'place' },
      { name: 'fits at 390', check: 'fits' },
      { name: 'open the sheet', click: '.av-sheet-grab' },
      { name: 'close the sheet', click: '.av-sheet-grab' },
      { name: 'resize 1300', resize: 1300, height: 480 },
      { name: 'the place at 1300', check: 'place', same: 'place' },
      { name: 'resize 1280', resize: 1280 },
      { name: 'docked equals the first 1280 render', check: 'docked', same: 'docked' },
    ],
  },
  // api-viewer-next#008 Phase 3 (design.md T-16, T-17, T-34): the drawer, the sheets and the host's own header. Stories:
  // `Operation` (the pet store's operation with its examples column and Links tab) and `HostHeader` (hideCompactToolbar, and
  // a host bar of buttons `[data-host="nav"]` and `[data-host="panel"]` calling openNav / openPanel, `aria-expanded` kept
  // from `state().overlay`). The check `regions` (page.js regions(), Phase 3.8) reports where each region is, one line each:
  //   outline: docked | rail | drawer closed | drawer open | drawer search
  //   sheet: none | docked | bottom peek 88 | bottom open | side closed | side open
  //   inert: the parts of the body that are `inert` (main, outline, pane, stack), or none; in the body's order, so an open
  //   sheet reads `inert: outline, main, …` (the drawer, open or not, is inert with the rest, design.md § Overlays)
  //   scrim: on | off
  //   compact bar: on | off
  // `expect: [text, …]` on a check: each text must be in a line of the report, else the case writes a `! expected` line.
  // A step with only a `key` presses it where the focus is.
  ...[768, 390].map((w) => ({
    id: 'shells-adaptive--operation',
    name: `drawer at ${w}`,
    args: `width:${w}px`,
    steps: [
      { name: 'closed', check: 'regions', expect: ['outline: drawer closed', 'scrim: off', 'compact bar: on'] },
      { name: 'menu', click: '.av-tb-menu' },
      { name: 'open', check: 'regions', expect: ['outline: drawer open', 'inert: main', 'scrim: on'] },
      { name: 'pick another entry', click: '.av-outline .av-o-entry:not(.av-o-sel)' },
      { name: 'closed on the pick', check: 'regions', expect: ['outline: drawer closed', 'scrim: off'] },
      { name: 'search', click: '.av-tb-search' },
      { name: 'search mode', check: 'regions', expect: ['outline: drawer search', 'scrim: on'] },
      { name: 'Escape', key: 'Escape' },
      { name: 'closed on Escape', check: 'regions', expect: ['outline: drawer closed', 'scrim: off'] },
    ],
  })),
  {
    id: 'shells-adaptive--operation',
    name: 'sheet at 390',
    args: 'width:390px',
    steps: [
      { name: 'peek', check: 'regions', expect: ['sheet: bottom peek 88', 'inert: none'] },
      { name: 'Links tab in the peek', click: '.av-expane [role="tab"][data-tab="links"]' },
      { name: 'open on Links', check: 'regions', expect: ['sheet: bottom open', 'inert: outline, main'] },
      { name: 'Examples tab', click: '.av-expane [role="tab"][data-tab="examples"]' },
      { name: 'YAML', click: '.av-expane .lb-xfmt [data-fmt="yaml"]' },
      { name: 'Escape', key: 'Escape' },
      { name: 'back to the peek', check: 'regions', expect: ['sheet: bottom peek 88', 'inert: none'] },
    ],
  },
  {
    id: 'shells-adaptive--operation',
    name: 'sheet at 768',
    args: 'width:768px',
    steps: [
      { name: 'closed', check: 'regions', expect: ['sheet: side closed'] },
      { name: 'panel', click: '.av-tb-panel' },
      { name: 'open', check: 'regions', expect: ['sheet: side open', 'inert: outline, main'] },
      // the examples dropdown opens in the layer above the page: it is inside the trap (arrows and Enter work)
      { name: 'dropdown opened with the arrow', focus: '.av-expane .lb-xpick .lb-swdd-b', key: 'ArrowDown' },
      { name: 'next option', key: 'ArrowDown' },
      { name: 'pick it', key: 'Enter' },
      { name: 'Escape', key: 'Escape' },
      { name: 'closed', check: 'regions', expect: ['sheet: side closed', 'inert: none'] },
    ],
  },
  {
    id: 'shells-adaptive--operation',
    name: 'sheet at 1100',
    args: 'width:1100px',
    steps: [
      { name: 'closed', check: 'regions', expect: ['sheet: side closed'] },
      { name: 'panel', click: '.av-tb-panel' },
      { name: 'open', check: 'regions', expect: ['sheet: side open', 'inert: outline, main'] },
      { name: 'Escape', key: 'Escape' },
      { name: 'closed', check: 'regions', expect: ['sheet: side closed', 'inert: none'] },
    ],
  },
  // T-34 the host's own header at 390: no compact bar; its buttons open the drawer and the sheet
  {
    id: 'shells-adaptive--host-header',
    name: '390',
    args: 'width:390px',
    steps: [
      { name: 'no bar', check: 'regions', expect: ['compact bar: off', 'outline: drawer closed', 'sheet: bottom peek 88'] },
      { name: 'host Entries button', click: '[data-host="nav"]' },
      { name: 'drawer open', check: 'regions', expect: ['outline: drawer open', 'inert: main', 'scrim: on'] },
      { name: 'Escape', key: 'Escape' },
      { name: 'closed', check: 'regions', expect: ['outline: drawer closed'] },
      { name: 'host Panel button', click: '[data-host="panel"]' },
      { name: 'sheet open', check: 'regions', expect: ['sheet: bottom open', 'inert: outline, main'] },
      { name: 'Escape', key: 'Escape' },
      { name: 'peek', check: 'regions', expect: ['sheet: bottom peek 88'] },
    ],
  },
  // api-viewer-next#008 Phase 4 (design.md T-14, T-18): the phone snapshots and the compact changes bar.
  // T-14 the phone's stories at 360 and 390, light and dark: the compact bar, the peek, the compact changes bar, the cards;
  // nothing wider than the shell (`fits: page 0 · root 0 · panes 0`)
  ...['Operation', 'Changes', 'Overview', 'OverviewChanges', 'Schema', 'LongValues', 'Stacked'].flatMap((story) =>
    [360, 390].flatMap((w) =>
      ['light', 'dark'].map((theme) => ({
        id: `shells-adaptive--${story.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()}`,
        name: `phone ${w} ${theme}`,
        args: `width:${w}px`,
        ...(theme === 'dark' ? { globals: 'theme:dark' } : {}),
        // Stacked: the open entry's lines hold an empty column layer or not, by when its first width came (the bars and
        // `fits` are what the case is about)
        ...(story === 'Stacked' ? { omit: '.av-stk-b' } : {}),
        steps: [{ name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] }],
      })),
    ),
  ),
  // T-18 the compact changes bar at 390: the menu (counts, By words, the note) opens, a count filters and the menu stays
  // open, Escape closes it; at 768 the full bar wraps and has no menu button
  {
    id: 'shells-adaptive--changes',
    name: 'compact changes bar 390',
    args: 'width:390px',
    // the Overview hidden behind the open entry: its virtual rows depend on when it was last laid out (not on this case)
    omit: '.av-overview',
    steps: [
      { name: 'more', click: '.av-entry-head .av-cb-more' },
      { name: 'fits with the menu open', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
      { name: 'a count', click: '.av-entry-head .av-cb-opts .av-cb-cnt' },
      { name: 'Escape', key: 'Escape' },
      { name: 'fits closed', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
    ],
  },
  {
    id: 'shells-adaptive--changes',
    name: 'full changes bar 768',
    args: 'width:768px',
    omit: '.av-overview',
    steps: [{ name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] }],
  },
  // api-viewer-next#008 Phase 5 (design.md T-19, T-20; R-07, R-08, D-19 to D-21). A scenario with `touch: true` runs in a
  // browser context with `hasTouch` (a coarse pointer, hover: none; clicks are taps) and records `! pointer not coarse`
  // when the media query does not match; `touch: false` is the same for the fine pointer. Checks (page.js):
  //   targets    `-- targets: N under 44 (of M)` and a `! WxH selector "name"` line per control under 44 x 44 px (the compact
  //              bar, sidebar buttons, tree rows, tabs, segments, steps, toggle rows, sheet close and grab, the overview's
  //              sort header and toggles)
  //   peek       the phone peek: `-- peek: <px>`, the grab's and the tabs' sizes, `-- tab row inside` (or `! tab row outside`)
  //   paths      `-- change paths (list|overview): inline | not inline (n of m) | none listed`
  //   resizers   `-- resizers: none` or `-- resizer drawn: .class` per visible one; `-- minimap: preview | standard | none`
  //   focus      (the `tabs` step) where the focus is after each Tab press; `-- focus: root` after an Escape
  // A step `{ tabs: n, from: selector, forbid: [...] }` presses Tab n times from `from`.
  // T-19: the touch targets of the compact bar, the sidebar, the drawer and the sheets at 390, 768 and 1024.
  ...[390, 768, 1024].map((w) => ({
    id: 'shells-adaptive--operation',
    name: `touch targets ${w}`,
    args: `width:${w}px`,
    touch: true,
    steps: [
      { name: 'closed', check: 'targets', expect: ['targets: 0 under 44'] },
      ...(w < 900
        ? [
            { name: 'menu', click: '.av-tb-menu' },
            { name: 'drawer open', check: 'regions', expect: ['outline: drawer open'] },
            { name: 'drawer open', check: 'targets', expect: ['targets: 0 under 44'] },
            { name: 'Escape', key: 'Escape' },
            { name: 'search', click: '.av-tb-search' },
            { name: 'drawer search', check: 'regions', expect: ['outline: drawer search'] },
            { name: 'drawer search', check: 'targets', expect: ['targets: 0 under 44'] },
            // content hits (`.av-o-hit`) exist only with a query
            { name: 'search "name"', focus: '.av-search', type: 'name' },
            { name: 'search hits', check: 'targets', expect: ['targets: 0 under 44'] },
            // the first Escape clears the query, the second closes the drawer
            { name: 'Escape', key: 'Escape' },
            { name: 'Escape', key: 'Escape' },
            { name: 'drawer closed', check: 'regions', expect: ['outline: drawer closed', 'scrim: off'] },
          ]
        : [
            { name: 'the rail button', click: '.av-sb-rail' },
            { name: 'folded to the rail', check: 'regions', expect: ['outline: rail'] },
            { name: 'rail', check: 'targets', expect: ['targets: 0 under 44'] },
          ]),
      ...(w < 640
        ? [
            // the peek is 88 px on a coarse pointer too (D-06, owner 2026-12-15): the grab and the 44 px tabs fit in it
            { name: 'peek', check: 'regions', expect: ['sheet: bottom peek 88'] },
            { name: 'peek', check: 'peek', expect: ['peek: 88', 'tab row inside'] },
            { name: 'peek', check: 'targets', expect: ['targets: 0 under 44'] },
            { name: 'Links tab in the peek', click: '.av-expane [role="tab"][data-tab="links"]' },
            { name: 'sheet open', check: 'targets', expect: ['targets: 0 under 44'] },
          ]
        : [
            { name: 'panel', click: '.av-tb-panel' },
            { name: 'sheet open', check: 'targets', expect: ['targets: 0 under 44'] },
          ]),
    ],
  })),
  ...[390, 768, 1024].map((w) => ({
    id: 'shells-adaptive--changes',
    name: `touch targets ${w}`,
    args: `width:${w}px`,
    omit: '.av-overview',
    touch: true,
    steps: [
      { name: 'the bar', check: 'targets', expect: ['targets: 0 under 44'] },
      // the compact bar's menu (390): the counts, By words; the full bar (768, 1024) has them on its row
      ...(w < 640
        ? [
            { name: 'more', click: '.av-entry-head .av-cb-more' },
            { name: 'menu open', check: 'targets', expect: ['targets: 0 under 44'] },
            { name: 'Escape', key: 'Escape' },
          ]
        : []),
      { name: 'open the change list', click: '.av-entry-head .av-cb-exp' },
      { name: 'the list', check: 'targets', expect: ['targets: 0 under 44'] },
      // a tooltip path is drawn inline where there is no hover
      { name: 'paths inline', check: 'paths', expect: ['change paths (list): inline'] },
    ],
  })),
  ...[768, 1024].map((w) => ({
    id: 'shells-adaptive--overview-changes',
    name: `touch targets ${w}`,
    args: `width:${w}px`,
    touch: true,
    steps: [
      { name: 'the table with its sort header', check: 'targets', expect: ['targets: 0 under 44'] },
      { name: 'open an entry to its changes', click: '.av-ovt-entry .av-ovt-x' },
      { name: 'the change rows', check: 'targets', expect: ['targets: 0 under 44'] },
      { name: 'paths inline', check: 'paths', expect: ['change paths (overview): inline'] },
    ],
  })),
  // T-20: the minimap and the resizers are off at 768 (no room) and on a coarse pointer, as today on a wide fine one
  {
    id: 'shells-adaptive--operation',
    name: 'minimap and resizers 768 fine',
    args: 'width:768px',
    touch: false,
    steps: [{ name: 'none', check: 'resizers', expect: ['-- resizers: none', '-- minimap: standard'] }],
  },
  {
    id: 'shells-adaptive--operation',
    name: 'minimap and resizers 1440 touch',
    touch: true,
    steps: [
      { name: 'wide', resize: 1440 },
      { name: 'none', check: 'resizers', expect: ['-- resizers: none', '-- minimap: standard'] },
      { name: 'regions', check: 'regions', expect: ['outline: docked', 'sheet: docked'] },
    ],
  },
  {
    id: 'shells-adaptive--operation',
    name: 'minimap and resizers 1440 fine',
    touch: false,
    steps: [
      { name: 'wide', resize: 1440 },
      {
        name: 'as today',
        check: 'resizers',
        expect: ['resizer drawn: .av-sb-resize', 'resizer drawn: .av-ex-resize', '-- minimap: preview'],
        forbid: ['-- resizers: none'],
      },
    ],
  },
  // The two Lows of Phase 3's verification (R-08, D-21, § Overlays):
  // in the phone peek Tab never enters the sheet's clipped content nor its resizer; the grab and the tab row stay in the order
  {
    id: 'shells-adaptive--operation',
    name: 'peek tab order 390',
    args: 'width:390px',
    steps: [
      {
        name: 'Tab from the grab',
        from: '.av-expane .av-sheet-grab',
        tabs: 8,
        forbid: ['clipped content', '[resizer]', '.av-ex-resize'],
      },
    ],
  },
  // when the opener is hidden after a width change, Escape returns the focus to the shell's root, not to the body
  {
    id: 'shells-adaptive--operation',
    name: 'focus returns to the root when the opener is gone',
    steps: [
      { name: 'phone', resize: 390 },
      { name: 'the grab opens the sheet', click: '.av-expane .av-sheet-grab' },
      { name: 'open', check: 'regions', expect: ['sheet: bottom open'] },
      { name: 'wider: the grab is gone', resize: 768 },
      { name: 'Escape', key: 'Escape' },
      { name: 'the focus', check: 'focus', expect: ['-- focus: root'], forbid: ['-- focus: body'] },
    ],
  },
  // api-viewer-next#008 Phase 6 (design.md T-15; R-01): 320 px wide, 700 px high, every layout (the Sidebar's Operation and Changes,
  // Stacked, the Embedded stories) with nothing wider than the shell. The shell follows the page's width (`resize`). The Embedded
  // stories (stories/shells/adaptive.stories.ts, Phase 6) are an embed with its examples in a panel beside the lines (the fixed
  // 380 px column of analysis F7 must adapt): `Embedded` the documentation of an operation, `EmbeddedChanges` its changes.
  ...['operation', 'changes', 'stacked', 'stacked-single', 'embedded', 'embedded-changes'].map((story) => ({
    id: `shells-adaptive--${story}`,
    name: '320 x 700',
    // Stacked: the open entry's lines hold an empty column layer or not, by when its first width came
    ...(story === 'stacked' || story === 'stacked-single' ? { omit: '.av-stk-b' } : {}),
    // the Overview hidden behind an open entry: its virtual rows depend on when it was last laid out
    ...(story === 'changes' ? { omit: '.av-overview' } : {}),
    steps: [
      { name: 'resize 320 x 700', resize: 320, height: 700 },
      { name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
    ],
  })),
  // Phase 6 (design.md § Stories: Embedded at 390, 768, 1100): the panel under the lines below 900 px, 320 px wide at
  // 900-1199; nothing wider than the embed
  ...['embedded', 'embedded-changes'].flatMap((story) =>
    [390, 768, 1100].map((w) => ({
      id: `shells-adaptive--${story}`,
      name: `${w}`,
      args: `width:${w}px`,
      steps: [{ name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] }],
    })),
  ),
  // api-viewer-next#008 Phase 7 (design.md T-21; R-10): the edge of the desktop layout. At 1200 px the shell is the desktop one
  // (the outline docked, the examples column docked, no compact bar); at 1199 px the compact bar is on, the outline stays docked (the rail is the
  // user's fold) and the examples are a closed side sheet
  {
    id: 'shells-adaptive--operation',
    name: '1200 is the desktop layout',
    args: 'width:1200px',
    steps: [
      { name: 'regions', check: 'regions', expect: ['outline: docked', 'sheet: docked', 'compact bar: off', 'inert: none', 'scrim: off'] },
      { name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
      { name: 'docked', check: 'docked' },
    ],
  },
  {
    id: 'shells-adaptive--operation',
    name: '1199 is the compact bar and the closed side sheet',
    args: 'width:1199px',
    steps: [
      {
        name: 'regions',
        check: 'regions',
        expect: ['outline: docked', 'sheet: side closed', 'compact bar: on', 'inert: none', 'scrim: off'],
      },
      { name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
      { name: 'docked', check: 'docked' },
    ],
  },
  {
    id: 'shells-examples--links-stacked',
    steps: [{ name: 'Links tab pressed', click: '.av-stk-ex [role="tab"][data-tab="links"]' }],
  },
  // T-40 (task 007): the History tab pressed, a row viewed, Diff, the before picker set to v1.4.0, the sides swapped,
  // back to the current version (the last snapshot is the normal view with the History tab)
  {
    id: 'shells-history--tab-normal',
    name: 'history-list',
    steps: [
      { name: 'History tab pressed', click: '.av-expane [role="tab"][data-tab="history"]' },
      { name: 'v1.5.0 viewed', click: '.av-expane li.av-hs-i[data-v="v1.5.0"] .av-hs-main' },
      { name: 'Diff', click: '.av-hb [role="radio"][data-mode="diff"]' },
      { name: 'before picker opened', click: '.av-hb-pick[data-side="before"]' },
      { name: 'v1.4.0 picked', click: '#lb-layer .av-hb-opt[data-id="v1.4.0"]' },
      { name: 'swapped', click: '.av-hb-swap' },
      { name: 'back to the current version', click: '.av-hb-exit' },
    ],
  },
  // api-viewer-next#008 Phase 8 (design.md T-29, T-37): history on the narrow shells. Stories (stories/shells/adaptive.stories.ts):
  // `HistoryView` (v1.5.0 viewed), `HistoryDiff` (v1.5.0 → the current version), `HistoryTab` (Examples | Links | History).
  // Checks (page.js): `hbar` (the history bar's rows by their top, the pickers' row and widths, the exit as a label or an
  // icon, the status shown and not clipped or for screen readers only, an open picker's list as wide as the pickers' row
  // or its own width, the compact changes row under the bar); `hrows` (the History tab's rows, their height, the Diff
  // icons shown without hover).
  // T-29 below 640 px the bar is two rows (chip, View | Diff and the exit's icon; then the pickers sharing their row); at
  // 768 one wrapped bar with Close (the status is empty once shown: #007 UI text pass); nothing wider than the shell; light and dark
  ...['history-view', 'history-diff'].flatMap((story) =>
    [390, 768].flatMap((w) =>
      ['light', 'dark'].map((theme) => ({
        id: `shells-adaptive--${story}`,
        name: `${w} ${theme}`,
        args: `width:${w}px`,
        ...(theme === 'dark' ? { globals: 'theme:dark' } : {}),
        steps: [
          {
            name: 'the bar',
            check: 'hbar',
            expect:
              w < 640
                ? [
                    'history bar: 2 rows',
                    'row 1: chip, View | Diff, exit',
                    'row 2: pickers',
                    'pickers: a full row of their own',
                    'exit: label',
                    'status: for screen readers only',
                    ...(story === 'history-diff' ? ['pickers: two equal halves', 'changes row: under the bar'] : []),
                  ]
                : ['exit: label', 'status: for screen readers only'],
            forbid: ['! status clipped', '! picker label clipped'],
          },
          { name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
        ],
      })),
    ),
  ),
  // T-29 the narrowest phones (fix cycle 1, F2): 320 and 360 nothing clipped (no `current` badge since the #007 UI text pass)
  ...[320, 360].map((w) => ({
    id: 'shells-adaptive--history-diff',
    name: `${w}`,
    args: `width:${w}px`,
    steps: [
      {
        name: 'the bar',
        check: 'hbar',
        expect: ['history bar: 2 rows', 'pickers: two equal halves'],
        forbid: [
          '! picker label clipped "before"',
          '! picker label clipped "after"',
          '! picker label clipped "v',
          ...(w === 360 ? ['! picker label clipped'] : []),
        ],
      },
      { name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
    ],
  })),
  // T-29 a picker's list: as wide as the pickers' row below 640 px, its own width at 768; an option picks
  ...[390, 768].map((w) => ({
    id: 'shells-adaptive--history-diff',
    name: `picker list ${w}`,
    args: `width:${w}px`,
    steps: [
      { name: 'before picker', click: '.av-hb-pick[data-side="before"]' },
      {
        name: 'the list',
        check: 'hbar',
        expect: [w < 640 ? "list: as wide as the pickers' row" : 'list: its own width'],
        forbid: ["! list past the page's right edge"],
      },
      { name: 'v1.4.0 picked', click: '#lb-layer .av-hb-opt[data-id="v1.4.0"]' },
      { name: 'the bar', check: 'hbar', expect: w < 640 ? ['history bar: 2 rows', 'pickers: two equal halves'] : ['exit: label'] },
    ],
  })),
  // T-29 the History tab in the phone's peek opens the sheet on History (D-08); at 768 the panel button's side sheet
  {
    id: 'shells-adaptive--history-tab',
    name: 'History tab in the peek 390',
    args: 'width:390px',
    steps: [
      { name: 'peek', check: 'regions', expect: ['sheet: bottom peek 88'] },
      { name: 'History tab in the peek', click: '.av-expane [role="tab"][data-tab="history"]' },
      { name: 'open on History', check: 'regions', expect: ['sheet: bottom open', 'inert: outline, main'] },
      { name: 'the rows', check: 'hrows', expect: ['history rows: 3, 48 px high'] },
      { name: 'v1.5.0 viewed', click: '.av-expane li.av-hs-i[data-v="v1.5.0"] .av-hs-main' },
      { name: 'Escape', key: 'Escape' },
      { name: 'the bar', check: 'hbar', expect: ['history bar: 2 rows', 'exit: label'] },
      { name: 'fits', check: 'fits', expect: ['fits: page 0 · root 0 · panes 0'] },
    ],
  },
  {
    id: 'shells-adaptive--history-tab',
    name: 'History tab in the side sheet 768',
    args: 'width:768px',
    steps: [
      { name: 'panel', click: '.av-tb-panel' },
      { name: 'History tab', click: '.av-expane [role="tab"][data-tab="history"]' },
      { name: 'open on History', check: 'regions', expect: ['sheet: side open'] },
      { name: 'the rows', check: 'hrows', expect: ['history rows: 3, 48 px high'] },
    ],
  },
  // T-29 touch: the bar's buttons, the History tab's rows and their Diff icons are 44 px targets; the icons show without hover
  ...[390, 768].map((w) => ({
    id: 'shells-adaptive--history-diff',
    name: `touch targets ${w}`,
    args: `width:${w}px`,
    touch: true,
    steps: [
      { name: 'the bar', check: 'targets', expect: ['targets: 0 under 44'] },
      { name: 'the bar', check: 'hbar', expect: w < 640 ? ['history bar: 2 rows', 'pickers: two equal halves'] : ['exit: label'] },
    ],
  })),
  ...[390, 768].map((w) => ({
    id: 'shells-adaptive--history-tab',
    name: `touch targets ${w}`,
    args: `width:${w}px`,
    touch: true,
    steps: [
      ...(w < 640 ? [] : [{ name: 'panel', click: '.av-tb-panel' }]),
      { name: 'History tab', click: '.av-expane [role="tab"][data-tab="history"]' },
      { name: 'the rows', check: 'hrows', expect: ['history rows: 3, 48 px high', 'Diff icons shown: 2 of 2'] },
      { name: 'the sheet', check: 'targets', expect: ['targets: 0 under 44'] },
    ],
  })),
  // T-37 the bar's status in a narrow main column (merge gap): at 1200 and 1280 the docked desktop layout leaves the entry
  // pane narrow; the status takes a line of its own rather than shrinking to "C…"
  ...[1200, 1280].flatMap((w) =>
    ['history-view', 'history-diff'].map((story) => ({
      id: `shells-adaptive--${story}`,
      name: `status not clipped ${w}`,
      args: `width:${w}px`,
      steps: [{ name: 'the bar', check: 'hbar', expect: ['status: shown, not clipped'], forbid: ['! status clipped'] }],
    })),
  ),
]
