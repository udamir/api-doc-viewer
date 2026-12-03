/**
 * Selecting text is not a click: a component's click handler asks its guard whether a click should act, so that
 * selecting text over a line, a bar or a row (a drag, a double or triple click) never opens or closes it.
 *
 * - A drag: the pointer moved more than a few pixels between its pointerdown and the click, or the click ends with a
 *   selection in the component that was not there at pointerdown: no action.
 * - A double click (it selects a word): its first click acts, its second acts again, so a toggle ends where it began;
 *   a third click (it selects the line) does nothing.
 * - A click from the keyboard (Enter or Space on a button, `detail` 0) always acts.
 */
const SLOP = 4

/** the text selected in `root` (empty when the selection is collapsed or outside it) */
export function selectionIn(root: Node): string {
  const s = root.ownerDocument?.getSelection?.()
  if (!s || s.isCollapsed || !s.rangeCount) return ''
  const inside = (n: Node | null) => !!n && root.contains(n)
  if (!inside(s.anchorNode) && !inside(s.focusNode)) return ''
  return s.toString()
}

export class ClickGuard {
  private x = 0
  private y = 0
  private sel = ''
  private down = false
  private acted = false

  constructor(private readonly root: HTMLElement) {
    root.addEventListener('pointerdown', this.onDown, true)
  }

  private onDown = (e: PointerEvent) => {
    this.down = true
    this.x = e.clientX
    this.y = e.clientY
    this.sel = selectionIn(this.root)
  }

  /** whether this click should act (call it once per click, before acting) */
  allow(e: MouseEvent): boolean {
    const down = this.down
    this.down = false
    if (!e.detail) return true
    if (e.detail >= 3) return false
    // the second click of a double click undoes what its first did (or does nothing when the first did nothing)
    if (e.detail === 2) {
      const a = this.acted
      this.acted = false
      return a
    }
    let ok = true
    if (down && Math.abs(e.clientX - this.x) + Math.abs(e.clientY - this.y) > SLOP) ok = false
    else {
      const s = selectionIn(this.root)
      if (s && s !== this.sel) ok = false
    }
    this.acted = ok
    return ok
  }

  destroy() {
    this.root.removeEventListener('pointerdown', this.onDown, true)
  }
}
