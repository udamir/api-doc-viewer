// What a story shows apart from what wraps it (docs/storybook.md, "Story and component"): every story is drawn on a story canvas (a muted,
// checkered background with a "Story" caption above it), and each component a story renders sits in a component frame
// (a dashed outline with a "Component · <name>" label), so the story's own titles, notes, sources and controls never
// read as part of the component. Both wrappers only wrap: they set nothing on the component's elements, take no width
// from it (no padding, borders or margins beside it; the outline and labels are drawn outside its box) and the UI
// runner (test/ui/page.js) reads through them, so a story's snapshot is the same with or without them.

/** the class of the component frame (the UI runner reads through it) */
export const FRAME = 'sb-comp'
/** the class of the story canvas (the UI runner reads through it) */
export const CANVAS = 'sb-canvas'
/** the class of the canvas's caption (the UI runner leaves it out) */
export const CAPTION = 'sb-cap'

/**
 * The component a story renders, in its frame: `el` (the component's host, or the element a component drew) moved into
 * a frame labelled `label` (`LinesView`, `EntryStack`, `Viewer`, `Embed`…). Returns the frame, to put where `el` was.
 */
export function component(el: HTMLElement, label: string): HTMLElement {
  const frame = document.createElement('div')
  frame.className = FRAME
  frame.dataset.sbLabel = label
  // a component host of a set width (a sidebar, a narrow shell): the frame is that wide, so its outline fits the component
  if (el.style.width) frame.style.width = el.style.width
  if (el.style.maxWidth) frame.style.maxWidth = el.style.maxWidth
  el.parentNode?.replaceChild(frame, el)
  frame.appendChild(el)
  return frame
}

export interface CanvasOptions {
  /** the story's title and name, in the caption (`Components/Line › Field`) */
  title: string
  /** draw the component frames' outlines and labels (the "Show component bounds" global; default true) */
  bounds?: boolean
  /** a fullscreen story (no padding around it) */
  fullscreen?: boolean
}

/** a story's element on the story canvas: a caption, then the story */
export function storyCanvas(story: HTMLElement | string, o: CanvasOptions): HTMLElement {
  const canvas = document.createElement('div')
  canvas.className = CANVAS + (o.bounds === false ? '' : ' sb-bounds') + (o.fullscreen ? ' sb-canvas-full' : '')
  const cap = document.createElement('div')
  cap.className = CAPTION
  cap.setAttribute('aria-hidden', 'true')
  const tag = document.createElement('span')
  tag.className = 'sb-cap-tag'
  tag.textContent = 'Story'
  const name = document.createElement('span')
  name.className = 'sb-cap-name'
  name.textContent = o.title
  cap.append(tag, name)
  canvas.append(cap)
  if (typeof story === 'string') canvas.insertAdjacentHTML('beforeend', story)
  else canvas.append(story)
  return canvas
}
