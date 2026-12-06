# Lines view

The viewer draws every entry as **lines**. The lines view can be used on its own — for a page that draws a fixed set of lines (`Line[]`), or for an entry streamed from a session (`session.lines(entry)`).

## LinesView

```ts
import { LinesView } from 'api-doc-viewer'

// host has a height: the view fills it and scrolls its lines itself, with a preview of its lines as the scrollbar
const view = new LinesView(host, session.lines(entry), { view: 'docs' })
// in a page's flow: as tall as its lines up to 60vh, then it scrolls
const snippet = new LinesView(el, lines /* Line[] */, { view: 'docs', height: 'auto', maxHeight: '60vh' })
view.update({ view: 'inline' })
view.scrollTo('L120', { align: 'center', smooth: true })
view.setScroll('standard') // a thin scrollbar instead of the preview ('style': the page-wide style's again)
view.setScroll({ mode: 'preview', zoom: 2, width: 100 }) // the preview at 2 px per line (VS Code), 100 px wide
view.expandAll()
view.destroy()
```

| Option | Type | Meaning |
| --- | --- | --- |
| `view` | `'docs' \| 'side-by-side' \| 'inline'` | documentation, or changes side by side or inline |
| `labels` | `[string, string]` | column labels side by side (`'inline'` is labelled Inline changes; `'docs'` has no label) |
| `style` | `Partial<ViewerStyle>` | a fixed style (default: the page-wide style) |
| `theme` | `'light' \| 'dark' \| 'system'` | color theme |
| `legend` | `boolean` | the changes legend above the lines |
| `height` | `'fill' \| 'auto'` | `'fill'` (default): the view fills its host, which must give it a height (a view of 0 px logs one console warning); `'auto'`: as tall as its lines up to `maxHeight`, then it scrolls (a snippet in a page, an auto-height parent; while lines stream in it grows as they arrive). Either way only the lines in view are drawn, at any length |
| `maxHeight` | `number \| string` | `'auto'`: the largest height, px or a CSS length (default `'80vh'`; `'none'`: no limit, for a list that is short by construction) |
| `scroll` | `'style' \| 'preview' \| 'standard' \| 'none' \| { mode?, width?, markers?, zoom?, zoomControls? }` | the scrollbar: a miniature of the lines with the changes highlighted, a thin bar with ticks, or none (the view still scrolls by wheel, keys and touch); `width` in px (default 80 for the preview, 10 for the standard bar), `markers`: `false`, or the change types ticked; the preview's `zoom`: `'auto'` (default), `'fit'` or px per line, and `zoomControls` (default `true`). Default `'style'` (also a missing `mode`): the [viewer style's](/guide/styling#viewer-style) `scroll` (and for the preview its `scrollZoom` and `scrollWidth`), else `'preview'`. See [Scrolling and the scrollbar](#scrolling-and-the-scrollbar) |
| `chain` | `boolean` | a wheel gesture that starts at an edge scrolls the page (default `true`) |
| `showUnchanged` | `boolean` | changes: unchanged lines behind every fold shown |
| `changeTypes` | [`DiffType`](/api/types#difftype)`[]` | changes: the change types whose lines are shown (default every type). A changed line of another type is hidden with its lines, unless one of them has a change of a type shown; unchanged lines stay. Previous / next change and the scrollbar follow (the viewer's `filters` set it) |
| `problemSummary` | `boolean` | the entry's error and warning counts on its title line (default `true`) |
| `onCycle` | `(rowId, lineKey) => void` | a cycle line was opened: lay the type out one level further and call `showCycle(lines, lineKey)` |
| `onLines` | `() => void` | lines arrived from a streaming source and were drawn (the view's height may have changed) |
| `examples` | `'style' \| 'block' \| 'tab' \| 'sidebar' \| 'panel' \| 'external'` | where examples go, in documentation and in a comparison alike; never in the lines (default `'style'`: the page-wide style, else `'block'`). `'block'`: a column beside each section (documentation, inline changes; its top on the section's Body line, sticky while the section scrolls by (taller than the view: it scrolls with the lines until its end is in view), its width dragged on its divider or set with ← / →; under 900 px a block after the section) or, side by side, a block after the section's last line with its before \| after halves under the lines' columns; either is laid out as a sidebar item (an Examples heading with JSON \| YAML, the example's title row, the named examples' dropdown, its code), follows the lines' response and is part of the document: its whole height, counted by the scrollbar and drawn in the preview. `'tab'`: a Schema \| Example tab on each section's Body / Payload line; Example shows the same block in place of the section's lines. `'sidebar'`: the view's own panel beside the lines (a comparison: Before \| After \| Diff per changed example; a view in a stack shows them as `'block'`, the stack has its own column). `'panel'`: the earlier name of `'sidebar'` (deprecated); an earlier `'inline'` is read as `'block'`. `'external'`: out of the lines, no panel of its own (show them with the [examples block](/api/components#examples)). See [Examples](/guide/examples) |
| `examplesTab` | `'schema' \| 'example'` | `examples: 'tab'`: the tab a section opens on until the reader picks one for its kind (request, response, message); default `'example'` |
| `examplesColumn` | `number` | `examples: 'block'`: the column's share of the lines' width, 0.25–0.6 (default: the style's `examplesColumn`, else 0.4). The reader drags the divider (or ← / → on it): kept page-wide in the style |
| `exampleFormat` | `'json' \| 'yaml' \| 'json-yaml' \| 'yaml-json'` | how every example shows a JSON value, the same rows and marks: `'json'` / `'yaml'` always, no toggle; `'json-yaml'` / `'yaml-json'` a JSON \| YAML toggle that starts on JSON / on YAML. Default: the style's `exampleFormat`, else `'json-yaml'`. The reader's pick is kept in the style's `exampleFormatPick` and wins over the start. See [JSON or YAML](/guide/examples#json-or-yaml) |
| `valueDiff` | `ValueDiffer \| false` | a comparison's example value diffs: a function from pairs of values to their diffs (the viewer passes its session's `valueDiffs`, which compares in the worker), or `false` (none: a changed example shows its after value). Default: compared on the page, the comparison's module imported the first time a changed example is drawn |

The lines can be `Line[]` or a `LinesSource` of streamed structures (`session.lines(entry)`: built in the session's worker; `localSource(lines)`: encoded on the page); `Line[]` is encoded on the page, with the same structure and projection the viewer uses. Line keys (`data-key`, the state of open lines and chosen options) are `L<n>` with n the line's index in the lines given, so state stays on its line when the style shows or hides annotations.

Methods: `update(patch)`, `setScroll(scroll)`, `expandAll()`, `collapseAll()`, `nextChange(dir)` (the change is centred in the view; returns `{ position, total }`), `changeStops` (the lines where changes start), `scrollTo(target, { align?, smooth? })` (a visible line's position, a line key, or `{ px }`), `scrollBy(px)`, `reveal(key)` (into view as little as needed, flashed), `revealLine(key, { align?, wait? }): Promise<boolean>` (a line wherever it is: the closed parents and bars above it, the fold, the option or the response that hide it open, then it is centred and flashed and `nextChange` goes on from it; a line still streaming is waited for, up to `wait` ms, default 5 s), `openPart(rowId)` (lay out a part not laid out, as a click on its line does: the lines come again with it, keys unchanged), `scrollTop`, `scroller`, `examples()` (the after side's in a comparison), `exampleSides()` (`{ before, after, diff }`: a comparison's examples on each side), `responses()` (the entry's responses as the lines show them: `{ list, responses: [{ status, title }], selected? }` — `list` with the options list, else `selected` is the response shown), `pickResponse(status)` (show that response, as a click on its switch does), `onResponses(cb)` (the chosen response or the responses changed; returns the unsubscribe), `showCycle(lines, lineKey)`, `lineViews`, `problems` (`{ errors, warnings }`), `streaming`, `contentHeight`, `destroy()`. The view's own sidebar (`examples: 'sidebar'`) shows the request's examples and those of the response the lines show (a switch drives it; with the options list it has a selector of its own). `mountLines(host, lines, options)` is the same as `new LinesView(...)`.

## Scrolling and the scrollbar

A view scrolls itself: its viewport has no native vertical scrolling; the view draws the lines around the position in the frame that shows it and places them with a transform, so a fast scroll never shows an empty band, and the content's height is a number, not an element's height — an entry of a million lines scrolls like a short one. The line at the top of the view stays where it is while heights become known (lines measured, opened, arriving, rewrapped at another width).

| Input | Behaviour |
| --- | --- |
| Wheel, trackpad (and its inertia) | Pixel deltas as they come; a mouse wheel's line or page steps glide (≈ 90 ms) |
| Shift + wheel, horizontal deltas | Sideways, natively, when the lines are wider than the pane |
| At an edge | A gesture that starts at an edge it cannot scroll past scrolls the page (`chain: false` keeps it) |
| Touch | Drag, with momentum after a flick |
| Keys, focus in the pane (not in a field) | ↑ ↓, Page Up / Down, Space / Shift + Space, Home / End |
| Scrollbar | Drag the thumb (standard) or the box (preview), click to jump there (preview: the clicked line to the middle of the view, animated), the wheel over it; focusable, with the same keys. The preview zooms with Ctrl, Alt or ⌘ and the wheel, its buttons on hover, and `+` `−` `0` on the focused bar |
| Tab into a line out of view, the browser's `scrollIntoView` | The line is brought into view |
| Text selection dragged past an edge | The pane scrolls while the pointer is past it |
| `prefers-reduced-motion: reduce` | Jumps are immediate |

The scrollbar is drawn in one of two modes (`scroll`; the component's option, else the page-wide [viewer style's](/guide/styling#viewer-style) `scroll`, else the component's default). Both are the same scrollbar: the same position, keys, input and ARIA (`role="scrollbar"`, `aria-controls`, `aria-valuemin`, `aria-valuemax`, `aria-valuenow`); `setScroll` switches between them and the position stays. The track always spans the pane's height. When nothing scrolls, the standard thumb spans the track; the preview's box covers the rows drawn.

- **`'preview'`** (the default of `LinesView`, the stack and the viewer; 80 px, `width` to change it): a miniature of the lines, as an editor's minimap, at a zoom. Each visible line is a row of small blocks, one per token, coloured by kind (names, types, values, keywords, text), indented as the line is; an added, removed or changed line has a full-width background (side by side: two columns, before and after, a missing side shaded); headings and sections are bands; in a stack each closed entry is one bar. A severity gutter on the left marks every change (and a closed entry with changes) in its severity's colour — breaking, risky, non-breaking, deprecated, annotation, unclassified — at least 2 px tall at any scale, so a lone breaking change in a huge entry still shows. A box over the rows in view, at the same scale, always shows the current position (VS Code's `showSlider: 'always'`) and darkens while the pointer is over the bar or it is dragged. A click on a row puts that line in the middle of the view; a click below the last row goes to the end. It has no ticks: the miniature itself shows the changes (the problems are ticked by the standard bar).

  **Zoom** (`zoom`): `'auto'` (the default) draws `min(6, track ÷ lines)` px per line: a short entry is zoomed in to fill the track (at most 6 px per line, the rest of the track left empty), a long one is fitted whole (huge-op-100k's 85,700 lines: about 1 px per 140 lines). It follows the track's height at once and lines that come and go (a stream, a toggle, a stack's entries drawn as it scrolls) once the position has rested for a quarter of a second, so it never jitters while you scroll. `'fit'` is the same scale, followed at once. A number is that many px per line (`2` is VS Code's minimap; fractions allowed), from the fit scale up to 6: an entry taller than the track then scrolls the miniature itself, the box sitting where a thumb would and dragging like one. Below one device pixel per line the lines are aggregated: each pixel row shows the most severe change of its lines (a background in the severity's colour, strong for breaking, risky and deprecated, faint for the frequent non-breaking and annotation changes), the headings' bands and the lines' token density.

  **Zoom controls** (`zoomControls`, default `true`): while the pointer is over the bar, buttons over its foot — **Auto**, **Fit**, **2px**, **−** and **+** (a step of 1.6×) with the scale drawn (`4.6px`, or `1:143` below 1 px per line); Ctrl, Alt or ⌘ with the wheel over the bar zooms smoothly; on the focused bar `+` and `−` zoom and `0` goes back to auto. A zoom below the fit scale is fit. The reader's zoom stays with that bar (in memory) until its options or the page-wide style change it; the [viewer style's](/guide/styling#viewer-style) `scrollZoom` is the default zoom of every preview that does not set its own. Without the controls, Ctrl + wheel is left to the browser.
- **`'standard'`** (the default of the embed; 10 px; the only mode with ticks): a thin scrollbar. The thumb shows the part in view and widens on hover and drag; ticks on the track show where the changes are, coloured by change type (breaking, risky, non-breaking, deprecated, annotation, unclassified — the colours of the lines' strips), counted per pixel row so a huge entry costs one pass over its columns, and the problems (errors, warnings) at its right edge. Side by side, its left half ticks the before side and its right half the after side. It does not hide when idle: the ticks are there to be read.

In both, only visible lines count (folds and hidden unchanged lines do not) and the viewer's change-type filters choose the standard bar's ticks (and a closed entry's colour in the preview). Both read the entry's columns directly (no line is built to draw them) and draw outside the scroll frames: the preview in tiles of 256 px, cached, drawn ahead of the view (a tile that comes into view undrawn is drawn in that frame, so it never blinks) and again when the lines or the scale change (the old tile stays shown until then); a scroll frame only moves the thumb or the box and the miniature (transforms). They follow the theme, draw with system colours under `forced-colors`, and an animated jump follows `prefers-reduced-motion`. `scroll: 'none'` draws no bar.

The same scroller scrolls the viewer's stack, outline, change list, overview and examples column; those besides the lines always use a thin standard bar. In the sidebars (the navigation and the examples column) that bar shows only while the pointer is over the sidebar, or while it is dragged or focused from the keyboard, and has no track: only its thumb shows. `Scroller` is exported (`new Scroller(host, { height(), draw(top, view) }, { scroll, chain, label, height, maxHeight })`: a host's own content, drawn at a position in the frame that shows it, with `scrollTo`, `scrollBy`, `reveal`, `invalidate`, `flush`, `setScroll`; a preview needs rows, so a host's own content gets the standard bar).

## Style

`readStyle()`, `writeStyle(patch)`, `onStyle(listener)` and `DEFAULT_STYLE` — see [Themes and style](/guide/styling#viewer-style).
