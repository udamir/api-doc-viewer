# Large documents

The same viewer on documents far larger than a page: only the lines in view are drawn, and closed parts open on demand.

## 6,000 operations, stacked

<LiveViewer example="big-6000" pane="stacked" :sidebar="false" height="560px" />

## One operation with an entity of ~19,000 schema nodes

Open the `PUT` operation from the outline: about 50,000 lines, of which about 80 are in the DOM.

<LiveViewer example="huge-op-20k" height="560px" />

## Thirty mutually recursive schemas, changed

<LiveViewer example="cyclic" mode="changes" height="560px" />
