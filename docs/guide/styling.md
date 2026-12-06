# Themes and style

## Theme

`theme: 'light' | 'dark' | 'system'` (default `'system'`, following the operating system), `setTheme()` at any time; `viewer.state().appliedTheme` is the theme drawn (`'system'` resolved).

## Viewer style

One style is shared by every viewer and lines view on the page (kept in `localStorage`); `writeStyle` sets it, `onStyle` listens (the **Style** menu of the demo's bar, `docs/.vitepress/theme/demo/stylebar.ts`, is written on these three):

```ts
import { writeStyle, readStyle, onStyle } from 'api-doc-viewer'

writeStyle({ blocks: 'frame', chevron: 'chevron', annotations: false })
const off = onStyle(() => console.log(readStyle()))
```

| Option | Values | Default |
| --- | --- | --- |
| `blocks` | `'tree'`, `'frame'`, `'gutter'` — how nested fields are framed | `'tree'` |
| `colored` | color each nesting level | `false` |
| `darken` | darken each nesting level | `true` |
| `rounded` | rounded frames and tree corners | `true` |
| `chevron` | `'triangle'`, `'chevron'`, `'round'` | `'triangle'` |
| `options` | choices as `'segments'`, a `'dropdown'` or an inline `'list'` | `'segments'` |
| `annotations` | show descriptions, examples, docs and extensions (rules always show) | `true` |
| `examples` | where examples go, in documentation and in a comparison: `'inline'` (in the lines), `'block'` (beside or after each section), `'tab'` (a Schema \| Example tab on each section), `'sidebar'` (beside the lines; `'panel'`, its earlier name, is read as it). See [Examples](/guide/examples) | unset: each component's own (the viewer `'sidebar'`, the embed `'block'`, a lines view and a stack `'inline'`) |
| `examplesExpanded` | examples drawn in the lines (`examples: 'inline'`, in documentation and in a comparison; a parameter's or a schema's example) start pretty-printed instead of on one line; each still has its own Show pretty / Collapse. The examples panel and columns are always pretty-printed ([Examples](/guide/lines#examples)) | `false` |
| `scroll` | the scrollbar of every pane of lines that does not set its own `scroll`: `'preview'` (a miniature of the lines) or `'standard'` (a thin bar with ticks); unset: each component's own default | unset (the viewer, a lines view and a stack draw `'preview'`, the embed `'standard'`) |
| `scrollZoom` | the preview's zoom of every pane that does not set its own `scroll.zoom`: `'auto'`, `'fit'` or px per line (`2`: VS Code's minimap; at most 6) — see [the preview's zoom](/api/lines#scrolling-and-the-scrollbar) | unset (`'auto'`) |
| `scrollWidth` | the preview's width in px (16–400) of every pane that does not set its own `scroll.width` | unset (80) |
| `exampleFormat` | how every example shows a JSON value: `'json'` or `'yaml'` always (no toggle), `'json-yaml'` / `'yaml-json'` a JSON \| YAML toggle that starts on JSON / on YAML ([JSON or YAML](/guide/examples#json-or-yaml)); a component's own `exampleFormat` comes first | unset (`'json-yaml'`) |
| `exampleFormatPick` | the reader's last pick on a JSON \| YAML toggle, `'json'` or `'yaml'`: written by the toggles, it wins over where a toggle starts (never over `'json'` / `'yaml'`). An earlier version stored it as `exampleFormat` and is read as it | unset |
| `examplesColumn` | the examples column's share of the lines' width (0.25–0.6); the reader's drag of its divider sets it | unset (0.4) |
| `examplesHeight` | the most an example block after a section or an Example tab's panel shows, px (120–2000), before its code scrolls inside it; the reader's drag of its bottom edge sets it | unset (*auto*: its code, up to 480) |
| `examplesSidebar` | the examples sidebar's width, px (260–720): the view's own, the viewer's column, the embed's panel; the reader's drag of its inner edge sets it | unset (380) |

The scrollbar is chosen in this order: the component's own `scroll` option (`'preview'`, `'standard'`, `'none'`), else the
viewer style's `scroll`, else the component's default. `scroll: 'style'` (the default of every component) follows the
style; `setScroll('style')` goes back to it after an explicit mode. A style change switches every following pane in
place (the position stays): `writeStyle({ scroll: 'standard' })` gives every viewer and embed on the page the thin bar,
`writeStyle({ scroll: undefined })` gives each its default again. The demo's toolbar (**Preview** / **Bar**) and its
Style menu (**Scrollbar**), and the Storybook toolbar's **Scrollbar**, set it.

The preview's zoom and width follow the same order, parameter by parameter: `scroll.zoom` / `scroll.width` of the
component, else the style's `scrollZoom` / `scrollWidth`, else `'auto'` and 80 px. They apply to the preview only (a
standard bar keeps its 10 px). `writeStyle({ scrollZoom: 2, scrollWidth: 120 })` gives every preview on the page VS
Code's 2 px per line in a 120 px bar; a reader's zoom on one bar (its buttons, Ctrl + wheel) stays with that bar, in
memory, until the options or the style change. The demo's Style menu (**Preview zoom**: Auto, Fit, 2px, 4px;
**Preview width**) and the Storybook toolbar's **Zoom** and **Preview width** set them.

## CSS

The stylesheet uses custom properties (`--av-*` for the viewer shell, the lines' own tokens for content); override them on the host element to match a site.

### Class names and scope

Every class the package writes or styles is prefixed: `lb-` for the lines and what is drawn with them (the scroller and
its scrollbar, the examples block, the line tokens `lb-tk-*`), `av-` for the shells (the viewer, the embed, the sidebar,
the examples column). Every rule of the stylesheet starts at one of the package's roots, so none of it reaches the host
page's own elements:

| Root | What it is |
| --- | --- |
| `.av-root` | a shell: the viewer, an embed (`.av-embed`), a standalone sidebar (`.av-sidebar-root`) or examples block (`.av-examples-root`) |
| `.lb-root.lb-theme` | a lines view (its style classes beside them: `lb-nb-tree`, `lb-nb-frame`, `lb-nb-gutter`, `lb-nb-color`, `lb-nb-dark`, `lb-nbc-triangle`, `lb-sw-segments`, …) |
| `#lb-layer` | the layer that holds a dropdown's list above the page |

Classes a host may theme (they are kept from one release to the next):

| Class | Element |
| --- | --- |
| `lb-pane` | the lines of an entry (`lb-inl` inline or documentation, `lb-docs` documentation) |
| `lb-r` | one line; `lb-r-add`, `lb-r-rem`, `lb-r-chg` a change; `lb-rfield`, `lb-rhline`, `lb-rdet` its role |
| `lb-sec` | a section bar (Request, Responses, a message) |
| `lb-tk-n`, `lb-tk-t`, `lb-tk-l`, `lb-tk-q`, `lb-tk-c` | a field's name, type, type label, description, code |
| `lb-tk-m-get`, `lb-tk-m-post`, … | an operation's method |
| `lb-swseg`, `lb-swdd`, `lb-swi` | a switch as segments or a dropdown, one of its options |
| `lb-ex`, `lb-ex-i` | the examples block and one example (`lb-xs-i`: its header `lb-xs-h`, the Before \| After \| Diff control `lb-xseg`, the named examples' picker `lb-xpick` on the title line); the view's sidebar `lb-exs` and its resize handle `lb-exs-rz` |
| `lb-xfmt`, `lb-xfm` | an example's JSON \| YAML toggle and its two buttons (`aria-checked` the one shown) |
| `lb-xb`, `lb-xcol`, `lb-xtp` | an example placed with its section: the block row after it (`lb-xr`), the column beside it (`lb-xcl` their layer, `lb-xdiv` the divider; a section's lines `lb-rexc`, its spacer `lb-xsp`), the Example tab's panel; the tabs `lb-xtabs` / `lb-xtab`; the sidebar's heading `lb-xs-hd lb-xhd` (Examples, JSON \| YAML) and title line `lb-xs-h lb-xh` (the title `lb-xs-t`), the named examples' picker `lb-xpick` (a `lb-swseg` switch: `lb-swi`, `lb-swmore`, its dot count `lb-xmk`), a block's height handle `lb-xrz` (`--lb-xbh` its height) |
| `lb-xcode`, `lb-xd` | an example's code (Copy `lb-xcp`, the body `lb-xbody`) and its body: `lb-xd-u` one column, `lb-xd-sbs` before \| after, `lb-xd-pre` one version; a row `lb-xd-l` (side by side a cell `lb-xd-c`), `lb-xd-add` / `lb-xd-rem` / `lb-xd-chg`, the old and new value `lb-xd-was` / `lb-xd-now`, words `lb-xd-wr` / `lb-xd-wa`, a fold `lb-xd-fold`, a move `lb-xd-mv`; JSON colours `lb-xj-k`, `lb-xj-s`, `lb-xj-n`, `lb-xj-l`, `lb-xj-p` |
| `lb-jx` | an example's value in the lines: `lb-open` shown pretty, `lb-jx-txt` a text value; the value `lb-jx-v` (`lb-tk-json1` one line, `lb-tk-json` pretty), the action `lb-jbtn`; pretty JSON colours `lb-j-k` (keys), `lb-j-s` (strings), `lb-j-n` (numbers), `lb-j-l` (`true`, `false`, `null`) |
| `lb-rex` | an example line of a comparison: `lb-rex-added`, `lb-rex-removed`, `lb-rex-changed`, `lb-rex-unchanged` its example's status, `lb-rex-f` / `lb-rex-l` the block's first / last line, `lb-rex-h` an example's first line (its status badge `lb-exst`, `lb-exst-added` …); inline, a line that differs `lb-exstk` with `lb-exside-b` (before) above `lb-exside-a` (after) |
| `lb-mm` | a pane's scrollbar: `lb-mm-preview` (the preview of the lines; its box `lb-mm-th`, its tiles `lb-mm-pc`, its zoom controls `lb-mm-zc` with the buttons `lb-mm-zb`, the one in use `lb-mm-zon`, and the scale `lb-mm-zl`) or `lb-mm-standard` (the thin bar; its thumb `lb-mm-th`) |
| `av-stk-h`, `av-expane`, `av-stk-ex` | a stack's bar, the examples column, a stacked entry's examples column |
| `av-outline`, `av-o-group`, `av-o-entry`, `av-o-sel`, `av-o-unch`, `av-o-ovw`, `av-sb-pop`, `av-sb-menu` | the sidebar, a folder, an entry, the selected entry, an entry without changes in a comparison (grey), the overview row, the filter dialog, the view options menu |
| `av-sb-resize` | the sidebar's resize handle (`av-sb-resizing` on the root while it is dragged) |
| `av-ex-resize` | the examples column's resize handle (`--av-ex-w` its width on the viewer's body or the embed's) |

Custom properties: on `.av-root` the shell's `--av-font`, `--av-font-mono`, `--av-bg`, `--av-bg-subtle`, `--av-panel`,
`--av-text`, `--av-text-muted`, `--av-text-faint`, `--av-border`, `--av-accent`, `--av-accent-soft`, the change colours
(`--av-add-bg`, `--av-add-fg`, `--av-remove-bg`, `--av-remove-fg`, `--av-change-bg`), the severities
(`--av-sev-breaking`, `--av-sev-risky`, `--av-sev-non-breaking`, `--av-sev-deprecated`, `--av-sev-annotation`,
`--av-sev-unclassified`) the methods (`--av-method-get`, …) and the sidebar's kinds and schema shapes (`--av-method-kind`), the sidebar's width `--av-sidebar-w` (set by the viewer: use `sidebarWidth`); on `.lb-theme` the lines' tokens `--bg`, `--subtle`,
`--panel`, `--border`, `--text`, `--muted`, `--faint`, `--accent`, `--sev-b`, `--sev-r`, `--sev-n`, `--sev-d`, `--sev-a`,
`--sev-u`, `--add-bg`, `--add-fg`, `--rem-bg`, `--rem-fg`, `--chg-bg`, `--m-get`, … and the field look `--fl-name`,
`--fl-type`, `--fl-req`, `--fl-opt`, `--fl-chip`, `--fl-line`. Dark values apply under `[data-theme="dark"]` (or the
system's dark mode with `theme: 'system'`).

### Edges

The viewer is borderless: no frame around it or around an entry's lines, no box around the examples, no rule under the
changes bar or on the section bands. The navigation sidebar and the examples column sit on a tint of their own, the
section bands (Request, Responses) are soft tinted bands, and the one line left is a quiet hairline between the before
and after columns. Chips, switches, badges and buttons are filled, without outlines. The content area has one
background (`--av-bg`, which equals the lines' `--bg`), in both themes.

To bring edges back, set these custom properties: the `--av-*` ones on the viewer's root (or any ancestor), the `--lb-*`
ones on `.lb-theme` (the lines' root, which sets its own defaults; `.av-root .lb-theme` reaches every pane):

| Property | What | Default |
| --- | --- | --- |
| `--av-divider` | the lines between the regions: the sidebar's right edge, the examples column's left edge, the rule under the changes bar | `transparent` |
| `--av-chrome-bg` | the surface of the sidebar, the examples column (and a standalone examples block), the stack's bars and the overview's groups | `--av-text` at 3% over `--av-bg` |
| `--av-nav-selected` | the sidebar's selected entry | `--av-accent` at 10% over `--av-bg` (18% in dark) |
| `--av-seg-on`, `--av-seg-on-shadow` | the pressed segment of the changes bar's switch | `--av-bg` with a soft shadow; in dark a raised fill, no shadow |
| `--lb-pane-border`, `--lb-pane-radius` | the frame around an entry's lines | `transparent`, `0` |
| `--av-band-radius` (`--lb-band-radius` on `.lb-theme`) | the corners of a band: a section band, a stacked entry's bar, an example block or column, the sidebar's code | `6px` |
| `--lb-band-bg` | a section band (Request, Responses, an older section bar) | `--text` at 3.5% over `--bg` |
| `--lb-rule` | the rules on the section bands, above a part (Body, Headers), between responses, under the column labels | `transparent` |
| `--lb-col-divider` | the line between the before and after columns | `--border` at 75% |
| `--lb-chrome-bg` | the surface of the lines' own examples column | `--av-chrome-bg` |
| `--lb-ex-border` | the frame around the examples block and its code blocks, the rules between its sections and items (and `--ex-border`) | `transparent` |
| `--lb-code-bg` | an example's code block | `--bg`; in dark `--text` at 5% over `--bg` |
| `--lb-btn-bg`, `--lb-btn-hover-bg` | the examples block's buttons (Copy, the response picker) | `--text` at 6% (8% in dark; 14% on hover in dark) |
| `--lb-seg-on`, `--lb-seg-on-shadow` | the chosen segment of a switch in the lines (a response) | as `--av-seg-on` |
| `--lb-mm-edge` | the preview scrollbar's left edge | `transparent` |

For example, the framed look of 0.1.0:

```css
.av-root { --av-divider: var(--av-border); }
.av-root .lb-theme { --lb-pane-border: var(--border); --lb-pane-radius: 9px; --lb-rule: var(--border); --lb-ex-border: var(--border); --lb-mm-edge: var(--border); }
```

Tree guides are drawn at half strength (`--fl-line`) and at full strength while the pointer or the keyboard is in the
lines. A thin scrollbar's thumb shows only while the pointer is over its pane (or it is dragged or focused), and never
when there is nothing to scroll.

### Examples in a comparison

Where the examples go (`examples`: `'inline'`, `'block'`, `'tab'`, `'sidebar'`) is the same in documentation and in a
comparison ([Examples](/guide/examples)). Out of the lines (`'block'`, `'tab'`, `'sidebar'`), a comparison shows what
changed inside each example: the **value diff**, which follows the lines' layout — inline lines, the inline body (one
column, `old → new` on a row, − / + rows); side by side, the side-by-side body (before | after a row per row, the side
without a row hatched, under the lines' columns). The sidebar's Diff is always the inline body. The marks are add /
remove / change only, never a severity: examples are data, and the value diff is never counted. The surface and the
marks, on `.lb-theme`:

| Property | What | Default |
| --- | --- | --- |
| `--ex-block-bg` | the example's surface: the block after a section, the column beside it, the Example tab's panel, the sidebar's code | `#eef2f8`; dark `#1b2230` |
| `--ex-block-head` | a part's label in an example's code (Headers, Payload) | `#5a6479`; dark `#a3adbf` |
| `--lb-xin` | the left edge inside a block, a column or a tab panel: its heading, title line and code | `18px` |
| `--lb-xd-add-tok`, `--lb-xd-rem-tok` | the tint of a new and an old value, of a word added or removed | `--add-fg` at 24%, `--rem-fg` at 20% |
| `--lb-xd-chg-row` | a row with a changed value | `--chg-bg` at 70% |
| `--lb-xd-hatch` | a row the other side has (side by side): its hatch, readable on the surface | `--text` at 8% |
| `--lb-xdot-chg` | the change dot (the Example tab, the sidebar's Diff, a changed example's header) | `--chg-bg` at 25% over amber |
| `--lb-xd-mono` | the code's font | 12px / 1.55, monospace |

Both surface tokens follow the theme (`data-theme`, and `prefers-color-scheme` when no theme is forced). The surface is
borderless and square: its separation is the tint and the spacing.

With `examples: 'inline'` a comparison draws a section's examples as one block in its lines: side by side the before
example in the left column and the after one in the right, row by row (a side without the example shaded as any added
or removed line); inline the before value above the after value. Each example's status is drawn as a whole — the row
tint of an added, removed or changed example and a badge on its first line — with no marks inside the value. Its colours
come from the lines' tokens (`--add-*`, `--rem-*`, `--chg-bg`) and:

| Property | What | Default |
| --- | --- | --- |
| `--ex-bg` | an unchanged example's background (and the shown side of an added or removed one, outside its tint) | `--lb-band-bg` |
| `--ex-edge` | the rule along the block's left edge | `--border` |
| `--ex-border` | the block's top and bottom edges | `--lb-ex-border` (`transparent`) |
| `--ex-chg-fg` | the gutter strip of a changed example | `--faint` |

### The scrollbar's colours

Both scrollbars take their colours from the lines' tokens above (the change colours, the severities, the field look), so
a theme set there applies to them too. To change only the scrollbar, set these custom properties on the viewer's root (or
any ancestor of the panes); each falls back to the token named:

| Property | What | Default |
| --- | --- | --- |
| `--sb-thumb`, `--sb-thumb-active` | the standard bar's thumb, idle and hovered or dragged | translucent grey |
| `--sb-track` | the standard bar's track while hovered or dragged | translucent grey |
| `--mm-bg` | the preview's background | `transparent` |
| `--mm-box`, `--mm-box-active`, `--mm-box-border` | the preview's box over the part in view (always shown; `--mm-box-active` while the pointer is over the bar or it is dragged) | translucent grey |
| `--mm-name`, `--mm-type`, `--mm-value`, `--mm-keyword`, `--mm-text`, `--mm-heading` | a token's block by kind (names; types and choices; values, codes, methods; keywords such as required and deprecated; descriptions and notes; headings and labels) | greys: `--muted`, `--faint` for descriptions, `--text` for headings (only changes are coloured) |
| `--mm-error`, `--mm-warning` | a problem's block | `--muted` |
| `--mm-add`, `--mm-remove`, `--mm-change`, `--mm-missing` | a line's background: added, removed, changed, absent on its side | `--add-fg`, `--rem-fg`, `--sev-d` at low opacity; `--hatch` |
| `--mm-add-text`, `--mm-remove-text` | a token added or removed inside a changed line | `--add-fg`, `--rem-fg` |
| `--mm-band`, `--mm-bar` | a heading's band; a closed entry's bar in a stack | `--sunken`; `--border2` |
| `--sev-b`, `--sev-r`, `--sev-n`, `--sev-d`, `--sev-a`, `--sev-u` | the preview's severity gutter, and an aggregated row's background (below 1 px per line) at the severity's strength: breaking 0.95, risky 0.85, deprecated 0.7, unclassified 0.4, non-breaking 0.3, annotation 0.25 | the lines' severities |
| `--mm-zoom-bg`, `--mm-zoom-border` | the preview's zoom controls (on hover); their buttons take `--text`, `--sunken`, and `--accent` / `--accent-soft` for the zoom in use | `--bg`; `--border` |

A `--mm-*` value is used as it is (at full opacity); the token it falls back to is drawn with the opacity listed. Under
`forced-colors: active` both bars draw with system colours (`CanvasText`, `Highlight`, `GrayText`).
