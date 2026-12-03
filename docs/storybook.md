# Storybook

The component stories: every format's documentation and changes case by case, the end-to-end cases generated from the specifications under `test/e2e/specs`, the real documents in the live viewer, and the line components one by one.

<p><a :href="withBase('/storybook/')" target="_blank" rel="noopener">Open Storybook in a new tab ↗</a></p>

<iframe class="storybook-frame" :src="withBase('/storybook/')" title="Storybook"></iframe>

<script setup>
import { withBase } from 'vitepress'
</script>

## Story and component

Every story keeps what it adds apart from the component it shows:

- **The story canvas** is everything a story adds: a muted, checkered background, a caption with a purple **Story** tag
  and the story's title and name, and the story's own scaffolding — its title and note (with a purple rule beside them),
  the source and the line DSL beside a case, controls. None of it is part of the component.
- **The component frame** holds each component the story renders (`LinesView`, `EntryStack`, `Viewer`, `Embed`,
  `Sidebar`, `Examples`), on the page's own background, with a dashed outline and a **Component · name** label. The
  toolbar's **Bounds** global (on by default) shows or hides the outlines and labels.

Both only wrap: they set no class or style on the component's elements and take no width from them (the outline and the
labels are drawn outside the component's box), so the component looks exactly as it does on a page. A story wraps each
component it renders with `component(el, label)` from `stories/frame.ts` (the helpers in `stories/lib.ts`,
`stories/live.ts` and `stories/shells/lib.ts` already do); the preview's decorator puts every story on the canvas
(`storyCanvas`). The UI regression runner reads through both wrappers and leaves the caption out
(`test/ui/page.js`), so a story's DOM snapshot is the same with or without them.

The toolbar's other globals set the page-wide viewer style (blocks, chevron, options, annotations, examples, and
**Scrollbar**: each component's default, a preview, or the standard bar with ticks), the changes layout and the theme.

::: tip Locally
`pnpm storybook` serves the stories locally on port 6006.
:::
