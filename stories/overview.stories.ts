// Overview: the viewer's field look on the three reviewed cases, drawn with the page-wide style (the toolbar)
import type { Meta, StoryObj } from '@storybook/html-vite'
import { pane } from './lib'
import { BOOKS, CHANGES, DOCS } from './field-look-cases'
import type { ViewMode } from '../src/lines/model'

const meta: Meta = {
  title: 'Overview/Field look',
  parameters: {
    docs: {
      description: {
        component:
          'Every node keeps its own details under its line; its child fields sit in a tree, frame or gutter block that collapses with the chevron. Small rules are badges, clear attributes have no label. The Storybook toolbar sets the viewer style.',
      },
    },
  },
}
export default meta

type Globals = Record<string, string>
const show = (title: string, dsl: string, views: ViewMode[], globals: Globals) => {
  const root = document.createElement('div')
  root.className = 'sb-stack'
  const head = document.createElement('div')
  head.className = 'sb-head'
  head.append(Object.assign(document.createElement('b'), { textContent: title }))
  root.append(head)
  for (const v of views) root.append(pane(dsl, v, globals))
  return root
}
const changeViews = (g: Globals): ViewMode[] =>
  g.layout === 'inline' ? ['inline'] : g.layout === 'side-by-side' ? ['side-by-side'] : ['inline', 'side-by-side']

export const Documentation: StoryObj = {
  name: 'Documentation · GET /patients/{patientId}',
  render: (_a, { globals }) => show('OpenAPI 3.0 · GET /patients/{patientId}', DOCS.dsl, ['docs'], globals),
}
export const Lists: StoryObj = {
  name: 'Lists and objects · GET /books',
  render: (_a, { globals }) =>
    show('OpenAPI 3.1 · GET /books: list and object fields with their own rules and examples', BOOKS.dsl, ['docs'], globals),
}
export const Changes: StoryObj = {
  name: 'Changes · GET /patients',
  render: (_a, { globals }) => show('OpenAPI 3.0 · GET /patients, changes', CHANGES.dsl, changeViews(globals), globals),
}
