# Performance

## How it stays fast

- **Documents stay in a worker, and so do an entry's lines.** Parsing, conversion, the comparison and the lines of the entry you open are built in a Web Worker. The page receives the outline once, then each entry's structure in chunks, in document order, as compact columns (about 85 bytes per line on the page instead of a few kilobytes of objects).
- **The first lines come first.** The first chunk holds a screenful of lines and is drawn at once; the rest follows while you read. The content's height includes the lines still to come, and where the view reaches past them a placeholder shows until they arrive.
- **The component scrolls itself.** There is no native vertical scrolling: the frame that shows a position draws its lines first, so a fling, a scrollbar drag or End never shows an empty band, and no element is as tall as the entry (an entry of a million lines is past the browser's element height limit and still scrolls). The line at the top of the view stays in place while heights are measured.
- **Opening, closing, picking an option, opening a fold are page work.** None of them asks the worker again: a toggle recomputes only its own block (a few ms even on 178,000 lines), a pick or a fold recomputes what is shown in one pass.
- **Only the lines in view are in the DOM.** An entry of any length keeps about 50 lines drawn; views of lines are built only for those. The scrollbar's ticks come from the entry's columns in one pass, and the preview reads its rows from them too (token kinds, text lengths, the change and severity of each line), drawn in cached tiles of 256 px outside the scroll frames; a scroll frame only moves the thumb or the preview's box. On huge-op-100k's 85,700-line entry (fitted whole at the auto zoom, about 140 lines per pixel row) a scroll frame costs about 0.5 ms of script and 0.25 ms of layout (1.3 and 1.2 ms flinging 2,000 px per frame), as with the earlier fixed 2 px preview; an aggregated tile takes at most about 4 ms, drawn in slices of at most 6 ms, and at 2 px per line a tile takes under 0.5 ms; a tile that comes into view is drawn in the frame that shows it, so the preview never shows a blank band.
- **Stacks are windowed twice.** A stack of 6,000 operations keeps 25–40 bars in the DOM; one scroller for the stack draws the part of an open entry that shows; entries far out of view release their lines and stop their work in the worker.
- **Nothing is pre-expanded to fill a budget.** Recursive types, repeated types and deep levels open on demand, so an entry costs what is open.
- **A file set is read once.** Parsed documents and bundles are kept by content id (a git blob id) across loads, each content is sent to the worker once, and a comparison whose two versions of a spec have the same files is not diffed.
- **Without a worker** (`worker: false`) the same pipeline runs on the page in short tasks.

## Measured

Chrome on a laptop at normal CPU speed, the harnesses in `test/perf/`.

| Scenario | Result |
| --- | --- |
| Open a generated PUT of 178,629 lines (a 100,000-node schema) | first lines 0.8 s, all of it 2.3 s; no main-thread task over 50 ms; 15 MB of page heap |
| Open or close a line in it | about 3 ms of script |
| Expand all in it | about 30 ms |
| The same without a worker | first lines 0.8 s; longest task 0.3 s (cutting the entry out of the document) |
| Pet store, any entry | first lines about 5 ms after navigating |
| Stack of 6,000 operations, jumping after Expand all | one frame per jump (33 ms click to second frame) |
| Scroll the 178,625 lines after Expand all (120 px per frame) | every frame on time (p95 16.8 ms), about 0.7 ms of script and layout per frame |
| Fling through it (2,000 px per frame) | every frame on time, about 2.6 ms of script and layout per frame, no frame without its lines |
| Overview of the generated 6,000-operation comparison | 27 rows in the DOM; open again in about 35 ms; scrolling it every frame on time (p95 17.6 ms), no long task; an entry's changes open in about 60 ms; a click on a change draws its line in about 110 ms |
| A file set of 200 files, 9.8 M characters (20 OpenAPI roots, 180 fragments; `test/perf/file-sets.ts`, in Node) | first load 990 ms; the same contents again 7 ms; with 20 fragments changed 121 ms (8× faster: only those parsed and their roots bundled again); a comparison of two versions 2.0 s, again 22 ms |
| The overview's requests in the worker (6,000 operations) | the descriptions of every entry in 13 ms (185 kB); a change's line (`locate`) in 0.1 ms once the entry's lines are built (p95 14 ms, the first of an entry builds them) |
| Descriptions as Markdown, with 5 link rules and schema links (`test/perf/markdown.ts`, in Node) | the 15,025 descriptions of the 100,000-node PUT in 15 ms (1.0 µs each, p99 1.4 µs); 15,025 Markdown-rich ones (tickets, code spans, links, lists) in 80 ms (5.3 µs each, p99 15 µs); a description drawn again comes from a cache (8,000 in about 1 ms) |
| Changed descriptions by words (the default, `disableWordDiff` off; `test/perf/word-diff.ts`, in Node) | the 100 changed descriptions of the 6,000-operation comparison in 0.7 ms (7 µs each, p99 12 µs); all 20,583 of its descriptions against an edited copy in 83 ms; a 5.8 KB Markdown pair (links, a list, a code block) in 0.3 ms; two unrelated 50 KB texts fall back in 4 ms, a 20,000-item list in 37 ms |
| The same in Chrome (`test/perf/word-diff-browser.ts`, 6,000 operations) | opening the schemas whose descriptions changed: first lines as without it (49 ms single, 19 ms stacked), no long task, the same heap; turning it on for an open entry: no long task |
| The Links tab's index (`test/perf/usage.ts`, in Node) | built in 8.1 ms for huge-op-20k and 61 ms for 6,000 operations, once per document; the users of a schema used by every operation 1.4 ms; a 200-file set joined in 0.1 ms |
| The Links tab in the demo (`test/perf/open-entries.mjs`, `QUERY='?links=0'` for off) | off: no request, first lines as before; on: the count 20–30 ms after the first lines (huge-op-20k, Pet store), at most 75 ms |
| History mode on the generated 2,000-operation comparison (`test/perf/history-check.mjs`, `?history=1&historyDelay=0`) | to an operation's first lines: View of a version 48 ms, Diff with the current version 365 ms, back to the comparison 350 ms (medians of 5); the page heap 2.2 MB above the first switch after 15 switches |

Try them in the [large documents examples](/examples/large) or the [demo](/demo).
