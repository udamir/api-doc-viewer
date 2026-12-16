# Custom element

```ts
import { defineApiViewer } from 'api-doc-viewer'
defineApiViewer()          // registers <api-viewer>
defineApiViewer('my-api')  // or another tag name
```

One element for both shells: without a `pointer` attribute it is the [main viewer](/api/), with one (any value, `""` too) the [embed](/api/embed).

```html
<api-viewer src="/specs/petstore.yaml"></api-viewer>
<api-viewer before="/v1.yaml" after="/v2.yaml" before-label="v1" after-label="v2" layout="inline" filters="breaking,risky"></api-viewer>
<api-viewer src="/specs/petstore.yaml" pane="stacked" hide-sidebar examples="sidebar"></api-viewer>
<api-viewer src="/specs/petstore.yaml" pointer="#/components/schemas/Pet"></api-viewer>
```

| Attribute | Applies to | Meaning |
| --- | --- | --- |
| `src` | both | URL of the document to show; several whitespace-separated URLs: several files, one workspace ([Several files](/guide/files)) |
| `before`, `after`, `before-label`, `after-label` | both | two versions to compare and their names; several URLs each: two sets of files, paired by name |
| `pointer` | embed | the JSON pointer shown |
| `mode` | both | `diff`, `before` or `after` |
| `layout` | both | `side-by-side` or `inline` |
| `theme` | both | `light`, `dark` or `system` |
| `examples` | both | `style`, `inline`, `block`, `tab` or `sidebar` ([Examples](/guide/examples); `panel`, the earlier name of `sidebar`, still works) |
| `example-format` | both | `json`, `yaml`, `json-yaml` or `yaml-json`: how examples show a JSON value ([JSON or YAML](/guide/examples#json-or-yaml)); unset or another value: the style's, else `json-yaml` |
| `filters` | viewer | comma-separated severities |
| `pane` | viewer | `single` or `stacked` |
| `hide-sidebar` | viewer | present: no outline |
| `link-rules` | both | link rules as a JSON array, as `links.rules` ([Links in descriptions](/guide/lines#links-in-descriptions)): `'[{"pattern":"\\bAV-(\\d+)\\b","href":"https://tracker/issue/$1"}]'`; invalid JSON is reported as `av-error` with `kind: 'link-rule'` |
| `disable-schema-links` | both | present: code spans in descriptions never link to schemas |
| `sidebar-width` | viewer | the sidebar's default width in px (180 to 640) |
| `stack-max-width` | both | the widest a stack's content is, centred: px (`stack-max-width="960"`) or a CSS length (`70rem`, `90%`); default the whole width |
| `expand` | both | `none`, `all` or `first` (stacks) |
| `show-schemas` | both | `true` (or present without a value): list the schemas, types and messages too; `false`: only what a client calls; absent: the format's default, off for OpenAPI, AsyncAPI and GraphQL, on for Protobuf (a JSON Schema's definitions always listed) |
| `show-unchanged` | both | present: unchanged lines shown |
| `show-links` | both | present: the Links tab beside the examples column (`showLinks`); an item clicked is an `av-link` event with `kind: 'usage'`; changed in place |
| `disable-keys` | viewer | present: the viewer's keys off |
| `change-marks` | both | `added-removed`: a replaced value old red, new green; otherwise (default `changed`) in the changed colour ([Colours of a change](/guide/changes#colours-of-a-change)); changed in place |
| `disable-word-diff` | both | present (not `false`): a comparison's changed descriptions whole, not by words ([Descriptions by words](/guide/changes#descriptions-by-words)); changed in place |
| `hide-changes-bar` | viewer | present: no changes bar above an entry's lines (a comparison); changed in place |
| `hide-compact-toolbar` | viewer | present: no compact bar below 1200 px (`hideCompactToolbar`; a host's header calls `el.viewer.openNav()`, `openPanel()`, `closeOverlays()`); changed in place. The embed (`pointer`) ignores it |
| `scroll` | both | the scrollbar: `preview`, `standard`, `none` or `style`; without it the [viewer style's](/guide/styling#viewer-style) `scroll`, else `preview` (the viewer) or `standard` (the embed) |
| `scroll-width` | both | the preview's width in px (`scroll.width`); without it the viewer style's `scrollWidth`, else 80 |
| `scroll-zoom` | both | the preview's zoom (`scroll.zoom`): `auto`, `fit`, or px per line (`2`, `2.5`, `2px`); without it the viewer style's `scrollZoom`, else `auto` |
| `scroll-zoom-controls` | both | present (or `true`): the preview's zoom controls (buttons on hover, Ctrl / Alt / ⌘ + wheel, `+` `−` `0`); default off |
| `height` | embed | `auto` (default): as tall as the lines up to `max-height`; `fill`: fills the element (give it a height) |
| `max-height` | embed | the largest height with `height="auto"`: px (`max-height="400"`) or a CSS length (`60vh`, `30rem`; default `80vh`) |
| `routing` | viewer | `hash` to keep the entry in the URL (default `none` for the element) |
| `worker` | both | `false`: parse and build on the page; `auto`: on the page when the worker cannot start (the worker comes from `setWorkerFactory` when one is set) |

Every attribute is observed. `layout`, `theme`, `mode`, `scroll`, `scroll-width`, `scroll-zoom`, `scroll-zoom-controls`, `pointer`, `disable-word-diff` and `change-marks` change in place, and on the embed also `height` and `max-height`, and on the viewer also `filters`, `pane`, `hide-sidebar`, `sidebar-width`, `stack-max-width`, `examples`, `hide-changes-bar` and `hide-compact-toolbar`, and on both `show-links`; `src`, `before`, `after` and the labels load again; `routing`, `worker`, `show-schemas`, `show-unchanged`, `expand`, `disable-keys`, `example-format`, on the embed `examples` and `stack-max-width`, and adding or removing `pointer` make the shell again. Changes made in one task are applied once, in a microtask: setting `before` and then `after` loads once.

| Property | Meaning |
| --- | --- |
| `session` | the [session](/api/session) drawn; set one to share it between elements and other shells (the element never destroys a session it was given; attributes `src` / `before` / `after` are then ignored) |
| `set` | a [file set](/guide/files#file-sets) as data: `{ set, read?, limits? }`, two sets `{ before, after, labels? }`, or an embed's `{ entry, read }`; wins over `src` / `before` / `after` (loaded into the element's own session) |
| `linkRules` | link rules as data (`LinkRule[]`); wins over `link-rules` while set |
| `actions` | a host's buttons on each entry, as the shells' [`actions`](/api/#vieweroptions) (an array, or a function of the entry); a press is `av-action` |
| `viewer` / `embed` | the shell's API |

**`history`** (a property, not an attribute: it holds functions): the host's [history provider](/guide/displays#history), for the viewer and the embed; set and unset in place (`el.history = { list, read }`). History mode's changes are the `av-history` event (`{ state, cause }`); a rebuild of the shell (a changed `pane` or embed attribute) puts back the document loaded and, with hash routing, the viewer reopens history mode from the route.

Events: `av-ready`, `av-error`, `av-navigate` (viewer), `av-action`, `av-link`, `av-copy-path` (viewer), `av-history`, with the shell's event as `detail`, typed by `ApiViewerElementEventMap` (`el.addEventListener('av-copy-path', (e) => e.detail.path)`). `av-link` is a click on a link in a description (both shells) or on a type name (embed); it is cancelable: `preventDefault()` on a description link keeps the browser from following it, so a host routes it itself. `av-copy-path` is `c` on a change of the changes bar's list, the viewer's `copyPath` event (`{ group, path }`): where the change is, for a host that copies it itself (a frame without clipboard access).

```ts
const session = createSession({ graphql: sdl })
document.querySelectorAll('api-viewer').forEach((el) => ((el as ApiViewerElement).session = session))
```

Disconnecting the element destroys its shell (and its own session); moving it in the DOM keeps them.
