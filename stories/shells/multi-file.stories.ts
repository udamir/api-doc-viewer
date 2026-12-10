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

// ------------------------------------------------------------------------------------------------ related files
// The workspaces of docs/.vitepress/examples/multi-relations.ts: files that share, import, extend or split each other.
const rel = (example: string, o: Partial<O> = {}): StoryObj => view({ example, ...o })

/** Protobuf: common/money.proto and common/pagination.proto imported by orders.proto and billing.proto */
export const ProtoSharedOverview: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi-proto-shared', diff: true }, globals) }
/** an rpc whose messages come from the shared files: their changes in place (an enum and a oneof of pagination.proto) */
export const ProtoSharedRpc = rel('multi-proto-shared', { entry: 'proto:rpc:acme.orders.v1.Orders/ListOrders' })
/** a shared file's entry: its declarations */
export const ProtoSharedFile = rel('multi-proto-shared', { entry: 'proto:file:common/pagination.proto' })
/** Protobuf: `import public`, a diamond, a chain of imports and an import of a file not given */
export const ProtoImportsOverview: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi-proto-imports', diff: true }, globals) }
export const ProtoImportsMissing = rel('multi-proto-imports', { entry: 'proto:rpc:acme.catalog.v1.Catalog/SearchProducts' })
/** Protobuf: custom options (extend google.protobuf.FieldOptions) used in another file, proto2 extensions of a message */
export const ProtoExtendOverview: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi-proto-extend', diff: true }, globals) }
export const ProtoExtendOptions = rel('multi-proto-extend', { entry: 'proto:rpc:acme.users.v1.Users/GetUser' })
export const ProtoExtendExtensions = rel('multi-proto-extend', { entry: 'proto:extend:legacy/audit.proto|acme.audit|acme.legacy.Resource' })
/** the shared Protobuf files given one workspace file each: each read alone, its imports not found */
export const ProtoSeparateOverview: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi-proto-separate', diff: true }, globals) }
export const ProtoSeparateRpc = rel('multi-proto-separate', { entry: 'orders:rpc:acme.orders.v1.Orders/ListOrders' })
/** Protobuf: only an imported file changed; a oneof member of the rpc's message reaches those changes through references */
export const ProtoOneofImportsRpc = rel('multi-proto-oneof-imports', { entry: 'proto:rpc:tmc.v1.TraderMetricsService/MetricsMessage' })
/** AsyncAPI messages whose payloads reach the changes of an imported file: a 2.6 message oneOf, 3.0 channel messages and a reply */
export const AsyncApiMessageImports = rel('multi-asyncapi-imports', { entry: 'events:subscribe:trader.metrics' })
export const AsyncApiMessageImportsReply = rel('multi-asyncapi-imports', { entry: 'events-v3:op:receiveMetrics' })
/** OpenAPI and AsyncAPI files sharing common.yaml (schemas) and responses.yaml (parameters, responses) */
export const OpenApiSharedOverview: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi-openapi-shared', diff: true }, globals) }
export const OpenApiSharedDocumentation: StoryObj = {
  render: (_a, { globals }) => overviewStory({ example: 'multi-openapi-shared', diff: false }, globals),
}
export const OpenApiSharedOperation = rel('multi-openapi-shared', { entry: 'orders:GET /orders' })
export const OpenApiSharedLibrary = rel('multi-openapi-shared', { file: 'common' })
export const OpenApiSharedSidebar: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'multi-openapi-shared', diff: true, filter: { changedOnly: false } }, globals),
}
/** OpenAPI: one API over files and folders (path items in paths/*.yaml, a schema per file) */
export const OpenApiSplitOverview: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'multi-openapi-split', diff: true }, globals) }
export const OpenApiSplitStacked = rel('multi-openapi-split', { pane: 'stacked', sidebar: false })

// A file set (every file of a folder by path, with content ids): the roots shown, the files they reference drawn
// inline, a root whose references are missing or leave the repository
export const SetDocumentation: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'set-split', diff: false }, globals) }
export const SetComparison: StoryObj = { render: (_a, { globals }) => overviewStory({ example: 'set-split', diff: true }, globals) }
/** a file set's operation with the examples sidebar: its response body a schema of another file (the search's `$ref` matches) */
export const SetOperationExamples = view({ example: 'set-split', diff: false, entry: 'api/openapi.yaml:GET /pets', examples: 'sidebar' })
export const SetMissingReferences = view({ example: 'set-split', diff: false, entry: 'api/broken.yaml:GET /missing' })
