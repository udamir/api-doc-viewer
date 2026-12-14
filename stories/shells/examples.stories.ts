import type { Meta, StoryObj } from '@storybook/html-vite'
import { type LayoutStory, layoutStory } from './lib'

// The viewer's examples axis on the pet store with examples: 'block', 'tab' and 'sidebar', in documentation and in
// both layouts of a comparison, light and dark.
const meta: Meta = {
  title: 'Shells/Examples',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "The viewer's `examples` axis on the pet store with examples (`GET /pets/{petId}`: a named example edited, another renamed). `'block'`: a column beside each section (documentation, inline changes) or a block after it (side by side); `'tab'`: a Schema | Example tab on each Body line; `'sidebar'` (the viewer's default): a column beside the entry, one Before | After | Diff and one JSON | YAML on the row under its heading (or its Examples | Links tabs), for every example. A comparison's example diff follows the lines' layout; it is never counted. `exampleFormat` picks JSON, YAML or a JSON | YAML toggle.",
      },
    },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: Partial<LayoutStory> & Pick<LayoutStory, 'examples'>): StoryObj => ({
  render: (_a, { globals }) =>
    layoutStory({ example: 'openapi-examples', diff: true, sidebar: true, pane: 'single', entry: 'GET /pets/{petId}', ...o }, globals),
})

export const BlockDocumentation = story({ examples: 'block', diff: false })
export const BlockInline = story({ examples: 'block', layout: 'inline' })
export const BlockSideBySide = story({ examples: 'block', layout: 'side-by-side' })
export const BlockDark = story({ examples: 'block', layout: 'inline', theme: 'dark' })
export const TabDocumentation = story({ examples: 'tab', diff: false })
export const TabInline = story({ examples: 'tab', layout: 'inline' })
export const TabSideBySide = story({ examples: 'tab', layout: 'side-by-side' })
export const TabDark = story({ examples: 'tab', layout: 'side-by-side', theme: 'dark' })
export const SidebarDocumentation = story({ examples: 'sidebar', diff: false })
export const SidebarInline = story({ examples: 'sidebar', layout: 'inline' })
export const SidebarSideBySide = story({ examples: 'sidebar', layout: 'side-by-side' })
export const SidebarDark = story({ examples: 'sidebar', layout: 'side-by-side', theme: 'dark' })
/** the array example of `GET /pets`: an item moved, one edited, one added, one removed */
export const SidebarList = story({ examples: 'sidebar', layout: 'inline', entry: 'GET /pets' })
export const BlockList = story({ examples: 'block', layout: 'side-by-side', entry: 'GET /pets' })
/** the viewer's `exampleFormat`: a JSON | YAML toggle that starts on YAML, in the sidebar and in blocks */
export const SidebarYaml = story({ examples: 'sidebar', layout: 'side-by-side', exampleFormat: 'yaml-json' })
export const BlockYamlDocumentation = story({ examples: 'block', diff: false, exampleFormat: 'yaml-json' })

// T-33: the Links stories below have UI baselines (test/ui/cases.mjs adds their interactions).
// The Links tab (`showLinks`) beside the examples, and generated schema examples (`schemaExamples`): an operation's
// schemas, a schema's sections (Uses schemas, Used in operations, Used in schemas), a comparison's per-section marks, long lists (groups, filter, Show more), files, the stacked pane and
// the embed. The big-300 stories leave out the outline: its 300-row tree is not what they show.
const links = (o: Partial<LayoutStory>): StoryObj =>
  story({ examples: 'sidebar', diff: false, showLinks: true, sideTab: 'links', ...o })
/** `POST /pets`: Uses schemas, the schemas it reaches, each at its first use */
export const LinksOperation = links({ entry: 'POST /pets' })
/** the Examples tab first: `Links 5` counted before the tab is opened */
export const LinksOperationExamplesTab = links({ example: 'openapi-examples', entry: 'GET /pets/{petId}', sideTab: 'examples' })
/** schema `Pet`: Uses schemas (Kind, Category, Owner), Used in operations, Used in schemas (none) */
export const LinksSchema = links({ entry: 'schema Pet' })
/** schema `Pet` in a comparison: each section head counts its own changes (`Used in operations 5 · 2 added`) */
export const LinksSchemaCompare = links({ diff: true, entry: 'schema Pet', layout: 'side-by-side' })
/** the same in the dark theme: the two direction accents */
export const LinksSchemaCompareDark = links({ diff: true, entry: 'schema Pet', layout: 'side-by-side', theme: 'dark' })
/** a comparison: links added in the new version are tagged, the section head sums them up */
export const LinksCompare = links({ diff: true, entry: 'POST /pets', layout: 'side-by-side' })
/** a comparison in the dark theme: users of `Error` that the new version drops are struck and tagged */
export const LinksCompareDark = links({ example: 'big-300', sidebar: false, diff: true, entry: 'schema Error', layout: 'side-by-side', theme: 'dark' })
/**
 * a schema used by 295 operations: a filter, Used in operations and Used in schemas, 50 rows, then Show 245 more (an operation's
 * groups by section are in the unit tests: big-300's operations are too long for stable UI baselines)
 */
export const LinksManyUsers = links({ example: 'big-300', sidebar: false, entry: 'schema Error' })
/** a workspace: a user in another file carries its file's badge */
export const LinksFiles = links({ example: 'multi-openapi-shared', entry: 'common:schema Money' })
/** the stacked pane: each open entry's column has the tabs */
export const LinksStacked = links({ example: 'openapi-examples', pane: 'stacked', entry: 'GET /pets/{petId}', sideTab: 'examples' })
/** a schema's generated example (`schemaExamples`), JSON | YAML as for any example */
export const SchemaExamples = story({ examples: 'sidebar', diff: false, entry: 'schema Pet', schemaExamples: true })
