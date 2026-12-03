import type { Preview } from '@storybook/html-vite'
import '../src/dom/styles.css'
import '../src/lines/lines.css'
import '../stories/stories.css'
import { writeStyle } from '../src/lines/style'
import { storyCanvas } from '../stories/frame'

// the toolbar is the viewer style bar: every story is drawn with the page-wide viewer style; Bounds shows or hides the
// component frames (every story is drawn on a story canvas, each component it renders in a frame: stories/frame.ts)
const preview: Preview = {
  globalTypes: {
    layout: { description: 'Changes layout', toolbar: { title: 'Changes', icon: 'sidebaralt', items: [{ value: 'both', title: 'Side by side and inline changes' }, { value: 'side-by-side', title: 'Side by side' }, { value: 'inline', title: 'Inline changes' }], dynamicTitle: true } },
    theme: { description: 'Theme', toolbar: { title: 'Theme', icon: 'mirror', items: [{ value: 'light', title: 'Light' }, { value: 'dark', title: 'Dark' }], dynamicTitle: true } },
    blocks: { description: 'Blocks', toolbar: { title: 'Blocks', icon: 'component', items: [{ value: 'tree', title: 'Tree' }, { value: 'frame', title: 'Frame' }, { value: 'gutter', title: 'Gutter' }], dynamicTitle: true } },
    colored: { description: 'Colored levels', toolbar: { title: 'Colored', icon: 'paintbrush', items: [{ value: 'off', title: 'Colored: off' }, { value: 'on', title: 'Colored: on' }], dynamicTitle: true } },
    darken: { description: 'Darken per level', toolbar: { title: 'Darken', icon: 'contrast', items: [{ value: 'on', title: 'Darken: on' }, { value: 'off', title: 'Darken: off' }], dynamicTitle: true } },
    rounded: { description: 'Rounded frames', toolbar: { title: 'Rounded', icon: 'circlehollow', items: [{ value: 'on', title: 'Rounded: on' }, { value: 'off', title: 'Rounded: off' }], dynamicTitle: true } },
    chevron: { description: 'Chevron', toolbar: { title: 'Chevron', icon: 'chevronright', items: [{ value: 'triangle', title: 'Triangle ▸' }, { value: 'chevron', title: 'Chevron ›' }, { value: 'round', title: 'Round ◉' }], dynamicTitle: true } },
    annotations: { description: 'Annotations', toolbar: { title: 'Annotations', icon: 'comment', items: [{ value: 'on', title: 'Annotations: shown' }, { value: 'off', title: 'Annotations: hidden' }], dynamicTitle: true } },
    examples: { description: 'Examples', toolbar: { title: 'Examples', icon: 'document', items: [{ value: 'inline', title: 'Examples: inline' }, { value: 'panel', title: 'Examples: in a panel' }], dynamicTitle: true } },
    exampleView: { description: 'Examples start on one line (Show pretty on each) or pretty-printed (viewer style examplesExpanded)', toolbar: { title: 'Example values', icon: 'expandalt', items: [{ value: 'compact', title: 'Examples: one line' }, { value: 'pretty', title: 'Examples: pretty' }], dynamicTitle: true } },
    scroll: { description: 'Scrollbar (page-wide viewer style): each component\'s default, a preview of the lines, or a thin bar with ticks', toolbar: { title: 'Scrollbar', icon: 'sidebar', items: [{ value: 'default', title: 'Scrollbar: component default' }, { value: 'preview', title: 'Scrollbar: preview' }, { value: 'standard', title: 'Scrollbar: standard (ticks)' }], dynamicTitle: true } },
    bounds: { description: 'Show component bounds: a dashed frame and a label around each component a story renders (the story canvas around it stays)', toolbar: { title: 'Bounds', icon: 'outline', items: [{ value: 'on', title: 'Component bounds: shown' }, { value: 'off', title: 'Component bounds: hidden' }], dynamicTitle: true } },
    options: { description: 'Options of a choice', toolbar: { title: 'Options', icon: 'listunordered', items: [{ value: 'segments', title: 'Options: segments' }, { value: 'dropdown', title: 'Options: dropdown' }, { value: 'list', title: 'Options: inline list' }], dynamicTitle: true } },
  },
  initialGlobals: { layout: 'both', theme: 'light', blocks: 'tree', colored: 'off', darken: 'on', rounded: 'on', chevron: 'triangle', options: 'segments', annotations: 'on', examples: 'inline', exampleView: 'compact', scroll: 'default', bounds: 'on' },
  decorators: [
    (story, ctx) => {
      const g = ctx.globals
      writeStyle({ blocks: g.blocks, colored: g.colored === 'on', darken: g.darken === 'on', rounded: g.rounded === 'on', chevron: g.chevron, options: g.options, annotations: g.annotations !== 'off', examples: g.examples === 'panel' ? 'panel' : 'inline', examplesExpanded: g.exampleView === 'pretty', scroll: g.scroll === 'preview' || g.scroll === 'standard' ? g.scroll : undefined })
      document.documentElement.setAttribute('data-sb-theme', g.theme)
      // the story on its canvas (a caption, a muted background), each component in its frame (stories/frame.ts)
      return storyCanvas(story() as HTMLElement | string, { title: `${ctx.title} › ${ctx.name}`, bounds: g.bounds !== 'off', fullscreen: ctx.parameters.layout === 'fullscreen' })
    },
  ],
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
}
export default preview
