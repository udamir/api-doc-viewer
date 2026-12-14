import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite-plus'

// the files Biome used to check: sources, tests, scripts, the docs portal's demo and examples, the story generators and the root configs; the
// generated fixtures and stories, the e2e input documents, the perf benches and the agent files are left as they are
const ignorePatterns = [
  '.claude/',
  '.github/',
  '.storybook/',
  // the portal's pages and config; its demo and example corpus (TypeScript) are checked
  'docs/*',
  '!docs/.vitepress/',
  'docs/.vitepress/*',
  '!docs/.vitepress/examples/',
  '!docs/.vitepress/theme/',
  'docs/.vitepress/theme/*',
  '!docs/.vitepress/theme/demo/',
  'test/e2e/specs/',
  'temp/',
  'stories/*/',
  // the story generators are checked
  '!stories/scripts/',
  'test/perf/',
  'test/ui/__snapshots__/',
  'test/ui/__shots__/',
  '*.json',
  '*.css',
  '*.md',
  '*.html',
  '*.yaml',
  '*.yml',
  '*.txt',
  '*.sh',
]

/**
 * dist/api-doc-viewer.worker-inline.js: the built worker (one self-contained module with no import or export, so it
 * also runs as a classic worker) as a string, and the factory of Blob workers made of it. Opt-in through the
 * `api-doc-viewer/worker-inline` export: a sandboxed frame (origin null) can start a worker only from a blob: URL.
 */
function writeInlineWorker() {
  const source = readFileSync('dist/api-doc-viewer.worker.js', 'utf8')
  if (/^\s*(import|export)\s/m.test(source)) throw new Error('the worker build has import or export lines: it cannot be inlined')
  writeFileSync(
    'dist/api-doc-viewer.worker-inline.js',
    `import { setWorkerFactory } from './api-doc-viewer.js'
/** the worker's source text */
export const workerSource = ${JSON.stringify(source)}
/**
 * a worker made of workerSource from a blob: URL, the URL revoked once it answered or failed. A classic worker: the
 * source has no import or export, and a module worker from a blob: URL does not start in a sandboxed (origin null) frame
 */
export function inlineWorker() {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }))
  const w = new Worker(url)
  const revoke = () => URL.revokeObjectURL(url)
  w.addEventListener('message', revoke, { once: true })
  w.addEventListener('error', revoke, { once: true })
  return w
}
/** every session made without its own worker option uses inlineWorker */
export function useInlineWorker() {
  setWorkerFactory(inlineWorker)
}
`,
  )
  writeFileSync(
    'dist/api-doc-viewer.worker-inline.d.ts',
    `/** the worker's source text (the package's worker file, inlined) */
export declare const workerSource: string
/** a classic worker made of workerSource from a blob: URL (it starts in a sandboxed, origin-null frame) */
export declare function inlineWorker(): Worker
/** shorthand: setWorkerFactory(inlineWorker): every session made without its own worker option uses it */
export declare function useInlineWorker(): void
`,
  )
}

/**
 * dist/api-doc-viewer.styles.js (`api-doc-viewer/styles`): the stylesheet as text and as one constructable sheet shared
 * by every shadow root, for hosts that mount the viewer in a shadow root (where a stylesheet linked in the document does
 * not apply) or whose bundler injects imported CSS into the document
 */
