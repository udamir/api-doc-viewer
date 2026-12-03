// The main shell's skeleton: the body (outline, entry pane, stack pane); each pane scrolls with the component's scroller. The shell has no toolbar and no status bar: a
// host builds its own on the viewer's API (state, info, stats, the setters and the `state` and `stats` events).

/** the root's markup; the sidebar puts its outline first in `.av-body` */
export const SKELETON = `
    <div class="av-body">
      <main class="av-main">
        <div class="av-entry-head"></div>
        <div class="av-overview"></div>
        <div class="av-lines" aria-label="Entry"><div class="av-lines-in"></div></div>
        <div class="av-loading"><span class="av-spin"></span><span class="av-loading-text">Loading…</span></div>
      </main>
      <div class="av-stackpane" aria-label="Entries"></div>
    </div>`
