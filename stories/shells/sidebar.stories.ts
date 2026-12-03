import type { Meta, StoryObj } from '@storybook/html-vite'
import { sidebarStory } from './lib'

// The navigation sidebar on its own (createSidebar), per format and mode: the title as the overview, the grouping
// switch, the search with its filter button (comparisons), the folder tree with one change mark per entry.
const meta: Meta = {
  title: 'Shells/Sidebar',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: '`createSidebar`: folder tree, search, grouping switch and change filters.' } },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: Parameters<typeof sidebarStory>[0]): StoryObj => ({ render: (_a, { globals }) => sidebarStory(o, globals) })

export const OpenApiTags = story({ example: 'docs-openapi', diff: false, grouping: 'tag' })
export const OpenApiPaths = story({ example: 'docs-openapi', diff: false, grouping: 'path' })
export const OpenApiSelected = story({ example: 'docs-openapi', diff: false, grouping: 'tag', selected: 'POST /pets' })
export const OpenApiChangesTags = story({ example: 'openapi', diff: true, grouping: 'tag' })
export const OpenApiChangesPaths = story({ example: 'openapi', diff: true, grouping: 'path' })
export const OpenApiChangesFiltered = story({ example: 'openapi', diff: true, filter: { statuses: ['removed', 'changed'], severities: ['breaking'] } })
export const OpenApiChangesDark = story({ example: 'openapi', diff: true, theme: 'dark' })
export const OpenApiDark = story({ example: 'docs-openapi', diff: false, grouping: 'path', selected: 'GET /pets', theme: 'dark' })
export const AsyncApiKinds = story({ example: 'asyncapi', diff: true, grouping: 'kind' })
export const AsyncApiChannels = story({ example: 'asyncapi', diff: true, grouping: 'channel' })
export const OpenApiFlat = story({ example: 'docs-openapi', diff: false, grouping: 'flat' })
export const OpenApiChangesFlat = story({ example: 'openapi', diff: true, grouping: 'flat' })
export const AsyncApiFlat = story({ example: 'asyncapi', diff: true, grouping: 'flat' })
export const GraphQlFlat = story({ example: 'graphql', diff: true, grouping: 'flat' })
export const ProtobufFlat = story({ example: 'proto', diff: true, grouping: 'flat' })
export const GraphQl = story({ example: 'graphql', diff: true })
export const GraphQlDocs = story({ example: 'docs-graphql', diff: false, selected: 'queries:books' })
export const Protobuf = story({ example: 'proto', diff: true })
export const ProtobufDocs = story({ example: 'docs-proto', diff: false })
export const JsonSchema = story({ example: 'jsonschema', diff: true })
export const JsonSchemaDocs = story({ example: 'docs-jsonschema', diff: false })
