import type { Meta, StoryObj } from '@storybook/html-vite'
import op from './fixtures/operation.json'
import { pane } from './lib'
import type { ViewMode } from '../src/lines/model'

const meta: Meta = {
  title: 'Whole operation',
  parameters: {
    docs: {
      description: {
        component: 'One operation from top to bottom: header, request, responses; the same lines in documentation and in changes.',
      },
    },
  },
}
export default meta

const page = (view: ViewMode, globals: Record<string, string>) => {
  const root = document.createElement('div')
  root.className = 'sb-case' + (view === 'docs' ? '' : ' wide')
  root.append(pane(op.dsl, view, globals, ['Pet Store API v1.4', 'Pet Store API v2.0']))
  if (view === 'docs') {
    const side = document.createElement('div')
    side.className = 'sb-src'
    for (const ex of op.examples) {
      const lab = document.createElement('div')
      lab.className = 'sb-lab'
      lab.textContent = ex.title
      const pre = document.createElement('pre')
      pre.className = 'sb-code'
      pre.textContent = ex.text
      side.append(lab, pre)
    }
    root.append(side)
  }
  return root
}
export const Documentation: StoryObj = { render: (_a, { globals }) => page('docs', globals) }
export const SideBySide: StoryObj = { name: 'Changes, side by side', render: (_a, { globals }) => page('side-by-side', globals) }
export const Inline: StoryObj = { name: 'Inline changes', render: (_a, { globals }) => page('inline', globals) }
