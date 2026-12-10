import type { Meta, StoryObj } from '@storybook/html-vite'
import { type EmbedStory, embedStory, type LayoutStory, layoutStory, pageScrollStory } from './lib'

// The panes' scrollbar in its two modes: 'preview', a miniature of the lines with
// the changes highlighted and a box over the part in view, and 'standard', a thin bar with ticks for the changes and
// problems. Single, side by side, inline, stacked, dark, and the embed. The preview's zoom (auto, fit, a fixed scale)
// and width.
const meta: Meta = {
  title: 'Shells/Scrollbar',
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          "The `scroll` option: `'preview'` (the viewer's default; no ticks, the miniature shows the changes, a severity gutter marks each change) and `'standard'` (the embed's default; ticks for the changes and problems). The preview zooms: `zoom: 'auto'` (default: short entries zoomed in up to 6 px per line, long ones fitted whole), `'fit'`, or px per line; with `zoomControls: true` (off by default) hover the bar for its zoom buttons, or use Ctrl / Alt / ⌘ + wheel. `width` sets its width. The page-wide viewer style's `scroll`, `scrollZoom` and `scrollWidth` (the toolbar's Scrollbar, Zoom and Preview width) switch every component that does not set its own.",
      },
    },
  },
  tags: ['!autodocs'],
}
export default meta

const story = (o: LayoutStory): StoryObj => ({ render: (_a, { globals }) => layoutStory(o, globals) })
const embed = (o: EmbedStory): StoryObj => ({ render: (_a, { globals }) => embedStory(o, globals) })
const base = { sidebar: true, examples: 'style' as const }

export const PreviewDocumentation = story({ ...base, example: 'docs-openapi', diff: false, pane: 'single', entry: 'POST /pets', scroll: 'preview' })
export const PreviewSideBySide = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: 'preview', layout: 'side-by-side' })
export const PreviewInline = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: 'preview', layout: 'inline' })
export const PreviewStacked = story({ ...base, example: 'openapi', diff: true, pane: 'stacked', entry: 'POST /pets', scroll: 'preview' })
export const PreviewDark = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: 'preview', theme: 'dark' })
export const PreviewStackedDark = story({ ...base, example: 'docs-openapi', diff: false, pane: 'stacked', entry: 'POST /pets', scroll: 'preview', theme: 'dark' })
// the preview's zoom and width: auto on a short entry (zoomed in) and on a long one (the stacked pet store), the whole
// entry, VS Code's 2 px per line, a wide bar; the zoom controls (off by default) turned on
export const PreviewZoomAuto = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: { mode: 'preview', zoom: 'auto' } })
export const PreviewZoomAutoStacked = story({ ...base, example: 'docs-openapi', diff: false, pane: 'stacked', entry: 'POST /pets', scroll: { mode: 'preview', zoom: 'auto' } })
export const PreviewZoomFit = story({ ...base, example: 'openapi', diff: true, pane: 'stacked', entry: 'POST /pets', scroll: { mode: 'preview', zoom: 'fit' } })
export const PreviewZoomFixed = story({ ...base, example: 'openapi', diff: true, pane: 'stacked', entry: 'POST /pets', scroll: { mode: 'preview', zoom: 2 } })
export const PreviewWidth = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: { mode: 'preview', width: 140 }, layout: 'side-by-side' })
export const PreviewZoomControls = story({ ...base, example: 'docs-openapi', diff: false, pane: 'stacked', entry: 'POST /pets', scroll: { mode: 'preview', zoomControls: true }, theme: 'dark' })
export const StandardDocumentation = story({ ...base, example: 'docs-openapi', diff: false, pane: 'single', entry: 'POST /pets', scroll: 'standard' })
export const StandardSideBySide = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: 'standard', layout: 'side-by-side' })
export const StandardInline = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: 'standard', layout: 'inline' })
export const StandardStacked = story({ ...base, example: 'openapi', diff: true, pane: 'stacked', entry: 'POST /pets', scroll: 'standard' })
export const StandardDark = story({ ...base, example: 'openapi', diff: true, pane: 'single', entry: 'POST /pets', scroll: 'standard', theme: 'dark' })
export const EmbedStandard = embed({ example: 'openapi', diff: true, pointer: '#/paths/~1pets/post', maxHeight: 420 })
export const EmbedPreview = embed({ example: 'openapi', diff: true, pointer: '#/paths/~1pets/post', maxHeight: 420, scroll: 'preview' })
export const EmbedPreviewZoom = embed({ example: 'openapi', diff: true, pointer: '#/paths/~1pets/post', maxHeight: 420, scroll: { mode: 'preview', zoom: 4, width: 100 } })

// the page-wide scrollbar (the viewer style's `scroll`, the toolbar's Scrollbar global): a viewer and an embed on one
// session, neither with a `scroll` of its own. Unset: each its default (the viewer a preview, the embed the standard
// bar); set: both follow it
const page = { example: 'openapi', entry: 'POST /pets', pointer: '#/paths/~1pets/post' }
export const PageWideDefault: StoryObj = { render: (_a, { globals }) => pageScrollStory(page, globals) }
export const PageWideStandard: StoryObj = { render: (_a, { globals }) => pageScrollStory(page, globals), globals: { scroll: 'standard' } }
export const PageWidePreview: StoryObj = { render: (_a, { globals }) => pageScrollStory(page, globals), globals: { scroll: 'preview' } }
