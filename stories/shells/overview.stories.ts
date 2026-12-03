import type { Meta, StoryObj } from '@storybook/html-vite'
import { overviewStory } from './lib'

// The main shell's overview page (the sidebar's title): the document's head and its endpoints table, grouped as the
// sidebar groups, under its change filters; an entry opened to its changes (a comparison) or its description.
const meta: Meta = {
  title: 'Shells/Overview',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'The overview page: the head and the endpoints table (name, method, path, query, description, changes).' } },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: Parameters<typeof overviewStory>[0]): StoryObj => ({ render: (_a, { globals }) => overviewStory(o, globals) })

export const OpenApiDocs = story({ example: 'docs-openapi', diff: false })
export const OpenApiDocsPaths = story({ example: 'docs-openapi', diff: false, grouping: 'path' })
export const OpenApiDocsFlat = story({ example: 'docs-openapi', diff: false, grouping: 'flat' })
export const OpenApiChangesFlat = story({ example: 'openapi', diff: true, grouping: 'flat' })
export const OpenApiChanges = story({ example: 'openapi', diff: true })
export const OpenApiChangesExpanded = story({ example: 'openapi', diff: true, open: ['Info for a specific pet', 'Create a pet'] })
export const OpenApiChangesAll = story({ example: 'openapi', diff: true, filter: { changedOnly: false } })
export const OpenApiChangesBreaking = story({ example: 'openapi', diff: true, filter: { severities: ['breaking'] }, open: ['List pets'] })
export const OpenApiChangesDark = story({ example: 'openapi', diff: true, open: ['Info for a specific pet'], theme: 'dark' })
export const OpenApiDocsDark = story({ example: 'docs-openapi', diff: false, theme: 'dark' })
export const AsyncApi = story({ example: 'asyncapi', diff: true, open: [] })
export const AsyncApiChannels = story({ example: 'asyncapi', diff: true, grouping: 'channel' })
export const GraphQl = story({ example: 'graphql', diff: true })
export const GraphQlDocs = story({ example: 'docs-graphql', diff: false })
export const Protobuf = story({ example: 'proto', diff: true })
export const ProtobufDocs = story({ example: 'docs-proto', diff: false })
export const JsonSchema = story({ example: 'jsonschema', diff: true })
export const OpenApiChangesBySeverity = story({ example: 'openapi', diff: true, sort: { col: 'changes', dir: 'asc' } })
export const OpenApiDocsByNameDesc = story({ example: 'docs-openapi', diff: false, sort: { col: 'name', dir: 'desc' } })
export const GeneratedByPath = story({ example: 'big-300', diff: true, sort: { col: 'path', dir: 'asc' } })
