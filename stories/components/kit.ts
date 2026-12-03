import type { StoryObj } from '@storybook/html-vite'
import { renderCase } from '../lib'

/** a component story from line DSL: documentation, or changes (side by side and inline, by the toolbar) */
export const ex = (name: string, note: string, dsl: string, kind: 'docs' | 'changes' = 'docs'): StoryObj => ({
  name,
  render: (_a, { globals }) => renderCase({ title: name, note, dsl }, kind, globals),
})