function writeStyles() {
  const css = readFileSync('dist/api-doc-viewer.css', 'utf8').replace(/\n\/\*# sourceMappingURL=\S+\s*\*\/\s*$/, '\n')
  writeFileSync(
    'dist/api-doc-viewer.styles.js',
    `/** the viewer's stylesheet (dist/api-doc-viewer.css) as text */
export const styleText = ${JSON.stringify(css)}
let sheet
/** the stylesheet as one constructable sheet, made on the first call and shared by every root */
export function styleSheet() {
  if (!sheet) {
    sheet = new CSSStyleSheet()
    sheet.replaceSync(styleText)
  }
  return sheet
}
/** adopt the stylesheet in a shadow root (once; the root's other adopted sheets are kept) */
export function adoptStyles(root) {
  const s = styleSheet()
  if (!root.adoptedStyleSheets.includes(s)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, s]
}
`,
  )
  writeFileSync(
    'dist/api-doc-viewer.styles.d.ts',
    `/** the viewer's stylesheet (dist/api-doc-viewer.css) as text */
export declare const styleText: string
/** the stylesheet as one constructable sheet, made on the first call and shared by every root */
export declare function styleSheet(): CSSStyleSheet
/** adopt the stylesheet in a shadow root (once; the root's other adopted sheets are kept) */
export declare function adoptStyles(root: ShadowRoot | Document): void
`,
  )
}

export default defineConfig({
  // Storybook's builder loads this config: relative asset paths, module workers (the comparison worker, the examples'
  // generators), the build target and source maps of storybook-static
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },

  // the library (vp pack): the viewer without the demo into dist/. Engines and converters are dependencies; on the page
  // they are bare imports the consumer's bundler resolves (used only with `worker: false`). The comparison worker is a
  // second build, one self-contained module with the engines inside, dist/api-doc-viewer.worker.js, that the entry loads
  // with `new URL('./api-doc-viewer.worker.js', import.meta.url)`; it loads only when a document is opened. Minified like
  // a Vite library build: names and syntax, not whitespace, and no JSDoc comments
  pack: [
    {
      // api-doc-viewer/detect: the headless detection (no DOM, no worker, no stylesheet)
      entry: { 'api-doc-viewer': 'src/index.ts', 'api-doc-viewer.detect': 'src/detect/index.ts' },
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      clean: false,
      sourcemap: true,
      minify: { compress: true, mangle: true, codegen: { removeWhitespace: false } },
      css: { fileName: 'api-doc-viewer.css', minify: true },
      dts: { sourcemap: false },
      hooks: {
        // the declarations ship without a map: drop the map comment the source-mapped build adds to them
        'build:done': () => {
          for (const f of ['dist/api-doc-viewer.d.ts', 'dist/api-doc-viewer.detect.d.ts'])
            writeFileSync(f, readFileSync(f, 'utf8').replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n'))
          writeStyles()
        },
      },
      deps: { neverBundle: [/^(api-smart-diff|diff|graphql|gqlapi|marked|protoapi|yaml)(\/|$)/] },
      outputOptions: { comments: { legal: true, annotation: true, jsdoc: false } },
      alias: { './spawn': fileURLToPath(new URL('./src/worker/spawn.lib.ts', import.meta.url)) },
    },
    {
      entry: { 'api-doc-viewer.worker': 'src/worker/compare.worker.ts' },
      format: 'esm',
      platform: 'browser',
      target: 'es2022',
      clean: false,
      // no source map: it would be most of the package (the engines inside)
      sourcemap: false,
      minify: { compress: true, mangle: true, codegen: { removeWhitespace: false } },
      dts: false,
      deps: { alwaysBundle: [/.*/], onlyBundle: false },
      outputOptions: { codeSplitting: false, comments: { legal: true, annotation: true, jsdoc: false } },
      // api-doc-viewer/worker-inline: the worker's text in a module, for frames that start workers only from blob: URLs
      hooks: { 'build:done': () => writeInlineWorker() },
    },
  ],

  // unit: node (formats, core, lines model, worker handler); dom: happy-dom (LinesView, EntryStack, viewer lifecycle)
  test: {
    // one graphql instance: gqlapi is inlined so it uses the same graphql module as the code under test
    server: { deps: { inline: ['gqlapi'] } },
    // `pnpm test:coverage`: V8 coverage of the package's sources into temp/coverage (not run by `pnpm test`)
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'json-summary', 'json'],
      reportsDirectory: 'temp/coverage',
    },
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'], exclude: ['test/unit/dom/**'], environment: 'node' } },
      { extends: true, test: { name: 'dom', include: ['test/unit/dom/**/*.test.ts'], environment: 'happy-dom' } },
    ],
  },

  // Oxfmt, set to the style of the code (formerly Biome's formatter settings)
  fmt: {
    ignorePatterns,
    printWidth: 140,
    tabWidth: 2,
    useTabs: false,
    singleQuote: true,
    semi: false,
    trailingComma: 'all',
    arrowParens: 'always',
    bracketSpacing: true,
  },

  // Oxlint: its default correctness rules plus the counterparts of the Biome recommended rules this code relied on
  lint: {
    ignorePatterns,
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    categories: { correctness: 'error' },
    rules: {
      'vite-plus/prefer-vite-plus-imports': 'error',
      // the Biome rules that were turned off
      'no-control-regex': 'off',
      'no-cond-assign': 'off',
      // Oxlint correctness rules that Biome's recommended set does not have: the code uses these forms on purpose
      // (ternaries as statements, `new Array(n)` preallocation, `/^x/.test` beside other regexes, `const self = this`)
      'no-unused-expressions': 'off',
      'unicorn/no-new-array': 'off',
      'unicorn/prefer-string-starts-ends-with': 'off',
      'typescript/no-this-alias': 'off',
      // `for (const k of [...map.keys()])`: a snapshot, the loop changes the collection
      'unicorn/no-useless-spread': 'off',
      // the Biome rule that was lowered to a warning
      'no-shadow-restricted-names': 'warn',
      // Biome recommended rules (style, complexity, suspicious) that have an Oxlint counterpart: warnings, as in Biome
      'no-sequences': 'warn',
      'no-useless-concat': 'warn',
      'prefer-const': 'warn',
      'no-var': 'warn',
      'no-useless-rename': 'warn',
      'no-useless-constructor': 'warn',
      'no-useless-catch': 'warn',
      'no-case-declarations': 'warn',
      'no-prototype-builtins': 'warn',
      'no-self-compare': 'warn',
      'no-empty': 'warn',
      'no-unused-vars': 'warn',
      'typescript/consistent-type-imports': 'warn',
      'typescript/no-extra-non-null-assertion': 'warn',
      'typescript/no-inferrable-types': 'warn',
      'typescript/prefer-optional-chain': 'warn',
      'unicorn/no-unnecessary-await': 'warn',
    },
  },
})
