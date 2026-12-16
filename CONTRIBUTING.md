# Contributing

The library lives in `src/`, its documentation portal (with the demo and the example corpus) in `docs/`, its stories in
`stories/` and every test, check, fixture generator and benchmark in `test/`. Node.js 22 or newer and pnpm for
development (the published package needs Node.js 18 or newer).

## Toolchain and commands


The toolchain is [Vite+](https://viteplus.dev) (`vp`, the `vite-plus` devDependency): Vitest, Oxlint and Oxfmt, `vp pack` for the library and `vpx` for the TypeScript scripts. Storybook and VitePress keep their own CLIs (on the Vite that Vite+ provides).

```bash
pnpm install
pnpm dev            # the documentation portal with the demo: http://localhost:5173/api-doc-viewer/demo
pnpm storybook      # http://localhost:6006
pnpm test           # unit and DOM tests (Vitest, through Vite+: vp test)
pnpm test:ui        # UI regression: every story's rendered DOM against test/ui/__snapshots__
pnpm test:a11y      # accessibility: axe-core (WCAG 2.2 AA) over the shell stories
pnpm verify         # typechecks, every fixture and story regenerated, every headless check
pnpm lint           # vp check: Oxfmt format check and Oxlint (pnpm format to format)
pnpm build:lib      # the package into dist/ (vp pack)
```

| Script | What it does |
| --- | --- |
| `pnpm test` | Vitest (`vp test`): the stylesheets' scope (prefixed classes, every rule starting at a root), format adapters against every e2e spec, core helpers, the line text form used by fixtures and tests, the layout cache, the entry-lines pipeline, the viewer's pure parts, pointer resolution and node lines per format (node); the scroller (position, wheel, keys, chaining, the minimap's buckets, markers, thumb and ARIA), LinesView and EntryStack windowing, anchoring, entries past the browser's height limit, toggles, release and listener cleanup, the session, the shells' layout axes, the embed per format, the sidebar, the examples block and the custom element's attributes (happy-dom) |
| `pnpm test:coverage` | The same tests with V8 coverage of `src/` (`@vitest/coverage-v8`): a summary on the console, `coverage-summary.json` and `coverage-final.json` in `temp/coverage` |
| `pnpm verify` | Typechecks (sources, scripts and tests, stories), regenerates the e2e and real-document fixtures with the viewer's own pipeline, runs `check`, `check:lines` and `check:e2e`. The fixtures are committed: `git diff stories/fixtures` shows exactly what output changed, and CI fails when they differ |
| `pnpm check` | Every example of the corpus (`docs/.vitepress/examples/`) through the worker's request handler: conversion, comparison, diff index, outlines, a slice and a row model for every entry, reachability of every change, timings |
| `pnpm check:e2e` | The e2e fixtures against `test/e2e/expect.json` and the invariant that every counted change has a line; known exceptions are listed in `test/e2e/known-invariant-violations.json` (a new one fails, a fixed one must be removed) |
| `pnpm perf` | The rendering benchmark in Chrome on the portal's demo page (the built portal, `pnpm docs:build`, served at its base path; `BASE=<url>` a running one): load, open, scroll, toggles, expand / collapse, single and stacked, `throttle=4` for a slower CPU). `npx vpx test/perf/overview-requests.ts` times the overview's worker requests (facts, change lists, locate) on the generated 6,000-operation comparison. Also `test/perf/compare-builds.mjs` (the huge PUT: first lines, longest task, heap, toggles, with and without a worker, against an older build on `BEFORE_URL` or `BEFORE_PORT`), `test/perf/open-entries.mjs` (time to an entry's first lines, every entry of an example) the Node stage bench `test/perf/pipeline.ts`, and the description word diff in Node and in Chrome (`test/perf/word-diff.ts`, `test/perf/word-diff-browser.ts`; `npx vpx test/checks/word-diff-threshold.ts` re-checks its fallback threshold on every replaced description of the fixtures) |
| `pnpm docs:build` | The VitePress portal into `docs/.vitepress/dist` (the Docs workflow adds Storybook at `/storybook/` and publishes to GitHub Pages); `pnpm docs:preview` serves the build |
| `pnpm test:ui` | UI regression tests over the built Storybook (`test/ui/run.mjs`; builds `storybook-static` first when sources are newer): every story opened in Chrome at the default globals, a stable sample of stories under ten global variants (layout, dark theme, frame and gutter blocks, options list and dropdown, annotations off, examples panel, a combined look), and interaction scenarios (toggles, switches, Show more, folds, dropdowns, stacked entries, the live viewer's entries, next change, expand / collapse all; every line of a windowed pane collected by scrolling it through its scroller). The rendered DOM is normalized to text (sorted classes, roles, aria and data attributes, no ids, no heights, transforms, scroll positions or timings; read through the story canvas and the component frames of `stories/frame.ts`, see [Storybook](https://udamir.github.io/api-doc-viewer/storybook)) and compared with `test/ui/__snapshots__`; a difference prints the changed lines and fails. `--filter <story id part>`, `--only default\|variants\|interactions`, `--jobs N`, `--shots` (screenshots into `test/ui/__shots__`, a report, not compared). Chrome: the installed Google Chrome through the `playwright-core` devDependency (no browser download; `PLAYWRIGHT=<path to playwright-core/index.mjs>` to use another) |
| `pnpm test:scroll` | The fast-scroll regression check (`test/perf/scroll-check.mjs`) over the portal's demo page (`pnpm docs:build` first; `BASE=<url>` a running one): long entries in the single and the stacked pane, worker and `worker: false`, scrolled by real input (large wheel deltas, Page Down spam, End / Home, a scrollbar drag); every animation frame is sampled, and a band without lines over 40 px, a first line moved after scrolling back to the top, or a scrollbar track shorter or taller than its pane fails. `docs=1` also checks the portal's live viewers; `scroll=standard` (or `preview`) runs it with that scrollbar |
| `pnpm test:ui:update` | Writes the baselines of `pnpm test:ui` (with `--filter`, only those cases); review `git diff test/ui` before committing |
| `pnpm test:a11y` | Accessibility audit (`test/a11y/run.mjs`): axe-core through `@axe-core/playwright` over the shell stories in the installed Chrome (each story open, some with one control pressed: an open change list, an open stack item), rules tagged WCAG 2.0 / 2.1 / 2.2 A and AA plus best practices; page-level rules (one main landmark, a page heading, a skip link, regions) are off, since a story is a component, not a page. A scrollbar's target size is an accepted exception (WCAG 2.5.8 Equivalent: the wheel, touch and keys scroll the same content). Writes `temp/a11y-report.json`; fails on any violation. `--filter <story id part>`, `--no-build` |
| `pnpm build-storybook` | Static Storybook in `storybook-static/` |
| `pnpm stories:e2e` | End-to-end stories: every document under `test/e2e/specs/<family>/<version>/<name>/` through the real engine into `stories/e2e/*` (`--family <name>` to rebuild one family). Coverage against the vendor specifications: [`docs/coverage`](docs/coverage/README.md) |

## Tests, fixtures and `pnpm verify`

- **Unit and DOM tests** (`test/unit/`, DOM ones in `test/unit/dom/` under happy-dom): `pnpm test`.
- **Fixtures** are made by the viewer's own pipeline and committed: `test/fixtures/gen-e2e-fixtures.ts` turns every
  document under `test/e2e/specs/<family>/<version>/<name>/` into `stories/fixtures/e2e/`, and
  `test/fixtures/gen-real-fixtures.ts` turns the example corpus (`docs/.vitepress/examples/`) into
  `stories/fixtures/real/`. `pnpm verify` (`test/verify.sh`) regenerates them and the stories made from them, then
  runs every typecheck and headless check; `git diff stories test/e2e` after it shows exactly what output changed, and
  CI fails when the committed files differ from the regenerated ones.
- **Stories** are generated by `stories/scripts/`: `gen-stories.mjs` (`pnpm stories:gen`, the hand-written cases of
  `stories/fixtures/*.json` into `stories/formats/`), `gen-e2e-stories.mjs` (`stories/e2e/`) and
  `gen-real-stories.ts` (`stories/real/`). Generated files say so in their first line; do not edit them.
- **UI regression** (`pnpm test:ui`) compares every story's rendered DOM with `test/ui/__snapshots__`; after an
  intended change, `pnpm test:ui:update` (with `--filter` for some cases) and review `git diff test/ui`.

## Storybook conventions

Every story keeps what it adds apart from the component it shows:

- **The story canvas** is everything a story adds: a muted, checkered background, a caption with a purple **Story** tag
  and the story's title and name, and the story's own scaffolding (its title and note, the source and the line DSL
  beside a case, controls). None of it is part of the component.
- **The component frame** holds each component the story renders (`LinesView`, `EntryStack`, `Viewer`, `Embed`,
  `Sidebar`, `Examples`), on the page's own background, with a dashed outline and a **Component · name** label. The
  toolbar's **Bounds** global (on by default) shows or hides the outlines and labels.

Both only wrap: they set no class or style on the component's elements and take no width from them, so the component
looks exactly as it does on a page. A story wraps each component it renders with `component(el, label)` from
`stories/frame.ts` (the helpers in `stories/lib.ts`, `stories/live.ts` and `stories/shells/lib.ts` already do); the
preview's decorator puts every story on the canvas (`storyCanvas`). The UI regression runner reads through both wrappers
and leaves the caption out (`test/ui/page.js`), so a story's DOM snapshot is the same with or without them.

The toolbar's other globals set the page-wide viewer style (blocks, chevron, options, annotations, examples, and
**Scrollbar**: each component's default, a preview, or the standard bar with ticks), the changes layout and the theme.
The published Storybook is at https://udamir.github.io/api-doc-viewer/storybook/.

## The demo and the README screenshot

The portal's `/demo` page (`docs/.vitepress/theme/demo/`) is the demo: `pnpm dev` serves it, and its URL parameters
(`?worker=0`, `?pane=stacked`, `?examples=sidebar`, `?scroll=standard`, `?hideSchemas=1`, `?stackMaxWidth=`,
`?embed=<pointer>`, `?wordDiff=0`, `?changeMarks=added-removed`, `?history=1` with `?historyDelay=<ms>` (the demo's history provider, `history.ts`), `#example=<id>`) are what the perf and scroll harnesses in `test/perf/` use. `pnpm test:history` (`test/perf/history-check.mjs`) checks history mode on the built portal (the flow, fixed row heights, the focus after exit, switch times). The README's
screenshot (`docs/public/screenshots/changes-{light,dark}.webp`) is made from it:

```bash
pnpm docs:build && node docs/.vitepress/screenshot.mjs
```

## Code map

| Area | Where |
| --- | --- |
| Worker: conversion (YAML, SDL, `.proto`, referenced files), comparison, diff index, slices | `src/worker/handle.ts`, `src/core/diff-index.ts`, `src/core/slice.ts` |
| Worker: an entry's lines built in document order and streamed as store chunks (production cache, cancel, parts on demand) | `src/worker/lines.ts`, `src/worker/protocol.ts`, `src/worker/client.ts` |
| Format adapters: outline, entries, attribution of changes (one lazy chunk each) | `src/formats/*` |
| Row model: an entry's flat rows, references and cycles, stubs | `src/core/rows.ts` |
| Rows → lines: one converter per concern and format | `src/lines/adapters/from-rows/*` |
| One pipeline from slice to lines (viewer and fixtures), in one piece or streamed | `src/lines/entry-lines.ts` |
| Structure step chunk by chunk, independent of picks and folds (runs where the lines are built) | `src/lines/store/structure.ts`, `src/lines/passes.ts` |
| Page: the entry store (columns), the projection (picks, folds, blocks, open state, frames, line views) | `src/lines/store/store.ts`, `src/lines/store/projection.ts` |
| Line sources (worker streams; `Line[]` encoded on the page), components, the windowed lines view | `src/lines/source.ts`, `src/dom/lines-source.ts`, `src/lines/render.ts`, `src/lines/view.ts` |
| The component's own scrolling and its scrollbar, standard or preview (every pane) | `src/lines/scroller.ts`, `src/lines/minimap.ts`, `src/lines/preview.ts` |
| Reference layout of the tests (one pass over `Line[]`) | `src/lines/layout.ts` |
| Viewer shell; stacked display; the overview (its head and endpoints table); pure parts (routing, filters) | `src/dom/viewer.ts`, `src/dom/stack.ts`, `src/dom/viewer/*` |
| Locating a change's line (lines stand for the document pointers they were built from) | `src/worker/lines.ts` (`handleLocate`), `src/lines/adapters/from-rows/context.ts` (`LINE_PTRS`) |
| Navigation sidebar: the component, its folder tree per grouping and format, search and change filters | `src/dom/sidebar.ts`, `src/dom/sidebar-tree.ts` |
| Custom element | `src/dom/element.ts` |
| Documentation portal; its demo page (the demo's toolbar, status bar and style bar, URL parameters) and the example corpus (the documents and generators of the demo, the stories, the tests and the checks) | `docs/`, `docs/.vitepress/theme/demo/`, `docs/.vitepress/examples/` |
| Tests: Vitest specs (`unit/`, DOM ones in `unit/dom/`), shared helpers, the UI regression runner and its baselines, e2e input documents and expectations, headless checks, browser and Node benchmarks | `test/unit/`, `test/helpers/`, `test/ui/`, `test/e2e/`, `test/checks/`, `test/perf/` |
| Fixture generators (`stories/fixtures/e2e` from `test/e2e/specs`, `stories/fixtures/real` from the example corpus) and `pnpm verify` | `test/fixtures/`, `test/verify.sh` |
| Story generators (`stories/formats`, `stories/e2e`, `stories/real`) | `stories/scripts/` |

