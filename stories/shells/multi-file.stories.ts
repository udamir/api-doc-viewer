import type { Meta, StoryObj } from '@storybook/html-vite'
import { embedStory, layoutStory, overviewStory, sidebarStory } from './lib'

// Several documents in one viewer (a workspace): two OpenAPI files sharing a library of schemas by `$ref`, an AsyncAPI
// file (renamed between the versions), a Protobuf file, a file removed and one added. Each file a group in the sidebar
// (its row), in the stack (its band) and in the overview (the files table, the endpoints grouped by file).
const meta: Meta = {
  title: 'Shells/Multi-file',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'A workspace of several files: one session, each file a group; documentation and two sets compared.' } },
  },
  tags: ['!autodocs'],
}
export default meta

type O = Parameters<typeof layoutStory>[0]
const view = (o: Partial<O>): StoryObj => ({
  render: (_a, { globals }) => layoutStory({ example: 'multi', diff: true, sidebar: true, pane: 'single', examples: 'style', ...o }, globals),
})

/** the workspace's overview: the files table, the endpoints grouped by file */
export const Documentation: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi', diff: false }, globals) }
export const Comparison: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi', diff: true }, globals) }
export const ComparisonDark: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi', diff: true, theme: 'dark' }, globals) }
/** an operation whose schema lives in another file (common.yaml): drawn in place, its changes with it */
export const CrossFileReference = view({ entry: 'petstore:GET /pets/{petId}' })
/** a file's own overview: its title, status and changes, its document entry first, then its entries */
export const FileOverview = view({ file: 'events' })
/** a Protobuf file's overview: its syntax, package, imports and options in the head */
export const FileOverviewProtobuf = view({ file: 'shop', diff: false })
export const FileOverviewLibrary = view({ file: 'common' })
export const StackedComparison = view({ pane: 'stacked', sidebar: false })
export const StackedDocumentation = view({ pane: 'stacked', sidebar: false, diff: false })
export const Sidebar: StoryObj = { render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: true, filter: { changedOnly: false } }, globals) }
export const SidebarDocumentation: StoryObj = { render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: false }, globals) }
/** the embed of one file (`events#`) and of an address into another (`common#/components/schemas/Pet`) */
export const EmbedFile: StoryObj = { render: (_a, { globals }) => embedStory({ example: 'multi', diff: true, pointer: 'events#' }, globals) }
export const EmbedAddress: StoryObj = {
  render: (_a, { globals }) => embedStory({ example: 'multi', diff: true, pointer: 'common#/components/schemas/Pet' }, globals),
}
/** the search in the content of every file: matches under their entries and files */
export const SearchAcrossFiles: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: true, query: 'kind', filter: { changedOnly: false } }, globals),
}
export const SearchDocumentation: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: false, query: 'pet' }, globals),
}
/** the search's tabs: the entries' names, the structure, the annotations */
export const SearchTitleTab: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: true, query: 'pet', tab: 'title' }, globals),
}
export const SearchSchemaTab: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: true, query: 'pet', tab: 'schema' }, globals),
}
export const SearchAnnotationTab: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: true, query: 'pet', tab: 'annotation' }, globals),
}
export const SearchAnnotationTabDark: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi', diff: true, query: 'pet', tab: 'annotation', theme: 'dark' }, globals),
}
