import type { Meta, StoryObj } from '@storybook/html-vite'
import { type EmbedStory, embedStory } from './lib'

// The embedded shell: what one JSON pointer addresses, lines only.
const meta: Meta = {
  title: 'Shells/Embed',
  parameters: { layout: 'fullscreen', docs: { description: { component: 'The embedded shell, `createEmbed`: one pointer, lines only.' } } },
  tags: ['!autodocs'],
}
export default meta

const story = (o: EmbedStory): StoryObj => ({ render: (_a, { globals }) => embedStory(o, globals) })

export const OpenApiOperationChanges = story({ example: 'openapi', diff: true, pointer: '#/paths/~1pets/post' })
export const OpenApiOperation = story({ example: 'docs-openapi', diff: false, pointer: '#/paths/~1pets/post' })
export const OpenApiSchema = story({ example: 'docs-openapi', diff: false, pointer: '#/components/schemas/Pet' })
export const OpenApiProperty = story({ example: 'docs-openapi', diff: false, pointer: '#/components/schemas/Pet/properties/category' })
export const OpenApiWholeDocument = story({ example: 'docs-openapi', diff: false, pointer: '#' })
// examples 'sidebar' (the export keeps its earlier name, 'panel', so the story id and its UI baselines stay)
export const OpenApiWithExamplesPanel: StoryObj = {
  ...story({ example: 'docs-openapi', diff: false, pointer: '#/paths/~1pets/post', examples: 'sidebar' }),
  name: 'Open API with examples sidebar',
}
// the whole document with examples 'sidebar': a column in each open entry (the stack's)
export const OpenApiWholeDocumentWithExamples = story({ example: 'docs-openapi', diff: false, pointer: '#', examples: 'sidebar', height: 'fill' })
export const AsyncApiMessageChanges = story({ example: 'asyncapi', diff: true, pointer: '#/components/messages/UserSignedUp' })
export const AsyncApiPayload = story({ example: 'asyncapi', diff: false, pointer: '#/components/messages/UserSignedUp/payload' })
export const GraphQlType = story({ example: 'docs-graphql', diff: false, pointer: '#/components/objects/Book' })
export const GraphQlField = story({ example: 'graphql', diff: true, pointer: '#/components/objects/Book/methods/author' })
export const ProtobufRpcChanges = story({ example: 'proto', diff: true, pointer: '#/services/shop.v1.Shop/methods/GetOrder' })
export const ProtobufMessageField = story({ example: 'docs-proto', diff: false, pointer: '#/components/messages/shop.v1.Order/properties/items' })
export const JsonSchemaDefinition = story({ example: 'jsonschema', diff: false, pointer: '#/$defs/Order' })
export const MissingPointer = story({ example: 'docs-openapi', diff: false, pointer: '#/components/schemas/Nope' })
// heights: in the page's flow the embed is as tall as its lines up to maxHeight (the default 'auto'), or fills its host
export const ShortNodeAutoHeight = story({ example: 'docs-openapi', diff: false, pointer: '#/components/schemas/Pet/properties/name' })
export const LongEntryMaxHeight = story({ example: 'docs-openapi', diff: false, pointer: '#/paths/~1pets/post', maxHeight: 320 })
export const FillsItsHost = story({ example: 'docs-openapi', diff: false, pointer: '#/paths/~1pets/post', height: 'fill' })
// the Links tab beside the examples column (`showLinks`): a click is a `link` event of kind 'usage'
export const OpenApiWithLinks = story({
  example: 'docs-openapi',
  diff: false,
  pointer: '#/paths/~1pets/post',
  examples: 'sidebar',
  showLinks: true,
  sideTab: 'links',
})
