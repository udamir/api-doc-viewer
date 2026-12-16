import type { Meta, StoryObj } from '@storybook/html-vite'
import { DOCS_LINK_RULES } from '../../docs/.vitepress/examples/links-example'
import { type EmbedStory, embedStory, type LayoutStory, layoutStory, sidebarStory } from './lib'

// Links in descriptions (the docs-links example: pets.yaml and orders.proto): ticket ids linked by a host rule (an
// ordinary link with an external icon), schema names in code spans linked to their entry (dotted), in the same file
// and across files, and what stays plain. One story per case of the approved prototype.
const meta: Meta = {
  title: 'Shells/Description links',
  parameters: {
    layout: 'fullscreen',
    docs: { description: { component: 'Ticket ids and schema names in descriptions as links (`links.rules`, schema links).' } },
  },
  tags: ['!autodocs'],
}
export default meta

const links = { rules: DOCS_LINK_RULES }
const view = (o: Partial<LayoutStory>): StoryObj => ({
  render: (_a, { globals }) =>
    layoutStory({ example: 'docs-links', diff: false, sidebar: false, pane: 'single', examples: 'style', links, ...o }, globals),
})
const embed = (o: Partial<EmbedStory>): StoryObj => ({
  render: (_a, { globals }) => embedStory({ example: 'docs-links', diff: false, pointer: '', links, ...o }, globals),
})

/** 1: ticket ids (AV-11) as links to the tracker, with the external icon */
export const TicketId = view({ entry: 'pets:POST /pets' })
/** 2: plain code, a schema link, a ticket and an author's link in one description */
export const LinkKinds = view({ entry: 'pets:GET /pets/{petId}' })
/** 3: `shop.v1.Order` in pets.yaml links to orders.proto (the interaction scenario clicks it) */
export const CrossFile = view({ entry: 'pets:schema NewPet' })
/** 4: ids inside code, inside an author's link and in a URL stay as they are */
export const StaysPlain = embed({ pointer: 'pets#/paths/~1pets~1{petId}/get/parameters/0' })
/** 5: a short name of another file (`Pet` in orders.proto) and an unknown name stay plain; own names link */
export const Unresolved = view({ entry: 'orders:messages:shop.v1.Order' })
/** 6, 7: a changed description: the links on both sides keep the change colour, struck in the old text */
export const CompareSideBySide = view({ diff: true, entry: 'pets:POST /pets', layout: 'side-by-side' })
export const CompareInline = view({ diff: true, entry: 'pets:POST /pets', layout: 'inline' })
/** 8: the stacked pane: the same links in every open entry */
export const Stacked = view({ pane: 'stacked', entry: 'pets:schema NewPet' })
/** 9: the embed of NewPet: a schema link raises `link` (kind 'type'), the host decides */
export const Embed = embed({ pointer: 'pets#/components/schemas/NewPet' })
/** 10: the file's overview (its head links; its rows stay text) and a search hit (text) */
export const OverviewAsText = view({ file: 'pets' })
export const SearchAsText: StoryObj = {
  render: (_a, { globals }) => sidebarStory({ example: 'docs-links', diff: false, query: 'AV-11', filter: { changedOnly: false } }, globals),
}
